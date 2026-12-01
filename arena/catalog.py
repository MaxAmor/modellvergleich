"""Installed models: profile from Ollama, release date, duplicates and newer generations."""
from __future__ import annotations

import re
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor

from arena import huggingface, ollama

OUTDATED_DAYS = 730
POOL_SIZE = 8
# Release month of the Ollama base models (family before the colon); HF models take the repository date.
BASE_DATES = {"qwen3.5": "2026-03", "qwen3": "2025-04", "qwen2.5": "2024-09", "gemma4": "2026-04", "gemma3": "2025-03",
              "gemma2": "2024-06", "llama3.2": "2024-09", "llama3.1": "2024-07", "llama3": "2024-04", "phi4-mini": "2025-02",
              "phi4": "2024-12", "phi3": "2024-04", "mistral": "2024-05", "deepseek-r1": "2025-01", "granite4": "2025-10",
              "ministral-3": "2025-12", "gpt-oss": "2025-08"}
_info_cache: dict[str, dict] = {}
_info_lock = threading.Lock()


def _model_info_value(model_info: dict, suffix: str):
    return next((value for key, value in model_info.items() if key.endswith(suffix)), None)


def model_info(model: str) -> dict:
    """Profile of a model from Ollama (/api/show + /api/tags), cached."""
    with _info_lock:
        if model in _info_cache:
            return _info_cache[model]
    info: dict = {"tag": model}
    try:
        shown = ollama.post("/api/show", {"model": model}, timeout=8)
        details, values = shown.get("details", {}), shown.get("model_info", {}) or {}
        info.update(family=details.get("family"), parameters=details.get("parameter_size"), quantization=details.get("quantization_level"),
                    format=details.get("format"), capabilities=shown.get("capabilities", []),
                    context=_model_info_value(values, ".context_length"), layers=_model_info_value(values, ".block_count"),
                    architecture=values.get("general.architecture"), experts=_model_info_value(values, ".expert_count"),
                    experts_active=_model_info_value(values, ".expert_used_count"))
        for listed in ollama.get("/api/tags", timeout=4).get("models", []):
            if listed["name"] == model:
                info["file_gb"] = round(listed.get("size", 0) / 1e9, 2)
    except urllib.error.HTTPError as error:
        info["error"] = ollama.read_http_error(error)
    except (OSError, ValueError) as error:
        info["error"] = str(error)
    with _info_lock:
        _info_cache[model] = info
    return info


def base_key(tag: str) -> str:
    """Rough key for "the same model": hf.co/org/Qwen3.5-4B-GGUF:Q4_K_M and qwen3.5:4b → qwen3.5-4b."""
    name = tag.split("/")[-1].split(":")[0] if tag.startswith("hf.co/") else tag.replace(":latest", "").replace(":", "-")
    name = re.sub(r"[-_.](gguf|instruct|it|chat)(?=$|[-_.])", "", name.lower().replace("_", "-"), flags=re.I)
    return re.sub(r"([a-z])-(\d)", r"\1\2", name)


def generation(key: str) -> tuple[str | None, float | None]:
    """(family, version) from e.g. qwen3.5-4b → ("qwen", 3.5); sizes like mistral7b don't count as a version."""
    match = re.match(r"([a-z]+)(\d+(?:\.\d+)?)(?![\d.]*[bm](?![a-z]))", key)
    return (match.group(1), float(match.group(2))) if match else (None, None)


def release_date(tag: str) -> str | None:
    if tag.startswith("hf.co/"):
        name = "/".join(tag.split(":")[0].split("/")[1:3])
        info = huggingface.repo_or_none(name) if huggingface.is_repo_name(name) else None
        return info.get("date") if info else None
    return BASE_DATES.get(tag.split(":")[0])


def hints(tags: list[str]) -> dict[str, dict]:
    """Release date, duplicates and outdated generations for the installed models."""
    with ThreadPoolExecutor(POOL_SIZE) as pool:
        dates = dict(zip(tags, pool.map(release_date, tags)))
    keys = {tag: base_key(tag) for tag in tags}
    cutoff = time.strftime("%Y-%m", time.gmtime(time.time() - OUTDATED_DAYS * 86400))
    result = {}
    for tag in tags:
        family, version = generation(keys[tag])
        newer = [other for other in tags if family and generation(keys[other])[0] == family and (generation(keys[other])[1] or 0) > version]
        date = dates.get(tag)
        result[tag] = {"date": date, "outdated": bool(date) and date[:7] < cutoff,
                       "duplicates": [other for other in tags if other != tag and keys[other] == keys[tag]],
                       "successor": max(newer, key=lambda other: generation(keys[other])[1]) if newer else None}
    return result
