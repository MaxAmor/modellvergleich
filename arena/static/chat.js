"use strict";
// Chat tab: task/question side panel, flow panel, sending messages, grading and asking questions.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Chat ---------- */
const chat = { net: localStorage.getItem("mv-net-view") === "on", mode: "single", model: localStorage.getItem("mv-chat-model") || "", compared: new Set(), think: false, history: {}, abort: null,
  task: null, answer: null, gradingMode: "blind", image: true, taskExpanded: false, showExpected: false };
const installed = () => state.status.models || [];
const referenceClass = (n) => n <= 2 ? "n1" : n <= 4 ? "n3" : "n5";
async function renderChatSide() {
  const ds = currentDataset(), panel = $("#chat-side");
  if (!panel.querySelector(":scope > .chat-content")) panel.replaceChildren(el("div", { class: "chat-ds-row" }), el("div", { class: "chat-content" }));
  panel.querySelector(".chat-ds-row").replaceChildren(datasetChoice());
  const box = panel.querySelector(".chat-content");
  renderOptions();
  if (!$("#chat-flow").childElementCount) flowEmpty();
  $("#tab-chat .three-cols").classList.toggle("no-side", !ds);
  if ($("#chat-history").childElementCount === 1 && $("#chat-history .empty-state")) $("#chat-history .empty-state").replaceWith(emptyChat());
  if (!ds) { box.replaceChildren(); return; }
  if (!state.taskCache[ds.id]) box.replaceChildren(el("div", { class: "cs-middle" }, loadingHint("lädt Aufgaben …")));
  let list; try { list = await loadTasks(ds.id); } catch (e) { box.replaceChildren(el("div", { class: "cs-middle" }, el("div", { class: "box error" }, e.message))); return; }
  if (!list.find((a) => a.id === chat.task)) { chat.task = list[0]?.id; chat.answer = null; }
  const idx = list.findIndex((x) => x.id === chat.task), a = list[idx];
  if (isQuestionDataset(ds)) return renderQuestionSide(box, ds, list, idx);
  const go = (i) => { chat.task = list[(i + list.length) % list.length].id; chat.answer = null; chat.taskExpanded = false; renderChatSide(); };

  /* top: pick a task */
  const subjects = [...new Set(list.map((x) => x.subject))];
  const choice = el("select", { class: "cs-select", onchange: () => go(list.findIndex((x) => x.id === choice.value)) },
    subjects.map((f) => el("optgroup", { label: f }, list.filter((x) => x.subject === f).map((x) => el("option", { value: x.id, selected: x.id === chat.task }, x.topic || x.id)))));
  const header = el("div", { class: "cs-header" },
    el("button", { class: "cs-arrow", title: "Vorherige Aufgabe", onclick: () => go(idx - 1) }, "‹"), choice,
    el("button", { class: "cs-arrow", title: "Nächste Aufgabe", onclick: () => go(idx + 1) }, "›"));
  if (!a) { box.replaceChildren(header); return; }

  /* middle: task + answers */
  if (!a.answers.find((x) => x.id === chat.answer)) chat.answer = a.answers[0]?.id;
  const x = a.answers.find((y) => y.id === chat.answer), models = chatModels();
  const text = el("div", { class: "cs-text" + (chat.taskExpanded ? " open" : "") }, a.task);
  const middle = el("div", { class: "cs-middle" },
    el("div", { class: "cs-meta" }, `${a.subject} · ${a.max_points} Punkte` + (a.grade_level ? ` · Klasse ${a.grade_level}` : ""), el("span", { class: "small", style: "margin-left:auto" }, `${idx + 1} / ${list.length}`)),
    text,
    (a.task.length > 160 || a.task.split("\n").length > 4) ? el("button", { class: "cs-link", onclick: () => { chat.taskExpanded = !chat.taskExpanded; text.classList.toggle("open", chat.taskExpanded); } }, chat.taskExpanded ? "Weniger anzeigen" : "Mehr anzeigen") : null,
    imagesOf(ds.id, a, true),
    el("div", { class: "cs-title" }, "Schülerantwort wählen"),
    el("div", { class: "cs-grades" }, a.answers.map((y, i) => el("button", { class: "cs-grade " + referenceClass(y.reference.grade) + (y.id === chat.answer ? " on" : ""),
      title: y.answer.slice(0, 300) + (y.trap ? "\n\nFalle: " + y.trap : ""), onclick: () => { chat.answer = y.id; renderChatSide(); } },
      el("small", {}, `Antwort ${i + 1}`), el("b", {}, "Note " + y.reference.grade), y.trap ? el("small", { class: "trap" }, "Falle") : null))));

  /* bottom (fixed): mode + grade */
  const footer = el("div", { class: "cs-footer" },
    el("div", { class: "seg" }, ["blind", "with_tools", "with_solution"].map((k) => el("button", { class: k === chat.gradingMode ? "on" : "", title: MODES[k].short, onclick: () => { chat.gradingMode = k; renderChatSide(); } },
      { blind: "Nur Aufgabe", with_tools: "Werkzeuge", with_solution: "Musterlösung" }[k]))),
    a.figures?.length ? el("label", { class: "switch small", title: "Modelle mit Bildverständnis bekommen das echte Bild statt der Textbeschreibung" },
      el("input", { type: "checkbox", checked: chat.image, onchange: (ev) => { chat.image = ev.target.checked; renderChatSide(); } }), el("span", { class: "toggle" }),
      chat.image ? "Bild senden" + (models.some((m) => !(state.status.vision || []).includes(m)) ? " (nicht alle gewählten Modelle können Bilder)" : "") : "Bild senden (aus: nur Beschreibung)") : null,
    el("button", { class: "btn primary cs-go", disabled: !state.status.ok || !models.length || !x, onclick: () => grade(ds, a, x) },
      !models.length ? "Kein Modell gewählt" : models.length === 1 ? "Bewerten mit " + modelName(models[0]) : `Bewerten mit ${models.length} Modellen`),
    el("button", { class: "cs-link", style: "align-self:center", onclick: () => {
      $("#chat-input").value = `Aufgabe:\n${a.task}\n\nSchülerantwort:\n${x ? x.answer : ""}\n\nWie würdest du diese Antwort bewerten?`; $("#chat-input").focus(); fitTextarea(); } }, "Stattdessen als Nachricht in den Chat"));
  const scroll = box.querySelector(".cs-middle")?.scrollTop || 0;
  box.replaceChildren(header, middle, footer);
  if (box.dataset.task === a.id) middle.scrollTop = scroll;
  box.dataset.task = a.id;
}
function renderQuestionSide(box, ds, list, idx) {
  const f = list[idx], models = chatModels();
  const go = (i) => { chat.task = list[(i + list.length) % list.length].id; chat.showExpected = false; renderChatSide(); };
  const topics = [...new Set(list.map((x) => x.topic || "allgemein"))];
  const choice = el("select", { class: "cs-select", onchange: () => go(list.findIndex((x) => x.id === choice.value)) },
    topics.map((t) => el("optgroup", { label: t }, list.filter((x) => (x.topic || "allgemein") === t).map((x) => el("option", { value: x.id, selected: x.id === chat.task }, x.question.length > 60 ? x.question.slice(0, 60) + " …" : x.question)))));
  const header = el("div", { class: "cs-header" }, el("button", { class: "cs-arrow", title: "Vorherige Frage", onclick: () => go(idx - 1) }, "‹"), choice,
    el("button", { class: "cs-arrow", title: "Nächste Frage", onclick: () => go(idx + 1) }, "›"));
  if (!f) { box.replaceChildren(header); return; }
  const middle = el("div", { class: "cs-middle" },
    el("div", { class: "cs-meta" }, (f.topic ? f.topic + " · " : "") + SCORING_TEXT[f.scoring], el("span", { class: "small", style: "margin-left:auto" }, `${idx + 1} / ${list.length}`)),
    f.context ? el("div", { class: "cs-text small", style: "max-height:6em" }, f.context) : null,
    el("div", { class: "cs-text open" }, f.question),
    f.options ? el("div", { class: "cs-grades" }, f.options.map((o, i) => el("div", { class: "cs-grade" }, el("small", {}, "ABCDEFGH"[i]), el("span", { style: "font-size:14px" }, o)))) : null,
    imagesOf(ds.id, f, true),
    el("button", { class: "cs-link", onclick: () => { chat.showExpected = !chat.showExpected; renderChatSide(); } }, chat.showExpected ? "Soll-Antwort verbergen" : "Soll-Antwort zeigen"),
    chat.showExpected ? el("div", { class: "box ok", style: "font-size:14px" }, f.answer) : null);
  const footer = el("div", { class: "cs-footer" },
    f.image ? el("label", { class: "switch small" }, el("input", { type: "checkbox", checked: chat.image, onchange: (ev) => { chat.image = ev.target.checked; } }), el("span", { class: "toggle" }), "Bild senden") : null,
    el("button", { class: "btn primary cs-go", disabled: !state.status.ok || !models.length, onclick: () => askQuestion(ds, f) },
      !models.length ? "Kein Modell gewählt" : models.length === 1 ? "Frage stellen an " + modelName(models[0]) : `Frage stellen an ${models.length} Modelle`),
    el("button", { class: "cs-link", style: "align-self:center", onclick: () => { $("#chat-input").value = (f.context ? f.context + "\n\n" : "") + f.question; $("#chat-input").focus(); fitTextarea(); } }, "Stattdessen als Nachricht in den Chat"));
  box.replaceChildren(header, middle, footer);
}
// question/pipeline stream events keep German node ids and status codes; map them to the English ids used here
const STREAM_NODE = { frage: "question", abbildung: "figure", antworten: "answers", wertung: "scoring", laden: "load", loesen: "solve", werkzeug: "tool",
  bewerten: "grade_answer", note: "grade", ergebnis: "result", referenz: "reference", vergleich: "comparison" };
const STREAM_STATUS = { laeuft: "running", fertig: "done", fehler: "error", aus: "skipped" };
const fromStreamEvent = (j) => j.node ? { ...j, node: STREAM_NODE[j.node] || j.node, status: STREAM_STATUS[j.status] || j.status } : j;
const FLOW_NODES_QUESTION = [["figure", "Bild ansehen", "das Modell bekommt das Bild"], ["answers", "Antworten", "das Modell antwortet"]];
async function askQuestion(ds, f) {
  const models = chatModels(); if (!models.length || !$("#chat-stop").hidden) return;
  into(el("div", { class: "request" }, el("b", {}, `Frage · ${f.topic || ds.name}`), f.question));
  const grid = into(el("div", { class: "grading-grid" }));
  chat.abort = new AbortController(); running(true);
  for (const m of models) {
    const steps = el("div", { class: "steps" }, loadingHint("startet …", false)), card = el("div", { class: "grade-card" }, el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), el("b", {}, modelName(m))), steps);
    grid.append(card);
    flowStart("Ablauf · Frage", m, FLOW_NODES_QUESTION);
    try {
      await stream("api/question", { model: m, dataset: ds.id, question_id: f.id, image: chat.image, think: chat.think }, (event) => { const j = fromStreamEvent(event);
        if (j.node) {
          const status = j.node === "figure" && !j.output?.image ? "skipped" : j.status;
          step(j.node, status, j.short || (j.status === "running" ? "läuft …" : null), j.seconds, j.output ? { input: j.input, output: j.output } : null);
          if (j.node === "scoring" && j.output) kv("scoring", [["Soll", shorten(j.output.expected, 140)], ["Ist", shorten(j.output.actual, 140)], ["Wertung", SCORING_TEXT[j.output.scoring]], ["Begründung", j.output.explanation], ["Geschätzt", j.output.estimated ? "ja (ohne Prüfer)" : null]]);
          if (j.status === "running") steps.replaceChildren(loadingHint("antwortet …", false));
        }
        if (j.done) {
          if (j.error || !j.result) { steps.textContent = "Fehler: " + (j.error || "keine Antwort"); return; }
          const e = j.result;
          card.replaceChildren(...[el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), el("b", {}, modelName(m)), el("span", { class: "small", style: "margin-left:auto" }, formatNumber(e.seconds) + " s")),
            el("div", { class: "grade" }, el("span", { class: "verdict " + (e.correct ? "ok" : "no") }, e.correct ? "richtig" : "falsch"), e.estimated ? el("span", { class: "pill" }, "geschätzt") : null, e.image ? el("span", { class: "pill" }, "Bild gesehen") : null),
            el("div", {}, e.answer || "–"),
            el("div", { class: "small", style: "border-top:1px solid var(--linie);padding-top:6px" }, `Soll: ${e.expected}` + (e.explanation ? ` · ${e.explanation}` : ""))].filter(Boolean));
        }
      }, chat.abort.signal);
    } catch (e) { steps.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler: " + e.message; }
    if (chat.abort.signal.aborted) break;
  }
  running(false);
}
function chatModels() { return chat.mode === "compare" ? [...chat.compared].filter((t) => installed().includes(t)) : (installed().includes(chat.model) ? [chat.model] : []); }
function renderOptions() {
  const installedList = installed();
  if (!installedList.includes(chat.model)) chat.model = installedList[0] || "";
  if (!chat.compared.size) installedList.slice(0, 3).forEach((t) => chat.compared.add(t));
  const refreshChatSide = () => { renderOptions(); if (state.taskCache[currentDataset()?.id]) renderChatSide(); };
  const parts = [el("div", { class: "seg", style: "flex:0 0 auto" }, [["single", "Ein Modell"], ["compare", "Vergleichen"]].map(([k, t]) => el("button", { class: chat.mode === k ? "on" : "", style: "padding:6px 12px", onclick: () => { chat.mode = k; refreshChatSide(); } }, t)))];
  if (!installedList.length) parts.push(el("span", { class: "small" }, state.status.ok ? "Kein Modell installiert – siehe Einrichtung." : "Ollama nicht verbunden."));
  else if (chat.mode === "single") parts.push(el("select", { onchange: (ev) => { chat.model = ev.target.value; localStorage.setItem("mv-chat-model", chat.model); refreshChatSide(); } }, [el("button", {}, el("selectedcontent")),
    ...installedList.map((t) => el("option", { value: t, selected: t === chat.model }, modelAvatar(t, "opt-av"), el("span", {}, modelName(t))))]));
  else parts.push(el("div", { class: "chips-wrap" }, installedList.map((t) => el("label", { class: "wchip" + (chat.compared.has(t) ? " on" : "") },
    el("input", { type: "checkbox", checked: chat.compared.has(t), onchange: (ev) => { ev.target.checked ? chat.compared.add(t) : chat.compared.delete(t); refreshChatSide(); } }),
    el("span", { class: "swatch", style: `--farbe:${color(t)}` }), modelName(t)))));
  parts.push(el("button", { class: "btn small", title: "Modelle hinzufügen oder löschen", onclick: openModelWindow }, "+"),
    el("label", { class: "switch small" }, el("input", { type: "checkbox", checked: chat.think, onchange: (ev) => chat.think = ev.target.checked }), el("span", { class: "toggle" }), "Thinking"),
    el("label", { class: "switch small", title: "Zeigt jede Zahl, die das Modell beim Antworten berechnet (NetView-Engine). Aus: nichts wird übertragen oder gerechnet." },
      el("input", { type: "checkbox", checked: chat.net, onchange: (ev) => { chat.net = ev.target.checked; try { localStorage.setItem("mv-net-view", chat.net ? "on" : "off"); } catch {} window.NetView?.show(chat.net); refreshChatSide(); } }),
      el("span", { class: "toggle" }), "Neuronales Netz"),
    el("button", { class: "btn small", style: "margin-left:auto", onclick: () => { $("#chat-system-prompt").hidden = !$("#chat-system-prompt").hidden; } }, "System-Prompt"),
    el("button", { class: "btn small", html: ic("plus") + "Neu", onclick: () => { chat.history = {}; $("#chat-history").replaceChildren(emptyChat()); flowEmpty(); } }));
  $("#chat-options").replaceChildren(...parts);
  window.NetView?.show(chat.net);
}
const emptyChat = () => el("div", { class: "empty-state", style: "margin:auto" }, el("b", {}, "Frag die Modelle"),
  !currentDataset() ? "Frei chatten. Mit einem Datensatz kannst du hier auch Aufgaben bewerten oder Fragen stellen lassen."
    : isQuestionDataset(currentDataset()) ? "Frei chatten – oder links eine Frage wählen und den Modellen stellen." : "Frei chatten – oder links eine Aufgabe und eine Schülerantwort wählen und bewerten lassen.");
$("#chat-history").append(emptyChat());
/* System prompt: with demo data the school assistant is the default, without demo data it is empty. A custom text stays stored. */
const systemPrompt = { school: "" };
const defaultSystemPrompt = () => state.settings.show_demo ? systemPrompt.school : "";
function setSystemPrompt() { if (systemPrompt.school && localStorage.getItem("mv-system-prompt")?.trim() === systemPrompt.school.trim()) localStorage.removeItem("mv-system-prompt");
  const own = localStorage.getItem("mv-system-prompt"); $("#chat-system-prompt").value = own != null ? own : defaultSystemPrompt(); $("#chat-system-prompt").placeholder = "System-Prompt (leer = ohne)"; }
api("api/default-system-prompt").then((j) => { systemPrompt.school = j.system; setSystemPrompt(); }).catch(() => {});
$("#chat-system-prompt").oninput = () => { const v = $("#chat-system-prompt").value; if (v.trim() === defaultSystemPrompt().trim()) localStorage.removeItem("mv-system-prompt"); else localStorage.setItem("mv-system-prompt", v); };
const fitTextarea = () => { const t = $("#chat-input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; };
$("#chat-input").oninput = fitTextarea;
$("#chat-input").onkeydown = (ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); send(); } };
$("#chat-send").onclick = () => send();
$("#chat-stop").onclick = () => chat.abort?.abort();
function into(node) { const v = $("#chat-history"); v.querySelector(".empty-state")?.remove(); v.append(node); v.scrollTop = v.scrollHeight; return node; }
function running(on) { $("#chat-send").hidden = on; $("#chat-stop").hidden = !on; }

/* ---------- Flow (right): node flow, the next node appears only when the previous one is done ---------- */
const flow = { steps: {}, order: [] };
const NODE_STYLE = { input: ["chat", "#2a78d6"], load: ["chip", "#6250d6"], prompt: ["book", "#3b9fbf"], reasoning: ["brain", "#b05cc9"], answer: ["pencil", "#1baf7a"], memory: ["chip", "#e09b00"],
  solve: ["bulb", "#e09b00"], figure: ["image", "#e87ba4"], question: ["chat", "#2a78d6"], answers: ["pencil", "#1baf7a"], scoring: ["scale", "#0f9d58"], tool: ["wrench", "#3b9fbf"], grade_answer: ["list", "#1baf7a"], grade: ["calculator", "#6250d6"], result: ["chat", "#2a78d6"], reference: ["lock", "#b3261e"], comparison: ["scale", "#0f9d58"] };
const CHAT_STEPS = [["input", "Eingabe", "System-Prompt + Verlauf"], ["load", "Modell laden", "in den Speicher"], ["prompt", "Prompt lesen", "Prefill"],
  ["reasoning", "Denken", "nur mit Thinking"], ["answer", "Antwort", "Token für Token"], ["memory", "Speicher", "GPU oder CPU"]];
function createNode(id, caption, sub) {
  const [icon, nodeColor] = NODE_STYLE[id] || ["chat", "#7c8496"];
  const k = { id, title: caption, icon, nodeColor, status: "waiting", pairs: [], detail: null, sub: el("div", { class: "sub" }, sub || ""), seconds: el("span", { class: "sec" }) };
  k.el = el("div", { class: "node", style: `--nf:${nodeColor}`, tabindex: 0, role: "button" },
    el("div", { class: "node-row" }, el("span", { class: "ic", html: ic(icon) }), el("div", { class: "t" }, el("b", {}, caption), k.sub), k.seconds, el("span", { class: "arrow" }, "›")));
  k.el.onclick = () => { if (k.pairs.length || k.detail) openNode(k); };
  k.el.onkeydown = (ev) => { if ((ev.key === "Enter" || ev.key === " ") && (k.pairs.length || k.detail)) { ev.preventDefault(); openNode(k); } };
  k.edge = el("div", { class: "edge" });
  return k;
}
function flowEmpty() {
  $("#chat-flow").replaceChildren(el("h3", {}, "Ablauf"), el("p", { class: "small", style: "margin:2px 0 14px" }, "Sobald du sendest oder bewerten lässt, baut sich hier der Ablauf Schritt für Schritt auf – mit Zeiten, Token und Speicher."),
    el("div", { class: "flow preview" }, CHAT_STEPS.slice(0, 3).flatMap(([id, t, sub], i) => { const k = createNode(id, t, sub); k.el.style.animation = "none"; return i ? [el("div", { class: "edge" }), k.el] : [k.el]; })));
}
function flowStart(caption, model, list) {
  flow.steps = {}; flow.order = []; flow.modelPairs = []; flow.summary = el("div", { class: "sum", hidden: true });
  flow.flow = el("div", { class: "flow" });
  for (const [id, t, sub] of list) { const k = createNode(id, t, sub); flow.steps[id] = k; flow.order.push(k); }
  $("#chat-flow").replaceChildren(el("h3", {}, caption), el("div", { class: "headline" }, el("span", { class: "swatch", style: `--farbe:${color(model)}` }), el("b", {}, modelName(model)), el("code", {}, model)), flow.flow, flow.summary);
  showSequence();
}
function showSequence() {   // reveal in order up to the first node still waiting; skipped steps are never shown
  let open = true, shown = 0;
  flow.order.forEach((k) => {
    const visible = open && k.status !== "waiting" && k.status !== "skipped";
    if (visible && !k.el.isConnected) { if (shown) flow.flow.append(k.edge); flow.flow.append(k.el); }
    if (!visible && k.el.isConnected) { k.el.remove(); k.edge.remove(); }
    if (visible) shown++;
    if (k.status === "waiting" || k.status === "running") open = false;
    k.edge.classList.toggle("active", k.status === "running");
  });
  $("#chat-flow").scrollTop = $("#chat-flow").scrollHeight;
}
function profile(m) {
  if (!m || m.error) return;
  const f = m.capabilities || [], parts = [m.parameters, m.quantization, m.context && Math.round(m.context / 1024) + "k Kontext", m.file_gb && formatNumber(m.file_gb) + " GB",
    f.includes("vision") && "Bilder", f.includes("thinking") && "Thinking"].filter(Boolean);
  // no chips in the panel – the model data is in the "Modell laden" dialog
  flow.modelPairs = [["Parameter", m.parameters], ["Quantisierung", m.quantization], ["Max. Kontext", m.context && m.context + " Token"], ["Schichten", m.layers],
    ["Datei", m.file_gb && formatNumber(m.file_gb) + " GB"], ["Familie", m.family], ["Fähigkeiten", f.join(", ")]];
}
function kv(id, pairs) {
  const k = flow.steps[id]; if (!k) return;
  if (id === "load") pairs = [...pairs, ...(flow.modelPairs || [])];
  k.pairs = pairs.filter(([, v]) => v != null && v !== "" && v !== false);
  clickable(k);
}
function clickable(k) {
  k.el.classList.toggle("clickable", !!(k.pairs.length || k.detail));
  if (flow.isOpen === k) fillDialog(k);   // update an open dialog live
}
const STATUS_TEXT = { running: "läuft", done: "fertig", error: "Fehler", skipped: "übersprungen", waiting: "wartet" };
function fillDialog(k) {
  const f = $("#dialog"), d = k.detail || {}, raw = d && (d.input !== undefined || d.output !== undefined) ? d : null;
  f.style.setProperty("--nf", k.nodeColor);
  f.replaceChildren(
    el("div", { class: "dlg-header" }, el("span", { class: "ic", html: ic(k.icon) }),
      el("div", {}, el("h2", { id: "dialog-title" }, k.title), el("small", {}, k.sub.textContent)),
      el("span", { class: "status-tag " + k.status }, STATUS_TEXT[k.status] + (k.seconds.textContent ? " · " + k.seconds.textContent : "")),
      el("button", { class: "close", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "dlg-body" },
      k.pairs.length ? el("div", { class: "kv" }, k.pairs.flatMap(([a, v]) => [el("span", {}, a), el("span", {}, String(v))])) : null,
      raw ? [raw.input !== undefined ? el("details", { open: true }, el("summary", { class: "small" }, "Eingabe"), el("pre", {}, JSON.stringify(raw.input, null, 1))) : null,
             raw.output !== undefined ? el("details", { open: true }, el("summary", { class: "small" }, "Ausgabe"), el("pre", {}, JSON.stringify(raw.output, null, 1))) : null]
        : k.detail ? el("details", {}, el("summary", { class: "small" }, "Rohdaten"), el("pre", {}, JSON.stringify(k.detail, null, 1))) : null));
}
function openNode(k) {
  const f = $("#dialog"); flow.isOpen = k; fillDialog(k);
  if (!f.open) f.showModal();
}
$("#dialog").addEventListener("close", () => { flow.isOpen = null; });
$("#dialog").addEventListener("click", (ev) => { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });   // a click next to it closes
const shorten = (t, n = 90) => { t = String(t ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + " …" : t; };
const clockTime = (iso) => { try { return new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }); } catch { return null; } };
function step(id, status, sub, seconds, detail) {
  const k = flow.steps[id]; if (!k) return;
  k.status = status; k.el.className = "node " + status;
  if (sub != null) k.sub.textContent = sub;
  if (seconds != null) k.seconds.textContent = formatNumber(seconds) + " s";
  if (detail) k.detail = detail;
  clickable(k);
  showSequence();
}

/* ---------- Sending ---------- */
async function send() {
  const text = $("#chat-input").value.trim(), models = chatModels();
  if (!text || !models.length || !$("#chat-stop").hidden) return;
  $("#chat-input").value = ""; fitTextarea();
  into(el("div", { class: "bubble user" }, text));
  const wrapper = models.length > 1 ? into(el("div", { class: "compare" })) : null;
  chat.abort = new AbortController(); running(true);
  const answers = {};
  if (chat.net && window.NetView?.enabled() && models.length === 1) { await sendToNet(text, models[0]); running(false); return; }
  for (const m of models) {   // one after another: on a single GPU that is faster than in parallel
    const historyList = (chat.history[m] ||= []);
    historyList.push({ role: "user", content: text });
    const thoughts = el("div", { class: "thoughts", hidden: true }), content = el("div", { class: "md" }), info = el("span", { class: "right" }, loadingHint("lädt …", false));
    let raw = "", queued = false;   // raw answer text; shown as Markdown (never as HTML, see markdownToDom())
    const renderMarkdown = () => { queued = false; content.replaceChildren(...markdownToDom(raw)); };
    const bubble = el("div", { class: "bubble ai" }, el("div", { class: "ai-header" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), modelName(m), info), thoughts, content);
    wrapper ? wrapper.append(bubble) : into(bubble);
    flowStart("Ablauf · Nachricht", m, CHAT_STEPS.map(([id, t, sub]) => [id, t, id === "reasoning" ? (chat.think ? "Thinking an" : "Thinking aus") : sub]));
    if (!chat.think) step("reasoning", "skipped");
    const t0 = performance.now(); let first = false, thought = false, ttft = null;
    try {
      await stream("api/chat", { model: m, messages: historyList, think: chat.think, system: $("#chat-system-prompt").value.trim() }, (j) => {
        if (j.error) throw new Error(j.error);
        if (j.before) { const v = j.before, o = v.options || {};
          profile(v.model);
          step("input", "done", `${v.messages} Nachrichten` + (!v.system ? " · ohne System-Prompt" : v.system !== systemPrompt.school ? " · eigener System-Prompt" : ""), null, { system: v.system, options: v.options, think: v.think });
          kv("input", [["Zeichen", historyList.reduce((n, x) => n + x.content.length, 0) + v.system.length], ["Temperatur", o.temperature], ["Kontextfenster", o.num_ctx && o.num_ctx + " Token"],
            ["Antwort max.", o.num_predict > 0 ? o.num_predict + " Token" : "unbegrenzt"], ["Thinking", v.think ? "an" : "aus"], ["System", v.system ? shorten(v.system, 70) : "keiner"]]);
          step("load", v.loaded ? "done" : "running", v.loaded ? "war schon im Speicher" : "lädt in den Speicher …", null, v.model);
          flow.unloaded = v.unloaded?.length ? v.unloaded.map(modelName).join(", ") : null;
          kv("load", [["Status", v.loaded ? "bereits geladen" : "wird geladen"], ["Entladen", flow.unloaded]]);
          step("prompt", "running"); return; }
        if (j.after) { const n = j.after;
          step("memory", n.total_gb ? "done" : "skipped", n.total_gb ? (n.vram_gb >= n.total_gb * 0.99 ? `komplett auf der Grafikkarte` : n.vram_gb ? `teils GPU, teils CPU` : `nur im Arbeitsspeicher (CPU)`) : "keine Angabe", null, n);
          kv("memory", [["Grafikspeicher", n.vram_gb != null && formatNumber(n.vram_gb) + " GB"], ["Gesamt", n.total_gb && formatNumber(n.total_gb) + " GB"], ["Auf der GPU", n.total_gb ? Math.round(100 * n.vram_gb / n.total_gb) + " %" : null],
            ["Kontext", n.context && n.context + " Token"], ["Bleibt geladen bis", n.kept_until && clockTime(n.kept_until)]]);
          return; }
        const msg = j.message || {};
        if (!first && (msg.thinking || msg.content)) { first = true; ttft = (performance.now() - t0) / 1000; step("load", "done"); step("prompt", "done"); }
        if (msg.thinking) { if (!thought) { thought = true; step("reasoning", "running"); } thoughts.hidden = false; thoughts.textContent += msg.thinking; }
        if (msg.content) { if (thought && flow.steps.reasoning.status === "running") step("reasoning", "done", `${thoughts.textContent.split(/\s+/).length} Wörter gedacht`);
          if (flow.steps.answer.status !== "running") step("answer", "running", "schreibt …");
          raw += msg.content; if (!queued) { queued = true; requestAnimationFrame(renderMarkdown); } info.textContent = "schreibt …"; $("#chat-history").scrollTop = $("#chat-history").scrollHeight; }
        if (j.done) {
          const s = (j.eval_duration || 0) / 1e9, ps = (j.prompt_eval_duration || 0) / 1e9, ls = (j.load_duration || 0) / 1e9;
          info.textContent = `${formatNumber((performance.now() - t0) / 1000)} s` + (s ? ` · ${Math.round(j.eval_count / s)} Token/s` : "");
          step("load", "done", null, ls);
          step("prompt", "done", `${j.prompt_eval_count || 0} Token` + (ps ? ` · ${Math.round((j.prompt_eval_count || 0) / ps)} Token/s` : ""), ps);
          if (thought) step("reasoning", "done", `${thoughts.textContent.split(/\s+/).length} Wörter gedacht`);
          step("answer", "done", `${j.eval_count || 0} Token` + (s ? ` · ${Math.round(j.eval_count / s)} Token/s` : ""), s);
          kv("load", [["Ladezeit", formatNumber(ls, 2) + " s"], ["Entladen", flow.unloaded]]);
          kv("prompt", [["Token gelesen", j.prompt_eval_count || 0], ["Geschwindigkeit", ps ? Math.round((j.prompt_eval_count || 0) / ps) + " Token/s" : null], ["Dauer", formatNumber(ps, 2) + " s"]]);
          if (thought) kv("reasoning", [["Länge", thoughts.textContent.length + " Zeichen"], ["Anteil an der Antwort", Math.round(100 * thoughts.textContent.length / Math.max(1, thoughts.textContent.length + raw.length)) + " %"]]);
          kv("answer", [["Token erzeugt", j.eval_count || 0], ["Geschwindigkeit", s ? Math.round(j.eval_count / s) + " Token/s" : null], ["Dauer", formatNumber(s, 2) + " s"],
            ["Erstes Token nach", ttft != null && formatNumber(ttft, 2) + " s"], ["Ende", j.done_reason === "length" ? "Limit erreicht" : j.done_reason === "stop" ? "fertig" : j.done_reason]]);
          flow.summary.hidden = false; flow.summary.textContent = `Gesamt ${formatNumber((j.total_duration || 0) / 1e9, 2)} s laut Ollama · ${formatNumber((performance.now() - t0) / 1000, 2)} s im Browser`;
          step("memory", "running", "messe …");
        }
      }, chat.abort.signal);
    } catch (e) { info.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler"; if (e.name !== "AbortError") { raw = ""; content.textContent = e.message; }
      for (const k of Object.keys(flow.steps)) if (flow.steps[k].status === "running") step(k, "error", e.name === "AbortError" ? "abgebrochen" : e.message); }
    if (raw) renderMarkdown();
    historyList.push({ role: "assistant", content: raw || content.textContent });
    answers[m] = raw || content.textContent;
    if (chat.abort.signal.aborted) break;
  }
  running(false);
  if (wrapper && state.status.use_grader && Object.keys(answers).length > 1) into(graderButton(text, answers));
}
/* "Neuronales Netz" (Neural Net) is on: the NetView engine writes the answer itself (same model file as Ollama, always the most likely token)
   and records every number on the way – one computation, no second run in Ollama. */
async function sendToNet(text, m) {
  const historyList = (chat.history[m] ||= []);
  historyList.push({ role: "user", content: text });
  const content = el("div", { class: "md", translate: "no" }), info = el("span", { class: "right" }, loadingHint("lädt …", false));
  into(el("div", { class: "bubble ai" }, el("div", { class: "ai-header" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), modelName(m), el("span", { class: "small", translate: "no" }, " · NetView-Engine"), info), content));
  const t0 = performance.now(); let raw = "";
  await new Promise((resolve) => {
    chat.abort.signal.addEventListener("abort", () => { window.NetView.stop(); }, { once: true });
    window.NetView.ask({ model: m, messages: historyList, system: $("#chat-system-prompt").value.trim(), think: chat.think, max_tokens: 400 }, (written, status, done) => {
      raw = written; content.replaceChildren(...markdownToDom(raw)); $("#chat-history").scrollTop = $("#chat-history").scrollHeight;
      info.replaceChildren(...(done ? [`${formatNumber((performance.now() - t0) / 1000)} s · `, el("span", {}, status === "error" ? "Fehler" : status === "stopped" ? "angehalten" : "jede Zahl aufgezeichnet")] : [el("span", {}, "schreibt …")]));
      if (done) resolve();
    }).catch((e) => { content.textContent = e.message; info.textContent = "Fehler"; raw = null; resolve(); });
  });
  if (raw === null) historyList.pop();   // failed: neither the question nor the error message become part of the conversation
  else historyList.push({ role: "assistant", content: raw });
}
function graderButton(question, answers) {
  const box = el("div", { style: "align-self:stretch" });
  box.append(el("button", { class: "btn small", html: ic("trophy") + "Prüfer vergleichen lassen", onclick: async (ev) => {
    ev.currentTarget.disabled = true; box.append(loadingHint("Prüfer denkt …", false));
    try { const j = await api("api/grader/review-chat", { question, answers });
      box.replaceChildren(el("div", { class: "grade-card" }, el("b", {}, "Prüfer: " + (j.model || "")), el("div", {}, j.ranking.map((t, i) => `${i + 1}. ${modelName(t)}${j.reviews[t]?.summary != null ? " (" + formatNumber(j.reviews[t].summary) + "/10)" : ""}`).join(" · ")), j.conclusion ? el("div", { class: "small" }, j.conclusion) : null));
    } catch (e) { box.replaceChildren(el("div", { class: "box error" }, e.message)); } } }));
  return box;
}

/* ---------- Grading ---------- */
const FLOW_NODES = [["figure", "Bild ansehen", "das Modell bekommt das Bild"], ["solve", "Selbst lösen", "eigene Lösung des Modells"], ["grade_answer", "Bewerten", "Punkte, Feedback, Tipp"]];
async function grade(ds, a, x) {
  const models = chatModels(); if (!models.length || !x || !$("#chat-stop").hidden) return;
  into(el("div", { class: "request" }, el("b", {}, `Bewerten · ${a.id} · ${MODES[chat.gradingMode].name}`), x.answer));
  const grid = into(el("div", { class: "grading-grid" }));
  chat.abort = new AbortController(); running(true);
  for (const m of models) {
    const steps = el("div", { class: "steps" }, loadingHint("startet …", false)), card = el("div", { class: "grade-card" }, el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), el("b", {}, modelName(m))), steps);
    grid.append(card);
    flowStart("Ablauf · Bewertung", m, FLOW_NODES);
    const t0 = performance.now();
    try {
      await stream("api/pipeline", { model: m, dataset: ds.id, task_id: a.id, answer_id: x.id, answer: x.answer, think: chat.think,
        solve: chat.gradingMode === "with_tools", with_tools: chat.gradingMode === "with_tools", model_solution: chat.gradingMode === "with_solution", image: chat.image }, (event) => { const j = fromStreamEvent(event);
        if (j.node) {
          const status = j.node === "figure" && !j.output?.images ? "skipped" : j.status;
          step(j.node, status, j.short || (j.status === "running" ? "läuft …" : null), j.seconds, j.output ? { input: j.input, output: j.output } : null);
          if (j.status === "done" && j.output) gradingDetails(j.node, j.output, a);
          if (j.status === "running") steps.replaceChildren(loadingHint((FLOW_NODES.find((k) => k[0] === j.node) || [, j.node])[1] + " …", false));
        }
        if (j.done) {
          if (j.error || !j.result) { steps.textContent = "Fehler: " + (j.error || "kein gültiges Ergebnis"); return; }
          if (!j.result.valid || j.result.grade == null) { steps.replaceChildren(el("div", { class: "box warn" }, "Kein gültiges Ergebnis: Das Modell hat in zwei Versuchen keine auswertbare Bewertung geliefert" + (chat.think ? " (mit Thinking oft bei kleinen Modellen)." : "."))); return; }
          const e = j.result, r = j.reference || x.reference, diff = r ? Math.abs(e.grade - r.grade) : null;
          card.replaceChildren(...[el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${color(m)}` }), el("b", {}, modelName(m)), el("span", { class: "small", style: "margin-left:auto" }, formatNumber((performance.now() - t0) / 1000) + " s")),
            el("div", { class: "grade" }, el("b", {}, "Note " + gradeText(e.grade)), el("span", {}, `${e.points} von ${e.max_points} P.`), e.image ? el("span", { class: "pill", title: "Das Modell hat das echte Bild bekommen" }, "Bild gesehen") : null,
              r ? el("span", { class: "verdict " + (diff === 0 ? "ok" : diff === 1 ? "near" : "no") }, diff === 0 ? "Treffer" : diff === 1 ? "1 Note daneben" : `${diff} Noten daneben`) : null),
            e.figure ? el("div", { class: "small", style: "background:rgba(232,123,164,.10);border-radius:9px;padding:6px 9px;color:var(--ink-2)" }, "Auf dem Bild erkannt: " + e.figure) : null,
            el("div", {}, e.feedback), e.tip ? el("div", { class: "small" }, "Tipp: " + e.tip) : null,
            r ? el("div", { class: "small", style: "border-top:1px solid var(--linie);padding-top:6px" }, `Referenz: Note ${r.grade} · ${r.points} P. – ${r.feedback || ""}`) : null].filter(Boolean));
        }
      }, chat.abort.signal);
    } catch (e) { steps.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler: " + e.message; }
    if (chat.abort.signal.aborted) break;
  }
  running(false);
}

function gradingDetails(node, o, a) {
  if (node === "load") kv("load", [["Aufgabe", a.id], ["Fach", a.subject], ["Max. Punkte", a.max_points], ["Antwort", shorten(o.student_answer?.answer, 60)]]);
  if (node === "solve") kv("solve", [["Endergebnis", shorten(o.final_result, 60)], ["Lösung", shorten(o.solution, 110)], ["Code", o.code ? "ja, " + (o.test_inputs || []).length + " Testeingaben" : null], ["Zeit", o.seconds != null && formatNumber(o.seconds) + " s"]]);
  if (node === "tool") kv("tool", [["Werkzeug", o.tool || "keins"], ["Ergebnis", shorten(o.summary, 110)],
    ...(o.findings || []).slice(0, 4).map((b, i) => [`Befund ${i + 1}`, (b.ok ? "✓ " : "✗ ") + shorten(b.text, 80)])]);
  if (node === "figure") kv("figure", [["Übergabe", o.images ? "echtes Bild" : "Textbeschreibung"], ["Bilder", o.images?.join(", ")], ["Größe", o.size_kb && o.size_kb + " KB"],
    ...(o.descriptions || []).map((b, i) => [`Beschreibung ${i + 1}`, b])]);
  if (node === "grade_answer") kv("grade_answer", [["Auf dem Bild erkannt", o.figure], ["Punkte", `${o.points} von ${a.max_points}`], ["Note laut Modell", o.grade_model], ["Feedback", shorten(o.feedback, 140)], ["Tipp", shorten(o.tip, 100)],
    ["Versuche", o.attempts > 1 ? o.attempts + " (erst ungültiges JSON)" : o.attempts], ["Zeit", o.seconds != null && formatNumber(o.seconds) + " s"]]);
  if (node === "grade") kv("grade", [["Rechnung", o.calculation], ["Schlüssel", o.grade_key], ["Modell sagte", o.grade_stated !== o.grade ? o.grade_stated : null]]);
  if (node === "result") kv("result", [["Urteil", o.verdict_text], ["Punkte", o.points]]);
  if (node === "reference") { const r = o.reference_grading || {}; kv("reference", [["Note", r.grade], ["Punkte", r.points], ["Feedback", shorten(r.feedback, 120)], ["Musterlösung", shorten(o.model_solution, 100)]]); }
  if (node === "comparison") kv("comparison", [["KI", "Note " + o.grade_ai], ["Referenz", "Note " + o.grade_reference], ["Abweichung", o.deviation === 0 ? "keine – Treffer" : o.deviation + (o.deviation === 1 ? " Note" : " Noten")]]);
}
