"""Characterization tests: pin today's behaviour of the core functions before the refactor."""
from __future__ import annotations

import io
import json
import time
import unittest
import urllib.error

from tests import umgebung  # noqa: F401  (sets DATEN_DIR / OLLAMA_URL before the app modules are imported)
from tests.umgebung import OLLAMA

from arena import fragen, herausforderer, innen, kern, ladepruefung, pruefer

MC = {"id": "x", "frage": "?", "optionen": ["rain", "training", "24", "240"], "antwort": "B", "wertung": "auswahl"}


class Bewertung(unittest.TestCase):
    def test_option_by_letter(self):
        for answer, expected in [("B", "B"), ("b)", "B"), ("(C)", "C"), ("B) training", "B"), ("a", "A"), ("H", None)]:
            self.assertEqual(fragen.gewaehlte_option(answer, MC["optionen"]), expected, answer)

    def test_option_by_text_whole_words_and_longest(self):
        self.assertIsNone(fragen.gewaehlte_option("train", MC["optionen"]))      # not a substring of "training"/"rain"
        self.assertEqual(fragen.gewaehlte_option("240", MC["optionen"]), "D")     # exact match beats "24"
        self.assertEqual(fragen.gewaehlte_option("training", MC["optionen"]), "B")
        self.assertIsNone(fragen.gewaehlte_option("A, C, E", MC["optionen"]))     # several letters → none
        self.assertIsNone(fragen.gewaehlte_option("", MC["optionen"]))

    def test_grading_kinds(self):
        self.assertTrue(fragen.werte(MC, "B")["richtig"])
        self.assertFalse(fragen.werte(MC, "C")["richtig"])
        self.assertEqual(fragen.werte(MC, "C")["erklaerung"], "gewählt C, richtig B")
        number = {"antwort": "3,5", "wertung": "zahl"}
        self.assertTrue(fragen.werte(number, "t = 3.5")["richtig"])
        self.assertTrue(fragen.werte(number, "3,52")["richtig"])                 # within 1 %
        self.assertFalse(fragen.werte(number, "3,6")["richtig"])
        contains = {"antwort": "Paris", "wertung": "enthaelt"}
        self.assertTrue(fragen.werte(contains, "Die Antwort ist paris.")["richtig"])
        exact = {"antwort": "Ja", "wertung": "exakt"}
        self.assertTrue(fragen.werte(exact, "ja")["richtig"])

    def test_free_answer_without_grader_is_estimated(self):
        r = fragen.werte({"antwort": "die katze schläft auf dem sofa", "wertung": "ki"}, "die katze schläft auf dem sofa")
        self.assertTrue(r["richtig"]) ; self.assertTrue(r["geschaetzt"])

    def test_read_answer_json(self):
        self.assertEqual(fragen.lies_antwort('{"antwort": "C"}'), ("C", True))
        self.assertEqual(fragen.lies_antwort('{\n"antwort": "D"'), ("D", False))   # broken JSON: answer recovered, invalid
        self.assertEqual(fragen.lies_antwort(""), ("", False))


class TokenGrenzen(unittest.TestCase):
    def tearDown(self):
        kern.setze_grenzen(None)
        innen.LIVE["aktiv"] = False

    def test_limits_defaults_and_clamping(self):
        self.assertEqual(kern.setze_grenzen(None), {"antwort": 4096, "denken": 16384})
        self.assertEqual(kern.setze_grenzen({"antwort": "x", "denken": 10**9}), {"antwort": 4096, "denken": 65536})
        self.assertEqual(kern.setze_grenzen({"antwort": 1}), {"antwort": 256, "denken": 16384})
        kern.setze_grenzen({"antwort": 8192, "denken": 16384})
        self.assertEqual(kern.kontext(), 16384 + 4096)

    def test_stream_and_non_stream_equal(self):
        msgs = [{"role": "user", "content": "?"}]
        for model, think in [("fake:mini", False), ("fake:denker", True), ("fake:immer", False)]:
            innen.LIVE["aktiv"] = False
            plain = kern.chat(model, msgs, schema=fragen.SCHEMA, think=think)
            innen.LIVE["aktiv"] = True
            streamed = kern.chat(model, msgs, schema=fragen.SCHEMA, think=think)
            for key in ("text", "tokens_aus", "tokens_ein", "gen_s", "abgeschnitten", "grenze", "grenze_art"):
                self.assertEqual(plain[key], streamed[key], (model, key))
            self.assertIsNone(plain["denk_tokens"])                          # only counted when streamed
            self.assertEqual(streamed["denk_tokens"], 8 if think or model == "fake:immer" else 0)

    def test_truncation_flag(self):
        r = kern.chat("fake:mini", [{"role": "user", "content": "?"}], max_tokens=3)
        self.assertTrue(r["abgeschnitten"]) ; self.assertEqual(r["grenze"], 3)

    def test_truncated_detection_and_recompute(self):
        bei = herausforderer._abgeschnitten_bei
        self.assertEqual(bei({"abgeschnitten": True, "grenze": 2048, "grenze_art": "antwort", "antwort": ""}, "antwort"), ("antwort", 2048))
        self.assertEqual(bei({"abgeschnitten": True, "antwort": ""}, "denken"), ("denken", 8192))          # legacy reasoning default
        self.assertEqual(bei({"tokens_aus": 400, "gueltig": False, "antwort": ""}, "antwort"), ("antwort", 400))   # legacy 400 heuristic
        self.assertIsNone(bei({"tokens_aus": 400, "gueltig": False, "antwort": ""}, "denken"))
        self.assertIsNone(bei({"tokens_aus": 400, "gueltig": False, "antwort": "", "grenze": 4096}, "antwort"))
        kern.setze_grenzen({"antwort": 4096, "denken": 16384})
        d = {"laeufe": {"antwort": {"a": {"abgeschnitten": True, "grenze": 2048, "grenze_art": "antwort"},
                                    "b": {"abgeschnitten": True, "grenze": 4096, "grenze_art": "antwort"}, "c": {"gueltig": True}}}, "fertig": "x"}
        herausforderer.JOB["i"] = 10
        self.assertEqual(herausforderer._abgeschnittene_weg(d, {"a", "b", "c"}, ("antwort",)), 1)
        self.assertEqual(sorted(d["laeufe"]["antwort"]), ["b", "c"])
        self.assertNotIn("fertig", d) ; self.assertEqual(herausforderer.JOB["i"], 9)


class Ladefehler(unittest.TestCase):
    def setUp(self):
        ladepruefung._neueste.update(zeit=time.time(), wert=None)   # no GitHub lookup in tests

    def test_classification(self):
        self.assertEqual(ladepruefung.art("error loading model: unknown model architecture: 'neuarch'"), "update")
        self.assertEqual(ladepruefung.art('{"error":"model \'x\' not found"}'), "fehlt")
        self.assertEqual(ladepruefung.art("this model does not support chat"), "kein_chat")
        self.assertEqual(ladepruefung.art("Failed to initialize samplers: std::exception"), "laden")
        self.assertIsNone(ladepruefung.art("timed out"))
        self.assertEqual(ladepruefung.architektur("unknown model architecture: 'neuarch'"), "neuarch")

    def test_reason_mentions_installed_version(self):
        self.assertIn("0.40.19", ladepruefung.ladefehler_grund("unknown model architecture: 'neuarch'"))
        self.assertIsNone(ladepruefung.ladefehler_grund("all good"))

    def test_probe_remembers_failure_and_success(self):
        ladepruefung.pruefe("fake:kaputt")
        self.assertEqual(ladepruefung.alle()["fake:kaputt"]["art"], "update")
        ladepruefung.pruefe("fake:mini")
        self.assertTrue(ladepruefung.laedt("fake:mini"))


class Pruefer(unittest.TestCase):
    def setUp(self):
        self.orig = (pruefer._anfrage, pruefer.schluessel, pruefer.time.sleep)
        pruefer.SPERRE.update(bis=0.0, grund=None)
        self.sleeps = []
        pruefer.schluessel = lambda: "test-key"
        pruefer.time.sleep = self.sleeps.append

    def tearDown(self):
        pruefer._anfrage, pruefer.schluessel, pruefer.time.sleep = self.orig
        pruefer.SPERRE.update(bis=0.0, grund=None)

    def _http(self, code, text):
        def fail(body, key):
            raise urllib.error.HTTPError("u", code, "x", {}, io.BytesIO(text.encode()))
        return fail

    def test_limit_error_fails_at_once_and_locks(self):
        pruefer._anfrage = self._http(403, '{"error":{"message":"Key limit exceeded (total limit)","code":403}}')
        with self.assertRaises(RuntimeError) as e:
            pruefer.urteil_frage({"frage": "x", "antwort": "y"}, "z")
        self.assertIn("Key limit exceeded", str(e.exception))
        self.assertEqual(self.sleeps, [])
        self.assertTrue(pruefer.gesperrt())
        with self.assertRaises(RuntimeError):   # locked: no further request
            pruefer.urteil_frage({"frage": "x", "antwort": "y"}, "z")

    def test_transient_error_backs_off_three_times(self):
        pruefer._anfrage = self._http(429, "rate limited")
        with self.assertRaises(RuntimeError):
            pruefer.urteil_frage({"frage": "x", "antwort": "y"}, "z")
        self.assertEqual(self.sleeps, [3, 12, 27])

    def test_empty_answer_needs_no_request(self):
        pruefer._anfrage = lambda body, key: self.fail("no request expected")
        self.assertEqual(pruefer.urteil_frage({"frage": "x", "antwort": "y"}, "  ")["richtig"], False)

    def test_verdict_from_broken_json(self):
        pruefer._anfrage = lambda body, key: {"choices": [{"message": {"content": '{"richtig": true, "begruendung": "passt'}}]}
        self.assertEqual(pruefer.urteil_frage({"frage": "x", "antwort": "y"}, "y"), {"richtig": True, "begruendung": "passt"})


class Aufbau(unittest.TestCase):
    def test_architecture_from_file(self):
        innen._cache.clear()
        a = innen.aufbau("fake:mini")
        self.assertEqual(a["schichten_anzahl"], 4)
        self.assertEqual([s["typ"] for s in a["schichten"]], ["attention", "ssm", "attention", "attention"])
        self.assertTrue(a["schichten"][3]["moe"]) ; self.assertEqual((a["experten"], a["experten_aktiv"]), (8, 2))
        self.assertEqual(a["wortschatz"], 100)
        self.assertEqual(a["quantisierung"], "Q4_K_M")
        self.assertTrue(a["ausgabe"]["gebunden"])                       # no output.weight → tied to the embedding


class LiveBuffer(unittest.TestCase):
    def test_join_mid_answer_includes_start(self):
        innen.antwort_start("fake:mini", "t", True)
        for _ in range(2000):
            innen.token("x", -0.1, [], True)
        r = innen.live(0)
        self.assertEqual(r["eintraege"][0]["typ"], "start")
        self.assertEqual(r["eintraege"][0]["verpasst"], 2000 - (len(r["eintraege"]) - 1))
        self.assertEqual(innen.live(r["seq"])["eintraege"], [])
        innen.antwort_ende({"eval_count": 2000})


if __name__ == "__main__":
    unittest.main()
