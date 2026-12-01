/* Blick ins Modell – Live-Ansicht während eines Benchmarks. Nur echte Daten:
   · Aufbau aus der GGUF-Datei (api/innen/aufbau): Schichten mit Typ, Köpfen, Parametern, Experten, Quantisierung
   · jedes erzeugte Token mit echter Wahrscheinlichkeit und den nächstbesten Kandidaten (api/innen/live, Ollama-logprobs)
   · Zeitpunkte: Impulse laufen im echten Takt der Token durch die Schichten (Wiedergabe mit kurzer Verzögerung)
   Nicht dargestellt, weil Ollama es nicht herausgibt: Aktivierungen einzelner Neuronen, Attention-Gewichte, gewählte Experten. */
(() => {
  const T = (s) => (window.SPRACHE ? window.SPRACHE.t(s) : s);
  const V = { seq: 0, aufbau: {}, laedt: {}, modell: null, tokens: [], antwort: null, letzte: null, pulse: [], offset: 0, timer: null, raf: 0, box: null,
              canvas: null, strip: null, spark: null, kopf: null, statistik: null, phase: "warten", wertung: null, prompt: null, sichtbar: false, tokS: null };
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
    V.canvas = el("canvas", { class: "in-netz", "aria-label": "Schichten des Modells mit den Token, die gerade hindurchlaufen" });
    V.kandidaten = el("div", { class: "in-kand" });
    V.strip = el("div", { class: "in-strip", translate: "no" });
    V.spark = el("canvas", { class: "in-spark", height: 56 });
    V.statistik = el("div", { class: "in-stat" });
    box.replaceChildren(el("div", { class: "in-karte" }, V.kopf,
      el("div", { class: "in-buehne" }, V.canvas, V.kandidaten),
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
    try { V.aufbau[tag] = await api("api/innen/aufbau?modell=" + encodeURIComponent(tag)); kopfZeichnen(); } catch { V.laedt[tag] = false; }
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
    const phase = { warten: "wartet", laedt: "liest den Prompt", denkt: "denkt", antwortet: "antwortet", fertig: "fertig" }[V.phase] || V.phase;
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
      const ans = { modell: e.modell, titel: e.titel, start: tz, tokens: [], denken: e.denken, prompt: { start: tz }, wertung: null };
      V.eingang = ans;   // neue Token gehören ab jetzt zu dieser Antwort – angezeigt wird sie erst zu ihrem Zeitpunkt
      planen(tz, () => { V.aktuell = ans; V.modell = ans.modell; V.tokens = ans.tokens; V.prompt = ans.prompt; V.wertung = null; V.phase = "laedt";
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
      planen(tz, () => { V.phase = "fertig"; kopfZeichnen(); statistikZeichnen(); sparkZeichnen(); });
    } else if (e.typ === "wertung") {
      planen(tz, () => { V.wertung = e.ok; kopfZeichnen(); });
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
    const denk = ts.filter((t) => t.d).length, antw = ts.length - denk;
    const p = ts.map((t) => pct(t.p)), schnitt = p.reduce((a, b) => a + b, 0) / p.length;
    const unsicher = ts.filter((t) => !t.d).sort((a, b) => a.p - b.p)[0] || ts.slice().sort((a, b) => a.p - b.p)[0];
    const knapp = ts.filter((t) => pct(t.p) < 0.5).length;
    V.statistik.replaceChildren(...[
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
  function netz(jetzt) {
    const c = V.canvas, x = c.getContext("2d"), d = window.devicePixelRatio || 1, w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    const a = V.aufbau[V.modell];
    if (!a) { x.fillStyle = "rgba(255,255,255,.5)"; x.font = `${13 * d}px system-ui`; x.fillText(T(V.modell ? "lese den Aufbau des Modells …" : "wartet auf die erste Antwort …"), 16 * d, h / 2); return; }
    const n = a.schichten.length, links = 70 * d, rechts = w - 56 * d, oben = 26 * d, unten = h - 24 * d, H = unten - oben;
    const sp = (rechts - links) / n, bw = Math.max(2 * d, Math.min(sp * 0.62, 22 * d));
    const maxP = Math.max(...a.schichten.map((s) => Object.values(s.parameter).reduce((p, q) => p + q, 0)));
    const lx = (i) => links + sp * (i + 0.5);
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
