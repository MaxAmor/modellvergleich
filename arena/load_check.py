"""Can Ollama load a model at all?

New models (new architecture) often need a newer Ollama, and some GGUF files are no language models at all
(music, image encoders). Otherwise one only notices during a benchmark. Here: probe-load after the download,
remember the result, give a clear message with the Ollama version. After an Ollama update old failures
no longer apply and are probed again.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request

from arena import ollama, settings

LOAD_ERROR_MARKERS = ("error loading model", "unknown model architecture", "failed to load model", "does not support chat",
                      "does not support generate", "failed to initialize samplers")
FAILURES_FILE_NAME = "load_failures.json"
VERSION_CACHE_S = 60
LATEST_CACHE_S = 12 * 3600
LATEST_RETRY_S = 3600              # without network: try again in an hour
PROBE_TIMEOUT_S = 300
RELEASES_URL = "https://api.github.com/repos/ollama/ollama/releases/latest"
# Set to 0 to never ask GitHub for the latest Ollama release (offline installs, tests).
CHECK_UPDATES = os.environ.get("CHECK_OLLAMA_UPDATES", "1") != "0"

_file_lock = threading.Lock()
_probing: set[str] = set()


class _Cached:
    """A value with the time it was fetched."""

    def __init__(self) -> None:
        self.time = 0.0
        self.value: str | None = None


_installed = _Cached()
_latest = _Cached()
_latest_fetching = threading.Lock()


def _failures_file():
    return settings.DATA_DIR / FAILURES_FILE_NAME


def classify(text) -> str | None:
    """needs_update = Ollama doesn't know the architecture · not_chat = no language model · missing = not (or no longer)
    installed · not_loadable = any other load error. None = no load error."""
    lowered = str(text or "").lower()
    if re.search(r"model '[^']+' not found", lowered):
        return "missing"
    if not any(marker in lowered for marker in LOAD_ERROR_MARKERS):
        return None
    if "unknown model architecture" in lowered:
        return "needs_update"
    if "does not support" in lowered:
        return "not_chat"
    return "not_loadable"


def architecture(text) -> str | None:
    match = re.search(r"unknown model architecture: '([^']+)'", str(text or ""))
    return match.group(1) if match else None


def reason(text) -> str | None:
    """Short reason for the UI if an error text is a load error, else None (German: shown to people)."""
    kind = classify(text)
    if kind is None:
        return None
    if kind == "needs_update":
        return f"Braucht ein neueres Ollama – Version {installed_version() or '?'} kennt die Architektur „{architecture(text)}“ noch nicht"
    if kind == "missing":
        return "Nicht (mehr) in Ollama installiert – erneut herunterladen"
    if kind == "not_chat":
        return "Kein Chat-Modell (z. B. Embedding-, Audio- oder Bildmodell)"
    return "Ollama kann das Modell nicht laden – vermutlich kein Sprachmodell (z. B. Musik- oder Bild-Generator)" + \
        (" oder eine zu neue Architektur" if update_available() else "")


# ---------------------------------------------------------------- versions
def installed_version() -> str | None:
    """Installed Ollama version (cached for a minute)."""
    if time.time() - _installed.time < VERSION_CACHE_S:
        return _installed.value
    try:
        version = ollama.get("/api/version", timeout=3).get("version")
    except (OSError, ValueError):
        version = _installed.value
    _installed.time, _installed.value = time.time(), version
    return version


def _fetch_latest() -> None:
    try:
        request = urllib.request.Request(RELEASES_URL, headers={"Accept": "application/vnd.github+json", "User-Agent": "modellvergleich"})
        with urllib.request.urlopen(request, timeout=5) as response:
            _latest.value = str(json.load(response).get("tag_name") or "").lstrip("v") or _latest.value
        _latest.time = time.time()
    except (OSError, ValueError):
        _latest.time = time.time() - LATEST_CACHE_S + LATEST_RETRY_S
    finally:
        _latest_fetching.release()


def refresh_latest_in_background() -> None:
    """Ask GitHub for the latest Ollama release at most every 12 h, never twice at once, never when disabled."""
    if not CHECK_UPDATES or time.time() - _latest.time < LATEST_CACHE_S or not _latest_fetching.acquire(blocking=False):
        return
    threading.Thread(target=_fetch_latest, daemon=True).start()


def latest_version() -> str | None:
    """Latest Ollama version according to GitHub – only the cached value; the server refreshes it in the background."""
    return _latest.value


def _version_tuple(version: str | None) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", version or "")[:3])


def update_available() -> bool:
    installed, latest = installed_version(), latest_version()
    return bool(installed and latest and _version_tuple(latest) > _version_tuple(installed))


def is_bundled() -> bool:
    """Is it the Ollama from compose.yml (service name "ollama")?"""
    return re.match(r"https?://ollama(:\d+)?/?$", settings.ollama_url()) is not None


def info() -> dict:
    """Installed and latest Ollama version (the latest only from the cache – no network request here)."""
    return {"version": installed_version(), "latest": latest_version(), "update": update_available(), "bundled": is_bundled()}


# ---------------------------------------------------------------- remembered failures
def _read() -> dict:
    try:
        return json.loads(_failures_file().read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


def _write(failures: dict) -> None:
    path = _failures_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(failures, ensure_ascii=False), encoding="utf8")
    tmp.replace(path)


def remember_failure(model: str, error_text: str) -> None:
    if (kind := classify(error_text)) is None:
        return
    with _file_lock:
        failures = _read()
        failures[model] = {"kind": kind, "reason": reason(error_text), "architecture": architecture(error_text),
                           "ollama_version": installed_version(), "time": int(time.time())}
        _write(failures)


def remember_success(model: str) -> None:
    """The model loads: remember it as "checked, fine" (overrides older failures in stored results)."""
    with _file_lock:
        failures = _read()
        failures[model] = {"ok": True, "ollama_version": installed_version(), "time": int(time.time())}
        _write(failures)


def loads(model: str) -> bool:
    """Was the model loaded successfully with the installed Ollama version?"""
    record = _read().get(model) or {}
    return bool(record.get("ok")) and record.get("ollama_version") == installed_version()


def known_failures() -> dict:
    """Remembered load failures that still apply to the installed Ollama version.
    After an update the old ones are probed again in the background."""
    failures, version = _read(), installed_version()
    valid = {model: record for model, record in failures.items() if not record.get("ok") and (not version or record.get("ollama_version") == version)}
    outdated = [model for model, record in failures.items() if not record.get("ok") and model not in valid]
    if outdated:
        probe_in_background(outdated)
    return valid


# ---------------------------------------------------------------- probe loading
def probe(model: str) -> dict | None:
    """Loads the model once briefly (empty prompt, unloaded right after). Load error → remembered, else forgotten."""
    from arena import benchmark
    if benchmark.JOB.get("running"):
        return None   # a benchmark is running – don't interfere, the run detects load errors itself
    body = {"model": model, "prompt": "", "keep_alive": "2s"}   # keep_alive 0 would not load at all
    try:
        ollama.post("/api/generate", body, timeout=PROBE_TIMEOUT_S)
    except urllib.error.HTTPError as error:
        text = ollama.read_http_error(error)
        if classify(text):
            remember_failure(model, text)
            return known_failures().get(model)
        return None   # another error (e.g. out of memory) – claim nothing
    except (OSError, ValueError):
        return None
    remember_success(model)
    return None


def probe_in_background(models: list[str]) -> None:
    """Probe in the background (each model only once at a time)."""
    new = [model for model in models if model not in _probing]
    if not new:
        return
    _probing.update(new)

    def run() -> None:
        for model in new:
            try:
                probe(model)
            finally:
                _probing.discard(model)
    threading.Thread(target=run, daemon=True).start()
