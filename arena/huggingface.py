"""Hugging Face: GGUF models that fit the own graphics card – search, files of a repository, suggestions, vendor logos."""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from arena import hardware, settings

API = "https://huggingface.co/api"
CACHE_S = 3600
LOGO_MAX_BYTES = 512 * 1024
LOGO_RETRY_S = 3600
OUTDATED_DAYS = 730                  # models older than two years sort last
TIGHT_MARGIN_GB = 1.0                # up to max − 1 GB: "fits", above: "tight"
MIN_SHARE_OF_PARAMETERS = 0.2        # smaller than any usable quantisation (GB per billion parameters): helper or split file
MAX_RESULTS = 18
POOL_SIZE = 8
BLOCKED = re.compile(r"uncensor|abliterat|heretic|nsfw|erotic|lewd|jailbreak", re.I)
WEAK_QUANT = re.compile(r"^(?:UD-)?(?:IQ1|IQ2|TQ1|TQ2|Q2)", re.I)   # compressed too much, useless for school tasks
HELPER_FILE = re.compile(r"(^|[-_/])(mtp|dflash|draft|eagle\d?|medusa)[-_.]", re.I)   # speculative decoding heads, no models
LANGUAGE_PIPELINES = (None, "text-generation", "image-text-to-text", "text2text-generation")
LOGO_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}
SORTS = ("beliebt", "trend", "neu")   # popular (downloads), trending, newest among the popular ones
SUGGESTIONS = [
    ("unsloth/Qwen3.5-4B-GGUF", "Alibaba · Qwen 3.5", "Zwischengröße der Qwen-Reihe: Lohnt der Schritt von 2B auf 4B?"),
    ("unsloth/gemma-4-E2B-it-GGUF", "Google · Gemma 4", "Kleinste Gemma 4 – direkter Vergleich mit der E4B."),
    ("unsloth/Phi-4-mini-instruct-GGUF", "Microsoft · Phi-4 mini", "Neue Familie. Klein und auf logisches Denken getrimmt.", "3,8 Mrd."),
    ("unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF", "DeepSeek · R1 (auf Qwen3 8B)", "DeepSeeks Denk-Modell in klein – denkt vor jeder Antwort."),
    ("unsloth/Ministral-3-8B-Instruct-2512-GGUF", "Mistral · Ministral 3", "Europäischer Hersteller, liest auch Bilder."),
    ("unsloth/gemma-3-12b-it-GGUF", "Google · Gemma 3", "Ältere Generation, aber größer: Was schlägt was?"),
    ("bartowski/Llama-3.2-3B-Instruct-GGUF", "Meta · Llama 3.2", "Der bekannte Klassiker als Vergleich."),
    ("unsloth/granite-4.0-h-tiny-GGUF", "IBM · Granite 4.0 H Tiny", "Hybrid-Architektur, sparsam im Speicher.", "7 Mrd. (aktiv 1)"),
]
_json_cache: dict[str, tuple[float, object]] = {}
_logo_missing: dict[str, float] = {}   # organisation → time Hugging Face had no picture


def is_repo_name(repo: str) -> bool:
    return bool(re.fullmatch(r"[\w.-]+/[\w.-]+", repo or ""))


def _json(url: str):
    if url in _json_cache and time.time() - _json_cache[url][0] < CACHE_S:
        return _json_cache[url][1]
    with urllib.request.urlopen(url, timeout=15) as response:
        data = json.load(response)
    _json_cache[url] = (time.time(), data)
    return data


def parameters_from_name(name: str) -> str | None:
    match = re.search(r"(\d+(?:\.\d+)?)B(?:-A(\d+(?:\.\d+)?)B)?(?![a-z])", name, re.I) or re.search(r"[-_]E(\d)B", name)
    if not match:
        return None
    active = match.group(2) if match.lastindex and match.lastindex > 1 else None
    return match.group(1) + " Mrd." + (f" (aktiv {active})" if active else "")


def repo(name: str) -> dict:
    """GGUF files of a repository (one per quantisation) with size and whether they fit the graphics card."""
    info = _json(f"{API}/models/{name}?blobs=true")
    billions = re.match(r"([\d.]+)", parameters_from_name(name) or "")
    billions = float(billions.group(1)) if billions else None
    max_gb = hardware.max_model_gb()
    files = []
    for sibling in info.get("siblings", []):
        file = sibling["rfilename"]
        if not file.endswith(".gguf") or "mmproj" in file.lower() or "-of-" in file or "/" in file or HELPER_FILE.search(file):
            continue
        quant = re.search(r"((?:UD-)?I?Q\d[\w]*?|F16|BF16|F32)(?=\.gguf$)", file, re.I)
        quant = quant.group(1) if quant else None
        size = round(sibling.get("size", 0) / 1e9, 2)
        if not quant or WEAK_QUANT.match(quant) or (billions and size < billions * MIN_SHARE_OF_PARAMETERS):
            continue
        files.append({"file": file, "quant": quant, "gb": size, "fits": size <= max_gb, "tight": max_gb - TIGHT_MARGIN_GB < size <= max_gb})
    files.sort(key=lambda item: item["gb"])
    q4 = next((item for item in files if re.fullmatch(r"Q4_K_M", item["quant"], re.I)), None) \
        or next((item for item in files if re.match(r"(UD-)?I?Q4", item["quant"], re.I) and item["fits"]), None)
    return {"repo": name, "files": files, "vision": any("mmproj" in sibling["rfilename"].lower() for sibling in info.get("siblings", [])),
            "q4": q4, "license": (info.get("cardData") or {}).get("license"), "downloads": info.get("downloads", 0),
            "parameters": parameters_from_name(name), "date": (info.get("createdAt") or "")[:10] or None}


def repo_or_none(name: str) -> dict | None:
    """For lists: one unreachable or broken repository must not fail the whole list."""
    try:
        return repo(name)
    except (OSError, ValueError, KeyError) as error:
        print(f"Hugging Face: {name} übersprungen – {error}", flush=True)
        return None


def _cutoff(days: int = OUTDATED_DAYS) -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(time.time() - days * 86400))


def search(query: str, sort: str = "beliebt") -> dict:
    """Language models (also those reading images) whose Q4 file fits the graphics card."""
    prefix = f"search={urllib.parse.quote(query)}&" if query else ""
    url = f"{API}/models?{prefix}filter=gguf&direction=-1&sort="
    if sort == "trend":
        found = _json(url + "trendingScore&limit=100")
    elif sort == "neu":   # new and in demand: trending + downloads together, then by date
        found = list({item["id"]: item for item in _json(url + "trendingScore&limit=80") + _json(url + "downloads&limit=60")}.values())
    else:
        found = _json(url + "downloads&limit=40")
    found = [item for item in found if item.get("pipeline_tag") in LANGUAGE_PIPELINES]   # no image, audio or embedding models
    blocked = [item["id"] for item in found if BLOCKED.search(item["id"])]
    candidates = [item["id"] for item in found if not BLOCKED.search(item["id"])]
    with ThreadPoolExecutor(POOL_SIZE) as pool:
        infos = list(zip(candidates, pool.map(repo_or_none, candidates)))
    results, too_large = [], 0
    for name, info in infos:
        if not info or not info["q4"] or not info["q4"]["fits"]:
            too_large += 1
            continue
        results.append({"id": name, "downloads": info["downloads"], "parameters": info["parameters"], "q4_gb": info["q4"]["gb"],
                        "vision": info["vision"], "license": info["license"], "tight": info["q4"]["tight"], "date": info["date"]})
    if sort == "neu":
        results.sort(key=lambda item: item["date"] or "", reverse=True)
    elif sort == "beliebt":   # older than two years to the end – newer ones are almost always better (else by downloads)
        cutoff = _cutoff()
        results.sort(key=lambda item: bool(item["date"]) and item["date"] < cutoff)
    return {"results": results[:MAX_RESULTS], "too_large": too_large, "blocked": len(blocked)}


def suggestions() -> list[dict]:
    with ThreadPoolExecutor(POOL_SIZE) as pool:
        infos = list(zip(SUGGESTIONS, pool.map(lambda suggestion: repo_or_none(suggestion[0]), SUGGESTIONS)))
    chosen = []
    for (name, vendor, reason, *parameters), info in infos:
        if info and info["q4"] and info["q4"]["fits"]:
            chosen.append({"id": name, "vendor": vendor, "reason_text": reason, "parameters": parameters[0] if parameters else info["parameters"],
                           "q4": info["q4"], "vision": info["vision"], "license": info["license"], "downloads": info["downloads"], "date": info["date"]})
    return chosen


def files_that_fit(name: str) -> dict:
    info = repo(name)
    return {"repo": name, "files": [item for item in info["files"] if item["fits"]], "vision": info["vision"],
            "hidden": sum(1 for item in info["files"] if not item["fits"]), "license": info["license"]}


def is_valid_logo_owner(owner: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,95}", owner or "")) and ".." not in owner


def logo(owner: str) -> tuple[bytes, str] | None:
    """Profile picture of a Hugging Face organisation (or user), loaded once and cached in the data folder."""
    folder = settings.DATA_DIR / "logos"
    for content_type, suffix in LOGO_TYPES.items():
        if (folder / (owner + suffix)).is_file():
            return (folder / (owner + suffix)).read_bytes(), content_type
    if time.time() - _logo_missing.get(owner, 0) < LOGO_RETRY_S:
        return None
    for kind in ("organizations", "users"):
        try:
            with urllib.request.urlopen(f"{API}/{kind}/{owner}/avatar", timeout=5) as response:
                url = json.load(response).get("avatarUrl") or ""
            if not url.startswith(("https://cdn-avatars.huggingface.co/", "https://huggingface.co/")):
                continue
            with urllib.request.urlopen(url, timeout=8) as response:
                content_type = (response.headers.get("Content-Type") or "").split(";")[0].strip()
                data = response.read(LOGO_MAX_BYTES + 1)
        except urllib.error.HTTPError as error:
            error.close()
            continue   # not an organisation – try as a user
        except (OSError, ValueError):
            continue
        suffix = LOGO_TYPES.get(content_type)
        if not suffix or len(data) > LOGO_MAX_BYTES:
            continue
        folder.mkdir(parents=True, exist_ok=True)
        (folder / (owner + suffix)).write_bytes(data)
        return data, content_type
    _logo_missing[owner] = time.time()
    return None
