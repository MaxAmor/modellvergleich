"""Tokens generated over all time (benchmark answers and chat) – one counter in <data>/token_total.json.

Deleting results does not lower it: it counts what the GPU has produced, not what is still stored.
On first use it starts from the tokens of all stored answers, so older runs count too.
"""
from __future__ import annotations

import atexit
import json
import threading
import time
from datetime import datetime

from arena import settings

TOTAL_FILE = settings.DATA_DIR / "token_total.json"
WRITE_EVERY_S = 5        # at most one write per 5 s; the rest stays in memory until the next add/total
_lock = threading.Lock()
_state: dict = {}         # {"tokens": int, "since": iso} once loaded
_written_at = 0.0
_dirty = False


def _seed() -> dict:
    """Start value: all tokens in the stored results (answers from before the counter)."""
    from arena.benchmark import RESULTS_DIR   # late: benchmark imports this module
    tokens = 0
    for path in sorted(RESULTS_DIR.glob("*/*.json")):
        try:
            document = json.loads(path.read_text(encoding="utf8"))
        except (OSError, ValueError):
            continue
        for answers in (document.get("modes") or {}).values():
            for answer in (answers or {}).values():
                if isinstance(answer, dict):
                    tokens += answer.get("tokens_out") or 0
    return {"tokens": tokens, "since": datetime.now().isoformat(timespec="seconds"), "seeded_from_results": tokens}


def _load() -> dict:
    if not _state:
        try:
            _state.update(json.loads(TOTAL_FILE.read_text(encoding="utf8")))
            _state["tokens"] = int(_state.get("tokens") or 0)
        except (OSError, ValueError, TypeError):
            _state.clear()
            _state.update(_seed())
            _write(force=True)
    return _state


def _write(force: bool = False) -> None:
    global _written_at, _dirty
    if not force and (not _dirty or time.time() - _written_at < WRITE_EVERY_S):
        return
    try:
        TOTAL_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = TOTAL_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(_state), encoding="utf8")
        tmp.replace(TOTAL_FILE)
        _written_at, _dirty = time.time(), False
    except OSError:
        pass   # read-only data folder: the counter still works in memory


def add(tokens: int | None) -> None:
    if not tokens or tokens < 0:
        return
    global _dirty
    with _lock:
        _load()["tokens"] += int(tokens)
        _dirty = True
        _write()


def add_from_chunk(line: bytes) -> None:
    """The final NDJSON line of a streamed Ollama chat (done: true) carries eval_count."""
    try:
        add(json.loads(line).get("eval_count"))
    except (ValueError, AttributeError, TypeError):
        pass


def total() -> int:
    with _lock:
        state = _load()
        _write()
        return state["tokens"]


atexit.register(lambda: _dirty and _write(force=True))   # keep what came in during the last seconds
