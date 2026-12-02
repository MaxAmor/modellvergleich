#!/usr/bin/env python3
"""Checks a Blick engine end to end on this computer – any OS, any backend, any model.

    python engine/selftest.py --gguf model.gguf                 starts engine/bin/llama-blick-engine itself
    python engine/selftest.py --model qwen3.5:2b --engine http://127.0.0.1:11436   an engine that already runs (Ollama model)

Per model:
  1. a short answer is recorded (every node of every step),
  2. every product with a weight matrix is split into its contributions W[j][i]·x[i]; their sum must reproduce the value
     the model computed (relative to the size of the contributions, --tolerance),
  3. with a tiny memory budget every step is computed again and must be bit-identical to the recording (checksum),
  4. the overview of every step can be read.
Exit code 0 = all passed. Only the Python standard library is used.
"""
from __future__ import annotations

import argparse
import json
import os
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXE = HERE / "bin" / ("llama-blick-engine" + (".exe" if os.name == "nt" else ""))


class Engine:
    def __init__(self, url: str) -> None:
        self.url = url.rstrip("/")

    def call(self, path: str, body: dict | None = None, timeout: float = 600) -> dict:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(self.url + path, data=data, method="POST" if data is not None else "GET",
                                         headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return json.loads(error.read() or b"{}") | {"http_status": error.code}

    def raw(self, path: str, timeout: float = 600) -> bytes:
        with urllib.request.urlopen(self.url + path, timeout=timeout) as response:
            return response.read()


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_engine(exe: Path, extra: list[str]) -> tuple[subprocess.Popen, Engine]:
    port = free_port()
    log = open(HERE / "selftest-engine.log", "w")
    process = subprocess.Popen([str(exe), "--host", "127.0.0.1", "--port", str(port), *extra], stdout=log, stderr=subprocess.STDOUT, cwd=exe.parent)
    engine = Engine(f"http://127.0.0.1:{port}")
    for _ in range(240):
        if process.poll() is not None:
            raise SystemExit(f"Engine beendet sich sofort (Code {process.returncode}), siehe {HERE / 'selftest-engine.log'}")
        try:
            engine.call("/status", timeout=2)
            return process, engine
        except OSError:
            time.sleep(0.5)
    process.kill()
    raise SystemExit("Engine antwortet nicht")


def record(engine: Engine, target: dict, prompt: str, tokens: int) -> dict:
    started = engine.call("/session", target | {"prompt": prompt, "max_tokens": tokens})
    if "error" in started:
        raise RuntimeError(started["error"])
    for _ in range(1200):
        state = engine.call("/session?since=0&schemas=0")
        if state["status"] in ("finished", "error", "stopped"):
            if state["status"] == "error":
                raise RuntimeError(state.get("error") or "Aufnahme fehlgeschlagen")
            return state
        time.sleep(0.25)
    raise RuntimeError("Aufnahme dauert zu lange")


def check(engine: Engine, label: str, target: dict, prompt: str, tokens: int, tolerance: float) -> list[str]:
    problems: list[str] = []
    t0 = time.time()
    state = record(engine, target, prompt, tokens)
    steps = state["steps"]
    nodes = state["schemas"][-1]["nodes"]
    text = "".join(s.get("chosen", "") for s in steps[1:])
    products = [n for n in nodes if n.get("w") and n.get("in", -1) >= 0]
    if not products:
        problems.append("keine Gewichtsprodukte erkannt")
    worst, worst_at, roundings = 0.0, "", {}
    # the prompt step (several tokens at once, other kernels) and the last step (one token)
    schemas = state["schemas"]
    checks = [(i, n) for i in sorted({0, len(steps) - 1}) for n in schemas[steps[i]["schema"]]["nodes"] if n.get("w") and n.get("in", -1) >= 0]
    for step, n in checks:
        d = engine.call(f"/contrib?step={step}&node={n['i']}&rows=4&cols=8")
        if "error" in d:
            problems.append(f"{n['w']} (Schritt {step}): {d['error']}")
            continue
        key = f"{d['weight_type']}→{d['rounding']}"
        roundings[key] = roundings.get(key, 0) + 1
        for row in d["rows"]:
            deviation = abs(row["sum"] - row["y"]) / max(1e-12, row["abs_total"])
            if deviation > worst:
                worst, worst_at = deviation, f"{d['weight']}, Schritt {step}"
            shown = sum(row_c for row_c in d["c"][d["rows"].index(row)])
            if abs(shown + row["rest"] - row["sum"]) > 1e-6 * max(1.0, row["abs_total"]):
                problems.append(f"{d['weight']}: Linien + Rest ≠ Summe")
    if worst > tolerance:
        problems.append(f"Summe der Beiträge weicht um {worst:.1e} ab ({worst_at}), erlaubt {tolerance:.0e}")
    # every step: overview readable, recomputed steps bit-identical (the engine compares the checksums)
    recomputed = 0
    for s in range(len(steps)):
        blob = engine.raw(f"/overview?step={s}&bins=64")
        header = json.loads(blob[4:4 + struct.unpack("<I", blob[:4])[0]])
        if header.get("recomputed"):
            recomputed += 1
            if not header.get("verified"):
                problems.append(f"Schritt {s}: nachgerechnet, aber nicht bitgleich")
    print(f"{'OK  ' if not problems else 'FEHLER'} {label}: {len(steps)} Schritte, {len(nodes)} Knoten/Schritt, "
          f"{len(products)} Gewichtsprodukte × {len({c[0] for c in checks})} Schritte {roundings}, größte Abweichung {worst:.1e}, {recomputed} Schritte nachgerechnet "
          f"und geprüft, Antwort {text!r}, {time.time() - t0:.0f} s", flush=True)
    for problem in problems[:10]:
        print(f"       - {problem}", flush=True)
    return problems


def main() -> None:
    # Windows consoles often use a legacy code page: arrows and umlauts must not stop the program
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--engine", help="URL einer laufenden Engine (sonst wird engine/bin gestartet)")
    parser.add_argument("--exe", default=str(EXE), help="zu startende Engine")
    parser.add_argument("--gguf", action="append", default=[], help="GGUF-Datei (mehrfach möglich)")
    parser.add_argument("--model", action="append", default=[], help="Ollama-Modellname (mehrfach möglich)")
    parser.add_argument("--prompt", default="Once upon a time")
    parser.add_argument("--tokens", type=int, default=6)
    parser.add_argument("--tolerance", type=float, default=1e-3, help="erlaubte relative Abweichung der Beitragssumme")
    parser.add_argument("--engine-args", default="--ram-mb 1", help="Argumente für die gestartete Engine (Standard: alles nachrechnen)")
    args = parser.parse_args()
    if not args.gguf and not args.model:
        parser.error("--gguf oder --model angeben")

    process = None
    if args.engine:
        engine = Engine(args.engine)
    else:
        # GGUF files are named directly, which the engine only allows with --allow-model-path
        process, engine = start_engine(Path(args.exe), args.engine_args.split() + (["--allow-model-path"] if args.gguf else []))
    try:
        status = engine.call("/status")
        print(f"Engine: llama.cpp {status.get('llama_cpp', '?')}, Geräte: {', '.join(d['name'] for d in status.get('devices', [])) or '?'}", flush=True)
        failed = 0
        for label, target in [(g, {"model_path": str(Path(g).resolve())}) for g in args.gguf] + [(m, {"model": m}) for m in args.model]:
            try:
                failed += bool(check(engine, label, target, args.prompt, args.tokens, args.tolerance))
            except Exception as error:
                print(f"FEHLER {label}: {error}", flush=True)
                failed += 1
        engine.call("/unload", {})
    finally:
        if process:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
