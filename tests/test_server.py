"""Characterization tests against the real HTTP server (server.py as a subprocess, fake Ollama)."""
from __future__ import annotations

import json
import tempfile
import time
import unittest
from pathlib import Path

from tests import umgebung
from tests.umgebung import AppServer, write_question_dataset


class Lauf(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data = Path(tempfile.mkdtemp(prefix="mv-app-"))
        (data / "einstellungen.json").write_text(json.dumps({"eingerichtet": True}), encoding="utf8")
        cls.ds = write_question_dataset(data)
        cls.app = AppServer(data)

    @classmethod
    def tearDownClass(cls):
        cls.app.stop()

    def test_1_run_lifecycle(self):
        app = self.app
        self.assertIn(self.ds, [d["id"] for d in app.get("/api/arena")["datensaetze"]])
        code, job = app.post("/api/arena/start", {"datensaetze": [self.ds], "modelle": ["fake:mini", "fake:immer"], "modi": ["antwort"], "pruefer": False})
        self.assertEqual(code, 200, job)
        self.assertTrue(job["laeuft"]) ; self.assertEqual(job["n"], 6)
        self.assertEqual(job["grenzen"], {"antwort": 4096, "denken": 16384}) ; self.assertIs(job["pruefer"], False)
        job = app.wait_until_idle()
        self.assertEqual((job["ende"], job["i"], job["fehler"]), ("fertig", 6, None))

        results = {x["modell"]: x for x in app.get(f"/api/arena?datensatz={self.ds}")["ergebnisse"]}
        for model in ("fake:mini", "fake:immer"):
            g = results[model]["modi"]["antwort"]["gesamt"]
            self.assertEqual(g["anzahl"], 3)
            self.assertAlmostEqual(g["treffer"], 2 / 3, places=3)      # fake always answers B; f3 expects C
            self.assertTrue(results[model]["fertig"])
        self.assertEqual(results["fake:immer"]["modi"]["antwort"]["gesamt"]["denkt_anteil"], 1.0)
        self.assertEqual(results["fake:mini"]["modi"]["antwort"]["gesamt"]["denkt_anteil"], 0.0)

        runs = app.get("/api/laeufe")
        self.assertEqual(len(runs), 1)
        run = runs[0]
        self.assertEqual((run["ende"], run["datensaetze"], run["modelle"], run["modi"], run["pruefer"]), ("fertig", [self.ds], ["fake:mini", "fake:immer"], ["antwort"], False))
        detail = app.get(f"/api/lauf?id={run['id']}")
        rows = {z["modell"]: z for z in detail["datensaetze"][0]["zeilen"]}
        self.assertEqual(rows["fake:mini"]["antworten"], 3)

        live = app.get("/api/innen/live?seit=0")
        kinds = [e["typ"] for e in live["eintraege"]]
        self.assertIn("start", kinds) ; self.assertIn("t", kinds) ; self.assertIn("ende", kinds) ; self.assertIn("wertung", kinds)
        token = next(e for e in live["eintraege"] if e["typ"] == "t")
        self.assertEqual(len(token["alt"]), 4) ; self.assertIsNotNone(token["p"])
        aufbau = app.get("/api/innen/aufbau?modell=fake:mini")
        self.assertEqual(aufbau["schichten_anzahl"], 4)

        # a second run on the same data only computes what is missing
        code, job = app.post("/api/arena/start", {"datensaetze": [self.ds], "modelle": ["fake:mini"], "modi": ["antwort"], "pruefer": False})
        self.assertEqual(code, 200) ; self.assertEqual(job["i"], 3)
        app.wait_until_idle()
        self.assertEqual(len(app.get("/api/laeufe")), 2)

    def test_2_delete_run_removes_answers_from_overall(self):
        app = self.app
        first = app.get("/api/laeufe")[-1]
        code, r = app.post("/api/arena/lauf-loeschen", {"id": first["id"]})
        self.assertEqual(code, 200) ; self.assertEqual(r["geloescht"], 6)
        self.assertNotIn(first["id"], [x["id"] for x in app.get("/api/laeufe")])
        self.assertEqual(app.get(f"/api/arena?datensatz={self.ds}")["ergebnisse"], [])   # files without answers are removed

    def test_3_stop_and_misc_endpoints(self):
        app = self.app
        stand = app.get("/api/pruefer/stand")
        self.assertEqual((stand["gesetzt"], stand["gesperrt"], stand["guthaben"]), (False, None, None))
        code, r = app.post("/api/arena/start", {"datensaetze": [self.ds], "modelle": ["nicht:da"], "modi": ["antwort"]})
        self.assertEqual(code, 400)
        code, r = app.post("/api/arena/start", {"datensaetze": [self.ds], "modelle": ["fake:kaputt"], "modi": ["antwort"], "neu": True, "pruefer": False})
        self.assertEqual(code, 200)
        app.wait_until_idle()
        res = {x["modell"]: x for x in app.get(f"/api/arena?datensatz={self.ds}")["ergebnisse"]}
        self.assertIn("neuarch", res["fake:kaputt"]["ladefehler"])   # load error is reported, not counted as answers
        code, r = app.request("POST", "/api/arena/start", None)
        self.assertEqual(code, 415)   # only JSON is accepted (CSRF protection)


class Rekonstruktion(unittest.TestCase):
    def test_legacy_answers_get_one_run_per_day(self):
        from arena import herausforderer
        data = Path(herausforderer.ORDNER)
        folder = data / "testfragen"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "fake_mini.json").write_text(json.dumps({"modell": "fake:mini", "datensatz": "testfragen", "gestartet": "2026-11-29T10:00:00",
                                                         "fertig": "2026-11-29T11:00:00", "laeufe": {"antwort": {"f1": {"gueltig": True}, "f2": {"gueltig": True}}}}), encoding="utf8")
        (folder / "fake_immer.json").write_text(json.dumps({"modell": "fake:immer", "datensatz": "testfragen",
                                                          "laeufe": {"antwort": {"f1": {"gueltig": True}}}}), encoding="utf8")   # no start time → file day
        self.assertEqual(herausforderer.alte_laeufe_rekonstruieren(), 3)
        self.assertEqual(herausforderer.alte_laeufe_rekonstruieren(), 0)             # idempotent
        runs = {x["id"]: x for x in herausforderer.laeufe()}
        self.assertIn("alt-2026-11-29", runs)
        self.assertTrue(runs["alt-2026-11-29"]["rekonstruiert"])
        self.assertEqual(runs["alt-2026-11-29"]["i"], 2)
        today = time.strftime("%Y-%m-%d")
        self.assertIn(f"alt-{today}", runs)


if __name__ == "__main__":
    unittest.main()
