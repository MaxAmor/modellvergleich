"""Fake Blick engine for the tests: the HTTP API of engine/blick-engine.cpp with two fixed steps.

Step 0 reads a three-token prompt, step 1 one token; every step has two nodes ("ffn_up-0" with 4 values per token,
"result_output" = W·ffn_up-0 with 3 values). Values are fixed, so the proxy can be checked byte for byte.
"""
from __future__ import annotations

import json
import struct
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

SCHEMA = [{"i": 0, "name": "ffn_up-0", "base": "ffn_up", "layer": 0, "op": "MUL_MAT", "type": "f32", "ne": [4, 1, 1, 1], "count": 4, "token_dim": -1,
           "w": "", "in": -1, "src": [-1, -1]},
          {"i": 1, "name": "result_output", "base": "result_output", "layer": -1, "op": "MUL_MAT", "type": "f32", "ne": [3, 1, 1, 1], "count": 3, "token_dim": -1,
           "w": "output.weight", "in": 0, "src": [-1, 0]}]
WEIGHT = [[1.0, 0.0, 0.5, -0.25], [0.5, 1.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]]   # result_output = WEIGHT · ffn_up-0
VALUES = {0: [[0.5, -1.0, 2.0, 0.0], [1.0, 2.0, 3.0]], 1: [[-0.25, 0.75, 1.5, -2.0], [3.0, 2.0, 1.0]]}
STEPS = [{"i": 0, "input": ["Hal", "lo", "?"], "schema": 0, "bytes": 28, "in_ram": True, "seconds": 0.02, "t": 0.0, "chosen": "Hi", "chosen_hex": "4869", "p": 0.9,
          "candidates": [{"id": 1, "text": "Hi", "p": 0.9}, {"id": 2, "text": "Hey", "p": 0.05}]},
         {"i": 1, "input": ["Hi"], "schema": 0, "bytes": 28, "in_ram": False, "seconds": 0.01, "t": 0.03, "chosen": "<|im_end|>", "chosen_hex": "3c7c696d5f656e647c3e", "p": 1.0,
          "candidates": [{"id": 3, "text": "<|im_end|>", "p": 1.0}]}]


class FakeEngine:
    def __init__(self, port: int = 0) -> None:
        self.requests: list[tuple[str, str, dict | None]] = []   # (method, path, json body)
        self.session = 0
        engine = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args) -> None:
                pass

            def _send(self, status: int, body: bytes, content_type: str = "application/json", headers: dict | None = None) -> None:
                self.send_response(status)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                for name, value in (headers or {}).items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(body)

            def _json(self, payload, status: int = 200) -> None:
                self._send(status, json.dumps(payload).encode())

            def do_GET(self) -> None:
                url = urlparse(self.path)
                query = {key: values[0] for key, values in parse_qs(url.query).items()}
                engine.requests.append(("GET", url.path, query))
                if url.path == "/status":
                    return self._json({"engine": "blick-engine", "version": 1, "loaded": "", "busy": False, "session": engine.session, "status": "finished"})
                if url.path == "/session":
                    since = int(query.get("since", 0))
                    return self._json({"session": engine.session, "status": "finished", "error": "", "model": "fake:mini", "steps": STEPS[since:],
                                       "n_steps": len(STEPS), "schemas": [{"id": 0, "nodes": SCHEMA}] if int(query.get("schemas", 0)) == 0 else [], "n_schemas": 1})
                step = int(query.get("step", 0))
                if step not in VALUES:
                    return self._json({"error": "Schritt unbekannt"}, 404)
                if url.path == "/overview":
                    header = {"step": step, "pos": int(query.get("pos", -1)), "verified": True, "recomputed": step == 1, "times": [0.001, 0.002], "nodes": []}
                    data = b""
                    for k, values in enumerate(VALUES[step]):
                        scale = max(abs(v) for v in values)
                        header["nodes"].append({"i": k, "n": len(values), "bins": len(values), "amax": scale, "scale": scale, "offset": len(data), "hash": f"{k:016x}"})
                        data += bytes((round(v / scale * 127) & 0xFF) for v in values)
                    raw = json.dumps(header).encode()
                    return self._send(200, struct.pack("<I", len(raw)) + raw + data, "application/octet-stream")
                if url.path == "/contrib":
                    x = VALUES[step][0]
                    rows = [int(i) for i in query["ids"].split(",")] if query.get("ids") else list(range(min(int(query.get("rows", 16)), 3)))
                    cols = list(range(min(int(query.get("cols", 16)), 4)))
                    out = []
                    for j in rows:
                        c = [WEIGHT[j][i] * x[i] for i in range(4)]
                        out.append({"j": j, "y": sum(c), "sum": sum(c), "abs_total": sum(abs(v) for v in c), "shown_abs": sum(abs(c[i]) for i in cols),
                                    "rest": sum(c) - sum(c[i] for i in cols), "kernel": 0.0, "w": [WEIGHT[j][i] for i in cols]})
                    return self._json({"step": step, "node": 1, "pos": -1, "input": 0, "weight": "output.weight", "weight_type": "f32", "in_features": 4,
                                       "out_features": 3, "rounding": "keine", "rows": out, "cols": cols, "x": [x[i] for i in cols], "x_rounded": [x[i] for i in cols],
                                       "c": [[WEIGHT[j][i] * x[i] for i in cols] for j in rows], "verified": True, "recomputed": step == 1})
                if url.path == "/pick":
                    values = VALUES[step][int(query.get("node", 0))]
                    ids = [int(i) for i in query.get("ids", "").split(",") if i]
                    return self._json({"values": [values[i] for i in ids], "top": sorted(range(len(values)), key=lambda i: -abs(values[i]))[:int(query.get("top", 0))],
                                       "n": len(values), "pos": -1, "hash": "00000000000000ab", "verified": True, "recomputed": False})
                if url.path == "/values":
                    values = VALUES[step][int(query.get("node", 0))]
                    start = int(query.get("from", 0))
                    chosen = values[start:start + int(query.get("count", len(values)))]
                    return self._send(200, struct.pack(f"<{len(chosen)}f", *chosen), "application/octet-stream",
                                      {"X-Hash": "00000000000000ab", "X-Verified": "1", "X-Recomputed": "1" if step == 1 else "0", "X-Total": str(len(values))})
                self._json({"error": "nicht gefunden"}, 404)

            def do_POST(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
                engine.requests.append(("POST", self.path, body))
                if self.path == "/session":
                    if body.get("model") == "fake:broken":
                        return self._json({"error": "Modell konnte nicht geladen werden"}, 400)
                    engine.session += 1
                    return self._json({"session": engine.session, "prompt_tokens": 3, "gpu_layers_used": 99})
                if self.path in ("/session/stop", "/unload"):
                    return self._json({"ok": True})
                self._json({"error": "nicht gefunden"}, 404)

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_address[1]}"

    def start(self) -> "FakeEngine":
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()


if __name__ == "__main__":
    engine = FakeEngine(int(sys.argv[1]) if len(sys.argv) > 1 else 11436)
    print(f"fake Blick engine on {engine.url}")
    engine.server.serve_forever()
