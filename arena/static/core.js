"use strict";
// Shared helpers (DOM, API, formatting, icons, logos), global state and tab switching. Loaded first.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Helpers ---------- */
const $ = (s) => document.querySelector(s);
const el = (tag, attr = {}, ...children) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) e[k] = v; else if (k === "html") e.innerHTML = v; else e.setAttribute(k, v === true ? "" : v); }
  for (const k of children.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const loadingHint = (text, formatLarge = true) => el("div", { class: "loading-hint" + (formatLarge ? " large" : "") }, text);
const MONTHS = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];
const dateChip = (iso) => {   // age of a model: new ones are usually much better than old ones
  if (!iso) return null;
  const d = new Date(iso), months = (Date.now() - d) / 2.63e9;
  return { text: (months < 4 ? "neu · " : "") + MONTHS[d.getMonth()] + " " + d.getFullYear(), cls: "modelwin-date" + (months < 4 ? " recent" : months > 24 ? " old" : ""),
    title: "Auf Hugging Face seit " + d.toLocaleDateString(locale()) + (months > 24 ? " – älteres Modell, neuere sind meist besser" : "") };
};
const locale = () => window.I18N?.locale || "de-DE";   // number format matching the UI language
const formatNumber = (x, n = 1) => x == null ? "–" : Number(x).toLocaleString(locale(), { minimumFractionDigits: n, maximumFractionDigits: n });
const formatPercent = (x) => x == null ? "–" : Math.round(x * 100) + " %";
const P = { arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
  upload: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', chip: '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M8 7V4M12 7V4M16 7V4M8 20v-3M12 20v-3M16 20v-3"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/>', brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>', list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  scale: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>', file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', plus: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>' };
const ic = (n) => `<svg class="i" viewBox="0 0 24 24">${P[n] || ""}</svg>`;
// In-app confirmation (instead of the browser's confirm/alert): glass dialog, resolves true (confirmed) or false.
// danger: red confirm button and the focus starts on "Abbrechen"; without cancelText it is a notice with one button.
function ask(text, { title = "Bist du sicher?", okText = "OK", cancelText = "Abbrechen", danger = false, icon = danger ? "trash" : null } = {}) {
  return new Promise((resolve) => {
    const dlg = el("dialog", { class: "ask-window" + (danger ? " danger" : ""), "aria-labelledby": "ask-title" });
    const done = (value) => { if (!dlg.open) return; dlg.close(); dlg.remove(); resolve(value); };
    const ok = el("button", { class: "btn " + (danger ? "danger" : "primary"), onclick: () => done(true) }, okText);
    const cancel = cancelText ? el("button", { class: "btn", onclick: () => done(false) }, cancelText) : null;
    dlg.append(
      icon ? el("span", { class: "ask-icon", html: ic(icon) }) : null,
      el("h2", { id: "ask-title" }, title),
      el("p", {}, text),
      el("div", { class: "ask-actions" }, cancel, ok));
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); done(false); });   // Esc
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) done(false); });   // click on the backdrop
    document.body.append(dlg);
    dlg.showModal();
    (danger && cancel ? cancel : ok).focus();
  });
}
const notice = (text, title = "Hinweis") => ask(text, { title, cancelText: null });
document.querySelectorAll("[data-icon]").forEach((e) => e.outerHTML = ic(e.dataset.icon));
async function api(path, body) {
  const r = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Fehler " + r.status); return j;
}
async function stream(path, body, perRow, signal) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Fehler " + r.status);
  const reader = r.body.getReader(), dec = new TextDecoder(); let rest = "";
  for (;;) { const { value, done } = await reader.read(); if (done) break; rest += dec.decode(value, { stream: true });
    const z = rest.split("\n"); rest = z.pop(); for (const x of z) if (x.trim()) perRow(JSON.parse(x)); }
  if (rest.trim()) perRow(JSON.parse(rest));
}
const MODES = {
  blind: { name: "Nur Aufgabe", short: "Bewertet ohne Lösung", icon: "file" },
  with_tools: { name: "Mit Werkzeugen", short: "Löst selbst, prüft Rechnungen", icon: "wrench" },
  with_image: { name: "Mit Bild", short: "Echtes Bild statt Beschreibung", icon: "image" },
  with_solution: { name: "Mit Musterlösung", short: "Lösung im Prompt – Obergrenze", icon: "book" },
  direct: { name: "Direkt", short: "Beantwortet die Frage selbst", icon: "chat" },
  reasoning: { name: "Mit Reasoning", short: "Denkt erst nach, dann Antwort (Thinking)", icon: "brain" },
  tools: { name: "Mit Werkzeugen", short: "Darf einen Rechner benutzen", icon: "calculator" } };
const GRADING_MODES = ["blind", "reasoning", "with_tools", "with_image", "with_solution"], QUESTION_MODES = ["direct", "reasoning", "tools"];
const MODE_IDS = Object.keys(MODES);
const isQuestionDataset = (ds) => ds?.kind === "questions";
const SCORING_TEXT = { choice: "Multiple Choice", number: "Zahl", contains: "kurze Antwort", exact: "exakt", free: "freie Antwort" };
const COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#e09b00", "#e87ba4", "#6250d6", "#3b9fbf", "#9a6b2f", "#e34948", "#008300"];
const BASE_MODEL_NAMES = { "qwen3.5:2b": "Qwen 3.5 · 2B", "gemma4:e4b": "Gemma 4 · E4B", "qwen3.5:9b": "Qwen 3.5 · 9B", "qwen3:14b": "Qwen 3 · 14B" };
const modelName = (tag) => BASE_MODEL_NAMES[tag] || (() => { const t = tag.replace(/^hf\.co\//, ""); const [r, q] = t.split(":"); return r.split("/").pop().replace(/-GGUF$/i, "").replace(/[-_]/g, " ") + (q && q !== "latest" ? " · " + q : ""); })();
const colorCache = {};
const color = (tag) => colorCache[tag] || (colorCache[tag] = COLORS[Object.keys(colorCache).length % COLORS.length]);
// real vendor logo from Hugging Face (via our own server, cached); without internet the letters stay
const FAMILY_ORG = [[/qwen|qwq/i, "Qwen"], [/gemma|codegemma/i, "google"], [/llama/i, "meta-llama"], [/mistral|ministral|magistral|devstral|mixtral|codestral/i, "mistralai"],
  [/\bphi/i, "microsoft"], [/deepseek/i, "deepseek-ai"], [/granite/i, "ibm-granite"], [/lfm/i, "LiquidAI"], [/smollm/i, "HuggingFaceTB"], [/olmo/i, "allenai"],
  [/nemotron/i, "nvidia"], [/glm/i, "zai-org"], [/exaone/i, "LGAI-EXAONE"], [/falcon/i, "tiiuae"], [/ernie/i, "baidu"], [/kimi/i, "moonshotai"],
  [/minicpm/i, "openbmb"], [/internlm/i, "internlm"], [/gpt-oss/i, "openai"], [/command|aya/i, "CohereLabs"], [/hermes/i, "NousResearch"], [/\bl[ia]ng\b|ming/i, "inclusionAI"]];
const HF_ORG_NAME = { alibaba: "Qwen", google: "google", meta: "meta-llama", microsoft: "microsoft", mistral: "mistralai", ibm: "ibm-granite", deepseek: "deepseek-ai" };
const logoOrg = (...texts) => {
  const t = texts.filter(Boolean).join(" ");
  for (const [re, org] of FAMILY_ORG) if (re.test(t)) return org;
  const m = t.match(/(?:hf\.co\/)?([A-Za-z0-9][\w.-]*)\/[\w.-]+/); if (m) return m[1];
  const h = HF_ORG_NAME[(texts[texts.length - 1] || "").toLowerCase().split(/[ ·]/)[0]]; return h || null;
};
const LOGO = { known: new Set((() => { try { return JSON.parse(localStorage.getItem("mv-logos")) || []; } catch { return []; } })()), missing: new Set() };
const rememberLogo = (org) => { if (LOGO.known.has(org)) return; LOGO.known.add(org); try { localStorage.setItem("mv-logos", JSON.stringify([...LOGO.known])); } catch {} };   // logos already loaded / missing: rows that are redrawn every second would flicker otherwise
const withLogo = (span, org) => {
  if (!org || LOGO.missing.has(org)) return span;
  if (LOGO.known.has(org)) span.classList.add("with-logo");
  span.append(el("img", { src: "api/logo?org=" + encodeURIComponent(org), alt: "", class: LOGO.known.has(org) ? "present" : "",
    onload: function () { rememberLogo(org); this.classList.add("present"); span.classList.add("with-logo"); }, onerror: function () { LOGO.missing.add(org); LOGO.known.delete(org); span.classList.remove("with-logo"); this.remove(); } }));
  return span;
};
Object.keys(BASE_MODEL_NAMES).forEach(color);
const gradeText = (n) => n == null ? "–" : String(n);

/* ---------- State ---------- */
const state = { settings: {}, status: { ok: false, models: [] }, datasets: [], datasetId: localStorage.getItem("mv-dataset") || "demo", taskCache: {}, tab: null, benchmark: null };
const visibleDatasets = () => state.datasets.filter((d) => d.id !== "demo" || state.settings.show_demo);
const currentDataset = () => visibleDatasets().find((d) => d.id === state.datasetId);

async function loadStatus() {
  try { state.status = await api("api/status"); } catch { state.status = { ok: false, models: [] }; }
  $("#status .dot").className = "dot " + (state.status.ok ? "on" : "off");
  const gpuShort = (n) => String(n || "").replace(/^NVIDIA\s+|GeForce\s+|\s+(Laptop|Mobile)\s+GPU$|\s+GPU$/gi, "").trim() || n;
  $("#status-text").replaceChildren(state.status.ok ? el("b", {}, gpuShort(state.status.gpu)) : "Ollama nicht verbunden");
  $("#status").title = state.status.ok ? `${state.status.gpu} – Verbindung zu Ollama und Grafikkarte` : "Verbindung zu Ollama und Grafikkarte";
  $("#status").title = state.status.ok ? `Ollama verbunden · ${state.status.models.length} Modelle installiert` : "Ollama nicht erreichbar – siehe Einrichtung";
}
/* remove a dataset – confirmation in the app dialog instead of a browser dialog */
function removeDataset(d) {
  const f = $("#dialog"); flow.isOpen = null; f.classList.remove("wide"); f.style.setProperty("--nf", "#c0392b");
  const amount = isQuestionDataset(d) ? `${d.tasks} Fragen` : `${d.tasks} Aufgaben und ${d.answers} Antworten`;
  const status = el("div");
  const confirmButton = el("button", { class: "btn danger", onclick: async () => {
    confirmButton.disabled = true; status.replaceChildren(loadingHint("entferne …", false));
    try {
      await api("api/datasets/delete", { dataset: d.id });
      delete state.taskCache[d.id]; if (dataTab.message?.text?.includes(`„${d.name}“`)) dataTab.message = null;
      if (state.datasetId === d.id) { state.datasetId = null; localStorage.removeItem("mv-dataset"); }
      f.close(); await loadDatasets(); if (state.datasetId) localStorage.setItem("mv-dataset", state.datasetId); render();
    } catch (e) { confirmButton.disabled = false; status.replaceChildren(el("div", { class: "box error" }, e.message)); } } }, "Entfernen");
  f.replaceChildren(el("div", { class: "dlg-header" }, el("span", { class: "ic", html: ic("trash") }),
      el("div", {}, el("h2", {}, `„${d.name}“ entfernen?`), el("small", {}, "Das lässt sich nicht rückgängig machen.")),
      el("button", { class: "close", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "dlg-body" },
      el("p", { style: "margin:0;font-size:15px;line-height:1.5" }, `Gelöscht werden die ${amount} sowie alle Ergebnisse der Modelle in diesem Datensatz. Die Modelle selbst bleiben installiert.`),
      status, el("div", { class: "ds-question-footer" }, el("button", { class: "btn", onclick: () => f.close() }, "Abbrechen"), confirmButton)));
  if (!f.open) f.showModal();
}
async function loadDatasets() {
  const j = await api("api/benchmark?dataset=" + encodeURIComponent(state.datasetId)).catch(() => null);
  if (!j) return;
  state.benchmark = j; state.datasets = j.datasets;
  const visible = visibleDatasets();
  if (!visible.some((d) => d.id === state.datasetId)) state.datasetId = visible[0]?.id || null;
  if (j.dataset !== state.datasetId && state.datasetId) state.benchmark = await api("api/benchmark?dataset=" + encodeURIComponent(state.datasetId));
}
async function selectDataset(id) { state.datasetId = id; localStorage.setItem("mv-dataset", state.datasetId); bench.datasetIds = new Set([state.datasetId]); localStorage.setItem("mv-datasets", JSON.stringify([state.datasetId])); await loadDatasets(); render(); }
async function setDemo(on) { state.settings = await api("api/settings", { show_demo: on }); setSystemPrompt(); await loadDatasets(); render(); }
// dataset picker for the chat (benchmark and data tabs have their own lists)
const datasetChoice = () => { const visible = visibleDatasets();
  return el("label", { class: "chat-ds" }, el("span", {}, "Datensatz"),
    el("select", { disabled: !!state.benchmark?.job?.running || visible.length < 2, onchange: (ev) => selectDataset(ev.target.value) },
      [el("button", {}, el("selectedcontent")), ...visible.map((d) => el("option", { value: d.id, selected: d.id === state.datasetId, title: d.name },
        el("span", {}, d.name), el("span", { class: "ds-count" }, ` · ${isQuestionDataset(d) ? d.tasks + " Fragen" : d.answers + " Antworten"}`)))])); };
async function loadTasks(ds) {
  if (!ds) return [];
  if (!state.taskCache[ds]) state.taskCache[ds] = (await api("api/datasets/content?id=" + encodeURIComponent(ds))).tasks;
  return state.taskCache[ds];
}

/* ---------- Tabs ---------- */
const pages = [...document.querySelectorAll(".page")];
pages.forEach((s) => $("#tabs").append(el("button", { class: "tab", role: "tab", "data-target": s.id, onclick: () => showTab(s.id) }, s.dataset.title)));
function showTab(id) {
  state.tab = id; pages.forEach((s) => s.classList.toggle("active", s.id === id));
  $("#tabs").querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", t.dataset.target === id));
  history.replaceState(null, "", "#" + id.replace(/^tab-/, "")); render();
}
function render() {
  if (state.tab === "tab-benchmark") renderBenchmark(); else if (state.tab === "tab-chat") renderChatSide(); else if (state.tab === "tab-models") renderModelsTab(); else if (state.tab === "tab-data") renderData();
}
// language switched (settings or another window): i18n.js translates the texts; redraw for number and date formats
window.addEventListener("i18n:change", () => { document.querySelectorAll("#bench-side,#bench-ranking,#bench-progress").forEach((b) => { b._html = null; }); if (state.tab) render(); });
const noDatasetHint = () => el("div", { class: "empty-state" }, el("b", {}, "Noch kein eigener Datensatz"),
  "Lade im Tab „Daten“ eigene Fragen – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank – oder lade dort den Demo-Datensatz.",
  el("div", { style: "margin-top:14px" }, el("button", { class: "btn primary", onclick: () => showTab("tab-data") }, "Zu Daten")));
