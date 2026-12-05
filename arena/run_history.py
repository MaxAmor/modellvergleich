"""Run history: every benchmark run with its settings and outcome (<data>/runs.json, newest first).

Every stored answer carries the id of the run that produced it ("run"), so the overall ranking is exactly the union
of all runs, and deleting a run removes its answers everywhere. Answers from before the run history are assigned to
one reconstructed run per day ("legacy-YYYY-MM-DD").
"""
from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

from arena import settings

RUNS_FILE = settings.DATA_DIR / "runs.json"
MAX_RUNS = 300
LEGACY_PREFIX = "legacy-"
UNDATED_LEGACY_ID = "legacy-unbekannt"   # an earlier reconstruction without a date; reassigned on the next start
_lock = threading.Lock()


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def read_runs() -> list[dict]:
    try:
        return json.loads(RUNS_FILE.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return []


def _write_runs(runs: list[dict]) -> None:
    RUNS_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = RUNS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(runs[:MAX_RUNS], ensure_ascii=False), encoding="utf8")
    tmp.replace(RUNS_FILE)


def new_run(info: dict, resume_run_id: str | None = None) -> str:
    """Record a new run; with resume_run_id (a restart of the same job) the existing entry is reopened instead."""
    with _lock:
        runs = read_runs()
        existing = next((run for run in runs if run.get("id") == resume_run_id), None) if resume_run_id else None
        if existing:
            existing.update(outcome=None, ended_at=None, error=None)
            existing["models"] = list(dict.fromkeys((existing.get("models") or []) + info.get("models", [])))
            existing["datasets"] = list(dict.fromkeys((existing.get("datasets") or []) + info.get("datasets", [])))
            _write_runs(runs)
            return existing["id"]
        run_id = datetime.now().strftime("%Y%m%d-%H%M%S")
        runs = [run for run in runs if run.get("id") != run_id]
        runs.insert(0, {"id": run_id, "started_at": _now(), "outcome": None, **info})
        _write_runs(runs)
    return run_id


def finish_run(run_id: str | None, info: dict) -> None:
    if not run_id:
        return
    with _lock:
        runs = read_runs()
        for run in runs:
            if run.get("id") == run_id:
                run.update(info, ended_at=_now())
        _write_runs(runs)


def result_files(results_dir: Path) -> Iterator[tuple[Path, dict]]:
    for path in sorted(results_dir.glob("*/*.json")) if results_dir.exists() else []:
        try:
            yield path, json.loads(path.read_text(encoding="utf8"))
        except (OSError, ValueError):
            continue   # half-written or foreign file: not part of any run


def write_result_file(path: Path, document: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(document, ensure_ascii=False), encoding="utf8")
    tmp.replace(path)


def _day_of(answer: dict, file_day: str) -> str:
    """The day of an answer: its own timestamp if it has one, otherwise the day its result file was started."""
    stamp = answer.get("time")
    if isinstance(stamp, (int, float)):
        return datetime.fromtimestamp(stamp).strftime("%Y-%m-%d")
    if isinstance(stamp, str) and len(stamp) >= 10:
        return stamp[:10]
    return file_day


def reconstruct_legacy_runs(results_dir: Path) -> int:
    """On server start (no run active): assign answers without a run id – from before the run history – to one
    reconstructed run per day (day = answer timestamp if present, else the result file's start, else its modification day)."""
    groups: dict[str, dict] = {}
    for path, document in result_files(results_dir):
        file_day = str(document.get("started_at") or "")[:10] or datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
        changed = False
        for mode, answers in (document.get("modes") or {}).items():
            for answer in (answers or {}).values():
                if not isinstance(answer, dict) or (answer.get("run") and answer["run"] != UNDATED_LEGACY_ID):
                    continue
                day = _day_of(answer, file_day)
                answer["run"] = LEGACY_PREFIX + day
                changed = True
                group = groups.setdefault(answer["run"], {"day": day, "datasets": set(), "models": set(), "modes": set(), "count": 0, "start": None, "end": None})
                group["datasets"].add(document.get("dataset") or path.parent.name)
                group["models"].add(document.get("model"))
                group["modes"].add(mode)
                group["count"] += 1
                started = document.get("started_at") if day == file_day else None
                group["start"] = min(filter(None, [group["start"], started or day + "T00:00:00"]))
                group["end"] = max(filter(None, [group["end"], document.get("finished_at")])) if document.get("finished_at") else group["end"]
        if changed:
            write_result_file(path, document)
    if not groups:
        return 0
    with _lock:
        runs = [run for run in read_runs() if run.get("id") != UNDATED_LEGACY_ID]
        existing = {run.get("id"): run for run in runs}
        for run_id, group in groups.items():
            run = existing.get(run_id) or {"id": run_id, "reconstructed": True, "outcome": "finished", "started_at": group["start"],
                                           "ended_at": group["end"], "datasets": [], "models": [], "modes": [], "done": 0, "done_before": 0}
            run["datasets"] = sorted(set(run["datasets"]) | group["datasets"])
            run["models"] = sorted(set(run["models"]) | group["models"])
            run["modes"] = sorted(set(run["modes"]) | group["modes"])
            run["done"] = run.get("done", 0) + group["count"]
            if run_id not in existing:
                runs.append(run)
        runs.sort(key=lambda run: run.get("started_at") or "", reverse=True)
        _write_runs(runs)
    return sum(group["count"] for group in groups.values())


def delete_result_file(results_dir: Path, path: Path, model: str) -> int:
    """Delete one result file (a model on a dataset, e.g. from the overall ranking) and keep the run history in step:
    the runs lose these answers and tokens, a run loses the model when it has no answers of it left anywhere,
    and a run without models disappears. Returns the number of removed answers."""
    try:
        document = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        document = {}
    model = document.get("model") or model
    counts: dict[str, int] = {}
    tokens: dict[str, int] = {}
    for answers in (document.get("modes") or {}).values():
        for answer in (answers or {}).values():
            if isinstance(answer, dict) and answer.get("run"):
                counts[answer["run"]] = counts.get(answer["run"], 0) + 1
                tokens[answer["run"]] = tokens.get(answer["run"], 0) + (answer.get("tokens_out") or 0)
    path.unlink(missing_ok=True)
    if not counts:
        return 0
    still_there = {answer.get("run") for _, other in result_files(results_dir) if other.get("model") == model
                   for answers in (other.get("modes") or {}).values() for answer in (answers or {}).values() if isinstance(answer, dict)}
    with _lock:
        runs = read_runs()
        for run in runs:
            run_id = run.get("id")
            if run_id not in counts:
                continue
            run["done"] = max(run.get("done_before") or 0, (run.get("done") or 0) - counts[run_id])
            if run.get("tokens"):
                run["tokens"] = max(0, run["tokens"] - tokens[run_id])
            if run_id not in still_there:
                run["models"] = [tag for tag in run.get("models") or [] if tag != model]
        _write_runs([run for run in runs if run.get("id") not in counts or run.get("models")])
    return sum(counts.values())


def delete_run(results_dir: Path, run_id: str, model: str | None = None) -> int:
    """Remove a run with all its answers – they then also disappear from the overall ranking.
    With model: only that model's answers from the run (the run stays). Returns the number of removed answers."""
    removed = 0
    for path, document in result_files(results_dir):
        if model and document.get("model") != model:
            continue
        changed = False
        for mode, answers in list((document.get("modes") or {}).items()):
            gone = [entry_id for entry_id, answer in (answers or {}).items() if isinstance(answer, dict) and answer.get("run") == run_id]
            for entry_id in gone:
                del answers[entry_id]
            if gone:
                removed += len(gone)
                changed = True
            if not answers:
                document["modes"].pop(mode, None)
        if changed:
            document.pop("finished_at", None)
            if any(document.get("modes", {}).values()):
                write_result_file(path, document)
            else:
                path.unlink(missing_ok=True)
    with _lock:
        runs = read_runs()
        if model:   # the run stays, without this model
            for run in runs:
                if run.get("id") == run_id:
                    run["models"] = [tag for tag in run.get("models") or [] if tag != model]
                    run["done"] = max(run.get("done_before") or 0, (run.get("done") or 0) - removed)
            runs = [run for run in runs if run.get("id") != run_id or run["models"]]
        else:
            runs = [run for run in runs if run.get("id") != run_id]
        _write_runs(runs)
    return removed
