"""Shared test environment: a temporary data directory and one fake Ollama for the whole test process.

Import this module BEFORE any `arena` module – the app reads DATEN_DIR and OLLAMA_URL at import time.
"""
from __future__ import annotations

import atexit
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from tests.fake_ollama import FakeOllama

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(tempfile.mkdtemp(prefix="mv-test-"))
atexit.register(shutil.rmtree, DATA_DIR, ignore_errors=True)
OLLAMA = FakeOllama().start()

os.environ["DATEN_DIR"] = str(DATA_DIR)
os.environ["OLLAMA_URL"] = OLLAMA.url
os.environ.pop("PRUEFER_API_KEY", None)
os.environ.pop("OPENROUTER_API_KEY", None)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

QUESTIONS = [
    {"id": "f1", "frage": "Was ist 2 + 2?", "optionen": ["3", "4", "5"], "antwort": "B", "wertung": "auswahl"},
    {"id": "f2", "frage": "Hauptstadt von Frankreich?", "optionen": ["Berlin", "Paris", "Rom"], "antwort": "B", "wertung": "auswahl"},
    {"id": "f3", "frage": "Welche Farbe hat der Himmel?", "optionen": ["Grün", "Rot", "Blau"], "antwort": "C", "wertung": "auswahl"},
]


def write_question_dataset(data_dir: Path, ds_id: str = "testfragen", questions: list | None = None) -> str:
    """A tiny question dataset in the format the importer writes (fragen.json + datensatz.json)."""
    folder = data_dir / "datensaetze" / ds_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "fragen.json").write_text(json.dumps({"meta": {"name": "Testfragen", "typ": "fragen"}, "fragen": questions or QUESTIONS}, ensure_ascii=False), encoding="utf8")
    (folder / "datensatz.json").write_text(json.dumps({"name": "Testfragen"}), encoding="utf8")
    return ds_id


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class AppServer:
    """The real server.py as a subprocess with its own data directory, talking to the fake Ollama."""

    def __init__(self, data_dir: Path | None = None, extra_env: dict | None = None):
        self.data_dir = Path(data_dir or tempfile.mkdtemp(prefix="mv-app-"))
        self.port = free_port()
        env = {**os.environ, "DATEN_DIR": str(self.data_dir), "OLLAMA_URL": OLLAMA.url, "HOST": "127.0.0.1", "PORT": str(self.port), **(extra_env or {})}
        env.pop("PRUEFER_API_KEY", None)
        self.proc = subprocess.Popen([sys.executable, str(ROOT / "server.py")], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(100):
            try:
                self.get("/api/einstellungen")
                return
            except Exception:
                time.sleep(0.1)
        raise RuntimeError("server did not start: " + self.output())

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.url + path, data=data, method=method, headers={"Content-Type": "application/json"} if data is not None else {})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def get(self, path: str) -> dict:
        code, data = self.request("GET", path)
        if code != 200:
            raise RuntimeError(f"GET {path} → {code}: {data}")
        return data

    def post(self, path: str, body: dict) -> tuple[int, dict]:
        return self.request("POST", path, body)

    def wait_until_idle(self, timeout: float = 30) -> dict:
        end = time.time() + timeout
        while time.time() < end:
            job = self.get("/api/arena")["job"]
            if not job.get("laeuft"):
                return job
            time.sleep(0.2)
        raise TimeoutError("run did not finish")

    def output(self) -> str:
        try:
            self.proc.terminate()
            return self.proc.communicate(timeout=5)[0].decode(errors="replace")
        except Exception:
            return ""

    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        shutil.rmtree(self.data_dir, ignore_errors=True)
