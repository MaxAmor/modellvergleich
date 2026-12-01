"""General question benchmark: any questions with an expected answer, from CSV, JSONL or JSON.

The models answer every question themselves. Each question is scored automatically:
  choice   – multiple choice (letter or text of the option)
  number   – number with a small tolerance (1 % or 0.01)
  contains – the short expected answer appears in the answer
  exact    – the normalized answer equals the expected answer
  free     – free answer: AI grader (if an API key is set), otherwise word overlap as an estimate
Standard library only.
"""
from __future__ import annotations

import base64
import csv
import io
import json
import re
import time
import unicodedata
from pathlib import Path

from arena import ollama

# recognised column names (lower case, without spaces/underscores) – German and English headers both occur in uploads
QUESTION_COLUMNS = ("frage", "question", "prompt", "input", "instruction", "q", "query", "aufgabe", "text")
ANSWER_COLUMNS = ("antwort", "answer", "output", "target", "expected", "erwartet", "solution", "loesung", "lösung", "label", "groundtruth", "soll", "richtig", "correct")
ANSWER_COLUMNS_EXTRA = ("answerkey", "correctanswer", "rightanswer", "finalanswer", "goldanswer", "bestanswer", "target")
OPTION_COLUMNS = ("optionen", "options", "choices", "auswahl", "antwortmoeglichkeiten", "answers")
TOPIC_COLUMNS = ("thema", "topic", "category", "kategorie", "subject", "fach", "bereich", "domain")
CONTEXT_COLUMNS = ("kontext", "context", "passage", "hintergrund", "text_kontext")
IMAGE_COLUMNS = ("bild", "image", "bilddatei", "image_path", "datei")
ID_COLUMNS = ("id", "nr", "nummer", "key", "uid")
LETTERS = "ABCDEFGH"

SCORING_KINDS = ("choice", "number", "contains", "exact", "free")
LEGACY_SCORING = {"auswahl": "choice", "zahl": "number", "enthaelt": "contains", "exakt": "exact", "ki": "free"}
NUMBER_TOLERANCE = 0.01          # relative tolerance, and absolute minimum
ESTIMATE_THRESHOLD = 0.5         # word-overlap F1 needed for an estimated "correct"
MAX_TOOL_ROUNDS = 8
MAX_TOOL_CALLS_PER_ROUND = 4
SAMPLE_ROWS = 200                # rows inspected to collect the column names


def normalize_scoring(value) -> str | None:
    """Scoring kind in English; old German values (stored datasets, older clients) are accepted."""
    value = LEGACY_SCORING.get(value, value)
    return value if value in SCORING_KINDS else None


def _column_key(name: str) -> str:
    return re.sub(r"[\s_\-]+", "", str(name).strip().lower())


# ---------------------------------------------------------------- reading
def read_rows(name: str, text: str) -> list[dict]:
    """File (CSV/TSV, JSONL, JSON) → list of raw rows (dicts)."""
    text = text.lstrip("﻿").strip()
    if not text:
        return []
    if name.lower().endswith(".jsonl") or (text.startswith("{") and "\n{" in text and not text.rstrip().endswith("]")):
        try:
            return [json.loads(line) for line in text.splitlines() if line.strip()]
        except json.JSONDecodeError:
            pass   # not JSONL after all – try JSON and CSV below
    if text[0] in "[{":
        data = json.loads(text)
        if isinstance(data, dict):
            for key in ("questions", "fragen", "data", "items", "rows", "eintraege", "examples"):
                if isinstance(data.get(key), list):
                    return data[key]
            return [data]
        return data
    try:   # CSV / TSV: guess the delimiter
        dialect = csv.Sniffer().sniff(text[:4000], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    return list(csv.DictReader(io.StringIO(text), dialect=dialect))


def normalize(rows: list[dict], source: str = "") -> list[dict]:
    """Raw rows → uniform questions, columns detected automatically."""
    columns: list[str] = []
    for row in rows[:SAMPLE_ROWS]:
        if isinstance(row, dict):
            columns += [key for key in row if key not in columns]
    mapping = guess_mapping(columns, rows[:50])
    if not mapping["frage"] or not mapping["antwort"]:
        return []
    return normalize_with([row for row in rows if isinstance(row, dict)], mapping)


def guess_scoring(question: dict) -> str:
    answer = question["answer"]
    if question.get("options"):
        return "choice"
    if _number(answer) is not None and len(answer) <= 20:
        return "number"
    if len(answer) <= 40 and len(answer.split()) <= 5:
        return "contains"
    return "free"


# ---------------------------------------------------------------- scoring
def _normalized(text: str) -> str:
    text = unicodedata.normalize("NFKC", str(text)).lower().strip()
    text = re.sub(r"[\"'„“”‚‘’`´.,;:!?()\[\]{}]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _number(text: str) -> float | None:
    match = re.search(r"-?\d[\d.\s]*(?:,\d+)?|-?\d+(?:\.\d+)?", str(text))
    if not match:
        return None
    digits = match.group(0).replace(" ", "")
    if "," in digits:
        digits = digits.replace(".", "").replace(",", ".")
    elif digits.count(".") > 1:
        digits = digits.replace(".", "")
    try:
        return float(digits)
    except ValueError:
        return None


def _word_f1(expected: str, answer: str) -> float:
    expected_words, answer_words = _normalized(expected).split(), _normalized(answer).split()
    if not expected_words or not answer_words:
        return 0.0
    common = sum(min(expected_words.count(word), answer_words.count(word)) for word in set(expected_words))
    if not common:
        return 0.0
    precision, recall = common / len(answer_words), common / len(expected_words)
    return 2 * precision * recall / (precision + recall)


def chosen_option(answer: str, options: list[str]) -> str | None:
    """Letter of the chosen option: "B", "B)", "(b)", "B) text" or the text of an option.
    Text: exact first, otherwise the longest option that appears as whole words in the answer
    (otherwise "rain" would match "train" or "24" would match "240")."""
    match = re.match(r"^\s*\(?([A-Ha-h])\)?(?:[).:]|\s*$|\s+\S)", answer or "")
    if match and (len((answer or "").strip()) <= 3 or re.match(r"^\s*\(?[A-Ha-h][).:]", answer)):
        letter = match.group(1).upper()
        return letter if LETTERS.index(letter) < max(len(options), 1) or not options else None
    normalized = _normalized(answer)
    if not normalized:
        return None
    for index, option in enumerate(options):
        if _normalized(option) == normalized:
            return LETTERS[index]
    hits = [(len(_normalized(option)), index) for index, option in enumerate(options)
            if _normalized(option) and re.search(r"(?<!\w)" + re.escape(_normalized(option)) + r"(?!\w)", normalized)]
    if len(hits) == 1 or (hits and sorted(hits)[-1][0] > sorted(hits)[-2][0]):
        return LETTERS[max(hits)[1]]
    return None


# Grade free answers with the AI grader? In the benchmark the person starting the run decides; otherwise on (if a key is set)
USE_GRADER = True


def score(question: dict, answer: str) -> dict:
    """→ {correct, scoring, explanation, estimated?} (explanations are German: shown in the UI)."""
    kind, expected = normalize_scoring(question.get("scoring")) or "free", question["answer"]
    if kind == "choice":
        options = question.get("options") or []
        chosen = chosen_option(answer, options)
        expected_letter = (expected.strip().upper()[:1] if re.fullmatch(r"\(?[A-Ha-h]\)?", expected.strip())
                           else next((LETTERS[i] for i, option in enumerate(options) if _normalized(option) == _normalized(expected)), None))
        return {"correct": chosen is not None and chosen == expected_letter, "scoring": kind,
                "explanation": f"gewählt {chosen or '–'}, richtig {expected_letter or expected}"}
    if kind == "number":
        given, target = _number(answer), _number(expected)
        ok = given is not None and target is not None and abs(given - target) <= max(abs(target) * NUMBER_TOLERANCE, NUMBER_TOLERANCE)
        return {"correct": ok, "scoring": kind, "explanation": f"{given if given is not None else '–'} vs. {target}"}
    if kind == "exact":
        return {"correct": _normalized(answer) == _normalized(expected), "scoring": kind, "explanation": "exakter Vergleich"}
    if kind == "contains":
        return {"correct": bool(_normalized(expected)) and _normalized(expected) in _normalized(answer), "scoring": kind,
                "explanation": f"„{expected}“ in der Antwort?"}
    return _score_free(question, answer)


def _score_free(question: dict, answer: str) -> dict:
    """Free answer: the AI grader if available, otherwise an estimate from word overlap."""
    from arena import grader
    if USE_GRADER and grader.api_key():
        try:
            verdict = grader.judge_answer(question, answer)
            return {"correct": bool(verdict["correct"]), "scoring": "free", "explanation": verdict["reason"]}
        except (RuntimeError, OSError, ValueError) as error:
            note = f"Prüfer nicht erreichbar ({str(error)[:60]}), geschätzt"
    else:
        note = "ohne Prüfer geschätzt (Wortüberlappung)"
    overlap = _word_f1(question["answer"], answer)
    return {"correct": overlap >= ESTIMATE_THRESHOLD, "scoring": "free", "explanation": f"{note}: {round(overlap * 100)} %", "estimated": True}


# ---------------------------------------------------------------- asking
SYSTEM_PROMPT = "Du beantwortest Fragen korrekt und knapp. Antworte ausschließlich mit JSON."
# The model answers in German JSON ({"antwort": …}) – part of the prompt, not a data field.
SCHEMA = {"type": "object", "properties": {"antwort": {"type": "string"}}, "required": ["antwort"]}
_ANSWER_RULE = {"choice": "Gib in \"antwort\" nur den Buchstaben der richtigen Möglichkeit an.",
                "number": "Gib in \"antwort\" nur das Ergebnis als Zahl an (mit Einheit, falls nötig).",
                "contains": "Gib in \"antwort\" nur die kurze Antwort an, ohne Erklärung.",
                "exact": "Gib in \"antwort\" nur die Antwort an, ohne Erklärung."}


def build_prompt(question: dict, with_image: bool = False) -> list[dict]:
    parts = []
    if question.get("context"):
        parts.append("KONTEXT:\n" + question["context"])
    parts.append("FRAGE:\n" + question["question"])
    if question.get("options"):
        parts.append("ANTWORTMÖGLICHKEITEN:\n" + "\n".join(f"{LETTERS[i]}) {option}" for i, option in enumerate(question["options"])))
    rule = _ANSWER_RULE.get(normalize_scoring(question.get("scoring")) or "free", "Antworte in \"antwort\" in wenigen Sätzen.")
    if with_image:
        parts.append("Zur Frage gehört das angehängte Bild.")
    parts.append(rule + ' Format: {"antwort": "…"}')
    return [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": "\n\n".join(parts)}]


SYMPY_TOOL = {"type": "function", "function": {
    "name": "sympy",
    "description": "Computer-Algebra (SymPy): löst Gleichungen und Gleichungssysteme, vereinfacht, faktorisiert, leitet ab, integriert, rechnet exakt. "
                   "Beispiele: aufgabe=loese, ausdruck='2x+3=11'; aufgabe=loese, ausdruck='x+y=10; x-y=2'; aufgabe=ableiten, ausdruck='x^3+2x'.",
    "parameters": {"type": "object", "properties": {
        "aufgabe": {"type": "string", "enum": ["berechne", "vereinfache", "loese", "ableiten", "integriere", "faktorisiere"]},
        "ausdruck": {"type": "string", "description": "Ausdruck oder Gleichung(en), Variablen als einzelne Buchstaben"},
        "variable": {"type": "string", "description": "optional: Variable, nach der gelöst/abgeleitet wird"}}, "required": ["aufgabe", "ausdruck"]}}}

CALCULATOR_TOOL = {"type": "function", "function": {
    "name": "rechne",
    "description": "Berechnet einen mathematischen Ausdruck exakt, z. B. (16-3-4)*2 oder 2.5*120 oder sqrt(81). "
                   "Erlaubt: Zahlen, + - * / ^ ( ) und sqrt. Nutze das Werkzeug für jede Rechnung, statt im Kopf zu rechnen.",
    "parameters": {"type": "object", "properties": {"ausdruck": {"type": "string", "description": "der Rechenausdruck"}}, "required": ["ausdruck"]}}}
EXPRESSION_LIMIT = 300


def _calculate(expression: str) -> str:
    """Calculator for the model – the same safe evaluator as the calculation check (no code, no names)."""
    from arena import tools
    value = tools.evaluate(tools.normalize(str(expression)[:EXPRESSION_LIMIT]), None)
    if value is None:
        return "Fehler: Ausdruck nicht berechenbar (erlaubt: Zahlen, + - * / ^ ( ) und sqrt)."
    return str(int(value)) if value == int(value) and abs(value) < 1e15 else repr(round(value, 10))


def active_tools() -> list[dict]:
    """Tools of the enabled add-ons (gear or "tools" window)."""
    from arena import settings, tools
    enabled = []
    if settings.get("tool_calculator"):
        enabled.append(CALCULATOR_TOOL)
    if settings.get("tool_sympy") and tools.sympy_available():
        enabled.append(SYMPY_TOOL)
    return enabled


def _run_tool(name: str, arguments: dict) -> str:
    from arena import tools
    if name == "rechne":
        return _calculate(str(arguments.get("ausdruck") or next(iter(arguments.values()), "")))
    if name == "sympy":
        return tools.cas(arguments.get("aufgabe"), arguments.get("ausdruck"), arguments.get("variable"))
    return "Fehler: unbekanntes Werkzeug"


def _tool_arguments(function: dict) -> dict:
    arguments = function.get("arguments") or {}
    if isinstance(arguments, str):
        try:
            arguments = json.loads(arguments)
        except json.JSONDecodeError:
            arguments = {"ausdruck": arguments}
    return arguments if isinstance(arguments, dict) else {"ausdruck": str(arguments)}


def _with_tools(model: str, messages: list[dict]) -> tuple[list[dict], list[dict], float, list[dict]]:
    """Tool loop: the model calls the tools of the enabled add-ons until it is done (at most MAX_TOOL_ROUNDS rounds).
    Returns the conversation, the calculations, the seconds spent and the token counts of each call."""
    tools = active_tools()
    if not tools:
        raise RuntimeError("kein Werkzeug-Add-on eingeschaltet")
    history, calculations, started, call_tokens = [dict(message) for message in messages], [], time.time(), []
    names = " und ".join(f"„{tool['function']['name']}“" for tool in tools)
    history[-1]["content"] += f"\n\nDir stehen die Werkzeuge {names} zur Verfügung. Nutze sie für Rechnungen, bevor du antwortest."
    limit = ollama.LIMITS["direct"]
    for _ in range(MAX_TOOL_ROUNDS):
        body = {"model": model, "messages": history, "tools": tools, "stream": False, "keep_alive": ollama.KEEP_ALIVE,
                "options": {**ollama.BASE_OPTIONS, "num_predict": limit, "num_ctx": ollama.context_size()}}
        response = ollama.post("/api/chat", body, timeout=max(ollama.MIN_CHAT_TIMEOUT_S, limit * ollama.SECONDS_PER_TOKEN_BUDGET))
        call_tokens.append({"tokens_out": response.get("eval_count"), "tokens_in": response.get("prompt_eval_count"),
                            "gen_s": (response.get("eval_duration") or 0) / 1e9})
        message = response.get("message") or {}
        calls = message.get("tool_calls") or []
        history.append({"role": "assistant", "content": message.get("content", ""), **({"tool_calls": calls} if calls else {})})
        if not calls:
            break
        for call in calls[:MAX_TOOL_CALLS_PER_ROUND]:
            function = call.get("function") or {}
            arguments = _tool_arguments(function)
            result = _run_tool(function.get("name"), arguments)
            calculations.append({"tool": function.get("name"), "expression": str(arguments.get("ausdruck", ""))[:120], "result": result[:200]})
            history.append({"role": "tool", "content": result, "tool_name": function.get("name")})
    history.append({"role": "user", "content": 'Gib jetzt nur die endgültige Antwort im Format {"antwort": "…"} an.'})
    return history, calculations, time.time() - started, call_tokens


def _tool_problem(error: Exception) -> str:
    """Short note why the tool loop was skipped (the model then answers without tools)."""
    import urllib.error
    text = ollama.read_http_error(error) if isinstance(error, urllib.error.HTTPError) else str(error)
    if "support" in text.lower() and "tool" in text.lower():
        return "Modell unterstützt keine Werkzeuge"
    if "Add-on" in text:
        return "kein Werkzeug-Add-on eingeschaltet"
    return f"Werkzeug-Fehler: {text[:120]}"


def answer_question(model: str, question: dict, image_file: str | None = None, think: bool = False, use_tools: bool = False) -> dict:
    messages = build_prompt(question, bool(image_file))
    if image_file:
        messages[-1]["images"] = [base64.b64encode(Path(image_file).read_bytes()).decode()]
    started = time.time()
    calculations, tool_seconds, note, tool_calls = None, 0.0, None, []
    if use_tools:
        try:
            messages, calculations, tool_seconds, tool_calls = _with_tools(model, messages)
        except (RuntimeError, OSError, ValueError) as error:   # model without tool support → answer normally
            note = _tool_problem(error)
    response = ollama.chat(model, messages, schema=SCHEMA, think=think)
    answer, valid = parse_answer(response["text"])
    return {"valid": valid, "answer": answer, **score(question, answer),
            "seconds": round(response["seconds"] - response["load_seconds"] + tool_seconds, 2), **ollama.sum_tokens(tool_calls + [response]),
            "total_seconds": round(time.time() - started, 2), **({"calculations": calculations} if calculations is not None else {}),
            **({"note": note} if note else {}), "limit": response["limit"], "limit_kind": response["limit_kind"],
            **({"truncated": True} if response.get("truncated") else {})}


def parse_answer(text: str) -> tuple[str, bool]:
    """JSON {"antwort": …} → (answer, valid). Broken JSON (e.g. truncated): still extract the answer, but invalid."""
    try:
        return str(json.loads(text).get("antwort", "")).strip(), True
    except (json.JSONDecodeError, AttributeError, TypeError):
        pass
    match = re.search(r'"antwort"\s*:\s*"((?:[^"\\]|\\.)*)"', text or "")
    return (match.group(1).strip() if match else (text or "").strip()), False


# ---------------------------------------------------------------- column mapping (for all importers)
# Column mapping of the import dialog: question, answer, options, topic, context, id, image, scoring (column names or,
# for scoring, a scoring kind). Older clients send the German keys (frage, antwort, …) – mapping_keys() translates them.
LEGACY_MAPPING_KEYS = {"frage": "question", "antwort": "answer", "optionen": "options", "thema": "topic", "kontext": "context",
                       "bild": "image", "wertung": "scoring"}


def mapping_keys(mapping: dict) -> dict:
    return {LEGACY_MAPPING_KEYS.get(key, key): value for key, value in (mapping or {}).items()}
# and are shown in the import dialog; they stay as they are.
def guess_mapping(columns: list[str], samples: list[dict]) -> dict:
    """Suggests which column is question, expected answer, options, topic, context, id and image."""
    def find(names):
        return next((column for column in columns if _column_key(column) in names), None)
    mapping = {"question": find(QUESTION_COLUMNS), "answer": find(ANSWER_COLUMNS) or find(ANSWER_COLUMNS_EXTRA),
               "options": find(OPTION_COLUMNS), "topic": find(TOPIC_COLUMNS), "context": find(CONTEXT_COLUMNS), "id": find(ID_COLUMNS), "image": find(IMAGE_COLUMNS)}
    if not mapping["options"]:
        letter_columns = [column for column in columns if _column_key(column) in ("a", "b", "c", "d", "e")]
        if len(letter_columns) >= 2 and mapping["answer"] not in letter_columns:
            mapping["options"] = letter_columns
    if mapping["question"] and mapping["answer"] == mapping["question"]:
        mapping["answer"] = None
    return mapping


def _options(value) -> list[str] | None:
    if value in (None, ""):
        return None
    if isinstance(value, dict):   # e.g. ARC: {"text": [...], "label": [...]}
        value = value.get("text") or list(value.values())
    if isinstance(value, str):
        text = value.strip()
        if text.startswith("["):
            try:
                value = json.loads(text)
            except json.JSONDecodeError:
                pass   # not a JSON list – split on separators below
        if isinstance(value, str):
            value = [option.strip() for option in re.split(r"\s*[|;\n]\s*", value) if option.strip()]
    return [str(option) for option in value] if isinstance(value, list) and len(value) >= 2 else None


def _expected_answer(raw, options: list[str] | None) -> str:
    if isinstance(raw, (list, dict)):
        raw = raw.get("text", [raw])[0] if isinstance(raw, dict) and raw.get("text") else json.dumps(raw, ensure_ascii=False)
    expected = str(raw).strip()
    if options and not re.fullmatch(r"\(?[A-Ha-h]\)?", expected):
        hit = next((i for i, option in enumerate(options) if _normalized(option) == _normalized(expected)), None)
        if hit is not None:
            expected = LETTERS[hit]                        # answer given as option text → letter
        elif re.fullmatch(r"\d+", expected) and int(expected) < len(options):
            expected = LETTERS[int(expected)]              # answer given as index (e.g. MMLU) → letter
    if "####" in expected:                                 # GSM8K: worked solution … #### final result
        expected = expected.rsplit("####", 1)[1].strip()
    return expected


def normalize_with(rows: list[dict], mapping: dict) -> list[dict]:
    """Raw rows + column mapping → uniform questions (like normalize(), but with fixed columns)."""
    mapping = mapping_keys(mapping)
    question_column, answer_column = mapping.get("question"), mapping.get("answer")
    if not question_column or not answer_column:
        raise ValueError("Bitte Spalten für Frage und Soll-Antwort wählen.")
    questions, ids = [], set()
    for number, row in enumerate(rows, 1):
        text, raw_answer = row.get(question_column), row.get(answer_column)
        if text in (None, "") or raw_answer in (None, ""):
            continue
        option_column = mapping.get("options")
        options = ([str(row.get(column)) for column in option_column if row.get(column) not in (None, "")] if isinstance(option_column, list)
                   else _options(row.get(option_column)) if option_column else None)
        if options is not None and len(options) < 2:
            options = None
        question_id = str(row.get(mapping["id"]) or f"f-{number:04d}") if mapping.get("id") else f"f-{number:04d}"
        while question_id in ids:
            question_id += "b"
        ids.add(question_id)
        question = {"id": question_id, "question": str(text).strip(), "answer": _expected_answer(raw_answer, options)}
        for field in ("topic", "context", "image"):
            if mapping.get(field) and row.get(mapping[field]) not in (None, ""):
                value = row[mapping[field]]
                question[field] = (value.get("src") if isinstance(value, dict) else str(value)).strip() if value else None
        if options:
            question["options"] = options
        question["scoring"] = normalize_scoring(mapping.get("scoring")) or guess_scoring(question)
        questions.append({key: value for key, value in question.items() if value})
    return questions
