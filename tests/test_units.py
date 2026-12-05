"""Characterization tests: pin the behaviour of the core functions across the refactor."""
from __future__ import annotations

import io
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path

from tests import environment  # noqa: F401  (sets DATA_DIR / OLLAMA_URL before the app modules are imported)

from arena import benchmark, grader, load_check, migration, model_view, ollama, questions, run_history, run_options

MC = {"id": "x", "question": "?", "options": ["rain", "training", "24", "240"], "answer": "B", "scoring": "choice"}


class Scoring(unittest.TestCase):
    def test_option_by_letter(self):
        for answer, expected in [("B", "B"), ("b)", "B"), ("(C)", "C"), ("B) training", "B"), ("a", "A"), ("H", None)]:
            self.assertEqual(questions.chosen_option(answer, MC["options"]), expected, answer)

    def test_option_by_text_whole_words_and_longest(self):
        self.assertIsNone(questions.chosen_option("train", MC["options"]))      # not a substring of "training"/"rain"
        self.assertEqual(questions.chosen_option("240", MC["options"]), "D")     # exact match beats "24"
        self.assertEqual(questions.chosen_option("training", MC["options"]), "B")
        self.assertIsNone(questions.chosen_option("A, C, E", MC["options"]))     # several letters → none
        self.assertIsNone(questions.chosen_option("", MC["options"]))

    def test_scoring_kinds(self):
        self.assertTrue(questions.score(MC, "B")["correct"])
        self.assertFalse(questions.score(MC, "C")["correct"])
        self.assertEqual(questions.score(MC, "C")["explanation"], "gewählt C, richtig B")
        number = {"answer": "3,5", "scoring": "number"}
        self.assertTrue(questions.score(number, "t = 3.5")["correct"])
        self.assertTrue(questions.score(number, "3,52")["correct"])                 # within 1 %
        self.assertFalse(questions.score(number, "3,6")["correct"])
        self.assertTrue(questions.score({"answer": "Paris", "scoring": "contains"}, "Die Antwort ist paris.")["correct"])
        self.assertTrue(questions.score({"answer": "Ja", "scoring": "exact"}, "ja")["correct"])

    def test_legacy_scoring_values_still_score(self):
        self.assertTrue(questions.score({**MC, "scoring": "auswahl"}, "B")["correct"])

    def test_free_answer_without_grader_is_estimated(self):
        result = questions.score({"answer": "die katze schläft auf dem sofa", "scoring": "free"}, "die katze schläft auf dem sofa")
        self.assertTrue(result["correct"])
        self.assertTrue(result["estimated"])

    def test_parse_answer_json(self):
        self.assertEqual(questions.parse_answer('{"antwort": "C"}'), ("C", True))
        self.assertEqual(questions.parse_answer('{\n"antwort": "D"'), ("D", False))   # broken JSON: answer recovered, invalid
        self.assertEqual(questions.parse_answer(""), ("", False))

    def test_column_mapping_accepts_legacy_keys(self):
        rows = [{"Frage": "Was?", "Antwort": "Ja"}]
        self.assertEqual(questions.normalize_with(rows, {"frage": "Frage", "antwort": "Antwort"}),
                         questions.normalize_with(rows, {"question": "Frage", "answer": "Antwort"}))


class TokenLimits(unittest.TestCase):
    def tearDown(self):
        ollama.set_limits(None)
        model_view.LIVE.active = False

    def test_limits_defaults_and_clamping(self):
        self.assertEqual(ollama.set_limits(None), {"direct": 4096, "reasoning": 16384})
        self.assertEqual(ollama.set_limits({"direct": "x", "reasoning": 10**9}), {"direct": 4096, "reasoning": 65536})
        self.assertEqual(ollama.set_limits({"direct": 1}), {"direct": 256, "reasoning": 16384})
        ollama.set_limits({"direct": 8192, "reasoning": 16384})
        self.assertEqual(ollama.context_size(), 16384 + 4096)

    def test_stream_and_non_stream_equal(self):
        messages = [{"role": "user", "content": "?"}]
        for model, think in [("fake:mini", False), ("fake:thinker", True), ("fake:always", False)]:
            model_view.LIVE.active = False
            plain = ollama.chat(model, messages, schema=questions.SCHEMA, think=think)
            model_view.LIVE.active = True
            streamed = ollama.chat(model, messages, schema=questions.SCHEMA, think=think)
            for key in ("text", "tokens_out", "tokens_in", "gen_s", "truncated", "limit", "limit_kind"):
                self.assertEqual(plain[key], streamed[key], (model, key))
            self.assertIsNone(plain["thinking_tokens"])                          # only counted when streamed
            self.assertEqual(streamed["thinking_tokens"], 8 if think or model == "fake:always" else 0)

    def test_truncation_flag(self):
        result = ollama.chat("fake:mini", [{"role": "user", "content": "?"}], max_tokens=3)
        self.assertTrue(result["truncated"])
        self.assertEqual(result["limit"], 3)

    def test_truncated_detection_and_recompute(self):
        cut = benchmark.truncated_at
        self.assertEqual(cut({"truncated": True, "limit": 2048, "limit_kind": "direct", "answer": ""}, "direct"), ("direct", 2048))
        self.assertEqual(cut({"truncated": True, "answer": ""}, "reasoning"), ("reasoning", 8192))           # legacy reasoning default
        self.assertEqual(cut({"tokens_out": 400, "valid": False, "answer": ""}, "direct"), ("direct", 400))  # legacy 400 heuristic
        self.assertIsNone(cut({"tokens_out": 400, "valid": False, "answer": ""}, "reasoning"))
        self.assertIsNone(cut({"tokens_out": 400, "valid": False, "answer": "", "limit": 4096}, "direct"))
        ollama.set_limits({"direct": 4096, "reasoning": 16384})
        document = {"modes": {"direct": {"a": {"truncated": True, "limit": 2048, "limit_kind": "direct"},
                                         "b": {"truncated": True, "limit": 4096, "limit_kind": "direct"}, "c": {"valid": True}}}, "finished_at": "x"}
        self.assertEqual(benchmark._drop_truncated(document, {"a", "b", "c"}, ("direct",)), 1)
        self.assertEqual(sorted(document["modes"]["direct"]), ["b", "c"])
        self.assertNotIn("finished_at", document)


class LoadFailures(unittest.TestCase):
    def test_classification(self):
        self.assertEqual(load_check.classify("error loading model: unknown model architecture: 'neuarch'"), "needs_update")
        self.assertEqual(load_check.classify('{"error":"model \'x\' not found"}'), "missing")
        self.assertEqual(load_check.classify("this model does not support chat"), "not_chat")
        self.assertEqual(load_check.classify("Failed to initialize samplers: std::exception"), "not_loadable")
        self.assertIsNone(load_check.classify("timed out"))
        self.assertEqual(load_check.architecture("unknown model architecture: 'neuarch'"), "neuarch")

    def test_reason_mentions_installed_version(self):
        self.assertIn("0.40.19", load_check.reason("unknown model architecture: 'neuarch'"))
        self.assertIsNone(load_check.reason("all good"))

    def test_status_info_makes_no_github_request(self):
        info = load_check.info()   # CHECK_OLLAMA_UPDATES=0 and no background refresh: cache only
        self.assertEqual((info["version"], info["latest"], info["update"]), ("0.40.19", None, False))

    def test_probe_remembers_failure_and_success(self):
        load_check.probe("fake:broken")
        self.assertEqual(load_check.known_failures()["fake:broken"]["kind"], "needs_update")
        load_check.probe("fake:mini")
        self.assertTrue(load_check.loads("fake:mini"))


class Grader(unittest.TestCase):
    QUESTION = {"question": "x", "answer": "y"}

    def setUp(self):
        self.original = (grader.request, grader.api_key, grader.time.sleep)
        grader.LOCK.until, grader.LOCK.reason = 0.0, None
        self.sleeps = []
        self.closed = []
        grader.api_key = lambda: "test-key"
        grader.time.sleep = self.sleeps.append

    def tearDown(self):
        grader.request, grader.api_key, grader.time.sleep = self.original
        grader.LOCK.until, grader.LOCK.reason = 0.0, None

    def _http(self, code, text):
        def fail(body, key):
            error = urllib.error.HTTPError("u", code, "x", {}, io.BytesIO(text.encode()))
            original_close = error.close
            error.close = lambda: (self.closed.append(code), original_close())
            raise error
        return fail

    def test_limit_error_fails_at_once_and_locks(self):
        grader.request = self._http(403, '{"error":{"message":"Key limit exceeded (total limit)","code":403}}')
        with self.assertRaises(RuntimeError) as raised:
            grader.judge_answer(self.QUESTION, "z")
        self.assertIn("Key limit exceeded", str(raised.exception))
        self.assertEqual(self.sleeps, [])
        self.assertTrue(grader.locked_reason())
        with self.assertRaises(RuntimeError):   # locked: no further request
            grader.judge_answer(self.QUESTION, "z")

    def test_transient_error_backs_off_three_times_and_closes_errors(self):
        grader.request = self._http(429, "rate limited")
        with self.assertRaises(RuntimeError):
            grader.judge_answer(self.QUESTION, "z")
        self.assertEqual(self.sleeps, [3, 12, 27])
        self.assertEqual(self.closed, [429, 429, 429])   # no ResourceWarning: every HTTPError is closed

    def test_empty_answer_needs_no_request(self):
        grader.request = lambda body, key: self.fail("no request expected")
        self.assertEqual(grader.judge_answer(self.QUESTION, "  ")["correct"], False)

    def test_verdict_from_broken_json(self):
        grader.request = lambda body, key: {"choices": [{"message": {"content": '{"richtig": true, "begruendung": "passt'}}]}
        self.assertEqual(grader.judge_answer(self.QUESTION, "y"), {"correct": True, "reason": "passt"})


class Architecture(unittest.TestCase):
    def test_architecture_from_file(self):
        model_view._architectures.clear()
        result = model_view.architecture("fake:mini")
        self.assertEqual(result["layer_count"], 4)
        self.assertEqual([layer["kind"] for layer in result["layers"]], ["attention", "ssm", "attention", "attention"])
        self.assertTrue(result["layers"][3]["moe"])
        self.assertEqual((result["experts"], result["experts_active"]), (8, 2))
        self.assertEqual(result["vocabulary"], 100)
        self.assertEqual(result["quantization"], "Q4_K_M")
        self.assertTrue(result["output"]["tied"])                       # no output.weight → tied to the embedding


class LiveBuffer(unittest.TestCase):
    def test_join_mid_answer_includes_start(self):
        model_view.answer_started("fake:mini", "t", True)
        for _ in range(2000):
            model_view.token("x", -0.1, [], True)
        result = model_view.live_since(0)
        self.assertEqual(result["entries"][0]["kind"], "start")
        self.assertEqual(result["entries"][0]["missed"], 2000 - (len(result["entries"]) - 1))
        self.assertEqual(model_view.live_since(result["seq"])["entries"], [])
        model_view.answer_finished({"eval_count": 2000})


class RunHistory(unittest.TestCase):
    def setUp(self):
        self.original = run_history.RUNS_FILE
        run_history.RUNS_FILE = Path(tempfile.mkdtemp(prefix="mv-runs-")) / "runs.json"

    def tearDown(self):
        run_history.RUNS_FILE = self.original

    def test_resume_keeps_the_run_entry(self):
        run_id = run_history.new_run({"datasets": ["a"], "models": ["m1"]})
        run_history.finish_run(run_id, {"outcome": "stopped"})
        self.assertEqual(run_history.new_run({"datasets": ["a"], "models": ["m2"]}, resume_run_id=run_id), run_id)
        runs = run_history.read_runs()
        self.assertEqual(len(runs), 1)
        self.assertEqual((runs[0]["outcome"], runs[0]["models"]), (None, ["m1", "m2"]))

    def test_unknown_resume_id_creates_a_new_run(self):
        self.assertNotEqual(run_history.new_run({"models": []}, resume_run_id="nope"), "nope")

    def test_reconstruction_uses_the_answer_timestamp(self):
        results = Path(tempfile.mkdtemp(prefix="mv-results-"))
        (results / "ds").mkdir()
        (results / "ds" / "m.json").write_text(json.dumps({"model": "m", "dataset": "ds", "started_at": "2026-11-20T09:00:00", "modes": {"direct": {
            "a": {"valid": True}, "b": {"valid": True, "time": "2026-11-22T08:00:00"}}}}), encoding="utf8")
        self.assertEqual(run_history.reconstruct_legacy_runs(results), 2)
        answers = json.loads((results / "ds" / "m.json").read_text(encoding="utf8"))["modes"]["direct"]
        self.assertEqual((answers["a"]["run"], answers["b"]["run"]), ("legacy-2026-11-20", "legacy-2026-11-22"))


    def test_deleting_a_result_file_updates_the_runs(self):
        results = Path(tempfile.mkdtemp(prefix="mv-results-"))
        for dataset in ("ds1", "ds2"):
            (results / dataset).mkdir()
        write = lambda dataset, model, runs: (results / dataset / f"{model}.json").write_text(json.dumps({"model": model, "dataset": dataset, "modes": {"direct": {
            f"q{i}": {"valid": True, "run": run, "tokens_out": 10} for i, run in enumerate(runs)}}}), encoding="utf8")
        write("ds1", "m1", ["r1", "r1", "r2"])
        write("ds2", "m1", ["r2"])
        write("ds1", "m2", ["r1"])
        run_history._write_runs([{"id": "r2", "models": ["m1"], "done": 2, "tokens": 20}, {"id": "r1", "models": ["m1", "m2"], "done": 3, "tokens": 30}])
        self.assertEqual(run_history.delete_result_file(results, results / "ds1" / "m1.json", "m1"), 3)
        runs = {run["id"]: run for run in run_history.read_runs()}
        self.assertEqual((runs["r1"]["models"], runs["r1"]["done"], runs["r1"]["tokens"]), (["m2"], 1, 10))   # m1 has no r1 answers left
        self.assertEqual((runs["r2"]["models"], runs["r2"]["done"]), (["m1"], 1))                            # m1 still has r2 answers in ds2
        run_history.delete_result_file(results, results / "ds2" / "m1.json", "m1")
        self.assertEqual([run["id"] for run in run_history.read_runs()], ["r1"])                               # r2 had only m1 → gone


class RunOptions(unittest.TestCase):
    def tearDown(self):
        run_options.reset()

    def test_apply_changes_prompts_and_sampling_until_reset(self):
        default_prompt = questions.SYSTEM_PROMPT
        changed = run_options.apply({"temperature": 5, "seed": "7", "prompts": {"questions": "  Antworte knapp.  ", "grading": run_options.defaults()["prompts"]["grading"]}})
        self.assertEqual(changed, {"temperature": 2.0, "seed": 7, "prompts": {"questions": "Antworte knapp."}})   # clamped; unchanged prompt not listed
        self.assertEqual((ollama.BASE_OPTIONS["temperature"], ollama.BASE_OPTIONS["seed"]), (2.0, 7))
        self.assertEqual(questions.build_prompt({"question": "Was ist 2+2?", "scoring": "free"})[0]["content"], "Antworte knapp.")
        run_options.reset()
        self.assertEqual(questions.SYSTEM_PROMPT, default_prompt)
        self.assertEqual(ollama.BASE_OPTIONS["temperature"], run_options.defaults()["temperature"])
        self.assertEqual(run_options.apply({"prompts": {"questions": ""}, "temperature": "x"}), {})


class Migration(unittest.TestCase):
    def test_converts_the_german_layout_once_with_backup(self):
        data = Path(tempfile.mkdtemp(prefix="mv-migrate-"))
        environment.write_legacy_layout(data)
        report = migration.migrate(data)
        backup = Path(report["backup"])
        self.assertTrue(backup.name.startswith(migration.BACKUP_PREFIX))
        self.assertTrue((backup / "einstellungen.json").exists())
        self.assertEqual(json.loads((data / "schema.json").read_text())["version"], migration.SCHEMA_VERSION)
        self.assertEqual(json.loads((data / "settings.json").read_text()), {"setup_done": True, "grader_model": "x/y", "tool_calculator": False})
        questions_file = json.loads((data / "datasets" / "testfragen" / "questions.json").read_text())
        self.assertEqual(questions_file["meta"]["kind"], "questions")
        self.assertEqual(questions_file["questions"][0], {"id": "f1", "question": "Was ist 2 + 2?", "options": ["3", "4", "5"], "answer": "B", "scoring": "choice"})
        result = json.loads((data / "results" / "testfragen" / "fake_mini.json").read_text())
        self.assertEqual(sorted(result["modes"]), ["direct", "tools"])
        self.assertEqual(result["modes"]["direct"]["f1"], {"valid": True, "answer": "B", "correct": True, "scoring": "choice", "seconds": 1.5, "tokens_out": 7,
                                                           "truncated": False, "limit": 4096, "limit_kind": "direct", "thinking_tokens": 0,
                                                           "run": "20261128-100000"})
        self.assertEqual(result["modes"]["direct"]["f2"]["calculations"], [{"tool": "rechner", "expression": "2+2", "result": "4"}])
        self.assertEqual(result["modes"]["tools"]["f1"]["note"], "ohne Werkzeug")
        self.assertEqual((result["finished_at"], result["notes"], result["limits"]),
                         ("2026-11-28T10:01:00", {"reasoning": "Modell hat keinen Reasoning-Modus"}, {"direct": {"direct": 4096, "reasoning": 16384}}))
        runs = json.loads((data / "runs.json").read_text())
        self.assertEqual((runs[0]["outcome"], runs[0]["modes"], runs[0]["use_grader"], runs[0]["done"]), ("finished", ["direct", "tools"], False, 3))
        self.assertEqual((runs[1]["id"], runs[1]["reconstructed"]), ("legacy-2026-11-20", True))
        failures = json.loads((data / "load_failures.json").read_text())
        self.assertEqual(failures["fake:broken"], {"kind": "needs_update", "reason": "x", "architecture": "neuarch", "ollama_version": "0.40.19", "time": 1})
        snapshot = {path: path.read_bytes() for path in data.rglob("*.json") if migration.BACKUP_PREFIX not in str(path)}
        self.assertIsNone(migration.migrate(data))                                  # marker present: nothing to do
        (data / "schema.json").unlink()
        migration.migrate(data)                                                     # re-applied without marker: same content
        self.assertEqual({path: path.read_bytes() for path in snapshot}, snapshot)

    def test_upload_of_german_files_is_converted(self):
        tasks = {"meta": {"fach": "Mathe", "fach_id": "mathe"}, "aufgaben": [{"id": "t1", "aufgabe": "1+1?", "abbildungen": [{"datei": "a.png", "beschreibung": "x"}],
                                                                           "schuelerantworten": [{"id": "a1", "antwort": "2", "falle": True}]}]}
        converted = migration.tasks_document(tasks)
        self.assertEqual(converted["meta"], {"subject": "Mathe", "subject_id": "mathe"})
        self.assertEqual(converted["tasks"][0]["figures"], [{"file": "a.png", "description": "x"}])
        self.assertEqual(converted["tasks"][0]["student_answers"], [{"id": "a1", "answer": "2", "trap": True}])
        reference = migration.reference_document({"loesungen": [{"id": "t1", "max_punkte": 2, "musterloesung": "2", "bewertungskriterien": [{"text": "r", "punkte": 2}],
                                                                 "bewertungen": [{"antwort_id": "a1", "punkte": 2, "referenz_feedback": "ok"}]}]})
        self.assertEqual(reference["solutions"][0], {"id": "t1", "max_points": 2, "model_solution": "2", "rubric": [{"text": "r", "points": 2}],
                                                     "gradings": [{"answer_id": "a1", "points": 2, "reference_feedback": "ok"}]})


if __name__ == "__main__":
    unittest.main()
