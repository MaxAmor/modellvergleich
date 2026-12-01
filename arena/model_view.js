/* Look inside the model – live view during a benchmark. Real data only:
   · architecture from the GGUF file (api/model-view/architecture): layers with type, heads, parameters, experts, quantization
   · every generated token with its real probability and the next-best candidates (api/model-view/live, Ollama logprobs)
   · timing: pulses run through the layers at the real token pace (played back with a short delay)
   Not shown because Ollama does not expose it: activations of single neurons, attention weights, chosen experts. */
(() => {
  const T = (s) => (window.I18N ? window.I18N.t(s) : s);
  const V = { seq: 0, architectures: {}, loading: {}, model: null, tokens: [], last: null, pulse: [], offset: 0, timer: null, raf: 0, box: null,
              canvas: null, strip: null, spark: null, header: null, stats: null, phase: "waiting", verdict: null, prompt: null, visible: false, tokensPerSecond: null,
              boot: null, fetching: false, inView: true, shown: 0, pendingTokens: [], dirty: 0, lastFrame: 0, layersDirty: true, staticLayer: null, sum: null,
              selection: null, pinned: false, inspector: null };   // selection: layer inspector (index, "embedding" or "output")
  // view: "layers" (architecture of the model) or "decisions" (net of the real candidates per token)
  V.view = (() => { try { return localStorage.getItem("mv-model-view"); } catch { return null; } })() === "decisions" ? "decisions" : "layers";
  const REDUCED_MOTION = window.matchMedia?.("(prefers-reduced-motion: reduce)");   // reduced motion: no travelling pulses
  const FPS = 30;
  const PLAYBACK_DELAY = 0.7;   // s: playback delay so the tokens of one poll run at their real spacing
  const COLOR = { attention: "#4da3ff", sliding: "#38c5d8", linear: "#a07cff", ssm: "#c76cf0", ffn: "#2fcf8a", moe: "#2fcf8a", reasoning: "#b48cff" };
  const LAYER_KIND_NAME = { attention: "volle Attention", sliding: "Sliding-Window-Attention", linear: "lineare Attention (rekurrent)", ssm: "Mamba / Zustandsraum" };
  const pct = (lp) => Math.exp(lp);
  const formatNumber = (x, n = 0) => Number(x).toLocaleString(window.I18N?.locale || "de-DE", { maximumFractionDigits: n, minimumFractionDigits: n });
  const formatLarge = (x) => x >= 1e9 ? formatNumber(x / 1e9, 1) + " Mrd." : x >= 1e6 ? formatNumber(x / 1e6, 1) + " Mio." : x >= 1e3 ? formatNumber(x / 1e3, 1) + " Tsd." : formatNumber(x);
  const probabilityColor = (p) => { const h = Math.max(0, Math.min(1, (p - 0.3) / 0.7)) * 130; return `hsl(${h},75%,55%)`; };   // red (unsure) → green (sure)
  const entropy = (alternatives) => { if (!alternatives?.length) return null; const ps = alternatives.map(([, lp]) => Math.exp(lp)); const s = ps.reduce((a, b) => a + b, 0); const r = Math.max(0, 1 - s);
    let h = -ps.reduce((a, p) => a + (p > 0 ? p * Math.log2(p) : 0), 0); if (r > 1e-6) h -= r * Math.log2(r); return h; };   // rest as one bucket: lower bound
  const visibleText = (t) => t.replace(/\n/g, "⏎").replace(/\t/g, "⇥").replace(/^ /, "·") || "∅";

  function build() {
    const box = document.getElementById("bench-model-view");
    if (!box || V.box === box) return;
    V.box = box;
    V.header = el("div", { class: "mv-header" });
    V.canvas = el("canvas", { class: "mv-net", tabindex: 0, "aria-label": "Schichten des Modells mit den Token, die gerade hindurchlaufen – Pfeiltasten zeigen die Daten einer Schicht" });
    V.inspector = el("div", { class: "mv-insp", hidden: true, role: "dialog", "aria-live": "polite" });
    inspectorEvents();
    V.candidates = el("div", { class: "mv-candidates" });
    V.strip = el("div", { class: "mv-strip", translate: "no" });
    V.spark = el("canvas", { class: "mv-spark", height: 56 });
    V.stats = el("div", { class: "mv-stats" });
    box.replaceChildren(el("div", { class: "mv-card" }, V.header,
      el("div", { class: "mv-stage" }, el("div", { class: "mv-net-frame" }, V.canvas, V.inspector), V.candidates),
      el("div", { class: "mv-bottom" },
        el("div", { class: "mv-block" }, el("small", {}, "Token dieser Antwort · Farbe = Wahrscheinlichkeit, mit der das Modell es gewählt hat"), V.strip),
        el("div", { class: "mv-block" }, el("small", {}, "Sicherheit je Token (Linie) und Unsicherheit über die Top-8-Kandidaten (Fläche)"), V.spark, V.stats)),
      el("p", { class: "mv-real" }, "Echt: Aufbau aus der Modelldatei, jedes Token mit seiner Wahrscheinlichkeit und den Alternativen von Ollama, Impulse im echten Token-Takt (0,7 s verzögert). " +
        "Nicht sichtbar, weil Ollama es nicht herausgibt: einzelne Neuronen, Attention-Gewichte, gewählte Experten.")));
    new ResizeObserver(() => resize()).observe(V.canvas);
    // only compute when the card is visible (not scrolled away, tab in the foreground)
    new IntersectionObserver(([e]) => { V.inView = e.isIntersecting; if (V.inView) poll(); wake(); }).observe(box);
    resize();
  }
  function resize() {
    const c = V.canvas; if (!c) return;
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = Math.max(300, r.width) * d; c.height = Math.max(200, r.height) * d;
    const s = V.spark, rs = s.getBoundingClientRect(); s.width = Math.max(200, rs.width) * d; s.height = 56 * d;
    V.layersDirty = true; V.dirty = 1;
  }
  const active = () => V.visible && V.inView && !document.hidden;
  function wake() { if (active() && !V.raf) V.raf = requestAnimationFrame(frame); }

  async function fetchArchitecture(tag) {
    if (V.architectures[tag] || V.loading[tag]) return;
    V.loading[tag] = true;
    try { V.architectures[tag] = await api("api/model-view/architecture?model=" + encodeURIComponent(tag)); V.layersDirty = true; renderHeader(); if (V.selection != null) renderInspector(); } catch { V.loading[tag] = false; }
  }

  function renderHeader() {
    const a = V.architectures[V.model];
    const chips = [];
    if (a) {
      const kinds = {}; a.layers.forEach((s) => kinds[s.kind] = (kinds[s.kind] || 0) + 1);
      const chip = (t, title) => el("span", { class: "mv-chip", title }, t);
      chips.push(chip(formatLarge(a.parameters) + " Parameter", `${formatNumber(a.parameters)} Gewichte laut Modelldatei`),
        chip(a.layer_count + " Schichten", Object.entries(kinds).map(([k, n]) => `${n} × ${T(LAYER_KIND_NAME[k] || k)}`).join(" · ")),
        chip("Breite " + formatNumber(a.width), "Länge des Vektors, der von Schicht zu Schicht weitergereicht wird (embedding_length)"));
      if (a.heads) chips.push(chip(a.heads + " Köpfe", `Attention-Köpfe je Schicht, Kopfgröße ${a.head_dim || "?"}`));
      if (a.experts) chips.push(chip(`${a.experts_active} von ${a.experts} Experten`, "Mixture of Experts: je Token werden so viele Experten-Netze gerechnet. Welche, gibt Ollama nicht heraus."));
      else if (a.ffn_width) chips.push(chip("FFN " + formatNumber(a.ffn_width), "Neuronen im Feed-Forward-Teil jeder Schicht"));
      if (a.vocabulary) chips.push(chip("Wortschatz " + formatNumber(a.vocabulary), "So viele Token kann das Modell an jeder Stelle wählen"));
      chips.push(chip(a.quantization, "Quantisierung: " + Object.entries(a.quant_mix).filter(([, v]) => v >= 0.01).map(([k, v]) => `${k} ${Math.round(v * 100)} %`).join(", ")));
    }
    const phase = { waiting: "wartet", reading: "liest den Prompt", thinking: "denkt", answering: "antwortet", grading: "wird bewertet", done: "fertig" }[V.phase] || V.phase;
    V.header.replaceChildren(
      el("div", { class: "mv-title" }, typeof modelAvatar === "function" && V.model ? modelAvatar(V.model, "ranking-av") : null,
        el("b", {}, "Blick ins Modell"), el("span", {}, V.model ? modelName(V.model) : ""),
        el("span", { class: "mv-phase ph-" + V.phase + (V.verdict === true ? " ok" : V.verdict === false ? " wrong" : "") },
          V.phase === "done" && V.verdict != null ? (V.verdict ? "✓ richtig" : "✗ falsch") : phase),
        el("span", { class: "mv-view", role: "group", "aria-label": "Ansicht" }, [["layers", "Schichten", "Der echte Aufbau des Modells – jedes Token läuft durch alle Schichten"],
          ["decisions", "Entscheidungen", "Netz der echten Kandidaten: je Token die 8 Möglichkeiten, die das Modell erwogen hat, mit ihrer Wahrscheinlichkeit"]].map(([k, t, tip]) =>
          el("button", { class: V.view === k ? "on" : "", "aria-pressed": String(V.view === k), title: tip, onclick: () => switchView(k) }, t))),
        V.tokensPerSecond ? el("span", { class: "mv-speed", title: "Echter Abstand der letzten Token" }, formatNumber(V.tokensPerSecond, 0) + " Token/s") : null),
      el("div", { class: "mv-chips" }, chips));
  }

  // ---- fetching data
  async function poll() {
    if (!active() || V.fetching) return;   // fetch nothing in the background – catch up when coming back
    V.fetching = true;
    let d;
    try { d = await api("api/model-view/live?since=" + V.seq + (V.boot ? "&boot=" + encodeURIComponent(V.boot) : "")); } catch { return; } finally { V.fetching = false; }
    V.offset = performance.now() / 1000 - d.now;   // server time → browser time
    if (d.boot !== V.boot) V.boot = d.boot;   // server restarted: it has then delivered from 0 already
    const now = performance.now() / 1000;
    let catchUp = false;
    // gap without a new answer start: the beginning is missing – do not append to the previous answer, show it as its own (incomplete) one
    if (d.gap && d.entries[0]?.kind !== "start") processEntry({ kind: "start", model: V.incoming?.model || V.model, title: "", reasoning: false, time: d.entries[0].time }, now);
    for (const e of d.entries) catchUp = processEntry(e, now) || catchUp;
    if (catchUp) schedule(now, rebuild);
    V.seq = d.seq;
  }
  // entries whose time has already passed (card was not visible): take over without animation, then rebuild once
  function processEntry(e, now) {
    const tz = e.time + V.offset + PLAYBACK_DELAY, late = tz < now - 0.5;
    if (e.kind === "start") {
      fetchArchitecture(e.model);
      const answer = { model: e.model, title: e.title, start: tz, tokens: [], reasoning: e.reasoning, prompt: { start: tz }, missed: e.missed || 0 };
      V.incoming = answer;   // new tokens belong to this answer from now on – it is shown only at its time
      schedule(tz, () => { if (V.model !== answer.model) { V.selection = null; V.pinned = false; V.layersDirty = true; renderInspector(); } V.current = answer; V.model = answer.model; V.tokens = answer.tokens; V.prompt = answer.prompt; V.verdict = null; V.phase = "reading";
        V.shown = 0; V.pendingTokens = []; V.times = []; V.sum = { count: 0, probability: 0, closeCalls: 0, thinking: 0, leastCertain: null }; V.strip.replaceChildren(); V.dirty = 1; });
    } else if (e.kind === "token") {
      const answer = V.incoming; if (!answer) return;
      const previous = answer.tokens[answer.tokens.length - 1];
      const token = { ...e, tz, duration: previous ? Math.min(1.5, Math.max(0.012, tz - previous.tz)) : Math.min(1.5, Math.max(0.05, tz - answer.prompt.start)) };
      if (!previous) answer.prompt.until = tz;
      answer.tokens.push(token);
      if (answer.tokens.length > 20000) answer.tokens.shift();
      if (late) return true;
      V.pulse.push(token);
      schedule(tz, () => showToken(token));
    } else if (e.kind === "end") {
      const answer = V.incoming;
      if (answer) Object.assign(answer.prompt, { count: e.prompt_eval_count, seconds: (e.prompt_eval_duration || 0) / 1e9 });
      schedule(tz, () => { V.phase = "grading"; V.dirty = 1; });   // answer finished – now it is being graded
    } else if (e.kind === "verdict") {
      schedule(tz, () => { V.verdict = e.ok; V.phase = "done"; V.dirty = 1; });
    }
    return late;
  }
  const queue = V.queue = [];
  let unsorted = false;
  function schedule(t, f) { if (queue.length && t < queue[queue.length - 1][0]) unsorted = true; queue.push([t, f]); }
  // after catching up: strip, candidates and numbers of the current answer once from the data
  function rebuild() {
    if (!V.current) return;
    V.shown = 0; V.pendingTokens = []; V.sum = { count: 0, probability: 0, closeCalls: 0, thinking: 0, leastCertain: null }; V.strip.replaceChildren(); V.times = [];
    const until = performance.now() / 1000, ts = V.tokens.filter((t) => t.tz <= until);   // only what is due – later ones still arrive one by one
    ts.forEach((t, i) => { t.shownYet = false; if (i < ts.length - 400) { t.shownYet = true; V.shown++; count(t); } else showToken(t); });
    V.pulse = []; V.dirty = 1;
  }
  function count(t) {   // running sums per answer – statistics without going over all tokens each time
    const s = V.sum; if (!s || t.logprob == null) return;
    const p = pct(t.logprob); s.count++; s.probability += p; if (p < 0.5) s.closeCalls++; if (t.thinking) s.thinking++;
    const m = s.leastCertain;
    if (!m || (!t.thinking && (m.thinking || t.logprob < m.logprob)) || (t.thinking && m.thinking && t.logprob < m.logprob)) s.leastCertain = t;   // least certain spot, answer tokens first
  }

  // ---- rendering per token
  function showToken(token) {
    if (token.shownYet) return;   // already shown (e.g. while catching up)
    token.shownYet = true;
    V.phase = token.thinking ? "thinking" : "answering";
    V.shown++; count(token);
    const times = V.times || (V.times = []); times.push(token.tz); if (times.length > 12) times.shift();   // speed from the last 12 gaps
    if (times.length > 2) { const dt = times[times.length - 1] - times[0]; V.tokensPerSecond = dt > 0 ? (times.length - 1) / dt : V.tokensPerSecond; }
    V.last = token; V.pendingTokens.push(token); V.dirty |= 2; V.decisionsDirty = true;
  }
  // tokens collected in one frame go into the strip at once (one layout instead of one per token)
  function flushStrip() {
    if (!V.pendingTokens.length) return;
    const batch = V.pendingTokens.length > 400 ? V.pendingTokens.slice(-400) : V.pendingTokens; V.pendingTokens = [];
    const fragment = document.createDocumentFragment();
    for (const token of batch) fragment.append(tokenSpan(token));
    V.strip.append(fragment);
    let tooMany = V.strip.childElementCount - 400; while (tooMany-- > 0) V.strip.firstElementChild.remove();
    V.strip.scrollTop = V.strip.scrollHeight;
  }
  function tokenSpan(token) {
    const p = token.logprob == null ? null : pct(token.logprob);
    return el("span", { class: "mv-tok" + (token.thinking ? " thinking" : ""), style: p != null ? `--p:${probabilityColor(p)}` : "",
      title: (p != null ? `${visibleText(token.text)} · ${formatNumber(p * 100, 1)} %\n` : "") + (token.alternatives || []).map(([t, lp]) => `${visibleText(t)}  ${formatNumber(pct(lp) * 100, pct(lp) < 0.01 ? 2 : 1)} %`).join("\n") }, visibleText(token.text));
  }
  function renderCandidates(token) {
    const a = V.architectures[V.model];
    const rows = (token.alternatives?.length ? token.alternatives : [[token.text, token.logprob ?? 0]]).map(([t, lp]) => {
      const p = pct(lp), chosen = t === token.text;
      return el("div", { class: "mv-cand" + (chosen ? " chosen" : "") }, el("code", {}, visibleText(t)), el("i", { style: `width:${Math.max(1.5, p * 100)}%;background:${chosen ? probabilityColor(p) : "rgba(255,255,255,.28)"}` }),
        el("span", {}, (p >= 0.995 ? ">99,5" : formatNumber(p * 100, p < 0.1 ? 2 : 1)) + " %"));
    });
    V.candidates.replaceChildren(...[el("small", {}, token.thinking ? "Denk-Token · Kandidaten" : "Nächstes Token · Kandidaten"),
      el("div", {}, rows),
      a?.vocabulary ? el("small", { class: "mv-vocab" }, `aus ${formatNumber(a.vocabulary)} möglichen Token`) : null].filter(Boolean));
  }
  function renderSpark() {
    const c = V.spark; if (!c) return; const x = c.getContext("2d"), d = window.devicePixelRatio || 1, w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    const ts = V.tokens.slice(Math.max(0, V.shown - 300), V.shown).filter((t) => t.logprob != null);
    if (ts.length < 2) return;
    const sx = (i) => (i / (ts.length - 1)) * (w - 2 * d) + d;
    x.beginPath(); x.moveTo(sx(0), h);
    ts.forEach((t, i) => { const e = entropy(t.alternatives) || 0; x.lineTo(sx(i), h - Math.min(1, e / 3) * (h - 4 * d)); });
    x.lineTo(sx(ts.length - 1), h); x.closePath(); x.fillStyle = "rgba(255,170,80,.22)"; x.fill();
    x.beginPath(); ts.forEach((t, i) => { const y = h - pct(t.logprob) * (h - 4 * d) - 2 * d; i ? x.lineTo(sx(i), y) : x.moveTo(sx(i), y); });
    x.strokeStyle = "#5fe0a0"; x.lineWidth = 1.5 * d; x.stroke();
    ts.forEach((t, i) => { if (t.thinking) { x.fillStyle = "rgba(180,140,255,.5)"; x.fillRect(sx(i) - d / 2, h - 3 * d, d, 3 * d); } });
  }
  function renderStats() {
    const s = V.sum;   // running sums instead of going over all tokens each time
    if (!s?.count) { V.stats.replaceChildren(); return; }
    const thinking = s.thinking, answerCount = s.count - thinking, average = s.probability / s.count, leastCertain = s.leastCertain, closeCalls = s.closeCalls, missed = V.current?.missed || 0;
    V.stats.replaceChildren(...[
      missed ? el("span", { class: "mv-missed", title: "Die Ansicht wurde mitten in dieser Antwort geöffnet – deren Anfang liegt nicht mehr im Puffer. Die Werte gelten ab dem Einstieg." }, `ab Token ${formatNumber(missed + 1)} dieser Antwort`) : null,
      el("span", {}, el("b", {}, formatNumber(average * 100, 1) + " %"), " Ø Sicherheit"),
      el("span", {}, el("b", {}, formatNumber(closeCalls)), " knappe Entscheidungen (< 50 %)"),
      thinking ? el("span", {}, el("b", {}, formatNumber(thinking)), " Denk-Token") : null,
      el("span", {}, el("b", {}, formatNumber(answerCount)), " Antwort-Token"),
      leastCertain ? el("span", { title: (leastCertain.alternatives || []).map(([t, lp]) => `${visibleText(t)} ${formatNumber(pct(lp) * 100, 1)} %`).join("\n") },
        "unsicherste Stelle ", el("code", {}, visibleText(leastCertain.text)), ` ${formatNumber(pct(leastCertain.logprob) * 100, 1)} %`) : null,
      V.prompt?.count ? el("span", {}, `Prompt ${formatNumber(V.prompt.count)} Token in ${formatNumber(V.prompt.seconds, 2)} s`) : null].filter(Boolean));
  }

  // ---- drawing the net (canvas)
  function frame() {
    V.raf = 0;
    if (!active()) return;
    V.raf = requestAnimationFrame(frame);
    const now = performance.now() / 1000;
    if (now - V.lastFrame < 1 / FPS - 0.004) return;   // at most 30 frames/s
    V.lastFrame = now;
    if (unsorted) { queue.sort((a, b) => a[0] - b[0]); unsorted = false; }
    let k = 0;
    while (k < queue.length && queue[k][0] <= now) { try { queue[k++][1](); } catch (e) { console.error(e); } }   // an error must not block the queue
    if (k) queue.splice(0, k);
    if (V.dirty & 2) { flushStrip(); V.candidatesPending = V.statsPending = true; }
    if (V.candidatesPending && V.last && now - (V.candidatesAt || 0) > 0.1) { V.candidatesAt = now; V.candidatesPending = false; renderCandidates(V.last); }   // ≤ 10×/s
    if ((V.dirty & 1) || (V.statsPending && now - (V.statsAt || 0) > 0.4)) { V.statsAt = now; V.statsPending = false; renderHeader(); renderSpark(); renderStats(); }
    V.dirty = 0;
    if (V.view === "decisions") renderDecisions(now); else renderLayers(now);
  }
  function switchView(k) {
    V.view = k; try { localStorage.setItem("mv-model-view", k); } catch {}
    if (V.selection != null) select(null, false);
    V.layersDirty = V.decisionsDirty = true; V.decisionColumns = null; V.dirty = 1; renderHeader(); wake();
  }

  // ---- view "decisions": only real data from Ollama. Column = one generated token, nodes = the candidates the model
  //      considered at that position (area ~ probability), lines: from the chosen token to the candidates of the next position
  //      (the chosen token determines what is possible next). The path taken runs through the middle.
  function renderDecisions(now) {
    const c = V.canvas, d = window.devicePixelRatio || 1, w = c.width, h = c.height, x = c.getContext("2d");
    const ts = [];
    for (let i = V.tokens.length - 1; i >= 0 && ts.length < 40; i--) { const t = V.tokens[i]; if (t.tz <= now) ts.unshift(t); }
    const newest = ts[ts.length - 1], f = newest && !REDUCED_MOTION?.matches ? Math.min(1, (now - newest.tz) / 0.22) : 1;
    if (!V.decisionsDirty && !V.layersDirty && f >= 1) return;   // only draw when something changed
    V.decisionsDirty = V.layersDirty = false;
    x.clearRect(0, 0, w, h);
    x.font = `${10.5 * d}px system-ui`; x.textAlign = "left"; x.fillStyle = "rgba(255,255,255,.55)";
    x.fillText(T("Spalte = ein Token · Knoten = Kandidaten mit echter Wahrscheinlichkeit · Linien: gewähltes Token → Kandidaten der nächsten Stelle"), 12 * d, 16 * d);
    if (!ts.length) { x.fillText(T(V.phase === "reading" ? "liest den Prompt …" : "wartet auf die erste Antwort …"), 12 * d, h / 2); V.decisionColumns = null; return; }
    const topY = 30 * d, bottomY = h - 22 * d, middle = (topY + bottomY) / 2, K = 8;
    const sp = Math.max(46 * d, Math.min(78 * d, (w - 40 * d) / Math.min(14, ts.length)));
    const n = Math.min(ts.length, Math.floor((w - 40 * d) / sp)), visibleTokens = ts.slice(-n);
    const gap = Math.min(30 * d, (bottomY - topY) / K);
    const columnX = (i) => w - 20 * d - sp * 0.5 - (n - 1 - i) * sp + sp * (1 - f);
    // nodes per column: chosen token in the middle, the others alternately above/below by rank
    const columns = visibleTokens.map((t, i) => {
      const candidates = (t.alternatives?.length ? t.alternatives : [[t.text, t.logprob ?? 0]]).slice(0, K).map(([text, lp]) => ({ text, p: pct(lp), chosen: text === t.text }));
      if (!candidates.some((k) => k.chosen)) candidates.unshift({ text: t.text, p: t.logprob == null ? 1 : pct(t.logprob), chosen: true });   // chosen token outside the top 8 (rare)
      const chosen = candidates.find((k) => k.chosen), rest = candidates.filter((k) => !k.chosen).sort((a, b) => b.p - a.p);
      const xx = columnX(i);
      const nodes = [{ ...chosen, x: xx, y: middle }, ...rest.map((k, r) => ({ ...k, x: xx, y: middle + (r % 2 ? 1 : -1) * Math.ceil((r + 1) / 2) * gap }))];
      nodes.forEach((k) => { k.r = (2.2 + 10 * Math.sqrt(k.p)) * d; });
      return { token: t, nodes, chosen: nodes[0] };
    });
    V.decisionColumns = columns;
    // lines first
    for (let i = 0; i + 1 < columns.length; i++) {
      const from = columns[i].chosen, next = columns[i + 1];
      const alpha = i === columns.length - 2 ? f : 1;
      for (const k of next.nodes) {
        x.globalAlpha = alpha * (k.chosen ? 0.9 : 0.12 + 0.55 * k.p);
        x.strokeStyle = k.chosen ? (next.token.thinking ? COLOR.reasoning : probabilityColor(k.p)) : "rgba(140,185,255,1)";
        x.lineWidth = (k.chosen ? 2.2 : 0.6 + 2.5 * k.p) * d;
        x.beginPath(); x.moveTo(from.x, from.y); x.bezierCurveTo(from.x + sp * 0.45, from.y, k.x - sp * 0.45, k.y, k.x, k.y); x.stroke();
      }
    }
    x.globalAlpha = 1;
    // nodes and labels
    columns.forEach((s, i) => {
      const isNewest = i === columns.length - 1;
      for (const k of s.nodes) {
        x.globalAlpha = isNewest ? f : 1;
        x.fillStyle = k.chosen ? (s.token.thinking ? COLOR.reasoning : probabilityColor(k.p)) : `rgba(140,185,255,${0.18 + 0.7 * k.p})`;
        x.beginPath(); x.arc(k.x, k.y, k.r, 0, 7); x.fill();
        if (k.chosen) { x.strokeStyle = "rgba(255,255,255,.85)"; x.lineWidth = 1.2 * d; x.stroke(); }
        if (!k.chosen && (k.p >= 0.08 || isNewest)) {
          x.fillStyle = "rgba(220,230,255,.75)"; x.font = `${9.5 * d}px ui-monospace,monospace`; x.textAlign = "left";
          x.fillText(short(k.text) + (isNewest || k.p >= 0.08 ? " " + percent(k.p) : ""), k.x + k.r + 3 * d, k.y + 3 * d);
        }
      }
      x.globalAlpha = isNewest ? f : 1;
      x.fillStyle = "#fff"; x.font = `600 ${10.5 * d}px ui-monospace,monospace`; x.textAlign = "center";
      x.fillText(short(s.token.text), s.chosen.x, bottomY + 14 * d);
    });
    x.globalAlpha = 1;
    // mouse over a node: token and probability
    const hover = V.decisionHover;
    if (hover) {
      let best = null;
      for (const s of columns) for (const k of s.nodes) { const dd = Math.hypot(k.x - hover.x, k.y - hover.y); if (dd <= k.r + 6 * d && (!best || dd < best.dd)) best = { k, dd, s }; }
      if (best) {
        const t = `${visibleText(best.k.text)} · ${percent(best.k.p)}${best.k.chosen ? " · " + T("gewählt") : ""}`;
        x.font = `${11 * d}px system-ui`; const tw = x.measureText(t).width + 12 * d, bx = Math.min(w - tw - 4 * d, Math.max(4 * d, best.k.x - tw / 2)), by = best.k.y - best.k.r - 26 * d;
        x.fillStyle = "rgba(10,15,30,.92)"; x.beginPath(); x.roundRect(bx, Math.max(2 * d, by), tw, 20 * d, 6 * d); x.fill();
        x.fillStyle = "#fff"; x.textAlign = "left"; x.fillText(t, bx + 6 * d, Math.max(2 * d, by) + 14 * d);
      }
    }
  }
  const short = (t) => { const s = visibleText(String(t)); return s.length > 9 ? s.slice(0, 8) + "…" : s; };
  const percent = (p) => (p >= 0.995 ? ">99,5" : formatNumber(p * 100, p < 0.1 ? 1 : 0)) + " %";
  // position of the layers in the canvas – for drawing and for the inspector (hit test under the mouse)
  function layout(a, w, h, d) {
    const n = a.layers.length, left = 70 * d, right = w - 56 * d, bottomY = h - 24 * d;
    const topY = (12 + 14 * legend(V.canvas.getContext("2d"), a, w, d, false)) * d, H = bottomY - topY;   // the legend can wrap (narrow view)
    const sp = (right - left) / n, barWidth = Math.max(2 * d, Math.min(sp * 0.62, 22 * d));
    return { n, left, right, topY, bottomY, H, sp, barWidth, lx: (i) => left + sp * (i + 0.5), embeddingX: 36 * d, outputX: w - 30 * d };
  }
  function renderLayers(now) {
    const c = V.canvas, d = window.devicePixelRatio || 1, w = c.width, h = c.height;
    const a = V.architectures[V.model], calm = !!REDUCED_MOTION?.matches;
    V.pulse = V.pulse.filter((t) => t.tz + t.duration + 0.6 > now);
    const readingPrompt = !!(V.prompt && !V.prompt.until && V.phase === "reading");
    const moving = readingPrompt || V.pulse.some((t) => now >= t.tz - 0.05);
    if (!moving && !V.layersDirty && !V.wasMoving) return;   // nothing moving: keep the last frame
    V.wasMoving = moving; V.layersDirty = false;
    // pre-draw the resting state once – changes only with model or size
    const key = `${V.model}|${w}|${h}|${!!a}|${V.architectures[V.model] ? 1 : 0}`;
    if (!V.staticLayer || V.staticLayer.key !== key) {
      const o = document.createElement("canvas"); o.width = w; o.height = h;
      drawNetwork(o.getContext("2d"), a, w, h, d, now, false, false, true);
      V.staticLayer = { key, canvas: o };
    }
    const x = c.getContext("2d");
    x.clearRect(0, 0, w, h); x.drawImage(V.staticLayer.canvas, 0, 0);
    if (a) drawNetwork(x, a, w, h, d, now, readingPrompt, calm, false);
  }
  function drawNetwork(x, a, w, h, d, now, readingPrompt, calm, base) {
    if (!a) { x.fillStyle = "rgba(255,255,255,.5)"; x.font = `${13 * d}px system-ui`; x.fillText(T(V.model ? "lese den Aufbau des Modells …" : "wartet auf die erste Antwort …"), 16 * d, h / 2); return; }
    const { n, left, right, topY, bottomY, H, barWidth, lx } = layout(a, w, h, d);   // same geometry as the inspector (mouse hit test)
    const labelStep = Math.ceil(n / Math.max(4, Math.min(16, Math.floor((right - left) / (22 * d)))));   // layer numbers without overlap
    const maxParams = Math.max(...a.layers.map((s) => Object.values(s.parameters).reduce((p, q) => p + q, 0)));
    if (!base) {   // foreground over the pre-drawn resting image: only glow and pulses
      // position of all pulses: token k runs during [tz, tz + duration] from the embedding to the output
      const pulses = [];
      for (const t of V.pulse) { const f = (now - t.tz) / t.duration; if (f >= -0.02 && f <= 1.25) pulses.push([t, f]); }
      const glow = new Float32Array(n);
      if (calm) { if (pulses.length) glow.fill(0.5); }   // reduced motion: all layers calmly highlighted while tokens are produced
      else for (const [, f] of pulses) { const pos = f * (n + 1) - 0.5; for (let i = Math.max(0, Math.floor(pos - 2)); i <= Math.min(n - 1, Math.ceil(pos + 2)); i++) glow[i] = Math.max(glow[i], Math.max(0, 1 - Math.abs(i - pos) / 1.6)); }
      // prompt phase: all layers read in parallel (real time between request and first token)
      if (readingPrompt) { x.fillStyle = `rgba(255,190,90,${calm ? 0.3 : 0.3 * Math.sin(now * 8) ** 2})`; x.beginPath(); x.roundRect(29 * d, topY, 14 * d, H, 5 * d); x.fill(); }
      const outputGlow = Math.max(0, ...pulses.map(([, f]) => f > 0.92 && f < 1.15 ? 1 - Math.abs(f - 1.03) * 6 : 0));
      if (outputGlow > 0) { x.fillStyle = `rgba(95,224,160,${0.6 * outputGlow})`; x.beginPath(); x.roundRect(w - 37 * d, topY, 14 * d, H, 5 * d); x.fill(); }
      for (let i = 0; i < n; i++) {
        const g = glow[i] + (readingPrompt ? (calm ? 0.5 : 0.35 + 0.25 * Math.sin(now * 6 + i * 0.3)) : 0);
        if (g > 0.05) drawLayer(x, a, i, Math.min(1, g), lx(i), barWidth, topY, H, maxParams, d, true);
      }
      if (!calm) for (const [t, f] of pulses) {   // pulses: dot in the residual stream, color by probability (thinking tokens violet); halo instead of an expensive shadowBlur
        const xx = 36 * d + (w - 66 * d) * Math.min(1, Math.max(0, f)), alpha = f > 1 ? Math.max(0, 1 - (f - 1) * 4) : 1;
        x.fillStyle = t.thinking ? COLOR.reasoning : probabilityColor(pct(t.logprob ?? 0));
        x.globalAlpha = alpha * 0.25; x.beginPath(); x.arc(xx, topY + H / 2, 10 * d, 0, 7); x.fill();
        x.globalAlpha = alpha; x.beginPath(); x.arc(xx, topY + H / 2, 4.5 * d, 0, 7); x.fill(); x.globalAlpha = 1;
      }
      if (readingPrompt) { x.font = `${10.5 * d}px system-ui`; x.fillStyle = "rgba(255,210,140,.9)"; x.textAlign = "right"; x.fillText(T("liest den Prompt – alle Schichten gleichzeitig"), w - 12 * d, 16.5 * d); }
      if (V.selection != null) {   // highlight the inspector selection
        const edge = V.selection === "embedding" || V.selection === "output", xx = V.selection === "embedding" ? 36 * d : V.selection === "output" ? w - 30 * d : lx(V.selection), b = edge ? 14 * d : barWidth;
        x.strokeStyle = "#ffd36b"; x.lineWidth = 2 * d; x.beginPath(); x.roundRect(xx - b / 2 - 3 * d, topY - 4 * d, b + 6 * d, H + 8 * d, 5 * d); x.stroke();
      }
      return;
    }
    // ---- resting image (once per model and size)
    // residual stream
    x.strokeStyle = "rgba(120,170,255,.16)"; x.lineWidth = 1 * d;
    x.beginPath(); x.moveTo(30 * d, topY + H / 2); x.lineTo(w - 20 * d, topY + H / 2); x.stroke();
    // embedding / output
    const drawBox = (xx, caption, fill) => { x.fillStyle = fill; x.beginPath(); x.roundRect(xx - 7 * d, topY, 14 * d, H, 5 * d); x.fill(); x.save(); x.translate(xx, bottomY + 14 * d); x.fillStyle = "rgba(255,255,255,.55)"; x.font = `${10 * d}px system-ui`; x.textAlign = "center"; x.fillText(caption, 0, 0); x.restore(); };
    drawBox(36 * d, T("Einbettung"), "rgba(255,190,90,.35)");
    drawBox(w - 30 * d, T("Ausgabe"), "rgba(95,224,160,.3)");
    // layers
    for (let i = 0; i < n; i++) {
      drawLayer(x, a, i, 0, lx(i), barWidth, topY, H, maxParams, d, false);
      if (n <= 64 && ((i % labelStep === 0 && n - 1 - i >= labelStep) || i === n - 1)) { x.fillStyle = "rgba(255,255,255,.45)"; x.font = `${9 * d}px system-ui`; x.textAlign = "center"; x.fillText(String(i + 1), lx(i), bottomY + 14 * d); }
    }
    legend(x, a, w, d, true);
  }
  // legend; wraps on narrow screens. Returns the number of lines (decides where the layers start).
  function legend(x, a, w, d, draw) {
    const kinds = [...new Set(a.layers.map((s) => s.kind))];
    x.font = `${10.5 * d}px system-ui`; x.textAlign = "left";
    const start = (w < 520 * d ? 12 : 70) * d; let lx2 = start, row = 0;
    for (const k of [...kinds, a.experts ? "moe" : "ffn"]) {
      const t = T(k === "moe" ? `Experten (${a.experts_active} von ${a.experts} je Token)` : k === "ffn" ? "Feed-Forward" : LAYER_KIND_NAME[k] || k), b = x.measureText(t).width + 13 * d;
      if (lx2 > start && lx2 + b > w - 8 * d) { lx2 = start; row++; }
      if (draw) { const y = (8 + 14 * row) * d; x.fillStyle = COLOR[k]; x.fillRect(lx2, y, 9 * d, 9 * d); x.fillStyle = "rgba(255,255,255,.7)"; x.fillText(t, lx2 + 13 * d, y + 8.5 * d); }
      lx2 += b + 17 * d;
    }
    return row + 1;
  }
  // one layer: mixing part (attention/SSM, height by real parameters, heads as stripes) and feed-forward or expert grid
  function drawLayer(x, a, i, g, middle, barWidth, topY, H, maxParams, d, glowing) {
    {
      const s = a.layers[i], p = s.parameters, mixParams = (p.attention || 0) + (p.ssm || 0), ffn = p.ffn || 0, total = mixParams + ffn || 1;
      const hs = H * (0.55 + 0.45 * total / maxParams), y0 = topY + (H - hs) / 2, mixHeight = hs * (mixParams / total), xx = middle - barWidth / 2;
      x.globalAlpha = 0.38 + 0.62 * Math.min(1, g);
      x.fillStyle = COLOR[s.kind] || COLOR.attention; x.beginPath(); x.roundRect(xx, y0, barWidth, mixHeight - 1 * d, 3 * d); x.fill();
      // heads as stripes (real count), KV groups lighter
      if (s.heads && barWidth > 5 * d) { x.fillStyle = "rgba(0,0,0,.25)"; const k = s.heads, groupSize = s.kv_heads ? k / s.kv_heads : k;
        for (let j = 1; j < k; j++) { const yy = y0 + (mixHeight - 1 * d) * j / k; x.fillRect(xx, yy, barWidth, j % groupSize === 0 ? 1.4 * d : 0.5 * d); } }
      // FFN: dense or expert grid
      const ffnTop = y0 + mixHeight, hf = hs - mixHeight;
      if (s.moe && a.experts) { const e = a.experts, sp2 = Math.ceil(Math.sqrt(e * barWidth / hf)), z = Math.ceil(e / sp2), cw = barWidth / sp2, ch = hf / z;
        x.fillStyle = COLOR.moe; for (let j = 0; j < e; j++) x.fillRect(xx + (j % sp2) * cw + 0.4 * d, ffnTop + Math.floor(j / sp2) * ch + 0.4 * d, Math.max(0.6, cw - 0.8 * d), Math.max(0.6, ch - 0.8 * d));
      } else { x.fillStyle = COLOR.ffn; x.beginPath(); x.roundRect(xx, ffnTop, barWidth, hf, 3 * d); x.fill(); }
      if (glowing) { x.strokeStyle = "#fff"; x.globalAlpha = Math.min(0.9, g) * 0.3; x.lineWidth = 4 * d; x.beginPath(); x.roundRect(xx - 1.5 * d, y0 - 1.5 * d, barWidth + 3 * d, hs + 3 * d, 4 * d); x.stroke();
        x.globalAlpha = Math.min(0.9, g) * 0.9; x.lineWidth = 1.2 * d; x.beginPath(); x.roundRect(xx, y0, barWidth, hs, 3 * d); x.stroke(); }   // halo instead of an expensive shadowBlur
      x.globalAlpha = 1;
    }
  }

  // ---- layer inspector: real data from the model file for the layer under the mouse / via arrow keys / via tap
  const LAYER_EXPLANATIONS = {
    attention: "Jedes Token schaut per Attention auf alle bisherigen Token im Kontext und holt sich von dort Informationen.",
    sliding: "Attention nur über ein Fenster der letzten Token (Sliding Window) – spart Speicher, sieht dafür nicht den ganzen Kontext.",
    linear: "Statt jedes frühere Token einzeln anzuschauen, fasst die Schicht den bisherigen Text in einem festen Zustand zusammen und aktualisiert ihn mit jedem Token.",
    ssm: "Zustandsraum-Schicht ohne Attention: trägt einen komprimierten Zustand des bisherigen Textes weiter und aktualisiert ihn mit jedem Token.",
  };
  // names after the general llama.cpp convention (valid for every GGUF file), not entered per model
  const TENSOR_LABELS = [[/^attn_qkv$/, "Query, Key und Value zusammen"], [/^attn_q$/, "Query"], [/^attn_k$/, "Key"], [/^attn_v$/, "Value"], [/^attn_output$/, "Attention-Ausgabe"],
    [/^attn_gate$/, "Attention-Gate"], [/^ffn_gate_inp$/, "Router (wählt die Experten)"], [/^ffn_(up|gate|down)_exps$/, "Experten"], [/^ffn_(up|gate|down)_shexp$/, "geteilter Experte"],
    [/^ffn_up$/, "Feed-Forward hoch"], [/^ffn_gate$/, "Feed-Forward-Gate"], [/^ffn_down$/, "Feed-Forward runter"], [/^ssm_in$/, "Zustand: Eingang"], [/^ssm_out$/, "Zustand: Ausgang"],
    [/^ssm_conv1d$/, "Zustand: Faltung"], [/^ssm_(alpha|beta)$/, "Zustand: Gates"], [/^ssm_/, "Zustand"], [/^token_embd$/, "Einbettungs-Matrix"], [/^output$/, "Ausgabe-Matrix"]];
  const tensorLabel = (n) => (TENSOR_LABELS.find(([re]) => re.test(n.replace(/\.(weight|bias)$/, ""))) || [, ""])[1];
  const formatShape = (shape) => (shape || []).map((z) => formatNumber(z)).join(" × ");
  const PARAM_GROUP = { attention: "Attention", ssm: "Zustand (SSM)", ffn: "Feed-Forward", norm: "Normierung", other: "Sonstiges" };

  function hitAt(ev) {
    const a = V.architectures[V.model]; if (!a || V.view !== "layers") return null;
    const c = V.canvas, d = window.devicePixelRatio || 1, r = c.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (c.width / r.width), py = (ev.clientY - r.top) * (c.height / r.height);
    const L = layout(a, c.width, c.height, d);
    if (py < L.topY - 8 * d || py > L.bottomY + 18 * d) return null;
    if (Math.abs(px - L.embeddingX) <= 14 * d) return "embedding";
    if (Math.abs(px - L.outputX) <= 14 * d) return "output";
    const i = Math.round((px - L.left) / L.sp - 0.5);
    return i >= 0 && i < L.n && Math.abs(px - L.lx(i)) <= Math.max(L.sp / 2, 4 * d) ? i : null;
  }
  function select(target, pinned = V.pinned) {
    V.pinned = target != null && pinned;
    if (target === V.selection) return;
    V.selection = target; V.layersDirty = true;   // redraw the highlight even when nothing is running
    renderInspector();
  }
  function inspectorEvents() {
    const c = V.canvas;
    c.addEventListener("pointermove", (ev) => {
      if (V.view === "decisions") { const r = c.getBoundingClientRect(); V.decisionHover = { x: (ev.clientX - r.left) * (c.width / r.width), y: (ev.clientY - r.top) * (c.height / r.height) }; V.decisionsDirty = true; wake(); return; }
      if (ev.pointerType === "mouse" && !V.pinned) select(hitAt(ev)); });
    c.addEventListener("pointerleave", () => { if (V.decisionHover) { V.decisionHover = null; V.decisionsDirty = true; } });
    c.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse" && !V.pinned) select(null); });
    c.addEventListener("click", (ev) => { const t = hitAt(ev); if (t == null || (V.pinned && t === V.selection)) select(null, false); else select(t, true); });
    c.addEventListener("keydown", (ev) => {
      const a = V.architectures[V.model]; if (!a) return;
      const sequence = ["embedding", ...a.layers.map((_, i) => i), "output"], pos = V.selection == null ? -1 : sequence.indexOf(V.selection);
      let target;
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") target = sequence[Math.min(sequence.length - 1, pos + 1)];
      else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") target = sequence[Math.max(0, pos < 0 ? 0 : pos - 1)];
      else if (ev.key === "Home") target = sequence[0];
      else if (ev.key === "End") target = sequence[sequence.length - 1];
      else if (ev.key === "Escape") { if (V.selection != null) { select(null, false); ev.preventDefault(); } return; }
      else return;
      ev.preventDefault(); select(target, true);
    });
  }
  const row = (k, v) => el("div", { class: "mv-insp-row" }, el("span", {}, k), el("b", {}, v));
  function tensorTable(ts) {
    return el("div", { class: "mv-insp-tabframe" }, el("table", { class: "mv-insp-tab" },
      el("tr", {}, el("th", {}, "Gewichte"), el("th", {}, "Form"), el("th", {}, "Typ"), el("th", {}, "Parameter")),
      ts.map((t) => el("tr", {}, el("td", { title: t.name }, el("code", { translate: "no" }, t.name.replace(/\.(weight|bias)$/, "")), tensorLabel(t.name) ? el("small", {}, tensorLabel(t.name)) : null),
        el("td", { translate: "no" }, formatShape(t.shape)), el("td", { translate: "no" }, t.type || "?"), el("td", {}, formatLarge(t.parameters))))));
  }
  function renderInspector() {
    const box = V.inspector, a = V.architectures[V.model];
    if (!box) return;
    if (V.selection == null || !a) { box.hidden = true; box.replaceChildren(); return; }
    const closeButton = el("button", { class: "mv-insp-close", title: "Schließen (Esc)", "aria-label": "Schließen", onclick: () => { select(null, false); V.canvas.focus(); } }, "×");
    let parts;
    if (V.selection === "embedding" || V.selection === "output") {
      const t = V.selection === "embedding" ? a.embedding : a.output, tied = V.selection === "output" && !!a.output?.tied;
      parts = [el("div", { class: "mv-insp-header" }, el("b", {}, V.selection === "embedding" ? "Einbettung" : "Ausgabe"), closeButton),
        el("p", {}, V.selection === "embedding" ? "Jedes Token wird hier in einen Vektor übersetzt – eine Zeile dieser Matrix pro Token im Wortschatz."
          : "Am Ende wird der Vektor mit dieser Matrix in einen Wert für jedes Token im Wortschatz umgerechnet – daraus entstehen die Wahrscheinlichkeiten der Kandidaten."),
        el("div", { class: "mv-insp-facts" },
          a.vocabulary ? row("Wortschatz", formatNumber(a.vocabulary) + " Token") : null,
          a.width ? row("Breite", formatNumber(a.width)) : null,
          V.selection === "output" ? row("Eigene Matrix", tied ? "nein – dieselbe wie die Einbettung (gebunden)" : "ja") : null),
        t ? tensorTable([t]) : el("p", {}, "Keine Gewichte in der Modelldatei gefunden.")];
    } else {
      const s = a.layers[V.selection], p = s.parameters || {}, sum = Object.values(p).reduce((x, y) => x + y, 0);
      // head size from the real shape of the key matrix (columns ÷ key/value heads); for some models the query matrix also holds a gate
      const k = (s.tensors || []).find((t) => /^attn_k(\.weight)?$/.test(t.name));
      const headDim = k && s.kv_heads ? Math.round((k.shape?.[1] || 0) / s.kv_heads) : s.heads ? a.head_dim : null;
      const explanation = [LAYER_EXPLANATIONS[s.kind] || ""];
      if (s.kind === "sliding" && a.sliding_window) explanation.push(`Fenster: ${formatNumber(a.sliding_window)} Token.`);
      if (s.moe && a.experts) {
        explanation.push(`Danach wählt ein Router je Token ${a.experts_active} von ${a.experts} Experten-Netzen.`);
        if (s.shared_expert) explanation.push("Dazu rechnet immer ein geteilter Experte.");
        explanation.push("Welche Experten gewählt werden, gibt Ollama nicht heraus.");
      } else explanation.push("Danach verarbeitet ein Feed-Forward-Netz jedes Token einzeln.");
      parts = [el("div", { class: "mv-insp-header" }, el("b", {}, `Schicht ${V.selection + 1} von ${a.layers.length}`),
          el("span", { class: "mv-insp-type", style: `--f:${COLOR[s.kind] || COLOR.attention}` }, LAYER_KIND_NAME[s.kind] || s.kind), closeButton),
        el("p", {}, explanation.filter(Boolean).flatMap((t, i) => (i ? [" ", t] : [t]))),
        el("div", { class: "mv-insp-facts" },
          s.heads ? row("Attention-Köpfe", String(s.heads)) : null,
          s.kv_heads ? row("Key/Value-Köpfe", String(s.kv_heads)) : null,
          headDim ? row("Kopfgröße", formatNumber(headDim)) : null,
          s.moe && a.experts ? row("Experten", `${a.experts_active} von ${a.experts} je Token`) : null,
          ...Object.entries(p).filter(([, v]) => v).sort((x, y) => y[1] - x[1]).map(([k, v]) => row(PARAM_GROUP[k] || k, `${formatLarge(v)} · ${s.quant?.[k] || "?"}`)),
          row("Parameter gesamt", formatLarge(sum))),
        tensorTable((s.tensors || []).filter((t) => !/norm|output_scale/.test(t.name))),
        p.norm ? el("small", { class: "mv-insp-footer" }, `Normierungs-Vektoren (${formatNumber(p.norm)} Werte) nicht einzeln aufgeführt.`) : null];
    }
    box.replaceChildren(...parts.filter(Boolean));
    // place next to the column: to its right, in the right half to its left (narrow width: full width)
    const c = V.canvas, d = window.devicePixelRatio || 1, L = layout(a, c.width, c.height, d), r = c.getBoundingClientRect();
    const xPx = (V.selection === "embedding" ? L.embeddingX : V.selection === "output" ? L.outputX : L.lx(V.selection)) * r.width / c.width;
    box.hidden = false;
    box.classList.toggle("left", xPx > r.width / 2);
    box.style.setProperty("--x", Math.round(xPx) + "px");
  }

  // ---- from outside: on every redraw of the progress
  window.ModelView = {
    _state: V,
    show(job) {
      const box = document.getElementById("bench-model-view"); if (!box) return;
      const on = !!job?.running;
      box.hidden = !on;
      if (!on) { V.visible = false; clearInterval(V.timer); V.timer = null; return; }
      build();
      if (!V.visible) { V.visible = true; poll(); V.timer = setInterval(poll, 300); resize(); }
      if (job.model && job.model !== V.model && !V.current) { V.model = job.model; V.layersDirty = true; fetchArchitecture(job.model); renderHeader(); }
      wake();
    },
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { poll(); wake(); } });
})();
