#!/usr/bin/env python3
"""Modellvergleich web server: setup wizard, benchmark, chat and data.

    python3 server.py                 # http://127.0.0.1:8720 (first start: setup wizard)
    HOST=0.0.0.0 PORT=8720 python3 server.py

Every route is one entry in GET_ROUTES / POST_ROUTES (path → handler). A handler gets a Request and returns a dict
(sent as JSON) or writes the response itself (files, NDJSON streams) and returns None. Errors: raise HttpError, or let the
route's error policy translate ValueError/RuntimeError/… into {"error": "…"} with a fitting status code.
Standard library only. The models run in Ollama (own container, own computer or GPU server); this server only forwards.
"""
from __future__ import annotations

import base64
import ctypes
import json
import re
import shutil
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from arena import (benchmark, catalog, databases, datasets, downloads, grader, grading, hardware, huggingface, imports, load_check,
                   migration, model_view, net_view, ollama, questions, settings, tools)

ROOT = Path(__file__).resolve().parent
ARENA = ROOT / "arena"
TEMPLATES = ROOT / "templates"
PORT = int(settings.env("PORT") or "8720")
HOST = settings.env("HOST") or "127.0.0.1"
MAX_BODY = 45 * 1024 * 1024        # also larger Excel or SQLite files (base64)
REQUEST_TIMEOUT_S = 60             # incomplete requests don't hold a thread (streams keep sending)
STATUS_CACHE_S = 15
SQLITE_KEEP_S = 3600
MAX_MODELS_PER_RUN = 30
MAX_DATASETS_PER_RUN = 50
MAX_DELETED_IDS = 20000
CHAT_HISTORY = 16
CHAT_MESSAGE_CHARS = 8000
CHAT_IMAGES = 4
CHAT_IMAGE_CHARS = 8_000_000
CHAT_CONTEXT = 16384
CHAT_MAX_TOKENS = 8192             # the stop button in the browser ends earlier
CHAT_TIMEOUT_S = 600
SYSTEM_PROMPT_CHARS = 6000
PIPELINE_ANSWER_CHARS = 6000
GPU_TEST_OPTIONS = {"num_predict": 4, "num_ctx": 2048}
GPU_TEST_TIMEOUT_S = 600
BASE_MODEL_TAGS = {model["tag"] for model in grading.BASE_MODELS}
# Allowed host names in the browser (protection against DNS rebinding). "*" = all. Example: localhost,myserver.lan
ALLOWED_HOSTS = {host.strip().lower() for host in (settings.env("ALLOWED_HOSTS", "ERLAUBTE_HOSTS") or "localhost,127.0.0.1,[::1]").split(",") if host.strip()}
# Candidates for the automatic search in the wizard: own container, Ollama on the host itself, local
OLLAMA_CANDIDATES = ["http://ollama:11434", "http://host.docker.internal:11434", "http://localhost:11434"]
OLLAMA_URL_PATTERN = re.compile(r"^https?://[\w.\-]+(?::\d{1,5})?/?$|^https?://\[[0-9a-fA-F:]+\](?::\d{1,5})?/?$")
GPU_STATUS_URL_PATTERN = re.compile(r"^https?://[\w.\-\[\]:]+(/[\w./-]*)?$")
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}
STATIC_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}
NDJSON = "application/x-ndjson"
DEFAULT_SYSTEM_PROMPT = ("Du bist ein hilfreicher, genauer Assistent für Schulaufgaben (Klasse 7–11). "
                         "Antworte knapp und auf Deutsch, außer du wirst anders angesprochen.")
SCORING_LABELS = {"choice": "Multiple Choice", "number": "Zahl", "contains": "kurze Antwort", "exact": "exakt", "free": "freie Antwort"}
QUIET_PATHS = {"/api/downloads", "/api/status", "/api/gpu", "/api/settings", "/api/benchmark", "/api/default-system-prompt", "/api/model-view/live",
               "/api/net/session", "/api/net/overview", "/api/net/values", "/api/net/status",
               "/api/net/contrib", "/api/net/pick"}


class HttpError(Exception):
    """Ends a request with this status and {"error": message, **extra}."""

    def __init__(self, status: int, message: str, **extra) -> None:
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra


def first_existing(*paths: Path) -> Path:
    """The frontend files are being renamed; serve whichever name exists."""
    return next((path for path in paths if path.is_file()), paths[0])


# ---------------------------------------------------------------- Ollama status (cached)
class OllamaStatus:
    """Installed models, vision models, GPU label, Ollama version – cached for 15 s (the UI polls it).
    No network request beyond Ollama itself: the latest Ollama release comes from load_check's background cache."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._time = 0.0
        self._data: dict | None = None

    def invalidate(self, *_) -> None:
        with self._lock:
            self._time = 0.0

    def get(self) -> dict:
        with self._lock:
            if self._data and time.time() - self._time < STATUS_CACHE_S:
                return self._data
        data = self._read()
        with self._lock:
            self._data, self._time = data, time.time()
        return data

    @staticmethod
    def _read() -> dict:
        try:
            tags = ollama.get("/api/tags", timeout=4)
        except urllib.error.HTTPError as error:
            return {"ok": False, "error": ollama.read_http_error(error)}
        except (OSError, ValueError) as error:
            return {"ok": False, "error": str(error)}
        installed = {model["name"]: model for model in tags.get("models", [])}
        models = [tag for tag in installed if tag in BASE_MODEL_TAGS] + sorted(tag for tag in installed if tag not in BASE_MODEL_TAGS)
        extra = [{"tag": tag, "size_gb": round(installed[tag].get("size", 0) / 1e9, 2),
                  **{key: catalog.model_info(tag).get(key) for key in ("parameters", "quantization", "family")}}
                 for tag in models if tag not in BASE_MODEL_TAGS]
        return {"ok": bool(models), "models": models, "vision": [tag for tag in models if "vision" in (catalog.model_info(tag).get("capabilities") or [])],
                "extra": extra, "gpu": hardware.label(), "use_grader": bool(settings.grader_key()), "setup_done": bool(settings.get("setup_done")),
                "ollama": load_check.info(), "load_error": load_check.known_failures()}

    def models(self, refresh_if_missing: str | list | None = None) -> list[str]:
        """Installed models; with refresh_if_missing the cache is refreshed once when one of them is missing."""
        installed = self.get().get("models") or []
        wanted = [refresh_if_missing] if isinstance(refresh_if_missing, str) else (refresh_if_missing or [])
        if any(model not in installed for model in wanted):
            self.invalidate()
            installed = self.get().get("models") or []
        return installed


STATUS = OllamaStatus()


def is_known_model(model) -> bool:
    return model in BASE_MODEL_TAGS or model in STATUS.models()


# ---------------------------------------------------------------- request / response helpers
@dataclass
class Request:
    handler: "Handler"
    path: str
    query: dict = field(default_factory=dict)
    body: dict = field(default_factory=dict)

    def arg(self, name: str, default: str = "") -> str:
        return (self.query.get(name) or [default])[0]

    def text(self, name: str, default: str = "", limit: int | None = None) -> str:
        value = str(self.body.get(name) or default).strip()
        return value[:limit] if limit else value

    @property
    def model(self) -> str:
        return str(self.body.get("model") or "")


class NdjsonStream:
    """One JSON object per line, flushed immediately (progress of a pipeline or question)."""

    def __init__(self, handler: "Handler") -> None:
        self.handler = handler
        handler.send_response(200)
        handler.send_header("Content-Type", NDJSON)
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("X-Accel-Buffering", "no")
        handler.end_headers()

    def send(self, **event) -> None:
        self.handler.wfile.write((json.dumps(event, ensure_ascii=False) + "\n").encode())
        self.handler.wfile.flush()

    def step(self, node: str, compute: Callable[[], tuple], input=None):
        """Run one pipeline step: "running", then "finished" with output and short text – or "failed" (and re-raise)."""
        self.send(node=node, status="laeuft")
        started = time.time()
        try:
            output, short = compute()
        except Exception as error:   # shown in the step, then the stream ends with the error
            self.send(node=node, status="fehler", seconds=round(time.time() - started, 2), input=input, output={"error": str(error)}, short="Fehler")
            raise
        self.send(node=node, status="fertig", seconds=round(time.time() - started, 2), input=input, output=output, short=short)
        return output


def _status_from_benchmark(error: Exception) -> HttpError | None:
    if isinstance(error, RuntimeError):
        return HttpError(409, str(error))
    if isinstance(error, ValueError):
        return HttpError(400, str(error))
    if isinstance(error, OSError):
        return HttpError(400, "Speichern fehlgeschlagen (Name oder Datei ungültig).")
    return None


def _status_from_import(error: Exception) -> HttpError | None:
    if isinstance(error, urllib.error.URLError):
        return HttpError(502, f"Quelle nicht erreichbar: {getattr(error, 'reason', error)}")
    if isinstance(error, ValueError):
        return HttpError(400, str(error))
    if isinstance(error, OSError):
        return HttpError(400, "Import fehlgeschlagen: Datei oder Name ungültig.")
    if isinstance(error, RecursionError):
        return HttpError(400, "Import fehlgeschlagen: Datei zu tief verschachtelt.")
    if isinstance(error, (KeyError, TypeError, IndexError)):
        return HttpError(400, f"Import fehlgeschlagen: {str(error)[:200] or type(error).__name__}")
    return None


def _status_from_value(error: Exception) -> HttpError | None:
    return HttpError(400, str(error)) if isinstance(error, ValueError) else None


@dataclass(frozen=True)
class Route:
    handler: Callable[[Request], dict | list | None]
    errors: Callable[[Exception], HttpError | None] = _status_from_value
    needs_model: bool = False          # body.model must be an installed (or base) model
    manages_models: bool = False       # only with "manage models" switched on


# ---------------------------------------------------------------- pages and static files
def page_app(request: Request) -> None:
    request.handler.send_file(ARENA / "app.html", "text/html; charset=utf-8")


def page_setup(request: Request) -> None:
    request.handler.send_file(first_existing(ARENA / "setup.html", ARENA / "einrichtung.html"), "text/html; charset=utf-8")


def redirect_setup(request: Request) -> None:
    query = urlparse(request.handler.path).query
    request.handler.redirect("/setup" + (f"?{query}" if query else ""))


def script_i18n(request: Request) -> None:
    request.handler.send_file(first_existing(ARENA / "i18n.js", ARENA / "sprache.js"), STATIC_TYPES[".js"])


def script_model_view(request: Request) -> None:
    request.handler.send_file(first_existing(ARENA / "model_view.js", ARENA / "innen.js"), STATIC_TYPES[".js"])


def static_file(request: Request) -> None:
    """Split-out frontend files: /static/<name>.js|.css (no subfolders)."""
    name = request.path[len("/static/"):]
    path = ARENA / "static" / name
    if not re.fullmatch(r"[\w.-]+\.(js|css)", name) or not path.is_file():
        raise HttpError(404, "nicht gefunden")
    request.handler.send_file(path, STATIC_TYPES[path.suffix])


def katex_file(request: Request) -> None:
    """Formula rendering (KaTeX, shipped with the project)."""
    name = request.path[len("/vendor/katex/"):]
    content_type = {"katex.min.js": STATIC_TYPES[".js"], "katex.min.css": STATIC_TYPES[".css"]}.get(name) \
        or ("font/woff2" if re.fullmatch(r"fonts/KaTeX_[A-Za-z0-9_-]+\.woff2", name) else None)
    path = ARENA / "vendor" / "katex" / name
    if not content_type or not path.is_file():
        raise HttpError(404, "nicht gefunden")
    request.handler.send_file(path, content_type, cache="max-age=2592000")


def dataset_image(request: Request) -> None:
    """Figure of a task: /image?dataset=<id>&path=<subject>/bilder/<file>"""
    try:
        base = datasets.dataset_folder(request.arg("dataset", datasets.DEMO_ID)).resolve()
    except ValueError:
        raise HttpError(404, "unbekannter Datensatz") from None
    target = (base / request.arg("path")).resolve()
    if base not in target.parents or not target.is_file() or target.suffix.lower() not in IMAGE_TYPES:
        raise HttpError(404, "Bild nicht gefunden")
    request.handler.send_file(target, IMAGE_TYPES[target.suffix.lower()])


def template_file(request: Request) -> None:
    """Example files for own datasets: /templates/example.csv|.jsonl and /templates/<subject>/tasks.json|reference.json (demo)."""
    parts = request.path.split("/")[2:]
    if len(parts) == 1 and parts[0] in ("example.csv", "example.jsonl"):
        path, content_type = TEMPLATES / parts[0], "text/csv; charset=utf-8" if parts[0].endswith(".csv") else NDJSON + "; charset=utf-8"
        download = parts[0]
    elif len(parts) == 2 and re.fullmatch(r"[a-z]+", parts[0]) and parts[1] in ("tasks.json", "reference.json"):
        path, content_type, download = grading.DEMO_DATA / parts[0] / parts[1], "application/json; charset=utf-8", f"{parts[0]}-{parts[1]}"
    else:
        raise HttpError(404, "nicht gefunden")
    if not path.is_file():
        raise HttpError(404, "nicht gefunden")
    request.handler.send_file(path, content_type, download=download)


# ---------------------------------------------------------------- status, settings, hardware
def get_status(request: Request) -> dict:
    return STATUS.get()


def get_default_system_prompt(request: Request) -> dict:
    return {"system": DEFAULT_SYSTEM_PROMPT}


def get_gpu(request: Request) -> dict:
    status = hardware.gpu_status()
    if not status:
        raise HttpError(404, "keine Auslastung verfügbar (GPU-Modus oder GPU-Server, siehe Einrichtung)")
    return status


def get_settings(request: Request) -> dict:
    return {**settings.public(), "base_models": grading.BASE_MODELS, "max_model_gb": hardware.max_model_gb(), "detected": hardware.detect(),
            "sympy_available": tools.sympy_available()}


def _vram_setting(value):
    if value in (None, "", 0):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise HttpError(400, "Grafikspeicher als Zahl in GB angeben") from None
    if not 0 < value <= 256:
        raise HttpError(400, "Grafikspeicher zwischen 1 und 256 GB")
    return value


SETTING_SWITCHES = ("manage_models", "run_code", "setup_done", "show_demo", "tool_calculator", "tool_sympy")


def post_settings(request: Request) -> dict:
    body, changes = request.body, {}
    if "ollama_url" in body:
        url = str(body["ollama_url"]).strip()
        if not OLLAMA_URL_PATTERN.match(url):
            raise HttpError(400, "Ungültige Ollama-Adresse (Beispiel: http://localhost:11434)")
        changes["ollama_url"] = url.rstrip("/")
    if "vram_gb" in body:
        changes["vram_gb"] = _vram_setting(body["vram_gb"])
    if "gpu_status_url" in body:
        url = str(body["gpu_status_url"] or "").strip()
        if url and not GPU_STATUS_URL_PATTERN.match(url):
            raise HttpError(400, "Ungültige Adresse für die Auslastung (Beispiel: http://gpu-server:11435/gpu)")
        changes["gpu_status_url"] = url
        hardware.invalidate_gpu_status()
    if "net_engine_url" in body:
        url = str(body["net_engine_url"] or "").strip()
        if url and not OLLAMA_URL_PATTERN.match(url):
            raise HttpError(400, "Ungültige Adresse der NetView-Engine (Beispiel: http://gpu-server:11436)")
        changes["net_engine_url"] = url.rstrip("/")
    if "gpu_name" in body:
        changes["gpu_name"] = str(body["gpu_name"] or "").strip()[:60]
    if "grader_url" in body:
        url = str(body["grader_url"]).strip()
        if not re.match(r"^https?://\S+$", url) or len(url) > 300:
            raise HttpError(400, "Ungültige Prüfer-Adresse")
        changes["grader_url"] = url
        if url != settings.get("grader_url") and not body.get("grader_key"):
            changes["grader_key"] = ""   # the key belongs to the address: a new address without a new key drops the old key
    if "grader_model" in body:
        changes["grader_model"] = str(body["grader_model"]).strip()[:200]
    if body.get("grader_key"):
        changes["grader_key"] = str(body["grader_key"]).strip()[:500]
    if body.get("grader_key_delete"):
        changes["grader_key"] = ""
    if "kaggle_user" in body:
        changes["kaggle_user"] = str(body["kaggle_user"] or "").strip()[:100]
    if body.get("kaggle_key"):
        changes["kaggle_key"] = str(body["kaggle_key"]).strip()[:200]
    if body.get("kaggle_delete"):
        changes["kaggle_user"], changes["kaggle_key"] = "", ""
    changes.update({key: bool(body[key]) for key in SETTING_SWITCHES if key in body})
    settings.save(changes)
    hardware.invalidate_detection()
    STATUS.invalidate()
    return settings.public()


# ---------------------------------------------------------------- setup wizard
def test_ollama(url: str, timeout: float = 2.5) -> dict:
    url = url.rstrip("/")
    try:
        with urllib.request.urlopen(url + "/api/version", timeout=timeout) as response:
            version = json.load(response).get("version")
        with urllib.request.urlopen(url + "/api/tags", timeout=timeout) as response:
            models = [model["name"] for model in json.load(response).get("models", [])]
        return {"url": url, "ok": True, "version": version, "models": models}
    except urllib.error.HTTPError as error:
        error.close()
        return {"url": url, "ok": False, "error": f"HTTP {error.code}"}
    except (OSError, ValueError) as error:
        return {"url": url, "ok": False, "error": str(getattr(error, "reason", error))[:120]}


def get_setup_search(request: Request) -> dict:
    """Tries the own setting and the usual addresses in parallel."""
    urls = list(dict.fromkeys([ollama.ollama_url()] + OLLAMA_CANDIDATES))
    with ThreadPoolExecutor(len(urls)) as pool:
        results = list(pool.map(test_ollama, urls))
    return {"current": ollama.ollama_url(), "candidates": results, "in_container": Path("/.dockerenv").exists()}


def post_setup_ollama(request: Request) -> dict:
    hardware.invalidate_detection()
    url = request.text("url")
    if not OLLAMA_URL_PATTERN.match(url):
        raise HttpError(400, "Ungültige Adresse (Beispiel: http://localhost:11434)")
    return test_ollama(url, timeout=5)


def post_setup_gpu_status(request: Request) -> dict:
    hardware.invalidate_detection()
    url = request.text("url")
    if not GPU_STATUS_URL_PATTERN.match(url):
        raise HttpError(400, "Ungültige Adresse")
    try:
        with urllib.request.urlopen(url, timeout=4) as response:
            now = hardware.normalize_gpu_status(json.load(response))["now"]
        return {"ok": True, "name": now["name"], "vram_max_gb": now["vram_max_gb"], "utilization": now["utilization"]}
    except urllib.error.HTTPError as error:
        error.close()
        return {"ok": False, "error": f"HTTP {error.code}"}
    except (OSError, ValueError, KeyError, TypeError) as error:
        return {"ok": False, "error": str(getattr(error, "reason", error))[:120]}


def post_setup_pull(request: Request) -> dict:
    model = request.model
    if model not in BASE_MODEL_TAGS:
        raise HttpError(400, "Im Assistenten lassen sich nur die Basismodelle laden.")
    return downloads.start(model, request.text("title", limit=80))


def post_setup_gpu_test(request: Request) -> dict:
    model = request.model
    if model not in STATUS.models(refresh_if_missing=model):
        raise HttpError(400, "Modell ist nicht installiert.")
    started = time.time()
    try:
        ollama.post("/api/generate", {"model": model, "prompt": "Antworte mit OK.", "stream": False, "keep_alive": "5m", "options": GPU_TEST_OPTIONS},
                    timeout=GPU_TEST_TIMEOUT_S)
        loaded = next((item for item in ollama.get("/api/ps", timeout=5).get("models", []) if item.get("name") == model), {})
    except urllib.error.HTTPError as error:
        raise HttpError(502, f"Ollama: {ollama.read_http_error(error)}") from None
    except (OSError, ValueError) as error:
        raise HttpError(502, f"Ollama: {error}") from None
    total, vram = loaded.get("size", 0), loaded.get("size_vram", 0)
    return {"model": model, "seconds": round(time.time() - started, 1), "total_gb": round(total / 1024**3, 2),
            "vram_gb": round(vram / 1024**3, 2), "gpu_share": round(vram / total, 2) if total else 0}


def post_setup_reset(request: Request) -> dict:
    if request.text("confirmation").lower() != "zurücksetzen":
        raise HttpError(400, "Bitte zur Bestätigung „zurücksetzen“ eintippen.")
    benchmark.delete_everything()   # RuntimeError while a run is active → 409
    settings.reset()
    imports.clear_pending()
    SQLITE_UPLOADS.clear()
    hardware.invalidate_detection()
    STATUS.invalidate()
    return {"ok": True}


def post_setup_grader_test(request: Request) -> dict:
    key = grader.api_key()
    if not key:
        raise HttpError(400, "Kein Schlüssel hinterlegt.")
    started = time.time()
    try:
        response = grader.request({"model": grader.model(), "messages": [{"role": "user", "content": "Antworte nur mit: OK"}],
                                   "max_tokens": 200, "temperature": 0}, key)
    except urllib.error.HTTPError as error:
        with error:
            raise HttpError(502, f"API antwortet mit {error.code}: {error.read().decode(errors='replace')[:160]}") from None
    except (OSError, ValueError, RuntimeError) as error:
        raise HttpError(502, f"API nicht erreichbar: {error}") from None
    text = (response.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    return {"ok": True, "answer": text.strip()[:80], "seconds": round(time.time() - started, 1)}


# ---------------------------------------------------------------- downloads and models
def get_downloads(request: Request) -> dict:
    return {"downloads": downloads.list_downloads()}


def post_downloads_cancel(request: Request) -> dict:
    return {"ok": downloads.cancel(request.model)}


def post_downloads_remove(request: Request) -> dict:
    downloads.remove(request.model)
    return {"ok": True}


def _loaded_models() -> dict:
    try:
        return {item.get("name"): {"vram_gb": round(item.get("size_vram", 0) / 1024**3, 2), "total_gb": round(item.get("size", 0) / 1024**3, 2)}
                for item in ollama.get("/api/ps", timeout=3).get("models", [])}
    except (OSError, ValueError):
        return {}   # Ollama busy or unreachable: shown as "not loaded"


def get_models(request: Request) -> dict:
    """Installed models with profile and memory state."""
    STATUS.invalidate()
    installed = STATUS.models()
    loaded, hints, failures = _loaded_models(), catalog.hints(installed), load_check.known_failures()
    return {"models": [{**catalog.model_info(tag), "loaded": loaded.get(tag), **hints.get(tag, {}), "load_error": failures.get(tag)} for tag in installed],
            "ollama": load_check.info()}


def post_models_probe(request: Request) -> dict:
    """Can Ollama load the model (e.g. after an Ollama update)?"""
    if benchmark.JOB.get("running"):
        raise HttpError(409, "Während ein Benchmark läuft, wird nicht geprüft.")
    result = load_check.probe(request.model)
    STATUS.invalidate()
    return {"load_error": result, "ollama": load_check.info()}


def post_models_delete(request: Request) -> dict:
    model = request.model
    if model not in STATUS.models():
        raise HttpError(400, "Modell ist nicht installiert.")
    delete = urllib.request.Request(ollama.ollama_url() + "/api/delete", data=json.dumps({"model": model}).encode(), method="DELETE",
                                    headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(delete, timeout=30) as response:
            response.read()
    except urllib.error.HTTPError as error:
        raise HttpError(502, f"Ollama: {ollama.read_http_error(error)}") from None
    STATUS.invalidate()
    return {"ok": True}


def get_logo(request: Request) -> None:
    """Vendor logo from Hugging Face: /api/logo?org=Qwen"""
    owner = request.arg("org")
    logo = huggingface.logo(owner) if huggingface.is_valid_logo_owner(owner) else None
    if not logo:
        raise HttpError(404, "kein Logo")
    request.handler.send_bytes(logo[0], logo[1], cache="max-age=604800")


def _hugging_face(compute: Callable[[], dict | list]) -> dict | list:
    try:
        return compute()
    except urllib.error.HTTPError as error:
        error.close()
        raise HttpError(502, f"Hugging Face nicht erreichbar: HTTP {error.code}") from None
    except (OSError, ValueError, KeyError) as error:
        raise HttpError(502, f"Hugging Face nicht erreichbar: {error}") from None


def get_hf_search(request: Request) -> dict:
    sort = request.arg("sort", "beliebt")
    return _hugging_face(lambda: huggingface.search(request.arg("q")[:80], sort if sort in huggingface.SORTS else "beliebt"))


def get_hf_suggestions(request: Request) -> list:
    return _hugging_face(huggingface.suggestions)


def get_hf_files(request: Request) -> dict:
    repo = request.arg("repo")
    if not huggingface.is_repo_name(repo) or huggingface.BLOCKED.search(repo):
        raise HttpError(400, "ungültiges oder gesperrtes Repo")
    return _hugging_face(lambda: huggingface.files_that_fit(repo))


def post_hf_download(request: Request) -> dict:
    repo, quant = request.text("repo"), request.text("quant")
    if not huggingface.is_repo_name(repo) or (quant and not re.fullmatch(r"[\w.-]+", quant)):
        raise HttpError(400, "ungültige Angaben")
    if huggingface.BLOCKED.search(repo):
        raise HttpError(400, "Dieses Modell ist für die Demo gesperrt.")
    files = _hugging_face(lambda: huggingface.repo(repo))["files"]
    file = next((item for item in files if item["quant"].lower() == quant.lower()), None)
    if not file or not file["fits"]:
        raise HttpError(400, f"Zu groß für deine Grafikkarte (max. {hardware.max_model_gb():g} GB, siehe Einrichtung).")
    return downloads.start(f"hf.co/{repo}" + (f":{quant}" if quant else ""), request.text("title", limit=80))


# ---------------------------------------------------------------- benchmark, datasets, results, runs
def get_benchmark(request: Request) -> dict:
    dataset = request.arg("dataset", datasets.DEMO_ID)
    try:
        results = benchmark.results(dataset)
    except ValueError:
        dataset, results = datasets.DEMO_ID, benchmark.results(datasets.DEMO_ID)
    return {"job": benchmark.job_status(), "datasets": datasets.list_datasets(), "dataset": dataset, "results": results}


def post_benchmark_start(request: Request) -> dict:
    models = [str(model) for model in (request.body.get("models") or [])][:MAX_MODELS_PER_RUN]
    if not models:
        raise HttpError(400, "Wähle mindestens ein Modell.")
    missing = [model for model in models if model not in STATUS.models(refresh_if_missing=models)]
    if missing and STATUS.get().get("error"):   # not reachable at all (not just without models)
        raise HttpError(502, "Ollama ist nicht erreichbar – prüfe die Verbindung (Zahnrad → Verbindung).")
    if missing:
        raise HttpError(400, f"Nicht in deinem Ollama installiert: {', '.join(missing)}")
    chosen = [str(item) for item in (request.body.get("datasets") or [])][:MAX_DATASETS_PER_RUN] or request.text("dataset", datasets.DEMO_ID)
    limits, use_grader = request.body.get("limits"), request.body.get("use_grader")
    return benchmark.start_run(chosen, models, [str(mode) for mode in (request.body.get("modes") or [])], recompute=request.body.get("recompute") is True,
                               limits=limits if isinstance(limits, dict) else None, use_grader=use_grader if isinstance(use_grader, bool) else None,
                               resume_run_id=request.text("resume_run_id") or None)


def post_benchmark_stop(request: Request) -> dict:
    benchmark.stop_run()
    return benchmark.job_status()


def get_dataset_content(request: Request) -> dict:
    dataset = request.arg("id", datasets.DEMO_ID)
    try:
        return {"id": dataset, "tasks": datasets.task_list(dataset)}
    except ValueError as error:
        raise HttpError(404, str(error)) from None


def post_dataset_upload(request: Request) -> dict:
    name = request.text("name")
    if not name:
        raise HttpError(400, "Gib dem Datensatz einen Namen.")
    return datasets.save_upload(name, request.body.get("files") or [])


def post_dataset_delete(request: Request) -> dict:
    datasets.delete_dataset(request.text("dataset"))
    return {"ok": True}


def post_entries_delete(request: Request) -> dict:
    return benchmark.delete_entries(request.text("dataset"), list(request.body.get("ids") or [])[:MAX_DELETED_IDS])


def post_entries_restore(request: Request) -> dict:
    return datasets.restore_entries(request.text("dataset"), request.text("token"))


def post_results_delete(request: Request) -> dict:
    benchmark.delete_result(request.text("dataset"), request.model)
    return {"ok": True}


def get_runs(request: Request) -> list:
    return benchmark.list_runs()


def get_run_detail(request: Request) -> dict:
    try:
        return benchmark.run_results(request.arg("id"))
    except ValueError as error:
        raise HttpError(404, str(error)) from None


def post_runs_delete(request: Request) -> dict:
    return benchmark.delete_run(request.text("id"), request.model or None)


# ---------------------------------------------------------------- grader and model view
def get_grader_status(request: Request) -> dict:
    return grader.status(request.arg("refresh") == "1")


def post_grader_review_chat(request: Request) -> dict:
    try:
        return grader.review_chat(request.body)
    except ValueError:
        raise
    except urllib.error.HTTPError as error:
        error.close()
        raise HttpError(502, f"Prüfer nicht erreichbar: HTTP {error.code}") from None
    except (OSError, RuntimeError, KeyError, TypeError) as error:
        raise HttpError(502, f"Prüfer nicht erreichbar: {error}") from None


def get_model_view_live(request: Request) -> dict:
    try:
        since = int(request.arg("since", "0"))
    except ValueError:
        since = 0
    return model_view.live_since(since, request.arg("boot") or None)


def get_model_view_architecture(request: Request) -> dict:
    try:
        return model_view.architecture(request.arg("model"))
    except urllib.error.HTTPError as error:
        raise HttpError(502, f"Aufbau nicht lesbar: {ollama.read_http_error(error)}") from None
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise HttpError(502, f"Aufbau nicht lesbar: {error}") from None


# ---------------------------------------------------------------- net view (NetView engine)
def _status_from_engine(error: Exception) -> HttpError | None:
    if isinstance(error, net_view.EngineError):
        return HttpError(error.status if error.status in (400, 404, 409, 503) else 502, str(error))
    return _status_from_value(error)


def get_net_status(request: Request) -> dict:
    return net_view.status()


def post_net_session(request: Request) -> dict:
    # the engine and Ollama share the graphics card: a running benchmark keeps it; otherwise Ollama's models make room
    if benchmark.JOB.get("running"):
        raise HttpError(409, "Ein Benchmark läuft und braucht die Grafikkarte – die Ansicht „Neuronales Netz“ geht, sobald er fertig oder angehalten ist.")
    ollama.unload_all()
    return net_view.start(request.model, request.body.get("messages"), request.body.get("max_tokens"), bool(request.body.get("think")),
                          request.text("system", limit=net_view.MAX_PROMPT_CHARS))


def get_net_session(request: Request) -> dict:
    return net_view.session(request.arg("since", "0"), request.arg("schemas", "0"))


def get_net_overview(request: Request) -> None:
    request.handler.send_bytes(net_view.overview(request.arg("step", "0"), request.arg("pos", "-1"), request.arg("bins", "128")),
                               "application/octet-stream", "no-store")


def get_net_contrib(request: Request) -> dict:
    return net_view.contrib(request.arg("step", "0"), request.arg("node", "0"), request.arg("pos", "-1"), request.arg("rows", "16"),
                            request.arg("cols", "16"), request.arg("ids", ""))


def get_net_pick(request: Request) -> dict:
    return net_view.pick(request.arg("step", "0"), request.arg("node", "0"), request.arg("pos", "-1"), request.arg("ids", ""), request.arg("top", "0"))


def get_net_values(request: Request) -> None:
    body, headers = net_view.values(request.arg("step", "0"), request.arg("node", "0"), request.arg("pos", "-1"),
                                    request.arg("from", "0"), request.arg("count", "65536"))
    handler = request.handler
    handler.send_response(200)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    for name, value in headers.items():
        handler.send_header(name, value)
    handler.end_headers()
    handler.wfile.write(body)


# ---------------------------------------------------------------- imports
class SqliteUploads:
    """Uploaded SQLite files waiting for a table choice: id → (temporary path, time); deleted after an hour."""

    def __init__(self) -> None:
        self._files: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    def remember(self, path: str) -> str:
        now = time.time()
        with self._lock:
            for key, (old_path, stamp) in list(self._files.items()):
                if now - stamp > SQLITE_KEEP_S:
                    shutil.rmtree(Path(old_path).parent, ignore_errors=True)
                    del self._files[key]
            upload_id = uuid.uuid4().hex[:12]
            self._files[upload_id] = (path, now)
        return upload_id

    def path(self, upload_id: str) -> str | None:
        with self._lock:
            return (self._files.get(upload_id) or (None,))[0]

    def clear(self) -> None:
        with self._lock:
            for path, _ in self._files.values():
                shutil.rmtree(Path(path).parent, ignore_errors=True)
            self._files.clear()


SQLITE_UPLOADS = SqliteUploads()


def unique_dataset_name(name: str) -> str:
    """A dataset name that isn't taken yet (name, name (2), …)."""
    name = (name or "Datensatz").strip()[:70] or "Datensatz"
    taken = {item["name"] for item in datasets.list_datasets()} | {item["id"] for item in datasets.list_datasets()}
    candidate, number = name, 2
    while candidate in taken or datasets.slug(candidate) in taken:
        candidate, number = f"{name} ({number})", number + 1
    return candidate


def _is_sqlite(name: str, data: bytes) -> bool:
    return name.lower().endswith((".db", ".sqlite", ".sqlite3")) or data[:15] == b"SQLite format 3"


def _sqlite_choice(name: str, data: bytes) -> dict:
    path, tables = imports.sqlite_tables(data)
    return {"kind": "sqlite", "sqlite_id": SQLITE_UPLOADS.remember(path), "tables": tables, "name": name}


def _decode(value) -> bytes:
    return base64.b64decode(str(value).split(",")[-1])


def post_import_file(request: Request) -> dict:
    name = request.text("name", "datei")
    data = _decode(request.body["data"]) if request.body.get("data") else str(request.body.get("text") or "").encode()
    images = {}
    for image in request.body.get("images") or []:
        try:
            images[Path(str(image.get("name"))).name] = _decode(image["image"])
        except (ValueError, KeyError, TypeError, AttributeError):
            continue   # an unreadable image is skipped, the questions still import
    if _is_sqlite(name, data):
        return _sqlite_choice(name, data)
    rows = imports.read_file(name, data)
    if not rows:
        raise HttpError(400, f"{name}: keine Zeilen gefunden")
    preview = imports.preview(rows, name)
    if preview["suggestion"].get("question") and preview["suggestion"].get("answer"):
        saved = datasets.save_question_list(unique_dataset_name(re.sub(r"\.[^.]+$", "", name)), questions.normalize_with(rows, preview["suggestion"]), images)
        return {"kind": "saved", "dataset": saved, "preview": preview}
    return {"kind": "preview", "preview": preview}


def post_import_sqlite(request: Request) -> dict:
    path = SQLITE_UPLOADS.path(request.text("sqlite_id"))
    if not path:
        raise HttpError(400, "SQLite-Datei abgelaufen – bitte erneut hineinziehen.")
    rows = imports.sqlite_read(path, request.body.get("table"), request.body.get("query"))
    return imports.preview(rows, "SQLite · " + (request.body.get("table") or "Abfrage"))


def post_import_url(request: Request) -> dict:
    name, data = imports.load_url(request.text("url"))
    rows = imports.read_file(name, data)
    if not rows:
        raise HttpError(400, "Unter dem Link wurden keine Tabellenzeilen gefunden (CSV, Excel, JSON oder JSONL).")
    return imports.preview(rows, name)


def post_import_hf_splits(request: Request) -> dict:
    return {"splits": imports.hf_splits(request.text("dataset"))}


def post_import_hf(request: Request) -> dict:
    dataset = request.text("dataset")
    rows = imports.hf_rows(dataset, request.text("config", "default"), request.text("split", "test"), int(request.body.get("count") or 200))
    if not rows:
        raise HttpError(400, "Keine Zeilen geladen – Teil (Split) prüfen.")
    return imports.preview(rows, f"{dataset} · {request.body.get('split')}")


def post_import_db(request: Request) -> dict:
    rows = databases.read(request.body)
    if not rows:
        raise HttpError(400, "Die Abfrage hat keine Zeilen geliefert.")
    kind = databases.KIND_BY_ID[str(request.body.get("kind") or request.body.get("art"))]["name"]
    location = request.body.get("database") or request.body.get("collection") or ""
    return imports.preview(rows, f"{kind} · {location}".strip(" ·"))


def post_import_kaggle_search(request: Request) -> dict:
    return {"results": imports.kaggle_search(request.text("q"), request.text("sort", "votes"))}


def post_import_kaggle_files(request: Request) -> dict:
    return imports.kaggle_files(request.text("ref"))


def post_import_kaggle(request: Request) -> dict:
    name, data = imports.kaggle_file(request.text("ref"), request.text("file"))
    if _is_sqlite(name, data):
        return _sqlite_choice(name, data)
    rows = imports.read_file(name, data)
    if not rows:
        raise HttpError(400, f"{name}: keine Tabellenzeilen gefunden")
    return {"kind": "preview", "preview": imports.preview(rows, f"Kaggle · {name}")}


def post_import_apply(request: Request) -> dict:
    rows, source = imports.fetch(request.text("import_id"))
    items = questions.normalize_with(rows, request.body.get("mapping") or {})
    if request.body.get("count"):
        items = items[:max(1, int(request.body["count"]))]
    return datasets.save_question_list(unique_dataset_name(request.text("name") or source), items)


# ---------------------------------------------------------------- chat
def _chat_history(messages) -> list[dict]:
    history = []
    for message in (messages or [])[-CHAT_HISTORY:]:
        if message.get("role") not in ("user", "assistant"):
            continue
        entry = {"role": message["role"], "content": str(message.get("content", ""))[:CHAT_MESSAGE_CHARS]}
        if message.get("images"):
            entry["images"] = [str(image)[:CHAT_IMAGE_CHARS] for image in message["images"][:CHAT_IMAGES]]
        history.append(entry)
    return history


def post_chat(request: Request) -> None:
    """Free chat, streamed straight from Ollama, framed by a "before" and an "after" line (for the flow graph)."""
    model, history = request.model, _chat_history(request.body.get("messages"))
    try:
        temperature = min(max(float(request.body.get("temperature", 0.3)), 0.0), 2.0)
    except (TypeError, ValueError):
        raise HttpError(400, "ungültige Temperatur") from None
    body = {"model": model, "stream": True, "think": bool(request.body.get("think")), "keep_alive": ollama.KEEP_ALIVE,
            "options": {"temperature": temperature, "num_ctx": CHAT_CONTEXT, "num_predict": CHAT_MAX_TOKENS}, "messages": history}
    # system prompt: own text, "standard" (school assistant) or none at all (empty)
    system = DEFAULT_SYSTEM_PROMPT if request.body.get("system_mode") == "standard" else request.text("system", limit=SYSTEM_PROMPT_CHARS)
    if system:
        body["messages"] = [{"role": "system", "content": system}] + history
    loaded_before = _loaded_models()
    chat_request = urllib.request.Request(ollama.ollama_url() + "/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        response = urllib.request.urlopen(chat_request, timeout=CHAT_TIMEOUT_S)
    except urllib.error.HTTPError as error:   # Ollama answered, but with an error → pass the message on
        text = ollama.read_http_error(error)
        if load_check.classify(text):
            load_check.remember_failure(model, text)
            raise HttpError(502, load_check.reason(text), load_error=True) from None
        raise HttpError(502, f"Ollama: {text[:200]}") from None
    except urllib.error.URLError as error:
        raise HttpError(502, f"Ollama nicht erreichbar ({error.reason})") from None
    with response:
        stream = NdjsonStream(request.handler)
        stream.send(before={"loaded": model in loaded_before, "unloaded": [tag for tag in loaded_before if tag != model],
                            "images": sum(len(message.get("images", [])) for message in history), "messages": len(body["messages"]),
                            "think": body["think"], "options": body["options"], "system": system, "model": catalog.model_info(model),
                            "url": "POST /api/chat (Ollama, Streaming)"})
        try:
            for line in response:
                request.handler.wfile.write(line)
                request.handler.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            return   # the browser stopped → closing the Ollama connection makes the model stop
    after = {}
    try:
        for item in ollama.get("/api/ps", timeout=3).get("models", []):
            if item.get("name") == model:
                after = {"vram_gb": round(item.get("size_vram", 0) / 1024**3, 2), "total_gb": round(item.get("size", 0) / 1024**3, 2),
                         "context": item.get("context_length"), "kept_until": item.get("expires_at")}
    except (OSError, ValueError):
        pass   # memory state after the answer is optional
    stream.send(after=after)


# ---------------------------------------------------------------- question benchmark: ask one question (NDJSON steps)
def post_question(request: Request) -> None:
    model = request.model
    content = datasets.load_dataset(request.text("dataset"))
    question = (content.get("questions") or {}).get(request.body.get("question_id"))
    if not question:
        raise HttpError(400, "unbekannte Frage")
    stream = NdjsonStream(request.handler)
    try:
        label = SCORING_LABELS[question["scoring"]]
        stream.send(node="frage", status="fertig", short=(question.get("topic") + " · " if question.get("topic") else "") + label,
                    input={"dataset": request.body.get("dataset")}, output=question)
        image = None
        if question.get("image"):
            image_path = content["folder"] / question["image"]
            if request.body.get("image", True) and ollama.supports_images(model) and image_path.is_file():
                image = str(image_path)
                stream.send(node="abbildung", status="fertig", short=f"Bild an das Modell gesendet ({round(image_path.stat().st_size / 1024)} KB)",
                            output={"image": question["image"]})
            else:
                reason = "Modell kann keine Bilder lesen" if not ollama.supports_images(model) else "Schalter aus"
                stream.send(node="abbildung", status="fertig", short="Bild nicht gesendet – " + reason)
        else:
            stream.send(node="abbildung", status="aus", short="keine Abbildung")
        stream.send(node="antworten", status="laeuft")
        started = time.time()
        result = questions.answer_question(model, question, image, think=bool(request.body.get("think")))
        stream.send(node="antworten", status="fertig", seconds=round(time.time() - started, 2), short=f"„{result['answer'][:60]}“",
                    input={"messages": questions.build_prompt(question, bool(image))},
                    output={"answer": result["answer"], "valid": result["valid"], "tokens": result.get("tokens_out")})
        stream.send(node="wertung", status="fertig", short=("richtig" if result["correct"] else "falsch") + " · " + label,
                    output={"expected": question["answer"], "actual": result["answer"], "scoring": result["scoring"],
                            "explanation": result.get("explanation"), "estimated": result.get("estimated")})
        stream.send(done=True, result={**result, "expected": question["answer"], "image": bool(image), "label": label})
    except Exception as error:   # the stream has started: report any failure as the last line instead of a broken response
        stream.send(done=True, error=str(error))


# ---------------------------------------------------------------- grading pipeline (one student answer, live)
def _verdict(points: float, max_points: float) -> str:
    return "richtig" if points == max_points else ("falsch" if points == 0 else "teilweise")


def post_pipeline(request: Request) -> None:
    content = datasets.load_dataset(request.text("dataset", datasets.DEMO_ID))
    if content["kind"] != "grading":
        raise HttpError(400, "Der Datensatz enthält keine Bewertungsaufgaben.")
    task = content["tasks"].get(request.body.get("task_id"))
    if not task:
        raise HttpError(400, "unbekannte Aufgabe")
    _GradingPipeline(request, task, content).run()


class _GradingPipeline:
    """Load → figure → (solve) → (tool) → grade → grade by code → entry → reference → comparison, one NDJSON event per step."""

    def __init__(self, request: Request, task: dict, content: dict) -> None:
        body = request.body
        self.request, self.task, self.content, self.model = request, task, content, request.model
        self.think = bool(body.get("think"))
        self.has_image = bool(task.get("image_files"))
        self.with_image = bool(body.get("image")) and self.has_image and ollama.supports_images(self.model)
        self.answer = str(body.get("answer", ""))[:PIPELINE_ANSWER_CHARS]
        answer_id = body.get("answer_id") if body.get("answer_id") in content["answers"] else None
        if answer_id and content["answers"][answer_id]["student_answer"].strip() != self.answer.strip():
            answer_id = None   # edited → own answer, no reference
        self.answer_id = answer_id
        self.reference = content["answers"][answer_id]["reference"] if answer_id else None
        self.entry = {**task, "student_answer": self.answer}
        self.stream: NdjsonStream | None = None

    def run(self) -> None:
        self.stream = NdjsonStream(self.request.handler)
        try:
            self._load()
            self._figure()
            own_solution = self._solve()
            tool_result = self._tool(own_solution)
            graded = self._grade(own_solution, tool_result)
            if not graded.get("valid"):
                self.stream.send(node="note", status="fehler", short="kein gültiges JSON", output={"raw": graded.get("raw")})
                self.stream.send(done=True, result={**graded, "max_points": self.task["max_points"], "grade": None, "image": self.with_image},
                                 reference=self.reference)
                return
            self._grade_by_code(graded)
            self._compare(graded)
            self.stream.send(done=True, result={**graded, "max_points": self.task["max_points"], "image": self.with_image}, reference=self.reference)
        except Exception as error:   # the stream has started: report any failure as the last line
            self.stream.send(done=True, error=str(error))

    def _load(self) -> None:
        """Only what a student sees as well (tasks.json)."""
        task = self.task
        public = {"task_id": task["task_id"], "subject": task["subject"], "topic": task.get("topic"), "task": task["task_text"],
                  "hint": task.get("hint"), "max_points": task["max_points"]}
        student = {"id": self.answer_id or "eigene Eingabe", "answer": self.answer, **({"ocr": self.request.body["ocr"]} if self.request.body.get("ocr") else {})}
        self.stream.step("laden", lambda: ({"task": public, "student_answer": student},
                                           f"{task['task_id']} · {task['max_points']} P." + (" · mit Abbildung" if task.get("images") else "")),
                         input={"dataset": self.request.body.get("dataset") or datasets.DEMO_ID, "task_id": task["task_id"]})

    def _figure(self) -> None:
        """Real image or only the text description?"""
        if not self.has_image:
            self.stream.send(node="abbildung", status="aus", short="keine Abbildung")
            return
        files = self.task["image_files"]
        size_kb = round(sum(Path(file).stat().st_size for file in files if Path(file).is_file()) / 1024)
        if self.with_image:
            self.stream.send(node="abbildung", status="fertig", short=f"{len(files)} Bild an das Modell gesendet ({size_kb} KB)",
                             input={"mode": "Bild"}, output={"images": [Path(file).name for file in files], "size_kb": size_kb})
        else:
            reason = "Modell kann keine Bilder lesen" if self.request.body.get("image") else "Schalter „Bild senden“ ist aus"
            self.stream.send(node="abbildung", status="fertig", short="nur als Textbeschreibung – Bild nicht gesehen",
                             input={"mode": "Beschreibung", "reason": reason},
                             output={"descriptions": [figure.get("description") for figure in self.task.get("figures", [])]})

    def _solve(self) -> dict | None:
        body = self.request.body
        if not body.get("solve") or body.get("model_solution"):
            self.stream.send(node="loesen", status="aus")
            return None
        return self.stream.step("loesen", lambda: ((solution := grading.solve(self.model, self.entry, think=self.think, with_image=self.with_image)),
                                                   f"Ergebnis: {str(solution.get('final_result'))[:40]}"),
                                input={"model": self.model, "think": self.think, "messages": grading.prompt_solve(self.entry)})

    def _tool(self, own_solution: dict | None) -> dict | None:
        body = self.request.body
        if not body.get("with_tools") or body.get("model_solution"):
            self.stream.send(node="werkzeug", status="aus")
            return None
        code_allowed = bool(settings.get("run_code"))   # code from datasets is as foreign as own input
        entry = self.entry
        return self.stream.step("werkzeug", lambda: ((result := tools.check_answer(entry["subject"], entry.get("task_type", ""), self.answer, own_solution,
                                                                                    code_allowed=code_allowed)),
                                                     (result["tool"] or "kein Werkzeug") + ": " + result["summary"][:60]),
                                input={"subject": entry["subject"], "own_solution_code": (own_solution or {}).get("code"),
                                       "test_inputs": (own_solution or {}).get("test_inputs")})

    def _grade(self, own_solution: dict | None, tool_result: dict | None) -> dict:
        task, entry = self.task, self.entry
        examples = None
        if self.request.body.get("examples"):
            examples = [other for other in self.content["entries"] if other["subject"] == task["subject"] and other["task_id"] != task["task_id"]][::7][:2]

        def short(result: dict) -> str:
            return f"{result.get('points')} von {task['max_points']} P." if result.get("valid") else "kein gültiges Ergebnis (2 Versuche)"
        if self.request.body.get("model_solution"):
            messages = grading.build_prompt(entry)
            compute = lambda: ((result := grading.grade_with_solution(self.model, entry, think=self.think, with_image=self.with_image)), short(result))
        else:
            messages = grading.prompt_blind(entry, own_solution, tool_result, examples)
            compute = lambda: ((result := grading.grade_blind(self.model, entry, own_solution, tool_result, examples, think=self.think,
                                                              with_image=self.with_image)), short(result))
        return self.stream.step("bewerten", compute, input={"model": self.model, "think": self.think,
                                                            "json_schema": grading.json_schema(task["max_points"]), "messages": messages})

    def _grade_by_code(self, graded: dict) -> None:
        max_points = self.task["max_points"]
        percent = round(graded["points"] / max_points * 100)
        stated = "" if graded.get("grade_model") == graded["grade"] else f" (Modell sagte {graded.get('grade_model')})"
        self.stream.step("note", lambda: ({"grade": graded["grade"], "calculation": f"{graded['points']} / {max_points} = {percent} % → Note {graded['grade']}",
                                           "grade_key": grading.GRADE_TEXT, "grade_stated": graded.get("grade_model")},
                                          f"{percent} % → Note {graded['grade']}{stated}"),
                         input={"points": graded["points"], "max_points": max_points})
        entry = {"answer_id": self.answer_id or "eigene-eingabe", "verdict": _verdict(graded["points"], max_points), "points": graded["points"],
                 "feedback": graded["feedback"]}
        self.stream.step("ergebnis", lambda: (entry, f"„{graded['feedback'][:50]}…“"), input={"answer_id": self.answer_id or "eigene Eingabe"})
        self.entry_record = entry

    def _compare(self, graded: dict) -> None:
        if not self.reference:
            self.stream.send(node="referenz", status="aus", short="eigene Antwort – keine Referenz")
            self.stream.send(node="vergleich", status="aus", short="eigene Antwort – keine Referenz")
            return
        reference, answer = self.reference, self.content["answers"][self.answer_id]
        self.stream.step("referenz", lambda: ({"model_solution": answer["model_solution"], "rubric": answer["rubric"], "reference_grading": reference},
                                              f"Referenz: {reference['points']} P. → Note {reference['grade']}"),
                         input={"file": "reference.json", "answer_id": self.answer_id})
        deviation = abs(graded["grade"] - reference["grade"])
        self.stream.step("vergleich", lambda: ({"grade_ai": graded["grade"], "grade_reference": reference["grade"], "deviation": deviation,
                                                "hit": deviation == 0, "within_one": deviation <= 1},
                                               "Treffer" if deviation == 0 else ("1 Note daneben" if deviation == 1 else f"{deviation} Noten daneben")),
                         input={"ai": self.entry_record, "reference": reference})


# ---------------------------------------------------------------- route table
GET_ROUTES: dict[str, Route] = {
    "/": Route(page_app), "/index.html": Route(page_app),
    "/setup": Route(page_setup), "/setup/": Route(page_setup),
    "/einrichtung": Route(redirect_setup), "/einrichtung/": Route(redirect_setup),
    "/i18n.js": Route(script_i18n), "/model_view.js": Route(script_model_view),
    "/image": Route(dataset_image),
    "/api/status": Route(get_status),
    "/api/settings": Route(get_settings),
    "/api/default-system-prompt": Route(get_default_system_prompt),
    "/api/gpu": Route(get_gpu),
    "/api/setup/search": Route(get_setup_search),
    "/api/downloads": Route(get_downloads),
    "/api/models": Route(get_models),
    "/api/logo": Route(get_logo),
    "/api/hf/search": Route(get_hf_search), "/api/hf/files": Route(get_hf_files), "/api/hf/suggestions": Route(get_hf_suggestions),
    "/api/benchmark": Route(get_benchmark),
    "/api/datasets/content": Route(get_dataset_content),
    "/api/runs": Route(get_runs), "/api/runs/detail": Route(get_run_detail),
    "/api/grader/status": Route(get_grader_status),
    "/api/model-view/live": Route(get_model_view_live), "/api/model-view/architecture": Route(get_model_view_architecture),
    "/api/net/status": Route(get_net_status), "/api/net/session": Route(get_net_session, errors=_status_from_engine),
    "/api/net/overview": Route(get_net_overview, errors=_status_from_engine), "/api/net/values": Route(get_net_values, errors=_status_from_engine),
    "/api/net/contrib": Route(get_net_contrib, errors=_status_from_engine), "/api/net/pick": Route(get_net_pick, errors=_status_from_engine),
    "/api/import/kaggle/templates": Route(lambda request: {"templates": imports.KAGGLE_TEMPLATES}),
    "/api/import/hf/templates": Route(lambda request: {"templates": imports.HF_TEMPLATES}),
    "/api/import/db/kinds": Route(lambda request: {"kinds": databases.public()}),
}
GET_PREFIXES: dict[str, Route] = {"/static/": Route(static_file), "/vendor/katex/": Route(katex_file), "/templates/": Route(template_file)}

POST_ROUTES: dict[str, Route] = {
    "/api/settings": Route(post_settings),
    "/api/setup/ollama": Route(post_setup_ollama), "/api/setup/gpu-status": Route(post_setup_gpu_status),
    "/api/setup/pull": Route(post_setup_pull), "/api/setup/gpu-test": Route(post_setup_gpu_test),
    "/api/setup/reset": Route(post_setup_reset, errors=_status_from_benchmark), "/api/setup/grader-test": Route(post_setup_grader_test),
    "/api/downloads/cancel": Route(post_downloads_cancel), "/api/downloads/remove": Route(post_downloads_remove),
    "/api/models/probe": Route(post_models_probe, needs_model=True),
    "/api/models/delete": Route(post_models_delete, manages_models=True),
    "/api/hf/download": Route(post_hf_download, manages_models=True),
    "/api/benchmark/start": Route(post_benchmark_start, errors=_status_from_benchmark),
    "/api/benchmark/stop": Route(post_benchmark_stop, errors=_status_from_benchmark),
    "/api/datasets/upload": Route(post_dataset_upload, errors=_status_from_benchmark),
    "/api/datasets/delete": Route(post_dataset_delete, errors=_status_from_benchmark),
    "/api/datasets/entries/delete": Route(post_entries_delete, errors=_status_from_benchmark),
    "/api/datasets/entries/restore": Route(post_entries_restore, errors=_status_from_benchmark),
    "/api/results/delete": Route(post_results_delete, errors=_status_from_benchmark),
    "/api/runs/delete": Route(post_runs_delete, errors=_status_from_benchmark),
    "/api/grader/review-chat": Route(post_grader_review_chat),
    "/api/chat": Route(post_chat, needs_model=True),
    "/api/net/session": Route(post_net_session, needs_model=True, errors=_status_from_engine),
    "/api/net/stop": Route(lambda request: net_view.stop(), errors=_status_from_engine),
    "/api/net/unload": Route(lambda request: net_view.unload(), errors=_status_from_engine),
    "/api/question": Route(post_question, needs_model=True),
    "/api/pipeline": Route(post_pipeline, needs_model=True),
    **{path: Route(handler, errors=_status_from_import) for path, handler in {
        "/api/import/file": post_import_file, "/api/import/sqlite": post_import_sqlite, "/api/import/url": post_import_url,
        "/api/import/hf/splits": post_import_hf_splits, "/api/import/hf": post_import_hf, "/api/import/db": post_import_db,
        "/api/import/kaggle/search": post_import_kaggle_search, "/api/import/kaggle/files": post_import_kaggle_files,
        "/api/import/kaggle": post_import_kaggle, "/api/import/apply": post_import_apply}.items()},
}


class Handler(BaseHTTPRequestHandler):
    timeout = REQUEST_TIMEOUT_S
    server_version = "Modellvergleich/1.0"

    def end_headers(self) -> None:   # every response: not embeddable in foreign pages, don't guess the type
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        # routine polls of the UI (every few seconds) are not logged, errors are
        if self.command == "GET" and self.path.split("?")[0] in QUIET_PATHS and len(args) > 1 and str(args[1])[:1] in "23":
            return
        print(f"{self.address_string()} {format % args}", flush=True)

    # ------------------------------------------------------------ responses
    def send_json(self, status: int, payload) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_bytes(self, body: bytes, content_type: str, cache: str = "no-cache", download: str | None = None) -> None:
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path: Path, content_type: str, cache: str = "no-cache", download: str | None = None) -> None:
        if not path.is_file():
            raise HttpError(404, "nicht gefunden")
        self.send_bytes(path.read_bytes(), content_type, cache, download)

    def redirect(self, location: str) -> None:
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    # ------------------------------------------------------------ checks
    def _host_allowed(self) -> bool:
        """Only known host names (protection against DNS rebinding). Adjust via ALLOWED_HOSTS."""
        if "*" in ALLOWED_HOSTS:
            return True
        host = (self.headers.get("Host") or "").lower()
        name = host.rsplit(":", 1)[0] if not host.endswith("]") else host
        if name in ALLOWED_HOSTS:
            return True
        self.send_json(403, {"error": f"Host „{host}“ nicht erlaubt. Ergänze ihn in ALLOWED_HOSTS (Datei .env)."})
        return False

    def _read_json_body(self) -> dict:
        """Only JSON from the same page: foreign web pages can't trigger actions this way (CSRF)."""
        if not (self.headers.get("Content-Type") or "").lower().startswith("application/json"):
            raise HttpError(415, "nur application/json")
        origin = self.headers.get("Origin")
        if origin and origin.split("://", 1)[-1].lower() != (self.headers.get("Host") or "").lower():
            raise HttpError(403, "fremde Herkunft")
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise HttpError(400, "ungültige Länge") from None
        if not 0 <= length <= MAX_BODY:
            raise HttpError(400, "Anfrage zu groß")
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError as error:
            raise HttpError(400, str(error)) from None
        if not isinstance(body, dict):
            raise HttpError(400, "JSON-Objekt erwartet")
        return body

    # ------------------------------------------------------------ dispatch
    def do_GET(self) -> None:
        if not self._host_allowed():
            return
        path = self.path.split("?")[0]
        route = GET_ROUTES.get(path) or next((route for prefix, route in GET_PREFIXES.items() if path.startswith(prefix)), None)
        self._dispatch(route, lambda: Request(self, path, parse_qs(urlparse(self.path).query)))

    def do_POST(self) -> None:
        if not self._host_allowed():
            return
        path = self.path.split("?")[0]
        self._dispatch(POST_ROUTES.get(path), lambda: Request(self, path, parse_qs(urlparse(self.path).query), self._read_json_body()))

    def _dispatch(self, route: Route | None, make_request: Callable[[], Request]) -> None:
        try:
            if route is None:
                raise HttpError(404, "nicht gefunden")
            request = make_request()
            if route.manages_models and not settings.get("manage_models"):
                raise HttpError(403, "Modelle verwalten ist ausgeschaltet (Einrichtung → Sicherheit).")
            if route.needs_model and not is_known_model(request.model):
                raise HttpError(400, "unbekanntes Modell")
            try:
                payload = route.handler(request)
            except HttpError:
                raise
            except Exception as error:   # translated by the route's policy; anything else is a server error below
                translated = route.errors(error)
                if translated is None:
                    raise
                raise translated from None
            if payload is not None:
                self.send_json(200, payload)
        except HttpError as error:
            self.send_json(error.status, {"error": error.message, **error.extra})
        except (BrokenPipeError, ConnectionResetError):
            pass   # the browser went away
        except Exception as error:   # unexpected: log it and answer instead of dropping the connection
            print(f"Fehler bei {self.command} {self.path}: {type(error).__name__}: {error}", file=sys.stderr, flush=True)
            try:
                self.send_json(500, {"error": str(error) or type(error).__name__})
            except OSError:
                pass   # headers were already sent (stream) or the connection is gone


# ---------------------------------------------------------------- start
def hide_environment_from_children() -> None:
    """Keys in the environment (GRADER_API_KEY, KAGGLE_KEY): /proc/<pid>/environ readable by root only (PR_SET_DUMPABLE = 0)."""
    try:
        ctypes.CDLL(None).prctl(4, 0, 0, 0, 0)
    except (OSError, AttributeError):
        pass   # not Linux – nothing to hide


def migrate_data() -> None:
    """One-time conversion of the German data layout (backup first). A failed backup stops the server."""
    try:
        report = migration.migrate(settings.DATA_DIR, benchmark.RESULTS_DIR)
    except OSError as error:
        raise SystemExit(f"Datenmigration abgebrochen – Sicherung nicht möglich: {error}") from None
    if report:
        settings.invalidate_cache()
        print(f"Datenmigration: {report['converted']} Dateien umgestellt, Sicherung in {report['backup']}", flush=True)


def main() -> None:
    migrate_data()
    print(f"Modellvergleich auf http://{HOST}:{PORT}  ·  Ollama: {ollama.ollama_url()}"
          + ("" if settings.get("setup_done") else "  ·  erster Start: Einrichtung im Browser öffnen"), flush=True)
    hide_environment_from_children()
    downloads.ON_FINISHED.append(STATUS.invalidate)                                   # after every finished download: reload the model list
    downloads.ON_FINISHED.append(lambda tag: load_check.probe_in_background([tag]))   # … and check whether Ollama can load it
    threading.Thread(target=hardware.detect, daemon=True).start()                      # detect the graphics card right away
    load_check.refresh_latest_in_background()                                          # latest Ollama release, off the request path
    try:   # answers from before the run history get one reconstructed run per day (idempotent)
        if (count := benchmark.reconstruct_legacy_runs()):
            print(f"Lauf-Historie: {count} ältere Antworten rekonstruierten Läufen zugeordnet", flush=True)
    except OSError as error:
        print(f"Lauf-Historie: Rekonstruktion übersprungen – {error}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
