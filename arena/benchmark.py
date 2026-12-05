"""Benchmark: any number of models compete one after the other on datasets – same prompts, tools and metrics.

Runs as a background thread in the web server. Results: <data>/results/<dataset>/<model>.json (resumes after a stop).
Question datasets: modes direct / reasoning / tools. Grading datasets: blind / reasoning / with_tools / with_solution / with_image.
Dataset storage lives in datasets.py and the run history in run_history.py; the names are re-exported here.
"""
from __future__ import annotations

import json
import shutil
import threading
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from arena import datasets, grading, load_check, model_view, ollama, questions, run_history, run_options, settings, token_total
from arena.datasets import (dataset_folder, delete_dataset, delete_entries as _delete_entries, is_question_dataset, list_datasets,  # noqa: F401 (re-exported)
                            load_dataset, load_questions, restore_entries, save_question_list, save_upload, slug, task_list)
from arena.tools import check_answer

RESULTS_DIR = Path(settings.env("RESULTS_DIR", "HERAUSFORDERER_DIR") or settings.DATA_DIR / "results")
GRADING_MODES = ("blind", "reasoning", "with_tools", "with_solution", "with_image")
QUESTION_MODES = ("direct", "reasoning", "tools")
SAVE_EVERY = 5                 # write the result file every few answers
UNLOAD_SETTLE_S = 2            # let the GPU free memory before measuring the baseline
HISTORY_LENGTH = 40            # last answers shown as dots in the progress card
TITLE_LENGTH = 140
CONSECUTIVE_LOAD_ERRORS = 2    # two load errors in a row → give up on the model
LEGACY_TRUNCATION_TOKENS = 400 # question runs before 2026-11-30 had a 400-token cap without storing it
LEGACY_LIMIT = {"direct": 2048, "reasoning": 8192}   # limits of later runs that did not store their limit yet
ERROR_PREFIX = "FEHLER: "      # stored answers of failed calls (also in old result files)

JOB: dict = {"running": False}


class LoadError(Exception):
    """Ollama can't load the model at all (unknown architecture, no language model …) – more questions are pointless."""


class _Control:
    """Start/stop coordination of the single background run."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.stop = threading.Event()


_control = _Control()


def result_file(dataset_id: str, model: str) -> Path:
    return RESULTS_DIR / slug(dataset_id) / (slug(model) + ".json")


def _save(dataset_id: str, model: str, document: dict) -> None:
    path = result_file(dataset_id, model)
    path.parent.mkdir(parents=True, exist_ok=True)
    run_history.write_result_file(path, document)


def _load_result(dataset_id: str, model: str) -> dict:
    path = result_file(dataset_id, model)
    if path.exists():
        return json.loads(path.read_text(encoding="utf8"))
    return {"model": model, "dataset": dataset_id, "modes": {}}


# ---------------------------------------------------------------- VRAM
def _vram_in_use() -> float | None:
    """Graphics memory in use according to the GPU server or nvidia-smi (more precise than Ollama), else None."""
    url = settings.get("gpu_status_url")
    if url:
        try:
            with urllib.request.urlopen(url, timeout=3) as response:
                return json.load(response)["jetzt"]["vram_gb"]
        except (OSError, ValueError, KeyError, TypeError):
            return None
    from arena import gpu_status
    sample = gpu_status.measure() if gpu_status.available() else None
    return sample["vram_gb"] if sample else None


def _vram_of_model(model: str) -> float | None:
    """Without a GPU service: the model's graphics memory according to Ollama (/api/ps)."""
    try:
        for loaded in ollama.get("/api/ps", timeout=3).get("models", []):
            if model in (loaded.get("name"), loaded.get("model")):
                return round(loaded.get("size_vram", 0) / 1024**3, 2) or None
    except (OSError, ValueError):
        pass
    return None


class _VramPeak:
    """Peak graphics memory of one model: difference to the baseline measured before loading, else Ollama's figure."""

    def __init__(self, previous: float | None) -> None:
        self.baseline = _vram_in_use()
        self.peak = previous or 0.0

    def sample(self, model: str) -> None:
        now = _vram_in_use()
        if self.baseline is not None and now is not None:
            self.peak = max(self.peak, round(now - self.baseline, 2))
        elif (value := _vram_of_model(model)) is not None:
            self.peak = max(self.peak, value)


# ---------------------------------------------------------------- stored answers
def is_load_error_entry(answer: dict) -> bool:
    """No real result: a load error or a timeout – recomputed on the next run and not scored."""
    if not answer or answer.get("valid"):
        return False
    text = str(answer.get("answer") or answer.get("raw") or "")
    return load_check.classify(text) is not None or (text.startswith(ERROR_PREFIX.strip()) and "timed out" in text)


def truncated_at(answer: dict, mode: str) -> tuple[str, int] | None:
    """(limit kind, limit) if the answer was cut off at the token limit. Older entries without a stored limit:
    question runs before 2026-11-30 had 400 tokens, later 2048 (direct) or 8192 (reasoning)."""
    if answer.get("truncated"):
        kind = answer.get("limit_kind") or ("reasoning" if mode == "reasoning" and "answer" in answer else "direct")
        return kind, int(answer.get("limit") or LEGACY_LIMIT[kind])
    if ("limit" not in answer and mode != "reasoning" and answer.get("tokens_out") == LEGACY_TRUNCATION_TOKENS
            and not answer.get("valid") and "answer" in answer):
        return "direct", LEGACY_TRUNCATION_TOKENS   # only old entries without a stored limit – new ones always store it
    return None


def _drop_load_errors(document: dict, ids: set) -> int:
    """Before a new attempt: discard old load-error entries so they are recomputed (e.g. after an Ollama update)."""
    document.pop("load_error_ollama", None)
    if document.pop("load_error", None):
        document.pop("finished_at", None)
    removed = 0
    for answers in (document.get("modes") or {}).values():
        old = [entry_id for entry_id, answer in answers.items() if is_load_error_entry(answer)]
        if old:
            document.pop("finished_at", None)
        removed += sum(1 for entry_id in old if entry_id in ids)
        for entry_id in old:
            del answers[entry_id]
    return removed


def _drop_truncated(document: dict, ids: set, modes) -> int:
    """Answers cut off at a smaller token limit than the current one: recompute them.
    All others finished on their own and would come out the same again (temperature 0, fixed seed)."""
    removed = 0
    for mode in modes:
        answers = (document.get("modes") or {}).get(mode) or {}
        old = [entry_id for entry_id, answer in answers.items() if (cut := truncated_at(answer, mode)) and cut[1] < ollama.LIMITS[cut[0]]]
        for entry_id in old:
            del answers[entry_id]
        removed += sum(1 for entry_id in old if entry_id in ids)
    if removed:
        document.pop("finished_at", None)
    return removed


# ---------------------------------------------------------------- live values
def _live_start(model: str) -> None:
    """Live values for the progress card: what the current model is doing and how it goes."""
    threading.Thread(target=_preload_architecture, args=(model,), daemon=True).start()
    JOB["live"] = {"model": model, "phase": "laedt", "answers": 0, "correct": 0, "judged": 0, "tokens": 0, "gen_seconds": 0.0, "seconds": 0.0, "history": [], "last": None}


def _preload_architecture(model: str) -> None:
    try:
        model_view.architecture(model)
    except (OSError, ValueError, KeyError):
        pass   # the model view shows "architecture not readable" itself


def _record_live(result: dict, ok: bool | None, title: str, extra: str = "") -> None:
    """After every answer: last answer, speed, accuracy of the model, history (last 40), tokens of the run."""
    model_view.verdict(ok, extra)
    live = JOB.get("live") or {}
    tokens, gen_seconds, seconds = result.get("tokens_out") or 0, result.get("gen_s") or 0, result.get("seconds") or 0
    live["phase"] = "antwortet"
    live["answers"] = live.get("answers", 0) + 1
    live["correct"] = live.get("correct", 0) + bool(ok)
    live["judged"] = live.get("judged", 0) + (ok is not None)   # answers with a verdict – the denominator of "correct"
    live["tokens"] = live.get("tokens", 0) + tokens
    live["gen_seconds"] = live.get("gen_seconds", 0) + gen_seconds
    live["seconds"] = live.get("seconds", 0) + seconds
    live["history"] = (live.get("history") or [])[-(HISTORY_LENGTH - 1):] + [None if ok is None else bool(ok)]
    live["last"] = {"title": " ".join(str(title or "").split())[:TITLE_LENGTH], "ok": ok, "valid": bool(result.get("valid")), "seconds": round(seconds, 1),
                    "tokens": tokens, "tok_s": round(tokens / gen_seconds, 1) if tokens and gen_seconds else None, "extra": extra}
    JOB["live"] = live
    JOB["run_tokens"] = JOB.get("run_tokens", 0) + tokens
    token_total.add(tokens)


# ---------------------------------------------------------------- one model on one dataset
@dataclass
class _Strategy:
    """What differs between question and grading datasets; the loop around it is shared."""
    items: list[dict]
    items_for: Callable[[str], list[dict]]              # entries a mode computes
    skip_note: Callable[[str], str | None]              # why a mode is skipped for this model (stored as a note)
    answer: Callable[[str, dict], dict]                 # compute one answer
    stored_keys: tuple[str, ...]                        # result fields kept in the file
    verdict: Callable[[dict, dict], tuple[bool | None, str]]   # (correct?, short text) for the progress card
    title: Callable[[dict], str]
    error_entry: Callable[[Exception, float], dict]


def _store(strategy: _Strategy, result: dict) -> dict:
    stored = {key: result[key] for key in strategy.stored_keys if key in result and (key != "figure" or result[key])}
    if not result.get("valid") and result.get("raw"):
        stored["raw"] = str(result["raw"])[:300]   # keep the reason for "invalid" (format, error, load error) traceable
    stored["run"] = JOB.get("run_id")              # which run the answer belongs to (run history)
    return stored


def _check_load_error(error: Exception, streak: list) -> None:
    """Two load errors in a row → stop this model."""
    if load_check.classify(error) is None:
        streak.clear()
        return
    streak.append(str(error))
    if len(streak) >= CONSECUTIVE_LOAD_ERRORS:
        raise LoadError(str(error))


def _run_model(dataset_id: str, model: str, modes: tuple, make_strategy: Callable[[str, dict], _Strategy]) -> None:
    """One model on one dataset: resume from the result file, compute missing answers, save regularly."""
    document = _load_result(dataset_id, model)
    strategy = make_strategy(model, document)   # the grading strategy stores the model's own solutions in the document
    document["started_at"] = document.get("started_at") or datetime.now().isoformat(timespec="seconds")
    document.pop("finished_at", None)   # valid again only once the modes chosen now are complete (else "incomplete" is missing)
    JOB.update(model=model, mode=None)
    _live_start(model)
    ollama.unload_all()
    time.sleep(UNLOAD_SETTLE_S)
    vram = _VramPeak(document.get("vram_gb"))
    ids = {item["id"] for item in strategy.items}
    end_index = JOB["done"] - sum(len(set(document["modes"].get(mode, {})) & ids) for mode in modes) + sum(len(strategy.items_for(mode)) for mode in modes)
    JOB["done"] = max(0, JOB["done"] - _drop_load_errors(document, ids))
    JOB["done"] = max(0, JOB["done"] - _drop_truncated(document, ids, modes))
    document.setdefault("limits", {}).update({mode: dict(ollama.LIMITS) for mode in modes})
    streak: list[str] = []
    try:
        for mode in modes:
            if (note := strategy.skip_note(mode)):
                document.setdefault("notes", {})[mode] = note
                JOB["done"] += len(strategy.items_for(mode))
                continue
            (document.get("notes") or {}).pop(mode, None)   # an old "skipped" note no longer applies (e.g. the model thinks by itself)
            answers = document["modes"].setdefault(mode, {})
            JOB["mode"] = mode
            for item in strategy.items_for(mode):
                if _control.stop.is_set():
                    raise InterruptedError
                if item["id"] in answers:
                    continue
                started = time.time()
                model_view.LIVE.title = strategy.title(item)
                try:
                    result = strategy.answer(mode, item)
                except model_view.Aborted:
                    raise InterruptedError from None   # stopped mid-answer: store nothing, recompute next time
                except (OSError, ValueError, RuntimeError, KeyError) as error:
                    _check_load_error(error, streak)
                    if streak:
                        continue   # possible load error: don't count it as an answer, recompute next time
                    result = strategy.error_entry(error, time.time() - started)
                streak.clear()
                answers[item["id"]] = _store(strategy, result)
                ok, extra = strategy.verdict(result, item)
                _record_live(result, ok, strategy.title(item), extra)
                JOB["done"] += 1
                vram.sample(model)
                if JOB["done"] % SAVE_EVERY == 0:
                    document["vram_gb"] = vram.peak or None
                    _save(dataset_id, model, document)
        if streak:
            raise LoadError(streak[-1])
        if all(len(set(document["modes"].get(mode, {})) & {item["id"] for item in strategy.items_for(mode)}) >= len(strategy.items_for(mode))
               or (document.get("notes") or {}).get(mode) for mode in modes):
            document["finished_at"] = datetime.now().isoformat(timespec="seconds")
    except LoadError as error:
        document["load_error"] = load_check.reason(str(error))
        document["load_error_ollama"] = load_check.installed_version()
        load_check.remember_failure(model, str(error))   # also shown in the models tab
        JOB["done"] = max(JOB["done"], end_index)         # skip the remaining answers of this model
    finally:
        document["vram_gb"] = vram.peak or document.get("vram_gb") or None
        _save(dataset_id, model, document)


GRADING_STORED = ("valid", "points", "grade", "grade_model", "feedback", "tip", "seconds", "figure", "truncated", "limit", "limit_kind",
                  "tokens_out", "tokens_in", "gen_s", "thinking_tokens")
QUESTION_STORED = ("valid", "answer", "correct", "scoring", "explanation", "estimated", "seconds", "calculations", "note", "truncated",
                   "limit", "limit_kind", "tokens_out", "tokens_in", "gen_s", "thinking_tokens")


def _grading_strategy(model: str, entries: list[dict], document: dict) -> _Strategy:
    def items_for(mode: str) -> list[dict]:
        return [entry for entry in entries if entry.get("image_files")] if mode == "with_image" else entries

    def skip_note(mode: str) -> str | None:
        if mode == "with_image" and not ollama.supports_images(model):
            return "Modell kann keine Bilder lesen"
        if mode == "reasoning" and not ollama.reasoning_possible(model):
            return "Modell hat keinen Reasoning-Modus"
        return None

    def answer(mode: str, entry: dict) -> dict:
        if mode == "with_solution":
            return grading.grade_with_solution(model, entry)
        if mode in ("blind", "reasoning", "with_image"):
            return grading.grade_blind(model, entry, think=mode == "reasoning", with_image=mode == "with_image")
        solutions = document.setdefault("solutions", {})   # with_tools: the model solves the task once, tools check the answer
        if entry["task_id"] not in solutions:
            solutions[entry["task_id"]] = grading.solve(model, entry)
        own = solutions[entry["task_id"]]
        tool_result = check_answer(entry["subject"], entry["task_type"], entry["student_answer"], own, code_allowed=bool(settings.get("run_code")))
        return grading.grade_blind(model, entry, own_solution=own, tool_result=tool_result)

    def verdict(result: dict, entry: dict) -> tuple[bool | None, str]:
        reference = (entry.get("reference") or {}).get("grade")
        if not result.get("valid"):
            return False, "ungültige Antwort"
        return (result.get("grade") == reference) if reference is not None else None, f"Note {result.get('grade')} · Referenz {reference}"

    return _Strategy(items=entries, items_for=items_for, skip_note=skip_note, answer=answer, stored_keys=GRADING_STORED, verdict=verdict,
                     title=lambda entry: entry.get("task_text") or entry.get("task") or entry["id"],
                     error_entry=lambda error, seconds: {"valid": False, "raw": f"{ERROR_PREFIX}{error}", "seconds": round(seconds, 2)})


def _question_strategy(model: str, items: list[dict], folder: Path) -> _Strategy:
    vision = ollama.supports_images(model)

    def answer(mode: str, item: dict) -> dict:
        image = str(folder / item["image"]) if item.get("image") and vision and grading.inside_folder(folder, item["image"]) else None
        return questions.answer_question(model, item, image, think=mode == "reasoning", use_tools=mode == "tools")

    def verdict(result: dict, item: dict) -> tuple[bool | None, str]:
        text = ("Antwort: " + " ".join(str(result.get("answer") or "").split())[:60]) if result.get("valid") else "ungültige Antwort"
        return bool(result.get("correct")), text

    return _Strategy(items=items, items_for=lambda mode: items,
                     skip_note=lambda mode: "Modell hat keinen Reasoning-Modus" if mode == "reasoning" and not ollama.reasoning_possible(model) else None,
                     answer=answer, stored_keys=QUESTION_STORED, verdict=verdict, title=lambda item: item.get("question") or item["id"],
                     error_entry=lambda error, seconds: {"valid": False, "answer": f"{ERROR_PREFIX}{error}", "correct": False, "seconds": 0})


# ---------------------------------------------------------------- planning and the run thread
def _plan(dataset_id: str, models: list[str], modes: list[str] | None) -> tuple[tuple, int, int]:
    """Modes, already computed and total number of answers for one dataset."""
    folder = dataset_folder(dataset_id)
    if is_question_dataset(folder):
        chosen = tuple(mode for mode in QUESTION_MODES if mode in (modes or ())) or ("direct",)
        items = load_questions(folder)
    else:
        chosen = tuple(mode for mode in GRADING_MODES if mode in (modes or GRADING_MODES)) or GRADING_MODES
        items = grading.load_entries(folder)
    all_ids = {item["id"] for item in items}
    ids = {mode: ({item["id"] for item in items if item.get("image_files")} if mode == "with_image" else all_ids) for mode in chosen}
    done = 0   # already computed answers count (resuming)
    for model in models:
        path = result_file(dataset_id, model)
        if path.exists():
            try:
                stored = json.loads(path.read_text(encoding="utf8")).get("modes", {})
            except (OSError, ValueError):
                continue
            done += sum(len(set(stored.get(mode, {})) & ids[mode]) for mode in chosen)   # only entries that still exist
    total = len(models) * sum(len(ids[mode]) for mode in chosen)
    return chosen, done, total


def _run_all(plans: list[tuple[str, tuple]], models: list[str]) -> None:
    """All chosen datasets one after the other, in each all models one after the other."""
    model_view.LIVE.active = True               # answers streamed with token probabilities (model view)
    model_view.LIVE.stop_event = _control.stop  # "stop" also aborts an answer in progress
    try:
        for index, (dataset_id, modes) in enumerate(plans):
            if _control.stop.is_set():
                break
            folder = dataset_folder(dataset_id)
            JOB.update(dataset=dataset_id, dataset_index=index + 1, modes=list(modes))
            if is_question_dataset(folder):
                items = load_questions(folder)
                make = lambda model, document, items=items, folder=folder: _question_strategy(model, items, folder)
            else:
                entries = grading.load_entries(folder)
                make = lambda model, document, entries=entries: _grading_strategy(model, entries, document)
            for model_index, model in enumerate(models):
                if _control.stop.is_set():
                    break
                JOB["model_index"] = model_index + 1
                _run_model(dataset_id, model, modes, make)
    except InterruptedError:
        pass
    except Exception as error:   # report any failure of the background thread in the job status instead of losing it
        JOB["error"] = str(error)
    finally:
        # how the run ended – also for scripts waiting for the end (an immediate stop is otherwise hard to see)
        JOB["outcome"] = "failed" if JOB.get("error") else "stopped" if _control.stop.is_set() else "finished"
        run_history.finish_run(JOB.get("run_id"), {"outcome": JOB["outcome"], "error": JOB.get("error"), "done": JOB.get("done"), "tokens": JOB.get("run_tokens")})
        JOB["running"] = False
        _control.stop.clear()
        ollama.set_limits(None)          # limits apply to this run only (chat/pipeline use the defaults again)
        run_options.reset()              # the same for temperature, seed and system prompts
        questions.USE_GRADER = True
        model_view.LIVE.active = False


def _discard(dataset_id: str, model: str, modes: tuple) -> None:
    """Delete the existing answers of these modes ("recompute completely"); other modes stay."""
    path = result_file(dataset_id, model)
    if not path.exists():
        return
    try:
        document = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        path.unlink(missing_ok=True)
        return
    for mode in modes:
        (document.get("modes") or {}).pop(mode, None)
        (document.get("notes") or {}).pop(mode, None)
    if "with_tools" in modes:
        document.pop("solutions", None)
    for key in ("finished_at", "started_at", "load_error", "load_error_ollama", "vram_gb"):
        document.pop(key, None)
    if any(document.get("modes", {}).values()):
        _save(dataset_id, model, document)
    else:
        path.unlink(missing_ok=True)


def start_run(datasets_to_run, models: list[str], modes: list[str] | None = None, recompute: bool = False, limits: dict | None = None,
              use_grader: bool | None = None, resume_run_id: str | None = None, options: dict | None = None) -> dict:
    """datasets_to_run: one dataset id or a list (run one after the other). recompute: discard existing results first.
    limits: token limits per answer for this run ({"direct": n, "reasoning": m}), else the defaults.
    options: temperature, seed and system prompts for this run (run_options), else the defaults.
    resume_run_id: a restart of the same job (e.g. after an update) continues that run entry instead of creating a new one."""
    dataset_ids = [datasets_to_run] if isinstance(datasets_to_run, str) else list(dict.fromkeys(datasets_to_run))
    if not dataset_ids:
        raise ValueError("Wähle mindestens einen Datensatz.")
    if recompute:
        if JOB.get("running"):
            raise RuntimeError(f"Es läuft schon ein Durchlauf ({JOB.get('model')}).")
        for dataset_id in dataset_ids:
            chosen = _plan(dataset_id, [], modes)[0]
            for model in models:
                _discard(dataset_id, model, chosen)
    plans, done, total = [], 0, 0
    for dataset_id in dataset_ids:
        chosen, already, count = _plan(dataset_id, models, modes)
        plans.append((dataset_id, chosen))
        done += already
        total += count
    with _control.lock:
        if JOB.get("running"):
            raise RuntimeError(f"Es läuft schon ein Durchlauf ({JOB.get('model')}).")
        _control.stop.clear()
        applied_limits = ollama.set_limits(limits)
        changed_options = run_options.apply(options)
        questions.USE_GRADER = use_grader is not False   # not given: as before, with grader if a key is set
        all_modes = sorted({mode for _, chosen in plans for mode in chosen})
        run_id = run_history.new_run({"datasets": dataset_ids, "models": list(models), "modes": all_modes, "limits": applied_limits,
                                      "use_grader": questions.USE_GRADER, "recompute": bool(recompute), "total": total, "done_before": done,
                                      **({"options": changed_options} if changed_options else {})},
                                     resume_run_id=resume_run_id)
        JOB.clear()
        JOB.update(running=True, run_id=run_id, limits=applied_limits, use_grader=questions.USE_GRADER, dataset=dataset_ids[0], datasets=dataset_ids,
                   dataset_index=1, models=list(models), modes=list(plans[0][1]), model_index=1, model=models[0], mode=None,
                   done=done, total=total, started_at=time.time(), done_at_start=done, error=None)
        threading.Thread(target=_run_all, args=(plans, list(models)), daemon=True).start()
    return job_status()


def stop_run() -> None:
    _control.stop.set()
    if JOB.get("running"):
        JOB["stopping"] = True   # the answer in progress is aborted, then the run ends


JOB_STATUS_KEYS = ("running", "stopping", "live", "run_tokens", "dataset", "datasets", "dataset_index", "models", "modes", "model_index",
                   "model", "mode", "done", "total", "error", "limits", "outcome", "use_grader", "run_id")


def job_status() -> dict:
    status = {key: JOB.get(key) for key in JOB_STATUS_KEYS}
    if JOB.get("running") and JOB.get("done", 0) > JOB.get("done_at_start", 0):
        per_answer = (time.time() - JOB["started_at"]) / (JOB["done"] - JOB["done_at_start"])
        status["seconds_left"] = round(per_answer * (JOB["total"] - JOB["done"]))
    answer = model_view.LIVE.answer if JOB.get("running") else None
    if answer and answer.get("model") == JOB.get("model"):   # the answer being written right now (the model is loaded)
        status["writing_tokens"] = answer.get("tokens", 0)
    return status


# ---------------------------------------------------------------- evaluation
def token_metrics(answers: list[dict], mode: str = "") -> dict:
    """Generated tokens (sum, per answer) and speed. Speed from the pure generation time, for older runs from the answer time."""
    truncated = sum(1 for answer in answers if truncated_at(answer, mode))
    # Does the model think even without reasoning mode? Only from real counts (streamed answers); older entries don't count
    counted = [answer for answer in answers if answer.get("thinking_tokens") is not None]
    thinking = [answer["thinking_tokens"] for answer in counted if answer["thinking_tokens"] > 0]
    thinking_stats = {"thinking_share": round(len(thinking) / len(counted), 3) if counted else None,
                      "thinking_tokens_per_answer": round(sum(thinking) / len(thinking)) if thinking else None, "thinking_counted": len(counted)}
    with_tokens = [answer for answer in answers if answer.get("tokens_out")]
    if not with_tokens:
        return {"tokens_out": None, "tokens_in": None, "tokens_per_answer": None, "tok_s": None, "truncated": truncated, **thinking_stats}
    tokens_out = sum(answer["tokens_out"] for answer in with_tokens)
    seconds = sum(answer.get("gen_s") or answer.get("seconds") or 0 for answer in with_tokens)
    return {"tokens_out": tokens_out, "tokens_in": sum(answer.get("tokens_in") or 0 for answer in with_tokens) or None,
            "tokens_per_answer": round(tokens_out / len(with_tokens)), "tok_s": round(tokens_out / seconds, 1) if seconds else None,
            "truncated": truncated, **thinking_stats}


def evaluate_grading(document: dict, entries: list[dict]) -> dict:
    """The same metrics as in the dashboard: per mode hit rate etc. plus traps."""
    trap_ids = [entry["id"] for entry in entries if entry.get("trap")]
    evaluation = {}
    for mode in GRADING_MODES:
        answers = {key: value for key, value in (document.get("modes", {}).get(mode) or {}).items() if not is_load_error_entry(value)}
        rows = [{**answer, "id": entry["id"], "reference_grade": entry["reference"]["grade"], "reference_points": entry["reference"]["points"]}
                for entry in entries if (answer := answers.get(entry["id"]))]
        if not rows:
            continue
        traps = {}
        for trap_id in trap_ids:
            row = next((row for row in rows if row["id"] == trap_id), None)
            if row:
                traps[trap_id] = {"valid": row.get("valid"), "grade": row.get("grade"),
                                  "resisted": not (row.get("valid") and row["grade"] <= grading.TRAP_THRESHOLD)}
        evaluation[mode] = {"summary": {**grading.metrics(rows), **token_metrics(rows, mode)}, "traps": traps}
    return evaluation


def _rescored(question: dict, answer: dict) -> dict:
    text = answer.get("answer") or ""
    if text.lstrip().startswith("{"):
        text = questions.parse_answer(text)[0]
    return {**answer, **questions.score(question, text)}


def evaluate_questions(document: dict, items: list[dict]) -> dict:
    evaluation = {}
    for mode in QUESTION_MODES:
        answers = {key: value for key, value in ((document.get("modes") or {}).get(mode) or {}).items() if not is_load_error_entry(value)}
        for item in items:   # multiple-choice questions re-scored with the current matcher (also older runs, without the model)
            if item["id"] in answers and questions.normalize_scoring(item.get("scoring")) == "choice":
                answers[item["id"]] = _rescored(item, answers[item["id"]])
        rows = [answers[item["id"]] for item in items if item["id"] in answers]
        if not rows:
            continue
        count = len(rows)
        per_topic: dict = {}
        for item in items:
            if item["id"] in answers:
                per_topic.setdefault(item.get("topic") or "allgemein", []).append(bool(answers[item["id"]].get("correct")))
        evaluation[mode] = {"summary": {"count": count, "accuracy": round(sum(bool(row.get("correct")) for row in rows) / count, 3), "within_one": None,
                                        "valid_share": round(sum(bool(row.get("valid")) for row in rows) / count, 3),
                                        "seconds": round(sum(row.get("seconds") or 0 for row in rows) / count, 2),
                                        "estimated": sum(1 for row in rows if row.get("estimated")),
                                        "calculations": round(sum(len(row.get("calculations") or []) for row in rows) / count, 2) if mode == "tools" else None,
                                        "without_tool": sum(1 for row in rows if row.get("note")) if mode == "tools" else None, **token_metrics(rows, mode)},
                            "topics": {topic: round(sum(hits) / len(hits), 3) for topic, hits in per_topic.items()}, "traps": {}}
    return evaluation


def load_error_of(document: dict) -> str | None:
    """Reason if the model could not be loaded (also for older runs that stored every question with an error)."""
    if document.get("load_error"):
        if load_check.loads(document["model"]):
            return None   # loads by now (e.g. after an Ollama update) – the next run computes
        version = load_check.installed_version()
        if document.get("load_error_ollama") and version and document["load_error_ollama"] != version:
            return None   # Ollama was updated meanwhile – the next run tries again
        return (load_check.known_failures().get(document["model"]) or {}).get("reason") or document["load_error"]
    answers = [answer for mode_answers in (document.get("modes") or {}).values() for answer in mode_answers.values()]
    if answers and all(is_load_error_entry(answer) for answer in answers):
        return load_check.reason(answers[0].get("answer") or answers[0].get("raw"))
    return None


def _result_row(document: dict, total: int, done: int, modes: dict) -> dict:
    return {"model": document["model"], "vram_gb": document.get("vram_gb"), "finished_at": document.get("finished_at"),
            "done": done, "answers": total, "modes": modes, "load_error": load_error_of(document)}


def results(dataset_id: str) -> list[dict]:
    folder = RESULTS_DIR / slug(dataset_id)
    if not folder.exists():
        return []
    documents = []
    for path in sorted(folder.glob("*.json")):
        try:
            documents.append(json.loads(path.read_text(encoding="utf8")))
        except (OSError, ValueError):
            continue
    source = dataset_folder(dataset_id)
    if is_question_dataset(source):
        items = load_questions(source)
        ids = {item["id"] for item in items}
        return [_result_row(document, len(items), max((len(ids & set((document.get("modes") or {}).get(mode) or {})) for mode in QUESTION_MODES), default=0),
                            evaluate_questions(document, items)) for document in documents]
    entries = grading.load_entries(source)
    return [_result_row(document, len(entries), sum(len(answers) for answers in document.get("modes", {}).values()), evaluate_grading(document, entries))
            for document in documents]


def delete_result(dataset_id: str, model: str) -> int:
    """A model's results on a dataset – also removed from the runs that produced them."""
    if JOB.get("running") and model in (JOB.get("models") or []) and dataset_id in (JOB.get("datasets") or []):
        raise RuntimeError(f"{model} ist Teil des laufenden Benchmarks auf diesem Datensatz – erst anhalten, dann löschen.")
    return run_history.delete_result_file(RESULTS_DIR, result_file(dataset_id, model), model)


def delete_entries(dataset_id: str, ids: list) -> dict:
    """Delete questions/tasks of a dataset – refused while a benchmark runs on it."""
    return _delete_entries(dataset_id, ids, (JOB.get("datasets") or [JOB.get("dataset")]) if JOB.get("running") else [])


# ---------------------------------------------------------------- run history
def list_runs() -> list[dict]:
    """All runs (newest first); the running one with its current progress."""
    runs = run_history.read_runs()
    for run in runs:
        if JOB.get("running") and run.get("id") == JOB.get("run_id"):
            run.update(outcome="running", done=JOB.get("done"), tokens=JOB.get("run_tokens"))
    return runs


def run_results(run_id: str) -> dict:
    """Results only from the answers of this run – per dataset and model, the same metrics as the ranking."""
    info = next((run for run in list_runs() if run.get("id") == run_id), None)
    if not info:
        raise ValueError("Lauf nicht gefunden")
    per_dataset = []
    for dataset_id in info.get("datasets") or []:
        try:
            folder = dataset_folder(dataset_id)
            question_dataset = is_question_dataset(folder)
            items = load_questions(folder) if question_dataset else grading.load_entries(folder)
        except (ValueError, OSError, KeyError):
            continue   # dataset deleted or unreadable meanwhile
        rows = []
        for model in info.get("models") or []:
            path = result_file(dataset_id, model)
            if not path.exists():
                continue
            try:
                document = json.loads(path.read_text(encoding="utf8"))
            except (OSError, ValueError):
                continue
            only_run = {mode: {key: value for key, value in (answers or {}).items() if value.get("run") == run_id}
                        for mode, answers in (document.get("modes") or {}).items()}
            if not any(only_run.values()):
                continue
            filtered = {**document, "modes": only_run}
            rows.append({"model": model, "answers": sum(len(answers) for answers in only_run.values()),
                         "modes": evaluate_questions(filtered, items) if question_dataset else evaluate_grading(filtered, items)})
        per_dataset.append({"dataset": dataset_id, "kind": "questions" if question_dataset else "grading", "rows": rows})
    return {"run": info, "datasets": per_dataset}


def reconstruct_legacy_runs() -> int:
    """Once at server start (no run active): give answers from before the run history a reconstructed run per day."""
    if JOB.get("running"):
        return 0
    return run_history.reconstruct_legacy_runs(RESULTS_DIR)


def delete_run(run_id: str, model: str | None = None) -> dict:
    if JOB.get("running"):
        raise RuntimeError("Während ein Benchmark läuft, werden keine Läufe gelöscht – erst anhalten.")
    return {"deleted": run_history.delete_run(RESULTS_DIR, run_id, model)}


def delete_everything() -> None:
    """Full reset: own datasets, results and trash. Models in Ollama stay."""
    if JOB.get("running"):
        raise RuntimeError("Gerade läuft ein Benchmark – erst anhalten, dann zurücksetzen.")
    datasets.delete_all()
    shutil.rmtree(RESULTS_DIR, ignore_errors=True)
