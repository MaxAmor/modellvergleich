"use strict";
/* Blick ins Netz – every number the model computes while it writes, real data only.
   Source: the Blick engine (engine/, llama.cpp) runs the same GGUF file as Ollama and records every node of the compute graph.
   · overview per token: every node, each square = one real value (large nodes: the value with the largest magnitude of a group)
   · click a node: all of its values exactly (float32), hover = the exact number
   · timeline like a video: live, slower down to 1/500, pause, step, rewind – old tokens are recomputed exactly and checked by checksum
   · nothing is fetched or computed while the view is hidden; hiding frees the model in the engine
   Generic: layers, names and operations come from the model's compute graph at runtime – no model-specific code. */
(() => {
  const T = (s) => (window.I18N ? window.I18N.t(s) : s);
  const fmt = (x, n = 0) => x == null || !isFinite(x) ? String(x) : Number(x).toLocaleString(window.I18N?.locale || "de-DE", { maximumFractionDigits: n, minimumFractionDigits: n });
  const big = (x) => x >= 1e9 ? fmt(x / 1e9, 1) + " Mrd." : x >= 1e6 ? fmt(x / 1e6, 1) + " Mio." : x >= 1e4 ? fmt(x / 1e3, 0) + " Tsd." : fmt(x);
  const exact = (v) => !isFinite(v) ? (v > 0 ? "+∞" : v < 0 ? "−∞" : "NaN") : Math.abs(v) >= 1e-4 && Math.abs(v) < 1e6 ? v.toPrecision(8).replace(/\.?0+$/, "") : v.toExponential(6);
  const visibleText = (t) => (t ?? "").replace(/\n/g, "⏎").replace(/\t/g, "⇥").replace(/^ /, "·") || "∅";
  const tok = (t) => el("span", { translate: "no", class: "nv-q" }, "„" + visibleText(t) + "“");
  const SPEEDS = [[1, "1×"], [0.25, "¼×"], [0.05, "1/20×"], [0.01, "1/100×"], [0.002, "1/500×"]];
  const CELL_ROWS = 10;            // squares per node block, vertically
  const MAX_CACHE = 160;           // overviews kept in the browser
  const LIVE_FETCH_GAP_MS = 150;   // live: at most ~6 overviews per second over the network
  const POLL_MS = 400;
  const KEEPALIVE_MS = 30000;      // the engine frees the model after 2 min without a request

  // explanations by graph operation (ggml) – valid for every model; names add detail where the model names its nodes
  const OPS = {
    GET_ROWS: ["Nachschlagen", "liest Zeilen aus einer Tabelle: beim Eingang den gelernten Vektor jedes Tokens, sonst gespeicherte Zustände"],
    MUL_MAT: ["Matrix × Vektor", "multipliziert mit gelernten Gewichten – hier entstehen neue Merkmale; jede Zahl ist eine gewichtete Summe aus Tausenden Eingängen"],
    MUL: ["Mal (elementweise)", "multipliziert Zahl für Zahl, z. B. mit gelernten Skalen nach dem Normieren oder mit einem Tor (Gate)"],
    ADD: ["Plus", "addiert zwei Vektoren – meist das Ergebnis einer Schicht auf den Hauptstrom (Residual)"],
    RMS_NORM: ["Normieren", "bringt den Vektor auf eine feste Größe, damit die Zahlen von Schicht zu Schicht nicht explodieren"],
    NORM: ["Normieren", "zieht den Mittelwert ab und teilt durch die Streuung"],
    L2_NORM: ["Normieren (L2)", "teilt durch die Länge des Vektors"],
    SOFT_MAX: ["Softmax", "wandelt Werte in Anteile um, die zusammen 1 ergeben – bei Attention: wie stark jedes frühere Token beachtet wird"],
    ROPE: ["Position eindrehen", "dreht Paare von Zahlen um einen Winkel, der von der Position des Tokens abhängt – so weiß das Modell, wo es steht"],
    SCALE: ["Skalieren", "multipliziert mit einer festen Zahl"],
    SILU: ["Aktivierung (SiLU)", "lässt positive Werte durch und dämpft negative – das macht das Netz nichtlinear"],
    GELU: ["Aktivierung (GELU)", "lässt positive Werte durch und dämpft negative"],
    SIGMOID: ["Sigmoid", "drückt Werte zwischen 0 und 1 – ein Tor, das bestimmt, wie viel durchgelassen wird"],
    SOFTPLUS: ["Softplus", "macht Werte positiv (glatte Version von max(0, x))"],
    SWIGLU: ["SwiGLU", "die Neuronen des Feed-Forward-Teils: ein Zweig (Aktivierung) schaltet den anderen frei"],
    GEGLU: ["GeGLU", "die Neuronen des Feed-Forward-Teils: ein Zweig schaltet den anderen frei"],
    GLU: ["GLU", "ein Zweig schaltet den anderen frei"],
    CONCAT: ["Aneinanderhängen", "hängt zwei Blöcke von Zahlen aneinander"],
    SSM_CONV: ["Faltung", "mischt jedes Token mit den wenigen direkt davor (kurzes Gedächtnis)"],
    SSM_SCAN: ["Zustand (Mamba)", "aktualisiert den laufenden Gedächtnis-Zustand Token für Token"],
    GATED_DELTA_NET: ["Gedächtnis-Zustand", "lineare Attention: ein Zustand pro Kopf wird mit jedem Token korrigiert (Delta-Regel) und dann abgefragt – Ausgabe und neuer Zustand"],
    RWKV_WKV6: ["Zustand (RWKV)", "aktualisiert den laufenden Gedächtnis-Zustand"], RWKV_WKV7: ["Zustand (RWKV)", "aktualisiert den laufenden Gedächtnis-Zustand"],
    FILL: ["Füllen", "setzt einen Speicherbereich auf einen festen Wert (z. B. leerer Zustand vor dem ersten Token)"],
    DUP: ["Kopie", "kopiert Werte"], EXP: ["Exponential", "e hoch x"], SQR: ["Quadrat", "x²"], SQRT: ["Wurzel", "√x"], TANH: ["tanh", "drückt Werte zwischen −1 und 1"],
    ARGSORT: ["Sortieren", "bei Mixture-of-Experts: welche Experten am besten passen"], TOP_K: ["Top-k", "wählt die besten Experten"],
    MUL_MAT_ID: ["Experten-Matrix", "Mixture of Experts: nur die gewählten Experten rechnen"], SUM_ROWS: ["Summe", "addiert Zeilen"], DIV: ["Geteilt", "teilt elementweise"],
    PAD: ["Auffüllen", "hängt Nullen an, damit die Größe passt"], CLAMP: ["Begrenzen", "schneidet Werte an einer Unter- und Obergrenze ab"],
    FLASH_ATTN_EXT: ["Attention (verschmolzen)", "Attention in einem Schritt – die Gewichte selbst wären unsichtbar, darum rechnet die Engine ohne"],
  };
  const NAMES = {   // llama.cpp node names (shared by all models it supports)
    inp_embd: "Eingangs-Vektoren der Token", "model.input_embed": "Eingangs-Vektoren der Token", attn_norm: "normierter Eingang der Attention",
    Qcur: "Query: wonach dieses Token sucht", Kcur: "Key: womit ein Token gefunden wird", Vcur: "Value: was ein Token weitergibt",
    kq: "Ähnlichkeit Query·Key für jedes frühere Token (vor Softmax)", kq_soft_max: "Attention-Gewichte: wie stark jedes frühere Token beachtet wird (je Kopf)",
    kqv: "gewichtete Mischung der Values", kqv_out: "Ergebnis aller Köpfe", attn_output: "Ergebnis der Attention", attn_out: "Ergebnis der Attention",
    ffn_inp: "Hauptstrom nach der Attention", attn_residual: "Hauptstrom nach der Attention", ffn_norm: "normierter Eingang des Feed-Forward-Teils",
    attn_post_norm: "normierter Eingang des Feed-Forward-Teils", ffn_gate: "Tor-Zweig des Feed-Forward-Teils", ffn_up: "Wert-Zweig des Feed-Forward-Teils",
    ffn_swiglu: "die Neuronen des Feed-Forward-Teils", ffn_geglu: "die Neuronen des Feed-Forward-Teils", ffn_out: "Ergebnis des Feed-Forward-Teils",
    l_out: "Hauptstrom am Ende der Schicht (Residual)", result_norm: "normierter Endzustand", result_output: "Logits: eine Zahl für jedes mögliche nächste Token",
    linear_attn_out: "Ergebnis der linearen Attention", conv_output_silu: "Faltung nach Aktivierung", beta_sigmoid: "Lernrate der Delta-Regel je Kopf",
    gate: "Vergessen-Tor je Kopf", z: "Tor-Zweig der Ausgabe", gate_sigmoid: "Tor der Attention-Ausgabe", attn_gated: "Attention nach dem Tor",
    ffn_moe_logits: "Experten-Wahl: Punkte je Experte", ffn_moe_probs: "Experten-Wahl: Wahrscheinlichkeiten", ffn_moe_topk: "gewählte Experten", ffn_moe_argsort: "Rangfolge aller Experten für dieses Token (Nummern, bester zuerst)",
    ffn_moe_weights: "Gewicht jedes gewählten Experten", ffn_moe_out: "Ergebnis der gewählten Experten",
  };

  const N = { box: null, on: false, inView: true, model: null, session: 0, status: "idle", error: "", steps: [], schemas: [], layouts: {}, arch: null,
    cache: new Map(), inflight: new Map(), lastLiveFetch: 0, pos: null, selected: null, detail: null, hover: null, verified: 0, recomputed: 0, failed: 0,
    play: { step: 0, t: 0, playing: true, live: true, speed: 1 }, raf: 0, lastFrame: 0, pollTimer: 0, keepTimer: 0, onText: null, text: "", B: 128, dpr: 1 };

  /* ---------------------------------------------------------------- layout (generic, from the graph) */
  function rowOf(nodes) {
    // explicit layer from the name ("ffn_up-3"), else "_l3" in the name, else the layer of the next named node; before the first → input, after the last → output
    const explicit = nodes.map((n) => n.layer >= 0 ? n.layer : (/_l(\d+)\b/.exec(n.name)?.[1] != null ? +/_l(\d+)\b/.exec(n.name)[1] : -1));
    const first = explicit.findIndex((l) => l >= 0), last = explicit.length - 1 - [...explicit].reverse().findIndex((l) => l >= 0);
    const rows = new Array(nodes.length);
    let next = -1;
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (explicit[i] >= 0) next = explicit[i];
      rows[i] = first < 0 ? "in" : i < first && explicit[i] < 0 ? "in" : i > last ? "out" : explicit[i] >= 0 ? explicit[i] : next;
    }
    return rows;
  }
  function sliceCount(n, pos) {
    if (pos < 0 || n.token_dim < 1) return n.count;
    return n.count / n.ne[n.token_dim];
  }
  function layoutFor(schemaId, pos, width) {
    const key = `${schemaId}:${pos}:${Math.round(width)}`;
    if (N.layouts[key]) return N.layouts[key];
    const nodes = N.schemas[schemaId]; if (!nodes) return null;
    const rows = rowOf(nodes), order = [];
    rows.forEach((r) => { if (!order.includes(r)) order.push(r); });
    const sorted = ["in", ...order.filter((r) => r !== "in" && r !== "out").sort((a, b) => a - b), "out"].filter((r) => order.includes(r));
    const LABEL = 92, GAP = 2, avail = Math.max(200, width - LABEL - 8);
    // largest bins (detail) for which the widest row still fits with one pixel per square
    let B = 512, cell = 1;
    for (const b of [512, 256, 128, 64, 32, 16]) {
      B = b;
      const widest = Math.max(...sorted.map((r) => nodes.reduce((w, n, i) => rows[i] === r ? w + Math.ceil(Math.min(sliceCount(n, pos), b) / CELL_ROWS) + GAP : w, 0)));
      if (widest <= avail) { cell = Math.max(1, Math.min(3, Math.floor(avail / widest))); break; }
    }
    const rowH = CELL_ROWS * cell + 6, blocks = [];
    sorted.forEach((r, ri) => {
      let x = LABEL;
      nodes.forEach((n, i) => {
        if (rows[i] !== r) return;
        const bins = Math.min(sliceCount(n, pos), B), cols = Math.ceil(bins / CELL_ROWS);
        blocks.push({ i, row: r, x, y: 4 + ri * rowH, w: cols * cell, h: CELL_ROWS * cell, cols, bins });
        x += cols * cell + GAP * cell;
      });
    });
    const layout = { rows: sorted, rowH, cell, B, blocks, height: 8 + sorted.length * rowH, LABEL };
    N.layouts[key] = layout;
    return layout;
  }
  const rowLabel = (r) => r === "in" ? "Eingang" : r === "out" ? "Ausgang" : `Schicht ${r}`;
  const KIND = { attention: ["#4da3ff", "volle Attention"], sliding: ["#38c5d8", "Sliding-Window-Attention"], linear: ["#a07cff", "lineare Attention (Zustand)"], ssm: ["#c76cf0", "Mamba (Zustand)"] };
  const rowKind = (r) => KIND[N.arch?.layers?.[r]?.kind] || null;

  /* ---------------------------------------------------------------- data */
  const stepPos = (step) => step === 0 ? (N.pos ?? (N.steps[0]?.input.length || 1) - 1) : -1;
  const cacheKey = (step, pos, B) => `${N.session}:${step}:${pos}:${B}`;
  async function overview(step, priority = false) {
    const pos = stepPos(step), lay = currentLayout(step); if (!lay) return null;
    const key = cacheKey(step, pos, lay.B);
    if (N.cache.has(key)) { const v = N.cache.get(key); N.cache.delete(key); N.cache.set(key, v); return v; }
    if (N.inflight.has(key)) return priority ? N.inflight.get(key) : null;
    if (!priority && N.inflight.size >= 2) return null;
    const session = N.session;
    const p = fetch(`api/net/overview?step=${step}&pos=${pos}&bins=${lay.B}`, { cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Fehler " + r.status);
      const buf = await r.arrayBuffer(), len = new DataView(buf).getUint32(0, true);
      const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
      const data = new Int8Array(buf, 4 + len);
      N.busy = false;
      if (header.recomputed) { if (header.verified) N.verified++; else N.failed++; N.recomputed++; }
      const v = { header, data, step, pos };
      if (session === N.session) { N.cache.set(key, v); while (N.cache.size > MAX_CACHE) N.cache.delete(N.cache.keys().next().value); }
      return v;
    }).catch((e) => { N.busy = e.message.startsWith("busy"); if (!N.busy) N.error = e.message; return null; }).finally(() => { N.inflight.delete(key); N.dirty = true; });
    N.inflight.set(key, p);
    return priority ? p : null;
  }
  const cached = (step) => { const lay = currentLayout(step); return lay ? N.cache.get(cacheKey(step, stepPos(step), lay.B)) : null; };
  function currentLayout(step) {
    const s = N.steps[step]; if (!s || !N.canvas) return null;
    return layoutFor(s.schema, stepPos(step), N.canvas.clientWidth || 800);
  }

  async function poll() {
    clearTimeout(N.pollTimer);
    if (!active()) return;
    try {
      const j = await api(`api/net/session?since=${N.steps.length}&schemas=${N.schemas.length}`);
      if (j.session !== N.session) { if (j.session > N.session) resetSession(j.session); else return schedule(); }
      for (const sc of j.schemas) N.schemas[sc.id] = sc.nodes;
      for (const s of j.steps) N.steps[s.i] = s;
      // RAM state of older steps changes (evicted → recomputed on request)
      N.status = j.status; N.error = j.error || (j.status === "error" ? "Fehler" : "");
      if (N.onText) { const text = joinBytes(N.steps.filter((s) => !isEnd(s))); if (text !== N.text) { N.text = text; N.onText(text, j.status); } if (j.status !== "running" && j.status !== "starting") { N.onText(N.text, j.status, true); N.onText = null; } }
      if (N.status !== "running" && N.status !== "starting" && N.detail?.error && N.selected != null) { N.detail = null; loadDetail(); }
      N.dirty = true; renderTokens(); renderStatus();
    } catch (e) { N.error = e.message; renderStatus(); }
    schedule();
  }
  // the answer from the raw bytes of every token: a token can be half of a UTF-8 character (e.g. "×")
  const joinBytes = (steps) => { const hex = steps.map((s) => s.chosen_hex || "").join(""), b = new Uint8Array(hex.length / 2);
    for (let k = 0; k < b.length; k++) b[k] = parseInt(hex.substr(k * 2, 2), 16); return new TextDecoder().decode(b); };
  const isEnd = (s) => /^<\|.*\|>$|^<\/?s>$|^<end_of_turn>$|^<eos>$/.test(s.chosen);
  function schedule() { if (active()) N.pollTimer = setTimeout(poll, N.status === "running" || N.status === "starting" ? POLL_MS : 2500); }
  function resetSession(id) {
    Object.assign(N, { session: id, steps: [], schemas: [], layouts: {}, cache: new Map(), inflight: new Map(), pos: null, selected: null, detail: null, verified: 0, recomputed: 0, failed: 0, text: "" });
    Object.assign(N.play, { step: 0, t: 0, playing: true, live: true });
    if (N.detailBox) N.detailBox.hidden = true;
  }

  /* ---------------------------------------------------------------- playback */
  const stepPeriod = (i) => { const s = N.steps[i], n = N.steps[i + 1]; return n ? Math.max(1e-3, n.t - s.t) : Math.max(1e-3, s?.seconds || 0.05); };
  function tick(now) {
    N.raf = 0;
    if (!active()) return;
    const dt = Math.min(0.25, (now - (N.lastFrame || now)) / 1000); N.lastFrame = now;
    const p = N.play, last = N.steps.length - 1;
    if (last >= 0) {
      if (p.live) {
        // live: show the newest token whose numbers have arrived; fetch the newest at most ~6×/s
        if (now - N.lastLiveFetch > LIVE_FETCH_GAP_MS && N.inflight.size === 0) { N.lastLiveFetch = now; overview(last); }
        let newest = last; while (newest > 0 && !cached(newest)) newest--;
        if (cached(newest) && newest !== p.step) { p.step = newest; p.t = 1e9; N.dirty = true; }
      } else if (p.playing) {
        const have = cached(p.step);
        if (have) {
          p.t += dt * p.speed; N.dirty = true;
          if (p.t >= stepPeriod(p.step)) {
            if (p.step < last) { if (cached(p.step + 1)) { p.step++; p.t = 0; } else overview(p.step + 1); }
            else if (N.status !== "running") { p.playing = false; p.t = stepPeriod(p.step); }
            else { p.live = true; }
          }
        } else overview(p.step);
        for (let k = 1; k <= 3; k++) if (p.step + k <= last && !cached(p.step + k)) { overview(p.step + k); break; }   // read ahead
      } else if (!cached(p.step)) overview(p.step);
    }
    if (N.dirty) { N.dirty = false; draw(); renderTimeline(); renderSide(); }
    N.raf = requestAnimationFrame(tick);
  }
  function wake() { if (active() && !N.raf) { N.lastFrame = 0; N.raf = requestAnimationFrame(tick); } }
  const active = () => N.on && N.inView && !document.hidden;
  function seek(step, t = 0, keepPlaying = true) {
    const p = N.play; p.step = Math.max(0, Math.min(N.steps.length - 1, step)); p.t = t; p.live = false; if (!keepPlaying) p.playing = false;
    overview(p.step, true).then(() => { N.dirty = true; });
    N.dirty = true; if (N.selected != null) loadDetail();
  }

  /* ---------------------------------------------------------------- drawing */
  const BG = [12, 18, 34], POS = [255, 176, 72], NEG = [77, 163, 255];
  function colorOf(q) {   // q in [-127, 127]
    const a = Math.pow(Math.abs(q) / 127, 0.55), c = q >= 0 ? POS : NEG;
    return [BG[0] + (c[0] - BG[0]) * a, BG[1] + (c[1] - BG[1]) * a, BG[2] + (c[2] - BG[2]) * a];
  }
  const PALETTE = (() => { const p = new Uint8ClampedArray(256 * 3); for (let q = -128; q < 128; q++) { const c = colorOf(Math.max(-127, q)); p.set(c.map(Math.round), (q + 128) * 3); } return p; })();
  function draw() {
    const c = N.canvas; if (!c) return;
    const step = N.play.step, lay = currentLayout(step), ov = cached(step);
    const W = c.clientWidth || 800, dpr = N.dpr;
    const H = lay ? lay.height : 200;
    if (c.height !== Math.round(H * dpr) || c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.height = H + "px"; }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (!lay) { g.fillStyle = "#8a97b8"; g.font = "13px system-ui"; g.fillText(T(N.status === "starting" ? "Modell wird geladen …" : "Stelle unten eine Frage – dann erscheint hier jede Zahl, die das Modell berechnet."), 12, 30); return; }
    g.font = "11px system-ui"; g.textBaseline = "middle";
    lay.rows.forEach((r, ri) => {
      const y = 4 + ri * lay.rowH + (lay.rowH - 6) / 2, kind = rowKind(r);
      if (kind) { g.fillStyle = kind[0]; g.fillRect(2, 4 + ri * lay.rowH, 3, lay.rowH - 6); }
      g.fillStyle = "#c9d3ea"; g.fillText(T(rowLabel(r)), 10, y);
    });
    if (!ov) { g.fillStyle = "rgba(138,151,184,.25)"; lay.blocks.forEach((b) => g.fillRect(b.x, b.y, b.w, b.h));
      g.fillStyle = "#e8edf8"; g.font = "13px system-ui"; g.fillText(T(N.busy ? "Dieser Schritt ist nicht mehr im Speicher – er wird exakt nachgerechnet, sobald die Aufnahme fertig ist." : "lädt die Zahlen dieses Schritts …"), lay.LABEL, H / 2); return; }
    // squares: one device-independent image, then scaled without smoothing
    const img = N.img && N.img.width === W && N.img.height === H ? N.img : (N.img = new ImageData(W, H));
    img.data.fill(0);
    const nodes = ov.header.nodes, times = ov.header.times || [], p = N.play;
    const revealT = p.live || !p.playing && p.t >= stepPeriod(step) ? Infinity : p.t;
    for (const b of lay.blocks) {
      const h = nodes[b.i]; if (!h) continue;
      const ready = (times[b.i] ?? 0) <= revealT;
      for (let k = 0; k < h.bins; k++) {
        const q = ov.data[h.offset + k], col = Math.floor(k / CELL_ROWS), row = k % CELL_ROWS;
        const o = (q + 128) * 3;
        for (let dy = 0; dy < lay.cell; dy++) for (let dx = 0; dx < lay.cell; dx++) {
          const x = b.x + col * lay.cell + dx, y = b.y + row * lay.cell + dy; if (x >= W || y >= H) continue;
          const idx = (y * W + x) * 4;
          img.data[idx] = ready ? PALETTE[o] : 30; img.data[idx + 1] = ready ? PALETTE[o + 1] : 36; img.data[idx + 2] = ready ? PALETTE[o + 2] : 52; img.data[idx + 3] = 255;
        }
      }
    }
    if (!N.off) { N.off = document.createElement("canvas"); }
    N.off.width = W; N.off.height = H; N.off.getContext("2d").putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false; g.drawImage(N.off, 0, 0, W, H);
    // the node that is being computed right now (slow motion)
    if (revealT !== Infinity) {
      let current = -1; for (let i = 0; i < times.length; i++) if (times[i] > revealT) { current = i; break; }
      const b = lay.blocks.find((x) => x.i === current);
      if (b) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.strokeRect(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3); }
    }
    for (const [i, color] of [[N.hover?.i, "rgba(255,255,255,.7)"], [N.selected, "#2fcf8a"]]) {
      const b = i != null && lay.blocks.find((x) => x.i === i);
      if (b) { g.strokeStyle = color; g.lineWidth = 1.5; g.strokeRect(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3); }
    }
  }
  function blockAt(ev) {
    const lay = currentLayout(N.play.step); if (!lay) return null;
    const r = N.canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    return lay.blocks.find((b) => x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 2 && y <= b.y + b.h + 2) || null;
  }
  const nodeTitle = (n) => {
    const op = OPS[n.op.replace(/\(.*$/, "")] || OPS[n.op] || [n.op, ""];
    const unnamed = /^node_\d+$|\(view\)|\(reshaped\)/.test(n.name);
    return { title: unnamed ? op[0] : n.base, sub: NAMES[n.base] || op[1], op, unnamed };
  };
  function showTip(ev) {
    const b = blockAt(ev); N.hover = b; N.dirty = true;
    if (!b) { N.tip.hidden = true; return; }
    const n = N.schemas[N.steps[N.play.step].schema][b.i], h = cached(N.play.step)?.header.nodes[b.i], t = nodeTitle(n);
    const r = N.canvas.getBoundingClientRect();
    N.tip.replaceChildren(el("b", { translate: t.unnamed ? null : "no" }, t.title), " · ", el("span", {}, rowLabel(b.row)), " · ", el("span", {}, t.op[0]),
      el("div", {}, t.sub), el("small", {}, el("span", {}, fmt(sliceCount(n, stepPos(N.play.step)))), " ", el("span", {}, "Zahlen"), " · ",
        h && h.bins < h.n ? el("span", {}, `1 Kästchen = größter Betrag aus ${fmt(Math.ceil(h.n / h.bins))}`) : el("span", {}, "1 Kästchen = 1 Zahl"),
        h ? el("span", {}, " · größter Betrag ") : null, h ? el("span", { translate: "no" }, exact(h.amax)) : null, " · ", el("span", {}, "klicken: alle Werte exakt")));
    N.tip.hidden = false;
    N.tip.style.left = Math.min(r.width - 280, Math.max(0, ev.clientX - r.left + 12)) + "px"; N.tip.style.top = (ev.clientY - r.top + 14) + "px";
  }

  /* ---------------------------------------------------------------- detail: every value of one node, exact */
  async function loadDetail() {
    const step = N.play.step, i = N.selected, s = N.steps[step]; if (i == null || !s) return;
    const n = N.schemas[s.schema][i], pos = stepPos(step), key = `${N.session}:${step}:${i}:${pos}`;
    if (N.detail?.key === key) return;
    N.detail = { key, loading: true, n, step, pos };
    renderDetail();
    try {
      const r = await fetch(`api/net/values?step=${step}&node=${i}&pos=${pos}&from=0&count=4194304`, { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Fehler " + r.status);
      const values = new Float32Array(await r.arrayBuffer());
      if (N.detail?.key !== key) return;
      Object.assign(N.detail, { loading: false, values, hash: r.headers.get("X-Hash"), verified: r.headers.get("X-Verified") === "1", recomputed: r.headers.get("X-Recomputed") === "1" });
    } catch (e) { if (N.detail?.key === key) Object.assign(N.detail, { loading: false, error: e.message.startsWith("busy") ? "Die Aufnahme läuft noch – ältere Schritte werden danach exakt nachgerechnet." : e.message }); }
    renderDetail();
  }
  function detailShape(n, pos) {   // dimensions of the shown values (token dimension removed for a single prompt token)
    const ne = n.ne.slice(); if (pos >= 0 && n.token_dim >= 1) ne.splice(n.token_dim, 1, 1);
    const dims = ne.filter((d, k) => d > 1 || k === 0);
    let cols = dims[0] || 1; const total = ne.reduce((a, b) => a * b, 1);
    if (cols > 256 && dims.length === 1) cols = cols % 128 === 0 ? 128 : cols % 64 === 0 ? 64 : 100;
    if (cols === 1) cols = Math.min(total, 64);
    return { ne, cols, rows: Math.ceil(total / cols), total };
  }
  function contextTokens(step) {   // tokens the model can look back at in this step (keys of attention)
    const list = []; for (let k = 0; k <= step && k < N.steps.length; k++) list.push(...N.steps[k].input); return list;
  }
  function renderDetail() {
    const box = N.detailBox, d = N.detail; if (!box) return;
    box.hidden = !d; if (!d) return;
    const t = nodeTitle(d.n), shape = detailShape(d.n, d.pos);
    const head = el("div", { class: "nv-d-head" },
      el("div", {}, el("b", { translate: t.unnamed ? null : "no" }, t.title), el("span", { class: "nv-muted", translate: "no" }, ` · ${d.n.name} · ${d.n.op} · `), el("span", { class: "nv-muted" }, "Form"),
        el("span", { class: "nv-muted", translate: "no" }, " " + d.n.ne.filter((x, k) => x > 1 || k === 0).join(" × ")),
        el("div", { class: "nv-muted" }, el("span", {}, t.op[1]), t.sub && t.sub !== t.op[1] ? " – " : null, t.sub && t.sub !== t.op[1] ? el("span", {}, t.sub) : null)),
      el("button", { class: "nv-x", title: "Schließen", onclick: () => { N.selected = null; N.detail = null; renderDetail(); N.dirty = true; } }, "×"));
    if (d.loading) { box.replaceChildren(head, el("div", { class: "nv-muted" }, "holt alle Werte exakt …")); return; }
    if (d.error) { box.replaceChildren(head, el("div", { class: "nv-warn" }, d.error)); return; }
    const v = d.values; let mn = Infinity, mx = -Infinity, sum = 0, finite = 0;
    for (const x of v) if (isFinite(x)) { finite++; sum += x; if (x < mn) mn = x; if (x > mx) mx = x; }
    // colour scale: 99th percentile of the magnitudes (a few huge values would turn the rest black); hover shows every exact value
    const mags = Float32Array.from(v, (x) => isFinite(x) ? Math.abs(x) : 0).sort(), amax = mags[Math.min(mags.length - 1, Math.floor(mags.length * 0.99))] || mags[mags.length - 1] || 1;
    const stats = el("div", { class: "nv-stats" }, ...[["Zahlen", fmt(v.length)], ["kleinste", exact(mn)], ["größte", exact(mx)], ["Mittel", exact(sum / Math.max(1, finite))],
      ...(finite < v.length ? [["nicht endlich", fmt(v.length - finite) + " (z. B. ausgeblendete Positionen)"]] : [])].map(([a, b]) => el("span", {}, el("small", {}, a), el("b", {}, b))));
    const proof = el("div", { class: "nv-proof " + (d.verified ? "ok" : "bad") }, d.recomputed ? (d.verified ? "✓ exakt nachgerechnet – Prüfsumme bitgleich mit der Aufnahme" : "✗ Nachrechnung weicht ab")
      : "✓ aus der Aufnahme (volle Genauigkeit)", el("small", {}, " · ", el("span", {}, "Prüfsumme"), el("span", { translate: "no" }, " " + d.hash)));
    // pixel grid: one pixel (scaled) per value
    const cv = el("canvas", { class: "nv-grid" }), cell = Math.max(1, Math.min(8, Math.floor(Math.min(900, (N.box.clientWidth || 900) - 40) / shape.cols)));
    cv.width = shape.cols; cv.height = shape.rows; cv.style.width = shape.cols * cell + "px"; cv.style.height = Math.min(shape.rows * cell, 520) + "px";
    const img = new ImageData(shape.cols, shape.rows);
    for (let k = 0; k < v.length; k++) { const q = isFinite(v[k]) && amax ? Math.max(-127, Math.min(127, Math.round(v[k] / amax * 127))) : 0, o = (q + 128) * 3; img.data.set([PALETTE[o], PALETTE[o + 1], PALETTE[o + 2], isFinite(v[k]) ? 255 : 60], k * 4); }
    cv.getContext("2d").putImageData(img, 0, 0);
    const read = el("div", { class: "nv-read" }, "Maus über die Werte: exakte Zahl");
    const ctx = contextTokens(d.step), keyAxis = d.n.ne[0] >= ctx.length && /SOFT_MAX|^kq/.test(d.n.op + " " + d.n.base);
    cv.onmousemove = (ev) => {
      const r = cv.getBoundingClientRect(), x = Math.floor((ev.clientX - r.left) / r.width * shape.cols), y = Math.floor((ev.clientY - r.top) / r.height * shape.rows), k = y * shape.cols + x;
      if (k < 0 || k >= v.length) return;
      const idx = []; let rest = k; for (const dsz of shape.ne) { idx.push(rest % dsz); rest = Math.floor(rest / dsz); }
      read.replaceChildren(el("b", { translate: "no" }, exact(v[k])), el("span", { class: "nv-muted", translate: "no" }, ` · Index [${idx.slice(0, Math.max(1, shape.ne.findLastIndex((x) => x > 1) + 1)).join(", ")}]`),
        ...(keyAxis && idx[0] < ctx.length ? [" · ", el("span", { class: "nv-muted" }, `frühere Stelle ${idx[0]}`), " ", tok(ctx[idx[0]]), shape.ne[2] > 1 ? el("span", { class: "nv-muted" }, ` · Kopf ${idx[2]}`) : null] : []));
    };
    const hint = keyAxis ? el("div", { class: "nv-muted" }, `Spalten = die ${ctx.length} Token, die das Modell bisher kennt (dahinter leere Plätze), Zeilen = Köpfe. Hell = stark beachtet.`) :
      shape.cols !== shape.ne[0] ? el("div", { class: "nv-muted" }, `Je Zeile ${shape.cols} aufeinanderfolgende Werte.`) : null;
    box.replaceChildren(head, proof, stats, hint, el("div", { class: "nv-grid-wrap" }, cv), read);
  }

  /* ---------------------------------------------------------------- side: tokens, candidates, timeline, status */
  function renderTokens() {
    const box = N.tokens; if (!box) return;
    const s0 = N.steps[0]; if (!s0) { box.replaceChildren(); return; }
    const cur = N.play.step, pos = stepPos(0);
    const prompt = s0.input.map((t, k) => el("span", { translate: "no", class: "nv-tok in" + (cur === 0 && k === pos ? " on" : ""), title: "Teil der Frage – klicken: Netz an dieser Stelle zeigen",
      onclick: () => { N.pos = k; N.layouts = {}; seek(0, 0, false); renderTokens(); } }, visibleText(t)));
    const out = N.steps.map((s, i) => el("span", { translate: "no", class: "nv-tok out" + (i === cur ? " on" : ""), style: `--p:${s.p}`, title: `Schritt ${i}: ${fmt(s.p * 100, 1)} %`,
      onclick: () => seek(i, 0, false) }, visibleText(s.chosen)));
    box.replaceChildren(el("small", {}, "Frage (als Token)"), el("div", { class: "nv-toks" }, prompt), el("small", {}, "Antwort – jedes Token ist ein Rechenschritt"), el("div", { class: "nv-toks" }, out));
  }
  function renderSide() {
    const s = N.steps[N.play.step], box = N.side; if (!box) return;
    if (!s) { box.replaceChildren(); return; }
    const reads = N.play.step === 0 ? el("b", {}, `liest die Frage (${s.input.length} Token)`) : el("b", {}, el("span", {}, "liest"), " ", tok(s.input[0]));
    const nodes = N.schemas[s.schema] || [], total = nodes.reduce((a, n) => a + sliceCount(n, stepPos(N.play.step)), 0);
    const max = Math.max(...s.candidates.map((c) => c.p), 1e-9);
    box.replaceChildren(
      el("div", { class: "nv-now" }, el("small", {}, `Schritt ${N.play.step} von ${N.steps.length - 1}`), reads, el("span", {}, el("span", {}, "→ wählt"), " ", tok(s.chosen))),
      el("div", { class: "nv-count" }, el("b", {}, big(total)), " ", el("small", {}, `Zahlen in ${nodes.length} Rechenschritten für dieses Token`)),
      el("small", {}, "Die besten Kandidaten (echte Wahrscheinlichkeit)"),
      el("div", { class: "nv-cands" }, s.candidates.map((c) => el("div", { class: "nv-cand" + (c.text === s.chosen ? " on" : "") },
        el("span", { class: "nv-ct", translate: "no" }, visibleText(c.text)), el("i", { style: `width:${Math.max(2, c.p / max * 100)}%` }), el("small", {}, fmt(c.p * 100, 1) + " %")))),
      el("div", { class: "nv-legend" }, el("i", { class: "neg" }), "negativ", el("i", { class: "zero" }), "0", el("i", { class: "pos" }), "positiv", ...Object.values(KIND).filter(([c]) => N.arch?.layers?.some((l) => KIND[l.kind]?.[0] === c)).map(([c, t]) => el("span", { class: "nv-kind" }, el("i", { style: `background:${c}` }), t)),
        el("small", {}, " · Farbe je Block bis zum 99-%-Betrag, darüber volle Farbe")));
  }
  function renderTimeline() {
    const c = N.tl; if (!c) return;
    const W = c.clientWidth || 600, H = 34, dpr = N.dpr; if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = H * dpr; }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const n = N.steps.length; if (!n) return;
    const end = N.steps[n - 1].t + N.steps[n - 1].seconds, X = (t) => 4 + (W - 8) * t / Math.max(end, 1e-6);
    g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(4, 13, W - 8, 8);
    const lay = currentLayout(Math.max(0, N.play.step));
    N.steps.forEach((s, i) => {
      const x0 = X(s.t), x1 = Math.max(x0 + 1, X(s.t + stepPeriod(i)) - 0.5);
      const inBrowser = lay && N.cache.has(cacheKey(i, stepPos(i), lay.B));
      g.fillStyle = inBrowser ? "rgba(47,207,138,.55)" : s.in_ram ? "rgba(77,163,255,.45)" : "rgba(255,255,255,.14)"; g.fillRect(x0, 13, x1 - x0, 8);
      const p = s.p, h = Math.max(0, Math.min(1, (p - 0.3) / 0.7)) * 130; g.fillStyle = `hsl(${h},75%,55%)`; g.fillRect(x0, 24, x1 - x0, 3);
    });
    const p = N.play, x = X((N.steps[p.step]?.t || 0) + Math.min(p.t, stepPeriod(p.step)));
    g.fillStyle = "#fff"; g.fillRect(x - 1, 8, 2, 18); g.beginPath(); g.arc(x, 17, 5, 0, 7); g.fill();
    g.fillStyle = "#8a97b8"; g.font = "10px system-ui"; g.textBaseline = "top"; g.fillText(`${fmt(end, 2)} s ` + T("Rechenzeit (mit Mitschreiben)"), 4, 0);
    N.liveBtn.classList.toggle("on", p.live); N.playBtn.textContent = p.playing || p.live ? "❚❚" : "▶";
  }
  function renderStatus() {
    const s = N.statusEl; if (!s) return;
    const proof = N.recomputed ? `${N.verified} von ${N.recomputed} nachgerechneten Schritten bitgleich` + (N.failed ? ` · ${N.failed} abweichend!` : "") : "";
    const where = N.gpuLayers == null ? "" : N.gpuLayers === 0 ? "rechnet auf dem Prozessor (Grafikspeicher belegt)" : N.gpuLayers < 99 ? `${N.gpuLayers} Schichten auf der Grafikkarte, Rest Prozessor` : "";
    const parts = N.error ? [N.error] : [{ idle: "bereit", starting: "lädt das Modell …", running: "rechnet und schreibt mit …", finished: "fertig", stopped: "angehalten", error: "Fehler" }[N.status] || N.status, where.replace(/^ · /, ""), proof].filter(Boolean);
    s.replaceChildren(...parts.flatMap((x, k) => [k ? " · " : "", el("span", {}, x)]));
    s.className = "nv-status" + (N.error ? " err" : "");
  }

  /* ---------------------------------------------------------------- info: explained with the real data of this step */
  async function openInfo() {
    const s = N.steps[N.play.step], ov = cached(N.play.step), nodes = s ? N.schemas[s.schema] : null;
    const box = el("div", { class: "nv-info" }); N.infoBox.replaceChildren(box); N.infoBox.hidden = false;
    const close = el("button", { class: "nv-x", onclick: () => { N.infoBox.hidden = true; } }, "×");
    const section = (title, ...body) => el("section", {}, el("h4", {}, title), ...body);
    if (!s || !ov) { box.append(close, section("Blick ins Netz", el("p", {}, "Stell zuerst eine Frage. Alle Erklärungen hier zeigen dann die echten Zahlen des gerade gewählten Tokens."))); return; }
    const pos = stepPos(N.play.step), total = nodes.reduce((a, n) => a + sliceCount(n, pos), 0), lay = currentLayout(N.play.step);
    // 1: what one square is – a real node of this step, magnified
    const sample = nodes.findIndex((n) => /ffn_swiglu|ffn_geglu/.test(n.base)) >= 0 ? nodes.findIndex((n) => /ffn_swiglu|ffn_geglu/.test(n.base)) : nodes.findIndex((n) => n.op === "MUL_MAT");
    const zoom = el("canvas", { class: "nv-zoom" }); drawNode(zoom, ov, sample, 6);
    // 2: the main stream through the layers (l_out or the last ADD of every row)
    const stream = el("canvas", { class: "nv-stream" }); drawStream(stream, ov, nodes, lay);
    // 3: attention of this token (first softmax), exact values
    const att = el("div", {}, el("small", { class: "nv-muted" }, "lädt die Attention-Gewichte …"));
    // 4: operations of this model
    const ops = {}; nodes.forEach((n) => { const k = n.op.replace(/\(.*$/, ""); ops[k] = (ops[k] || 0) + 1; });
    box.append(close,
      section("Was du siehst", el("p", {}, el("span", {}, "Für das Token"), " ", tok(s.chosen), " ", el("span", {}, "hat das Modell"), " ", el("b", {}, big(total) + " Zahlen"), " ", el("span", {}, "in"), " ", el("b", {}, nodes.length + " Rechenschritten"), " ",
        el("span", {}, "berechnet. Jeder Block ist ein Rechenschritt, jedes Kästchen eine dieser Zahlen: orange = positiv, blau = negativ, dunkel = nahe 0. Hier vergrößert:"), " ",
        el("b", { translate: "no" }, nodeTitle(nodes[sample]).title), " · ", el("span", {}, rowLabel(lay.blocks.find((b) => b.i === sample)?.row))), zoom),
      section("Der Weg eines Tokens", el("p", {}, el("span", {}, "Ein Token wird zuerst zu einem Vektor aus Zahlen (Eingang)."), " ", el("span", {}, `Dann läuft dieser Hauptstrom durch ${lay.rows.length - 2} Schichten; jede rechnet etwas aus und addiert es dazu.`), " ",
        el("span", {}, "Unten der echte Hauptstrom am Ende jeder Schicht – Zeile für Zeile siehst du, wie er sich verändert:")), stream),
      section("Wohin das Token schaut (Attention)", att),
      section("Die Entscheidung", el("p", {}, el("span", {}, "Am Ende steht für jedes der möglichen Token eine Zahl (Logit). Daraus werden Wahrscheinlichkeiten; gewählt wird hier immer das wahrscheinlichste – darum ist jeder Lauf wiederholbar."), " ",
        el("span", {}, "Gewählt:"), " ", tok(s.chosen), " ", el("span", { translate: "no" }, fmt(s.p * 100, 1) + " %"))),
      section("Zeitleiste", el("p", {}, "Wie ein Video: ▶/❚❚ pausiert, ◀ ▶ gehen ein Token weiter, die Geschwindigkeit geht bis 1/500 – dann siehst du, wie sich die Rechnung Block für Block durch die Schichten bewegt (weißer Rahmen = wird gerade gerechnet; die Zeitpunkte sind gemessen). LIVE springt zum neuesten Token. Grün auf der Leiste = schon im Browser, blau = in der Engine, grau = wird bei Bedarf exakt nachgerechnet.")),
      section("Warum das echt und vollständig ist", el("p", {}, el("span", {}, "Die Engine rechnet mit derselben Modelldatei wie Ollama und hängt sich an jeden Knoten des Rechengraphen. Werte, die nicht mehr im Speicher sind, rechnet sie aus den gleichen Token neu – und vergleicht eine Prüfsumme über jedes Bit mit der Aufnahme."), " ",
        el("span", {}, `In dieser Sitzung: ${N.verified} von ${N.recomputed} nachgerechneten Schritten bitgleich.`), " ", el("span", {}, "Große Blöcke zeigen in der Übersicht den größten Betrag einer Gruppe; ein Klick zeigt jede einzelne Zahl exakt."))),
      section("Bausteine dieses Modells", el("div", { class: "nv-ops" }, Object.entries(ops).sort((a, b) => b[1] - a[1]).map(([k, c]) => el("div", {}, el("b", {}, el("span", {}, OPS[k]?.[0] || k), el("span", { translate: "no" }, ` ×${c}`)), el("span", {}, OPS[k]?.[1] || "Rechenoperation " + k))))));
    // attention: real weights of the first attention softmax
    const ai = nodes.findIndex((n) => n.op === "SOFT_MAX" && N.schemas[s.schema][nodes.indexOf(n)]);
    if (ai < 0) { att.replaceChildren(el("p", {}, "Dieses Modell hat in diesem Schritt keine Softmax-Attention (z. B. nur Zustands-Schichten).")); return; }
    try {
      const r = await fetch(`api/net/values?step=${N.play.step}&node=${ai}&pos=${pos}&from=0&count=4194304`, { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Fehler " + r.status);
      const v = new Float32Array(await r.arrayBuffer()), n = nodes[ai], ctx = contextTokens(N.play.step), keys = n.ne[0], heads = v.length / keys;
      const used = Math.min(ctx.length, keys), cv = el("canvas", { class: "nv-att" }), cell = Math.max(4, Math.min(18, Math.floor(620 / used)));
      cv.width = used * cell; cv.height = heads * 14 + 70; const g = cv.getContext("2d");
      for (let h = 0; h < heads; h++) for (let k = 0; k < used; k++) { const w = v[h * keys + k]; const a = Math.pow(Math.max(0, w), 0.5); g.fillStyle = `rgba(255,176,72,${a})`; g.fillRect(k * cell, h * 14, cell - 1, 13); }
      g.fillStyle = "#8a97b8"; g.font = "10px system-ui"; g.save();
      for (let k = 0; k < used; k++) { g.save(); g.translate(k * cell + cell / 2, heads * 14 + 4); g.rotate(Math.PI / 3); g.fillText(visibleText(ctx[k]).slice(0, 10), 0, 0); g.restore(); }
      g.restore();
      att.replaceChildren(el("p", {}, el("span", {}, "Echte Gewichte aus"), " ", el("span", {}, rowLabel(lay.blocks.find((b) => b.i === ai)?.row)), ": ",
        el("span", {}, "jede Zeile ist ein Kopf, jede Spalte ein früheres Token. Je heller, desto stärker fließt dessen Information in dieses Token ein. Jede Zeile ergibt zusammen genau 100 %.")), cv);
    } catch (e) { att.replaceChildren(el("p", { class: "nv-warn" }, e.message.startsWith("busy") ? "Sobald die Aufnahme fertig ist, erscheinen hier die echten Attention-Gewichte." : e.message)); }
  }
  function drawNode(cv, ov, i, cell) {
    const h = ov.header.nodes[i]; if (!h) return;
    const cols = Math.ceil(h.bins / 16); cv.width = cols * cell; cv.height = 16 * cell; const g = cv.getContext("2d");
    for (let k = 0; k < h.bins; k++) { const o = (ov.data[h.offset + k] + 128) * 3; g.fillStyle = `rgb(${PALETTE[o]},${PALETTE[o + 1]},${PALETTE[o + 2]})`; g.fillRect(Math.floor(k / 16) * cell, (k % 16) * cell, cell - 1, cell - 1); }
  }
  function drawStream(cv, ov, nodes, lay) {
    const rows = lay.rows.filter((r) => r !== "in" && r !== "out"), picks = rows.map((r) => {
      const idx = lay.blocks.filter((b) => b.row === r).map((b) => b.i);
      return idx.find((i) => nodes[i].base === "l_out") ?? [...idx].reverse().find((i) => nodes[i].op === "ADD") ?? idx[idx.length - 1];
    });
    const width = Math.max(...picks.map((i) => ov.header.nodes[i]?.bins || 0)); cv.width = width; cv.height = rows.length * 6; cv.style.height = rows.length * 6 + "px";
    const g = cv.getContext("2d");
    picks.forEach((i, r) => { const h = ov.header.nodes[i]; if (!h) return; for (let k = 0; k < h.bins; k++) { const o = (ov.data[h.offset + k] + 128) * 3; g.fillStyle = `rgb(${PALETTE[o]},${PALETTE[o + 1]},${PALETTE[o + 2]})`; g.fillRect(k * width / h.bins, r * 6, Math.max(1, width / h.bins), 5); } });
  }

  /* ---------------------------------------------------------------- build */
  function build(box) {
    N.box = box; N.dpr = window.devicePixelRatio || 1;
    N.canvas = el("canvas", { class: "nv-net", tabindex: 0, "aria-label": "Alle Zahlen, die das Modell für das gewählte Token berechnet – klicken für die exakten Werte" });
    N.tip = el("div", { class: "nv-tip", hidden: true });
    N.detailBox = el("div", { class: "nv-detail", hidden: true });
    N.infoBox = el("div", { class: "nv-info-wrap", hidden: true });
    N.tokens = el("div", { class: "nv-tokens" }); N.side = el("div", { class: "nv-side" });
    N.statusEl = el("span", { class: "nv-status" });
    N.tl = el("canvas", { class: "nv-tl", "aria-label": "Zeitleiste – klicken oder ziehen zum Spulen" });
    N.playBtn = el("button", { class: "nv-btn", title: "Abspielen / Pause (Leertaste)", onclick: () => { const p = N.play; if (p.live) { p.live = false; p.playing = false; } else p.playing = !p.playing; N.dirty = true; } }, "❚❚");
    N.liveBtn = el("button", { class: "nv-btn nv-live", title: "Zum neuesten Token springen", onclick: () => { N.play.live = true; N.play.playing = true; N.dirty = true; } }, "● LIVE");
    const speed = el("select", { class: "nv-speed", title: "Geschwindigkeit", onchange: (ev) => { N.play.speed = +ev.target.value; if (N.play.live) { N.play.live = false; N.play.playing = true; N.play.t = 0; } } },
      SPEEDS.map(([v, t]) => el("option", { value: v }, t)));
    N.speedSel = speed;
    const controls = el("div", { class: "nv-controls" },
      el("button", { class: "nv-btn", title: "Ein Token zurück (←)", onclick: () => seek(N.play.step - 1, 0, false) }, "◀"), N.playBtn,
      el("button", { class: "nv-btn", title: "Ein Token weiter (→)", onclick: () => seek(N.play.step + 1, 0, false) }, "▶|"), speed, N.tl, N.liveBtn);
    const scrub = (ev) => { const r = N.tl.getBoundingClientRect(), n = N.steps.length; if (!n) return; const end = N.steps[n - 1].t + N.steps[n - 1].seconds;
      const t = (ev.clientX - r.left - 4) / (r.width - 8) * end; let i = N.steps.findIndex((s, k) => k === n - 1 || N.steps[k + 1].t > t); seek(Math.max(0, i), 0, ev.type === "pointerdown" ? N.play.playing : N.play.playing); };
    N.tl.onpointerdown = (ev) => { N.tl.setPointerCapture(ev.pointerId); scrub(ev); N.tl.onpointermove = scrub; };
    N.tl.onpointerup = () => { N.tl.onpointermove = null; };
    N.canvas.onmousemove = showTip; N.canvas.onmouseleave = () => { N.tip.hidden = true; N.hover = null; N.dirty = true; };
    N.canvas.onclick = (ev) => { const b = blockAt(ev); if (!b) return; N.selected = b.i; N.detail = null; loadDetail(); N.dirty = true; };
    N.canvas.onkeydown = (ev) => { if (ev.key === " ") { ev.preventDefault(); N.playBtn.click(); } else if (ev.key === "ArrowLeft") seek(N.play.step - 1, 0, false); else if (ev.key === "ArrowRight") seek(N.play.step + 1, 0, false); };
    box.replaceChildren(el("div", { class: "nv-card" },
      el("div", { class: "nv-head" }, el("b", {}, "Blick ins Netz"), el("span", { class: "nv-muted" }, " · jede Zahl, die das Modell berechnet – echt, nichts simuliert"), N.statusEl,
        el("button", { class: "nv-info-btn", title: "Wie lese ich das? – mit den echten Zahlen erklärt", onclick: openInfo }, "i")),
      N.infoBox, controls,
      el("div", { class: "nv-stage" }, el("div", { class: "nv-net-frame" }, N.canvas, N.tip), N.side),
      N.detailBox, N.tokens));
    new ResizeObserver(() => { N.layouts = {}; N.dirty = true; }).observe(N.canvas);
    new IntersectionObserver(([e]) => { N.inView = e.isIntersecting; if (N.inView) { poll(); wake(); } }).observe(box);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { poll(); wake(); } });
  }

  window.NetView = {
    /* show/hide: hidden = no request, nothing drawn, the engine frees the model */
    show(on) {
      const box = document.getElementById("chat-net"); if (!box) return;
      if (on && !N.box) build(box);
      box.hidden = !on;
      if (on === N.on) return;
      N.on = on;
      if (on) {
        api("api/net/status").then((s) => { if (!s.available) { N.error = "Blick-Engine nicht erreichbar – siehe engine/README.md"; renderStatus(); } }).catch(() => {});
        poll(); wake();
        clearInterval(N.keepTimer); N.keepTimer = setInterval(() => { if (active()) api(`api/net/session?since=${N.steps.length}&schemas=${N.schemas.length}`).catch(() => {}); }, KEEPALIVE_MS);
      } else {
        clearTimeout(N.pollTimer); clearInterval(N.keepTimer); if (N.raf) cancelAnimationFrame(N.raf); N.raf = 0;
        api("api/net/unload", {}).catch(() => {});
        resetSession(N.session); N.session = 0;
      }
    },
    enabled: () => N.on,
    /* compute an answer in the engine; onText(text, status, done) gets the text written so far */
    async ask({ model, messages, system, think, max_tokens }, onText) {
      N.error = ""; N.status = "starting"; renderStatus();
      api("api/model-view/architecture?model=" + encodeURIComponent(model)).then((a) => { N.arch = a; N.dirty = true; }).catch(() => { N.arch = null; });
      const j = await api("api/net/session", { model, messages, system, think, max_tokens });
      resetSession(j.session); N.model = model; N.onText = onText; N.status = "starting"; N.gpuLayers = j.gpu_layers_used;
      N.speedSel.value = "1"; N.play.speed = 1;
      poll(); wake();
      return j;
    },
    stop: () => api("api/net/stop", {}).catch(() => {}),
  };
})();
