"""Datasets: the bundled demo dataset (demo_data/) and own uploads under <data>/datasets/<id>/.

Two kinds:
  questions – questions.json with questions and expected answers (any topic, from CSV/JSONL/JSON/Excel/…)
  grading   – per subject a tasks.json + reference.json (student answers with a reference grading), optional images

Uploads in the old German file format (aufgaben.json/referenz.json, German field names) are still accepted and converted.
Descriptor and content fields returned to the UI (typ, faecher, aufgaben, antworten, …) keep their names.
"""
from __future__ import annotations

import base64
import json
import re
import shutil
import time
import uuid
from pathlib import Path

from arena import grading, migration, questions, settings

DATASETS_DIR = settings.DATA_DIR / "datasets"
TRASH_DIR = settings.DATA_DIR / "trash"
DEMO_ID = "demo"
QUESTIONS_FILE, DATASET_FILE, TASKS_FILE, REFERENCE_FILE = "questions.json", "dataset.json", "tasks.json", "reference.json"
IMAGE_FOLDER = "bilder"           # image paths inside question datasets are stored as "bilder/<file>"
STAGING_SUFFIX = ".neu"           # a dataset being written; renamed into place when complete
MAX_QUESTIONS = 5000
MAX_IMAGE_BYTES = 4 * 1024 * 1024
TRASH_KEEP_SECONDS = 86400
NAME_LENGTH = 80


def slug(text: str) -> str:
    """File-system safe id: word characters, dots and dashes; length limited in bytes, not characters."""
    value = re.sub(r"[^\w.-]+", "_", text).strip("_.")[:80]
    value = value.encode("utf8")[:150].decode("utf8", "ignore").strip("_.")
    if value.lower() in (DEMO_ID, "") or value.endswith(STAGING_SUFFIX):
        value = (value or "x") + "_"
    return value


def _results_dir() -> Path:
    from arena import benchmark
    return benchmark.RESULTS_DIR


def _write_json(path: Path, data) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    tmp.replace(path)


# ---------------------------------------------------------------- listing
def is_question_dataset(folder: Path) -> bool:
    return (folder / QUESTIONS_FILE).exists()


def load_questions(folder: Path) -> list[dict]:
    return json.loads((folder / QUESTIONS_FILE).read_text(encoding="utf8"))["questions"]


_description_cache: dict[str, tuple] = {}


def describe(folder: Path) -> dict:
    """Cached by the modification times of the files – the list is requested often."""
    try:
        version = tuple(sorted((str(path), path.stat().st_mtime_ns) for path in folder.rglob("*.json")))
    except OSError:
        version = None
    cached = _description_cache.get(str(folder))
    if version and cached and cached[0] == version:
        return cached[1]
    value = _describe_now(folder)
    if version:
        _description_cache[str(folder)] = (version, value)
    return value


def _describe_now(folder: Path) -> dict:
    if is_question_dataset(folder):
        try:
            items = load_questions(folder)
        except (OSError, ValueError, KeyError) as error:
            return {"kind": "questions", "subjects": [], "tasks": 0, "answers": 0, "error": str(error)[:200]}
        topics = sorted({item["topic"] for item in items if item.get("topic")})
        return {"kind": "questions", "subjects": topics or ["allgemein"], "tasks": len(items), "answers": len(items),
                "scorings": sorted({item["scoring"] for item in items}), "images": sum(1 for item in items if item.get("image")),
                "free_answers": sum(1 for item in items if item.get("scoring") == "free")}   # questions only a grader can score reliably
    try:
        entries = grading.load_entries(folder)
    except (OSError, ValueError, KeyError) as error:
        return {"kind": "grading", "subjects": [], "tasks": 0, "answers": 0, "error": str(error)[:200]}
    return {"kind": "grading", "subjects": sorted({entry["subject"] for entry in entries}),
            "tasks": len({entry["task_id"] for entry in entries}), "answers": len(entries)}


def list_datasets() -> list[dict]:
    datasets = [{"id": DEMO_ID, "name": "Demo-Datensatz", "own": False, **describe(grading.DEMO_DATA)}]
    if DATASETS_DIR.exists():
        for folder in sorted(path for path in DATASETS_DIR.iterdir() if path.is_dir() and not path.name.endswith(STAGING_SUFFIX)):
            meta = {}
            if (folder / DATASET_FILE).exists():
                try:
                    meta = json.loads((folder / DATASET_FILE).read_text(encoding="utf8"))
                except (OSError, ValueError):
                    meta = {}   # name falls back to the folder name
            datasets.append({"id": folder.name, "name": meta.get("name") or folder.name, "own": True, **describe(folder)})
    return datasets


def dataset_folder(dataset_id: str) -> Path:
    if dataset_id == DEMO_ID:
        return grading.DEMO_DATA
    folder = DATASETS_DIR / slug(dataset_id)
    if not folder.is_dir():
        raise ValueError("unbekannter Datensatz")
    return folder


# ---------------------------------------------------------------- saving uploads
def _decode_image(item: dict) -> tuple[str, bytes]:
    name = Path(str(item.get("name") or "")).name
    if not re.fullmatch(r"[\w.-]+\.(png|jpe?g|webp|gif)", name, re.I):
        raise ValueError(f"{name}: nur PNG, JPG, WEBP oder GIF")
    try:
        data = base64.b64decode(str(item.get("image") or item.get("bild")).split(",")[-1], validate=True)
    except (ValueError, TypeError):
        raise ValueError(f"{name}: Bild nicht lesbar") from None
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError(f"{name}: Bild größer als 4 MB")
    return name, data


def _store_figures(subject_folder: Path, tasks: dict, images: dict[str, bytes]) -> None:
    """Images are assigned to the subject whose figures name them."""
    for task in tasks.get("tasks", []):
        for figure in task.get("figures") or []:
            file = str(figure.get("file") or "")
            name = Path(file).name
            target = (subject_folder / file).resolve()
            if name in images and re.fullmatch(r"[\w./-]+", file) and ".." not in file and not file.startswith("/") \
                    and subject_folder.resolve() in target.parents:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(images[name])


def save_upload(name: str, files: list[dict]) -> dict:
    """files: [{"name": "tasks.json", "content": {...}}, {"name": "reference.json", ...}, {"name": "x.png", "image": "<base64>"}, …]
    (older clients send "inhalt"/"bild" – accepted as well).

    Per subject one tasks.json (field "tasks") and one reference.json (field "solutions") with the same meta.subject_id
    (old German files: aufgaben.json/referenz.json with "aufgaben"/"loesungen"/meta.fach_id are converted).
    Checks that every task has a solution and every answer a grading. CSV/JSONL/JSON question files go to save_questions."""
    tasks, references, images, raw_question_files = {}, {}, {}, []
    for item in files:
        if item.get("text") is not None:          # general data: CSV / JSONL / JSON
            raw_question_files.append(item)
            continue
        if item.get("image") is not None or item.get("bild") is not None:
            image_name, data = _decode_image(item)
            images[image_name] = data
            continue
        content = item.get("content", item.get("inhalt"))
        if not isinstance(content, dict):
            raise ValueError(f"{item.get('name')}: kein JSON-Objekt")
        if "aufgaben" in content:
            content = migration.tasks_document(content)
        elif "loesungen" in content:
            content = migration.reference_document(content)
        meta = content.get("meta") or {}
        subject = slug(str(meta.get("subject_id") or meta.get("subject") or "fach").lower())
        if "tasks" in content:
            tasks[subject] = content
        elif "solutions" in content:
            references[subject] = content
        else:
            raise ValueError(f"{item.get('name')}: weder tasks.json (Feld „tasks“) noch reference.json (Feld „solutions“)")
    if raw_question_files and not tasks:
        return save_questions(name, raw_question_files, images)
    if not tasks:
        raise ValueError("Keine tasks.json dabei")
    missing = [subject for subject in tasks if subject not in references]
    if missing:
        raise ValueError(f"Zu Fach „{missing[0]}“ fehlt die reference.json (beide brauchen dieselbe meta.subject_id)")
    target = DATASETS_DIR / slug(name)
    staging = target.with_name(target.name + STAGING_SUFFIX)
    shutil.rmtree(staging, ignore_errors=True)
    for subject in tasks:
        (staging / subject).mkdir(parents=True)
        (staging / subject / TASKS_FILE).write_text(json.dumps(tasks[subject], ensure_ascii=False), encoding="utf8")
        (staging / subject / REFERENCE_FILE).write_text(json.dumps(references[subject], ensure_ascii=False), encoding="utf8")
        _store_figures(staging / subject, tasks[subject], images)
    try:
        if not grading.load_entries(staging):
            raise ValueError("Keine Schülerantworten gefunden")
    except KeyError as error:
        shutil.rmtree(staging, ignore_errors=True)
        raise ValueError(f"Fehlendes Feld oder fehlende Lösung/Bewertung: {error}") from None
    except (OSError, ValueError, TypeError) as error:
        shutil.rmtree(staging, ignore_errors=True)
        raise ValueError(f"Datensatz nicht lesbar: {error}") from None
    return _publish(staging, target, name)


def _publish(staging: Path, target: Path, name: str) -> dict:
    (staging / DATASET_FILE).write_text(json.dumps({"name": name.strip()[:NAME_LENGTH]}, ensure_ascii=False), encoding="utf8")
    shutil.rmtree(target, ignore_errors=True)
    shutil.rmtree(_results_dir() / target.name, ignore_errors=True)   # old results no longer match
    staging.replace(target)
    return {"id": target.name, "name": name, **describe(target)}


def save_questions(name: str, raw_files: list[dict], images: dict) -> dict:
    """General question dataset from CSV/JSONL/JSON (+ images) → <data>/datasets/<id>/questions.json"""
    items = []
    for item in raw_files:
        try:
            rows = questions.read_rows(str(item.get("name") or ""), str(item["text"]))
        except (ValueError, KeyError, TypeError) as error:
            raise ValueError(f"{item.get('name')}: nicht lesbar ({str(error)[:80]})") from None
        items += questions.normalize(rows, item.get("name") or "")
    return save_question_list(name, items, images)


def save_question_list(name: str, items: list[dict], images: dict | None = None) -> dict:
    images = images or {}
    items = items[:MAX_QUESTIONS]   # at most 5000 questions per dataset (as in the import)
    if not items:
        raise ValueError("Keine Fragen erkannt. Nötig sind je Zeile eine Frage (z. B. Spalte „frage“ oder „question“) und eine Soll-Antwort (z. B. „antwort“ oder „answer“).")
    target = DATASETS_DIR / slug(name)
    staging = target.with_name(target.name + STAGING_SUFFIX)
    shutil.rmtree(staging, ignore_errors=True)
    (staging / IMAGE_FOLDER).mkdir(parents=True)
    for item in items:
        if item.get("image"):
            image_name = Path(item["image"]).name
            if image_name in images:
                (staging / IMAGE_FOLDER / image_name).write_bytes(images[image_name])
                item["image"] = f"{IMAGE_FOLDER}/{image_name}"
            else:
                item.pop("image")
    (staging / QUESTIONS_FILE).write_text(json.dumps({"meta": {"name": name, "kind": "questions"}, "questions": items}, ensure_ascii=False), encoding="utf8")
    return _publish(staging, target, name)


# ---------------------------------------------------------------- deleting entries (with undo)
def _back_up(folder: Path, dataset_id: str) -> tuple[str, Path]:
    """Clean up backups older than a day, then save the current state (for undo)."""
    for old in TRASH_DIR.glob("*/*"):
        if time.time() - old.stat().st_mtime > TRASH_KEEP_SECONDS:
            shutil.rmtree(old, ignore_errors=True)
    token = uuid.uuid4().hex[:16]
    backup = TRASH_DIR / slug(dataset_id) / token
    for source in folder.rglob("*.json"):
        copy = backup / source.relative_to(folder)
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, copy)
    return token, backup


def _remove_questions(folder: Path, ids: set[str]) -> int:
    document = json.loads((folder / QUESTIONS_FILE).read_text(encoding="utf8"))
    remaining = [item for item in document["questions"] if str(item["id"]) not in ids]
    if not remaining:
        raise ValueError("Alle Fragen ausgewählt – dann bitte den ganzen Datensatz entfernen.")
    removed = len(document["questions"]) - len(remaining)
    document["questions"] = remaining
    _write_json(folder / QUESTIONS_FILE, document)
    return removed


def _remove_tasks(folder: Path, ids: set[str]) -> int:
    changed, removed, remaining = [], 0, 0
    for subject_folder in (path for path in folder.iterdir() if (path / TASKS_FILE).exists()):
        tasks = json.loads((subject_folder / TASKS_FILE).read_text(encoding="utf8"))
        reference = json.loads((subject_folder / REFERENCE_FILE).read_text(encoding="utf8"))
        before = len(tasks["tasks"])
        tasks["tasks"] = [task for task in tasks["tasks"] if str(task["id"]) not in ids]
        reference["solutions"] = [solution for solution in reference["solutions"] if str(solution["id"]) not in ids]
        removed += before - len(tasks["tasks"])
        remaining += len(tasks["tasks"])
        changed.append((subject_folder, tasks, reference))
    if not remaining:
        raise ValueError("Alle Aufgaben ausgewählt – dann bitte den ganzen Datensatz entfernen.")
    for subject_folder, tasks, reference in changed:
        _write_json(subject_folder / TASKS_FILE, tasks)
        _write_json(subject_folder / REFERENCE_FILE, reference)
    return removed


def delete_entries(dataset_id: str, ids: list, running_datasets: list[str] | None = None) -> dict:
    """Remove single questions or tasks (with their answers). The old state is backed up (undo)."""
    if dataset_id == DEMO_ID:
        raise ValueError("Der Demo-Datensatz bleibt unverändert.")
    if dataset_id in (running_datasets or []):
        raise RuntimeError("Gerade läuft ein Benchmark auf diesem Datensatz – erst danach lassen sich Einträge löschen.")
    folder, selected = dataset_folder(dataset_id), {str(item) for item in ids}
    if not selected:
        raise ValueError("Nichts ausgewählt.")
    token, backup = _back_up(folder, dataset_id)
    try:
        removed = _remove_questions(folder, selected) if is_question_dataset(folder) else _remove_tasks(folder, selected)
    except ValueError:
        shutil.rmtree(backup, ignore_errors=True)
        raise
    return {"token": token, "deleted": removed, **describe(folder)}


def restore_entries(dataset_id: str, token: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{16}", token or ""):
        raise ValueError("ungültige Sicherung")
    folder, backup = dataset_folder(dataset_id), TRASH_DIR / slug(dataset_id) / token
    if not backup.is_dir():
        raise ValueError("Die Sicherung gibt es nicht mehr.")
    for source in backup.rglob("*.json"):
        target = folder / source.relative_to(backup)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
    shutil.rmtree(backup, ignore_errors=True)
    return describe(folder)


def delete_dataset(dataset_id: str) -> None:
    if dataset_id == DEMO_ID:
        raise ValueError("Der Demo-Datensatz bleibt.")
    shutil.rmtree(dataset_folder(dataset_id))
    shutil.rmtree(_results_dir() / slug(dataset_id), ignore_errors=True)


# ---------------------------------------------------------------- content per dataset (chat and data tab)
_content_cache: dict[str, tuple] = {}


def load_dataset(dataset_id: str) -> dict:
    """Entries of a dataset, cached (reloaded when the files change).
    questions: {kind, questions (by id), question_list, folder} · grading: {kind, entries, answers (by id), tasks (by id)}."""
    folder = dataset_folder(dataset_id)
    if is_question_dataset(folder):
        items = load_questions(folder)
        return {"kind": "questions", "questions": {item["id"]: item for item in items}, "question_list": items, "folder": folder}
    version = max((path.stat().st_mtime for path in folder.rglob("*.json")), default=0)
    if dataset_id not in _content_cache or _content_cache[dataset_id][0] != version:
        entries = grading.load_entries(folder)
        tasks: dict = {}
        for entry in entries:
            tasks.setdefault(entry["task_id"], entry)
        _content_cache[dataset_id] = (version, {"kind": "grading", "entries": entries, "answers": {entry["id"]: entry for entry in entries}, "tasks": tasks})
    return _content_cache[dataset_id][1]




def task_list(dataset_id: str) -> list[dict]:
    """Tasks with student answers and reference grading – for the data tab and the selection in the chat.
    Questions are returned with their dataset fields plus kind "question" and their image as a figure."""
    content = load_dataset(dataset_id)
    if content["kind"] == "questions":
        return [{**item, "kind": "question", "figures": [{"path": item["image"], "description": ""}] if item.get("image") else []}
                for item in content["question_list"]]
    tasks: dict = {}
    for entry in content["entries"]:
        task = tasks.setdefault(entry["task_id"], {
            "id": entry["task_id"], "subject": entry["subject"], "topic": entry["topic"], "grade_level": entry["grade_level"],
            "task_type": entry["task_type"], "hint": entry["hint"], "max_points": entry["max_points"], "model_solution": entry["model_solution"],
            "rubric": entry["rubric"], "task": entry["task_text"], "figures": entry["figures"], "answers": []})
        task["answers"].append({"id": entry["id"], "answer": entry["student_answer"], "trap": entry.get("trap"), "reference": entry["reference"]})
    return list(tasks.values())


def delete_all() -> None:
    """Own datasets and the trash (part of the full reset)."""
    for folder in (DATASETS_DIR, TRASH_DIR):
        shutil.rmtree(folder, ignore_errors=True)
    _content_cache.clear()
    _description_cache.clear()
