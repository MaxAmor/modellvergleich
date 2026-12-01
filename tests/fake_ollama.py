"""A small fake Ollama server for tests (stdlib only).

Serves /api/version, /api/tags, /api/ps, /api/show (incl. verbose tensors of a synthetic
GGUF-like model), /api/generate and /api/chat (non-streamed and streamed with logprobs,
incl. thinking chunks). Answers are deterministic so streamed and non-streamed calls
return identical numbers.

Models:
    fake:mini      – plain chat model, answers {"antwort": "B"}
    fake:thinker   – has the "thinking" capability; thinks first when think=true
    fake:always    – no thinking switch, but always emits thinking (like some real models)
    fake:broken    – fails to load (unknown model architecture)
Use `FakeOllama().start()` in-process; `url` gives the base URL.
"""
from __future__ import annotations

import json
import math
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "0.40.19"
MODELS = ["fake:mini", "fake:thinker", "fake:always", "fake:broken"]
ANSWER = ['{"', "antwort", '":', ' "', "B", '"}']          # content tokens of every answer
THOUGHTS = ["Ich", " prüfe", " die", " Optionen", ".", " B", " passt", "."]   # thinking tokens
TOKEN_SECONDS = 0.01                                        # fake eval duration per token
LOAD_ERROR = "llama runner process has terminated: error loading model: unknown model architecture: 'neuarch'"


def _probability(token: str) -> float:
    return 0.62 if token == "B" else 0.97


def _logprob_entry(token: str) -> dict:
    p = _probability(token)
    alternatives = [(token, p), ("C" if token == "B" else token + "x", (1 - p) * 0.7), ("A", (1 - p) * 0.2), ("\n", (1 - p) * 0.1)]
    return {"token": token, "logprob": math.log(p), "top_logprobs": [{"token": t, "logprob": math.log(q)} for t, q in alternatives]}


def model_info(name: str) -> dict:
    """Synthetic model_info and tensors: 4 blocks; block 1 is a state-space block, block 3 has MoE experts."""
    arch = "testarch"
    info = {
        "general.architecture": arch, "general.parameter_count": 1_234_567, "general.size_label": "1M", "general.file_type": 15,
        f"{arch}.block_count": 4, f"{arch}.embedding_length": 64, f"{arch}.feed_forward_length": 128,
        f"{arch}.attention.head_count": 4, f"{arch}.attention.head_count_kv": 2, f"{arch}.attention.key_length": 16,
        f"{arch}.context_length": 8192, f"{arch}.expert_count": 8, f"{arch}.expert_used_count": 2,
        "tokenizer.ggml.model": "gpt2", "tokenizer.ggml.tokens": [f"t{i}" for i in range(100)],
    }
    tensors = [{"name": "token_embd.weight", "type": "Q4_K", "shape": [64, 100]}, {"name": "output_norm.weight", "type": "F32", "shape": [64]}]
    for i in range(4):
        tensors.append({"name": f"blk.{i}.attn_norm.weight", "type": "F32", "shape": [64]})
        if i == 1:
            tensors += [{"name": f"blk.{i}.ssm_in.weight", "type": "Q4_K", "shape": [64, 256]}, {"name": f"blk.{i}.ssm_out.weight", "type": "Q4_K", "shape": [128, 64]}]
        else:
            tensors += [{"name": f"blk.{i}.attn_q.weight", "type": "Q4_K", "shape": [64, 64]}, {"name": f"blk.{i}.attn_k.weight", "type": "Q4_K", "shape": [64, 32]},
                        {"name": f"blk.{i}.attn_v.weight", "type": "Q6_K", "shape": [64, 32]}, {"name": f"blk.{i}.attn_output.weight", "type": "Q4_K", "shape": [64, 64]}]
        if i == 3:
            tensors += [{"name": f"blk.{i}.ffn_up_exps.weight", "type": "Q4_K", "shape": [64, 32, 8]}, {"name": f"blk.{i}.ffn_down_exps.weight", "type": "Q6_K", "shape": [32, 64, 8]},
                        {"name": f"blk.{i}.ffn_gate_inp.weight", "type": "F32", "shape": [64, 8]}]
        else:
            tensors += [{"name": f"blk.{i}.ffn_up.weight", "type": "Q4_K", "shape": [64, 128]}, {"name": f"blk.{i}.ffn_down.weight", "type": "Q6_K", "shape": [128, 64]}]
    capabilities = ["completion"] + (["thinking"] if name == "fake:thinker" else [])
    return {"model_info": info, "tensors": tensors, "capabilities": capabilities,
            "details": {"parameter_size": "1M", "quantization_level": "Q4_K_M", "family": arch}}


class _Handler(BaseHTTPRequestHandler):
    server_version = "FakeOllama"

    def log_message(self, *args):
        pass

    def _json(self, code: int, data: dict):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/version":
            return self._json(200, {"version": VERSION})
        if self.path == "/api/tags":
            return self._json(200, {"models": [{"name": m, "model": m, "size": 1_000_000_000} for m in MODELS]})
        if self.path == "/api/ps":
            return self._json(200, {"models": []})
        self._json(404, {"error": "not found"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        self.server.requests.append((self.path, body))
        model = body.get("model")
        if self.path == "/api/show":
            if model not in MODELS:
                return self._json(404, {"error": f"model '{model}' not found"})
            data = model_info(model)
            if not body.get("verbose"):
                data = {**data, "model_info": {k: v for k, v in data["model_info"].items() if k != "tokenizer.ggml.tokens"}, "tensors": None}
            return self._json(200, data)
        if model not in MODELS:
            return self._json(404, {"error": f"model '{model}' not found"})
        if model == "fake:broken":
            return self._json(500, {"error": LOAD_ERROR})
        if self.path == "/api/generate":
            return self._json(200, {"model": model, "response": "", "done": True, "done_reason": "load"})
        if self.path == "/api/chat":
            return self._chat(body)
        self._json(404, {"error": "not found"})

    def _chat(self, body: dict):
        model = body["model"]
        thinks = (model == "fake:thinker" and body.get("think") is True) or model == "fake:always"
        parts = [("thinking", t) for t in THOUGHTS] * (1 if thinks else 0) + [("content", t) for t in ANSWER]
        limit = int((body.get("options") or {}).get("num_predict") or 10**9)
        done_reason = "length" if len(parts) > limit else "stop"
        parts = parts[:limit]
        stats = {"done": True, "done_reason": done_reason, "eval_count": len(parts), "eval_duration": int(len(parts) * TOKEN_SECONDS * 1e9),
                 "prompt_eval_count": 42, "prompt_eval_duration": 50_000_000, "load_duration": 1_000_000, "total_duration": 200_000_000}
        logprobs = body.get("logprobs") is True
        if not body.get("stream"):
            message = {"role": "assistant", "content": "".join(t for k, t in parts if k == "content")}
            if any(k == "thinking" for k, _ in parts):
                message["thinking"] = "".join(t for k, t in parts if k == "thinking")
            data = {"model": model, "message": message, **stats}
            if logprobs:
                data["logprobs"] = [_logprob_entry(t) for _, t in parts]
            return self._json(200, data)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()
        for kind, token in parts:
            chunk = {"model": model, "done": False, "message": {"role": "assistant", "content": token if kind == "content" else "", **({"thinking": token} if kind == "thinking" else {})}}
            if logprobs:
                chunk["logprobs"] = [_logprob_entry(token)]
            self.wfile.write((json.dumps(chunk) + "\n").encode())
            self.wfile.flush()
            time.sleep(0.002)
        self.wfile.write((json.dumps({"model": model, "message": {"role": "assistant", "content": ""}, **stats}) + "\n").encode())


class FakeOllama:
    def __init__(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self.server.daemon_threads = True
        self.server.requests = []

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_address[1]}"

    @property
    def requests(self) -> list:
        return self.server.requests

    def start(self) -> "FakeOllama":
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def stop(self):
        self.server.shutdown()


if __name__ == "__main__":   # standalone: python3 tests/fake_ollama.py [port]
    import sys
    srv = ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 11434), _Handler)
    srv.requests = []
    print("fake Ollama on", srv.server_address, flush=True)
    srv.serve_forever()
