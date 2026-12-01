"""Kann Ollama ein Modell überhaupt laden?

Neue Modelle (neue Architektur) laufen oft erst mit einer neueren Ollama-Version, manche GGUF-Dateien
sind gar keine Sprachmodelle (Musik, Bild-Encoder). Das merkt man sonst erst im Vergleich.
Hier: Probe-Laden nach dem Download, Ergebnis merken, klare Meldung mit Ollama-Version.
Nach einem Ollama-Update gelten alte Fehler nicht mehr und werden neu geprüft.
"""
from __future__ import annotations

import json
import re
import threading
import time
import urllib.error
import urllib.request

from arena import einstellungen, kern

LADEFEHLER = ("error loading model", "unknown model architecture", "failed to load model", "does not support chat", "does not support generate",
              "failed to initialize samplers")
_lock = threading.Lock()
_version = {"zeit": 0, "wert": None}
_neueste = {"zeit": 0, "wert": None}
_laeuft: set = set()


def _datei():
    return einstellungen.DATEN_DIR / "ladefehler.json"


def art(text) -> str | None:
    """update = Ollama kennt die Architektur nicht · kein_chat = kein Sprachmodell · fehlt = nicht (mehr) installiert ·
    laden = sonstiger Ladefehler."""
    t = str(text or "").lower()
    if re.search(r"model '[^']+' not found", t):
        return "fehlt"
    if not any(k in t for k in LADEFEHLER):
        return None
    if "unknown model architecture" in t:
        return "update"
    if "does not support" in t:
        return "kein_chat"
    return "laden"


def architektur(text) -> str | None:
    m = re.search(r"unknown model architecture: '([^']+)'", str(text or ""))
    return m.group(1) if m else None


def ladefehler_grund(text) -> str | None:
    """Kurzer Grund für die Oberfläche, wenn ein Fehlertext ein Ladefehler ist, sonst None."""
    a = art(text)
    if a is None:
        return None
    v = version()
    if a == "update":
        return f"Braucht ein neueres Ollama – Version {v or '?'} kennt die Architektur „{architektur(text)}“ noch nicht"
    if a == "fehlt":
        return "Nicht (mehr) in Ollama installiert – erneut herunterladen"
    if a == "kein_chat":
        return "Kein Chat-Modell (z. B. Embedding-, Audio- oder Bildmodell)"
    return "Ollama kann das Modell nicht laden – vermutlich kein Sprachmodell (z. B. Musik- oder Bild-Generator)" + \
        (" oder eine zu neue Architektur" if update_verfuegbar() else "")


# ---------------------------------------------------------------- Versionen
def version() -> str | None:
    """Installierte Ollama-Version (1 min zwischengespeichert)."""
    if time.time() - _version["zeit"] < 60:
        return _version["wert"]
    try:
        v = kern._get("/api/version", timeout=3).get("version")
    except Exception:
        v = _version["wert"]
    _version.update(zeit=time.time(), wert=v)
    return v


def neueste(warten: bool = False) -> str | None:
    """Neueste Ollama-Version laut GitHub (12 h zwischengespeichert, ohne Netz None). Fragt im Hintergrund nach."""
    if not warten:
        if time.time() - _neueste["zeit"] >= 12 * 3600:
            _neueste["zeit"] = time.time()   # nur ein Abruf gleichzeitig
            threading.Thread(target=neueste, args=(True,), daemon=True).start()
        return _neueste["wert"]
    v = _neueste["wert"]
    try:
        req = urllib.request.Request("https://api.github.com/repos/ollama/ollama/releases/latest",
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "modellvergleich"})
        with urllib.request.urlopen(req, timeout=5) as r:
            v = str(json.load(r).get("tag_name") or "").lstrip("v") or v
    except Exception:
        _neueste.update(zeit=time.time() - 11 * 3600, wert=v)   # ohne Netz: in einer Stunde nochmal
        return v
    _neueste.update(zeit=time.time(), wert=v)
    return v


def _zahlen(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "")[:3])


def update_verfuegbar() -> bool:
    a, n = version(), neueste()
    return bool(a and n and _zahlen(n) > _zahlen(a))


def mitgeliefert() -> bool:
    """Läuft das Ollama aus der compose.yml (Dienstname „ollama“)?"""
    return re.match(r"https?://ollama(:\d+)?/?$", einstellungen.ollama_url()) is not None


def info() -> dict:
    return {"version": version(), "neueste": neueste(), "update": update_verfuegbar(), "mitgeliefert": mitgeliefert()}


# ---------------------------------------------------------------- gemerkte Fehler
def _lade() -> dict:
    try:
        return json.loads(_datei().read_text(encoding="utf8"))
    except Exception:
        return {}


def _speichere(d: dict):
    p = _datei()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf8")
    tmp.replace(p)


def merke(tag: str, fehlertext: str):
    if (a := art(fehlertext)) is None:
        return
    with _lock:
        d = _lade()
        d[tag] = {"art": a, "grund": ladefehler_grund(fehlertext), "architektur": architektur(fehlertext), "ollama": version(), "zeit": int(time.time())}
        _speichere(d)


def vergiss(tag: str):
    """Modell lädt: als „geprüft, in Ordnung“ merken (überdeckt ältere Fehler in gespeicherten Ergebnissen)."""
    with _lock:
        d = _lade()
        d[tag] = {"ok": True, "ollama": version(), "zeit": int(time.time())}
        _speichere(d)


def laedt(tag: str) -> bool:
    """Wurde das Modell mit der installierten Ollama-Version erfolgreich geladen?"""
    x = _lade().get(tag) or {}
    return bool(x.get("ok")) and x.get("ollama") == version()


def alle() -> dict:
    """Gemerkte Ladefehler, die für die installierte Ollama-Version noch gelten.
    Nach einem Update werden die alten im Hintergrund neu geprüft."""
    d, v = _lade(), version()
    gilt = {t: x for t, x in d.items() if not x.get("ok") and (not v or x.get("ollama") == v)}
    veraltet = [t for t, x in d.items() if not x.get("ok") and t not in gilt]
    if veraltet:
        nachpruefen(veraltet)
    return gilt


# ---------------------------------------------------------------- Probe-Laden
def pruefe(tag: str) -> dict | None:
    """Lädt das Modell einmal kurz (leerer Prompt, gleich wieder entladen). Ladefehler → gemerkt, sonst vergessen."""
    from arena import herausforderer as hf
    if hf.JOB.get("laeuft"):
        return None   # Vergleich läuft – nicht dazwischenfunken, der Lauf erkennt Ladefehler selbst
    body = {"model": tag, "prompt": "", "keep_alive": "2s"}   # keep_alive 0 würde gar nicht laden
    try:
        kern._post("/api/generate", body, timeout=300)
    except urllib.error.HTTPError as fehler:
        text = fehler.read().decode(errors="replace")
        if art(text):
            merke(tag, text)
            return alle().get(tag)
        return None   # anderer Fehler (z. B. Speicher voll) – nichts behaupten
    except Exception:
        return None
    vergiss(tag)
    return None


def nachpruefen(tags: list[str]):
    """Im Hintergrund prüfen (jedes Modell nur einmal gleichzeitig)."""
    neu = [t for t in tags if t not in _laeuft]
    if not neu:
        return
    _laeuft.update(neu)

    def lauf():
        try:
            for t in neu:
                try:
                    pruefe(t)
                finally:
                    _laeuft.discard(t)
        finally:
            _laeuft.difference_update(neu)
    threading.Thread(target=lauf, daemon=True).start()
