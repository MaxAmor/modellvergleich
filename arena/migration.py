"""One-time data migration from the German layout (schema 1) to the English layout (schema 2), plus converters
for German dataset files that people still upload.

Runs on server start before the HTTP server, only when no benchmark is running:
  1. <data>/schema.json says version ≥ 2 → nothing to do.
  2. Back up the whole data directory to <data>/backup-before-english-<YYYYmmdd-HHMMSS>/ (abort on failure).
  3. Rename files and folders, rewrite every JSON file with the field maps below (unknown keys are kept).
  4. Write the marker last. Every step is idempotent, so a crash mid-way is repaired by the next start.
See docs/GLOSSARY.md for the full map.
"""
from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path

SCHEMA_VERSION = 2
SCHEMA_FILE = "schema.json"
BACKUP_PREFIX = "backup-before-english-"

# ---------------------------------------------------------------- value maps
MODES = {"antwort": "direct", "denken": "reasoning", "rechner": "tools", "werkzeuge": "with_tools", "muster": "with_solution", "bild": "with_image"}
SCORING = {"auswahl": "choice", "zahl": "number", "enthaelt": "contains", "exakt": "exact", "ki": "free"}
LIMIT_KINDS = {"antwort": "direct", "denken": "reasoning"}
OUTCOMES = {"fertig": "finished", "angehalten": "stopped", "fehler": "failed", "laeuft": "running"}
LOAD_FAILURE_KINDS = {"update": "needs_update", "kein_chat": "not_chat", "fehlt": "missing", "laden": "not_loadable"}
LEGACY_RUN_PREFIX, RUN_PREFIX = "alt-", "legacy-"

# ---------------------------------------------------------------- key maps
ANSWER_KEYS = {
    "gueltig": "valid", "antwort": "answer", "richtig": "correct", "wertung": "scoring", "erklaerung": "explanation",
    "geschaetzt": "estimated", "sekunden": "seconds", "rechnungen": "calculations", "hinweis": "note", "abgeschnitten": "truncated",
    "grenze": "limit", "grenze_art": "limit_kind", "tokens_aus": "tokens_out", "tokens_ein": "tokens_in", "denk_tokens": "thinking_tokens",
    "lauf": "run", "punkte": "points", "note": "grade", "note_modell": "grade_model", "tipp": "tip", "abbildung": "figure", "roh": "raw",
}
OWN_SOLUTION_KEYS = {"loesung": "solution", "endergebnis": "final_result", "testeingaben": "test_inputs"}
CALCULATION_KEYS = {"werkzeug": "tool", "ausdruck": "expression", "ergebnis": "result"}
RESULT_KEYS = {"modell": "model", "datensatz": "dataset", "laeufe": "modes", "gestartet": "started_at", "fertig": "finished_at",
               "loesungen": "solutions", "hinweise": "notes", "grenzen": "limits", "ladefehler": "load_error", "ladefehler_ollama": "load_error_ollama"}
RUN_KEYS = {"start": "started_at", "ende": "outcome", "ende_zeit": "ended_at", "datensaetze": "datasets", "modelle": "models", "modi": "modes",
            "grenzen": "limits", "pruefer": "use_grader", "neu": "recompute", "n": "total", "vorher": "done_before", "i": "done", "tok": "tokens",
            "fehler": "error", "rekonstruiert": "reconstructed"}
LOAD_FAILURE_KEYS = {"art": "kind", "grund": "reason", "architektur": "architecture", "ollama": "ollama_version", "zeit": "time"}
SETTINGS_KEYS = {"eingerichtet": "setup_done", "pruefer_url": "grader_url", "pruefer_modell": "grader_model", "pruefer_key": "grader_key",
                 "modelle_verwalten": "manage_models", "eigener_code": "run_code", "werkzeug_rechner": "tool_calculator",
                 "werkzeug_sympy": "tool_sympy", "demo": "show_demo", "kaggle_nutzer": "kaggle_user"}
QUESTION_KEYS = {"frage": "question", "antwort": "answer", "optionen": "options", "wertung": "scoring", "thema": "topic", "kontext": "context", "bild": "image"}
TASK_KEYS = {"thema": "topic", "klasse": "grade_level", "aufgabentyp": "task_type", "aufgabe": "task", "hinweis": "hint", "max_punkte": "max_points",
             "abbildungen": "figures", "schuelerantworten": "student_answers"}
FIGURE_KEYS = {"datei": "file", "beschreibung": "description"}
STUDENT_ANSWER_KEYS = {"antwort": "answer", "falle": "trap"}
META_KEYS = {"fach": "subject", "fach_id": "subject_id", "sprache": "language", "typ": "kind", "lizenz": "license", "hinweis": "note"}
SCHEMA_NAMES = {"modellvergleich.aufgaben/1": "modellvergleich.tasks/1", "modellvergleich.referenz/1": "modellvergleich.reference/1"}
SOLUTION_KEYS = {"musterloesung": "model_solution", "bewertungskriterien": "rubric", "bewertungen": "gradings", "loesungsvarianten": "solution_variants",
                 "max_punkte": "max_points"}
GRADING_KEYS = {"antwort_id": "answer_id", "punkte": "points", "referenz_feedback": "reference_feedback"}
CRITERION_KEYS = {"punkte": "points"}
FILE_RENAMES = {"einstellungen.json": "settings.json", "laeufe.json": "runs.json", "ladefehler.json": "load_failures.json"}
DATASET_FILE_RENAMES = {"fragen.json": "questions.json", "datensatz.json": "dataset.json", "aufgaben.json": "tasks.json", "referenz.json": "reference.json"}
FOLDER_RENAMES = {"arena": "results", "datensaetze": "datasets", "papierkorb": "trash"}


def rename_keys(data: dict, mapping: dict) -> dict:
    """Keys through the map (English keys and unknown keys stay)."""
    return {mapping.get(key, key): value for key, value in data.items()} if isinstance(data, dict) else data


def _value(value, mapping: dict):
    return mapping.get(value, value) if isinstance(value, str) else value


def _run_id(value):
    return RUN_PREFIX + value[len(LEGACY_RUN_PREFIX):] if isinstance(value, str) and value.startswith(LEGACY_RUN_PREFIX) else value


def _limits(limits) -> dict:
    return rename_keys(limits, LIMIT_KINDS) if isinstance(limits, dict) else limits


# ---------------------------------------------------------------- documents
def answer(item: dict) -> dict:
    """Old answers always carry "gueltig". Already converted answers are returned unchanged – "note" is a hint in
    new question answers but meant the grade in old grading answers, so converting twice would corrupt it."""
    if "gueltig" not in item:
        return item
    item = rename_keys(item, ANSWER_KEYS)
    if "scoring" in item:
        item["scoring"] = _value(item["scoring"], SCORING)
    if "limit_kind" in item:
        item["limit_kind"] = _value(item["limit_kind"], LIMIT_KINDS)
    if "run" in item:
        item["run"] = _run_id(item["run"])
    if isinstance(item.get("calculations"), list):
        item["calculations"] = [rename_keys(calc, CALCULATION_KEYS) for calc in item["calculations"]]
    return item


def result_document(document: dict) -> dict:
    document = rename_keys(document, RESULT_KEYS)
    if isinstance(document.get("modes"), dict):
        document["modes"] = {MODES.get(mode, mode): {entry_id: answer(item) if isinstance(item, dict) else item for entry_id, item in (answers or {}).items()}
                             for mode, answers in document["modes"].items()}
    if isinstance(document.get("notes"), dict):
        document["notes"] = rename_keys(document["notes"], MODES)
    if isinstance(document.get("limits"), dict):
        document["limits"] = {MODES.get(mode, mode): _limits(limits) for mode, limits in document["limits"].items()}
    if isinstance(document.get("solutions"), dict):
        document["solutions"] = {task_id: rename_keys(solution, {**OWN_SOLUTION_KEYS, "sekunden": "seconds"}) if isinstance(solution, dict) else solution for task_id, solution in document["solutions"].items()}
    return document


def run_entry(run: dict) -> dict:
    run = rename_keys(run, RUN_KEYS)
    run["id"] = _run_id(run.get("id"))
    run["outcome"] = _value(run.get("outcome"), OUTCOMES)
    if isinstance(run.get("modes"), list):
        run["modes"] = [MODES.get(mode, mode) for mode in run["modes"]]
    if "limits" in run:
        run["limits"] = _limits(run["limits"])
    return run


def load_failures_document(document: dict) -> dict:
    converted = {}
    for model, record in (document or {}).items():
        record = rename_keys(record, LOAD_FAILURE_KEYS)
        if "kind" in record:
            record["kind"] = _value(record["kind"], LOAD_FAILURE_KINDS)
        converted[model] = record
    return converted


def settings_document(document: dict) -> dict:
    return rename_keys(document, SETTINGS_KEYS)


def question(item: dict) -> dict:
    item = rename_keys(item, QUESTION_KEYS)
    if "scoring" in item:
        item["scoring"] = _value(item["scoring"], SCORING)
    return item


def questions_document(document: dict) -> dict:
    """fragen.json / questions.json → {"meta": {name, kind}, "questions": [...]}."""
    meta = rename_keys(document.get("meta") or {}, META_KEYS)
    if meta.get("kind") == "fragen":
        meta["kind"] = "questions"
    items = document.get("questions", document.get("fragen", []))
    return {**{key: value for key, value in document.items() if key not in ("meta", "fragen", "questions")},
            "meta": meta, "questions": [question(item) for item in items]}


def _meta(meta: dict | None) -> dict:
    meta = rename_keys(meta or {}, META_KEYS)
    if meta.get("schema") in SCHEMA_NAMES:
        meta["schema"] = SCHEMA_NAMES[meta["schema"]]
    return meta


def tasks_document(document: dict) -> dict:
    """aufgaben.json (German) or tasks.json → tasks.json."""
    tasks = []
    for task in document.get("tasks", document.get("aufgaben", [])):
        task = rename_keys(task, TASK_KEYS)
        task["figures"] = [rename_keys(figure, FIGURE_KEYS) for figure in task.get("figures") or []]
        task["student_answers"] = [rename_keys(item, STUDENT_ANSWER_KEYS) for item in task.get("student_answers") or []]
        tasks.append(task)
    rest = {key: value for key, value in document.items() if key not in ("meta", "aufgaben", "tasks")}
    return {**rest, "meta": _meta(document.get("meta")), "tasks": tasks}


def reference_document(document: dict) -> dict:
    """referenz.json (German) or reference.json → reference.json."""
    solutions = []
    for solution in document.get("solutions", document.get("loesungen", [])):
        solution = rename_keys(solution, SOLUTION_KEYS)
        solution["rubric"] = [rename_keys(criterion, CRITERION_KEYS) if isinstance(criterion, dict) else criterion for criterion in solution.get("rubric") or []]
        solution["gradings"] = [rename_keys(grading, GRADING_KEYS) for grading in solution.get("gradings") or []]
        solutions.append(solution)
    rest = {key: value for key, value in document.items() if key not in ("meta", "loesungen", "solutions")}
    return {**rest, "meta": _meta(document.get("meta")), "solutions": solutions}


# ---------------------------------------------------------------- file operations
def _read(path: Path):
    return json.loads(path.read_text(encoding="utf8"))


def _write(path: Path, data) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    if path.name == "settings.json":
        os.chmod(tmp, 0o600)   # contains API keys
    tmp.replace(path)


def _rename(source: Path, target: Path) -> None:
    """Move source to target unless the target already exists (idempotent)."""
    if source.exists() and not target.exists():
        source.rename(target)


def _convert(path: Path, converter) -> bool:
    try:
        original = _read(path)
    except (OSError, ValueError) as error:
        print(f"migration: skipped unreadable {path.name}: {error}", flush=True)
        return False
    converted = converter(original)
    if converted != original:
        _write(path, converted)
        return True
    return False


def _backup(data_dir: Path) -> Path:
    """Copy everything except earlier backups (Ollama blobs live in their own volume, not here)."""
    stamp = time.strftime("%Y%m%d-%H%M%S")
    target, number = data_dir / (BACKUP_PREFIX + stamp), 2
    while target.exists():   # a second migration within the same second (crash and restart)
        target, number = data_dir / f"{BACKUP_PREFIX}{stamp}-{number}", number + 1
    ignore = shutil.ignore_patterns(BACKUP_PREFIX + "*")
    target.mkdir()
    for item in data_dir.iterdir():
        if item.name.startswith(BACKUP_PREFIX) or item == target:
            continue
        if item.is_dir():
            shutil.copytree(item, target / item.name, ignore=ignore)
        else:
            shutil.copy2(item, target / item.name)
    return target


def _convert_dataset_folder(folder: Path) -> int:
    count = 0
    for old, new in DATASET_FILE_RENAMES.items():
        for path in list(folder.rglob(old)):
            _rename(path, path.with_name(new))
    for path in folder.rglob("questions.json"):
        count += _convert(path, questions_document)
    for path in folder.rglob("tasks.json"):
        count += _convert(path, tasks_document)
    for path in folder.rglob("reference.json"):
        count += _convert(path, reference_document)
    return count


def needs_migration(data_dir: Path) -> bool:
    try:
        return int(_read(data_dir / SCHEMA_FILE).get("version", 1)) < SCHEMA_VERSION
    except (OSError, ValueError, AttributeError):
        return True


def migrate(data_dir: Path, results_dir: Path | None = None) -> dict | None:
    """Convert the data directory to schema 2. Returns a summary, or None when nothing had to be done.
    Raises OSError if the backup cannot be written (the caller must not start the server then)."""
    if not data_dir.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        _write(data_dir / SCHEMA_FILE, {"version": SCHEMA_VERSION})
        return None
    if not needs_migration(data_dir):
        return None
    has_content = any(not item.name.startswith(BACKUP_PREFIX) for item in data_dir.iterdir())
    backup = _backup(data_dir) if has_content else None
    for old, new in FILE_RENAMES.items():
        _rename(data_dir / old, data_dir / new)
    for old, new in FOLDER_RENAMES.items():
        _rename(data_dir / old, data_dir / new)
    results_dir = results_dir or data_dir / "results"
    converted = 0
    if (data_dir / "settings.json").exists():
        converted += _convert(data_dir / "settings.json", settings_document)
    if (data_dir / "runs.json").exists():
        converted += _convert(data_dir / "runs.json", lambda runs: [run_entry(run) for run in runs] if isinstance(runs, list) else runs)
    if (data_dir / "load_failures.json").exists():
        converted += _convert(data_dir / "load_failures.json", load_failures_document)
    for path in results_dir.glob("*/*.json") if results_dir.exists() else []:
        converted += _convert(path, result_document)
    if (data_dir / "datasets").exists():
        converted += _convert_dataset_folder(data_dir / "datasets")
    if (data_dir / "trash").exists():
        converted += _convert_dataset_folder(data_dir / "trash")   # undo backups must match the new layout too
    _write(data_dir / SCHEMA_FILE, {"version": SCHEMA_VERSION})
    return {"converted": converted, "backup": str(backup) if backup else None}
