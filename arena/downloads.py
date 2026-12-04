"""Model downloads in the background.

The server pulls models through Ollama (/api/pull) in its own threads – independent of the browser. Closing a window,
switching tabs or reloading cancels nothing. At most two downloads run at once, more wait.
The UI polls the state via list_downloads() (header, "Models" tab, wizard). The status values
wartet/laeuft/fertig/fehler/abgebrochen are compared by the UI and keep their names.
"""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable

from arena import ollama

PARALLEL = 2
ATTEMPTS = 3                      # network hiccups: two more attempts, Ollama resumes started parts
KEEP_FINISHED_S = 600             # finished downloads stay in the list for 10 minutes
MANIFEST_TIMEOUT_S = 8
PULL_TIMEOUT_S = 3600
MANIFEST_LIMIT_BYTES = 1_000_000
SPEED_SMOOTHING = 0.8
# Ollama loads a model in parallel parts; towards the end often a single part hangs on a slow connection and the whole
# download crawls. Restarting the pull keeps the finished parts and opens fresh connections.
STALL_WINDOW_S = 45              # judge the speed over this window
STALL_FACTOR = 0.15              # restart when the window speed falls below 15 % of the best speed so far …
STALL_MIN_SHARE = 0.5            # … once at least half is loaded (at the start the speed is still ramping up)
STALL_RESTARTS = 4               # at most this many restarts per download


class Stalled(Exception):
    """The download crawls – start it again (Ollama keeps the parts already loaded)."""

WAITING, RUNNING, FINISHED, FAILED, CANCELLED = "wartet", "laeuft", "fertig", "fehler", "abgebrochen"
ACTIVE = (WAITING, RUNNING)

_slots = threading.Semaphore(PARALLEL)
_lock = threading.Lock()
_downloads: dict[str, dict] = {}                     # model name → state
ON_FINISHED: list[Callable[[str], None]] = []        # callbacks (e.g. clear the status cache)


def _new_state(name: str, title: str) -> dict:
    return {"model": name, "title": title or name, "status": WAITING, "completed": 0, "total": 0, "parts": {},
            "error": None, "started_at": time.time(), "ended_at": None, "cancel": False, "speed": 0.0,
            "speed_time": None, "speed_completed": 0, "full_size": 0}


def start(name: str, title: str = "") -> dict:
    """Start a download (or return the running one)."""
    with _lock:
        existing = _downloads.get(name)
        if existing and existing["status"] in ACTIVE:
            return public(existing)
        state = _downloads[name] = _new_state(name, title)
    threading.Thread(target=_run, args=(state,), daemon=True).start()
    return public(state)


def cancel(name: str) -> bool:
    with _lock:
        state = _downloads.get(name)
        if not state or state["status"] not in ACTIVE:
            return False
        state["cancel"] = True
        if state["status"] == WAITING:
            state.update(status=CANCELLED, ended_at=time.time())
    return True


def remove(name: str) -> None:
    """Take finished/failed entries off the list."""
    with _lock:
        state = _downloads.get(name)
        if state and state["status"] not in ACTIVE:
            _downloads.pop(name, None)


def _manifest_url(name: str) -> str | None:
    base, _, tag = name.partition(":")
    for prefix in ("hf.co/", "huggingface.co/"):
        if base.startswith(prefix):
            return f"https://hf.co/v2/{base[len(prefix):]}/manifests/{tag or 'latest'}"
    if base.count("/") > 1:   # another registry – don't guess
        return None
    return f"https://registry.ollama.ai/v2/{base if '/' in base else 'library/' + base}/manifests/{tag or 'latest'}"


def _total_size(name: str) -> int:
    """Total size of all parts from the source's manifest (Ollama registry or Hugging Face).

    Ollama reports the parts of a model one after the other – without this value the sum would grow on the way
    and the bar would jump back. If the request fails, the running sum is used."""
    url = _manifest_url(name)
    if not url:
        return 0
    try:
        request = urllib.request.Request(url, headers={"Accept": "application/vnd.docker.distribution.manifest.v2+json"})
        with urllib.request.urlopen(request, timeout=MANIFEST_TIMEOUT_S) as response:
            manifest = json.loads(response.read(MANIFEST_LIMIT_BYTES))
        return sum(int(layer.get("size") or 0) for layer in manifest.get("layers") or []) + int((manifest.get("config") or {}).get("size") or 0)
    except (OSError, ValueError):
        return 0


NETWORK_ERRORS = ("lookup", "dial tcp", "timeout", "timed out", "connection reset", "connection refused", "eof", "tls", "temporary failure",
                  "network is unreachable", "no route to host", "i/o timeout", "remote end closed")


def _readable(raw: str) -> str:
    """Translate raw Ollama/network errors into one short sentence (German: shown in the UI)."""
    lowered = raw.lower()
    if any(marker in lowered for marker in NETWORK_ERRORS):
        return "Keine Verbindung zum Download-Server – Internet prüfen und erneut versuchen."
    if "no space" in lowered or "disk full" in lowered:
        return "Kein Speicherplatz mehr frei."
    if "file does not exist" in lowered or "not found" in lowered or "manifest unknown" in lowered or "404" in lowered:
        return "Modell oder Variante nicht gefunden."
    if "unauthorized" in lowered or "401" in lowered or "403" in lowered:
        return "Kein Zugriff – das Modell ist geschützt oder privat."
    return raw


def _error_text(error: Exception) -> str:
    if isinstance(error, urllib.error.HTTPError):
        return ollama.read_http_error(error)[:300]
    return str(error)[:300]


def _notify_finished(name: str) -> None:
    for callback in ON_FINISHED:
        try:
            callback(name)
        except Exception as error:   # a failing callback must not mark the finished download as failed
            print(f"downloads: callback after {name} failed: {error}", flush=True)


def _wait_before_retry(state: dict, attempt: int) -> bool:
    """Wait a little before the next attempt; False if the download was cancelled meanwhile."""
    for _ in range(5 * (attempt + 1)):
        if state["cancel"]:
            state.update(status=CANCELLED, ended_at=time.time())
            return False
        time.sleep(1)
    return True


def _run(state: dict) -> None:
    # fetch the size while still queued, so waiting downloads count in the overall progress
    state["full_size"] = _total_size(state["model"])
    state["total"] = max(state.get("total") or 0, state["full_size"] or 0)
    with _slots:
        if state["cancel"]:
            return
        state["status"] = RUNNING
        attempt = restarts = 0
        while attempt < ATTEMPTS:
            try:
                _pull(state, restarts < STALL_RESTARTS)
            except Stalled:
                restarts += 1
                state["step"] = f"Download hängt – neu gestartet ({restarts}/{STALL_RESTARTS}), fertige Teile bleiben"
                continue
            except (OSError, ValueError, RuntimeError) as error:
                raw = _error_text(error)
                if state["cancel"]:
                    state.update(status=CANCELLED, ended_at=time.time())
                    return
                if attempt < ATTEMPTS - 1 and any(marker in raw.lower() for marker in NETWORK_ERRORS):
                    state["step"] = f"Verbindung unterbrochen – neuer Versuch ({attempt + 2}/{ATTEMPTS}) …"
                    if not _wait_before_retry(state, attempt):
                        return
                    attempt += 1
                    continue
                state.update(status=FAILED, error=_readable(raw), detail=raw, ended_at=time.time())
                return
            if state["status"] == CANCELLED:
                return
            state.update(status=FINISHED, ended_at=time.time(), completed=state["total"] or state["completed"], error=None, detail=None)
            _notify_finished(state["model"])
            return


def _update_speed(state: dict) -> None:
    """Smoothed speed, so the remaining time and the display don't jump."""
    now = time.time()
    if state["speed_time"] is None:
        state["speed_time"], state["speed_completed"] = now, state["completed"]
    elif now - state["speed_time"] >= 1:
        current = max(0.0, (state["completed"] - state["speed_completed"]) / (now - state["speed_time"]))
        state["speed"] = current if not state["speed"] else SPEED_SMOOTHING * state["speed"] + (1 - SPEED_SMOOTHING) * current
        state["speed_time"], state["speed_completed"] = now, state["completed"]


def _check_stall(state: dict, now: float) -> None:
    """Raise Stalled when the speed over the last STALL_WINDOW_S collapsed compared with the best window so far."""
    history = state.setdefault("history", [])
    history.append((now, state["completed"]))
    while len(history) > 2 and now - history[1][0] >= STALL_WINDOW_S:
        history.pop(0)
    if now - history[0][0] < STALL_WINDOW_S:
        return
    window = (history[-1][1] - history[0][1]) / (now - history[0][0])
    state["best_speed"] = max(state.get("best_speed") or 0.0, window)
    total = state.get("total") or 0
    if total and state["completed"] >= STALL_MIN_SHARE * total and state["completed"] < total and window < STALL_FACTOR * state["best_speed"]:
        history.clear()
        raise Stalled()


def _pull(state: dict, restart_on_stall: bool = True) -> None:
    request = urllib.request.Request(ollama.ollama_url() + "/api/pull", data=json.dumps({"model": state["model"], "stream": True}).encode(),
                                     headers={"Content-Type": "application/json"})
    state["speed_time"] = None
    with urllib.request.urlopen(request, timeout=PULL_TIMEOUT_S) as response:
        for line in response:
            if state["cancel"]:
                state.update(status=CANCELLED, ended_at=time.time())
                return   # closing the connection makes Ollama stop; loaded parts stay for another attempt
            try:
                progress = json.loads(line)
            except ValueError:
                continue
            if progress.get("error"):
                raise RuntimeError(progress["error"])
            if progress.get("digest") and progress.get("total"):
                state["parts"][progress["digest"]] = (progress.get("completed") or 0, progress["total"])
                state["completed"] = sum(done for done, _ in state["parts"].values())
                state["total"] = max(state.get("full_size") or 0, sum(size for _, size in state["parts"].values()))
                _update_speed(state)
                if restart_on_stall:
                    _check_stall(state, time.time())   # leaving the loop closes the connection – Ollama keeps the loaded parts
            state["step"] = progress.get("status")


def public(state: dict) -> dict:
    remaining = (state["total"] - state["completed"]) / state["speed"] if state["speed"] > 0 and state["total"] else None
    return {key: state[key] for key in ("model", "title", "status", "completed", "total", "error", "started_at", "ended_at")} | {"detail": state.get("detail")} | \
           {"fraction": round(state["completed"] / state["total"], 4) if state["total"] else 0, "speed": round(state["speed"]),
            "seconds_left": round(remaining) if remaining else None, "step": state.get("step")}


def list_downloads() -> list[dict]:
    """Running, waiting and in the last 10 minutes finished downloads (newest first)."""
    now = time.time()
    with _lock:
        for name in [name for name, state in _downloads.items() if state["ended_at"] and now - state["ended_at"] > KEEP_FINISHED_S]:
            _downloads.pop(name)
        return sorted((public(state) for state in _downloads.values()), key=lambda item: -item["started_at"])
