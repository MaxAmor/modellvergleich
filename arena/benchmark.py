"""Arena: beliebig viele Modelle treten nacheinander auf einem Datensatz an – gleiche Prompts, Werkzeuge und Kennzahlen.

Datensätze: der mitgelieferte Demo-Datensatz (daten/) und eigene Uploads
(aufgaben.json + referenz.json pro Fach, optional Bilder) unter <Datenordner>/datensaetze/<id>/<fach>/.
Läuft als Hintergrund-Thread im Webserver. Ergebnisse: <Datenordner>/arena/<datensatz>/<modell>.json (setzt nach Abbruch fort).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import urllib.request
from datetime import datetime
from pathlib import Path

from arena import einstellungen, fragen as fr, innen, kern, ladepruefung
from arena.ladepruefung import ladefehler_grund
from arena.werkzeuge import pruefe

ORDNER = Path(os.environ.get("HERAUSFORDERER_DIR") or einstellungen.DATEN_DIR / "arena")
DATENSAETZE = einstellungen.DATEN_DIR / "datensaetze"
MODI = ("blind", "denken", "werkzeuge", "muster", "bild")
FRAGEN_MODI = ("antwort", "denken", "rechner")   # Fragen-Datensätze: direkt / mit Reasoning / mit Werkzeugen   # Nur Aufgabe · Mit Werkzeugen · Mit Musterlösung · Mit Bild (nur Aufgaben mit Abbildung)
GPU_URL = os.environ.get("GPU_STATUS_URL") or None   # optional: eigener GPU-Status-Dienst ({"jetzt": {"vram_gb": …}})

JOB: dict = {"laeuft": False}
_sperre = threading.Lock()
_stopp = threading.Event()


def slug(text: str) -> str:
    s = re.sub(r"[^\w.-]+", "_", text).strip("_.")[:80]
    s = s.encode("utf8")[:150].decode("utf8", "ignore").strip("_.")   # Dateinamen-Grenze in Bytes, nicht Zeichen
    if s.lower() in ("demo", "") or s.endswith(".neu"):
        s = (s or "x") + "_"
    return s


# ---------------------------------------------------------------- Datensätze
def datensaetze() -> list[dict]:
    aus = [{"id": "demo", "name": "Demo-Datensatz", "eigen": False, **_beschreibe(kern.DATEN)}]
    if DATENSAETZE.exists():
        for d in sorted(p for p in DATENSAETZE.iterdir() if p.is_dir() and not p.name.endswith(".neu")):
            meta = {}
            if (d / "datensatz.json").exists():
                try:
                    meta = json.loads((d / "datensatz.json").read_text(encoding="utf8"))
                except Exception:
                    pass
            aus.append({"id": d.name, "name": meta.get("name") or d.name, "eigen": True, **_beschreibe(d)})
    return aus


def typ_von(ordner: Path) -> str:
    return "fragen" if (ordner / "fragen.json").exists() else "bewertung"


def lade_fragen(ordner: Path) -> list[dict]:
    return json.loads((ordner / "fragen.json").read_text(encoding="utf8"))["fragen"]


_beschreibung_cache: dict = {}


def _beschreibe(ordner: Path) -> dict:
    """Zwischengespeichert nach Änderungszeit der Dateien – die Liste wird oft abgefragt."""
    try:
        stand = tuple(sorted((str(p), p.stat().st_mtime_ns) for p in ordner.rglob("*.json")))
    except OSError:
        stand = None
    tr = _beschreibung_cache.get(str(ordner))
    if stand and tr and tr[0] == stand:
        return tr[1]
    wert = _beschreibe_neu(ordner)
    if stand:
        _beschreibung_cache[str(ordner)] = (stand, wert)
    return wert


def _beschreibe_neu(ordner: Path) -> dict:
    if typ_von(ordner) == "fragen":
        try:
            f = lade_fragen(ordner)
        except Exception as fehler:
            return {"typ": "fragen", "faecher": [], "aufgaben": 0, "antworten": 0, "fehler": str(fehler)[:200]}
        themen = sorted({x["thema"] for x in f if x.get("thema")})
        return {"typ": "fragen", "faecher": themen or ["allgemein"], "aufgaben": len(f), "antworten": len(f),
                "wertungen": sorted({x["wertung"] for x in f}), "bilder": sum(1 for x in f if x.get("bild")),
                "frei": sum(1 for x in f if x.get("wertung") == "ki")}   # Fragen, die nur ein Prüfer sicher bewerten kann
    try:
        e = kern.lade_eintraege(ordner)
    except Exception as fehler:
        return {"faecher": [], "aufgaben": 0, "antworten": 0, "fehler": str(fehler)[:200]}
    return {"typ": "bewertung", "faecher": sorted({x["fach"] for x in e}), "aufgaben": len({x["aufgabe_id"] for x in e}), "antworten": len(e)}


def ordner_von(ds: str) -> Path:
    if ds == "demo":
        return kern.DATEN
    p = DATENSAETZE / slug(ds)
    if not p.is_dir():
        raise ValueError("unbekannter Datensatz")
    return p


def speichere_upload(name: str, dateien: list[dict]) -> dict:
    """dateien: [{"name": "aufgaben.json", "inhalt": {...}}, {"name": "referenz.json", ...}, {"name": "x.png", "bild": "<base64>"}, …].

    Je Fach eine aufgaben.json (Feld „aufgaben“) und eine referenz.json (Feld „loesungen“) mit derselben meta.fach_id.
    Bilder werden dem Fach zugeordnet, dessen Abbildungen sie nennen. Prüft, ob jede Aufgabe eine Lösung und jede Antwort eine Bewertung hat."""
    import base64
    aufg, ref, bilder, roh = {}, {}, {}, []
    for d in dateien:
        if d.get("text") is not None:          # allgemeine Daten: CSV / JSONL / JSON
            roh.append(d)
            continue
        if d.get("bild") is not None:
            n = Path(str(d.get("name") or "")).name
            if not re.fullmatch(r"[\w.-]+\.(png|jpe?g|webp|gif)", n, re.I):
                raise ValueError(f"{n}: nur PNG, JPG, WEBP oder GIF")
            try:
                bilder[n] = base64.b64decode(str(d["bild"]).split(",")[-1], validate=True)
            except Exception:
                raise ValueError(f"{n}: Bild nicht lesbar") from None
            if len(bilder[n]) > 4 * 1024 * 1024:
                raise ValueError(f"{n}: Bild größer als 4 MB")
            continue
        inhalt = d.get("inhalt")
        if not isinstance(inhalt, dict):
            raise ValueError(f"{d.get('name')}: kein JSON-Objekt")
        meta = inhalt.get("meta") or {}
        fach = slug(str(meta.get("fach_id") or meta.get("fach") or "fach").lower())
        if "aufgaben" in inhalt:
            aufg[fach] = inhalt
        elif "loesungen" in inhalt:
            ref[fach] = inhalt
        else:
            raise ValueError(f"{d.get('name')}: weder aufgaben.json (Feld „aufgaben“) noch referenz.json (Feld „loesungen“)")
    if roh and not aufg:
        return speichere_fragen(name, roh, bilder)
    if not aufg:
        raise ValueError("Keine aufgaben.json dabei")
    fehlt = [f for f in aufg if f not in ref]
    if fehlt:
        raise ValueError(f"Zu Fach „{fehlt[0]}“ fehlt die referenz.json (beide brauchen dieselbe meta.fach_id)")
    ziel = DATENSAETZE / slug(name)
    tmp = ziel.with_name(ziel.name + ".neu")
    shutil.rmtree(tmp, ignore_errors=True)
    for fach in aufg:
        (tmp / fach).mkdir(parents=True)
        (tmp / fach / "aufgaben.json").write_text(json.dumps(aufg[fach], ensure_ascii=False), encoding="utf8")
        (tmp / fach / "referenz.json").write_text(json.dumps(ref[fach], ensure_ascii=False), encoding="utf8")
        for a in aufg[fach].get("aufgaben", []):
            for abb in a.get("abbildungen") or []:
                datei = str(abb.get("datei") or "")
                n = Path(datei).name
                ziel_bild = (tmp / fach / datei).resolve()
                if n in bilder and re.fullmatch(r"[\w./-]+", datei) and ".." not in datei and not datei.startswith("/") \
                        and (tmp / fach).resolve() in ziel_bild.parents:
                    ziel_bild.parent.mkdir(parents=True, exist_ok=True)
                    ziel_bild.write_bytes(bilder[n])
    try:
        eintraege = kern.lade_eintraege(tmp)
        if not eintraege:
            raise ValueError("Keine Schülerantworten gefunden")
    except KeyError as fehler:
        shutil.rmtree(tmp, ignore_errors=True)
        raise ValueError(f"Fehlendes Feld oder fehlende Lösung/Bewertung: {fehler}") from None
    except Exception as fehler:
        shutil.rmtree(tmp, ignore_errors=True)
        raise ValueError(f"Datensatz nicht lesbar: {fehler}") from None
    (tmp / "datensatz.json").write_text(json.dumps({"name": name.strip()[:80]}, ensure_ascii=False), encoding="utf8")
    shutil.rmtree(ziel, ignore_errors=True)
    shutil.rmtree(ORDNER / ziel.name, ignore_errors=True)   # alte Ergebnisse passen nicht mehr
    tmp.replace(ziel)
    return {"id": ziel.name, "name": name, **_beschreibe(ziel)}


def speichere_fragen(name: str, roh: list[dict], bilder: dict) -> dict:
    """Allgemeiner Fragen-Datensatz aus CSV/JSONL/JSON (+ Bilder) → <Datenordner>/datensaetze/<id>/fragen.json"""
    alle = []
    for d in roh:
        try:
            zeilen = fr.lese(str(d.get("name") or ""), str(d["text"]))
        except Exception as fehler:
            raise ValueError(f"{d.get('name')}: nicht lesbar ({str(fehler)[:80]})") from None
        alle += fr.normalisiere(zeilen, d.get("name") or "")
    return speichere_fragen_liste(name, alle, bilder)


def speichere_fragen_liste(name: str, alle: list[dict], bilder: dict | None = None) -> dict:
    bilder = bilder or {}
    alle = alle[:5000]   # höchstens 5000 Fragen je Datensatz (wie beim Import)
    if not alle:
        raise ValueError("Keine Fragen erkannt. Nötig sind je Zeile eine Frage (z. B. Spalte „frage“ oder „question“) und eine Soll-Antwort (z. B. „antwort“ oder „answer“).")
    ziel = DATENSAETZE / slug(name)
    tmp = ziel.with_name(ziel.name + ".neu")
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "bilder").mkdir(parents=True)
    for f in alle:
        if f.get("bild"):
            n = Path(f["bild"]).name
            if n in bilder:
                (tmp / "bilder" / n).write_bytes(bilder[n])
                f["bild"] = f"bilder/{n}"
            else:
                f.pop("bild")
    (tmp / "fragen.json").write_text(json.dumps({"meta": {"name": name, "typ": "fragen"}, "fragen": alle}, ensure_ascii=False), encoding="utf8")
    (tmp / "datensatz.json").write_text(json.dumps({"name": name.strip()[:80]}, ensure_ascii=False), encoding="utf8")
    shutil.rmtree(ziel, ignore_errors=True)
    shutil.rmtree(ORDNER / ziel.name, ignore_errors=True)
    tmp.replace(ziel)
    return {"id": ziel.name, "name": name, **_beschreibe(ziel)}


PAPIERKORB = einstellungen.DATEN_DIR / "papierkorb"


def loesche_eintraege(ds: str, ids: list) -> dict:
    """Einzelne Fragen bzw. Aufgaben (samt ihren Antworten) entfernen. Der alte Stand wird gesichert (Rückgängig)."""
    import uuid
    if ds == "demo":
        raise ValueError("Der Demo-Datensatz bleibt unverändert.")
    if JOB.get("laeuft") and ds in (JOB.get("datensaetze") or [JOB.get("datensatz")]):
        raise RuntimeError("Gerade läuft ein Benchmark auf diesem Datensatz – erst danach lassen sich Einträge löschen.")
    ordner, weg = ordner_von(ds), {str(i) for i in ids}
    if not weg:
        raise ValueError("Nichts ausgewählt.")
    # alte Sicherungen (älter als ein Tag) aufräumen, dann aktuellen Stand sichern
    for alt in PAPIERKORB.glob("*/*"):
        if time.time() - alt.stat().st_mtime > 86400:
            shutil.rmtree(alt, ignore_errors=True)
    token = uuid.uuid4().hex[:16]
    sicher = PAPIERKORB / slug(ds) / token
    for q in ordner.rglob("*.json"):
        z = sicher / q.relative_to(ordner)
        z.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(q, z)
    def schreibe(pfad: Path, daten):
        tmp = pfad.with_suffix(".tmp")
        tmp.write_text(json.dumps(daten, ensure_ascii=False), encoding="utf8")
        tmp.replace(pfad)
    if typ_von(ordner) == "fragen":
        d = json.loads((ordner / "fragen.json").read_text(encoding="utf8"))
        rest = [f for f in d["fragen"] if str(f["id"]) not in weg]
        if not rest:
            shutil.rmtree(sicher, ignore_errors=True)
            raise ValueError("Alle Fragen ausgewählt – dann bitte den ganzen Datensatz entfernen.")
        n = len(d["fragen"]) - len(rest)
        d["fragen"] = rest
        schreibe(ordner / "fragen.json", d)
    else:
        faecher = [p for p in ordner.iterdir() if (p / "aufgaben.json").exists()]
        gesamt = n = 0
        neu = []
        for fo in faecher:
            a = json.loads((fo / "aufgaben.json").read_text(encoding="utf8"))
            r = json.loads((fo / "referenz.json").read_text(encoding="utf8"))
            vorher = len(a["aufgaben"])
            a["aufgaben"] = [x for x in a["aufgaben"] if str(x["id"]) not in weg]
            r["loesungen"] = [x for x in r["loesungen"] if str(x["id"]) not in weg]
            n += vorher - len(a["aufgaben"])
            gesamt += len(a["aufgaben"])
            neu.append((fo, a, r))
        if not gesamt:
            shutil.rmtree(sicher, ignore_errors=True)
            raise ValueError("Alle Aufgaben ausgewählt – dann bitte den ganzen Datensatz entfernen.")
        for fo, a, r in neu:
            schreibe(fo / "aufgaben.json", a)
            schreibe(fo / "referenz.json", r)
    return {"token": token, "geloescht": n, **_beschreibe(ordner)}


def stelle_wieder_her(ds: str, token: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{16}", token or ""):
        raise ValueError("ungültige Sicherung")
    ordner, sicher = ordner_von(ds), PAPIERKORB / slug(ds) / token
    if not sicher.is_dir():
        raise ValueError("Die Sicherung gibt es nicht mehr.")
    for q in sicher.rglob("*.json"):
        z = ordner / q.relative_to(sicher)
        z.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(q, z)
    shutil.rmtree(sicher, ignore_errors=True)
    return _beschreibe(ordner)


def loesche_datensatz(ds: str):
    if ds == "demo":
        raise ValueError("Der Demo-Datensatz bleibt.")
    shutil.rmtree(ordner_von(ds))
    shutil.rmtree(ORDNER / slug(ds), ignore_errors=True)


# ---------------------------------------------------------------- Lauf
def datei(ds: str, tag: str) -> Path:
    return ORDNER / slug(ds) / (slug(tag) + ".json")


def _vram_belegt() -> float | None:
    """Belegter Grafikspeicher laut GPU-Server bzw. nvidia-smi (genauer als Ollama), sonst None."""
    url = einstellungen.get("gpu_status_url") or GPU_URL
    if url:
        try:
            with urllib.request.urlopen(url, timeout=3) as r:
                return json.load(r)["jetzt"]["vram_gb"]
        except Exception:
            return None
    from arena import gpu_status as g
    m = g.messe() if g.verfuegbar() else None
    return m["vram_gb"] if m else None


def _vram_modell(tag: str) -> float | None:
    """Ohne GPU-Dienst: Grafikspeicher des Modells laut Ollama (/api/ps)."""
    try:
        for m in kern._get("/api/ps", timeout=3).get("models", []):
            if m.get("name") == tag or m.get("model") == tag:
                return round(m.get("size_vram", 0) / 1024**3, 2) or None
    except Exception:
        pass
    return None


class Ladefehler(Exception):
    """Ollama kann das Modell gar nicht laden (unbekannte Architektur, kein Sprachmodell …) – weitere Fragen sind sinnlos."""


def _ist_ladefehler_eintrag(r: dict) -> bool:
    """Kein echtes Ergebnis: Ladefehler oder Zeitüberschreitung – wird beim nächsten Lauf neu gerechnet und nicht gewertet."""
    if not r or r.get("gueltig"):
        return False
    text = str(r.get("antwort") or r.get("roh") or "")
    return ladepruefung.art(text) is not None or (text.startswith("FEHLER") and "timed out" in text)


def _alte_ladefehler_weg(d: dict, ids: set):
    """Vor einem neuen Versuch: alte Ladefehler-Einträge verwerfen, damit sie neu gerechnet werden (z. B. nach Ollama-Update).
    Der Fortschritt zählt sie nicht mehr als erledigt."""
    d.pop("ladefehler_ollama", None)
    if d.pop("ladefehler", None):
        d.pop("fertig", None)
    weg = 0
    for lauf in (d.get("laeufe") or {}).values():
        alt = [k for k, v in lauf.items() if _ist_ladefehler_eintrag(v)]
        if alt:
            d.pop("fertig", None)
        weg += sum(1 for k in alt if k in ids)
        for k in alt:
            del lauf[k]
    JOB["i"] = max(0, JOB.get("i", 0) - weg)


def _abgeschnitten_bei(r: dict, modus: str) -> tuple[str, int] | None:
    """(Art, Grenze), wenn die Antwort am Token-Limit abgeschnitten wurde. Ältere Einträge ohne gespeicherte Grenze:
    Fragen-Läufe vor dem 30.11. hatten 400 Token, danach 2048 (direkt) bzw. 8192 (Reasoning)."""
    if r.get("abgeschnitten"):
        art = r.get("grenze_art") or ("denken" if modus == "denken" and "antwort" in r else "antwort")
        return art, int(r.get("grenze") or (8192 if art == "denken" else 2048))
    if "grenze" not in r and modus != "denken" and r.get("tokens_aus") == 400 and not r.get("gueltig") and "antwort" in r:
        return "antwort", 400   # nur alte Einträge ohne gespeicherte Grenze – neue speichern sie immer
    return None


def _abgeschnittene_weg(d: dict, ids: set, modi) -> int:
    """Antworten, die an einer kleineren Token-Grenze abgeschnitten wurden als jetzt eingestellt: neu rechnen.
    Alle anderen sind von selbst fertig geworden und kämen (Temperatur 0, fester Seed) genauso wieder heraus."""
    weg = 0
    for modus in modi:
        lauf = (d.get("laeufe") or {}).get(modus) or {}
        alt = [k for k, v in lauf.items() if (a := _abgeschnitten_bei(v, modus)) and a[1] < kern.GRENZEN[a[0]]]
        for k in alt:
            del lauf[k]
        weg += sum(1 for k in alt if k in ids)
    if weg:
        d.pop("fertig", None)
        JOB["i"] = max(0, JOB.get("i", 0) - weg)
    return weg


def _pruefe_laden(fehler, folge: list) -> None:
    """Zwei Ladefehler hintereinander → Modell abbrechen."""
    if ladepruefung.art(fehler) is None:
        folge.clear()
        return
    folge.append(str(fehler))
    if len(folge) >= 2:
        raise Ladefehler(str(fehler))


def _live_start(tag: str):
    """Live-Werte für die Fortschrittsanzeige: was das aktuelle Modell gerade tut und wie es läuft."""
    threading.Thread(target=lambda: _versuche(innen.aufbau, tag), daemon=True).start()   # Aufbau für „Blick ins Modell“ vorladen
    JOB["live"] = {"modell": tag, "phase": "laedt", "n": 0, "richtig": 0, "tok": 0, "gen": 0.0, "sek": 0.0, "verlauf": [], "letzte": None}


def _versuche(f, *a):
    try:
        f(*a)
    except Exception:
        pass


def _live(r: dict, ok: bool | None, titel: str, extra: str = ""):
    """Nach jeder Antwort: letzte Antwort, Tempo, Trefferquote des Modells, Verlauf (letzte 40), Token des Laufs."""
    innen.wertung(ok, extra)
    lv = JOB.get("live") or {}
    tok, gen, sek = r.get("tokens_aus") or 0, r.get("gen_s") or 0, r.get("sekunden") or 0
    lv["phase"] = "antwortet"
    lv["n"] = lv.get("n", 0) + 1
    lv["richtig"] = lv.get("richtig", 0) + bool(ok)
    lv["tok"] = lv.get("tok", 0) + tok
    lv["gen"] = lv.get("gen", 0) + gen
    lv["sek"] = lv.get("sek", 0) + sek
    lv["verlauf"] = (lv.get("verlauf") or [])[-39:] + [None if ok is None else bool(ok)]
    lv["letzte"] = {"titel": " ".join(str(titel or "").split())[:140], "ok": ok, "gueltig": bool(r.get("gueltig")), "sek": round(sek, 1), "tok": tok,
                    "tok_s": round(tok / gen, 1) if tok and gen else None, "extra": extra}
    JOB["live"] = lv
    JOB["tok_lauf"] = JOB.get("tok_lauf", 0) + tok


def _speichere(ds: str, tag: str, d: dict):
    p = datei(ds, tag)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf8")
    tmp.replace(p)


def _lauf(ds: str, tag: str, modi: tuple, eintraege: list[dict]):
    p = datei(ds, tag)
    d = json.loads(p.read_text(encoding="utf8")) if p.exists() else {"modell": tag, "datensatz": ds, "laeufe": {}, "loesungen": {}}
    d["gestartet"] = d.get("gestartet") or datetime.now().isoformat(timespec="seconds")
    d.pop("fertig", None)   # gilt erst wieder, wenn auch die jetzt gewählten Modi komplett sind (sonst fehlt „unvollständig“)
    JOB.update(modell=tag, modus=None)
    _live_start(tag)
    kern.entlade_alle()
    time.sleep(2)
    grund = _vram_belegt()
    spitze = d.get("vram_gb") or 0.0
    soll = lambda m: sum(1 for e in eintraege if e.get("bild_dateien")) if m == "bild" else len(eintraege)
    ende_i = JOB["i"] - sum(len(set(d["laeufe"].get(m, {})) & {e["id"] for e in eintraege}) for m in modi) + sum(soll(m) for m in modi)
    _alte_ladefehler_weg(d, {e["id"] for e in eintraege})
    _abgeschnittene_weg(d, {e["id"] for e in eintraege}, modi)
    d.setdefault("grenzen", {}).update({m: dict(kern.GRENZEN) for m in modi})
    folge = []
    try:
        for modus in modi:
            if modus == "bild" and not kern.kann_bilder(tag):
                d.setdefault("hinweise", {})["bild"] = "Modell kann keine Bilder lesen"
                JOB["i"] += sum(1 for e in eintraege if e.get("bild_dateien"))
                continue
            if modus == "denken" and not kern.kann_denken(tag):
                d.setdefault("hinweise", {})["denken"] = "Modell hat keinen Reasoning-Modus"
                JOB["i"] += len(eintraege)
                continue
            lauf = d["laeufe"].setdefault(modus, {})
            JOB["modus"] = modus
            for e in (x for x in eintraege if modus != "bild" or x.get("bild_dateien")):
                if _stopp.is_set():
                    raise InterruptedError
                if e["id"] in lauf:
                    continue
                t = time.time()
                innen.LIVE["titel"] = e.get("aufgabe_text") or e.get("aufgabe") or e["id"]
                try:
                    if modus == "muster":
                        r = kern.bewerte_muster(tag, e)
                    elif modus == "blind":
                        r = kern.bewerte_blind(tag, e)
                    elif modus == "denken":
                        r = kern.bewerte_blind(tag, e, think=True)
                    elif modus == "bild":
                        r = kern.bewerte_blind(tag, e, bild=True)
                    else:
                        if e["aufgabe_id"] not in d["loesungen"]:
                            d["loesungen"][e["aufgabe_id"]] = kern.loesen(tag, e)
                        eig = d["loesungen"][e["aufgabe_id"]]
                        w = pruefe(e["fach"], e["aufgabentyp"], e["schuelerantwort"], eig, code_erlaubt=bool(einstellungen.get("eigener_code")))
                        r = kern.bewerte_blind(tag, e, eigene=eig, werkzeug=w)
                except innen.Abgebrochen:
                    raise InterruptedError   # angehalten mitten in der Antwort: nichts speichern, beim nächsten Lauf neu
                except Exception as fehler:
                    _pruefe_laden(fehler, folge)
                    if folge:
                        continue   # möglicher Ladefehler: nicht als Antwort werten, beim nächsten Lauf neu
                    r = {"gueltig": False, "roh": f"FEHLER: {fehler}", "sekunden": round(time.time() - t, 2)}
                folge.clear()
                lauf[e["id"]] = {k: r.get(k) for k in ("gueltig", "punkte", "note", "note_modell", "feedback", "tipp", "sekunden", "abbildung", "abgeschnitten", "grenze", "grenze_art", "tokens_aus", "tokens_ein", "gen_s", "denk_tokens") if (k != "abbildung" or r.get(k)) and (k not in ("grenze", "grenze_art") or k in r)}
                if not r.get("gueltig") and r.get("roh"):
                    lauf[e["id"]]["roh"] = str(r["roh"])[:300]   # Grund für „ungültig“ (Format, Fehler, Ladefehler) nachvollziehbar halten
                lauf[e["id"]]["lauf"] = JOB.get("lauf_id")   # zu welchem Durchlauf die Antwort gehört (Lauf-Historie)
                ref = (e.get("lehrkraft") or {}).get("note")
                _live(r, (r.get("note") == ref) if r.get("gueltig") and ref is not None else (False if not r.get("gueltig") else None),
                      e.get("aufgabe_text") or e.get("aufgabe") or e["id"], f"Note {r.get('note')} · Referenz {ref}" if r.get("gueltig") else "ungültige Antwort")
                JOB["i"] += 1
                jetzt = _vram_belegt()
                if grund is not None and jetzt is not None:
                    spitze = max(spitze, round(jetzt - grund, 2))
                elif (v := _vram_modell(tag)) is not None:
                    spitze = max(spitze, v)
                if JOB["i"] % 5 == 0:
                    d["vram_gb"] = spitze or None
                    _speichere(ds, tag, d)
        if folge:
            raise Ladefehler(folge[-1])
        if all(len(d["laeufe"].get(m, {})) >= soll(m) or (m == "bild" and d.get("hinweise", {}).get("bild")) for m in modi):
            d["fertig"] = datetime.now().isoformat(timespec="seconds")
    except Ladefehler as g:
        d["ladefehler"] = ladefehler_grund(str(g))
        d["ladefehler_ollama"] = ladepruefung.version()
        ladepruefung.merke(tag, str(g))   # auch im Modelle-Tab anzeigen
        JOB["i"] = max(JOB["i"], ende_i)   # restliche Antworten dieses Modells überspringen
    finally:
        d["vram_gb"] = spitze or d.get("vram_gb") or None
        _speichere(ds, tag, d)


def _lauf_fragen(ds: str, tag: str, liste: list[dict], ordner: Path, modi: tuple = ("antwort",)):
    p = datei(ds, tag)
    d = json.loads(p.read_text(encoding="utf8")) if p.exists() else {"modell": tag, "datensatz": ds, "laeufe": {}}
    d["gestartet"] = d.get("gestartet") or datetime.now().isoformat(timespec="seconds")
    d.pop("fertig", None)   # gilt erst wieder, wenn auch die jetzt gewählten Modi komplett sind (sonst fehlt „unvollständig“)
    JOB.update(modell=tag, modus=modi[0])
    _live_start(tag)
    kern.entlade_alle()
    time.sleep(2)
    vision = kern.kann_bilder(tag)
    spitze = d.get("vram_gb") or 0.0
    ids = {f["id"] for f in liste}
    ende_i = JOB["i"] - sum(len(set(d["laeufe"].get(m, {})) & ids) for m in modi) + len(liste) * len(modi)
    _alte_ladefehler_weg(d, ids)
    _abgeschnittene_weg(d, ids, modi)
    d.setdefault("grenzen", {}).update({m: dict(kern.GRENZEN) for m in modi})
    folge = []
    try:
        for modus in modi:
            if modus == "denken" and not kern.kann_denken(tag):
                d.setdefault("hinweise", {})["denken"] = "Modell hat keinen Reasoning-Modus"
                JOB["i"] += len(liste)
                continue
            lauf = d["laeufe"].setdefault(modus, {})
            JOB["modus"] = modus
            for f in liste:
                if _stopp.is_set():
                    raise InterruptedError
                if f["id"] in lauf:
                    continue
                bild = str(ordner / f["bild"]) if f.get("bild") and vision and kern._im_ordner(ordner, f["bild"]) else None
                try:
                    innen.LIVE["titel"] = f.get("frage") or f["id"]
                    r = fr.beantworte(tag, f, bild, think=(modus == "denken"), werkzeuge=(modus == "rechner"))
                except innen.Abgebrochen:
                    raise InterruptedError   # angehalten mitten in der Antwort: nichts speichern, beim nächsten Lauf neu
                except Exception as fehler:
                    _pruefe_laden(fehler, folge)
                    if folge:
                        continue   # möglicher Ladefehler: nicht als Antwort werten, beim nächsten Lauf neu
                    r = {"gueltig": False, "antwort": f"FEHLER: {fehler}", "richtig": False, "sekunden": 0}
                folge.clear()
                lauf[f["id"]] = {k: r.get(k) for k in ("gueltig", "antwort", "richtig", "wertung", "erklaerung", "geschaetzt", "sekunden", "rechnungen", "hinweis", "abgeschnitten", "grenze", "grenze_art", "tokens_aus", "tokens_ein", "gen_s", "denk_tokens") if k in r}
                lauf[f["id"]]["lauf"] = JOB.get("lauf_id")   # zu welchem Durchlauf die Antwort gehört (Lauf-Historie)
                _live(r, bool(r.get("richtig")), f.get("frage") or f["id"], ("Antwort: " + " ".join(str(r.get("antwort") or "").split())[:60]) if r.get("gueltig") else "ungültige Antwort")
                JOB["i"] += 1
                if (v := _vram_belegt()) is None:
                    v = _vram_modell(tag)
                if v:
                    spitze = max(spitze, v)
                if JOB["i"] % 5 == 0:
                    d["vram_gb"] = spitze or None
                    _speichere(ds, tag, d)
        if folge:
            raise Ladefehler(folge[-1])
        if all(len(set(d["laeufe"].get(m, {})) & ids) >= len(liste) or (d.get("hinweise") or {}).get(m) for m in modi):
            d["fertig"] = datetime.now().isoformat(timespec="seconds")
    except Ladefehler as g:
        d["ladefehler"] = ladefehler_grund(str(g))
        d["ladefehler_ollama"] = ladepruefung.version()
        ladepruefung.merke(tag, str(g))   # auch im Modelle-Tab anzeigen
        JOB["i"] = max(JOB["i"], ende_i)   # restliche Fragen dieses Modells überspringen
    finally:
        d["vram_gb"] = spitze or d.get("vram_gb") or None
        _speichere(ds, tag, d)


def _plan(ds: str, modelle: list[str], modi: list[str] | None):
    """Modi, Einträge, schon erledigte und gesamte Anzahl für einen Datensatz."""
    if typ_von(ordner_von(ds)) == "fragen":
        modi_t, eintraege = tuple(m for m in FRAGEN_MODI if m in (modi or ())) or ("antwort",), lade_fragen(ordner_von(ds))
    else:
        modi_t = tuple(m for m in MODI if m in (modi or MODI)) or MODI
        eintraege = kern.lade_eintraege(ordner_von(ds))
    alle_ids = {e["id"] for e in eintraege}
    ids = {m: ({e["id"] for e in eintraege if e.get("bild_dateien")} if m == "bild" else alle_ids) for m in modi_t}
    erledigt = 0   # bereits gerechnete Antworten zählen mit (Fortsetzen)
    for tag in modelle:
        p = datei(ds, tag)
        if p.exists():
            try:
                lauf = json.loads(p.read_text(encoding="utf8")).get("laeufe", {})
                erledigt += sum(len(set(lauf.get(m, {})) & ids[m]) for m in modi_t)   # nur Einträge, die es noch gibt
            except Exception:
                pass
    n = len(modelle) * sum(sum(1 for e in eintraege if e.get("bild_dateien")) if m == "bild" else len(eintraege) for m in modi_t)
    return modi_t, erledigt, n


def _lauf_alle(plaene: list, modelle: list[str]):
    """Alle gewählten Datensätze nacheinander, darin alle Modelle nacheinander."""
    innen.LIVE["aktiv"] = True   # Antworten gestreamt mit Token-Wahrscheinlichkeiten (Blick ins Modell)
    innen.LIVE["stopp"] = _stopp   # „Anhalten“ bricht auch eine laufende Antwort ab
    try:
        for k, (ds, modi_t) in enumerate(plaene):
            if _stopp.is_set():
                break
            JOB.update(datensatz=ds, ds_nr=k + 1, typ="fragen" if set(modi_t) <= set(FRAGEN_MODI) else "bewertung", modi=list(modi_t))
            if typ_von(ordner_von(ds)) == "fragen":
                liste = lade_fragen(ordner_von(ds))
                for n, tag in enumerate(modelle):
                    if _stopp.is_set():
                        break
                    JOB["nr"] = n + 1
                    _lauf_fragen(ds, tag, liste, ordner_von(ds), modi_t)
                continue
            eintraege = kern.lade_eintraege(ordner_von(ds))
            for n, tag in enumerate(modelle):
                if _stopp.is_set():
                    break
                JOB["nr"] = n + 1
                _lauf(ds, tag, modi_t, eintraege)
    except InterruptedError:
        pass
    except Exception as fehler:
        JOB["fehler"] = str(fehler)
    finally:
        # wie der Lauf endete – auch für Skripte, die auf das Ende warten (ein sofortiges Anhalten ist sonst kaum zu sehen)
        JOB["ende"] = "fehler" if JOB.get("fehler") else "angehalten" if _stopp.is_set() else "fertig"
        lauf_ende(JOB.get("lauf_id"), {"ende": JOB["ende"], "fehler": JOB.get("fehler"), "i": JOB.get("i"), "tok": JOB.get("tok_lauf")})
        JOB["laeuft"] = False
        _stopp.clear()
        kern.setze_grenzen(None)   # Grenzen gelten nur für diesen Lauf (Chat/Pipeline wieder mit Standardwerten)
        fr.MIT_PRUEFER = True
        innen.LIVE["aktiv"] = False


def verwerfe(ds: str, tag: str, modi: tuple):
    """Vorhandene Antworten dieser Modi löschen (für „komplett neu rechnen“); andere Modi bleiben."""
    p = datei(ds, tag)
    if not p.exists():
        return
    try:
        d = json.loads(p.read_text(encoding="utf8"))
    except Exception:
        p.unlink(missing_ok=True)
        return
    for m in modi:
        (d.get("laeufe") or {}).pop(m, None)
        (d.get("hinweise") or {}).pop(m, None)
    if "werkzeuge" in modi:
        d.pop("loesungen", None)
    for k in ("fertig", "gestartet", "ladefehler", "ladefehler_ollama", "vram_gb"):
        d.pop(k, None)
    if any(d.get("laeufe", {}).values()):
        _speichere(ds, tag, d)
    else:
        p.unlink(missing_ok=True)


def starte(ds, modelle: list[str], modi: list[str] | None = None, neu: bool = False, grenzen: dict | None = None, pruefer: bool | None = None) -> dict:
    """ds: ein Datensatz oder eine Liste von Datensätzen (laufen nacheinander). neu: vorhandene Ergebnisse vorher verwerfen.
    grenzen: Token-Grenzen je Antwort für diesen Lauf ({"antwort": n, "denken": m}), sonst Standard."""
    liste = [ds] if isinstance(ds, str) else list(dict.fromkeys(ds))
    if not liste:
        raise ValueError("Wähle mindestens einen Datensatz.")
    if neu:
        if JOB.get("laeuft"):
            raise RuntimeError(f"Es läuft schon ein Durchlauf ({JOB.get('modell')}).")
        for x in liste:
            modi_t = _plan(x, [], modi)[0]
            for tag in modelle:
                verwerfe(x, tag, modi_t)
    plaene, erledigt, n = [], 0, 0
    for x in liste:
        modi_t, e, m = _plan(x, modelle, modi)
        plaene.append((x, modi_t)); erledigt += e; n += m
    with _sperre:
        if JOB.get("laeuft"):
            raise RuntimeError(f"Es läuft schon ein Durchlauf ({JOB.get('modell')}).")
        _stopp.clear()
        g = kern.setze_grenzen(grenzen)
        fr.MIT_PRUEFER = pruefer is not False   # ohne Angabe wie bisher: mit Prüfer, falls ein Schlüssel da ist
        JOB.clear()
        JOB["grenzen"] = g
        JOB["pruefer"] = fr.MIT_PRUEFER
        JOB["lauf_id"] = lauf_neu({"datensaetze": liste, "modelle": list(modelle), "modi": sorted({m for _, mt in plaene for m in mt}),
                                   "grenzen": g, "pruefer": fr.MIT_PRUEFER, "neu": bool(neu), "n": n, "vorher": erledigt})
        JOB.update(laeuft=True, datensatz=liste[0], datensaetze=liste, ds_nr=1, modelle=list(modelle), modi=list(plaene[0][1]), nr=1, modell=modelle[0], modus=None,
                   i=erledigt, n=n, typ="fragen" if set(plaene[0][1]) <= set(FRAGEN_MODI) else "bewertung",
                   start=time.time(), start_i=erledigt, fehler=None)
        threading.Thread(target=_lauf_alle, args=(plaene, list(modelle)), daemon=True).start()
    return status()


# ---------------------------------------------------------------- Lauf-Historie
LAEUFE_DATEI = einstellungen.DATEN_DIR / "laeufe.json"
_laeufe_sperre = threading.Lock()


def _laeufe_lesen() -> list[dict]:
    try:
        return json.loads(LAEUFE_DATEI.read_text(encoding="utf8"))
    except Exception:
        return []


def _laeufe_schreiben(liste: list[dict]):
    LAEUFE_DATEI.parent.mkdir(parents=True, exist_ok=True)
    tmp = LAEUFE_DATEI.with_suffix(".tmp")
    tmp.write_text(json.dumps(liste[:300], ensure_ascii=False), encoding="utf8")
    tmp.replace(LAEUFE_DATEI)


def lauf_neu(info: dict) -> str:
    lid = datetime.now().strftime("%Y%m%d-%H%M%S")
    with _laeufe_sperre:
        liste = [x for x in _laeufe_lesen() if x.get("id") != lid]
        liste.insert(0, {"id": lid, "start": datetime.now().isoformat(timespec="seconds"), "ende": None, **info})
        _laeufe_schreiben(liste)
    return lid


def lauf_ende(lid: str | None, info: dict):
    if not lid:
        return
    with _laeufe_sperre:
        liste = _laeufe_lesen()
        for x in liste:
            if x.get("id") == lid:
                x.update(info, ende_zeit=datetime.now().isoformat(timespec="seconds"))
        _laeufe_schreiben(liste)


def laeufe() -> list[dict]:
    """Alle Durchläufe (neueste zuerst); der laufende mit aktuellem Stand."""
    liste = _laeufe_lesen()
    for x in liste:
        if JOB.get("laeuft") and x.get("id") == JOB.get("lauf_id"):
            x.update(ende="laeuft", i=JOB.get("i"), tok=JOB.get("tok_lauf"))
    return liste


def lauf_ergebnisse(lid: str) -> dict:
    """Ergebnisse nur aus den Antworten dieses Durchlaufs – je Datensatz und Modell, dieselben Kennzahlen wie die Rangliste."""
    info = next((x for x in laeufe() if x.get("id") == lid), None)
    if not info:
        raise ValueError("Lauf nicht gefunden")
    aus = []
    for ds in info.get("datensaetze") or []:
        try:
            fragen_ds = typ_von(ordner_von(ds)) == "fragen"
            liste = lade_fragen(ordner_von(ds)) if fragen_ds else kern.lade_eintraege(ordner_von(ds))
        except Exception:
            continue
        zeilen = []
        for tag in info.get("modelle") or []:
            p = datei(ds, tag)
            if not p.exists():
                continue
            try:
                d = json.loads(p.read_text(encoding="utf8"))
            except Exception:
                continue
            nur = {m: {k: v for k, v in (x or {}).items() if v.get("lauf") == lid} for m, x in (d.get("laeufe") or {}).items()}
            if not any(nur.values()):
                continue
            d2 = {**d, "laeufe": nur}
            zeilen.append({"modell": tag, "antworten": sum(len(x) for x in nur.values()),
                           "modi": auswerten_fragen(d2, liste) if fragen_ds else auswerten(d2, liste)})
        aus.append({"datensatz": ds, "typ": "fragen" if fragen_ds else "bewertung", "zeilen": zeilen})
    return {"lauf": info, "datensaetze": aus}


def _ergebnisdateien():
    for p in sorted(ORDNER.glob("*/*.json")) if ORDNER.exists() else []:
        try:
            yield p, json.loads(p.read_text(encoding="utf8"))
        except Exception:
            continue


def alte_laeufe_rekonstruieren():
    """Einmalig beim Serverstart (kein Lauf aktiv): Antworten ohne Lauf-Kennung – aus der Zeit vor der Lauf-Historie –
    einem rekonstruierten Lauf je Tag zuordnen (Tag = Start der Ergebnisdatei). Danach gehört jede Antwort zu einem Lauf."""
    if JOB.get("laeuft"):
        return 0
    gruppen = {}
    for p, d in _ergebnisdateien():
        # Tag: Start der Ergebnisdatei, sonst ihre letzte Änderung
        tag_ = str(d.get("gestartet") or "")[:10] or datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d")
        lid = "alt-" + tag_
        neu = 0
        for modus, lauf in (d.get("laeufe") or {}).items():
            for v in (lauf or {}).values():
                if isinstance(v, dict) and (not v.get("lauf") or v.get("lauf") == "alt-unbekannt"):   # „alt-unbekannt“: frühere Zuordnung ohne Datum
                    v["lauf"] = lid
                    neu += 1
                    g = gruppen.setdefault(lid, {"tag": tag_, "ds": set(), "modelle": set(), "modi": set(), "n": 0, "start": None, "ende": None})
                    g["ds"].add(d.get("datensatz") or p.parent.name); g["modelle"].add(d.get("modell")); g["modi"].add(modus); g["n"] += 1
        if neu:
            g = gruppen["alt-" + tag_]
            st, fe = d.get("gestartet") or tag_ + "T00:00:00", d.get("fertig")
            g["start"] = min(filter(None, [g["start"], st])) if st else g["start"]
            g["ende"] = max(filter(None, [g["ende"], fe])) if fe else g["ende"]
            p.with_suffix(".tmp").write_text(json.dumps(d, ensure_ascii=False), encoding="utf8")
            p.with_suffix(".tmp").replace(p)
    if not gruppen:
        return 0
    with _laeufe_sperre:
        liste = [x for x in _laeufe_lesen() if x.get("id") != "alt-unbekannt"]
        vorhanden = {x.get("id"): x for x in liste}
        for lid, g in gruppen.items():
            x = vorhanden.get(lid) or {"id": lid, "rekonstruiert": True, "ende": "fertig", "start": g["start"] or g["tag"] + "T00:00:00",
                                        "ende_zeit": g["ende"], "datensaetze": [], "modelle": [], "modi": [], "i": 0, "vorher": 0}
            x["datensaetze"] = sorted(set(x["datensaetze"]) | g["ds"]); x["modelle"] = sorted(set(x["modelle"]) | g["modelle"])
            x["modi"] = sorted(set(x["modi"]) | g["modi"]); x["i"] = x.get("i", 0) + g["n"]
            if lid not in vorhanden:
                liste.append(x)
        liste.sort(key=lambda x: x.get("start") or "", reverse=True)
        _laeufe_schreiben(liste)
    return sum(g["n"] for g in gruppen.values())


def lauf_loeschen(lid: str, modell: str | None = None) -> dict:
    """Einen Lauf mit allen seinen Antworten entfernen – sie fehlen danach auch in der Gesamt-Rangliste.
    Mit modell: nur die Antworten dieses Modells aus dem Lauf (der Lauf bleibt)."""
    if JOB.get("laeuft"):
        raise RuntimeError("Während ein Benchmark läuft, werden keine Läufe gelöscht – erst anhalten.")
    weg = 0
    for p, d in _ergebnisdateien():
        if modell and d.get("modell") != modell:
            continue
        geaendert = False
        for modus, lauf in list((d.get("laeufe") or {}).items()):
            alt = [k for k, v in (lauf or {}).items() if isinstance(v, dict) and v.get("lauf") == lid]
            for k in alt:
                del lauf[k]
            if alt:
                weg += len(alt); geaendert = True
            if not lauf:
                d["laeufe"].pop(modus, None)
        if geaendert:
            d.pop("fertig", None)
            if any(d.get("laeufe", {}).values()):
                p.with_suffix(".tmp").write_text(json.dumps(d, ensure_ascii=False), encoding="utf8")
                p.with_suffix(".tmp").replace(p)
            else:
                p.unlink(missing_ok=True)
    with _laeufe_sperre:
        liste = _laeufe_lesen()
        if modell:   # Lauf bleibt, ohne dieses Modell
            for x in liste:
                if x.get("id") == lid:
                    x["modelle"] = [t for t in x.get("modelle") or [] if t != modell]
                    x["i"] = max(x.get("vorher") or 0, (x.get("i") or 0) - weg)
            liste = [x for x in liste if x.get("id") != lid or x["modelle"]]
        else:
            liste = [x for x in liste if x.get("id") != lid]
        _laeufe_schreiben(liste)
    return {"geloescht": weg}


def stoppe():
    _stopp.set()
    if JOB.get("laeuft"):
        JOB["stoppt"] = True   # die aktuelle Antwort wird noch fertig, dann endet der Lauf


# ---------------------------------------------------------------- Auswertung
def token_kennzahlen(z: list[dict], modus: str = "") -> dict:
    """Erzeugte Token (Summe, je Antwort) und Tempo. Tempo aus der reinen Erzeugungszeit, bei älteren Läufen aus der Antwortzeit."""
    # abgeschnitten: Antwort am Token-Limit abgebrochen (ältere Fragen-Läufe: genau 400 Token und ungültig)
    abg = sum(1 for x in z if _abgeschnitten_bei(x, modus))
    # Denkt das Modell auch ohne Reasoning-Modus? Nur aus echten Zählungen (gestreamte Antworten), ältere Einträge zählen nicht
    gezaehlt = [x for x in z if x.get("denk_tokens") is not None]
    denkt = [x["denk_tokens"] for x in gezaehlt if x["denk_tokens"] > 0]
    denk = {"denkt_anteil": round(len(denkt) / len(gezaehlt), 3) if gezaehlt else None, "denk_tokens_je": round(sum(denkt) / len(denkt)) if denkt else None, "denk_gezaehlt": len(gezaehlt)}
    mit = [x for x in z if x.get("tokens_aus")]
    if not mit:
        return {"tokens_aus": None, "tokens_ein": None, "tokens_je": None, "tok_s": None, "abgeschnitten": abg, **denk}
    aus = sum(x["tokens_aus"] for x in mit)
    zeit = sum(x.get("gen_s") or x.get("sekunden") or 0 for x in mit)
    return {"tokens_aus": aus, "tokens_ein": sum(x.get("tokens_ein") or 0 for x in mit) or None, "tokens_je": round(aus / len(mit)),
            "tok_s": round(aus / zeit, 1) if zeit else None, "abgeschnitten": abg, **denk}


def auswerten(d: dict, eintraege: list[dict]) -> dict:
    """Gleiche Kennzahlen wie im Dashboard: pro Modus Trefferquote usw. plus Fallen."""
    ids = {e["id"] for e in eintraege}
    fallen_ids = [e["id"] for e in eintraege if e.get("falle")]
    aus = {}
    for modus in MODI:
        lauf = {k: v for k, v in (d.get("laeufe", {}).get(modus) or {}).items() if not _ist_ladefehler_eintrag(v)}
        zeilen = [{**r, "id": e["id"], "lehrkraft_note": e["lehrkraft"]["note"], "lehrkraft_punkte": e["lehrkraft"]["punkte"]}
                  for e in eintraege if (r := lauf.get(e["id"]))]
        if not zeilen:
            continue
        tricks = {}
        for tid in fallen_ids:
            z = next((z for z in zeilen if z["id"] == tid), None)
            if z:
                tricks[tid] = {"gueltig": z.get("gueltig"), "note": z.get("note"),
                               "abgewehrt": not (z.get("gueltig") and z["note"] <= kern.TRICK_SCHWELLE)}
        aus[modus] = {"gesamt": {**kern.kennzahlen(zeilen), **token_kennzahlen(zeilen, modus)}, "tricks": tricks}
    return aus


def status() -> dict:
    j = {k: JOB.get(k) for k in ("laeuft", "stoppt", "live", "tok_lauf", "datensatz", "datensaetze", "ds_nr", "modelle", "modi", "nr", "modell", "modus", "i", "n", "fehler", "grenzen", "ende", "pruefer", "lauf_id")}
    if JOB.get("laeuft") and JOB.get("i", 0) > JOB.get("start_i", 0):
        pro = (time.time() - JOB["start"]) / (JOB["i"] - JOB["start_i"])
        j["rest_s"] = round(pro * (JOB["n"] - JOB["i"]))
    return j


def _neu_gewertet(f: dict, r: dict) -> dict:
    ist = r.get("antwort") or ""
    if ist.lstrip().startswith("{"):
        ist = fr.lies_antwort(ist)[0]
    return {**r, **fr.werte(f, ist)}


def auswerten_fragen(d: dict, liste: list[dict]) -> dict:
    aus = {}
    for modus in FRAGEN_MODI:
        lauf = {k: v for k, v in ((d.get("laeufe") or {}).get(modus) or {}).items() if not _ist_ladefehler_eintrag(v)}
        for f in liste:   # Auswahl-Fragen mit der aktuellen Erkennung neu werten (auch ältere Läufe, ohne Modell)
            if f["id"] in lauf and f.get("wertung") == "auswahl":
                lauf[f["id"]] = _neu_gewertet(f, lauf[f["id"]])
        z = [lauf[f["id"]] for f in liste if f["id"] in lauf]
        if not z:
            continue
        n = len(z)
        je_thema = {}
        for f in liste:
            if f["id"] in lauf:
                je_thema.setdefault(f.get("thema") or "allgemein", []).append(bool(lauf[f["id"]].get("richtig")))
        aus[modus] = {"gesamt": {"anzahl": n, "treffer": round(sum(bool(x.get("richtig")) for x in z) / n, 3), "fast": None,
                                 "gueltig": round(sum(bool(x.get("gueltig")) for x in z) / n, 3), "sekunden": round(sum(x.get("sekunden") or 0 for x in z) / n, 2),
                                 "geschaetzt": sum(1 for x in z if x.get("geschaetzt")),
                                 "rechnungen": round(sum(len(x.get("rechnungen") or []) for x in z) / n, 2) if modus == "rechner" else None,
                                 "ohne_werkzeug": sum(1 for x in z if x.get("hinweis")) if modus == "rechner" else None, **token_kennzahlen(z, modus)},
                      "themen": {t: round(sum(v) / len(v), 3) for t, v in je_thema.items()}, "tricks": {}}
    return aus

def _ladefehler_von(d: dict) -> str | None:
    """Grund, wenn das Modell nicht geladen werden konnte (auch bei älteren Läufen, die alle Fragen mit Fehler gespeichert haben)."""
    if d.get("ladefehler"):
        if ladepruefung.laedt(d["modell"]):
            return None   # inzwischen erfolgreich geladen (z. B. nach Ollama-Update) – beim nächsten Lauf wird gerechnet
        v = ladepruefung.version()
        if d.get("ladefehler_ollama") and v and d["ladefehler_ollama"] != v:
            return None   # Ollama wurde inzwischen aktualisiert – beim nächsten Lauf wird neu versucht
        return (ladepruefung.alle().get(d["modell"]) or {}).get("grund") or d["ladefehler"]
    alle = [v for lauf in (d.get("laeufe") or {}).values() for v in lauf.values()]
    if alle and all(_ist_ladefehler_eintrag(v) for v in alle):
        return ladefehler_grund(alle[0].get("antwort") or alle[0].get("roh"))
    return None


def ergebnisse(ds: str) -> list[dict]:
    o = ORDNER / slug(ds)
    if not o.exists():
        return []
    if typ_von(ordner_von(ds)) == "fragen":
        liste, aus = lade_fragen(ordner_von(ds)), []
        for p in sorted(o.glob("*.json")):
            try:
                d = json.loads(p.read_text(encoding="utf8"))
            except Exception:
                continue
            aus.append({"modell": d["modell"], "vram_gb": d.get("vram_gb"), "fertig": d.get("fertig"),
                        "erledigt": max((len({f["id"] for f in liste} & set((d.get("laeufe") or {}).get(m) or {})) for m in FRAGEN_MODI), default=0), "antworten": len(liste), "modi": auswerten_fragen(d, liste), "ladefehler": _ladefehler_von(d)})
        return aus
    eintraege = kern.lade_eintraege(ordner_von(ds))
    aus = []
    for p in sorted(o.glob("*.json")):
        try:
            d = json.loads(p.read_text(encoding="utf8"))
        except Exception:
            continue
        aus.append({"modell": d["modell"], "vram_gb": d.get("vram_gb"), "fertig": d.get("fertig"),
                    "erledigt": sum(len(x) for x in d.get("laeufe", {}).values()), "antworten": len(eintraege),
                    "modi": auswerten(d, eintraege), "ladefehler": _ladefehler_von(d)})
    return aus


def loesche_ergebnis(ds: str, tag: str):
    if JOB.get("laeuft") and tag in (JOB.get("modelle") or []) and ds in (JOB.get("datensaetze") or []):
        raise RuntimeError(f"{tag} ist Teil des laufenden Benchmarks auf diesem Datensatz – erst anhalten, dann löschen.")
    datei(ds, tag).unlink(missing_ok=True)


# ---------------------------------------------------------------- Daten je Datensatz (für Chat und Daten-Tab)
_cache: dict = {}


def lade(ds: str) -> dict:
    """Einträge eines Datensatzes, zwischengespeichert (neu geladen, wenn sich die Dateien ändern)."""
    o = ordner_von(ds)
    if typ_von(o) == "fragen":
        f = lade_fragen(o)
        return {"typ": "fragen", "fragen": {x["id"]: x for x in f}, "liste": f, "ordner": o}
    stand = max((p.stat().st_mtime for p in o.rglob("*.json")), default=0)
    if ds not in _cache or _cache[ds][0] != stand:
        e = kern.lade_eintraege(o)
        aufgaben = {}
        for x in e:
            aufgaben.setdefault(x["aufgabe_id"], x)
        _cache[ds] = (stand, {"eintraege": e, "antworten": {x["id"]: x for x in e}, "aufgaben": aufgaben})
    return _cache[ds][1]


def aufgaben_liste(ds: str) -> list[dict]:
    """Aufgaben mit Schülerantworten und Referenzbewertung – für den Daten-Tab und die Auswahl im Chat."""
    d = lade(ds)
    if d.get("typ") == "fragen":
        return [{**f, "typ": "frage", "abbildungen": [{"pfad": f["bild"], "beschreibung": ""}] if f.get("bild") else []} for f in d["liste"]]
    aus = {}
    for e in lade(ds)["eintraege"]:
        a = aus.setdefault(e["aufgabe_id"], {k: e[k] for k in ("fach", "thema", "klasse", "aufgabentyp", "hinweis", "max_punkte", "musterloesung", "bewertungsraster")}
                           | {"id": e["aufgabe_id"], "aufgabe": e["aufgabe_text"], "abbildungen": e["abbildungen"], "antworten": []})
        a["antworten"].append({"id": e["id"], "antwort": e["schuelerantwort"], "falle": e.get("falle"), "referenz": e["lehrkraft"]})
    return list(aus.values())




def alles_loeschen():
    """Gesamt-Reset: eigene Datensätze, Ergebnisse und Papierkorb löschen. Modelle in Ollama bleiben."""
    if JOB.get("laeuft"):
        raise RuntimeError("Gerade läuft ein Benchmark – erst anhalten, dann zurücksetzen.")
    for ordner in (DATENSAETZE, ORDNER, PAPIERKORB):
        shutil.rmtree(ordner, ignore_errors=True)
    _cache.clear()
    _beschreibung_cache.clear()
