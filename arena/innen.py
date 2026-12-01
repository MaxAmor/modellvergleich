"""Blick ins Modell – nur echte Daten.

aufbau(): der tatsächliche Aufbau aus der GGUF-Datei (Ollama /api/show, verbose): Schichten, ihr Typ
(volle Attention, Sliding-Window, linear/rekurrent, Mamba/SSM), Köpfe, Breiten, Experten und die
Gewichtsmatrizen jeder Schicht mit Form, Parameterzahl und Quantisierung.

Live: jedes Token, das Ollama während eines Benchmark-Laufs erzeugt – mit der echten Wahrscheinlichkeit
(logprob), den nächstbesten Kandidaten (top_logprobs), Zeitstempel und ob es ein Denk-Token ist.
Nicht verfügbar (Ollama gibt es nicht heraus): Aktivierungen einzelner Neuronen, Attention-Gewichte,
welche Experten ein MoE-Modell gewählt hat.
"""
from __future__ import annotations

import collections
import math
import re
import threading
import time

from arena import kern

TOP = 8   # Kandidaten je Token (Ollama: top_logprobs)
_cache: dict = {}
_lock = threading.Lock()
LIVE = {"seq": 0, "eintraege": collections.deque(maxlen=1500), "antwort": None, "aktiv": False, "titel": "", "stopp": None,
        "boot": f"{time.time():.6f}"}   # boot: neue Kennung nach jedem Serverstart – der Browser fängt dann bei 0 an
_live_lock = threading.Lock()


class Abgebrochen(Exception):
    """Lauf wurde angehalten, während das Modell noch schrieb – die Antwort zählt nicht und wird später neu gerechnet."""


# ---------------------------------------------------------------- Aufbau
FILE_TYPE = {0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0", 8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M", 13: "Q3_K_L",
             14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M", 18: "Q6_K", 24: "IQ2_XS", 30: "BF16", 32: "BF16"}


def _anzahl(shape) -> int:
    return math.prod(int(x) for x in (shape or [0]))


def _gruppe(name: str) -> str:
    if "norm" in name or name.startswith("layer_output_scale"):
        return "norm"
    if name.startswith("ssm_"):
        return "ssm"
    if name.startswith(("attn_", "time_mix")):
        return "attention"
    if name.startswith("ffn_"):
        return "ffn"
    return "sonst"


def _liste(v, n, standard=None):
    if isinstance(v, list):
        return (v + [standard] * n)[:n]
    return [v if v is not None else standard] * n


def aufbau(tag: str) -> dict:
    with _lock:
        if tag in _cache:
            return _cache[tag]
    d = kern._post("/api/show", {"model": tag, "verbose": True}, timeout=120)
    mi, tensoren = d.get("model_info") or {}, d.get("tensors") or []
    arch = mi.get("general.architecture", "?")
    g = lambda k, s=None: mi.get(f"{arch}.{k}", s)
    n = int(g("block_count") or 0)
    bloecke = collections.defaultdict(list)
    rest = []
    for t in tensoren:
        m = re.match(r"blk\.(\d+)\.(.+?)(?:\.weight|\.bias)?$", t.get("name", ""))
        x = {"name": (m.group(2) if m else t.get("name", "")), "typ": t.get("type"), "form": t.get("shape"), "parameter": _anzahl(t.get("shape"))}
        (bloecke[int(m.group(1))] if m else rest).append(x)
    koepfe = _liste(g("attention.head_count"), n)
    kv = _liste(g("attention.head_count_kv"), n)
    rekurrent = _liste(g("attention.recurrent_layers"), n, None)
    sliding = _liste(g("attention.sliding_window_pattern"), n, None)
    schichten = []
    for i in range(n):
        ts = bloecke.get(i, [])
        namen = {t["name"] for t in ts}
        hat_ssm = any(x.startswith("ssm_") for x in namen)
        hat_attn = any(x.startswith(("attn_q", "attn_k", "attn_qkv")) for x in namen)
        # Nur aus der Datei abgeleitet (llama.cpp-Namenskonvention), nichts je Modell eingetragen:
        if rekurrent[i] is True or (hat_ssm and hat_attn):
            typ = "linear"          # rekurrente/lineare Attention (z. B. Gated DeltaNet: Attention-Projektionen + Zustand)
        elif hat_ssm:
            typ = "ssm"             # reine Zustandsraum-Schicht (z. B. Mamba)
        elif sliding[i] is True:
            typ = "lokal"           # Sliding-Window-Attention
        else:
            typ = "attention"       # volle Attention
        params = collections.Counter()
        quant = collections.defaultdict(collections.Counter)
        for t in ts:
            gr = _gruppe(t["name"])
            params[gr] += t["parameter"]
            quant[gr][t["typ"]] += t["parameter"]
        moe = any("_exps" in x for x in namen)
        schichten.append({
            "nr": i, "typ": typ, "koepfe": koepfe[i] if typ in ("attention", "lokal") else None,
            "kv_koepfe": kv[i] if typ in ("attention", "lokal") else None,
            "parameter": dict(params), "quant": {k: v.most_common(1)[0][0] for k, v in quant.items()},
            "moe": moe, "geteilter_experte": any("shexp" in x for x in namen),
            "tensoren": [{k: t[k] for k in ("name", "typ", "form", "parameter")} for t in ts if t["parameter"] > 1024],
        })
    mix = collections.Counter()
    for t in tensoren:
        mix[t.get("type")] += _anzahl(t.get("shape"))
    gesamt = sum(mix.values()) or 1
    tokens = mi.get("tokenizer.ggml.tokens")
    wortschatz = len(tokens) if isinstance(tokens, list) else g("vocab_size")
    emb = next((x for x in rest if x["name"].startswith("token_embd")), None)
    out = next((x for x in rest if x["name"] in ("output", "output.weight")), None)
    ergebnis = {
        "modell": tag, "architektur": arch, "parameter": mi.get("general.parameter_count") or gesamt,
        "groesse": mi.get("general.size_label"), "quantisierung": FILE_TYPE.get(mi.get("general.file_type"), str(mi.get("general.file_type"))),
        "quant_mix": {k: round(v / gesamt, 3) for k, v in mix.most_common()},
        "schichten_anzahl": n, "breite": g("embedding_length"), "ffn_breite": g("feed_forward_length"),
        "koepfe": koepfe[0] if koepfe else None, "kopf_dim": g("attention.key_length"),
        "kontext_max": g("context_length"), "wortschatz": wortschatz, "sliding_window": g("attention.sliding_window"),
        "experten": g("expert_count"), "experten_aktiv": g("expert_used_count"),
        "ssm": {k: g("ssm." + k) for k in ("state_size", "inner_size", "conv_kernel") if g("ssm." + k)} or None,
        "full_attention_interval": g("full_attention_interval"),
        "einbettung": emb, "ausgabe": out or (dict(emb, gebunden=True) if emb else None),
        "schichten": schichten,
    }
    with _lock:
        _cache[tag] = ergebnis
    return ergebnis


# ---------------------------------------------------------------- Live
def _neu(e: dict):
    with _live_lock:   # Lauf-Thread schreibt, Server-Threads lesen
        LIVE["seq"] += 1
        e["s"] = LIVE["seq"]
        LIVE["eintraege"].append(e)


def antwort_start(tag: str, titel: str, think: bool):
    """Eine neue Anfrage an das Modell beginnt (Prompt wird gelesen)."""
    LIVE["antwort"] = {"modell": tag, "start": time.time(), "n": 0}
    _neu({"typ": "start", "modell": tag, "titel": " ".join(str(titel or "").split())[:200], "denken": bool(think), "z": time.time()})
    LIVE["antwort"]["eintrag"] = LIVE["eintraege"][-1]


def token(text: str, logprob, top: list, denken: bool):
    a = LIVE["antwort"]
    if not a:
        return
    a["n"] += 1
    alt = [[str(x.get("token", "")), round(float(x.get("logprob", -99)), 4)] for x in (top or [])[:TOP]]
    _neu({"typ": "t", "t": text, "p": round(float(logprob), 4) if logprob is not None else None, "alt": alt, "d": 1 if denken else 0, "z": time.time()})


def antwort_ende(stats: dict):
    a, LIVE["antwort"] = LIVE["antwort"], None
    if not a:
        return
    _neu({"typ": "ende", "z": time.time(), **{k: stats.get(k) for k in ("prompt_eval_count", "prompt_eval_duration", "eval_count", "eval_duration", "load_duration", "done_reason")}})


def wertung(ok, text: str = ""):
    """Ergebnis der gerade gewerteten Antwort (richtig/falsch) – nach dem Bewerten."""
    _neu({"typ": "wertung", "ok": ok, "text": str(text or "")[:120], "z": time.time()})


def live(seit: int, boot: str | None = None) -> dict:
    """Einträge nach Nummer „seit“ (höchstens die letzten 600). Billig, wenn nichts Neues da ist: von hinten gelesen.
    Passt „boot“ nicht (Server neu gestartet), gilt seit = 0."""
    if boot and boot != LIVE["boot"]:
        seit = 0
    with _live_lock:
        seq = LIVE["seq"]
        ein = []
        if seit < seq:
            for e in reversed(LIVE["eintraege"]):
                if e["s"] <= seit or len(ein) >= 600:
                    break
                ein.append(e)
            ein.reverse()
        a = LIVE["antwort"]
        if a and a.get("eintrag") and (not ein or ein[0]["s"] > a["eintrag"]["s"]) and a["eintrag"]["s"] > seit:
            # Einstieg mitten in einer (langen) Antwort: ihren Anfang mitliefern, damit die Ansicht sofort weiß, wozu die Token gehören
            geliefert = sum(1 for e in ein if e["typ"] == "t")
            ein = [{**a["eintrag"], "verpasst": max(0, a["n"] - geliefert)}] + ein
    # luecke: zwischen „seit“ und dem ersten gelieferten Eintrag fehlt etwas (Browser war lange weg) – der Anfang der Antwort kann fehlen
    return {"seq": seq, "boot": LIVE["boot"], "eintraege": ein, "luecke": bool(ein) and ein[0]["s"] > seit + 1,
            "jetzt": time.time(), "laeuft": LIVE["antwort"] is not None}
