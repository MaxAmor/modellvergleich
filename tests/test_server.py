"""Characterization tests against the real HTTP server (server.py as a subprocess, fake Ollama)."""
from __future__ import annotations

import http.client
import json
import tempfile
import time
import unittest
from pathlib import Path

from tests import environment  # noqa: F401  (sets DATA_DIR / OLLAMA_URL before the app modules are imported)
from tests.environment import AppServer, write_legacy_layout, write_question_dataset


class Run(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data = Path(tempfile.mkdtemp(prefix="mv-app-"))
        (data / "settings.json").write_text(json.dumps({"setup_done": True}), encoding="utf8")
        (data / "schema.json").write_text(json.dumps({"version": 2}), encoding="utf8")
        cls.dataset = write_question_dataset(data)
        cls.app = AppServer(data)

    @classmethod
    def tearDownClass(cls):
        cls.app.stop()

    def test_1_run_lifecycle(self):
        app = self.app
        self.assertIn(self.dataset, [item["id"] for item in app.get("/api/benchmark")["datasets"]])
        code, job = app.post("/api/benchmark/start", {"datasets": [self.dataset], "models": ["fake:mini", "fake:always"], "modes": ["direct"], "use_grader": False})
        self.assertEqual(code, 200, job)
        self.assertTrue(job["running"])
        self.assertEqual(job["total"], 6)
        self.assertEqual(job["limits"], {"direct": 4096, "reasoning": 16384})
        self.assertIs(job["use_grader"], False)
        job = app.wait_until_idle()
        self.assertEqual((job["outcome"], job["done"], job["error"]), ("finished", 6, None))

        results = {row["model"]: row for row in app.get(f"/api/benchmark?dataset={self.dataset}")["results"]}
        for model in ("fake:mini", "fake:always"):
            summary = results[model]["modes"]["direct"]["summary"]
            self.assertEqual(summary["count"], 3)
            self.assertAlmostEqual(summary["accuracy"], 2 / 3, places=3)      # fake always answers B; f3 expects C
            self.assertTrue(results[model]["finished_at"])
        self.assertEqual(results["fake:always"]["modes"]["direct"]["summary"]["thinking_share"], 1.0)
        self.assertEqual(results["fake:mini"]["modes"]["direct"]["summary"]["thinking_share"], 0.0)

        runs = app.get("/api/runs")
        self.assertEqual(len(runs), 1)
        run = runs[0]
        self.assertEqual((run["outcome"], run["datasets"], run["models"], run["modes"], run["use_grader"]),
                         ("finished", [self.dataset], ["fake:mini", "fake:always"], ["direct"], False))
        detail = app.get(f"/api/runs/detail?id={run['id']}")
        rows = {row["model"]: row for row in detail["datasets"][0]["rows"]}
        self.assertEqual(rows["fake:mini"]["answers"], 3)
        self.assertEqual(detail["datasets"][0]["kind"], "questions")

        live = app.get("/api/model-view/live?since=0")
        kinds = [entry["kind"] for entry in live["entries"]]
        for kind in ("start", "token", "end", "verdict"):
            self.assertIn(kind, kinds)
        token = next(entry for entry in live["entries"] if entry["kind"] == "token")
        self.assertEqual(len(token["alternatives"]), 4)
        self.assertIsNotNone(token["logprob"])
        self.assertEqual(app.get("/api/model-view/architecture?model=fake:mini")["layer_count"], 4)

        # a second run on the same data only computes what is missing
        code, job = app.post("/api/benchmark/start", {"datasets": [self.dataset], "models": ["fake:mini"], "modes": ["direct"], "use_grader": False})
        self.assertEqual(code, 200)
        self.assertEqual(job["done"], 3)
        app.wait_until_idle()
        self.assertEqual(len(app.get("/api/runs")), 2)

    def test_2_resume_keeps_the_run_entry(self):
        app = self.app
        latest = app.get("/api/runs")[0]
        code, job = app.post("/api/benchmark/start", {"datasets": [self.dataset], "models": ["fake:mini"], "modes": ["direct"], "use_grader": False,
                                                      "resume_run_id": latest["id"]})
        self.assertEqual(code, 200, job)
        self.assertEqual(job["run_id"], latest["id"])
        app.wait_until_idle()
        self.assertEqual(len(app.get("/api/runs")), 2)

    def test_3_delete_run_removes_answers_from_overall(self):
        app = self.app
        first = app.get("/api/runs")[-1]
        code, result = app.post("/api/runs/delete", {"id": first["id"]})
        self.assertEqual(code, 200)
        self.assertEqual(result["deleted"], 6)
        self.assertNotIn(first["id"], [run["id"] for run in app.get("/api/runs")])
        self.assertEqual(app.get(f"/api/benchmark?dataset={self.dataset}")["results"], [])   # files without answers are removed

    def test_4_stop_and_misc_endpoints(self):
        app = self.app
        status = app.get("/api/grader/status")
        self.assertEqual((status["key_set"], status["locked_reason"], status["credit"]), (False, None, None))
        code, _ = app.post("/api/benchmark/start", {"datasets": [self.dataset], "models": ["nicht:da"], "modes": ["direct"]})
        self.assertEqual(code, 400)
        code, _ = app.post("/api/benchmark/start", {"datasets": [self.dataset], "models": ["fake:broken"], "modes": ["direct"], "recompute": True, "use_grader": False})
        self.assertEqual(code, 200)
        app.wait_until_idle()
        results = {row["model"]: row for row in app.get(f"/api/benchmark?dataset={self.dataset}")["results"]}
        self.assertIn("neuarch", results["fake:broken"]["load_error"])   # load error is reported, not counted as answers
        code, body = app.request("POST", "/api/benchmark/start", None)
        self.assertEqual(code, 415)   # only JSON is accepted (CSRF protection)
        self.assertIn("error", body)
        code, body = app.request("GET", "/api/arena")
        self.assertEqual((code, body), (404, {"error": "nicht gefunden"}))

    def test_5_pages_and_status(self):
        app = self.app
        code, _ = app.request("GET", "/api/status")
        self.assertEqual(code, 200)
        status = app.get("/api/status")
        self.assertEqual((status["ok"], status["setup_done"], status["ollama"]["latest"]), (True, True, None))
        self.assertIn("fake:mini", status["models"])
        response = self._raw_get("/einrichtung?x=1")
        self.assertEqual((response.status, response.getheader("Location")), (302, "/setup?x=1"))
        for path in ("/setup", "/i18n.js", "/model_view.js"):
            self.assertEqual(self._raw_get(path).status, 200, path)

    def _raw_get(self, path: str) -> http.client.HTTPResponse:
        """Without following redirects."""
        connection = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=5)
        self.addCleanup(connection.close)
        connection.request("GET", path)
        response = connection.getresponse()
        response.read()
        return response

    def test_6_dataset_content_and_question_stream(self):
        app = self.app
        tasks = app.get(f"/api/datasets/content?id={self.dataset}")["tasks"]
        self.assertEqual((tasks[0]["question"], tasks[0]["kind"]), ("Was ist 2 + 2?", "question"))
        demo = app.get("/api/datasets/content?id=demo")["tasks"]
        self.assertTrue(all(answer["reference"]["grade"] for task in demo for answer in task["answers"]))


class LegacyData(unittest.TestCase):
    def test_server_migrates_the_german_layout_on_start(self):
        data = Path(tempfile.mkdtemp(prefix="mv-legacy-"))
        write_legacy_layout(data)
        app = AppServer(data)
        try:
            self.assertEqual(json.loads((data / "schema.json").read_text())["version"], 2)
            self.assertTrue(any(path.name.startswith("backup-before-english-") for path in data.iterdir()))
            rows = {row["model"]: row for row in app.get("/api/benchmark?dataset=testfragen")["results"]}
            self.assertEqual(rows["fake:mini"]["modes"]["direct"]["summary"]["count"], 2)
            self.assertIn("20261128-100000", [run["id"] for run in app.get("/api/runs")])
        finally:
            app.stop()


class Reconstruction(unittest.TestCase):
    def test_legacy_answers_get_one_run_per_day(self):
        from arena import benchmark
        folder = Path(benchmark.RESULTS_DIR) / "testfragen"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "fake_mini.json").write_text(json.dumps({"model": "fake:mini", "dataset": "testfragen", "started_at": "2026-11-29T10:00:00",
                                                         "finished_at": "2026-11-29T11:00:00", "modes": {"direct": {"f1": {"valid": True}, "f2": {"valid": True}}}}),
                                               encoding="utf8")
        (folder / "fake_always.json").write_text(json.dumps({"model": "fake:always", "dataset": "testfragen",
                                                           "modes": {"direct": {"f1": {"valid": True}}}}), encoding="utf8")   # no start time → file day
        self.assertEqual(benchmark.reconstruct_legacy_runs(), 3)
        self.assertEqual(benchmark.reconstruct_legacy_runs(), 0)             # idempotent
        runs = {run["id"]: run for run in benchmark.list_runs()}
        self.assertIn("legacy-2026-11-29", runs)
        self.assertTrue(runs["legacy-2026-11-29"]["reconstructed"])
        self.assertEqual(runs["legacy-2026-11-29"]["done"], 2)
        self.assertIn(f"legacy-{time.strftime('%Y-%m-%d')}", runs)


if __name__ == "__main__":
    unittest.main()
