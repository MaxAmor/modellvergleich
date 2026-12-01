"""Databases as a data source: read-only, at most MAX_ROWS rows, credentials are never stored.

SQL via drivers (PostgreSQL family, MySQL family, SQL Server, Oracle), MongoDB via pymongo,
everything with an HTTP interface (ClickHouse, Elasticsearch/OpenSearch, CouchDB, Neo4j, Snowflake) with the standard library only.
The UI builds its form from KINDS (id, name, group, family, port, fields, labels, placeholders, hint, ssl) – a new database needs only an entry here and a reader function.
"""
from __future__ import annotations

import base64
import datetime as dt
import decimal
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections.abc import Callable

MAX_ROWS = 5000
CA_FILE = "/etc/ssl/certs/ca-certificates.crt"
CONNECT_TIMEOUT_S = 10
QUERY_TIMEOUT_S = 30
HTTP_TIMEOUT_S = 40
MAX_RESPONSE_BYTES = 50 * 1024 * 1024
SNOWFLAKE_WAIT_S = 40
ERROR_TEXT_LENGTH = 300

SQL_FIELDS = ["host", "port", "database", "user", "password", "ssl", "query"]
# Every kind: id, name, group (section in the select box), family (reader), default port, fields, labels, placeholders, hint
KINDS = [
    # PostgreSQL and everything speaking the same protocol
    {"id": "postgres", "name": "PostgreSQL", "group": "SQL", "family": "postgres", "port": 5432, "fields": SQL_FIELDS},
    {"id": "supabase", "name": "Supabase", "group": "SQL", "family": "postgres", "port": 5432, "fields": SQL_FIELDS, "ssl": True,
     "hint": "Server und Zugang unter Project Settings → Database (Connection string)."},
    {"id": "neon", "name": "Neon", "group": "SQL", "family": "postgres", "port": 5432, "fields": SQL_FIELDS, "ssl": True},
    {"id": "cockroach", "name": "CockroachDB", "group": "SQL", "family": "postgres", "port": 26257, "fields": SQL_FIELDS},
    {"id": "timescale", "name": "TimescaleDB", "group": "SQL", "family": "postgres", "port": 5432, "fields": SQL_FIELDS},
    {"id": "yugabyte", "name": "YugabyteDB", "group": "SQL", "family": "postgres", "port": 5433, "fields": SQL_FIELDS},
    {"id": "redshift", "name": "Amazon Redshift", "group": "SQL", "family": "postgres", "port": 5439, "fields": SQL_FIELDS, "ssl": True},
    # MySQL protocol
    {"id": "mysql", "name": "MySQL", "group": "SQL", "family": "mysql", "port": 3306, "fields": SQL_FIELDS},
    {"id": "mariadb", "name": "MariaDB", "group": "SQL", "family": "mysql", "port": 3306, "fields": SQL_FIELDS},
    {"id": "tidb", "name": "TiDB", "group": "SQL", "family": "mysql", "port": 4000, "fields": SQL_FIELDS},
    {"id": "planetscale", "name": "PlanetScale", "group": "SQL", "family": "mysql", "port": 3306, "fields": SQL_FIELDS, "ssl": True},
    {"id": "singlestore", "name": "SingleStore", "group": "SQL", "family": "mysql", "port": 3306, "fields": SQL_FIELDS},
    # further SQL databases
    {"id": "mssql", "name": "Microsoft SQL Server / Azure SQL", "group": "SQL", "family": "mssql", "port": 1433, "fields": SQL_FIELDS[:5] + ["query"],
     "placeholders": {"query": "SELECT TOP 500 frage, antwort, thema FROM quiz"}},
    {"id": "oracle", "name": "Oracle", "group": "SQL", "family": "oracle", "port": 1521, "fields": SQL_FIELDS[:5] + ["query"],
     "labels": {"database": "Service-Name"}, "placeholders": {"database": "FREEPDB1", "query": "SELECT frage, antwort, thema FROM quiz"}},
    {"id": "clickhouse", "name": "ClickHouse", "group": "SQL", "family": "clickhouse", "port": 8123, "fields": SQL_FIELDS,
     "hint": "HTTP-Schnittstelle (8123, mit SSL meist 8443)."},
    {"id": "sqlite", "name": "SQLite-Datei", "group": "SQL", "family": "datei", "fields": [],
     "hint": "SQLite ist eine Datei – zieh sie einfach links ins Feld „Dateien hierher ziehen“."},
    # cloud data warehouse
    {"id": "snowflake", "name": "Snowflake", "group": "Cloud", "family": "snowflake",
     "fields": ["account", "token", "warehouse", "database", "schema", "role", "query"],
     "hint": "Anmeldung mit einem Programmatic Access Token (Snowsight → Profil → Settings → Authentication). "
                "Account-Kennung wie in der Adresse: <kennung>.snowflakecomputing.com."},
    # NoSQL
    {"id": "mongodb", "name": "MongoDB / Atlas", "group": "NoSQL", "family": "mongodb", "port": 27017,
     "fields": ["uri", "host", "port", "user", "password", "ssl", "database", "collection", "query"],
     "labels": {"collection": "Collection", "query": "Filter (JSON, optional)"}, "placeholders": {"query": '{"fach": "Mathe"}'},
     "hint": "Für Atlas reicht die Verbindungs-URI (mongodb+srv://…) – Server und Port bleiben dann leer."},
    {"id": "elasticsearch", "name": "Elasticsearch", "group": "NoSQL", "family": "elastic", "fields": ["url", "user", "password", "token", "collection", "query"],
     "labels": {"collection": "Index", "token": "API-Key (statt Benutzer/Passwort)", "query": "Query (JSON, optional)"},
     "placeholders": {"url": "http://host.docker.internal:9200", "query": '{"match": {"fach": "Mathe"}}'}},
    {"id": "opensearch", "name": "OpenSearch", "group": "NoSQL", "family": "elastic", "fields": ["url", "user", "password", "collection", "query"],
     "labels": {"collection": "Index", "query": "Query (JSON, optional)"},
     "placeholders": {"url": "https://host.docker.internal:9200", "query": '{"match": {"fach": "Mathe"}}'}},
    {"id": "couchdb", "name": "CouchDB", "group": "NoSQL", "family": "couchdb", "fields": ["url", "user", "password", "database", "query"],
     "labels": {"query": "Selector (JSON, optional)"}, "placeholders": {"url": "http://host.docker.internal:5984", "query": '{"fach": "Mathe"}'}},
    {"id": "neo4j", "name": "Neo4j", "group": "NoSQL", "family": "neo4j", "fields": ["url", "user", "password", "database", "query"],
     "labels": {"query": "Cypher-Abfrage (nur lesend)"},
     "placeholders": {"url": "http://host.docker.internal:7474", "database": "neo4j", "query": "MATCH (f:Frage) RETURN f.frage AS frage, f.antwort AS antwort"}},
]
KIND_BY_ID = {kind["id"]: kind for kind in KINDS}


def public() -> list[dict]:
    return KINDS


# ---------------------------------------------------------------- helpers
def _clean(value):
    """Driver values in JSON form (numbers, text, dates as ISO, nested as JSON text)."""
    if value is None or isinstance(value, (str, bool, int, float)):
        return value
    if isinstance(value, decimal.Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value).decode(errors="replace")
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, (dict, list, tuple)):
        return json.dumps(value, ensure_ascii=False, default=str)
    return str(value)   # ObjectId, UUID, …


def _rows(items) -> list[dict]:
    return [{str(key): _clean(value) for key, value in row.items()} for row in items[:MAX_ROWS]]


FORBIDDEN_SQL = re.compile(r"(?i)\b(insert|update|delete|drop|alter|create|attach|detach|pragma|grant|revoke|truncate|copy|call|exec|execute|"
                           r"into|outfile|dumpfile|load_file|load_extension|dblink|pg_terminate_backend|pg_cancel_backend|pg_read_file|pg_ls_dir|lo_import|"
                           r"lo_export|sleep|benchmark|pg_sleep|waitfor|xp_\w+|sp_\w+|openrowset|opendatasource|bulk|undrop)\b")
FORBIDDEN_CYPHER = re.compile(r"(?i)\b(create|merge|delete|detach|set|remove|drop|load\s+csv|call|foreach|alter|grant|deny|revoke|start|stop|terminate)\b")


def read_only(sql: str) -> str:
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise ValueError("Bitte eine Abfrage eintragen.")
    if ";" in sql or not re.match(r"(?is)^(select|with)\b", sql):
        raise ValueError("Nur eine einzelne SELECT-Abfrage ist erlaubt.")
    if FORBIDDEN_SQL.search(re.sub(r"'(?:[^']|'')*'", "''", sql)):   # words inside string literals don't count
        raise ValueError("Nur lesende Abfragen sind erlaubt.")
    return sql


def _with_limit(sql: str) -> str:
    return sql if re.search(r"(?i)\blimit\s+\d+", sql) else f"{sql} LIMIT {MAX_ROWS}"


def _json_field(text: str, name: str):
    text = (text or "").strip()
    if not text:
        return None
    try:
        value = json.loads(text)
    except ValueError as error:
        raise ValueError(f"{name}: kein gültiges JSON ({error.msg}, Zeile {error.lineno}).") from None
    if not isinstance(value, dict):
        raise ValueError(f"{name}: erwartet ein JSON-Objekt {{…}}.")
    if re.search(r'"\$(where|function|accumulator|out|merge)"', json.dumps(value)):
        raise ValueError(f"{name}: serverseitiger Code und Schreib-Stufen sind nicht erlaubt.")
    return value


def _ssl_context() -> ssl.SSLContext:
    return ssl.create_default_context(cafile=CA_FILE if os.path.exists(CA_FILE) else None)


def _error_text(raw: str) -> str:
    try:
        parsed = json.loads(raw)
    except ValueError:
        return raw
    if not isinstance(parsed, dict):
        return raw
    error = parsed.get("error")
    return parsed.get("message") or parsed.get("reason") or (error if isinstance(error, str) else json.dumps(error)[:ERROR_TEXT_LENGTH]) or raw


def _http(url: str, body=None, headers=None, user: str = "", password: str = "", timeout: float = HTTP_TIMEOUT_S) -> tuple[int, bytes]:
    if not re.match(r"(?i)^https?://[^\s/]+", url or ""):
        raise ValueError("Adresse muss mit http:// oder https:// beginnen.")
    headers = dict(headers or {})
    if user or password:
        headers["Authorization"] = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
    if isinstance(body, (dict, list)):
        body = json.dumps(body).encode()
        headers.setdefault("Content-Type", "application/json")
    elif isinstance(body, str):
        body = body.encode()
    request = urllib.request.Request(url, data=body, headers=headers, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=_ssl_context() if url.lower().startswith("https") else None) as response:
            return response.status, response.read(MAX_RESPONSE_BYTES)
    except urllib.error.HTTPError as error:
        with error:
            text = _error_text(error.read(2000).decode(errors="replace"))
        if error.code in (401, 403):
            raise ValueError(f"Kein Zugriff ({error.code}) – Benutzer, Passwort bzw. Token prüfen. {text[:200]}") from None
        raise ValueError(f"Fehler {error.code}: {text[:ERROR_TEXT_LENGTH]}") from None
    except urllib.error.URLError as error:
        raise ValueError(f"Nicht erreichbar: {error.reason}") from None


def _driver(module: str, package: str):
    try:
        return __import__(module)
    except ImportError:
        raise ValueError(f"Treiber fehlt (im Docker-Image enthalten, sonst: pip install {package}).") from None


# ---------------------------------------------------------------- readers per family
def _postgres(kind: dict, form: dict) -> list[dict]:
    psycopg = _driver("psycopg", "psycopg[binary]")
    sql = _with_limit(read_only(form.get("query")))
    with psycopg.connect(host=form["host"], port=form["port"] or kind["port"], dbname=form["database"] or None, user=form["user"] or None,
                         password=form["password"] or None, connect_timeout=CONNECT_TIMEOUT_S, sslmode="require" if form["ssl"] else "prefer",
                         autocommit=True) as connection:
        try:
            connection.execute(f"SET statement_timeout = '{QUERY_TIMEOUT_S}s'")
        except psycopg.Error:
            pass   # not supported everywhere (e.g. some Redshift setups) – the read-only transaction still applies
        connection.autocommit = False
        connection.read_only = True   # BEGIN READ ONLY – also on Redshift/CockroachDB
        with connection.cursor() as cursor:
            cursor.execute(sql)
            names = [column.name for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchmany(MAX_ROWS)]


def _mysql(kind: dict, form: dict) -> list[dict]:
    pymysql = _driver("pymysql", "pymysql")
    import pymysql.cursors
    sql = _with_limit(read_only(form.get("query")))
    extra = {"ssl": {"ca": CA_FILE} if os.path.exists(CA_FILE) else {"check_hostname": False}} if form["ssl"] else {}
    connection = pymysql.connect(host=form["host"], port=form["port"] or kind["port"], database=form["database"] or None, user=form["user"] or None,
                                 password=form["password"] or "", connect_timeout=CONNECT_TIMEOUT_S, read_timeout=QUERY_TIMEOUT_S,
                                 cursorclass=pymysql.cursors.DictCursor, **extra)
    try:
        with connection.cursor() as cursor:
            try:
                cursor.execute("START TRANSACTION READ ONLY")
            except pymysql.Error:
                pass   # older servers without read-only transactions – the statement check above still applies
            cursor.execute(sql)
            return list(cursor.fetchmany(MAX_ROWS))
    finally:
        connection.close()


def _mssql(kind: dict, form: dict) -> list[dict]:
    pymssql = _driver("pymssql", "pymssql")
    sql = read_only(form.get("query"))
    connection = pymssql.connect(server=form["host"], port=str(form["port"] or kind["port"]), user=form["user"], password=form["password"],
                                 database=form["database"] or "", login_timeout=CONNECT_TIMEOUT_S, timeout=QUERY_TIMEOUT_S, as_dict=True)
    try:
        cursor = connection.cursor()
        cursor.execute(sql)
        return list(cursor.fetchmany(MAX_ROWS))
    finally:
        connection.close()


def _oracle(kind: dict, form: dict) -> list[dict]:
    oracledb = _driver("oracledb", "oracledb")
    sql = read_only(form.get("query"))
    connection = oracledb.connect(user=form["user"], password=form["password"], dsn=f"{form['host']}:{form['port'] or kind['port']}/{form['database']}",
                                  tcp_connect_timeout=CONNECT_TIMEOUT_S)
    try:
        connection.call_timeout = QUERY_TIMEOUT_S * 1000
        cursor = connection.cursor()
        cursor.execute("SET TRANSACTION READ ONLY")
        cursor.execute(sql)
        names = [column[0] for column in cursor.description]
        return [dict(zip(names, [cell.read() if hasattr(cell, "read") else cell for cell in row])) for row in cursor.fetchmany(MAX_ROWS)]
    finally:
        connection.close()


def _clickhouse(kind: dict, form: dict) -> list[dict]:
    sql = _with_limit(read_only(form.get("query")))
    port = form["port"] or (8443 if form["ssl"] else kind["port"])
    url = f"{'https' if form['ssl'] else 'http'}://{form['host']}:{port}/?" + urllib.parse.urlencode(
        {"database": form["database"] or "default", "readonly": 1, "max_result_rows": MAX_ROWS, "result_overflow_mode": "break",
         "max_execution_time": QUERY_TIMEOUT_S})
    headers = {"X-ClickHouse-User": form["user"] or "default", "X-ClickHouse-Key": form["password"] or ""}
    _, raw = _http(url, sql + " FORMAT JSONEachRow", headers)
    return [json.loads(line) for line in raw.decode().splitlines() if line.strip()]


def _mongodb(kind: dict, form: dict) -> list[dict]:
    pymongo = _driver("pymongo", "pymongo")
    query = _json_field(form.get("query"), "Filter") or {}
    if not form["collection"]:
        raise ValueError("Bitte die Collection angeben.")
    options = {"serverSelectionTimeoutMS": CONNECT_TIMEOUT_S * 1000, "connectTimeoutMS": CONNECT_TIMEOUT_S * 1000, "socketTimeoutMS": QUERY_TIMEOUT_S * 1000}
    if form["uri"]:
        if not re.match(r"^mongodb(\+srv)?://", form["uri"]):
            raise ValueError("Die URI beginnt mit mongodb:// oder mongodb+srv://.")
        client = pymongo.MongoClient(form["uri"], **options)
    else:
        client = pymongo.MongoClient(host=form["host"], port=form["port"] or kind["port"], username=form["user"] or None,
                                     password=form["password"] or None, tls=bool(form["ssl"]), **options)
    try:
        database = client[form["database"]] if form["database"] else client.get_default_database()
        return list(database[form["collection"]].find(query, limit=MAX_ROWS, max_time_ms=QUERY_TIMEOUT_S * 1000))
    except pymongo.errors.ConfigurationError as error:
        raise ValueError(f"MongoDB: {error} – Datenbank angeben.") from None
    except pymongo.errors.PyMongoError as error:
        raise ValueError(f"MongoDB: {str(error)[:ERROR_TEXT_LENGTH]}") from None
    finally:
        client.close()


def _elastic(kind: dict, form: dict) -> list[dict]:
    if not re.fullmatch(r"[\w.*,-]+", form["collection"] or ""):
        raise ValueError("Bitte einen Index angeben (Buchstaben, Ziffern, . _ - * ,).")
    query = _json_field(form.get("query"), "Query") or {"match_all": {}}
    headers = {"Authorization": "ApiKey " + form["token"]} if form.get("token") else {}
    _, raw = _http(f"{form['url'].rstrip('/')}/{form['collection']}/_search", {"size": min(MAX_ROWS, 10000), "query": query, "timeout": f"{QUERY_TIMEOUT_S}s"},
                   headers, "" if form.get("token") else form["user"], "" if form.get("token") else form["password"])
    return [{"_id": hit.get("_id"), **(hit.get("_source") or {})} for hit in json.loads(raw).get("hits", {}).get("hits", [])]


def _couchdb(kind: dict, form: dict) -> list[dict]:
    if not re.fullmatch(r"[a-z][a-z0-9_$()+/-]*", form["database"] or ""):
        raise ValueError("Bitte den Namen der Datenbank angeben.")
    selector = _json_field(form.get("query"), "Selector") or {"_id": {"$gt": None}}
    _, raw = _http(f"{form['url'].rstrip('/')}/{urllib.parse.quote(form['database'], safe='')}/_find", {"selector": selector, "limit": MAX_ROWS},
                   user=form["user"], password=form["password"])
    return [{key: value for key, value in document.items() if key != "_rev"} for document in json.loads(raw).get("docs", [])]


def _neo4j(kind: dict, form: dict) -> list[dict]:
    cypher = (form.get("query") or "").strip().rstrip(";")
    if not cypher:
        raise ValueError("Bitte eine Cypher-Abfrage eintragen.")
    if ";" in cypher or FORBIDDEN_CYPHER.search(re.sub(r"'[^']*'|\"[^\"]*\"", "''", cypher)):
        raise ValueError("Nur eine einzelne lesende Abfrage (MATCH … RETURN …) ist erlaubt.")
    if not re.search(r"(?i)\blimit\s+\d+", cypher):
        cypher += f" LIMIT {MAX_ROWS}"
    database = form["database"] or "neo4j"
    if not re.fullmatch(r"[\w.-]+", database):
        raise ValueError("Ungültiger Datenbankname.")
    _, raw = _http(f"{form['url'].rstrip('/')}/db/{database}/tx/commit", {"statements": [{"statement": cypher}]},
                   {"access-mode": "READ", "Accept": "application/json"}, form["user"], form["password"])
    response = json.loads(raw)
    if response.get("errors"):
        raise ValueError("Neo4j: " + response["errors"][0].get("message", "Fehler")[:ERROR_TEXT_LENGTH])
    if not response.get("results"):
        return []
    result = response["results"][0]
    return [dict(zip(result["columns"], item["row"])) for item in result.get("data", [])]


def _snowflake(kind: dict, form: dict) -> list[dict]:
    account = (form.get("account") or "").strip().lower().replace(".snowflakecomputing.com", "").removeprefix("https://")
    if not re.fullmatch(r"[a-z0-9._-]+", account):
        raise ValueError("Bitte die Account-Kennung angeben (z. B. abc12345.eu-central-1 oder orgname-kontoname).")
    if not form.get("token"):
        raise ValueError("Bitte ein Programmatic Access Token eintragen.")
    sql = _with_limit(read_only(form.get("query")))
    base = f"https://{account}.snowflakecomputing.com"
    headers = {"Authorization": "Bearer " + form["token"].strip(), "X-Snowflake-Authorization-Token-Type": "PROGRAMMATIC_ACCESS_TOKEN",
               "Accept": "application/json", "User-Agent": "modellvergleich/1.0"}
    context = {api_key: form[field].strip().upper() for api_key, field in (("warehouse", "warehouse"), ("database", "database"),
                                                                          ("schema", "schema"), ("role", "role")) if form.get(field)}
    status, raw = _http(f"{base}/api/v2/statements?requestId={uuid.uuid4()}", {"statement": sql, "timeout": QUERY_TIMEOUT_S, **context}, headers)
    response = json.loads(raw)
    deadline = time.time() + SNOWFLAKE_WAIT_S
    while status == 202 and time.time() < deadline:   # still running – ask again
        time.sleep(1)
        status, raw = _http(base + response["statementStatusUrl"], None, headers)
        response = json.loads(raw)
    if status == 202:
        raise ValueError("Snowflake: Abfrage dauerte länger als 40 Sekunden.")
    names = [column["name"] for column in response["resultSetMetaData"]["rowType"]]
    rows = list(response.get("data") or [])
    partitions = response["resultSetMetaData"].get("partitionInfo") or []
    for number in range(1, len(partitions)):
        if len(rows) >= MAX_ROWS:
            break
        _, raw = _http(f"{base}/api/v2/statements/{response['statementHandle']}?partition={number}", None, headers)
        rows += json.loads(raw).get("data") or []
    return [dict(zip(names, row)) for row in rows[:MAX_ROWS]]


READERS: dict[str, Callable[[dict, dict], list[dict]]] = {
    "postgres": _postgres, "mysql": _mysql, "mssql": _mssql, "oracle": _oracle, "clickhouse": _clickhouse, "mongodb": _mongodb,
    "elastic": _elastic, "couchdb": _couchdb, "neo4j": _neo4j, "snowflake": _snowflake}
LEGACY_FIELDS = {"art": "kind", "datenbank": "database", "nutzer": "user", "passwort": "password", "abfrage": "query",
                 "sammlung": "collection", "rolle": "role"}   # field names sent by older clients
TEXT_FIELDS = ("host", "database", "user", "password", "query", "uri", "url", "account", "token", "warehouse", "schema", "role", "collection")


def read(request_data: dict) -> list[dict]:
    """Form input → rows. Raises ValueError with an understandable message."""
    request_data = {LEGACY_FIELDS.get(key, key): value for key, value in request_data.items()}
    kind = KIND_BY_ID.get(str(request_data.get("kind") or ""))
    if not kind or kind["family"] not in READERS:
        raise ValueError("Unbekannte Datenbank.")
    form = {key: str(request_data.get(key) or "") if key == "password" else str(request_data.get(key) or "").strip() for key in TEXT_FIELDS}
    form["port"] = int(request_data.get("port") or 0) or None
    form["ssl"] = bool(request_data.get("ssl"))
    if "host" in kind["fields"] and not form["host"] and not form["uri"]:
        raise ValueError("Bitte den Server angeben.")
    if "url" in kind["fields"] and not form["url"]:
        raise ValueError("Bitte die Adresse angeben.")
    try:
        return _rows(READERS[kind["family"]](kind, form))
    except ValueError:
        raise
    except Exception as error:   # driver errors (login, network, SQL) of any type: pass on briefly and without credentials
        text = str(error).replace(form["password"], "***") if form["password"] else str(error)
        raise ValueError(f"{kind['name']}: {text.strip()[:400]}") from None
