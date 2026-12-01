/* Blick ins Modell – Live-Ansicht während eines Benchmarks. Nur echte Daten:
   · Aufbau aus der GGUF-Datei (api/innen/aufbau): Schichten mit Typ, Köpfen, Parametern, Experten, Quantisierung
   · jedes erzeugte Token mit echter Wahrscheinlichkeit und den nächstbesten Kandidaten (api/innen/live, Ollama-logprobs)
   · Zeitpunkte: Impulse laufen im echten Takt der Token durch die Schichten (Wiedergabe mit kurzer Verzögerung)
   Nicht dargestellt, weil Ollama es nicht herausgibt: Aktivierungen einzelner Neuronen, Attention-Gewichte, gewählte Experten. */
(() => {
  const T = (s) => (window.SPRACHE ? window.SPRACHE.t(s) : s);
  const V = { seq: 0, aufbau: {}, laedt: {}, modell: null, tokens: [], antwort: null, letzte: null, pulse: [], offset: 0, timer: null, raf: 0, box: null,
              canvas: null, strip: null, spark: null, kopf: null, statistik: null, phase: "warten", wertung: null, prompt: null, sichtbar: false, tokS: null,
              wahl: null, fest: false, insp: null };   // wahl: Schicht-Inspektor (Index, "ein" = Einbettung, "aus" = Ausgabe)
  const VERZ = 0.7;   // s: Wiedergabe-Verzögerung, damit die Token eines Abrufs im echten Abstand laufen
  const FARBE = { attention: "#4da3ff", lokal: "#38c5d8", linear: "#a07cff", ssm: "#c76cf0", ffn: "#2fcf8a", moe: "#2fcf8a", denken: "#b48cff" };
  const TYP_NAME = { attention: "volle Attention", lokal: "Sliding-Window-Attention", linear: "lineare Attention (rekurrent)", ssm: "Mamba / Zustandsraum" };
  const pct = (lp) => Math.exp(lp);
  const zahlDe = (x, n = 0) => Number(x).toLocaleString(window.SPRACHE?.locale || "de-DE", { maximumFractionDigits: n, minimumFractionDigits: n });
  const gross = (x) => x >= 1e9 ? zahlDe(x / 1e9, 1) + " Mrd." : x >= 1e6 ? zahlDe(x / 1e6, 1) + " Mio." : x >= 1e3 ? zahlDe(x / 1e3, 1) + " Tsd." : zahlDe(x);
  const farbeP = (p) => { const h = Math.max(0, Math.min(1, (p - 0.3) / 0.7)) * 130; return `hsl(${h},75%,55%)`; };   // rot (unsicher) → grün (sicher)
  const entropie = (alt) => { if (!alt?.length) return null; const ps = alt.map(([, lp]) => Math.exp(lp)); const s = ps.reduce((a, b) => a + b, 0); const r = Math.max(0, 1 - s);
    let h = -ps.reduce((a, p) => a + (p > 0 ? p * Math.log2(p) : 0), 0); if (r > 1e-6) h -= r * Math.log2(r); return h; };   // Rest als ein Topf: untere Schranke
  const sichtbarText = (t) => t.replace(/\n/g, "⏎").replace(/\t/g, "⇥").replace(/^ /, "·") || "∅";

  function bauen() {
    const box = document.getElementById("ar-innen");
    if (!box || V.box === box) return;
    V.box = box;
    V.kopf = el("div", { class: "in-kopf" });
    V.canvas = el("canvas", { class: "in-netz", tabindex: 0, "aria-label": "Schichten des Modells mit den Token, die gerade hindurchlaufen – Pfeiltasten zeigen die Daten einer Schicht" });
    V.insp = el("div", { class: "in-insp", hidden: true, role: "dialog", "aria-live": "polite" });
    inspektorEreignisse();
    V.kandidaten = el("div", { class: "in-kand" });
    V.strip = el("div", { class: "in-strip", translate: "no" });
    V.spark = el("canvas", { class: "in-spark", height: 56 });
    V.statistik = el("div", { class: "in-stat" });
    box.replaceChildren(el("div", { class: "in-karte" }, V.kopf,
      el("div", { class: "in-buehne" }, el("div", { class: "in-netz-rahmen" }, V.canvas, V.insp), V.kandidaten),
      el("div", { class: "in-unten" },
        el("div", { class: "in-block" }, el("small", {}, "Token dieser Antwort · Farbe = Wahrscheinlichkeit, mit der das Modell es gewählt hat"), V.strip),
        el("div", { class: "in-block" }, el("small", {}, "Sicherheit je Token (Linie) und Unsicherheit über die Top-8-Kandidaten (Fläche)"), V.spark, V.statistik)),
      el("p", { class: "in-echt" }, "Echt: Aufbau aus der Modelldatei, jedes Token mit seiner Wahrscheinlichkeit und den Alternativen von Ollama, Impulse im echten Token-Takt (0,7 s verzögert). " +
        "Nicht sichtbar, weil Ollama es nicht herausgibt: einzelne Neuronen, Attention-Gewichte, gewählte Experten.")));
    new ResizeObserver(() => groesse()).observe(V.canvas);
    groesse();
  }
  function groesse() {
    const c = V.canvas; if (!c) return;
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = Math.max(300, r.width) * d; c.height = Math.max(200, r.height) * d;
    const s = V.spark, rs = s.getBoundingClientRect(); s.width = Math.max(200, rs.width) * d; s.height = 56 * d;
  }

  async function aufbauHolen(tag) {
    if (V.aufbau[tag] || V.laedt[tag]) return;
    V.laedt[tag] = true;
    try { V.aufbau[tag] = await api("api/innen/aufbau?modell=" + encodeURIComponent(tag)); kopfZeichnen(); if (V.wahl != null) inspektorZeichnen(); } catch { V.laedt[tag] = false; }
  }

  function kopfZeichnen() {
    const a = V.aufbau[V.modell];
    const chips = [];
    if (a) {
      const typen = {}; a.schichten.forEach((s) => typen[s.typ] = (typen[s.typ] || 0) + 1);
      const chip = (t, title) => el("span", { class: "in-chip", title }, t);
      chips.push(chip(gross(a.parameter) + " Parameter", `${zahlDe(a.parameter)} Gewichte laut Modelldatei`),
        chip(a.schichten_anzahl + " Schichten", Object.entries(typen).map(([k, n]) => `${n} × ${T(TYP_NAME[k] || k)}`).join(" · ")),
        chip("Breite " + zahlDe(a.breite), "Länge des Vektors, der von Schicht zu Schicht weitergereicht wird (embedding_length)"));
      if (a.koepfe) chips.push(chip(a.koepfe + " Köpfe", `Attention-Köpfe je Schicht, Kopfgröße ${a.kopf_dim || "?"}`));
      if (a.experten) chips.push(chip(`${a.experten_aktiv} von ${a.experten} Experten`, "Mixture of Experts: je Token werden so viele Experten-Netze gerechnet. Welche, gibt Ollama nicht heraus."));
      else if (a.ffn_breite) chips.push(chip("FFN " + zahlDe(a.ffn_breite), "Neuronen im Feed-Forward-Teil jeder Schicht"));
      if (a.wortschatz) chips.push(chip("Wortschatz " + zahlDe(a.wortschatz), "So viele Token kann das Modell an jeder Stelle wählen"));
      chips.push(chip(a.quantisierung, "Quantisierung: " + Object.entries(a.quant_mix).filter(([, v]) => v >= 0.01).map(([k, v]) => `${k} ${Math.round(v * 100)} %`).join(", ")));
    }
    const phase = { warten: "wartet", laedt: "liest den Prompt", denkt: "denkt", antwortet: "antwortet", pruefen: "wird bewertet", fertig: "fertig" }[V.phase] || V.phase;
    V.kopf.replaceChildren(
      el("div", { class: "in-titel" }, typeof modellAv === "function" && V.modell ? modellAv(V.modell, "rang-av") : null,
        el("b", {}, "Blick ins Modell"), el("span", {}, V.modell ? name(V.modell) : ""),
        el("span", { class: "in-phase ph-" + V.phase + (V.wertung === true ? " ok" : V.wertung === false ? " falsch" : "") },
          V.phase === "fertig" && V.wertung != null ? (V.wertung ? "✓ richtig" : "✗ falsch") : phase),
        V.tokS ? el("span", { class: "in-tempo", title: "Echter Abstand der letzten Token" }, zahlDe(V.tokS, 0) + " Token/s") : null),
      el("div", { class: "in-chips" }, chips));
  }

  // ---- Daten holen
  async function holen() {
    if (!V.sichtbar) return;
    let d;
    try { d = await api("api/innen/live?seit=" + V.seq); } catch { return; }
    V.offset = performance.now() / 1000 - d.jetzt;   // Serverzeit → Browserzeit
    if (d.seq < V.seq) V.seq = 0;   // Server neu gestartet
    for (const e of d.eintraege) verarbeite(e);
    V.seq = d.seq;
  }
  function verarbeite(e) {
    const tz = e.z + V.offset + VERZ;
    if (e.typ === "start") {
      aufbauHolen(e.modell);
      const ans = { modell: e.modell, titel: e.titel, start: tz, tokens: [], denken: e.denken, prompt: { start: tz }, wertung: null, verpasst: e.verpasst || 0 };
      V.eingang = ans;   // neue Token gehören ab jetzt zu dieser Antwort – angezeigt wird sie erst zu ihrem Zeitpunkt
      planen(tz, () => { if (V.modell !== ans.modell) { V.wahl = null; V.fest = false; inspektorZeichnen(); } V.aktuell = ans; V.modell = ans.modell; V.tokens = ans.tokens; V.prompt = ans.prompt; V.wertung = null; V.phase = "laedt";
        V.strip.replaceChildren(); kopfZeichnen(); sparkZeichnen(); statistikZeichnen(); });
    } else if (e.typ === "t") {
      const ans = V.eingang; if (!ans) return;
      const vorher = ans.tokens[ans.tokens.length - 1];
      const tok = { ...e, tz, dauer: vorher ? Math.min(1.5, Math.max(0.012, tz - vorher.tz)) : Math.min(1.5, Math.max(0.05, tz - ans.prompt.start)) };
      if (!vorher) ans.prompt.bis = tz;
      ans.tokens.push(tok);
      if (ans.tokens.length > 20000) ans.tokens.shift();
      V.pulse.push(tok);
      planen(tz, () => tokenZeigen(tok));
    } else if (e.typ === "ende") {
      const ans = V.eingang;
      if (ans) Object.assign(ans.prompt, { n: e.prompt_eval_count, s: (e.prompt_eval_duration || 0) / 1e9 });
      planen(tz, () => { V.phase = "pruefen"; kopfZeichnen(); statistikZeichnen(); sparkZeichnen(); });   // Antwort fertig – jetzt wird sie gewertet
    } else if (e.typ === "wertung") {
      planen(tz, () => { V.wertung = e.ok; V.phase = "fertig"; kopfZeichnen(); });
    }
  }
  const geplant = [];
  function planen(t, f) { geplant.push([t, f]); }

  // ---- Darstellung je Token
  function tokenZeigen(tok) {
    const p = tok.p == null ? null : pct(tok.p);
    V.phase = tok.d ? "denkt" : "antwortet";
    const n = V.tokens.filter((x) => x.tz <= tok.tz);
    const letzte = n.slice(-12); if (letzte.length > 2) { const dt = letzte[letzte.length - 1].tz - letzte[0].tz; V.tokS = dt > 0 ? (letzte.length - 1) / dt : V.tokS; }
    V.letzte = tok;
    const span = el("span", { class: "in-tok" + (tok.d ? " denk" : ""), style: p != null ? `--p:${farbeP(p)}` : "",
      title: (p != null ? `${sichtbarText(tok.t)} · ${zahlDe(p * 100, 1)} %\n` : "") + (tok.alt || []).map(([t, lp]) => `${sichtbarText(t)}  ${zahlDe(pct(lp) * 100, pct(lp) < 0.01 ? 2 : 1)} %`).join("\n") }, sichtbarText(tok.t));
    V.strip.append(span);
    while (V.strip.childElementCount > 400) V.strip.firstElementChild.remove();
    V.strip.scrollTop = V.strip.scrollHeight;
    kandidatenZeichnen(tok);
    if (V.tokens.length % 4 === 0 || tok === V.tokens[V.tokens.length - 1]) { kopfZeichnen(); sparkZeichnen(); statistikZeichnen(); }
  }
  function kandidatenZeichnen(tok) {
    const a = V.aufbau[V.modell];
    const zeilen = (tok.alt?.length ? tok.alt : [[tok.t, tok.p ?? 0]]).map(([t, lp]) => {
      const p = pct(lp), gew = t === tok.t;
      return el("div", { class: "in-k" + (gew ? " gew" : "") }, el("code", {}, sichtbarText(t)), el("i", { style: `width:${Math.max(1.5, p * 100)}%;background:${gew ? farbeP(p) : "rgba(255,255,255,.28)"}` }),
        el("span", {}, (p >= 0.995 ? ">99,5" : zahlDe(p * 100, p < 0.1 ? 2 : 1)) + " %"));
    });
    V.kandidaten.replaceChildren(...[el("small", {}, tok.d ? "Denk-Token · Kandidaten" : "Nächstes Token · Kandidaten"),
      el("div", {}, zeilen),
      a?.wortschatz ? el("small", { class: "in-wort" }, `aus ${zahlDe(a.wortschatz)} möglichen Token`) : null].filter(Boolean));
  }
  function sparkZeichnen() {
    const c = V.spark; if (!c) return; const x = c.getContext("2d"), d = window.devicePixelRatio || 1, w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    const ts = V.tokens.filter((t) => t.tz <= performance.now() / 1000 && t.p != null).slice(-300);
    if (ts.length < 2) return;
    const sx = (i) => (i / (ts.length - 1)) * (w - 2 * d) + d;
    x.beginPath(); x.moveTo(sx(0), h);
    ts.forEach((t, i) => { const e = entropie(t.alt) || 0; x.lineTo(sx(i), h - Math.min(1, e / 3) * (h - 4 * d)); });
    x.lineTo(sx(ts.length - 1), h); x.closePath(); x.fillStyle = "rgba(255,170,80,.22)"; x.fill();
    x.beginPath(); ts.forEach((t, i) => { const y = h - pct(t.p) * (h - 4 * d) - 2 * d; i ? x.lineTo(sx(i), y) : x.moveTo(sx(i), y); });
    x.strokeStyle = "#5fe0a0"; x.lineWidth = 1.5 * d; x.stroke();
    ts.forEach((t, i) => { if (t.d) { x.fillStyle = "rgba(180,140,255,.5)"; x.fillRect(sx(i) - d / 2, h - 3 * d, d, 3 * d); } });
  }
  function statistikZeichnen() {
    const ts = V.tokens.filter((t) => t.tz <= performance.now() / 1000 && t.p != null);
    if (!ts.length) { V.statistik.replaceChildren(); return; }
    const denk = ts.filter((t) => t.d).length, antw = ts.length - denk, verpasst = V.aktuell?.verpasst || 0;
    const p = ts.map((t) => pct(t.p)), schnitt = p.reduce((a, b) => a + b, 0) / p.length;
    const unsicher = ts.filter((t) => !t.d).sort((a, b) => a.p - b.p)[0] || ts.slice().sort((a, b) => a.p - b.p)[0];
    const knapp = ts.filter((t) => pct(t.p) < 0.5).length;
    V.statistik.replaceChildren(...[
      verpasst ? el("span", { class: "in-verpasst", title: "Die Ansicht wurde mitten in dieser Antwort geöffnet – deren Anfang liegt nicht mehr im Puffer. Die Werte gelten ab dem Einstieg." }, `ab Token ${zahlDe(verpasst + 1)} dieser Antwort`) : null,
      el("span", {}, el("b", {}, zahlDe(schnitt * 100, 1) + " %"), " Ø Sicherheit"),
      el("span", {}, el("b", {}, zahlDe(knapp)), " knappe Entscheidungen (< 50 %)"),
      denk ? el("span", {}, el("b", {}, zahlDe(denk)), " Denk-Token") : null,
      el("span", {}, el("b", {}, zahlDe(antw)), " Antwort-Token"),
      unsicher ? el("span", { title: (unsicher.alt || []).map(([t, lp]) => `${sichtbarText(t)} ${zahlDe(pct(lp) * 100, 1)} %`).join("\n") },
        "unsicherste Stelle ", el("code", {}, sichtbarText(unsicher.t)), ` ${zahlDe(pct(unsicher.p) * 100, 1)} %`) : null,
      V.prompt?.n ? el("span", {}, `Prompt ${zahlDe(V.prompt.n)} Token in ${zahlDe(V.prompt.s, 2)} s`) : null].filter(Boolean));
  }

  // ---- Netz zeichnen (Canvas)
  function rahmen() {
    V.raf = 0;
    if (!V.sichtbar || document.hidden) return;
    const jetzt = performance.now() / 1000;
    geplant.sort((a, b) => a[0] - b[0]);
    while (geplant.length && geplant[0][0] <= jetzt) geplant.shift()[1]();
    netz(jetzt);
    V.raf = requestAnimationFrame(rahmen);
  }
  // Lage der Schichten im Canvas – fürs Zeichnen und für den Inspektor (Treffer unter der Maus)
  function lage(a, w, h, d) {
    const n = a.schichten.length, links = 70 * d, rechts = w - 56 * d, oben = 26 * d, unten = h - 24 * d, H = unten - oben;
    const sp = (rechts - links) / n, bw = Math.max(2 * d, Math.min(sp * 0.62, 22 * d));
    return { n, links, rechts, oben, unten, H, sp, bw, lx: (i) => links + sp * (i + 0.5), ein: 36 * d, aus: w - 30 * d };
  }
  function netz(jetzt) {
    const c = V.canvas, x = c.getContext("2d"), d = window.devicePixelRatio || 1, w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    const a = V.aufbau[V.modell];
    if (!a) { x.fillStyle = "rgba(255,255,255,.5)"; x.font = `${13 * d}px system-ui`; x.fillText(T(V.modell ? "lese den Aufbau des Modells …" : "wartet auf die erste Antwort …"), 16 * d, h / 2); return; }
    const { n, oben, unten, H, bw, lx } = lage(a, w, h, d);
    const maxP = Math.max(...a.schichten.map((s) => Object.values(s.parameter).reduce((p, q) => p + q, 0)));
    // Laufposition aller Impulse: Token k läuft im Zeitraum [tz, tz + dauer] von der Einbettung bis zur Ausgabe
    const aktiv = [];
    V.pulse = V.pulse.filter((t) => t.tz + t.dauer + 0.6 > jetzt);
    for (const t of V.pulse) { const f = (jetzt - t.tz) / t.dauer; if (f >= -0.02 && f <= 1.25) aktiv.push([t, f]); }
    // Prompt-Phase: alle Schichten lesen parallel (echter Zeitraum zwischen Anfrage und erstem Token)
    const liest = V.prompt && !V.prompt.bis && V.phase === "laedt";
    const glut = new Float32Array(n);
    for (const [t, f] of aktiv) { const pos = f * (n + 1) - 0.5; for (let i = Math.max(0, Math.floor(pos - 2)); i <= Math.min(n - 1, Math.ceil(pos + 2)); i++) glut[i] = Math.max(glut[i], Math.max(0, 1 - Math.abs(i - pos) / 1.6)); }
    // Residual-Strom
    x.strokeStyle = "rgba(120,170,255,.16)"; x.lineWidth = 1 * d;
    x.beginPath(); x.moveTo(30 * d, oben + H / 2); x.lineTo(w - 20 * d, oben + H / 2); x.stroke();
    // Einbettung / Ausgabe
    const kasten = (xx, titel, fuell) => { x.fillStyle = fuell; x.beginPath(); x.roundRect(xx - 7 * d, oben, 14 * d, H, 5 * d); x.fill(); x.save(); x.translate(xx, unten + 14 * d); x.fillStyle = "rgba(255,255,255,.55)"; x.font = `${10 * d}px system-ui`; x.textAlign = "center"; x.fillText(titel, 0, 0); x.restore(); };
    kasten(36 * d, T("Einbettung"), liest ? `rgba(255,190,90,${0.35 + 0.3 * Math.sin(jetzt * 8) ** 2})` : "rgba(255,190,90,.35)");
    kasten(w - 30 * d, T("Ausgabe"), `rgba(95,224,160,${0.3 + 0.6 * Math.max(...aktiv.map(([, f]) => f > 0.92 && f < 1.15 ? 1 - Math.abs(f - 1.03) * 6 : 0), 0)})`);
    // Schichten
    for (let i = 0; i < n; i++) {
      const s = a.schichten[i], p = s.parameter, mix = (p.attention || 0) + (p.ssm || 0), ffn = p.ffn || 0, ges = mix + ffn || 1;
      const hs = H * (0.55 + 0.45 * ges / maxP), y0 = oben + (H - hs) / 2, hMix = hs * (mix / ges), xx = lx(i) - bw / 2;
      const g = glut[i] + (liest ? 0.35 + 0.25 * Math.sin(jetzt * 6 + i * 0.3) : 0);
      x.globalAlpha = 0.38 + 0.62 * Math.min(1, g);
      x.fillStyle = FARBE[s.typ] || FARBE.attention; x.beginPath(); x.roundRect(xx, y0, bw, hMix - 1 * d, 3 * d); x.fill();
      // Köpfe als Streifen (echte Anzahl), KV-Gruppen heller
      if (s.koepfe && bw > 5 * d) { x.fillStyle = "rgba(0,0,0,.25)"; const k = s.koepfe, gr = s.kv_koepfe ? k / s.kv_koepfe : k;
        for (let j = 1; j < k; j++) { const yy = y0 + (hMix - 1 * d) * j / k; x.fillRect(xx, yy, bw, j % gr === 0 ? 1.4 * d : 0.5 * d); } }
      // FFN: dicht oder Experten-Raster
      const yf = y0 + hMix, hf = hs - hMix;
      if (s.moe && a.experten) { const e = a.experten, sp2 = Math.ceil(Math.sqrt(e * bw / hf)), z = Math.ceil(e / sp2), cw = bw / sp2, ch = hf / z;
        x.fillStyle = FARBE.moe; for (let j = 0; j < e; j++) x.fillRect(xx + (j % sp2) * cw + 0.4 * d, yf + Math.floor(j / sp2) * ch + 0.4 * d, Math.max(0.6, cw - 0.8 * d), Math.max(0.6, ch - 0.8 * d));
      } else { x.fillStyle = FARBE.ffn; x.beginPath(); x.roundRect(xx, yf, bw, hf, 3 * d); x.fill(); }
      if (g > 0.05) { x.globalAlpha = Math.min(0.9, g) * 0.9; x.shadowColor = "#fff"; x.shadowBlur = 14 * d; x.strokeStyle = "rgba(255,255,255,.85)"; x.lineWidth = 1.2 * d;
        x.beginPath(); x.roundRect(xx, y0, bw, hs, 3 * d); x.stroke(); x.shadowBlur = 0; }
      x.globalAlpha = 1;
      if (n <= 64 && (i % Math.ceil(n / 16) === 0 || i === n - 1)) { x.fillStyle = "rgba(255,255,255,.45)"; x.font = `${9 * d}px system-ui`; x.textAlign = "center"; x.fillText(String(i + 1), lx(i), unten + 14 * d); }
    }
    // Inspektor-Auswahl hervorheben
    if (V.wahl != null) {
      const rand = V.wahl === "ein" || V.wahl === "aus", xx = V.wahl === "ein" ? 36 * d : V.wahl === "aus" ? w - 30 * d : lx(V.wahl), b = rand ? 14 * d : bw;
      x.strokeStyle = "#ffd36b"; x.lineWidth = 2 * d; x.beginPath(); x.roundRect(xx - b / 2 - 3 * d, oben - 4 * d, b + 6 * d, H + 8 * d, 5 * d); x.stroke();
    }
    // Impulse: Punkt im Residual-Strom, Farbe nach Wahrscheinlichkeit (Denk-Token violett)
    for (const [t, f] of aktiv) {
      const xx = 36 * d + (w - 66 * d) * Math.min(1, Math.max(0, f)), alpha = f > 1 ? Math.max(0, 1 - (f - 1) * 4) : 1;
      x.globalAlpha = alpha; x.fillStyle = t.d ? FARBE.denken : farbeP(pct(t.p ?? 0)); x.shadowColor = x.fillStyle; x.shadowBlur = 16 * d;
      x.beginPath(); x.arc(xx, oben + H / 2, 4.5 * d, 0, 7); x.fill(); x.shadowBlur = 0; x.globalAlpha = 1;
    }
    // Legende
    const typen = [...new Set(a.schichten.map((s) => s.typ))];
    x.font = `${10.5 * d}px system-ui`; x.textAlign = "left"; let lx2 = 70 * d;
    for (const k of [...typen, a.experten ? "moe" : "ffn"]) { x.fillStyle = FARBE[k]; x.fillRect(lx2, 8 * d, 9 * d, 9 * d); x.fillStyle = "rgba(255,255,255,.7)";
      const t = T(k === "moe" ? `Experten (${a.experten_aktiv} von ${a.experten} je Token)` : k === "ffn" ? "Feed-Forward" : TYP_NAME[k] || k); x.fillText(t, lx2 + 13 * d, 16.5 * d); lx2 += x.measureText(t).width + 30 * d; }
    if (liest) { x.fillStyle = "rgba(255,210,140,.9)"; x.textAlign = "right"; x.fillText(T("liest den Prompt – alle Schichten gleichzeitig"), w - 12 * d, 16.5 * d); }
  }

  // ---- Schicht-Inspektor: echte Daten der Modelldatei zur Schicht unter der Maus / per Pfeiltaste / per Tippen
  const ERKL = {
    attention: "Jedes Token schaut per Attention auf alle bisherigen Token im Kontext und holt sich von dort Informationen.",
    lokal: "Attention nur über ein Fenster der letzten Token (Sliding Window) – spart Speicher, sieht dafür nicht den ganzen Kontext.",
    linear: "Statt jedes frühere Token einzeln anzuschauen, fasst die Schicht den bisherigen Text in einem festen Zustand zusammen und aktualisiert ihn mit jedem Token.",
    ssm: "Zustandsraum-Schicht ohne Attention: trägt einen komprimierten Zustand des bisherigen Textes weiter und aktualisiert ihn mit jedem Token.",
  };
  // Namen nach der allgemeinen llama.cpp-Konvention (gilt für jede GGUF-Datei), nicht je Modell eingetragen
  const TENSOR = [[/^attn_qkv$/, "Query, Key und Value zusammen"], [/^attn_q$/, "Query"], [/^attn_k$/, "Key"], [/^attn_v$/, "Value"], [/^attn_output$/, "Attention-Ausgabe"],
    [/^attn_gate$/, "Attention-Gate"], [/^ffn_gate_inp$/, "Router (wählt die Experten)"], [/^ffn_(up|gate|down)_exps$/, "Experten"], [/^ffn_(up|gate|down)_shexp$/, "geteilter Experte"],
    [/^ffn_up$/, "Feed-Forward hoch"], [/^ffn_gate$/, "Feed-Forward-Gate"], [/^ffn_down$/, "Feed-Forward runter"], [/^ssm_in$/, "Zustand: Eingang"], [/^ssm_out$/, "Zustand: Ausgang"],
    [/^ssm_conv1d$/, "Zustand: Faltung"], [/^ssm_(alpha|beta)$/, "Zustand: Gates"], [/^ssm_/, "Zustand"], [/^token_embd$/, "Einbettungs-Matrix"], [/^output$/, "Ausgabe-Matrix"]];
  const tensorName = (n) => (TENSOR.find(([re]) => re.test(n.replace(/\.(weight|bias)$/, ""))) || [, ""])[1];
  const form = (f) => (f || []).map((z) => zahlDe(z)).join(" × ");
  const GRUPPE = { attention: "Attention", ssm: "Zustand (SSM)", ffn: "Feed-Forward", norm: "Normierung", sonst: "Sonstiges" };

  function trefferBei(ev) {
    const a = V.aufbau[V.modell]; if (!a) return null;
    const c = V.canvas, d = window.devicePixelRatio || 1, r = c.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (c.width / r.width), py = (ev.clientY - r.top) * (c.height / r.height);
    const L = lage(a, c.width, c.height, d);
    if (py < L.oben - 8 * d || py > L.unten + 18 * d) return null;
    if (Math.abs(px - L.ein) <= 14 * d) return "ein";
    if (Math.abs(px - L.aus) <= 14 * d) return "aus";
    const i = Math.round((px - L.links) / L.sp - 0.5);
    return i >= 0 && i < L.n && Math.abs(px - L.lx(i)) <= Math.max(L.sp / 2, 4 * d) ? i : null;
  }
  function waehle(w, fest = V.fest) {
    V.fest = w != null && fest;
    if (w === V.wahl) return;
    V.wahl = w;
    inspektorZeichnen();
  }
  function inspektorEreignisse() {
    const c = V.canvas;
    c.addEventListener("pointermove", (ev) => { if (ev.pointerType === "mouse" && !V.fest) waehle(trefferBei(ev)); });
    c.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse" && !V.fest) waehle(null); });
    c.addEventListener("click", (ev) => { const t = trefferBei(ev); if (t == null || (V.fest && t === V.wahl)) waehle(null, false); else waehle(t, true); });
    c.addEventListener("keydown", (ev) => {
      const a = V.aufbau[V.modell]; if (!a) return;
      const folge = ["ein", ...a.schichten.map((_, i) => i), "aus"], pos = V.wahl == null ? -1 : folge.indexOf(V.wahl);
      let neu;
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") neu = folge[Math.min(folge.length - 1, pos + 1)];
      else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") neu = folge[Math.max(0, pos < 0 ? 0 : pos - 1)];
      else if (ev.key === "Home") neu = folge[0];
      else if (ev.key === "End") neu = folge[folge.length - 1];
      else if (ev.key === "Escape") { if (V.wahl != null) { waehle(null, false); ev.preventDefault(); } return; }
      else return;
      ev.preventDefault(); waehle(neu, true);
    });
  }
  const zeile = (k, v) => el("div", { class: "in-i-z" }, el("span", {}, k), el("b", {}, v));
  function tensorTabelle(ts) {
    return el("div", { class: "in-i-tabrahmen" }, el("table", { class: "in-i-tab" },
      el("tr", {}, el("th", {}, "Gewichte"), el("th", {}, "Form"), el("th", {}, "Typ"), el("th", {}, "Parameter")),
      ts.map((t) => el("tr", {}, el("td", { title: t.name }, el("code", { translate: "no" }, t.name.replace(/\.(weight|bias)$/, "")), tensorName(t.name) ? el("small", {}, tensorName(t.name)) : null),
        el("td", { translate: "no" }, form(t.form)), el("td", { translate: "no" }, t.typ || "?"), el("td", {}, gross(t.parameter))))));
  }
  function inspektorZeichnen() {
    const box = V.insp, a = V.aufbau[V.modell];
    if (!box) return;
    if (V.wahl == null || !a) { box.hidden = true; box.replaceChildren(); return; }
    const schliessen = el("button", { class: "in-i-zu", title: "Schließen (Esc)", "aria-label": "Schließen", onclick: () => { waehle(null, false); V.canvas.focus(); } }, "×");
    let teile;
    if (V.wahl === "ein" || V.wahl === "aus") {
      const t = V.wahl === "ein" ? a.einbettung : a.ausgabe, gebunden = V.wahl === "aus" && !!a.ausgabe?.gebunden;
      teile = [el("div", { class: "in-i-kopf" }, el("b", {}, V.wahl === "ein" ? "Einbettung" : "Ausgabe"), schliessen),
        el("p", {}, V.wahl === "ein" ? "Jedes Token wird hier in einen Vektor übersetzt – eine Zeile dieser Matrix pro Token im Wortschatz."
          : "Am Ende wird der Vektor mit dieser Matrix in einen Wert für jedes Token im Wortschatz umgerechnet – daraus entstehen die Wahrscheinlichkeiten der Kandidaten."),
        el("div", { class: "in-i-fakten" },
          a.wortschatz ? zeile("Wortschatz", zahlDe(a.wortschatz) + " Token") : null,
          a.breite ? zeile("Breite", zahlDe(a.breite)) : null,
          V.wahl === "aus" ? zeile("Eigene Matrix", gebunden ? "nein – dieselbe wie die Einbettung (gebunden)" : "ja") : null),
        t ? tensorTabelle([t]) : el("p", {}, "Keine Gewichte in der Modelldatei gefunden.")];
    } else {
      const s = a.schichten[V.wahl], p = s.parameter || {}, summe = Object.values(p).reduce((x, y) => x + y, 0);
      // Kopfgröße aus der echten Form der Key-Matrix (Spalten ÷ Key/Value-Köpfe); die Query-Matrix enthält bei manchen Modellen noch ein Gate
      const k = (s.tensoren || []).find((t) => /^attn_k(\.weight)?$/.test(t.name));
      const kopfDim = k && s.kv_koepfe ? Math.round((k.form?.[1] || 0) / s.kv_koepfe) : s.koepfe ? a.kopf_dim : null;
      const erkl = [ERKL[s.typ] || ""];
      if (s.typ === "lokal" && a.sliding_window) erkl.push(`Fenster: ${zahlDe(a.sliding_window)} Token.`);
      if (s.moe && a.experten) {
        erkl.push(`Danach wählt ein Router je Token ${a.experten_aktiv} von ${a.experten} Experten-Netzen.`);
        if (s.geteilter_experte) erkl.push("Dazu rechnet immer ein geteilter Experte.");
        erkl.push("Welche Experten gewählt werden, gibt Ollama nicht heraus.");
      } else erkl.push("Danach verarbeitet ein Feed-Forward-Netz jedes Token einzeln.");
      teile = [el("div", { class: "in-i-kopf" }, el("b", {}, `Schicht ${V.wahl + 1} von ${a.schichten.length}`),
          el("span", { class: "in-i-typ", style: `--f:${FARBE[s.typ] || FARBE.attention}` }, TYP_NAME[s.typ] || s.typ), schliessen),
        el("p", {}, erkl.filter(Boolean).flatMap((t, i) => (i ? [" ", t] : [t]))),
        el("div", { class: "in-i-fakten" },
          s.koepfe ? zeile("Attention-Köpfe", String(s.koepfe)) : null,
          s.kv_koepfe ? zeile("Key/Value-Köpfe", String(s.kv_koepfe)) : null,
          kopfDim ? zeile("Kopfgröße", zahlDe(kopfDim)) : null,
          s.moe && a.experten ? zeile("Experten", `${a.experten_aktiv} von ${a.experten} je Token`) : null,
          ...Object.entries(p).filter(([, v]) => v).sort((x, y) => y[1] - x[1]).map(([k, v]) => zeile(GRUPPE[k] || k, `${gross(v)} · ${s.quant?.[k] || "?"}`)),
          zeile("Parameter gesamt", gross(summe))),
        tensorTabelle((s.tensoren || []).filter((t) => !/norm|output_scale/.test(t.name))),
        p.norm ? el("small", { class: "in-i-fuss" }, `Normierungs-Vektoren (${zahlDe(p.norm)} Werte) nicht einzeln aufgeführt.`) : null];
    }
    box.replaceChildren(...teile.filter(Boolean));
    // neben die Spalte legen: rechts davon, in der rechten Hälfte links davon (schmale Breite: volle Breite)
    const c = V.canvas, d = window.devicePixelRatio || 1, L = lage(a, c.width, c.height, d), r = c.getBoundingClientRect();
    const xPx = (V.wahl === "ein" ? L.ein : V.wahl === "aus" ? L.aus : L.lx(V.wahl)) * r.width / c.width;
    box.hidden = false;
    box.classList.toggle("links", xPx > r.width / 2);
    box.style.setProperty("--x", Math.round(xPx) + "px");
  }

  // ---- von außen: bei jedem Neuzeichnen des Fortschritts
  window.Innen = {
    _v: V,
    zeige(job) {
      const box = document.getElementById("ar-innen"); if (!box) return;
      const an = !!job?.laeuft;
      box.hidden = !an;
      if (!an) { V.sichtbar = false; clearInterval(V.timer); V.timer = null; return; }
      bauen();
      if (!V.sichtbar) { V.sichtbar = true; holen(); V.timer = setInterval(holen, 300); groesse(); }
      if (job.modell && job.modell !== V.modell && !V.antwort) { V.modell = job.modell; aufbauHolen(job.modell); kopfZeichnen(); }
      if (!V.raf) V.raf = requestAnimationFrame(rahmen);
    },
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && V.sichtbar && !V.raf) V.raf = requestAnimationFrame(rahmen); });
})();
