#!/usr/bin/env python3
"""GPU load via nvidia-smi: now + history of the last 3 minutes. Standard library only.

In the app: measures locally when nvidia-smi is available in the container (GPU mode, see compose.gpu.yml).
On a GPU server in the network: copy this one file and start it, then enter the address in the wizard.

    python3 gpu_status.py --host 0.0.0.0 --port 11435      → http://<server>:11435/gpu

Response (a wire format shared with older copies on GPU servers – field names stay as they are):
{"now": {"name", "utilization", "vram_gb", "vram_max_gb", "watt", "temp", "t"}, "history": [[t, utilization, vram_gb, watt], …]}
(Older versions sent German keys: jetzt/auslastung/verlauf – the app still reads both.)
Only hands out measurements, accepts no commands. Open the port only in a trusted network (e.g. VPN).
"""
from __future__ import annotations

import json
import shutil
import subprocess
import threading
import time
from collections import deque

QUERY_FIELDS = "name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu"
HISTORY_SECONDS = 180
IDLE_STOP_SECONDS = 60
SAMPLE_INTERVAL_S = 1
FIRST_SAMPLE_WAIT_S = 1.2


def available() -> bool:
    return shutil.which("nvidia-smi") is not None


def measure() -> dict | None:
    try:
        lines = subprocess.run(["nvidia-smi", f"--query-gpu={QUERY_FIELDS}", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, timeout=5).stdout.strip().splitlines()
        name, load, used, total, watt, temperature = [field.strip() for field in lines[0].split(",")]
    except (OSError, subprocess.SubprocessError, IndexError, ValueError):
        return None
    number = lambda text: float(text) if text.replace(".", "", 1).isdigit() else 0.0
    return {"name": name, "utilization": number(load), "vram_gb": round(number(used) / 1024, 2), "vram_max_gb": round(number(total) / 1024, 1),
            "watt": number(watt), "temp": number(temperature), "t": time.time()}


class Sampler:
    """Measures every second in a background thread – but only while someone asks (saves power when idle)."""

    def __init__(self, seconds: int = HISTORY_SECONDS, idle_stop: float = IDLE_STOP_SECONDS):
        self.history: deque = deque(maxlen=seconds)
        self.now: dict | None = None
        self.last_request = 0.0
        self.idle_stop = idle_stop
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def _run(self) -> None:
        while time.time() - self.last_request < self.idle_stop:
            sample = measure()
            if sample:
                with self._lock:
                    self.now = sample
                    self.history.append([round(sample["t"], 1), sample["utilization"], sample["vram_gb"], sample["watt"]])
            time.sleep(SAMPLE_INTERVAL_S)
        self._thread = None

    def status(self) -> dict | None:
        self.last_request = time.time()
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
            if self.now is None:
                time.sleep(FIRST_SAMPLE_WAIT_S)
        with self._lock:
            return {"now": self.now, "history": list(self.history)} if self.now else None


if __name__ == "__main__":
    import argparse
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1", help="e.g. 0.0.0.0 or the server's VPN address")
    parser.add_argument("--port", type=int, default=11435)
    arguments = parser.parse_args()
    if not available():
        raise SystemExit("nvidia-smi not found")
    sampler = Sampler()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            data = sampler.status() if self.path.split("?")[0] == "/gpu" else None
            body = json.dumps(data or {"error": "not found"}).encode()
            self.send_response(200 if data else 404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    print(f"GPU status on http://{arguments.host}:{arguments.port}/gpu", flush=True)
    ThreadingHTTPServer((arguments.host, arguments.port), Handler).serve_forever()
