"""Ollama HTTP client: plain and streamed chat calls, per-run token limits, model capabilities.

Standard library only. The Ollama address comes from the settings (setup wizard, else OLLAMA_URL,
else http://localhost:11434).
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request

from arena import model_view, settings

DEFAULT_TIMEOUT_S = 600
MIN_CHAT_TIMEOUT_S = 600          # slow models with a large thinking budget need longer than 10 min
SECONDS_PER_TOKEN_BUDGET = 0.12   # timeout grows with the token limit
SHOW_TIMEOUT_S = 10
UNLOAD_TIMEOUT_S = 60
KEEP_ALIVE = "30m"
CONTEXT_HEADROOM = 4096           # prompt room on top of the largest answer limit

BASE_OPTIONS = {"temperature": 0, "seed": 42, "num_ctx": 4096, "num_predict": 400}

# Token limits per answer. direct: without thinking – short answers need few tokens, but some models always think
# first (even without a switch). reasoning: with thinking (thoughts + answer). The limit also stops endless loops.
# In the benchmark the person starting the run sets them ("settings for this run"); otherwise the defaults apply.
DEFAULT_LIMITS = {"direct": 4096, "reasoning": 16384}
LIMIT_RANGE = {"direct": (256, 32768), "reasoning": (1024, 65536)}
LIMITS = dict(DEFAULT_LIMITS)


def ollama_url() -> str:
    return settings.ollama_url()


def post(path: str, body: dict, timeout: float = DEFAULT_TIMEOUT_S) -> dict:
    request = urllib.request.Request(ollama_url() + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)


def get(path: str, timeout: float = 10) -> dict:
    with urllib.request.urlopen(ollama_url() + path, timeout=timeout) as response:
        return json.load(response)


def read_http_error(error: urllib.error.HTTPError) -> str:
    """Body of an HTTP error as text; closes the error so no socket is leaked."""
    try:
        return error.read().decode(errors="replace")
    finally:
        error.close()


LOOP_WINDOW = 300     # characters at the end of the answer that are checked for a loop
LOOP_SENTENCE_MAX = 400   # longest repeated sentence/paragraph that is checked
LOOP_UNIT_MAX = 16    # longest repeated piece that still counts as a loop ("\\\\", "ab ", "| 0 |" …)


def is_looping(text: str) -> bool:
    """The end of the text is one short piece repeated over and over – the model is stuck and will run into the token limit."""
    tail = text[-LOOP_WINDOW:]
    if len(tail) == LOOP_WINDOW:
        for unit in range(1, LOOP_UNIT_MAX + 1):
            piece = tail[-unit:]
            if piece.strip() and (piece * (LOOP_WINDOW // unit + 1))[-LOOP_WINDOW:] == tail:
                return True
    # whole sentences or paragraphs repeated: the same piece (≥ 20 characters) three times in a row at the end
    for unit in range(20, min(LOOP_SENTENCE_MAX, len(text) // 3) + 1):
        piece = text[-unit:]
        if text[-3 * unit:] == piece * 3 and piece.strip():
            return True
    return False


def post_stream(path: str, body: dict, timeout: float, think: bool) -> dict:
    """Like post(), but streamed with token probabilities: every token goes straight to the model view.
    Returns the same shape as the non-streamed response (plus `thinking_tokens`)."""
    body = {**body, "stream": True, "logprobs": True, "top_logprobs": model_view.TOP_CANDIDATES}
    request = urllib.request.Request(ollama_url() + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    content, thoughts, final, thinking_tokens, tokens, started = [], [], {}, 0, 0, time.time()
    tail = ""   # end of the text written so far (loop detection)
    feed = model_view.LIVE
    model_view.answer_started(body["model"], feed.title, think)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:   # the timeout applies per line – long thinking is fine
            for line in response:
                if feed.stop_event is not None and feed.stop_event.is_set():
                    raise model_view.Aborted()   # closing the connection makes Ollama stop computing
                if not line.strip():
                    continue
                chunk = json.loads(line)
                if chunk.get("error"):
                    raise RuntimeError(json.dumps({"error": chunk["error"]}))
                message = chunk.get("message") or {}
                if message.get("content"):
                    content.append(message["content"])
                if message.get("thinking"):
                    thoughts.append(message["thinking"])
                is_thinking = bool(message.get("thinking")) and not message.get("content")
                for entry in chunk.get("logprobs") or []:
                    model_view.token(entry.get("token", ""), entry.get("logprob"), entry.get("top_logprobs"), is_thinking)
                    thinking_tokens += is_thinking
                    tokens += 1
                if chunk.get("done"):
                    final = chunk
                    break
                tail = (tail + (message.get("content") or message.get("thinking") or ""))[-3 * LOOP_SENTENCE_MAX:]
                if tokens % 25 == 0 and is_looping(tail):   # stuck in a loop: stop now instead of at the token limit
                    final = {"done": True, "done_reason": "loop", "eval_count": tokens, "eval_duration": int((time.time() - started) * 1e9)}
                    break
        if not final:   # stream without a final chunk: connection dropped – never count it as an (empty) answer
            raise ConnectionError("Verbindung zu Ollama abgebrochen, Antwort unvollständig")
    finally:
        model_view.answer_finished(final)
    return {**final, "thinking_tokens": thinking_tokens, "message": {"role": "assistant", "content": "".join(content), "thinking": "".join(thoughts)}}


def set_limits(requested: dict | None) -> dict:
    """Limits for the next run (invalid values → default)."""
    limits = dict(DEFAULT_LIMITS)
    for kind, (low, high) in LIMIT_RANGE.items():
        try:
            limits[kind] = max(low, min(high, int((requested or {}).get(kind) or limits[kind])))
        except (TypeError, ValueError):
            pass   # keep the default for this kind
    LIMITS.update(limits)
    return dict(LIMITS)


def context_size() -> int:
    """One context size for all calls of a run – Ollama reloads the model whenever num_ctx changes."""
    return max(BASE_OPTIONS["num_ctx"], max(LIMITS.values()) + CONTEXT_HEADROOM)


def _is_timeout(error: OSError) -> bool:
    return not isinstance(error, urllib.error.HTTPError) and "timed out" in str(error)


def chat(model: str, messages: list[dict], schema: dict | None = None, think: bool = False, max_tokens: int | None = None) -> dict:
    """One /api/chat call. Returns text, seconds and token counts.
    Token limit: with thinking LIMITS["reasoning"], otherwise max_tokens or LIMITS["direct"]; the context grows with it."""
    limit = LIMITS["reasoning"] if think else (max_tokens or LIMITS["direct"])
    options = {**BASE_OPTIONS, "num_predict": limit, "num_ctx": context_size()}
    timeout = max(MIN_CHAT_TIMEOUT_S, limit * SECONDS_PER_TOKEN_BUDGET)
    body = {"model": model, "messages": messages, "stream": False, "options": options, "think": think, "keep_alive": KEEP_ALIVE}
    if schema:
        body["format"] = schema

    def send() -> dict:
        if model_view.LIVE.active:
            return post_stream("/api/chat", body, timeout, bool(body.get("think")))
        return post("/api/chat", body, timeout=timeout)

    started = time.time()
    try:
        try:
            response = send()
        except OSError as error:
            if not _is_timeout(error):
                raise
            started = time.time()   # timeout (e.g. Ollama still busy with an aborted request) → retry once
            response = send()
    except urllib.error.HTTPError as error:
        text = read_http_error(error)
        if "think" not in text.lower():
            raise RuntimeError(text) from None
        body.pop("think")   # the model has no thinking switch → try without
        response = send()
    seconds = time.time() - started
    return {
        "text": response.get("message", {}).get("content", ""),
        "seconds": round(seconds, 2),
        "tokens_out": response.get("eval_count"),
        "tokens_in": response.get("prompt_eval_count"),
        "gen_s": round((response.get("eval_duration") or 0) / 1e9, 3),   # pure generation time → tokens per second
        "thinking_tokens": response.get("thinking_tokens"),             # thinking share (only counted when streamed, else None)
        "load_seconds": round((response.get("load_duration") or 0) / 1e9, 2),
        "truncated": response.get("done_reason") in ("length", "loop"),  # token limit reached (or stopped in a loop), answer may be incomplete
        "loop": response.get("done_reason") == "loop",
        "limit": limit, "limit_kind": "reasoning" if think else "direct",
    }


def sum_tokens(calls: list[dict]) -> dict:
    """Tokens of all calls of one answer (retries, tool rounds) together."""
    total = lambda key: sum(call.get(key) or 0 for call in calls)
    thinking = None if any(call.get("thinking_tokens") is None for call in calls) else total("thinking_tokens")
    return {"tokens_out": total("tokens_out"), "tokens_in": total("tokens_in"), "gen_s": round(total("gen_s"), 3), "thinking_tokens": thinking}


# ---------------------------------------------------------------- capabilities (cached per model)
_capabilities: dict[str, list[str]] = {}


def _capabilities_of(model: str) -> list[str] | None:
    if model not in _capabilities:
        try:
            _capabilities[model] = post("/api/show", {"model": model}, timeout=SHOW_TIMEOUT_S).get("capabilities") or []
        except (OSError, ValueError):
            return None   # unknown for now; ask again next time
    return _capabilities[model]


def supports_images(model: str) -> bool:
    return "vision" in (_capabilities_of(model) or [])


def supports_thinking(model: str) -> bool:
    """Does the model have a reasoning/thinking mode (Ollama capability "thinking")?"""
    return "thinking" in (_capabilities_of(model) or [])


THOUGHT_MARKERS = ("<think>", "</think>", "<|channel>thought", "<|channel|>analysis", "<reasoning>")
_thinks_by_default: dict[str, bool] = {}


def thinks_by_default(model: str) -> bool:
    """Without the Ollama capability: does the model think anyway (reasoning on by default)? One short test question,
    answered without a think switch; thoughts show up either in message.thinking or as tags in the text. Cached per model."""
    if model not in _thinks_by_default:
        body = {"model": model, "messages": [{"role": "user", "content": "What is 17 * 23? Answer with the number only."}],
                "stream": False, "options": {**BASE_OPTIONS, "num_predict": 256}, "keep_alive": KEEP_ALIVE}
        try:
            message = post("/api/chat", body, timeout=MIN_CHAT_TIMEOUT_S).get("message") or {}
        except (OSError, ValueError):
            return False   # unknown for now; ask again next time
        text = str(message.get("content") or "")
        _thinks_by_default[model] = bool(message.get("thinking")) or any(marker in text for marker in THOUGHT_MARKERS)
    return _thinks_by_default[model]


def reasoning_possible(model: str) -> bool:
    """Reasoning mode can run: Ollama offers the switch, or the model thinks by itself (then it runs without the switch)."""
    return supports_thinking(model) or thinks_by_default(model)


def unload_all() -> None:
    """Free graphics memory before the next model is measured."""
    try:
        for loaded in get("/api/ps").get("models", []):
            post("/api/generate", {"model": loaded["name"], "keep_alive": 0}, timeout=UNLOAD_TIMEOUT_S)
    except (OSError, ValueError):
        pass   # best effort: a model still loaded only skews the VRAM figure
