"""Grader: a strong cloud model (OpenAI-compatible API, e.g. OpenRouter) judges the work of the local models.

Uses: judging free answers in question benchmarks (judge_answer) and comparing chat answers of several
models side by side (review_chat).
Address, model and key: setup wizard or environment (GRADER_URL / GRADER_MODEL / GRADER_API_KEY).
The key never goes to the browser. Standard library only.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

from arena import settings

REQUEST_TIMEOUT_S = 120
CREDIT_TIMEOUT_S = 8
MAX_TOKENS = 6000
LOCK_SECONDS = 600               # after a permanent provider error, don't ask for 10 minutes
CREDIT_CACHE_SECONDS = 60
CREDIT_EMPTY = 0.001             # remaining credit below this counts as used up
JUDGE_ATTEMPTS = 3
BACKOFF_BASE_S = 3               # waits 3, 12, 27 s between attempts after transient errors
MAX_CHAT_ANSWER_CHARS = 6000
NO_KEY = "Kein API-Schlüssel für den Prüfer hinterlegt (Einrichtung → Prüfer)"


def api_key() -> str | None:
    return settings.grader_key() or None


def model() -> str:
    return settings.get("grader_model")


class _Lock:
    """Permanent provider error (invalid key, credit/limit used up): don't retry, don't ask again for a while."""

    def __init__(self) -> None:
        self.until = 0.0
        self.reason: str | None = None

    def set(self, reason: str) -> None:
        self.until, self.reason = time.time() + LOCK_SECONDS, reason

    def active_reason(self) -> str | None:
        return self.reason if time.time() < self.until else None


LOCK = _Lock()


def locked_reason() -> str | None:
    return LOCK.active_reason()


def _permanent_error(code: int, text: str) -> str | None:
    if code in (401, 402) or (code == 403 and re.search(r"limit|credit|quota|key|balance", text, re.I)):
        match = re.search(r'"message"\s*:\s*"([^"]+)', text)
        return f"HTTP {code}: {(match.group(1) if match else text)[:160]}"
    return None


_credit_cache = {"time": 0.0, "value": None}


def _openrouter_credit(url: str) -> dict | None:
    """OpenRouter: /api/v1/key returns limit and usage of this key."""
    request = urllib.request.Request(url.split("/api/")[0] + "/api/v1/key", headers={"Authorization": f"Bearer {api_key()}"})
    with urllib.request.urlopen(request, timeout=CREDIT_TIMEOUT_S) as response:
        data = json.load(response).get("data") or {}
    limit, remaining = data.get("limit"), data.get("limit_remaining")
    if limit is not None and remaining is not None and remaining <= CREDIT_EMPTY:
        LOCK.set(f"Limit des Schlüssels aufgebraucht ({data.get('usage', 0):.2f} von {limit:.2f} $)")
    return {"limit": limit, "remaining": remaining, "used": data.get("usage")}


def status(refresh: bool = False) -> dict:
    """Shown before a run: key present? model, provider, locked (limit) and – for OpenRouter – the real remaining credit."""
    url = settings.get("grader_url") or ""
    result = {"key_set": bool(api_key()), "model": model(), "provider": urlparse(url).hostname, "locked_reason": locked_reason(), "credit": None}
    if result["key_set"] and "openrouter.ai" in url:
        if refresh or time.time() - _credit_cache["time"] > CREDIT_CACHE_SECONDS:
            try:
                _credit_cache["value"] = _openrouter_credit(url)
            except (OSError, ValueError):
                _credit_cache["value"] = None   # credit unknown (offline, other provider behaviour)
            _credit_cache["time"] = time.time()
        result["credit"] = _credit_cache["value"]
        result["locked_reason"] = locked_reason()
    return result


def request(body: dict, key: str) -> dict:
    http_request = urllib.request.Request(settings.get("grader_url"), data=json.dumps(body).encode(), headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "X-Title": "Modellvergleich"})
    with urllib.request.urlopen(http_request, timeout=REQUEST_TIMEOUT_S) as response:
        return json.load(response)


def _content(response: dict) -> str:
    return response["choices"][0]["message"].get("content") or ""


def _json_in(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)
    return json.loads(match.group(0) if match else text)


def review_chat(request_data: dict) -> dict:
    """Judges free chat answers of several models (anonymised) – optionally with image and reference.
    Request: question, answers {model: text}, reference?, image?. The prompt contract with the grader stays German."""
    key = api_key()
    if not key:
        raise RuntimeError(NO_KEY)
    answers = {tag: str(text)[:MAX_CHAT_ANSWER_CHARS] for tag, text in (request_data.get("answers") or request_data.get("antworten") or {}).items() if text}
    if not answers:
        raise ValueError("Keine Antworten zum Prüfen")
    letters = {chr(65 + i): tag for i, tag in enumerate(answers)}
    reference = request_data.get("reference") or request_data.get("referenz")
    image = request_data.get("image") or request_data.get("bild")
    text = (f"FRAGE AN DIE KI-MODELLE:\n{str(request_data.get('question') or request_data.get('frage') or '')[:4000]}\n\n"
            + (f"REFERENZ (Soll):\n{str(reference)[:2000]}\n\n" if reference else "")
            + ("Zur Frage gehört das angehängte Bild – prüfe auch, ob die Modelle es richtig gelesen haben.\n\n" if image else "")
            + "\n\n".join(f"ANTWORT {letter}:\n{answers[tag]}" for letter, tag in letters.items())
            + "\n\nBewerte jede Antwort streng (0–10): korrektheit (fachlich richtig, auch Bild richtig gelesen), hilfreich (verständlich, passend zur Frage), "
              "und falls eine Referenz da ist: referenz (wie nah an der Soll-Bewertung). Gib genau dieses JSON zurück:\n"
              '{"bewertungen": {"A": {"korrektheit": 0-10, "hilfreich": 0-10, "referenz": 0-10 oder null, "kommentar": "<1 kurzer Satz>"}, ...}, '
              '"rangfolge": ["<Buchstabe>", ...], "fazit": "<1 Satz>"}')
    content: list[dict] = [{"type": "text", "text": text}]
    if image:
        image = str(image)
        content.insert(0, {"type": "image_url", "image_url": {"url": image if image.startswith("data:") else "data:image/jpeg;base64," + image}})
    messages = [{"role": "system", "content": "Du bist ein erfahrener Gutachter. Du vergleichst die Antworten mehrerer KI-Modelle fair und streng. "
                                              "Wenn du im Text eine Antwort erwähnst, schreib sie immer in eckigen Klammern, z. B. [A] oder [B]. "
                                              "Verwende in Texten keine doppelten Anführungszeichen. Antworte nur mit JSON."},
                {"role": "user", "content": content}]
    started = time.time()
    for attempt in range(2):
        body = {"model": model(), "messages": messages, "temperature": 0, "max_tokens": MAX_TOKENS}
        if attempt:
            body["reasoning"] = {"enabled": False}
        response = request(body, key)
        try:
            verdict = _json_in(_content(response))
            break
        except (json.JSONDecodeError, TypeError):
            if attempt:
                raise
            messages = messages + [{"role": "user", "content": "Ungültiges JSON. Bitte erneut, nur gültiges JSON."}]
    reviews = {}
    for letter, tag in letters.items():
        review = verdict.get("bewertungen", {}).get(letter) or {}
        scores = [value for value in (review.get("korrektheit"), review.get("hilfreich"), review.get("referenz")) if isinstance(value, (int, float))]
        reviews[tag] = {"correctness": review.get("korrektheit"), "helpfulness": review.get("hilfreich"), "reference": review.get("referenz"),
                        "comment": review.get("kommentar"), "letter": letter, "summary": round(sum(scores) / len(scores), 1) if scores else None}
    ranking = [letters[letter] for letter in verdict.get("rangfolge", []) if letter in letters]
    ranking += [tag for tag in sorted(reviews, key=lambda tag: -(reviews[tag]["summary"] or 0)) if tag not in ranking]
    return {"model": model(), "seconds": round(time.time() - started, 1), "cost": response.get("usage", {}).get("cost"),
            "conclusion": verdict.get("fazit"), "ranking": ranking, "reviews": reviews, "letters": letters}


def judge_answer(question: dict, answer: str) -> dict:
    """Question benchmark: is the free answer correct in content? → {correct, reason}"""
    key = api_key()
    if not key:
        raise RuntimeError("Kein API-Schlüssel für den Prüfer hinterlegt")
    if not str(answer or "").strip():
        return {"correct": False, "reason": "Keine Antwort (leer)"}   # no grader call needed
    text = (f"FRAGE:\n{question['question'][:3000]}\n\n" + (f"KONTEXT:\n{question['context'][:3000]}\n\n" if question.get("context") else "")
            + f"SOLL-ANTWORT:\n{question['answer'][:2000]}\n\nANTWORT DES MODELLS:\n{str(answer)[:3000]}\n\n"
            'Stimmt die Antwort des Modells inhaltlich mit der Soll-Antwort überein? Andere Formulierungen sind erlaubt, '
            'fehlende Kernaussagen oder Fehler nicht. Gib genau dieses JSON zurück: {"richtig": true|false, "begruendung": "<1 kurzer Satz>"}')
    messages = [{"role": "system", "content": "Du bist ein strenger, fairer Gutachter. Antworte nur mit JSON."}, {"role": "user", "content": text}]
    last_problem = None
    for attempt in range(JUDGE_ATTEMPTS):
        # 1. normal · 2. without thinking (empty answer = thinking budget used up) · 3. again after a pause
        body = {"model": model(), "messages": messages, "temperature": 0, "max_tokens": MAX_TOKENS}
        if attempt:
            body["reasoning"] = {"enabled": False}
        if (reason := locked_reason()):
            raise RuntimeError(reason)
        try:
            response = request(body, key)
        except urllib.error.HTTPError as error:   # 429/5xx: short outage → wait, retry; limit/key → give up at once
            try:
                text = error.read().decode(errors="replace")
            finally:
                error.close()
            if (permanent := _permanent_error(error.code, text)):
                LOCK.set(permanent)
                raise RuntimeError(permanent) from None
            last_problem = f"HTTP {error.code}: {text[:120]}"
            time.sleep(BACKOFF_BASE_S * (attempt + 1) ** 2)
            continue
        raw = _content(response)
        try:
            verdict = _json_in(raw)
            return {"correct": bool(verdict.get("richtig")), "reason": verdict.get("begruendung") or "Prüfer-KI"}
        except (json.JSONDecodeError, TypeError):
            correct = re.search(r'"richtig"\s*:\s*(true|false)', raw)   # broken JSON, but the verdict is readable
            if correct:
                reason = re.search(r'"begruendung"\s*:\s*"([^"]*)', raw)
                return {"correct": correct.group(1) == "true", "reason": reason.group(1) if reason else "Prüfer-KI"}
            last_problem = "leere Antwort" if not raw.strip() else "ungültiges JSON"
    raise RuntimeError(last_problem or "keine Antwort")
