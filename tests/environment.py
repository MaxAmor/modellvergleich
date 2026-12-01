"""Shared test environment: a temporary data directory and one fake Ollama for the whole test process.

Import this module BEFORE any `arena` module – the app reads DATA_DIR and OLLAMA_URL at import time.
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
SECRET_VARIABLES = ("GRADER_API_KEY", "PRUEFER_API_KEY", "OPENROUTER_API_KEY")
STARTUP_ATTEMPTS = 100

os.environ["DATA_DIR"] = str(DATA_DIR)
os.environ["OLLAMA_URL"] = OLLAMA.url
os.environ["CHECK_OLLAMA_UPDATES"] = "0"   # no GitHub lookup in tests
for name in SECRET_VARIABLES + ("DATEN_DIR",):
    os.environ.pop(name, None)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

QUESTIONS = [
    {"id": "f1", "question": "Was ist 2 + 2?", "options": ["3", "4", "5"], "answer": "B", "scoring": "choice"},
    {"id": "f2", "question": "Hauptstadt von Frankreich?", "options": ["Berlin", "Paris", "Rom"], "answer": "B", "scoring": "choice"},
    {"id": "f3", "question": "Welche Farbe hat der Himmel?", "options": ["Grün", "Rot", "Blau"], "answer": "C", "scoring": "choice"},
]
LEGACY_QUESTIONS = [{"id": item["id"], "frage": item["question"], "optionen": item["options"], "antwort": item["answer"], "wertung": "auswahl"}
                    for item in QUESTIONS]


def write_question_dataset(data_dir: Path, dataset_id: str = "testfragen", questions: list | None = None) -> str:
    """A tiny question dataset in the format the importer writes (questions.json + dataset.json)."""
    folder = data_dir / "datasets" / dataset_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "questions.json").write_text(json.dumps({"meta": {"name": "Testfragen", "kind": "questions"}, "questions": questions or QUESTIONS},
                                                      ensure_ascii=False), encoding="utf8")
    (folder / "dataset.json").write_text(json.dumps({"name": "Testfragen"}), encoding="utf8")
    return dataset_id


def write_legacy_layout(data_dir: Path, dataset_id: str = "testfragen") -> None:
    """The German data layout before the English refactor (schema version 1, no marker)."""
    folder = data_dir / "datensaetze" / dataset_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "fragen.json").write_text(json.dumps({"meta": {"name": "Testfragen", "typ": "fragen"}, "fragen": LEGACY_QUESTIONS}, ensure_ascii=False),
                                        encoding="utf8")
    (folder / "datensatz.json").write_text(json.dumps({"name": "Testfragen"}), encoding="utf8")
    (data_dir / "einstellungen.json").write_text(json.dumps({"eingerichtet": True, "pruefer_modell": "x/y", "werkzeug_rechner": False}), encoding="utf8")
    results = data_dir / "arena" / dataset_id
    results.mkdir(parents=True, exist_ok=True)
    answer = {"gueltig": True, "antwort": "B", "richtig": True, "wertung": "auswahl", "sekunden": 1.5, "tokens_aus": 7, "abgeschnitten": False,
              "grenze": 4096, "grenze_art": "antwort", "denk_tokens": 0, "lauf": "20261128-100000"}
    (results / "fake_mini.json").write_text(json.dumps({
        "modell": "fake:mini", "datensatz": dataset_id, "gestartet": "2026-11-28T10:00:00", "fertig": "2026-11-28T10:01:00",
        "grenzen": {"antwort": {"antwort": 4096, "denken": 16384}}, "hinweise": {"denken": "Modell hat keinen Reasoning-Modus"},
        "laeufe": {"antwort": {"f1": answer, "f2": {**answer, "rechnungen": [{"werkzeug": "rechner", "ausdruck": "2+2", "ergebnis": "4"}]}},
                   "rechner": {"f1": {**answer, "hinweis": "ohne Werkzeug"}}}}), encoding="utf8")
    (data_dir / "laeufe.json").write_text(json.dumps([{"id": "20261128-100000", "start": "2026-11-28T10:00:00", "ende": "fertig",
                                                       "datensaetze": [dataset_id], "modelle": ["fake:mini"], "modi": ["antwort", "rechner"],
                                                       "grenzen": {"antwort": 4096, "denken": 16384}, "pruefer": False, "n": 3, "i": 3},
                                                      {"id": "alt-2026-11-20", "start": "2026-11-20T00:00:00", "ende": "fertig", "rekonstruiert": True}]),
                                          encoding="utf8")
    (data_dir / "ladefehler.json").write_text(json.dumps({"fake:broken": {"art": "update", "grund": "x", "architektur": "neuarch",
                                                                          "ollama": "0.40.19", "zeit": 1}}), encoding="utf8")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class AppServer:
    """The real server.py as a subprocess with its own data directory, talking to the fake Ollama."""

    def __init__(self, data_dir: Path | None = None, extra_env: dict | None = None):
        self.data_dir = Path(data_dir or tempfile.mkdtemp(prefix="mv-app-"))
        self.port = free_port()
        env = {**os.environ, "DATA_DIR": str(self.data_dir), "OLLAMA_URL": OLLAMA.url, "HOST": "127.0.0.1", "PORT": str(self.port), **(extra_env or {})}
        for name in SECRET_VARIABLES:
            env.pop(name, None)
        self.proc = subprocess.Popen([sys.executable, str(ROOT / "server.py")], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(STARTUP_ATTEMPTS):
            try:
                self.get("/api/settings")
                return
            except (OSError, RuntimeError):
                if self.proc.poll() is not None:
                    break
                time.sleep(0.1)
        raise RuntimeError("server did not start: " + self.output())

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(self.url + path, data=data, method=method, headers={"Content-Type": "application/json"} if data is not None else {})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"{}")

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
            job = self.get("/api/benchmark")["job"]
            if not job.get("running"):
                return job
            time.sleep(0.2)
        raise TimeoutError("run did not finish")

    def output(self) -> str:
        try:
            self.proc.terminate()
            return self.proc.communicate(timeout=5)[0].decode(errors="replace")
        except (OSError, subprocess.TimeoutExpired):
            return ""

    def stop(self) -> None:
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        if self.proc.stdout:
            self.proc.stdout.close()
        shutil.rmtree(self.data_dir, ignore_errors=True)
