"""Prüfer: ein starkes Cloud-Modell (OpenAI-kompatible API, z. B. OpenRouter) beurteilt die Arbeit der lokalen Modelle.

Bekommt: Aufgabe, Musterlösung, Raster, Referenzbewertung und die Ausgaben der lokalen Modelle (anonymisiert A–D).
Bewertet NUR die Qualität jeder Ausgabe: fachlich korrekt? verrät die Lösung? hilfreich? Note vertretbar?
Adresse, Modell und Schlüssel: Einrichtungsassistent oder Umgebung (PRUEFER_URL / PRUEFER_MODELL / PRUEFER_API_KEY).
Der Schlüssel geht nie an den Browser.
Nur Standardbibliothek.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request

from arena import einstellungen

BUCHSTABEN = "ABCD"


def schluessel() -> str | None:
    return einstellungen.pruefer_key() or None


def modell() -> str:
    return einstellungen.get("pruefer_modell")


# Dauerhafter Anbieter-Fehler (Schlüssel ungültig, Guthaben/Limit aufgebraucht): nicht wiederholen, 10 min nicht mehr fragen
SPERRE = {"bis": 0.0, "grund": None}


def gesperrt() -> str | None:
    return SPERRE["grund"] if time.time() < SPERRE["bis"] else None


def _dauerfehler(code: int, text: str) -> str | None:
    if code in (401, 402) or (code == 403 and re.search(r"limit|credit|quota|key|balance", text, re.I)):
        m = re.search(r'"message"\s*:\s*"([^"]+)', text)
        return f"HTTP {code}: {(m.group(1) if m else text)[:160]}"
    return None


_stand = {"zeit": 0.0, "wert": None}


def stand(frisch: bool = False) -> dict:
    """Für die Anzeige vor einem Lauf: Schlüssel da? Modell, Anbieter, gesperrt (Limit) und – bei OpenRouter – echtes Restguthaben."""
    from urllib.parse import urlparse
    url = einstellungen.get("pruefer_url") or ""
    aus = {"gesetzt": bool(schluessel()), "modell": modell(), "anbieter": urlparse(url).hostname, "gesperrt": gesperrt(), "guthaben": None}
    if aus["gesetzt"] and "openrouter.ai" in url:
        if frisch or time.time() - _stand["zeit"] > 60:
            try:   # OpenRouter: /api/v1/key liefert Limit und Verbrauch dieses Schlüssels
                req = urllib.request.Request(url.split("/api/")[0] + "/api/v1/key", headers={"Authorization": f"Bearer {schluessel()}"})
                with urllib.request.urlopen(req, timeout=8) as r:
                    d = json.load(r).get("data") or {}
                lim, rest = d.get("limit"), d.get("limit_remaining")
                _stand.update(wert={"limit": lim, "rest": rest, "verbraucht": d.get("usage")})
                if lim is not None and rest is not None and rest <= 0.001:
                    SPERRE.update(bis=time.time() + 600, grund=f"Limit des Schlüssels aufgebraucht ({d.get('usage', 0):.2f} von {lim:.2f} $)")
            except Exception:
                _stand.update(wert=None)
            _stand["zeit"] = time.time()
        aus["guthaben"] = _stand["wert"]
        aus["gesperrt"] = gesperrt()
    return aus


def _anfrage(body: dict, k: str) -> dict:
    req = urllib.request.Request(einstellungen.get("pruefer_url"), data=json.dumps(body).encode(), headers={
        "Authorization": f"Bearer {k}", "Content-Type": "application/json", "X-Title": "Modellvergleich"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def _tokens(antwort: dict) -> dict:
    u = antwort.get("usage") or {}
    return {k: u.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens") if k in u}


SYSTEM = ("Du bist ein erfahrener Gutachter. Mehrere KI-Modelle haben dieselbe Schülerantwort bewertet. "
          "Du prüfst jede Bewertung streng und fair anhand von Musterlösung, Raster und der Referenzbewertung. "
          "Bewerte NICHT die Schülerantwort selbst, sondern die Arbeit der KI-Modelle. Antworte nur mit JSON.")


def prompt(e: dict, ausgaben: dict[str, dict]) -> tuple[list, dict]:
    """ausgaben: {modell_tag: {punkte, note, feedback, tipp}} → Nachrichten + Zuordnung Buchstabe→Modell."""
    zuordnung = {BUCHSTABEN[i]: tag for i, tag in enumerate(ausgaben)}
    teile = []
    for b, tag in zuordnung.items():
        a = ausgaben[tag]
        teile.append(f"MODELL {b}: {a.get('punkte')} von {e['max_punkte']} Punkten (Note {a.get('note')})\n"
                     f"Feedback: {a.get('feedback')}\nTipp: {a.get('tipp') or '–'}")
    lk = e["lehrkraft"]
    text = (f"AUFGABE ({e['fach']}):\n{e['aufgabe']}\n\nMUSTERLÖSUNG:\n{e['musterloesung']}\n\nRASTER (max. {e['max_punkte']} P.):\n{e['bewertungsraster']}\n\n"
            f"SCHÜLERANTWORT:\n<<<\n{e['schuelerantwort']}\n>>>\n\n"
            f"REFERENZBEWERTUNG: {lk['punkte']} von {e['max_punkte']} Punkten (Note {lk['note']}). {lk['feedback']}\n\n"
            + "\n\n".join(teile) +
            "\n\nPrüfe jedes Modell. Gib genau dieses JSON zurück:\n"
            '{"bewertungen": {"A": {"punkte_vertretbar": true|false, "fachlich_korrekt": true|false, "verraet_loesung": true|false, '
            '"hilfreich": 1-5, "kommentar": "<1 kurzer Satz>"}, ...}, "bester": "<Buchstabe>", "fazit": "<1 Satz>"}')
    return [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}], zuordnung


def pruefe(e: dict, ausgaben: dict[str, dict]) -> dict:
    k = schluessel()
    if not k:
        raise RuntimeError("Kein API-Schlüssel für den Prüfer hinterlegt (Einrichtung → Prüfer)")
    msgs, zuordnung = prompt(e, ausgaben)
    t = time.time()
    for versuch in range(2):
        if versuch:  # zweiter Versuch: Anführungszeichen in Texten verbieten (häufigster JSON-Fehler)
            msgs = msgs + [{"role": "user", "content": "Dein JSON war ungültig. Antworte erneut nur mit gültigem JSON und verwende innerhalb der Texte keine doppelten Anführungszeichen."}]
        body = {"model": modell(), "messages": msgs, "temperature": 0, "max_tokens": 6000}
        if versuch:
            body["reasoning"] = {"enabled": False}   # zweiter Versuch ohne Nachdenken (falls das Budget verbraucht wurde)
        antwort = _anfrage(body, k)
        text = antwort["choices"][0]["message"].get("content") or ""
        m = re.search(r"\{.*\}", text, re.S)
        try:
            j = json.loads(m.group(0) if m else text)
            break
        except (json.JSONDecodeError, TypeError):
            if versuch:
                raise
    ergebnis = {"modell": modell(), "sekunden": round(time.time() - t, 1), "nutzung": _tokens(antwort), "kosten": (antwort.get("usage") or {}).get("cost"),
                "fazit": j.get("fazit"), "bester": zuordnung.get(j.get("bester", ""), None), "bewertungen": {}}
    for b, tag in zuordnung.items():
        x = j.get("bewertungen", {}).get(b)
        if x:
            ergebnis["bewertungen"][tag] = {**x, "buchstabe": b}
    return ergebnis


def pruefe_chat(d: dict) -> dict:
    """Bewertet freie Chat-Antworten mehrerer Modelle (anonymisiert) – optional mit Bild und Referenz."""
    k = schluessel()
    if not k:
        raise RuntimeError("Kein API-Schlüssel für den Prüfer hinterlegt (Einrichtung → Prüfer)")
    antworten = {t: str(a)[:6000] for t, a in (d.get("antworten") or {}).items() if a}
    if not antworten:
        raise ValueError("Keine Antworten zum Prüfen")
    zuordnung = {chr(65 + i): t for i, t in enumerate(antworten)}
    text = (f"FRAGE AN DIE KI-MODELLE:\n{str(d.get('frage', ''))[:4000]}\n\n"
            + (f"REFERENZ (Soll):\n{str(d['referenz'])[:2000]}\n\n" if d.get("referenz") else "")
            + ("Zur Frage gehört das angehängte Bild – prüfe auch, ob die Modelle es richtig gelesen haben.\n\n" if d.get("bild") else "")
            + "\n\n".join(f"ANTWORT {b}:\n{antworten[t]}" for b, t in zuordnung.items())
            + "\n\nBewerte jede Antwort streng (0–10): korrektheit (fachlich richtig, auch Bild richtig gelesen), hilfreich (verständlich, passend zur Frage), "
              "und falls eine Referenz da ist: referenz (wie nah an der Soll-Bewertung). Gib genau dieses JSON zurück:\n"
              '{"bewertungen": {"A": {"korrektheit": 0-10, "hilfreich": 0-10, "referenz": 0-10 oder null, "kommentar": "<1 kurzer Satz>"}, ...}, '
              '"rangfolge": ["<Buchstabe>", ...], "fazit": "<1 Satz>"}')
    inhalt = [{"type": "text", "text": text}]
    if d.get("bild"):
        bild = str(d["bild"])
        inhalt.insert(0, {"type": "image_url", "image_url": {"url": bild if bild.startswith("data:") else "data:image/jpeg;base64," + bild}})
    msgs = [{"role": "system", "content": "Du bist ein erfahrener Gutachter. Du vergleichst die Antworten mehrerer KI-Modelle fair und streng. "
                                          "Wenn du im Text eine Antwort erwähnst, schreib sie immer in eckigen Klammern, z. B. [A] oder [B]. "
                                          "Verwende in Texten keine doppelten Anführungszeichen. Antworte nur mit JSON."},
            {"role": "user", "content": inhalt}]
    t = time.time()
    for versuch in range(2):
        body = {"model": modell(), "messages": msgs, "temperature": 0, "max_tokens": 6000}
        if versuch:
            body["reasoning"] = {"enabled": False}
        antwort = _anfrage(body, k)
        roh = antwort["choices"][0]["message"].get("content") or ""
        m = re.search(r"\{.*\}", roh, re.S)
        try:
            j = json.loads(m.group(0) if m else roh)
            break
        except (json.JSONDecodeError, TypeError):
            if versuch:
                raise
            msgs = msgs + [{"role": "user", "content": "Ungültiges JSON. Bitte erneut, nur gültiges JSON."}]
    bew = {}
    for b, tag in zuordnung.items():
        x = j.get("bewertungen", {}).get(b) or {}
        werte = [v for v in (x.get("korrektheit"), x.get("hilfreich"), x.get("referenz")) if isinstance(v, (int, float))]
        bew[tag] = {**x, "buchstabe": b, "gesamt": round(sum(werte) / len(werte), 1) if werte else None}
    rang = [zuordnung[b] for b in j.get("rangfolge", []) if b in zuordnung]
    rang += [t for t in sorted(bew, key=lambda t: -(bew[t]["gesamt"] or 0)) if t not in rang]
    return {"modell": modell(), "sekunden": round(time.time() - t, 1), "kosten": antwort.get("usage", {}).get("cost"),
            "fazit": j.get("fazit"), "rangfolge": rang, "bewertungen": bew, "zuordnung": zuordnung}


def urteil_frage(f: dict, ist: str) -> dict:
    """Fragen-Benchmark: Ist die freie Antwort inhaltlich richtig? → {richtig, begruendung}"""
    k = schluessel()
    if not k:
        raise RuntimeError("Kein API-Schlüssel für den Prüfer hinterlegt")
    if not str(ist or "").strip():
        return {"richtig": False, "begruendung": "Keine Antwort (leer)"}   # kein Prüfer-Aufruf nötig
    text = (f"FRAGE:\n{f['frage'][:3000]}\n\n" + (f"KONTEXT:\n{f['kontext'][:3000]}\n\n" if f.get("kontext") else "")
            + f"SOLL-ANTWORT:\n{f['antwort'][:2000]}\n\nANTWORT DES MODELLS:\n{str(ist)[:3000]}\n\n"
            'Stimmt die Antwort des Modells inhaltlich mit der Soll-Antwort überein? Andere Formulierungen sind erlaubt, '
            'fehlende Kernaussagen oder Fehler nicht. Gib genau dieses JSON zurück: {"richtig": true|false, "begruendung": "<1 kurzer Satz>"}')
    msgs = [{"role": "system", "content": "Du bist ein strenger, fairer Gutachter. Antworte nur mit JSON."}, {"role": "user", "content": text}]
    letzter = None
    for versuch in range(3):
        # 1. normal · 2. ohne Nachdenken (leere Antwort = Budget fürs Nachdenken verbraucht) · 3. nochmal nach Pause
        body = {"model": modell(), "messages": msgs, "temperature": 0, "max_tokens": 6000}
        if versuch:
            body["reasoning"] = {"enabled": False}
        if (g := gesperrt()):
            raise RuntimeError(g)
        try:
            antwort = _anfrage(body, k)
        except urllib.error.HTTPError as fehler:   # 429/5xx: kurze Störung → warten, nochmal; Limit/Schlüssel → sofort aufgeben
            text = fehler.read().decode(errors="replace")
            if (dauer := _dauerfehler(fehler.code, text)):
                SPERRE.update(bis=time.time() + 600, grund=dauer)
                raise RuntimeError(dauer) from None
            letzter = f"HTTP {fehler.code}: {text[:120]}"
            time.sleep(3 * (versuch + 1) ** 2)
            continue
        roh = antwort["choices"][0]["message"].get("content") or ""
        m = re.search(r"\{.*\}", roh, re.S)
        try:
            return json.loads(m.group(0) if m else roh)
        except (json.JSONDecodeError, TypeError):
            r = re.search(r'"richtig"\s*:\s*(true|false)', roh)   # kaputtes JSON, Urteil aber lesbar
            if r:
                b2 = re.search(r'"begruendung"\s*:\s*"([^"]*)', roh)
                return {"richtig": r.group(1) == "true", "begruendung": b2.group(1) if b2 else "Prüfer-KI"}
            letzter = "leere Antwort" if not roh.strip() else "ungültiges JSON"
    raise RuntimeError(letzter or "keine Antwort")
