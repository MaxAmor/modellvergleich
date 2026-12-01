"""Model view ("Blick ins Modell") – real data only.

architecture(): the actual structure from the GGUF file (Ollama /api/show, verbose): layers and their kind
(full attention, sliding window, linear/recurrent, Mamba/SSM), heads, widths, experts and the weight
matrices of every layer with shape, parameter count and quantization.

Live: every token Ollama produces during a benchmark run – with its real probability (logprob), the next best
candidates (top_logprobs), a timestamp and whether it is a thinking token.
Not available (Ollama does not expose it): activations of single neurons, attention weights,
which experts a MoE model chose.
"""
from __future__ import annotations

import collections
import math
import re
import threading
import time

TOP_CANDIDATES = 8          # candidates per token (Ollama: top_logprobs)
BUFFER_SIZE = 1500          # live entries kept in memory
MAX_ENTRIES_PER_POLL = 600  # entries returned by one poll
MIN_TENSOR_PARAMETERS = 1024   # smaller tensors (norms, biases) are not listed per layer
TITLE_LENGTH = 200
VERDICT_TEXT_LENGTH = 120
SHOW_TIMEOUT_S = 120


class Aborted(Exception):
    """The run was stopped while the model was still writing – the answer does not count and is recomputed later."""


class LiveFeed:
    """Ring buffer of live entries written by the run thread and read by the HTTP threads."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.seq = 0
        self.entries: collections.deque = collections.deque(maxlen=BUFFER_SIZE)
        self.answer: dict | None = None        # the answer currently being generated
        self.active = False                    # stream calls (with logprobs) while a benchmark runs
        self.title = ""                        # question/task shown with the next answer
        self.stop_event: threading.Event | None = None
        self.boot = f"{time.time():.6f}"       # new id after every server start – the browser then restarts at 0

    def add(self, entry: dict) -> dict:
        with self.lock:
            self.seq += 1
            entry["seq"] = self.seq
            self.entries.append(entry)
        return entry


LIVE = LiveFeed()


# ---------------------------------------------------------------- architecture
FILE_TYPE = {0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0", 8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M", 13: "Q3_K_L",
             14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M", 18: "Q6_K", 24: "IQ2_XS", 30: "BF16", 32: "BF16"}
_architectures: dict[str, dict] = {}
_architecture_lock = threading.Lock()


def _parameter_count(shape) -> int:
    return math.prod(int(size) for size in (shape or [0]))


def _parameter_group(tensor_name: str) -> str:
    if "norm" in tensor_name or tensor_name.startswith("layer_output_scale"):
        return "norm"
    if tensor_name.startswith("ssm_"):
        return "ssm"
    if tensor_name.startswith(("attn_", "time_mix")):
        return "attention"
    if tensor_name.startswith("ffn_"):
        return "ffn"
    return "other"


def _per_layer(value, layer_count: int, default=None) -> list:
    """GGUF metadata is either one value for all layers or a list per layer."""
    if isinstance(value, list):
        return (value + [default] * layer_count)[:layer_count]
    return [value if value is not None else default] * layer_count


def _layer_kind(recurrent, sliding, tensor_names: set[str]) -> str:
    """Derived from the file only (llama.cpp naming convention) – nothing is configured per model."""
    has_ssm = any(name.startswith("ssm_") for name in tensor_names)
    has_attention = any(name.startswith(("attn_q", "attn_k", "attn_qkv")) for name in tensor_names)
    if recurrent is True or (has_ssm and has_attention):
        return "linear"       # recurrent/linear attention (e.g. Gated DeltaNet: attention projections + state)
    if has_ssm:
        return "ssm"          # pure state-space layer (e.g. Mamba)
    if sliding is True:
        return "sliding"      # sliding-window attention
    return "attention"        # full attention


def architecture(model: str) -> dict:
    with _architecture_lock:
        if model in _architectures:
            return _architectures[model]
    from arena import ollama
    shown = ollama.post("/api/show", {"model": model, "verbose": True}, timeout=SHOW_TIMEOUT_S)
    info, tensors = shown.get("model_info") or {}, shown.get("tensors") or []
    arch = info.get("general.architecture", "?")
    meta = lambda key, default=None: info.get(f"{arch}.{key}", default)
    layer_count = int(meta("block_count") or 0)
    by_layer: dict[int, list] = collections.defaultdict(list)
    global_tensors = []
    for tensor in tensors:
        match = re.match(r"blk\.(\d+)\.(.+?)(?:\.weight|\.bias)?$", tensor.get("name", ""))
        item = {"name": match.group(2) if match else tensor.get("name", ""), "type": tensor.get("type"), "shape": tensor.get("shape"),
                "parameters": _parameter_count(tensor.get("shape"))}
        (by_layer[int(match.group(1))] if match else global_tensors).append(item)
    heads = _per_layer(meta("attention.head_count"), layer_count)
    kv_heads = _per_layer(meta("attention.head_count_kv"), layer_count)
    recurrent = _per_layer(meta("attention.recurrent_layers"), layer_count)
    sliding = _per_layer(meta("attention.sliding_window_pattern"), layer_count)
    layers = []
    for index in range(layer_count):
        layer_tensors = by_layer.get(index, [])
        names = {tensor["name"] for tensor in layer_tensors}
        kind = _layer_kind(recurrent[index], sliding[index], names)
        parameters: collections.Counter = collections.Counter()
        quantization: dict = collections.defaultdict(collections.Counter)
        for tensor in layer_tensors:
            group = _parameter_group(tensor["name"])
            parameters[group] += tensor["parameters"]
            quantization[group][tensor["type"]] += tensor["parameters"]
        has_heads = kind in ("attention", "sliding")
        layers.append({
            "index": index, "kind": kind, "heads": heads[index] if has_heads else None, "kv_heads": kv_heads[index] if has_heads else None,
            "parameters": dict(parameters), "quant": {group: counts.most_common(1)[0][0] for group, counts in quantization.items()},
            "moe": any("_exps" in name for name in names), "shared_expert": any("shexp" in name for name in names),
            "tensors": [tensor for tensor in layer_tensors if tensor["parameters"] > MIN_TENSOR_PARAMETERS],
        })
    mix: collections.Counter = collections.Counter()
    for tensor in tensors:
        mix[tensor.get("type")] += _parameter_count(tensor.get("shape"))
    total = sum(mix.values()) or 1
    vocabulary_tokens = info.get("tokenizer.ggml.tokens")
    embedding = next((tensor for tensor in global_tensors if tensor["name"].startswith("token_embd")), None)
    output = next((tensor for tensor in global_tensors if tensor["name"] in ("output", "output.weight")), None)
    result = {
        "model": model, "architecture": arch, "parameters": info.get("general.parameter_count") or total,
        "size_label": info.get("general.size_label"),
        "quantization": FILE_TYPE.get(info.get("general.file_type"), str(info.get("general.file_type"))),
        "quant_mix": {kind: round(count / total, 3) for kind, count in mix.most_common()},
        "layer_count": layer_count, "width": meta("embedding_length"), "ffn_width": meta("feed_forward_length"),
        "heads": heads[0] if heads else None, "head_dim": meta("attention.key_length"),
        "max_context": meta("context_length"),
        "vocabulary": len(vocabulary_tokens) if isinstance(vocabulary_tokens, list) else meta("vocab_size"),
        "sliding_window": meta("attention.sliding_window"),
        "experts": meta("expert_count"), "experts_active": meta("expert_used_count"),
        "ssm": {key: meta("ssm." + key) for key in ("state_size", "inner_size", "conv_kernel") if meta("ssm." + key)} or None,
        "full_attention_interval": meta("full_attention_interval"),
        "embedding": embedding, "output": output or (dict(embedding, tied=True) if embedding else None),
        "layers": layers,
    }
    with _architecture_lock:
        _architectures[model] = result
    return result


# ---------------------------------------------------------------- live
def answer_started(model: str, title: str, reasoning: bool) -> None:
    """A new request to the model begins (the prompt is being read)."""
    LIVE.answer = {"model": model, "started_at": time.time(), "tokens": 0}
    LIVE.answer["entry"] = LIVE.add({"kind": "start", "model": model, "title": " ".join(str(title or "").split())[:TITLE_LENGTH],
                                     "reasoning": bool(reasoning), "time": time.time()})


def token(text: str, logprob, top: list | None, thinking: bool) -> None:
    answer = LIVE.answer
    if not answer:
        return
    answer["tokens"] += 1
    alternatives = [[str(item.get("token", "")), round(float(item.get("logprob", -99)), 4)] for item in (top or [])[:TOP_CANDIDATES]]
    LIVE.add({"kind": "token", "text": text, "logprob": round(float(logprob), 4) if logprob is not None else None,
              "alternatives": alternatives, "thinking": 1 if thinking else 0, "time": time.time()})


def answer_finished(stats: dict) -> None:
    answer, LIVE.answer = LIVE.answer, None
    if not answer:
        return
    LIVE.add({"kind": "end", "time": time.time(),
              **{key: stats.get(key) for key in ("prompt_eval_count", "prompt_eval_duration", "eval_count", "eval_duration", "load_duration", "done_reason")}})


def verdict(ok, text: str = "") -> None:
    """Result of the answer that was just scored (correct/wrong)."""
    LIVE.add({"kind": "verdict", "ok": ok, "text": str(text or "")[:VERDICT_TEXT_LENGTH], "time": time.time()})


def live_since(since: int, boot: str | None = None) -> dict:
    """Entries after number `since` (at most the last MAX_ENTRIES_PER_POLL). Cheap when nothing is new: read from the end.
    If `boot` does not match (server restarted), since = 0."""
    if boot and boot != LIVE.boot:
        since = 0
    with LIVE.lock:
        seq = LIVE.seq
        entries: list[dict] = []
        if since < seq:
            for entry in reversed(LIVE.entries):
                if entry["seq"] <= since or len(entries) >= MAX_ENTRIES_PER_POLL:
                    break
                entries.append(entry)
            entries.reverse()
        answer = LIVE.answer
        if answer and answer.get("entry") and (not entries or entries[0]["seq"] > answer["entry"]["seq"]) and answer["entry"]["seq"] > since:
            # joining in the middle of a (long) answer: include its start so the view knows what the tokens belong to
            delivered = sum(1 for entry in entries if entry["kind"] == "token")
            entries = [{**answer["entry"], "missed": max(0, answer["tokens"] - delivered)}] + entries
    # gap: something is missing between `since` and the first entry (browser was away) – the answer's start may be missing
    return {"seq": seq, "boot": LIVE.boot, "entries": entries, "gap": bool(entries) and entries[0]["seq"] > since + 1,
            "now": time.time(), "running": LIVE.answer is not None}
