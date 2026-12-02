"""Net view ("Neuronales Netz" / Neural Net) – every value the model computes, real data only.

Ollama does not hand out what happens inside the model. The Blick engine (`engine/`, built on llama.cpp) runs the
same GGUF file that Ollama uses and records every node of the compute graph at full precision: activations of
every neuron, attention weights of every head, the recurrent state, the probabilities of the next token.
This module only forwards the browser's requests to the engine – nothing is computed here.

The engine runs next to Ollama (it reads the model file Ollama already downloaded). Its address:
setting `net_engine_url`, environment NET_ENGINE_URL, otherwise the Ollama host on port 11436.

Nothing runs while the view is hidden: the browser only calls these routes while the view is shown, and the engine
frees the model on its own when nobody asked for two minutes.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

from arena import settings

DEFAULT_PORT = 11436
TIMEOUT_S = 60
MAX_TOKENS = 1024
MAX_PROMPT_CHARS = 8000
MAX_MESSAGES = 20
BINARY_HEADERS = ("X-Hash", "X-Verified", "X-Recomputed", "X-Total")


class EngineError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def engine_url() -> str:
    configured = (settings.get("net_engine_url") or settings.env("NET_ENGINE_URL")).strip().rstrip("/")
    if configured:
        return configured
    ollama = urllib.parse.urlparse(settings.ollama_url())
    host = ollama.hostname or "localhost"
    if ":" in host:
        host = f"[{host}]"
    return f"http://{host}:{DEFAULT_PORT}"


def _call(path: str, body: dict | None = None, timeout: float = TIMEOUT_S) -> tuple[bytes, dict]:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(engine_url() + path, data=data, headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.read(), dict(response.headers)
    except urllib.error.HTTPError as error:
        with error:
            try:
                message = json.loads(error.read() or b"{}").get("error") or str(error)
            except ValueError:
                message = str(error)
        raise EngineError(error.code, message) from None
    except (urllib.error.URLError, OSError) as error:
        if isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError):
            raise EngineError(504, "Die Blick-Engine antwortet nicht rechtzeitig – sie lädt vermutlich noch das Modell. Gleich noch einmal versuchen.") from None
        raise EngineError(503, f"Blick-Engine nicht erreichbar unter {engine_url()} ({getattr(error, 'reason', error)})") from None


def _json(path: str, body: dict | None = None, timeout: float = TIMEOUT_S) -> dict:
    raw, _ = _call(path, body, timeout)
    return json.loads(raw or b"{}")


def status() -> dict:
    try:
        return {"available": True, "url": engine_url(), **_json("/status", timeout=4)}
    except EngineError as error:
        return {"available": False, "url": engine_url(), "error": str(error)}


def _int(value, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError):
        return default


def start(model: str, messages, max_tokens, think: bool, system: str = "") -> dict:
    """messages: the chat so far ({role, content}); the engine applies the model's own chat template."""
    clean = []
    for message in messages if isinstance(messages, list) else []:
        if isinstance(message, dict) and message.get("role") in ("user", "assistant") and isinstance(message.get("content"), str):
            clean.append({"role": message["role"], "content": message["content"][:MAX_PROMPT_CHARS]})
    clean = clean[-MAX_MESSAGES:]
    if not clean or clean[-1]["role"] != "user" or not clean[-1]["content"].strip():
        raise ValueError("Bitte eine Frage eingeben")
    if system:
        clean.insert(0, {"role": "system", "content": system[:MAX_PROMPT_CHARS]})
    return _json("/session", {"model": model, "messages": clean, "max_tokens": _int(max_tokens, 200, 1, MAX_TOKENS), "think": bool(think)},
                 timeout=900)   # the first call loads the model: large models, slow disks or the CPU fallback take minutes


def session(since, schemas) -> dict:
    return _json(f"/session?since={_int(since, 0, 0, 1 << 30)}&schemas={_int(schemas, 0, 0, 1 << 20)}")


def stop() -> dict:
    return _json("/session/stop", {})


def unload() -> dict:
    return _json("/unload", {})


def overview(step, pos, bins) -> bytes:
    raw, _ = _call(f"/overview?step={_int(step, 0, 0, 1 << 30)}&pos={_int(pos, -1, -1, 1 << 20)}&bins={_int(bins, 128, 1, 4096)}", timeout=120)
    return raw


def values(step, node, pos, start_at, count) -> tuple[bytes, dict]:
    raw, headers = _call(f"/values?step={_int(step, 0, 0, 1 << 30)}&node={_int(node, 0, 0, 1 << 20)}&pos={_int(pos, -1, -1, 1 << 20)}"
                         f"&from={_int(start_at, 0, 0, 1 << 34)}&count={_int(count, 65536, 1, 1 << 22)}", timeout=120)
    return raw, {name: headers.get(name) for name in BINARY_HEADERS if headers.get(name) is not None}


def _ids(text) -> str:
    """A comma list of element numbers (at most 256), anything else dropped."""
    out = []
    for part in str(text or "").split(","):
        part = part.strip()
        if part.isdigit() and len(out) < 256:
            out.append(str(int(part)))
    return ",".join(out)


def contrib(step, node, pos, rows, cols, ids="") -> dict:
    """One weight product y = W·x split into its exact contributions W[j][i]·x[i] (the lines of the neuron picture)."""
    query = f"/contrib?step={_int(step, 0, 0, 1 << 30)}&node={_int(node, 0, 0, 1 << 20)}&pos={_int(pos, -1, -1, 1 << 20)}" \
            f"&rows={_int(rows, 16, 1, 256)}&cols={_int(cols, 16, 1, 256)}"
    if _ids(ids):
        query += "&ids=" + _ids(ids)
    return _json(query, timeout=120)


def pick(step, node, pos, ids="", top=0) -> dict:
    """Exact values of chosen elements of one node (and optionally the numbers of its largest elements)."""
    query = f"/pick?step={_int(step, 0, 0, 1 << 30)}&node={_int(node, 0, 0, 1 << 20)}&pos={_int(pos, -1, -1, 1 << 20)}&ids={_ids(ids)}"
    if _int(top, 0, 0, 256):
        query += f"&top={_int(top, 0, 0, 256)}"
    return _json(query, timeout=120)
