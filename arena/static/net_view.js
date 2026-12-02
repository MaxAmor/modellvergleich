"use strict";
/* Neuronales Netz (Neural Net) – every number the model computes while it writes, real data only.
   Source: the NetView engine (engine/, llama.cpp) runs the same GGUF file as Ollama and records every node of the compute graph.
   · overview per token: every node, each square = one real value (large nodes: the value with the largest magnitude of a group)
   · click a node: all of its values exactly (float32), hover = the exact number
   · timeline like a video: live, slower down to 1/500, pause, step, rewind – old tokens are recomputed exactly and checked by checksum
   · nothing is fetched or computed while the view is hidden; hiding frees the model in the engine
   Generic: layers, names and operations come from the model's compute graph at runtime – no model-specific code. */
(() => {
  const T = (s) => (window.I18N ? window.I18N.t(s) : s);
  const fmt = (x, n = 0) => x == null || !isFinite(x) ? String(x) : Number(x).toLocaleString(window.I18N?.locale || "de-DE", { maximumFractionDigits: n, minimumFractionDigits: n });
  const big = (x) => x >= 1e9 ? fmt(x / 1e9, 1) + " Mrd." : x >= 1e6 ? fmt(x / 1e6, 1) + " Mio." : x >= 1e4 ? fmt(x / 1e3, 0) + " Tsd." : fmt(x);
  const exact = (v) => v === 0 ? "0" : !isFinite(v) ? (v > 0 ? "+∞" : v < 0 ? "−∞" : "NaN") : Math.abs(v) >= 1e-4 && Math.abs(v) < 1e6 ? v.toPrecision(8).replace(/\.?0+$/, "") : v.toExponential(6);
  const visibleText = (t) => (t ?? "").replace(/\n/g, "⏎").replace(/\t/g, "⇥").replace(/^ /, "·") || "∅";
  // how x was rounded before the product: the engine tries each rounding and keeps the one that reproduces the model's values
  const ROUNDING = { q8_1: "8 Bit in Blöcken à 32", q8_1_mmq: "8 Bit in Blöcken à 32", q8_1_mmq_h: "8 Bit in Blöcken à 32", q8_1_mmq_offset: "8 Bit in Blöcken à 32",
    q8_K: "8 Bit in Blöcken à 256", f16: "16 Bit (fp16)", "f16+W16": "16 Bit (fp16)", bf16: "16 Bit (bf16)", tf32: "TF32 (Tensor-Kerne)", tf32_cut: "TF32 (Tensor-Kerne)" };
  // the graphics card's own rounding term (several tokens at once, formats with an offset per block): part of the sum, never a line
  const kernelNote = (row) => row?.kernel ? [" ", el("span", {}, "davon Rundung der Grafikkarte:"), " ", el("span", { translate: "no" }, exact(row.kernel))] : [];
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
    play: { step: 0, t: 0, playing: true, live: true, speed: 1 }, raf: 0, lastFrame: 0, pollTimer: 0, keepTimer: 0, onText: null, text: "", B: 128, dpr: 1,
    view: (() => { try { return localStorage.getItem("mv-net-mode") || "neurons"; } catch { return "neurons"; } })(), traces: new Map(), traceBusy: false, lastTrace: null, target: null, focus: null,
    ndraw: null, nhover: null, depth: null, yaw: 0.55, pitch: 0.3, lastDepthFrame: 0 };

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
    return layoutFor(s.schema, stepPos(step), N.frame?.clientWidth || N.canvas.clientWidth || 800);
  }

  async function poll() {
    clearTimeout(N.pollTimer);
    if (!polling()) return;
    try {
      const j = await api(`api/net/session?since=${N.steps.length}&schemas=${N.schemas.length}`);
      if (j.session !== N.session) {
        if (j.session < N.session) return schedule();
        // the engine has moved on (freed the model after a long pause, or another answer started): a bubble still waiting ends here
        if (N.onText && j.session > N.session) { const done = N.onText; N.onText = null; done(N.text, "stopped", true); }
        resetSession(j.session);
      }
      for (const sc of j.schemas) N.schemas[sc.id] = sc.nodes;
      if (j.schemas.length && N.view === "neurons") renderNeuronBar();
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
  function schedule() { if (polling()) N.pollTimer = setTimeout(poll, N.status === "running" || N.status === "starting" ? POLL_MS : 2500); }
  function resetSession(id) {
    Object.assign(N, { session: id, steps: [], schemas: [], layouts: {}, cache: new Map(), inflight: new Map(), pos: null, selected: null, detail: null, verified: 0, recomputed: 0, failed: 0, text: "",
      traces: new Map(), traceBusy: false, lastTrace: null, focus: null, depth: null });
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
    if (N.view === "neurons" && N.steps[p.step]) ensureTrace(p.step, false);
    if (N.view === "depth" && !N.dragging && now - N.lastDepthFrame > 33) { N.yaw += dt * 0.22; N.depthDirty = true; }
    if (N.dirty) { N.dirty = false; drawView(now); renderTimeline(); renderSide(); }
    else if (N.depthDirty && N.view === "depth") { N.lastDepthFrame = now; drawDepth(now); }
    N.depthDirty = false;
    N.raf = requestAnimationFrame(tick);
  }
  function wake() { if (active() && !N.raf) { N.lastFrame = 0; N.raf = requestAnimationFrame(tick); } }
  const active = () => N.on && N.inView && !document.hidden;
  // while a chat bubble waits for its answer, the text keeps coming even if the view is scrolled away or the tab is in the background
  const polling = () => N.on && (!!N.onText || (N.inView && !document.hidden));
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
  function drawView(now) {
    if (N.view === "neurons") drawNeurons(); else if (N.view === "depth") { N.lastDepthFrame = now || performance.now(); drawDepth(); } else draw();
  }
  function setView(v) {
    N.view = v; try { localStorage.setItem("mv-net-mode", v); } catch {}
    N.canvas.hidden = v !== "grid"; N.ncv.hidden = v !== "neurons"; N.dcv.hidden = v !== "depth"; N.nbar.hidden = v !== "neurons"; N.tip.hidden = true;
    N.viewBtns.forEach((b) => { b.classList.toggle("on", b.dataset.v === v); b.setAttribute("aria-pressed", String(b.dataset.v === v)); });
    if (v === "neurons") renderNeuronBar();
    N.dirty = true; wake();
  }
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
  // the timeline: one segment per token (width = real compute time, colour = how sure the model was), played part bright
  const TL = { H: 52, pad: 8, track: 22, trackH: 12 };
  const tlEnd = () => { const n = N.steps.length; return n ? N.steps[n - 1].t + N.steps[n - 1].seconds : 0; };
  const tlX = (t, W) => TL.pad + (W - 2 * TL.pad) * t / Math.max(tlEnd(), 1e-6);
  const tlStepAt = (x, W) => { const n = N.steps.length; if (!n) return -1; const t = (x - TL.pad) / (W - 2 * TL.pad) * tlEnd();
    const i = N.steps.findIndex((st, k) => k === n - 1 || N.steps[k + 1].t > t); return Math.max(0, i); };
  const sureColor = (p) => { const h = Math.max(0, Math.min(1, (p - 0.3) / 0.7)) * 135; return `hsl(${h},78%,60%)`; };
  const pill = (g, x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else g.rect(x, y, w, h); };
  function renderTimeline() {
    const c = N.tl; if (!c) return;
    const W = c.clientWidth || 600, H = TL.H, dpr = N.dpr; if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = H * dpr; }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const n = N.steps.length, y = TL.track, th = TL.trackH;
    g.font = "11px system-ui"; g.textBaseline = "alphabetic";
    // track
    g.fillStyle = "rgba(255,255,255,.06)"; pill(g, TL.pad, y, W - 2 * TL.pad, th, th / 2); g.fill();
    if (!n) {   // empty: the timeline is there before the first answer and says what it is for
      g.setLineDash([3, 4]); g.strokeStyle = "rgba(255,255,255,.18)"; pill(g, TL.pad + .5, y + .5, W - 2 * TL.pad - 1, th - 1, th / 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#8a97b8"; g.fillText(clip(g, T("Zeitstrahl – füllt sich mit der Antwort; dann antippen oder ziehen, um zu jedem Token zurückzuspringen"), W - 2 * TL.pad), TL.pad, 14);
      N.liveBtn.classList.toggle("on", N.play.live); setPlayIcon(N.play.playing || N.play.live);
      return;
    }
    const p = N.play, end = tlEnd(), X = (t) => tlX(t, W), headT = (N.steps[p.step]?.t || 0) + Math.min(p.t, stepPeriod(p.step)), hx = X(headT);
    const lay = currentLayout(Math.max(0, p.step));
    // token segments: played part bright, the rest dimmed; a thin line below says where the numbers are (browser / RAM / recompute)
    g.save(); pill(g, TL.pad, y, W - 2 * TL.pad, th, th / 2); g.clip();
    N.steps.forEach((st, i) => {
      const x0 = X(st.t), x1 = X(st.t + stepPeriod(i)), gap = x1 - x0 > 4 ? 1 : 0;
      g.globalAlpha = i <= p.step ? 1 : 0.32; g.fillStyle = sureColor(st.p); g.fillRect(x0, y, Math.max(1, x1 - x0 - gap), th);
      const inBrowser = lay && N.cache.has(cacheKey(i, stepPos(i), lay.B));
      g.globalAlpha = 1; g.fillStyle = inBrowser ? "rgba(255,255,255,.0)" : st.in_ram ? "rgba(10,15,30,.25)" : "rgba(10,15,30,.55)"; g.fillRect(x0, y + th - 3, Math.max(1, x1 - x0 - gap), 3);
    });
    g.restore(); g.globalAlpha = 1;
    // hovered token
    const hv = N.tlHover != null && N.tlHover >= 0 ? N.tlHover : -1;
    if (hv >= 0 && hv !== p.step) { const s = N.steps[hv], x0 = X(s.t), x1 = X(s.t + stepPeriod(hv)); g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = 1.5; pill(g, x0 - 1, y - 2, Math.max(3, x1 - x0 + 2), th + 4, 4); g.stroke(); }
    // playhead with glow
    g.save(); g.shadowColor = "rgba(255,210,122,.9)"; g.shadowBlur = 10; g.fillStyle = "#ffd27a"; g.fillRect(hx - 1, y - 6, 2, th + 12);
    g.beginPath(); g.arc(hx, y + th / 2, 7, 0, 7); g.fill(); g.restore();
    g.fillStyle = "#0a0f1e"; g.beginPath(); g.arc(hx, y + th / 2, 3, 0, 7); g.fill();
    // caption: the shown (or hovered) token on the left, times on the right
    const k = hv >= 0 ? hv : p.step, s = N.steps[k];
    const right = `${fmt(headT, 2)} / ${fmt(end, 2)} s`;
    g.font = "11px system-ui"; const rw = g.measureText(right).width;
    g.fillStyle = "#8a97b8"; g.textAlign = "right"; g.fillText(right, W - TL.pad, 14); g.textAlign = "left";
    const label = `Token ${k + 1} / ${n}`;
    g.fillStyle = "#c9d3ea"; g.font = "600 11px system-ui"; g.fillText(label, TL.pad, 14); const lw = g.measureText(label).width + 8;
    if (s) { g.font = "11px ui-monospace, monospace"; g.fillStyle = sureColor(s.p);
      g.fillText(clip(g, `„${visibleText(s.chosen)}“ ${fmt(s.p * 100, s.p < 0.995 ? 0 : 1)} %`, Math.max(20, W - 2 * TL.pad - lw - rw - 12)), TL.pad + lw, 14); }
    g.font = "10px system-ui"; g.fillStyle = "#6f7b99"; g.fillText(clip(g, T("antippen oder ziehen zum Zurückspulen · Farbe = wie sicher das Modell war"), W - 2 * TL.pad), TL.pad, H - 4);
    N.liveBtn.classList.toggle("on", p.live); setPlayIcon(p.playing || p.live);
  }

  const ICONS = { prev: "M7 6h2v12H7zM20 6v12l-9-6z", next: "M15 6h2v12h-2zM4 6v12l9-6z", play: "M8 5v14l11-7z", pause: "M7 5h4v14H7zM13 5h4v14h-4z" };
  const icon = (name) => { const sv = document.createElementNS("http://www.w3.org/2000/svg", "svg"); sv.setAttribute("viewBox", "0 0 24 24"); sv.setAttribute("aria-hidden", "true");
    const pa = document.createElementNS("http://www.w3.org/2000/svg", "path"); pa.setAttribute("d", ICONS[name]); sv.append(pa); return sv; };
  function setPlayIcon(playing) { const want = playing ? "pause" : "play"; if (N.playBtn && N.playBtn.dataset.icon !== want) { N.playBtn.dataset.icon = want; N.playBtn.replaceChildren(icon(want)); } }
  function renderStatus() {
    const s = N.statusEl; if (!s) return;
    const proof = N.recomputed ? `${N.verified} von ${N.recomputed} nachgerechneten Schritten bitgleich` + (N.failed ? ` · ${N.failed} abweichend!` : "") : "";
    const where = N.gpuLayers == null ? "" : N.gpuLayers === 0 ? "rechnet auf dem Prozessor (Grafikspeicher belegt)" : N.gpuLayers < 99 ? `${N.gpuLayers} Schichten auf der Grafikkarte, Rest Prozessor` : "";
    const trimmed = N.trimmed ? (N.trimmed === 1 ? "die älteste Nachricht passt nicht mehr in den Kontext – ausgelassen" : `die ${N.trimmed} ältesten Nachrichten passen nicht mehr in den Kontext – ausgelassen`) : "";
    const parts = N.error ? [N.error] : [N.status === "idle" || !N.status ? N.engineInfo : "", trimmed, { idle: "bereit", starting: "lädt das Modell …", running: "rechnet und schreibt mit …", finished: "fertig", stopped: "angehalten", error: "Fehler" }[N.status] || N.status, where.replace(/^ · /, ""), proof].filter(Boolean);
    s.replaceChildren(...parts.flatMap((x, k) => [k ? " · " : "", el("span", {}, x)]));
    s.className = "nv-status" + (N.error ? " err" : "");
  }

  /* ---------------------------------------------------------------- view "Neuronen": the real path of the computation, neuron by neuron
     Columns are real nodes, every circle one real neuron with its exact value. Between two columns either
     · a product with a weight matrix: every line is one exact contribution W[j][i]·x[i]; all contributions of a neuron add up to its value, or
     · per-neuron steps (normalisation, activation, + main stream): neuron i stays neuron i – straight lines.
     The path is traced backwards from the chosen output through the sources of each node – generic, no model-specific code. */
  const PER_NEURON = /^(ADD|ADD1|MUL|SUB|DIV|RMS_NORM|NORM|L2_NORM|SCALE|UNARY|GLU|SWIGLU|GEGLU|REGLU|SILU|GELU|SIGMOID|TANH|SOFTPLUS|CLAMP|GET_ROWS|EXP|NEG|ABS|SQR|SQRT|RELU)$/;
  const FAN_IN = 18, MAX_COLS = 7, TRACE_CACHE = 40, LIVE_TRACE_GAP_MS = 350;
  const isProduct = (n) => !!n?.w && n.in >= 0;
  const opBase = (n) => n.op.replace(/\(.*$/, "");
  // slow motion on "decision": follow the layer that is being computed right now (measured node times)
  function effectiveTarget(step) {
    if (N.target != null || N.focus) return N.target;
    const p = N.play, ov = cached(step), times = ov?.header.times;
    if (p.live || !times?.length || !(p.playing || p.t > 0) || p.t >= stepPeriod(step) || p.speed > 0.06) return null;
    const nodes = N.schemas[N.steps[step].schema], rows = rowOf(nodes), end = Math.max(...times);
    if (p.t >= end) return null;
    let i = times.findIndex((t) => t > p.t); if (i < 0) return null;
    return typeof rows[i] === "number" && nodes.some((n, k) => rows[k] === rows[i] && isProduct(n)) ? rows[i] : null;
  }
  function resolveTarget(nodes, target) {
    if (N.focus) { const i = nodes.findIndex((n) => n.name === N.focus.name); if (i >= 0) return i; }
    if (target != null) { const rows = rowOf(nodes); for (let i = nodes.length - 1; i >= 0; i--) if (isProduct(nodes[i]) && rows[i] === target) return i; }
    for (let i = nodes.length - 1; i >= 0; i--) if (isProduct(nodes[i])) return i;
    return -1;
  }
  const traceKey = (step) => `${N.session}:${step}:${effectiveTarget(step) ?? "out"}:${N.focus ? N.focus.name + "/" + N.focus.ids.join(",") : ""}`;
  async function buildTrace(step, target) {
    const s = N.steps[step], nodes = N.schemas[s.schema], pos = stepPos(step), q = `step=${step}&pos=${pos}`, session = N.session;
    // hidden, off screen or a new answer: no further request for this trace
    const api = (url) => active() && N.session === session ? window.api(url) : Promise.reject(new Error("abgebrochen"));
    let cur = resolveTarget(nodes, target);
    if (cur < 0) return { step, error: "In diesem Schritt gibt es kein Produkt mit Gewichten." };
    const fromFocus = N.focus && nodes[cur].name === N.focus.name, isOut = !fromFocus && target == null;
    let ids = fromFocus ? N.focus.ids : isOut ? s.candidates.map((c) => c.id) : null;
    const cols = [], links = [];
    if (!isProduct(nodes[cur])) {   // started at a neuron of a per-neuron column
      const p = await api(`api/net/pick?${q}&node=${cur}&ids=${ids.join(",")}`);
      cols.push({ node: cur, ids, values: p.values });
    }
    while (cols.length < MAX_COLS) {
      const n = nodes[cur];
      if (isProduct(n)) {
        const j = await api(`api/net/contrib?${q}&node=${cur}&rows=${ids ? ids.length : 12}&cols=${FAN_IN}` + (ids ? `&ids=${ids.join(",")}` : ""));
        if (!cols.length) cols.push({ node: cur, ids: j.rows.map((r) => r.j), values: j.rows.map((r) => r.y) });
        cols[cols.length - 1].sums = j.rows;
        links.push({ kind: "w", c: j.c, weight: j.weight, type: j.weight_type, K: j.in_features, M: j.out_features, rounding: j.rounding, xq: j.x_rounded,
          max: Math.max(1e-30, ...j.c.flat().map(Math.abs)) });
        cols.push({ node: n.in, ids: j.cols, values: j.x });
        cur = n.in; ids = j.cols;
        continue;
      }
      // per-neuron steps until the next node that mixes neurons (a weight product, attention, a state …)
      const ops = []; let m = cur, end = false;
      for (let hop = 0; hop < 10; hop++) {
        const x = nodes[m];
        if (m !== cur && (isProduct(x) || !PER_NEURON.test(opBase(x)))) break;
        if (!PER_NEURON.test(opBase(x))) { end = true; break; }
        const same = x.src.filter((i) => i >= 0 && sliceCount(nodes[i], pos) === sliceCount(x, pos));
        if (!same.length) { end = true; break; }
        ops.push({ node: m, others: same.length - 1 });
        m = same.find((i) => isProduct(nodes[i])) ?? same[0];
      }
      if (end || m === cur) break;
      const p = await api(`api/net/pick?${q}&node=${m}&ids=${ids.join(",")}`);
      links.push({ kind: "same", ops });
      cols.push({ node: m, ids, values: p.values });
      cur = m;
      if (!isProduct(nodes[m]) && !PER_NEURON.test(opBase(nodes[m]))) break;   // attention / state: the path through single neurons ends here
    }
    cols.reverse(); links.reverse();
    for (const c of cols) c.max = Math.max(1e-30, ...c.values.map((v) => Math.abs(v ?? 0)));
    return { step, cols, links, isOut, schema: s.schema, focusNode: fromFocus ? cur : null, target };
  }
  function ensureTrace(step, priority) {
    const key = traceKey(step), have = N.traces.get(key);
    if (have && !(have.error && have.retryAt && performance.now() > have.retryAt)) return have.pending ? null : have;
    if (N.traceBusy && !priority) return null;
    const session = N.session;
    N.traceBusy = true; N.traces.set(key, { pending: true });
    buildTrace(step, effectiveTarget(step)).then((t) => t, (e) => ({ step, error: e.message, retryAt: performance.now() + (e.message.startsWith("busy") ? 1500 : 4000) }))
      .then((t) => {
        N.traceBusy = false; if (session !== N.session) return;
        if (t.error === "abgebrochen") { N.traces.delete(key); return; }   // stopped while hidden: build again when visible
        N.traces.set(key, t); while (N.traces.size > TRACE_CACHE) N.traces.delete(N.traces.keys().next().value);
        if (!t.error) N.lastTrace = t;
        N.dirty = true;
      });
    return null;
  }
  const ncolor = (v, max, alpha = 1) => { const q = Math.round(Math.max(-1, Math.min(1, v / max)) * 127), o = (q + 128) * 3; return `rgba(${PALETTE[o]},${PALETTE[o + 1]},${PALETTE[o + 2]},${alpha})`; };
  function neuronGeometry(t, W, H) {
    const right = t.isOut ? 150 : 46, left = 40, top = 58, bottom = 44, n = t.cols.length;
    return t.cols.map((c, k) => {
      const x = n === 1 ? W / 2 : left + k * (W - left - right) / (n - 1), avail = H - top - bottom, dy = Math.min(24, avail / Math.max(1, c.ids.length));
      const y0 = top + (avail - dy * (c.ids.length - 1)) / 2;
      return { x, ys: c.ids.map((_, r) => y0 + r * dy), r: Math.max(3, Math.min(7, dy * 0.33)) };
    });
  }
  function drawNeurons() {
    const c = N.ncv, W = N.frame.clientWidth || 800, H = Math.max(380, Math.min(620, Math.round(W * 0.6))), dpr = N.dpr;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.height = H + "px"; }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const bgr = g.createRadialGradient(W * 0.55, H * 0.5, 10, W * 0.55, H * 0.5, W * 0.7); bgr.addColorStop(0, "#131c38"); bgr.addColorStop(1, "#0a0f1e");
    g.fillStyle = bgr; g.fillRect(0, 0, W, H);
    const step = N.play.step, t = N.steps[step] ? (ensureTrace(step, false), N.traces.get(traceKey(step))) : null;
    const shown = t && !t.pending && !t.error ? t : N.lastTrace && N.lastTrace.schema === N.steps[step]?.schema && !(t?.error) ? N.lastTrace : null;
    N.ndraw = null;
    g.font = "13px system-ui"; g.textBaseline = "middle"; g.fillStyle = "#c9d3ea";
    if (!N.steps.length) { g.fillText(T("Stelle unten eine Frage – dann erscheint hier der echte Rechenweg, Neuron für Neuron."), 16, 30); return; }
    if (!shown) { g.fillText(T(t?.error ? (t.error.startsWith("busy") ? "Dieser Schritt ist nicht mehr im Speicher – er wird exakt nachgerechnet, sobald die Aufnahme fertig ist." : t.error) : "lädt den Rechenweg dieses Schritts …"), 16, 30); return; }
    const nodes = N.schemas[shown.schema], ov = cached(shown.step), times = ov?.header.times || [], p = N.play;
    const revealT = shown.step !== step || p.live || !p.playing && p.t >= stepPeriod(step) ? Infinity : p.t;
    const ready = (i) => !times.length || (times[i] ?? 0) <= revealT;
    const geo = neuronGeometry(shown, W, H), hv = N.nhover, rows = rowOf(nodes);
    // links
    g.save(); g.globalCompositeOperation = "lighter";
    shown.links.forEach((l, k) => {
      const A = geo[k], B = geo[k + 1], left = shown.cols[k], rightCol = shown.cols[k + 1];
      if (!ready(left.node)) return;
      const t0 = times[left.node] ?? 0, t1 = times[rightCol.node] ?? 0;
      const frac = revealT === Infinity || !times.length ? 1 : Math.max(0, Math.min(1, (revealT - t0) / Math.max(1e-9, t1 - t0)));
      if (frac <= 0) return;
      const dx = B.x - A.x;
      if (frac < 1) g.setLineDash([dx * 1.25 * frac, 1e5]); else g.setLineDash([]);
      if (l.kind === "w") {
        rightCol.ids.forEach((_, r) => left.ids.forEach((__, i) => {
          const v = l.c[r]?.[i]; if (v == null) return;
          const a = Math.pow(Math.abs(v) / l.max, 0.7), dim = hv && !((hv.k === k + 1 && hv.r === r) || (hv.k === k && hv.r === i)) ? 0.12 : 1;
          if (a < 0.02) return;
          g.strokeStyle = v >= 0 ? `rgba(255,170,64,${0.85 * a * dim})` : `rgba(90,150,255,${0.85 * a * dim})`; g.lineWidth = 0.5 + 2.2 * a;
          g.beginPath(); g.moveTo(A.x, A.ys[i]); g.bezierCurveTo(A.x + dx * 0.5, A.ys[i], B.x - dx * 0.5, B.ys[r], B.x, B.ys[r]); g.stroke();
        }));
      } else {
        rightCol.ids.forEach((_, r) => {
          const v = left.values[r] ?? 0, a = Math.pow(Math.abs(v) / left.max, 0.6), dim = hv && hv.r !== r ? 0.15 : 1;
          g.strokeStyle = ncolor(v, left.max, (0.25 + 0.6 * a) * dim); g.lineWidth = 1 + 1.5 * a;
          g.beginPath(); g.moveTo(A.x, A.ys[r]); g.bezierCurveTo(A.x + dx * 0.5, A.ys[r], B.x - dx * 0.5, B.ys[r], B.x, B.ys[r]); g.stroke();
        });
      }
    });
    g.restore(); g.setLineDash([]);
    // link captions (under the columns)
    g.font = "11px system-ui"; g.textAlign = "center"; g.fillStyle = "#8a97b8";
    shown.links.forEach((l, k) => {
      const x = (geo[k].x + geo[k + 1].x) / 2;
      const text = l.kind === "w" ? T("× Gewichte") + " " + l.K + "→" + l.M : l.ops.map((o) => OPS[opBase(nodes[o.node])]?.[0] || opBase(nodes[o.node])).reverse().join(" → ");
      g.fillText(clip(g, text, geo[k + 1].x - geo[k].x - 6), x, H - 14);
    });
    // columns
    const pending = !shown || shown.step !== step;
    shown.cols.forEach((col, k) => {
      const G = geo[k], n = nodes[col.node], on = ready(col.node), tt = nodeTitle(n), row = rows[col.node];
      g.textAlign = "center"; g.fillStyle = on ? "#e8edf8" : "#59627a"; g.font = "600 11px system-ui";
      // narrow (phone): the titles take turns on two lines, each gets the width of two columns; the detail line is left out
      const colW = geo.length > 1 ? geo[1].x - geo[0].x : W, narrow = colW < 48;
      const tw = narrow ? Math.max(20, 2 * colW - 6) : Math.min(120, colW - 8), hx = Math.max(tw / 2 + 4, Math.min(W - tw / 2 - 4, G.x));
      g.fillText(clip(g, T(tt.title), tw), hx, narrow && k % 2 ? 32 : 18);
      if (!narrow) { g.font = "10px system-ui"; g.fillStyle = "#8a97b8"; g.fillText(clip(g, T(rowLabel(row)) + " · " + fmt(sliceCount(n, stepPos(shown.step))), tw), hx, 32); }
      col.ids.forEach((id, r) => {
        const y = G.ys[r], v = col.values[r] ?? 0, hot = hv && hv.k === k && hv.r === r;
        if (on) { g.save(); g.shadowColor = ncolor(v, col.max, 0.9); g.shadowBlur = 10 * Math.pow(Math.abs(v) / col.max, 0.6); g.fillStyle = ncolor(v, col.max); g.beginPath(); g.arc(G.x, y, G.r + (hot ? 2 : 0), 0, 7); g.fill(); g.restore(); }
        g.strokeStyle = hot ? "#fff" : on ? "rgba(255,255,255,.55)" : "rgba(255,255,255,.15)"; g.lineWidth = hot ? 2 : 1; g.beginPath(); g.arc(G.x, y, G.r + (hot ? 2 : 0), 0, 7); g.stroke();
      });
      if (k === shown.cols.length - 1 && shown.isOut) {   // the decision: candidate tokens with their real probability
        const s = N.steps[shown.step]; g.textAlign = "left"; g.font = "12px ui-monospace, monospace";
        col.ids.forEach((id, r) => {
          const cand = s.candidates.find((c) => c.id === id); if (!cand) return;
          const best = cand === s.candidates[0];
          g.fillStyle = on ? (best ? "#2fcf8a" : "#c9d3ea") : "#59627a";
          g.fillText(clip(g, visibleText(cand.text), 84), G.x + 12, G.ys[r]);
          g.fillStyle = "#8a97b8"; g.font = "10px system-ui"; g.fillText(fmt(cand.p * 100, cand.p < 0.001 ? 2 : 1) + " %", G.x + 100, G.ys[r]); g.font = "12px ui-monospace, monospace";
        });
      }
    });
    // the rest: all other contributions of each neuron together (a neuron is the sum of ALL its inputs, the lines are only the strongest)
    shown.links.forEach((l, k) => {
      if (l.kind !== "w" || !ready(shown.cols[k + 1].node)) return;
      const B = geo[k + 1], col = shown.cols[k + 1];
      col.ids.forEach((_, r) => { const sm = col.sums?.[r]; if (!sm) return;
        const a = Math.min(1, Math.abs(sm.rest) / Math.max(1e-9, sm.abs_total) * 2.5);
        const grad = g.createLinearGradient(B.x - 34, B.ys[r] + 9, B.x - 4, B.ys[r]); grad.addColorStop(0, "rgba(255,255,255,0)"); grad.addColorStop(1, sm.rest >= 0 ? `rgba(255,170,64,${0.25 + 0.6 * a})` : `rgba(90,150,255,${0.25 + 0.6 * a})`);
        g.strokeStyle = grad; g.lineWidth = 1.5; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(B.x - 34, B.ys[r] + 9); g.lineTo(B.x - B.r - 1, B.ys[r]); g.stroke(); g.setLineDash([]); });
      const kk = l.K - shown.cols[k].ids.length;
      g.font = "10px system-ui"; g.textAlign = "center"; g.fillStyle = "#6f7b99"; g.fillText(`+ ${fmt(kk)} ${T("weitere je Neuron (gestrichelt)")}`, (geo[k].x + B.x) / 2, H - 28);
    });
    clockLine(g, step, revealT, times, W, 50, "center");
    if (pending) { g.textAlign = "left"; g.fillStyle = "#8a97b8"; g.font = "11px system-ui"; g.fillText(T("zeigt noch Schritt") + " " + shown.step + " …", 10, 50); }
    g.textAlign = "left";
    N.ndraw = { t: shown, geo };
  }
  // slow motion: where the computation of this step is right now (measured times of the nodes)
  function clockLine(g, step, revealT, times, W, y = 18, align = "right") {
    if (revealT === Infinity || !times.length) return;
    const nodes = N.schemas[N.steps[step].schema], rows = rowOf(nodes), end = Math.max(...times);
    let i = times.findIndex((t) => t > revealT); if (i < 0) i = times.length - 1;
    const text = `${T("Rechenzeit")} ${fmt(Math.min(revealT, end) * 1000, 2)} / ${fmt(end * 1000, 2)} ms · ${T("gerade")}: ${T(rowLabel(rows[i]))} · ${T(nodeTitle(nodes[i]).title)}`;
    g.save(); g.font = "600 12px system-ui"; g.textAlign = align; g.fillStyle = "#ffd27a"; g.fillText(clip(g, text, W - 24), align === "center" ? W / 2 : W - 12, y); g.restore();
  }
  function clip(g, text, w) { if (g.measureText(text).width <= w) return text; let s = text; while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }
  function neuronAt(ev) {
    const d = N.ndraw; if (!d) return null;
    const r = N.ncv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    for (let k = 0; k < d.geo.length; k++) { const G = d.geo[k]; if (Math.abs(x - G.x) > Math.max(10, G.r + 4) && !(d.t.isOut && k === d.geo.length - 1 && x > G.x && x < G.x + 140)) continue;
      for (let i = 0; i < G.ys.length; i++) if (Math.abs(y - G.ys[i]) <= Math.max(6, (G.ys[1] - G.ys[0] || 20) / 2)) return { k, r: i }; }
    return null;
  }
  function neuronTip(ev) {
    const h = neuronAt(ev), d = N.ndraw; N.nhover = h; N.dirty = true;
    if (!h) { N.tip.hidden = true; return; }
    const t = d.t, col = t.cols[h.k], nodes = N.schemas[t.schema], n = nodes[col.node], id = col.ids[h.r], v = col.values[h.r], tt = nodeTitle(n);
    const parts = [el("b", { translate: tt.unnamed ? null : "no" }, tt.title), " · ", el("span", {}, rowLabel(rowOf(nodes)[col.node])), el("div", {}, tt.sub)];
    if (t.isOut && h.k === t.cols.length - 1) {
      const cand = N.steps[t.step].candidates.find((c) => c.id === id);
      parts.push(el("div", {}, el("span", {}, "Token"), " ", tok(cand?.text), " · ", el("span", {}, "Logit"), " ", el("b", { translate: "no" }, exact(v)), " · ", el("span", {}, "Wahrscheinlichkeit"), " ", el("b", { translate: "no" }, fmt((cand?.p || 0) * 100, 2) + " %")));
    } else parts.push(el("div", {}, el("span", {}, "Neuron"), " ", el("b", { translate: "no" }, "#" + id), " · ", el("span", {}, "Wert"), " ", el("b", { translate: "no" }, exact(v))));
    const sum = col.sums?.[h.r], inLink = t.links[h.k - 1];
    if (sum && inLink?.kind === "w") parts.push(el("small", {}, el("span", {}, `= Summe aus ${fmt(inLink.K)} Beiträgen (Gewicht × Eingang).`), " ",
      el("span", {}, `Die ${t.cols[h.k - 1].ids.length} Linien links sind die stärksten (${fmt(100 * sum.shown_abs / sum.abs_total, 0)} % des Betrags), alle übrigen zusammen:`), " ", el("span", { translate: "no" }, exact(sum.rest)), ...kernelNote(sum), ". ",
      el("span", {}, "Nachgerechnet:"), " ", el("span", { translate: "no" }, exact(sum.sum)), " ", Math.abs(sum.sum - sum.y) > 1e-6 * Math.max(1, sum.abs_total) ? el("span", {}, `(Grafikkarte rundet anders: Abweichung ${exact(sum.sum - sum.y)})`) : el("span", {}, "✓ genau der Wert des Modells")));
    const outLink = t.links[h.k];
    if (outLink?.kind === "w" && outLink.rounding !== "none") parts.push(el("small", {}, el("span", {}, `Für das Produkt rundet llama.cpp diesen Wert auf ${ROUNDING[outLink.rounding] || outLink.rounding} (aus den Zahlen des Modells ermittelt):`), " ", el("span", { translate: "no" }, exact(outLink.xq[h.r]))));
    if (outLink?.kind === "same") parts.push(el("small", {}, el("span", {}, "Danach bleibt es dasselbe Neuron:"), " ", el("span", {}, outLink.ops.map((o) => OPS[opBase(nodes[o.node])]?.[0] || opBase(nodes[o.node])).reverse().join(" → "))));
    parts.push(el("small", {}, el("span", {}, "klicken: diesem Neuron rückwärts folgen")));
    N.tip.replaceChildren(...parts); N.tip.hidden = false;
    const r = N.ncv.getBoundingClientRect();
    N.tip.style.left = Math.min(r.width - 300, Math.max(0, ev.clientX - r.left + 14)) + "px"; N.tip.style.top = (ev.clientY - r.top + 16) + "px";
  }
  function neuronClick(ev) {
    const h = neuronAt(ev); if (!h) return;
    const t = N.ndraw.t, col = t.cols[h.k], n = N.schemas[t.schema][col.node];
    N.focus = { name: n.name, ids: [col.ids[h.r]], label: (t.isOut && h.k === t.cols.length - 1 ? visibleText(N.steps[t.step].candidates.find((c) => c.id === col.ids[h.r])?.text) : "#" + col.ids[h.r]) + " · " + nodeTitle(n).title };
    N.lastTrace = null; N.nhover = null; N.tip.hidden = true; renderNeuronBar(); N.dirty = true;
  }
  function renderNeuronBar() {
    const bar = N.nbar; if (!bar) return;
    const s = N.steps[N.play.step], nodes = s ? N.schemas[s.schema] : null;
    const layers = nodes ? [...new Set(rowOf(nodes).filter((r) => typeof r === "number"))].sort((a, b) => a - b) : [];
    const sel = el("select", { class: "nv-speed", title: "Von wo aus der Rechenweg zurückverfolgt wird", onchange: (ev) => { N.target = ev.target.value === "" ? null : +ev.target.value; N.focus = null; N.lastTrace = null; renderNeuronBar(); N.dirty = true; } },
      el("option", { value: "" }, "Entscheidung: nächstes Token (Zeitlupe: folgt der rechnenden Schicht)"), layers.map((l) => el("option", { value: l }, `Schicht ${l}`)));
    sel.value = N.target == null ? "" : String(N.target);
    bar.replaceChildren(...[el("span", { class: "nv-muted" }, "Rückwärts ab:"), sel,
      N.focus ? el("span", { class: "nv-focus" }, el("span", {}, "Fokus:"), " ", el("b", { translate: "no" }, N.focus.label), el("button", { class: "nv-x", title: "Fokus aufheben", onclick: () => { N.focus = null; N.lastTrace = null; renderNeuronBar(); N.dirty = true; } }, "×")) : null,
      el("span", { class: "nv-muted nv-legend-line" }, el("i", { class: "nv-sw pos" }), el("span", {}, "Beitrag positiv"), el("i", { class: "nv-sw neg" }), el("span", {}, "negativ · Linie = Gewicht × Eingang, exakt"))].filter(Boolean));
  }

  /* ---------------------------------------------------------------- view "Tiefe": the layers as a stack of planes in 3D, every point one square of the overview */
  function depthPoints(step) {
    const lay = currentLayout(step), ov = cached(step); if (!lay || !ov) return null;
    const key = `${N.session}:${step}:${lay.B}`; if (N.depth?.key === key) return N.depth;
    const R = lay.rows.length, pts = [];
    lay.rows.forEach((row, ri) => {
      const blocks = lay.blocks.filter((b) => b.row === row), total = blocks.reduce((a, b) => a + (ov.header.nodes[b.i]?.bins || 0), 0), side = Math.ceil(Math.sqrt(total));
      let k = 0;
      for (const b of blocks) { const h = ov.header.nodes[b.i]; if (!h) continue;
        for (let j = 0; j < h.bins; j++, k++) { const q = ov.data[h.offset + j]; if (Math.abs(q) < 10) continue;
          pts.push(((k % side) / side) * 2 - 1, (Math.floor(k / side) / side) * 2 - 1, ri / Math.max(1, R - 1) * 2 - 1, q, b.i); } }
    });
    return (N.depth = { key, pts: Float32Array.from(pts), rows: lay.rows, step });
  }
  function drawDepth(now) {
    const c = N.dcv, W = N.frame.clientWidth || 800, H = Math.max(360, Math.min(600, Math.round(W * 0.58))), dpr = 1;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.height = H + "px"; }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const step = N.play.step, d = depthPoints(step);
    if (!d) { g.fillStyle = "#0a0f1e"; g.fillRect(0, 0, W, H); g.fillStyle = "#c9d3ea"; g.font = "13px system-ui"; g.fillText(T(N.steps.length ? "lädt die Zahlen dieses Schritts …" : "Stelle unten eine Frage – dann erscheint hier jede Zahl, die das Modell berechnet."), 16, 30); return; }
    const ov = cached(step), times = ov.header.times || [], p = N.play;
    const revealT = p.live || !p.playing && p.t >= stepPeriod(step) ? Infinity : p.t;
    const img = N.dimg && N.dimg.width === W && N.dimg.height === H ? N.dimg : (N.dimg = new ImageData(W, H)), px = img.data;
    for (let i = 0; i < px.length; i += 4) { px[i] = 10; px[i + 1] = 15; px[i + 2] = 30; px[i + 3] = 255; }
    const yaw = N.yaw, pitch = N.pitch, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const S = Math.min(W, H) * 0.36, DZ = 1.15, F = 3.4, P = d.pts;
    for (let i = 0; i < P.length; i += 5) {
      const later = revealT !== Infinity && (times[P[i + 4]] ?? 0) > revealT;
      const u = P[i] * 0.9, v = P[i + 1] * 0.9, z = P[i + 2] * DZ;
      const x1 = u * cy + z * sy, z1 = -u * sy + z * cy, y2 = v * cp - z1 * sp, z2 = v * sp + z1 * cp;
      const sc = F / (F + z2), X = Math.round(W / 2 + x1 * S * sc), Y = Math.round(H / 2 + y2 * S * sc);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const q = P[i + 3], o = (q + 128) * 3, a = 0.35 + 0.65 * Math.abs(q) / 127, idx = (Y * W + X) * 4;
      if (later) { px[idx] = Math.min(255, px[idx] + 9); px[idx + 1] = Math.min(255, px[idx + 1] + 11); px[idx + 2] = Math.min(255, px[idx + 2] + 16); continue; }
      px[idx] = Math.min(255, px[idx] + PALETTE[o] * a); px[idx + 1] = Math.min(255, px[idx + 1] + PALETTE[o + 1] * a); px[idx + 2] = Math.min(255, px[idx + 2] + PALETTE[o + 2] * a);
      if (Math.abs(q) > 90 && X + 1 < W && Y + 1 < H) for (const j of [idx + 4, idx + W * 4]) { px[j] = Math.min(255, px[j] + PALETTE[o] * 0.6); px[j + 1] = Math.min(255, px[j + 1] + PALETTE[o + 1] * 0.6); px[j + 2] = Math.min(255, px[j + 2] + PALETTE[o + 2] * 0.6); }
    }
    g.putImageData(img, 0, 0);
    // plane labels
    g.font = "10px system-ui"; g.fillStyle = "rgba(201,211,234,.75)"; g.textBaseline = "middle";
    const R = d.rows.length, every = Math.max(1, Math.ceil(R / 8));
    d.rows.forEach((row, ri) => { if (ri % every && ri !== R - 1) return;
      const u = -0.95, v = -0.95, z = (ri / Math.max(1, R - 1) * 2 - 1) * DZ, x1 = u * cy + z * sy, z1 = -u * sy + z * cy, y2 = v * cp - z1 * sp, z2 = v * sp + z1 * cp, sc = F / (F + z2);
      g.fillText(T(rowLabel(row)), W / 2 + x1 * S * sc - 4 - g.measureText(T(rowLabel(row))).width, H / 2 + y2 * S * sc); });
    g.fillStyle = "#8a97b8"; g.fillText(T("ziehen zum Drehen · jede Ebene eine Schicht, jeder Punkt ein Kästchen aus „Alle Zahlen“"), 10, H - 12);
    clockLine(g, step, revealT, times, W);
  }

  /* ---------------------------------------------------------------- try it yourself (info): games with the real numbers of this step */
  async function gameSum(box) {
    const step = N.play.step, s = N.steps[step], nodes = N.schemas[s.schema], target = (() => { for (let i = nodes.length - 1; i >= 0; i--) if (isProduct(nodes[i])) return i; return -1; })();
    if (target < 0) { box.replaceChildren(el("p", {}, "In diesem Schritt gibt es kein Produkt mit Gewichten.")); return; }
    let j;
    try { j = await api(`api/net/contrib?step=${step}&pos=${stepPos(step)}&node=${target}&rows=1&cols=10&ids=${s.candidates[0].id}`); }
    catch (e) { box.replaceChildren(el("p", { class: "nv-warn" }, e.message.startsWith("busy") ? "Sobald die Aufnahme fertig ist, kannst du hier selbst rechnen." : e.message)); return; }
    const row = j.rows[0], parts = j.c[0].map((c, k) => ({ c, w: row.w[k], x: j.x_rounded[k], i: j.cols[k] })), tiles = el("div", { class: "nv-tiles" });
    const bar = el("canvas", { class: "nv-sumbar" }), status = el("p", { class: "nv-sumtext" });
    const used = new Set(); let restUsed = false;
    const total = () => parts.reduce((a, p, k) => a + (used.has(k) ? p.c : 0), 0) + (restUsed ? row.rest : 0);
    const drawBar = () => {
      const W = bar.clientWidth || 600, H = 46; bar.width = W; bar.height = H; const g = bar.getContext("2d");
      const vals = [0, row.y, total(), ...parts.map((p) => p.c)], lo = Math.min(...vals, 0), hi = Math.max(...vals), X = (v) => 10 + (v - lo) / Math.max(1e-9, hi - lo) * (W - 20);
      g.fillStyle = "#1a2340"; g.fillRect(0, 18, W, 12); g.fillStyle = "#59627a"; g.fillRect(X(0) - 1, 12, 2, 24);
      const cur = total(); g.fillStyle = cur >= 0 ? "#ffb048" : "#4da3ff"; g.fillRect(Math.min(X(0), X(cur)), 20, Math.abs(X(cur) - X(0)), 8);
      g.fillStyle = "#2fcf8a"; g.fillRect(X(row.y) - 1.5, 8, 3, 32); g.font = "11px system-ui"; g.fillText(T("Ziel") + " " + exact(row.y), Math.min(W - 110, X(row.y) + 4), 9);
    };
    const update = () => {
      const done = used.size === parts.length && restUsed, cur = total();
      status.replaceChildren(...[el("span", {}, `${fmt(used.size + (restUsed ? j.in_features - parts.length : 0))} von ${fmt(j.in_features)} Beiträgen addiert:`), " ", el("b", { translate: "no" }, exact(cur)), " ",
        done ? el("span", { class: "nv-ok" }, Math.abs(cur - row.y) <= 1e-6 * Math.max(1, row.abs_total) ? "✓ genau der Wert, den das Modell berechnet hat" : `✓ bis auf die Reihenfolge der Additionen (${exact(cur - row.y)})`) : null].filter(Boolean));
      drawBar();
      if (done) { const top = parts.reduce((a, p) => a + Math.abs(p.c), 0);
        status.append(el("br"), el("small", { class: "nv-muted" }, el("span", {}, `Die ${parts.length} größten Beiträge machen nur ${fmt(100 * top / row.abs_total, 1)} % aller Beträge aus – ein Neuron entsteht aus Tausenden kleiner Beiträge, nicht aus wenigen großen.`))); }
    };
    parts.forEach((p, k) => tiles.append(el("button", { class: "nv-tile " + (p.c >= 0 ? "pos" : "neg"), onclick: (ev) => { if (used.has(k)) used.delete(k); else used.add(k); ev.currentTarget.classList.toggle("on"); update(); } },
      el("small", { translate: "no" }, "#" + p.i), el("span", { translate: "no" }, `${exact(p.w).slice(0, 7)} × ${exact(p.x).slice(0, 7)}`), el("b", { translate: "no" }, (p.c >= 0 ? "+" : "") + exact(p.c).slice(0, 8)))));
    tiles.append(el("button", { class: "nv-tile rest", onclick: (ev) => { restUsed = !restUsed; ev.currentTarget.classList.toggle("on"); update(); } },
      el("small", {}, `alle übrigen ${fmt(j.in_features - parts.length)}`), el("span", {}, "zusammen"), el("b", { translate: "no" }, (row.rest >= 0 ? "+" : "") + exact(row.rest).slice(0, 8)),
      row.kernel ? el("small", {}, el("span", {}, "inkl. Rundung der Grafikkarte"), " ", el("span", { translate: "no" }, exact(row.kernel).slice(0, 9))) : null));
    box.replaceChildren(el("p", {}, el("span", {}, "Das Modell gibt dem Token"), " ", tok(s.candidates[0].text), " ", el("span", {}, "den Wert (Logit)"), " ", el("b", { translate: "no" }, exact(row.y)), ". ",
      el("span", {}, `Der entsteht aus ${fmt(j.in_features)} Multiplikationen: jedes Neuron des Endzustands mal sein Gewicht für dieses Token. Tippe die Beiträge an und addiere selbst – das sind die echten Zahlen.`)), tiles, bar, status);
    requestAnimationFrame(update);
  }
  function gameGuess(box) {
    const pool = N.steps.map((s, i) => i).filter((i) => i > 0 && N.steps[i].candidates.length >= 3 && !isEnd(N.steps[i]));
    if (!pool.length) { box.replaceChildren(el("p", {}, "Sobald das Modell ein paar Token geschrieben hat, kannst du hier raten.")); return; }
    const hard = pool.filter((i) => N.steps[i].p < 0.9), from = hard.length ? hard : pool, i = from[Math.floor(Math.random() * from.length)], s = N.steps[i];
    const before = joinBytes(N.steps.slice(0, i)), shownText = before.length > 140 ? "…" + before.slice(-140) : before;
    const options = s.candidates.slice(0, 4).map((c, k) => ({ ...c, k })).sort(() => Math.random() - 0.5);
    const result = el("div", { class: "nv-guess-result" }), score = N.game || (N.game = { right: 0, total: 0 });
    const buttons = options.map((o) => el("button", { class: "nv-guess-btn", translate: "no", onclick: () => reveal(o) }, visibleText(o.text)));
    function reveal(choice) {
      buttons.forEach((b) => { b.disabled = true; }); score.total++; if (choice.k === 0) score.right++;
      result.replaceChildren(el("p", {}, choice.k === 0 ? el("b", { class: "nv-ok" }, "Richtig!") : el("b", { class: "nv-warn" }, "Das Modell hat anders gewählt."), " ", el("span", {}, `Punkte: ${score.right} von ${score.total}`)),
        ...options.slice().sort((a, b) => b.p - a.p).map((o) => el("div", { class: "nv-cand" + (o.k === 0 ? " best" : "") }, el("span", { translate: "no" }, visibleText(o.text)),
          el("i", { style: `width:${Math.max(1, o.p * 100)}%` }), el("span", { translate: "no" }, fmt(o.p * 100, 1) + " %"))),
        el("button", { class: "nv-btn", onclick: () => gameGuess(box) }, "Nächste Stelle"), " ", el("button", { class: "nv-btn", onclick: () => { N.infoBox.hidden = true; seek(i, 0, false); } }, "Im Netz ansehen"));
    }
    box.replaceChildren(el("p", {}, el("span", {}, `Stelle ${i + 1}: Welches Token schreibt das Modell als Nächstes?`)), el("div", { class: "nv-guess-text", translate: "no" }, shownText || "∅", el("span", { class: "nv-caret" }, "▍")),
      el("div", { class: "nv-guess-opts" }, buttons), result);
  }

  /* ---------------------------------------------------------------- info: explained with the real data of this step */
  async function openInfo() {
    const step = N.play.step, s = N.steps[step], nodes = s ? N.schemas[s.schema] : null;
    const box = el("div", { class: "nv-info" }); N.infoBox.replaceChildren(box); N.infoBox.hidden = false;
    // the numbers of this step may not be loaded yet (the view was out of sight while the answer came)
    let ov = cached(step);
    if (s && !ov) {
      box.append(el("button", { class: "nv-x", onclick: () => { N.infoBox.hidden = true; } }, "×"), el("p", { class: "nv-muted" }, "lädt …"));
      ov = await overview(step, true);
      if (N.infoBox.firstChild !== box || N.infoBox.hidden) return;   // closed or opened again meanwhile
      box.replaceChildren();
    }
    const close = el("button", { class: "nv-x", onclick: () => { N.infoBox.hidden = true; } }, "×");
    const section = (title, ...body) => el("section", {}, el("h4", {}, title), ...body);
    if (!s || !ov) { box.append(close, section("Neuronales Netz", el("p", {}, "Stell zuerst eine Frage. Alle Erklärungen hier zeigen dann die echten Zahlen des gerade gewählten Tokens."))); return; }
    const pos = stepPos(step), total = nodes.reduce((a, n) => a + sliceCount(n, pos), 0), lay = currentLayout(step);
    // 1: what one square is – a real node of this step, magnified
    const sample = nodes.findIndex((n) => /ffn_swiglu|ffn_geglu/.test(n.base)) >= 0 ? nodes.findIndex((n) => /ffn_swiglu|ffn_geglu/.test(n.base)) : nodes.findIndex((n) => n.op === "MUL_MAT");
    const zoom = el("canvas", { class: "nv-zoom" }); drawNode(zoom, ov, sample, 6);
    // 2: the main stream through the layers (l_out or the last ADD of every row)
    const stream = el("canvas", { class: "nv-stream" }); drawStream(stream, ov, nodes, lay);
    // 3: attention of this token (first softmax), exact values
    const att = el("div", {}, el("small", { class: "nv-muted" }, "lädt die Attention-Gewichte …"));
    // 4: operations of this model
    const ops = {}; nodes.forEach((n) => { const k = n.op.replace(/\(.*$/, ""); ops[k] = (ops[k] || 0) + 1; });
    const sumGame = el("div", { class: "nv-game" }, el("small", { class: "nv-muted" }, "lädt die echten Beiträge …")), guessGame = el("div", { class: "nv-game" });
    const products = nodes.filter(isProduct).length;
    box.append(close,
      section("Selbst ausprobieren: rechne ein Neuron nach", sumGame),
      section("Rate wie das Modell", guessGame),
      section("Drei Ansichten derselben Zahlen", el("div", { class: "nv-ops" },
        el("div", {}, el("b", {}, "Neuronen"), el("span", {}, "Der Rechenweg vom Ergebnis rückwärts: Spalten sind echte Rechenschritte, Kreise echte Neuronen. Zwischen zwei Spalten mit Gewichten ist jede Linie genau ein Beitrag Gewicht × Eingang – orange erhöht, blau verringert den Wert rechts. Gerade Linien: das Neuron bleibt dasselbe (Normierung, Aktivierung, + Hauptstrom)."), " ", el("span", {}, `Dieses Modell hat in diesem Schritt ${products} solcher Gewichts-Produkte. Gezeigt werden je Neuron die ${FAN_IN} stärksten Beiträge; der Rest steht im Tooltip, die Summe ist genau der Wert des Modells.`)),
        el("div", {}, el("b", {}, "Alle Zahlen"), el("span", {}, "Jede Zahl jedes Rechenschritts auf einmal, eine Zeile pro Schicht. Klick auf einen Block zeigt alle Werte exakt.")),
        el("div", {}, el("b", {}, "3D"), el("span", {}, "Dieselben Kästchen wie in „Alle Zahlen“, jede Schicht als Ebene im Raum – so sieht man, wie das Token Schicht für Schicht durch das Netz wandert. Ziehen dreht.")))),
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
    gameSum(sumGame); gameGuess(guessGame);
    // attention: real weights of the first attention softmax
    const ai = nodes.findIndex((n) => n.op === "SOFT_MAX" && N.schemas[s.schema][nodes.indexOf(n)]);
    if (ai < 0) { att.replaceChildren(el("p", {}, "Dieses Modell hat in diesem Schritt keine Softmax-Attention (z. B. nur Zustands-Schichten).")); return; }
    try {
      const r = await fetch(`api/net/values?step=${step}&node=${ai}&pos=${pos}&from=0&count=4194304`, { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Fehler " + r.status);
      const v = new Float32Array(await r.arrayBuffer()), n = nodes[ai], ctx = contextTokens(step), keys = n.ne[0], heads = v.length / keys;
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
    N.ncv = el("canvas", { class: "nv-neurons", "aria-label": "Der echte Rechenweg Neuron für Neuron – Linien sind exakte Beiträge, klicken zum Rückwärts-Folgen" });
    N.dcv = el("canvas", { class: "nv-depth", "aria-label": "Alle Schichten als Ebenen im Raum – ziehen zum Drehen" });
    N.nbar = el("div", { class: "nv-nbar" });
    N.ncv.onmousemove = neuronTip; N.ncv.onmouseleave = () => { N.tip.hidden = true; N.nhover = null; N.dirty = true; }; N.ncv.onclick = neuronClick;
    N.dcv.onpointerdown = (ev) => { N.dragging = { x: ev.clientX, y: ev.clientY, yaw: N.yaw, pitch: N.pitch }; N.dcv.setPointerCapture(ev.pointerId); };
    N.dcv.onpointermove = (ev) => { const d = N.dragging; if (!d) return; N.yaw = d.yaw + (ev.clientX - d.x) * 0.01; N.pitch = Math.max(-1.2, Math.min(1.2, d.pitch + (ev.clientY - d.y) * 0.01)); N.depthDirty = true; };
    N.dcv.onpointerup = N.dcv.onpointercancel = () => { N.dragging = null; };
    N.viewBtns = [["neurons", "Neuronen", "Der echte Rechenweg: Spalten aus Neuronen, jede Linie ein exakter Beitrag"], ["grid", "Alle Zahlen", "Alle Zahlen aller Rechenschritte, Schicht für Schicht"], ["depth", "3D", "Die Schichten als Ebenen im Raum"]]
      .map(([v, t, title]) => el("button", { class: "nv-view", "data-v": v, title, onclick: () => setView(v) }, t));
    N.detailBox = el("div", { class: "nv-detail", hidden: true });
    N.infoBox = el("div", { class: "nv-info-wrap", hidden: true });
    N.tokens = el("div", { class: "nv-tokens" }); N.side = el("div", { class: "nv-side" });
    N.statusEl = el("span", { class: "nv-status" });
    N.tl = el("canvas", { class: "nv-tl", "aria-label": "Zeitleiste – klicken oder ziehen zum Spulen" });
    N.tl.onmousemove = (ev) => { const r = N.tl.getBoundingClientRect(), k = tlStepAt(ev.clientX - r.left, r.width); if (k !== N.tlHover) { N.tlHover = k; renderTimeline(); } };
    N.tl.onmouseleave = () => { N.tlHover = null; renderTimeline(); };
    N.playBtn = el("button", { class: "nv-btn nv-play", title: "Abspielen / Pause (Leertaste)", onclick: () => { const p = N.play; if (p.live) { p.live = false; p.playing = false; } else p.playing = !p.playing; N.dirty = true; } }, icon("pause")); N.playBtn.dataset.icon = "pause"; N.playBtn.setAttribute("aria-label", "Abspielen / Pause (Leertaste)");
    N.liveBtn = el("button", { class: "nv-btn nv-live", title: "Zum neuesten Token springen", onclick: () => { N.play.live = true; N.play.playing = true; N.dirty = true; } }, el("i", { class: "nv-dot" }), "LIVE");
    const speed = el("select", { class: "nv-speed", title: "Geschwindigkeit", onchange: (ev) => { N.play.speed = +ev.target.value; if (N.play.live) { N.play.live = false; N.play.playing = true; N.play.t = 0; } } },
      SPEEDS.map(([v, t]) => el("option", { value: v }, t)));
    N.speedSel = speed;
    const controls = el("div", { class: "nv-controls" },
      el("div", { class: "nv-transport" },
        el("button", { class: "nv-btn nv-icon", title: "Ein Token zurück (←)", "aria-label": "Ein Token zurück (←)", onclick: () => seek(N.play.step - 1, 0, false) }, icon("prev")), N.playBtn,
        el("button", { class: "nv-btn nv-icon", title: "Ein Token weiter (→)", "aria-label": "Ein Token weiter (→)", onclick: () => seek(N.play.step + 1, 0, false) }, icon("next"))),
      speed, N.tl, N.liveBtn);
    const scrub = (ev) => { const r = N.tl.getBoundingClientRect(), i = tlStepAt(ev.clientX - r.left, r.width); if (i >= 0) seek(i, 0, N.play.playing); };
    N.tl.onpointerdown = (ev) => { N.tl.setPointerCapture(ev.pointerId); scrub(ev); N.tl.onpointermove = scrub; };
    N.tl.onpointerup = () => { N.tl.onpointermove = null; };
    N.canvas.onmousemove = showTip; N.canvas.onmouseleave = () => { N.tip.hidden = true; N.hover = null; N.dirty = true; };
    N.canvas.onclick = (ev) => { const b = blockAt(ev); if (!b) return; N.selected = b.i; N.detail = null; loadDetail(); N.dirty = true; };
    N.canvas.onkeydown = (ev) => { if (ev.key === " ") { ev.preventDefault(); N.playBtn.click(); } else if (ev.key === "ArrowLeft") seek(N.play.step - 1, 0, false); else if (ev.key === "ArrowRight") seek(N.play.step + 1, 0, false); };
    box.replaceChildren(el("div", { class: "nv-card" },
      el("div", { class: "nv-head" }, el("b", {}, "Neuronales Netz"), el("span", { class: "nv-views" }, N.viewBtns), el("span", { class: "nv-muted" }, " · jede Zahl, die das Modell berechnet – echt, nichts simuliert"), N.statusEl,
        el("button", { class: "nv-info-btn", title: "Wie lese ich das? – mit den echten Zahlen erklärt", onclick: openInfo }, "i")),
      N.infoBox, controls,
      el("div", { class: "nv-stage" }, N.frame = el("div", { class: "nv-net-frame" }, N.nbar, N.ncv, N.canvas, N.dcv, N.tip), N.side),
      N.detailBox, N.tokens));
    new ResizeObserver(() => { N.layouts = {}; N.dirty = true; }).observe(N.frame);
    setView(["neurons", "grid", "depth"].includes(N.view) ? N.view : "neurons");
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
        api("api/net/status").then((s) => {
          if (!s.available) { N.error = "NetView-Engine nicht erreichbar – einrichten mit: python engine/install.py --run (engine/README.md)"; renderStatus(); return; }
          // where it computes: the first graphics device the engine found (else the CPU), and its llama.cpp version
          const gpu = (s.devices || []).find((d) => !/^cpu/i.test(d.name));
          N.engineInfo = [gpu ? gpu.description || gpu.name : "Prozessor", s.llama_cpp ? "llama.cpp " + String(s.llama_cpp).split("-")[0] : ""].filter(Boolean).join(" · ");
          renderStatus();
        }).catch(() => {});
        poll(); wake();
        clearInterval(N.keepTimer); N.keepTimer = setInterval(() => { if (active()) api(`api/net/session?since=${N.steps.length}&schemas=${N.schemas.length}`).catch(() => {}); }, KEEPALIVE_MS);
      } else {
        clearTimeout(N.pollTimer); clearInterval(N.keepTimer); if (N.raf) cancelAnimationFrame(N.raf); N.raf = 0;
        api("api/net/unload", {}).catch(() => {});   // also stops an answer that is still being written
        // a chat bubble waiting for this answer ends with what was written so far (else it waits forever)
        if (N.onText) { const done = N.onText; N.onText = null; done(N.text, "stopped", true); }
        resetSession(N.session); N.session = 0;
      }
    },
    enabled: () => N.on,
    /* compute an answer in the engine; onText(text, status, done) gets the text written so far */
    async ask({ model, messages, system, think, max_tokens }, onText) {
      N.error = ""; N.status = "starting"; renderStatus();
      api("api/model-view/architecture?model=" + encodeURIComponent(model)).then((a) => { N.arch = a; N.dirty = true; }).catch(() => { N.arch = null; });
      const j = await api("api/net/session", { model, messages, system, think, max_tokens });
      resetSession(j.session); N.model = model; N.onText = onText; N.status = "starting"; N.gpuLayers = j.gpu_layers_used; N.trimmed = j.trimmed_messages || 0;
      N.speedSel.value = "1"; N.play.speed = 1;
      poll(); wake();
      return j;
    },
    stop: () => api("api/net/stop", {}).catch(() => {}),
  };
})();
