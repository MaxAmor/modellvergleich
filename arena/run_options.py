"""Advanced settings of one benchmark run: temperature, seed and the system prompts (sidebar tab "Erweitert").

Like the token limits they apply to one run only: start_run applies them, the end of the run restores the defaults
(chat and the pipeline view always use the defaults). Only answers computed in that run use them – answers that
already exist are skipped as usual, so a fair comparison with changed settings needs "Komplett neu rechnen".
"""
from __future__ import annotations

from arena import grading, ollama, questions

MAX_PROMPT_CHARS = 4000
# key → (module, attribute) of the system prompt
PROMPTS = {"questions": (questions, "SYSTEM_PROMPT"), "grading": (grading, "SYSTEM_PROMPT"), "grading_blind": (grading, "SYSTEM_PROMPT_BLIND")}
_DEFAULTS = {"temperature": ollama.BASE_OPTIONS["temperature"], "seed": ollama.BASE_OPTIONS["seed"],
             "prompts": {key: getattr(module, name) for key, (module, name) in PROMPTS.items()}}


def defaults() -> dict:
    return {"temperature": _DEFAULTS["temperature"], "seed": _DEFAULTS["seed"], "prompts": dict(_DEFAULTS["prompts"])}


def _number(value, low, high, default, kind):
    try:
        return max(low, min(high, kind(value)))
    except (TypeError, ValueError):
        return default


def apply(requested: dict | None) -> dict:
    """Validate and apply; returns only what differs from the defaults (stored with the run)."""
    reset()
    requested = requested if isinstance(requested, dict) else {}
    changed = {}
    temperature = round(_number(requested.get("temperature", _DEFAULTS["temperature"]), 0.0, 2.0, _DEFAULTS["temperature"], float), 2)
    seed = _number(requested.get("seed", _DEFAULTS["seed"]), 0, 2**31 - 1, _DEFAULTS["seed"], int)
    ollama.BASE_OPTIONS.update(temperature=temperature, seed=seed)
    if temperature != _DEFAULTS["temperature"]:
        changed["temperature"] = temperature
    if seed != _DEFAULTS["seed"]:
        changed["seed"] = seed
    prompts = requested.get("prompts") if isinstance(requested.get("prompts"), dict) else {}
    for key, (module, name) in PROMPTS.items():
        text = str(prompts.get(key) or "").strip()[:MAX_PROMPT_CHARS]
        if text and text != _DEFAULTS["prompts"][key]:
            setattr(module, name, text)
            changed.setdefault("prompts", {})[key] = text
    return changed


def reset() -> None:
    ollama.BASE_OPTIONS.update(temperature=_DEFAULTS["temperature"], seed=_DEFAULTS["seed"])
    for key, (module, name) in PROMPTS.items():
        setattr(module, name, _DEFAULTS["prompts"][key])
