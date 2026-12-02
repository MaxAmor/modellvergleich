"""Settings: one JSON file in the data directory (inside the container: the /data volume).

Precedence: the file (written by the setup wizard) > environment variable > default.
API keys live only here or in the environment and are never sent to the browser.
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def env(name: str, legacy: str | None = None, default: str = "") -> str:
    """Read an environment variable; the old German name still works so deployed .env files stay valid."""
    return os.environ.get(name) or (os.environ.get(legacy) if legacy else None) or default


DATA_DIR = Path(env("DATA_DIR", "DATEN_DIR") or ROOT / "lokal")
SETTINGS_FILE = DATA_DIR / "settings.json"
DEFAULT_OLLAMA_URL = "http://localhost:11434"
VRAM_RESERVE_GB = 1.5          # leave room for the context when suggesting model sizes
FALLBACK_MAX_MODEL_GB = 6.0    # without a known graphics card

DEFAULTS = {
    "setup_done": False,
    "ollama_url": env("OLLAMA_URL", default=DEFAULT_OLLAMA_URL),
    "vram_gb": None,              # graphics memory of the own card (None = no GPU / unknown)
    "gpu_name": env("GPU_NAME"),
    "grader_url": env("GRADER_URL", "PRUEFER_URL", "https://openrouter.ai/api/v1/chat/completions"),
    "grader_model": env("GRADER_MODEL", "PRUEFER_MODELL", "deepseek/deepseek-v4.1-flash"),
    "grader_key": "",
    "manage_models": True,        # download/delete models from the UI
    "run_code": False,            # code-test add-on: execute code in answers (trusted datasets only)
    "tool_calculator": True,      # calculator add-on for "with tools"
    "tool_sympy": False,          # SymPy (computer algebra) add-on for "with tools"
    "show_demo": True,            # show the demo dataset and its reference results
    "kaggle_user": "",            # optional Kaggle account for private datasets / competitions
    "kaggle_key": "",
    "gpu_status_url": env("GPU_STATUS_URL"),   # optional load monitor of a GPU server (arena/gpu_status.py)
    "net_engine_url": env("NET_ENGINE_URL"),   # NetView engine for the net view (engine/README.md); empty: Ollama host, port 11436
}
GRADER_KEY_ENV = ("GRADER_API_KEY", "PRUEFER_API_KEY", "OPENROUTER_API_KEY")
SECRET_KEYS = ("grader_key", "kaggle_key")


class _Store:
    """Thread-safe cached view of the settings file."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.cache: dict | None = None

    def load(self) -> dict:
        with self.lock:
            if self.cache is None:
                stored: dict = {}
                if SETTINGS_FILE.exists():
                    try:
                        stored = json.loads(SETTINGS_FILE.read_text(encoding="utf8"))
                    except (OSError, ValueError):
                        stored = {}   # unreadable file: fall back to the defaults
                self.cache = {**DEFAULTS, **{k: v for k, v in stored.items() if k in DEFAULTS}}
            return dict(self.cache)

    def save(self, changes: dict) -> dict:
        merged = {**self.load(), **{k: v for k, v in changes.items() if k in DEFAULTS}}
        with self.lock:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            tmp = SETTINGS_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(merged, ensure_ascii=False, indent=1), encoding="utf8")
            os.chmod(tmp, 0o600)
            tmp.replace(SETTINGS_FILE)
            self.cache = merged
        return merged

    def reset(self) -> None:
        with self.lock:
            SETTINGS_FILE.unlink(missing_ok=True)
            self.cache = None

    def invalidate(self) -> None:
        with self.lock:
            self.cache = None


_store = _Store()


def load() -> dict:
    return _store.load()


def get(key: str):
    return load().get(key)


def save(changes: dict) -> dict:
    return _store.save(changes)


def reset() -> None:
    """Delete the settings file (incl. keys): defaults apply again and the setup wizard starts over."""
    _store.reset()


def invalidate_cache() -> None:
    """Re-read the file on next access (after the data migration rewrote it)."""
    _store.invalidate()


def ollama_url() -> str:
    return str(get("ollama_url") or DEFAULT_OLLAMA_URL).rstrip("/")


def grader_key() -> str:
    for name in GRADER_KEY_ENV:
        if os.environ.get(name):
            return os.environ[name]
    return get("grader_key") or ""


def kaggle_credentials() -> tuple[str, str]:
    return (os.environ.get("KAGGLE_USERNAME") or get("kaggle_user") or "", os.environ.get("KAGGLE_KEY") or get("kaggle_key") or "")


def public() -> dict:
    """For the browser: everything except the keys."""
    values = load()
    for key in SECRET_KEYS:
        values.pop(key, None)
    values["kaggle_set"] = all(kaggle_credentials())
    values["grader_key_set"] = bool(grader_key())
    values["grader_key_from_env"] = any(os.environ.get(name) for name in GRADER_KEY_ENV)
    return values


def max_model_gb(detected_gb: float | None = None) -> float:
    """Largest model file that still fits into graphics memory together with its context.
    Without an own value the detected memory counts (e.g. via GPU_STATUS_URL from another machine)."""
    vram = get("vram_gb") or detected_gb
    return round(max(float(vram) - VRAM_RESERVE_GB, VRAM_RESERVE_GB), 1) if vram else FALLBACK_MAX_MODEL_GB
