"""Data adapters for the question benchmark: Excel, SQLite, link (URL / Google Sheets), Hugging Face datasets, Kaggle.

Every adapter yields raw rows (list of dicts). Then: preview + column mapping → questions.normalize_with().
Excel, SQLite, URL and Hugging Face need only the standard library; databases: see databases.py.
"""
from __future__ import annotations

import base64
import io
import json
import re
import shutil
import sqlite3
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from arena import questions, settings

MAX_ROWS = 5000
MAX_BYTES = 30 * 1024 * 1024
MAX_UNPACKED_BYTES = 80 * 1024 * 1024     # zip bombs: limit the unpacked size
IMPORT_TTL_S = 3600
QUERY_TIMEOUT_S = 15
PREVIEW_ROWS = 6
PREVIEW_CELL_LENGTH = 160
MAX_EXCEL_COLUMN = 16383                  # Excel has at most 16384 columns (XFD)
SQLITE_MAX_LENGTH = 10_000_000
USER_AGENT = "Modellvergleich/1.0"
_pending: dict[str, tuple] = {}           # import_id → (time, rows, source)


def remember(rows: list[dict], source: str) -> str:
    for key in [key for key, (stamp, _, _) in _pending.items() if time.time() - stamp > IMPORT_TTL_S]:
        _pending.pop(key, None)
    import_id = uuid.uuid4().hex[:12]
    _pending[import_id] = (time.time(), rows[:MAX_ROWS], source)
    return import_id


def fetch(import_id: str) -> tuple[list[dict], str]:
    if import_id not in _pending:
        raise ValueError("Import abgelaufen – bitte erneut laden.")
    return _pending[import_id][1], _pending[import_id][2]


def clear_pending() -> None:
    _pending.clear()


def preview(rows: list[dict], source: str) -> dict:
    """Columns, first rows and a suggested mapping."""
    total = len(rows)
    rows = [{(key.strip() if isinstance(key, str) else key): value for key, value in row.items()} for row in rows[:MAX_ROWS]]   # " Question" → "Question"
    columns = []
    for row in rows[:200]:
        for key in row:
            if key not in columns:
                columns.append(key)
    return {"import_id": remember(rows, source), "source": source, "count": len(rows), "total": total, "columns": columns,
            "rows": [{key: _short(value) for key, value in row.items()} for row in rows[:PREVIEW_ROWS]],
            "suggestion": questions.guess_mapping(columns, rows[:50])}


def _short(value) -> str:
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False)
    value = "" if value is None else str(value)
    return value if len(value) <= PREVIEW_CELL_LENGTH else value[:PREVIEW_CELL_LENGTH] + " …"


# ---------------------------------------------------------------- Excel (.xlsx) without extra packages
_SHEET_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _read_member(archive: zipfile.ZipFile, name: str) -> bytes:
    """Read one file from the archive with a limit on the unpacked size (zip bombs)."""
    if archive.getinfo(name).file_size > MAX_UNPACKED_BYTES:
        raise ValueError("Excel-Datei entpackt zu groß (über 80 MB).")
    with archive.open(name) as handle:
        content = handle.read(MAX_UNPACKED_BYTES + 1)
    if len(content) > MAX_UNPACKED_BYTES:
        raise ValueError("Excel-Datei entpackt zu groß (über 80 MB).")
    return content


def _cell_value(cell, shared_strings: list[str]) -> str:
    value = cell.find("m:v", _SHEET_NS)
    if cell.get("t") == "s" and value is not None:
        return shared_strings[int(value.text)]
    if cell.get("t") == "inlineStr":
        return "".join(text.text or "" for text in cell.iter("{%s}t" % _SHEET_NS["m"]))
    text = value.text if value is not None else ""
    if text and re.fullmatch(r"-?\d+\.0+", text):
        text = text.split(".")[0]
    return text


def read_xlsx(data: bytes, sheet: int = 0) -> list[dict]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        shared_strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            for item in ElementTree.fromstring(_read_member(archive, "xl/sharedStrings.xml")).findall("m:si", _SHEET_NS):
                shared_strings.append("".join(text.text or "" for text in item.iter("{%s}t" % _SHEET_NS["m"])))
        sheets = sorted(name for name in archive.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", name))
        if not sheets:
            raise ValueError("keine Tabelle in der Excel-Datei")
        root = ElementTree.fromstring(_read_member(archive, sheets[min(sheet, len(sheets) - 1)]))
    table = []
    for row in root.iter("{%s}row" % _SHEET_NS["m"]):
        values = {}
        for cell in row.findall("m:c", _SHEET_NS):
            index = _column_index(re.match(r"[A-Z]+", cell.get("r", "A")).group(0))
            if index > MAX_EXCEL_COLUMN:   # larger references are broken or malicious
                raise ValueError("Excel-Datei ungültig (Spaltenangabe außerhalb von A–XFD).")
            values[index] = _cell_value(cell, shared_strings)
        if values:
            table.append([values.get(i, "") for i in range(max(values) + 1)])
            if len(table) > MAX_ROWS + 1:
                break
    if len(table) < 2:
        return []
    header = [str(name).strip() or f"Spalte {i + 1}" for i, name in enumerate(table[0])]
    return [{header[i]: (row[i] if i < len(row) else "") for i in range(len(header))} for row in table[1:] if any(str(cell).strip() for cell in row)]


def _column_index(letters: str) -> int:
    index = 0
    for letter in letters:
        index = index * 26 + (ord(letter) - 64)
    return index - 1


# ---------------------------------------------------------------- SQLite (read-only)
def sqlite_tables(data: bytes) -> tuple[str, list[str]]:
    path = Path(tempfile.mkdtemp(prefix="sqlite-")) / "daten.db"
    path.write_bytes(data)
    try:
        with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as database:
            _limit(database)
            tables = [row[0] for row in database.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    except sqlite3.Error:
        shutil.rmtree(path.parent, ignore_errors=True)
        raise ValueError("Keine gültige SQLite-Datei.") from None
    return str(path), tables


def sqlite_read(path: str, table: str | None = None, query: str | None = None) -> list[dict]:
    sql = read_only(query) if query else f'SELECT * FROM "{table.replace(chr(34), "")}"'
    with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as database:
        _limit(database)
        database.row_factory = sqlite3.Row
        try:
            return [dict(row) for row in database.execute(f"SELECT * FROM ({sql}) LIMIT {MAX_ROWS}").fetchmany(MAX_ROWS)]
        except sqlite3.OperationalError as error:
            if "interrupt" in str(error).lower():
                raise ValueError("Abfrage abgebrochen: dauerte länger als 15 Sekunden.") from None
            raise ValueError(f"SQLite: {error}") from None


def _limit(database: sqlite3.Connection) -> None:
    """Abort endless or huge queries (e.g. WITH RECURSIVE without end, randomblob)."""
    deadline = time.time() + QUERY_TIMEOUT_S
    database.set_progress_handler(lambda: 1 if time.time() > deadline else 0, 10000)
    try:
        database.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, SQLITE_MAX_LENGTH)
    except AttributeError:   # Python < 3.11
        pass


def read_only(sql: str) -> str:
    """Accept exactly one reading SELECT/WITH statement."""
    sql = sql.strip().rstrip(";").strip()
    if ";" in sql or not re.match(r"(?is)^(select|with)\b", sql):
        raise ValueError("Nur eine einzelne SELECT-Abfrage ist erlaubt.")
    if re.search(r"(?i)\b(insert|update|delete|drop|alter|create|attach|pragma|grant|truncate|copy|call|exec|outfile|dumpfile|load_file|load_extension|dblink|pg_terminate_backend|pg_cancel_backend|pg_read_file|pg_ls_dir|lo_import|lo_export|sleep|benchmark|pg_sleep)\b", sql):
        raise ValueError("Nur lesende Abfragen sind erlaubt.")
    return sql


# ---------------------------------------------------------------- link (URL, Google Sheets)
def load_url(url: str) -> tuple[str, bytes]:
    url = url.strip()
    if not re.match(r"^https?://", url):
        raise ValueError("Nur http- oder https-Links.")
    sheet = re.match(r"https://docs\.google\.com/spreadsheets/d/([\w-]+)", url)
    if sheet:   # Google Sheets share link → CSV export
        gid = re.search(r"[#&?]gid=(\d+)", url)
        url = f"https://docs.google.com/spreadsheets/d/{sheet.group(1)}/export?format=csv" + (f"&gid={gid.group(1)}" if gid else "")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        data = response.read(MAX_BYTES + 1)
        content_type = response.headers.get("Content-Type", "")
    if len(data) > MAX_BYTES:
        raise ValueError("Datei größer als 30 MB.")
    name = Path(urllib.parse.urlparse(url).path).name or "link"
    if "csv" in content_type or "export?format=csv" in url:
        name = name if name.endswith(".csv") else name + ".csv"
    return name, data


def read_file(name: str, data: bytes) -> list[dict]:
    """Any file (CSV/TSV/JSON/JSONL/XLSX) → rows."""
    if name.lower().endswith((".xlsx", ".xlsm")) or data[:2] == b"PK":
        return read_xlsx(data)
    return questions.read_rows(name, data.decode("utf-8-sig", errors="replace"))


# ---------------------------------------------------------------- Hugging Face datasets (public API)
HF_API = "https://datasets-server.huggingface.co"
HF_TEMPLATES = [
    {"id": "openai/gsm8k", "config": "main", "split": "test", "title": "GSM8K", "info": "Mathe-Textaufgaben (Englisch), Zahl als Antwort"},
    {"id": "cais/mmlu", "config": "all", "split": "test", "title": "MMLU", "info": "Multiple Choice aus 57 Fachgebieten (Englisch)"},
    {"id": "allenai/ai2_arc", "config": "ARC-Challenge", "split": "test", "title": "ARC Challenge", "info": "Naturwissenschaft, Multiple Choice (Englisch)"},
    {"id": "tau/commonsense_qa", "config": "default", "split": "validation", "title": "CommonsenseQA", "info": "Alltagswissen, Multiple Choice (Englisch)"},
]
HF_PAGE = 100
HF_MAX_ROWS = 2000


def _hf_json(path: str):
    with urllib.request.urlopen(HF_API + path, timeout=30) as response:
        return json.load(response)


def hf_splits(dataset: str) -> list[dict]:
    if not re.fullmatch(r"[\w.-]+(/[\w.-]+)?", dataset):
        raise ValueError("Ungültiger Datensatz-Name (Beispiel: openai/gsm8k)")
    try:
        return [{"config": split["config"], "split": split["split"]} for split in _hf_json("/splits?dataset=" + urllib.parse.quote(dataset))["splits"]]
    except urllib.error.HTTPError as error:
        error.close()
        raise ValueError(f"Hugging Face: Datensatz nicht gefunden oder nicht öffentlich ({error.code})") from None


def hf_rows(dataset: str, config: str, split: str, count: int = 200) -> list[dict]:
    count = max(1, min(int(count), HF_MAX_ROWS))
    rows, offset = [], 0
    while len(rows) < count:
        query = urllib.parse.urlencode({"dataset": dataset, "config": config, "split": split, "offset": offset, "length": min(HF_PAGE, count - len(rows))})
        page = _hf_json("/rows?" + query)
        new = [item["row"] for item in page.get("rows", [])]
        if not new:
            break
        rows += new
        offset += len(new)
        if offset >= page.get("num_rows_total", 0):
            break
    return rows


# ---------------------------------------------------------------- Kaggle (public datasets without an account, private ones with an API token)
KAGGLE_API = "https://www.kaggle.com/api/v1"
READABLE = (".csv", ".tsv", ".json", ".jsonl", ".xlsx", ".xlsm", ".sqlite", ".sqlite3", ".db")
KAGGLE_MAX_PAGES = 20

# checked suggestions: public Q&A datasets that load without signing in and map cleanly
KAGGLE_TEMPLATES = [
    {"ref": "nlztrk/eduqg-dataset-llm-science-exam-format-34k", "title": "Science Exam", "info": "Naturwissenschaft, Multiple Choice A–E"},
    {"ref": "rudrakumargupta/prepmaster-placement-and-interview-quiz-questions", "title": "Tech-Quiz", "info": "5700 MCQs zu Informatik und Logik"},
    {"ref": "shreyasur965/open-trivia-database-quiz-questions-all-categories", "title": "Open Trivia", "info": "Quizfragen aus allen Kategorien"},
    {"ref": "nilotpaldhar/some-general-knowledge-question-and-answer", "title": "Allgemeinwissen", "info": "90 kurze Frage-Antwort-Paare"},
]


def kaggle_ref(text: str) -> str:
    """"https://www.kaggle.com/datasets/owner/name" or "owner/name" → "owner/name"."""
    text = text.strip().rstrip("/")
    match = re.search(r"kaggle\.com/datasets/([\w.-]+)/([\w.-]+)", text) or re.fullmatch(r"([\w.-]+)/([\w.-]+)", text)
    if not match:
        raise ValueError("Bitte einen Kaggle-Link (kaggle.com/datasets/…) oder „besitzer/datensatz“ angeben.")
    return f"{match.group(1)}/{match.group(2)}"


def _kaggle(path: str, raw: bool = False):
    request = urllib.request.Request(KAGGLE_API + path, headers={"User-Agent": USER_AGENT})
    user, key = settings.kaggle_credentials()
    limit = MAX_UNPACKED_BYTES if raw else MAX_BYTES
    if user and key:
        request.add_header("Authorization", "Basic " + base64.b64encode(f"{user}:{key}".encode()).decode())
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read(limit + 1)
    except urllib.error.HTTPError as error:
        error.close()
        if error.code in (401, 403, 404):
            raise ValueError("Kaggle: Datensatz nicht gefunden oder nicht freigegeben" + ("" if user else " – bei privaten Datensätzen den Kaggle-Zugang eintragen") + ".") from None
        raise
    if len(data) > limit:
        raise ValueError(f"Datei größer als {limit // 1024**2} MB.")
    return data if raw else json.loads(data)


def kaggle_files(text: str) -> dict:
    ref = kaggle_ref(text)
    files, token = [], ""
    for _ in range(KAGGLE_MAX_PAGES):
        page = _kaggle(f"/datasets/list/{ref}" + (f"?pageToken={urllib.parse.quote(token)}" if token else ""))
        files += [{"name": item["name"], "size": item.get("totalBytes"), "readable": item["name"].lower().endswith(READABLE)} for item in page.get("datasetFiles", [])]
        token = page.get("nextPageToken") or ""
        if not token:
            break
    if not files:
        raise ValueError("Kaggle: keine Dateien im Datensatz.")
    return {"ref": ref, "files": files}


def kaggle_file(text: str, name: str) -> tuple[str, bytes]:
    ref = kaggle_ref(text)
    data = _kaggle(f"/datasets/download/{ref}/{urllib.parse.quote(name)}", raw=True)
    if data[:2] == b"PK" and not name.lower().endswith((".xlsx", ".xlsm")):   # large files arrive zipped
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = [member for member in archive.namelist() if not member.endswith("/")]
            chosen = next((member for member in members if Path(member).name == Path(name).name), members[0] if members else None)
            if not chosen:
                raise ValueError("Kaggle: leeres Archiv")
            if archive.getinfo(chosen).file_size > MAX_UNPACKED_BYTES:
                raise ValueError("Datei entpackt größer als 80 MB.")
            data = archive.read(chosen)
    return Path(name).name, data


def kaggle_search(query: str, sort: str = "votes") -> list[dict]:
    """Search public Kaggle datasets (without signing in)."""
    sort = sort if sort in ("votes", "hottest", "updated", "active") else "votes"
    params = urllib.parse.urlencode({"search": query.strip()[:100], "sortBy": sort, "page": 1})
    found = _kaggle(f"/datasets/list?{params}")
    return [{"ref": item.get("ref"), "title": item.get("title") or item.get("ref"), "subtitle": item.get("subtitle") or "",
             "size": item.get("totalBytes"), "downloads": item.get("downloadCount"), "votes": item.get("voteCount"),
             "license": item.get("licenseName") or "", "updated": (item.get("lastUpdated") or "")[:10]}
            for item in (found if isinstance(found, list) else []) if item.get("ref")][:20]
