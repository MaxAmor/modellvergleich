"""Datenbanken als Datenquelle: nur lesend, höchstens MAX_ZEILEN Zeilen, der Zugang wird nicht gespeichert.

SQL über Treiber (PostgreSQL-Familie, MySQL-Familie, SQL Server, Oracle), MongoDB über pymongo,
alles mit HTTP-Schnittstelle (ClickHouse, Elasticsearch/OpenSearch, CouchDB, Neo4j, Snowflake) nur mit der Standardbibliothek.
Die Oberfläche baut ihr Formular aus ARTEN – neue Datenbanken brauchen nur einen Eintrag hier und eine Lesefunktion.
"""
import base64
import datetime as dt
import decimal
import json
import os
import re
import ssl as ssl_mod
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

MAX_ZEILEN = 5000
CA = "/etc/ssl/certs/ca-certificates.crt"

SQL_FELDER = ["host", "port", "datenbank", "nutzer", "passwort", "ssl", "abfrage"]
# Jede Art: id, Name, Gruppe (Abschnitt im Auswahlfeld), Familie (Lesefunktion), Standard-Port, Felder, Beschriftungen, Platzhalter, Hinweis
ARTEN = [
    # PostgreSQL und alles, was dasselbe Protokoll spricht
    {"id": "postgres", "name": "PostgreSQL", "gruppe": "SQL", "familie": "postgres", "port": 5432, "felder": SQL_FELDER},
    {"id": "supabase", "name": "Supabase", "gruppe": "SQL", "familie": "postgres", "port": 5432, "felder": SQL_FELDER, "ssl": True,
     "hinweis": "Server und Zugang unter Project Settings → Database (Connection string)."},
    {"id": "neon", "name": "Neon", "gruppe": "SQL", "familie": "postgres", "port": 5432, "felder": SQL_FELDER, "ssl": True},
    {"id": "cockroach", "name": "CockroachDB", "gruppe": "SQL", "familie": "postgres", "port": 26257, "felder": SQL_FELDER},
    {"id": "timescale", "name": "TimescaleDB", "gruppe": "SQL", "familie": "postgres", "port": 5432, "felder": SQL_FELDER},
    {"id": "yugabyte", "name": "YugabyteDB", "gruppe": "SQL", "familie": "postgres", "port": 5433, "felder": SQL_FELDER},
    {"id": "redshift", "name": "Amazon Redshift", "gruppe": "SQL", "familie": "postgres", "port": 5439, "felder": SQL_FELDER, "ssl": True},
    # MySQL-Protokoll
    {"id": "mysql", "name": "MySQL", "gruppe": "SQL", "familie": "mysql", "port": 3306, "felder": SQL_FELDER},
    {"id": "mariadb", "name": "MariaDB", "gruppe": "SQL", "familie": "mysql", "port": 3306, "felder": SQL_FELDER},
    {"id": "tidb", "name": "TiDB", "gruppe": "SQL", "familie": "mysql", "port": 4000, "felder": SQL_FELDER},
    {"id": "planetscale", "name": "PlanetScale", "gruppe": "SQL", "familie": "mysql", "port": 3306, "felder": SQL_FELDER, "ssl": True},
    {"id": "singlestore", "name": "SingleStore", "gruppe": "SQL", "familie": "mysql", "port": 3306, "felder": SQL_FELDER},
    # weitere SQL-Datenbanken
    {"id": "mssql", "name": "Microsoft SQL Server / Azure SQL", "gruppe": "SQL", "familie": "mssql", "port": 1433, "felder": SQL_FELDER[:5] + ["abfrage"],
     "platzhalter": {"abfrage": "SELECT TOP 500 frage, antwort, thema FROM quiz"}},
    {"id": "oracle", "name": "Oracle", "gruppe": "SQL", "familie": "oracle", "port": 1521, "felder": SQL_FELDER[:5] + ["abfrage"],
     "beschriftung": {"datenbank": "Service-Name"}, "platzhalter": {"datenbank": "FREEPDB1", "abfrage": "SELECT frage, antwort, thema FROM quiz"}},
    {"id": "clickhouse", "name": "ClickHouse", "gruppe": "SQL", "familie": "clickhouse", "port": 8123, "felder": SQL_FELDER,
     "hinweis": "HTTP-Schnittstelle (8123, mit SSL meist 8443)."},
    {"id": "sqlite", "name": "SQLite-Datei", "gruppe": "SQL", "familie": "datei", "felder": [],
     "hinweis": "SQLite ist eine Datei – zieh sie einfach links ins Feld „Dateien hierher ziehen“."},
    # Cloud-Data-Warehouse
    {"id": "snowflake", "name": "Snowflake", "gruppe": "Cloud", "familie": "snowflake",
     "felder": ["account", "token", "warehouse", "datenbank", "schema", "rolle", "abfrage"],
     "hinweis": "Anmeldung mit einem Programmatic Access Token (Snowsight → Profil → Settings → Authentication). "
                "Account-Kennung wie in der Adresse: <kennung>.snowflakecomputing.com."},
    # NoSQL
    {"id": "mongodb", "name": "MongoDB / Atlas", "gruppe": "NoSQL", "familie": "mongodb", "port": 27017,
     "felder": ["uri", "host", "port", "nutzer", "passwort", "ssl", "datenbank", "sammlung", "abfrage"],
     "beschriftung": {"sammlung": "Collection", "abfrage": "Filter (JSON, optional)"}, "platzhalter": {"abfrage": '{"fach": "Mathe"}'},
     "hinweis": "Für Atlas reicht die Verbindungs-URI (mongodb+srv://…) – Server und Port bleiben dann leer."},
    {"id": "elasticsearch", "name": "Elasticsearch", "gruppe": "NoSQL", "familie": "elastic", "felder": ["url", "nutzer", "passwort", "token", "sammlung", "abfrage"],
     "beschriftung": {"sammlung": "Index", "token": "API-Key (statt Benutzer/Passwort)", "abfrage": "Query (JSON, optional)"},
     "platzhalter": {"url": "http://host.docker.internal:9200", "abfrage": '{"match": {"fach": "Mathe"}}'}},
    {"id": "opensearch", "name": "OpenSearch", "gruppe": "NoSQL", "familie": "elastic", "felder": ["url", "nutzer", "passwort", "sammlung", "abfrage"],
     "beschriftung": {"sammlung": "Index", "abfrage": "Query (JSON, optional)"},
     "platzhalter": {"url": "https://host.docker.internal:9200", "abfrage": '{"match": {"fach": "Mathe"}}'}},
    {"id": "couchdb", "name": "CouchDB", "gruppe": "NoSQL", "familie": "couchdb", "felder": ["url", "nutzer", "passwort", "datenbank", "abfrage"],
     "beschriftung": {"abfrage": "Selector (JSON, optional)"}, "platzhalter": {"url": "http://host.docker.internal:5984", "abfrage": '{"fach": "Mathe"}'}},
    {"id": "neo4j", "name": "Neo4j", "gruppe": "NoSQL", "familie": "neo4j", "felder": ["url", "nutzer", "passwort", "datenbank", "abfrage"],
     "beschriftung": {"abfrage": "Cypher-Abfrage (nur lesend)"},
     "platzhalter": {"url": "http://host.docker.internal:7474", "datenbank": "neo4j", "abfrage": "MATCH (f:Frage) RETURN f.frage AS frage, f.antwort AS antwort"}},
]
ART = {a["id"]: a for a in ARTEN}


def oeffentlich() -> list[dict]:
    return ARTEN


# ---------------------------------------------------------------- Hilfen
def _sauber(v):
    """Werte aus Treibern in JSON-taugliche Form (Zahlen, Text, Datum als ISO, verschachtelt als JSON-Text)."""
    if v is None or isinstance(v, (str, bool, int, float)):
        return v
    if isinstance(v, decimal.Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, (bytes, bytearray, memoryview)):
        return bytes(v).decode(errors="replace")
    if isinstance(v, (dt.datetime, dt.date, dt.time)):
        return v.isoformat()
    if isinstance(v, (dict, list, tuple)):
        return json.dumps(v, ensure_ascii=False, default=str)
    return str(v)   # ObjectId, UUID, …


def _zeilen(liste) -> list[dict]:
    return [{str(k): _sauber(v) for k, v in z.items()} for z in liste[:MAX_ZEILEN]]


VERBOTEN_SQL = re.compile(r"(?i)\b(insert|update|delete|drop|alter|create|attach|detach|pragma|grant|revoke|truncate|copy|call|exec|execute|"
                          r"into|outfile|dumpfile|load_file|load_extension|dblink|pg_terminate_backend|pg_cancel_backend|pg_read_file|pg_ls_dir|lo_import|"
                          r"lo_export|sleep|benchmark|pg_sleep|waitfor|xp_\w+|sp_\w+|openrowset|opendatasource|bulk|undrop)\b")


def nur_lesen(sql: str) -> str:
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise ValueError("Bitte eine Abfrage eintragen.")
    if ";" in sql or not re.match(r"(?is)^(select|with)\b", sql):
        raise ValueError("Nur eine einzelne SELECT-Abfrage ist erlaubt.")
    if VERBOTEN_SQL.search(re.sub(r"'(?:[^']|'')*'", "''", sql)):   # Wörter in Text-Literalen zählen nicht
        raise ValueError("Nur lesende Abfragen sind erlaubt.")
    return sql


def _mit_limit(sql: str) -> str:
    return sql if re.search(r"(?i)\blimit\s+\d+", sql) else f"{sql} LIMIT {MAX_ZEILEN}"


def _json_feld(text: str, name: str):
    text = (text or "").strip()
    if not text:
        return None
    try:
        wert = json.loads(text)
    except ValueError as f:
        raise ValueError(f"{name}: kein gültiges JSON ({f.msg}, Zeile {f.lineno}).") from None
    if not isinstance(wert, dict):
        raise ValueError(f"{name}: erwartet ein JSON-Objekt {{…}}.")
    if re.search(r'"\$(where|function|accumulator|out|merge)"', json.dumps(wert)):
        raise ValueError(f"{name}: serverseitiger Code und Schreib-Stufen sind nicht erlaubt.")
    return wert


def _ssl_kontext():
    k = ssl_mod.create_default_context(cafile=CA if os.path.exists(CA) else None)
    return k


def _http(url: str, daten=None, kopf=None, nutzer="", passwort="", timeout=40):
    if not re.match(r"(?i)^https?://[^\s/]+", url or ""):
        raise ValueError("Adresse muss mit http:// oder https:// beginnen.")
    kopf = dict(kopf or {})
    if nutzer or passwort:
        kopf["Authorization"] = "Basic " + base64.b64encode(f"{nutzer}:{passwort}".encode()).decode()
    if isinstance(daten, (dict, list)):
        daten = json.dumps(daten).encode()
        kopf.setdefault("Content-Type", "application/json")
    elif isinstance(daten, str):
        daten = daten.encode()
    req = urllib.request.Request(url, data=daten, headers=kopf, method="POST" if daten is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_kontext() if url.lower().startswith("https") else None) as r:
            return r.status, r.read(50 * 1024 * 1024)
    except urllib.error.HTTPError as f:
        text = f.read(2000).decode(errors="replace")
        try:
            j = json.loads(text)
            text = j.get("message") or j.get("reason") or (j.get("error") if isinstance(j.get("error"), str) else json.dumps(j.get("error"))[:300]) or text
        except ValueError:
            pass
        if f.code in (401, 403):
            raise ValueError(f"Kein Zugriff ({f.code}) – Benutzer, Passwort bzw. Token prüfen. {text[:200]}") from None
        raise ValueError(f"Fehler {f.code}: {text[:300]}") from None
    except urllib.error.URLError as f:
        raise ValueError(f"Nicht erreichbar: {f.reason}") from None


def _treiber(modul: str, paket: str):
    try:
        return __import__(modul)
    except ImportError:
        raise ValueError(f"Treiber fehlt (im Docker-Image enthalten, sonst: pip install {paket}).") from None


# ---------------------------------------------------------------- Lesefunktionen je Familie
def _postgres(a, d):
    psycopg = _treiber("psycopg", "psycopg[binary]")
    sql = _mit_limit(nur_lesen(d.get("abfrage")))
    with psycopg.connect(host=d["host"], port=d["port"] or a["port"], dbname=d["datenbank"] or None, user=d["nutzer"] or None,
                         password=d["passwort"] or None, connect_timeout=10, sslmode="require" if d["ssl"] else "prefer", autocommit=True) as con:
        try:
            con.execute("SET statement_timeout = '30s'")
        except Exception:
            pass
        con.autocommit = False
        con.read_only = True   # BEGIN READ ONLY – auch auf Redshift/CockroachDB
        with con.cursor() as cur:
            cur.execute(sql)
            namen = [c.name for c in cur.description]
            return [dict(zip(namen, r)) for r in cur.fetchmany(MAX_ZEILEN)]


def _mysql(a, d):
    pymysql = _treiber("pymysql", "pymysql")
    import pymysql.cursors
    sql = _mit_limit(nur_lesen(d.get("abfrage")))
    extra = {"ssl": {"ca": CA} if os.path.exists(CA) else {"check_hostname": False}} if d["ssl"] else {}
    con = pymysql.connect(host=d["host"], port=d["port"] or a["port"], database=d["datenbank"] or None, user=d["nutzer"] or None,
                          password=d["passwort"] or "", connect_timeout=10, read_timeout=30, cursorclass=pymysql.cursors.DictCursor, **extra)
    try:
        with con.cursor() as cur:
            try:
                cur.execute("START TRANSACTION READ ONLY")
            except Exception:
                pass
            cur.execute(sql)
            return list(cur.fetchmany(MAX_ZEILEN))
    finally:
        con.close()


def _mssql(a, d):
    pymssql = _treiber("pymssql", "pymssql")
    sql = nur_lesen(d.get("abfrage"))
    con = pymssql.connect(server=d["host"], port=str(d["port"] or a["port"]), user=d["nutzer"], password=d["passwort"], database=d["datenbank"] or "",
                          login_timeout=10, timeout=30, as_dict=True)
    try:
        cur = con.cursor()
        cur.execute(sql)
        return list(cur.fetchmany(MAX_ZEILEN))
    finally:
        con.close()


def _oracle(a, d):
    oracledb = _treiber("oracledb", "oracledb")
    sql = nur_lesen(d.get("abfrage"))
    con = oracledb.connect(user=d["nutzer"], password=d["passwort"], dsn=f"{d['host']}:{d['port'] or a['port']}/{d['datenbank']}", tcp_connect_timeout=10)
    try:
        con.call_timeout = 30000
        cur = con.cursor()
        cur.execute("SET TRANSACTION READ ONLY")
        cur.execute(sql)
        namen = [c[0] for c in cur.description]
        return [dict(zip(namen, [x.read() if hasattr(x, "read") else x for x in r])) for r in cur.fetchmany(MAX_ZEILEN)]
    finally:
        con.close()


def _clickhouse(a, d):
    sql = _mit_limit(nur_lesen(d.get("abfrage")))
    url = f"{'https' if d['ssl'] else 'http'}://{d['host']}:{d['port'] or (8443 if d['ssl'] else a['port'])}/?" + urllib.parse.urlencode(
        {"database": d["datenbank"] or "default", "readonly": 1, "max_result_rows": MAX_ZEILEN, "result_overflow_mode": "break", "max_execution_time": 30})
    kopf = {"X-ClickHouse-User": d["nutzer"] or "default", "X-ClickHouse-Key": d["passwort"] or ""}
    _, roh = _http(url, sql + " FORMAT JSONEachRow", kopf)
    return [json.loads(z) for z in roh.decode().splitlines() if z.strip()]


def _mongodb(a, d):
    pymongo = _treiber("pymongo", "pymongo")
    filt = _json_feld(d.get("abfrage"), "Filter") or {}
    if not d["sammlung"]:
        raise ValueError("Bitte die Collection angeben.")
    opt = {"serverSelectionTimeoutMS": 10000, "connectTimeoutMS": 10000, "socketTimeoutMS": 30000}
    if d["uri"]:
        if not re.match(r"^mongodb(\+srv)?://", d["uri"]):
            raise ValueError("Die URI beginnt mit mongodb:// oder mongodb+srv://.")
        client = pymongo.MongoClient(d["uri"], **opt)
    else:
        client = pymongo.MongoClient(host=d["host"], port=d["port"] or a["port"], username=d["nutzer"] or None, password=d["passwort"] or None,
                                     tls=bool(d["ssl"]), **opt)
    try:
        db = client[d["datenbank"]] if d["datenbank"] else client.get_default_database()
        return list(db[d["sammlung"]].find(filt, limit=MAX_ZEILEN, max_time_ms=30000))
    except pymongo.errors.ConfigurationError as f:
        raise ValueError(f"MongoDB: {f} – Datenbank angeben.") from None
    except pymongo.errors.PyMongoError as f:
        raise ValueError(f"MongoDB: {str(f)[:300]}") from None
    finally:
        client.close()


def _elastic(a, d):
    if not re.fullmatch(r"[\w.*,-]+", d["sammlung"] or ""):
        raise ValueError("Bitte einen Index angeben (Buchstaben, Ziffern, . _ - * ,).")
    q = _json_feld(d.get("abfrage"), "Query") or {"match_all": {}}
    kopf = {"Authorization": "ApiKey " + d["token"]} if d.get("token") else {}
    _, roh = _http(f"{d['url'].rstrip('/')}/{d['sammlung']}/_search", {"size": min(MAX_ZEILEN, 10000), "query": q, "timeout": "30s"}, kopf,
                   "" if d.get("token") else d["nutzer"], "" if d.get("token") else d["passwort"])
    return [{"_id": h.get("_id"), **(h.get("_source") or {})} for h in json.loads(roh).get("hits", {}).get("hits", [])]


def _couchdb(a, d):
    if not re.fullmatch(r"[a-z][a-z0-9_$()+/-]*", d["datenbank"] or ""):
        raise ValueError("Bitte den Namen der Datenbank angeben.")
    sel = _json_feld(d.get("abfrage"), "Selector") or {"_id": {"$gt": None}}
    _, roh = _http(f"{d['url'].rstrip('/')}/{urllib.parse.quote(d['datenbank'], safe='')}/_find", {"selector": sel, "limit": MAX_ZEILEN},
                   nutzer=d["nutzer"], passwort=d["passwort"])
    return [{k: v for k, v in doc.items() if k != "_rev"} for doc in json.loads(roh).get("docs", [])]


CYPHER_SCHREIBEN = re.compile(r"(?i)\b(create|merge|delete|detach|set|remove|drop|load\s+csv|call|foreach|alter|grant|deny|revoke|start|stop|terminate)\b")


def _neo4j(a, d):
    cy = (d.get("abfrage") or "").strip().rstrip(";")
    if not cy:
        raise ValueError("Bitte eine Cypher-Abfrage eintragen.")
    if ";" in cy or CYPHER_SCHREIBEN.search(re.sub(r"'[^']*'|\"[^\"]*\"", "''", cy)):
        raise ValueError("Nur eine einzelne lesende Abfrage (MATCH … RETURN …) ist erlaubt.")
    if not re.search(r"(?i)\blimit\s+\d+", cy):
        cy += f" LIMIT {MAX_ZEILEN}"
    db = d["datenbank"] or "neo4j"
    if not re.fullmatch(r"[\w.-]+", db):
        raise ValueError("Ungültiger Datenbankname.")
    _, roh = _http(f"{d['url'].rstrip('/')}/db/{db}/tx/commit", {"statements": [{"statement": cy}]}, {"access-mode": "READ", "Accept": "application/json"},
                   d["nutzer"], d["passwort"])
    j = json.loads(roh)
    if j.get("errors"):
        raise ValueError("Neo4j: " + j["errors"][0].get("message", "Fehler")[:300])
    if not j.get("results"):
        return []
    r = j["results"][0]
    return [dict(zip(r["columns"], z["row"])) for z in r.get("data", [])]


def _snowflake(a, d):
    konto = (d.get("account") or "").strip().lower().replace(".snowflakecomputing.com", "").removeprefix("https://")
    if not re.fullmatch(r"[a-z0-9._-]+", konto):
        raise ValueError("Bitte die Account-Kennung angeben (z. B. abc12345.eu-central-1 oder orgname-kontoname).")
    if not d.get("token"):
        raise ValueError("Bitte ein Programmatic Access Token eintragen.")
    sql = _mit_limit(nur_lesen(d.get("abfrage")))
    basis = f"https://{konto}.snowflakecomputing.com"
    kopf = {"Authorization": "Bearer " + d["token"].strip(), "X-Snowflake-Authorization-Token-Type": "PROGRAMMATIC_ACCESS_TOKEN",
            "Accept": "application/json", "User-Agent": "modellvergleich/1.0"}
    koerper = {"statement": sql, "timeout": 30, **{k: d[f].strip().upper() for k, f in (("warehouse", "warehouse"), ("database", "datenbank"),
                                                                                       ("schema", "schema"), ("role", "rolle")) if d.get(f)}}
    status, roh = _http(f"{basis}/api/v2/statements?requestId={uuid.uuid4()}", koerper, kopf)
    j = json.loads(roh)
    ende = time.time() + 40
    while status == 202 and time.time() < ende:   # läuft noch – nachfragen
        time.sleep(1)
        status, roh = _http(basis + j["statementStatusUrl"], None, kopf)
        j = json.loads(roh)
    if status == 202:
        raise ValueError("Snowflake: Abfrage dauerte länger als 40 Sekunden.")
    namen = [c["name"] for c in j["resultSetMetaData"]["rowType"]]
    reihen = list(j.get("data") or [])
    teile = j["resultSetMetaData"].get("partitionInfo") or []
    for n in range(1, len(teile)):
        if len(reihen) >= MAX_ZEILEN:
            break
        _, roh = _http(f"{basis}/api/v2/statements/{j['statementHandle']}?partition={n}", None, kopf)
        reihen += json.loads(roh).get("data") or []
    return [dict(zip(namen, r)) for r in reihen[:MAX_ZEILEN]]


LESER = {"postgres": _postgres, "mysql": _mysql, "mssql": _mssql, "oracle": _oracle, "clickhouse": _clickhouse, "mongodb": _mongodb,
         "elastic": _elastic, "couchdb": _couchdb, "neo4j": _neo4j, "snowflake": _snowflake}
TEXTFELDER = ("host", "datenbank", "nutzer", "passwort", "abfrage", "uri", "url", "account", "token", "warehouse", "schema", "rolle", "sammlung")


def lesen(d: dict) -> list[dict]:
    """Eingaben aus dem Formular → Zeilen. Wirft ValueError mit verständlicher Meldung."""
    a = ART.get(str(d.get("art") or ""))
    if not a or a["familie"] not in LESER:
        raise ValueError("Unbekannte Datenbank.")
    e = {k: str(d.get(k) or "").strip() if k != "passwort" else str(d.get(k) or "") for k in TEXTFELDER}
    e["port"] = int(d.get("port") or 0) or None
    e["ssl"] = bool(d.get("ssl"))
    if "host" in a["felder"] and not e["host"] and not e["uri"]:
        raise ValueError("Bitte den Server angeben.")
    if "url" in a["felder"] and not e["url"]:
        raise ValueError("Bitte die Adresse angeben.")
    try:
        return _zeilen(LESER[a["familie"]](a, e))
    except ValueError:
        raise
    except Exception as f:   # Treiberfehler (Anmeldung, Netzwerk, SQL) knapp und ohne Zugangsdaten weitergeben
        text = str(f).replace(e["passwort"], "***") if e["passwort"] else str(f)
        raise ValueError(f"{a['name']}: {text.strip()[:400]}") from None

