"use strict";
// Data tab: import dialogs (Hugging Face, Kaggle, link, database, SQLite), column mapping, dataset entries.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Data adapters: dialogs for Hugging Face, link, database, SQLite + column mapping ---------- */
const SOURCES = { files: ["CSV", "Excel (.xlsx)", "JSON", "JSONL", "SQLite", "Bilder"], extern: ["Hugging Face", "Kaggle", "Link / Google Sheets", "PostgreSQL", "MySQL", "SQL Server", "Oracle", "MongoDB", "Snowflake", "ClickHouse", "Elasticsearch", "Neo4j", "CouchDB"] };
/* dialog history: a dialog opened from an open import dialog remembers the previous one (with its inputs) for "Zurück" */
const dialogHistory = [];
function openDialog(caption, subtitle, icon, ...content) {
  const f = $("#dialog"); flow.isOpen = null;
  if (f.open && f.classList.contains("wide")) dialogHistory.push([...f.childNodes]); else dialogHistory.length = 0;
  f.style.setProperty("--nf", "#2a78d6"); f.classList.add("wide");
  if (!f._historyHooked) { f._historyHooked = true; f.addEventListener("close", () => { f.classList.remove("wide"); dialogHistory.length = 0; }); }
  const backButton = dialogHistory.length ? el("button", { class: "dlg-back", title: "Zurück zum vorigen Schritt", onclick: () => {
    const before = dialogHistory.pop(); before.forEach((n) => n.querySelectorAll?.(".loading-hint").forEach((x) => x.remove())); f.replaceChildren(...before); } }, "‹ Zurück") : "";
  f.replaceChildren(el("div", { class: "dlg-header" }, backButton, el("span", { class: "ic", html: icon.startsWith("<") ? icon : ic(icon) }),
    el("div", {}, el("h2", {}, caption), el("small", {}, subtitle)), el("button", { class: "close", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "dlg-body" }, ...content));
  if (!f.open) f.showModal();
  return f;
}
const field = (label, input) => el("label", { class: "import-field" }, el("span", {}, label), input);
const errorBox = (place, e) => { place.querySelector(".box.error")?.remove(); place.append(el("div", { class: "box error" }, e.message || String(e))); };

function importHuggingFace() {
  const ds = el("input", { type: "text", placeholder: "z. B. openai/gsm8k" }), part = el("select", { disabled: true }, el("option", {}, "erst Datensatz laden"));
  const amount = el("input", { type: "number", value: 200, min: 1, max: 2000, style: "width:110px" }), status = el("div");
  const loadParts = async () => {
    status.replaceChildren(loadingHint("suche Teile …", false));
    try { const j = await api("api/import/hf/splits", { dataset: ds.value.trim() });
      part.replaceChildren(...j.splits.map((s) => el("option", { value: s.config + "|" + s.split, selected: s.split === "test" }, `${s.config} · ${s.split}`))); part.disabled = false; status.replaceChildren();
    } catch (e) { status.replaceChildren(); errorBox(status, e); } };
  ds.onchange = loadParts; ds.onkeydown = (ev) => { if (ev.key === "Enter") loadParts(); };
  const load = el("button", { class: "btn primary", onclick: async () => {
    if (part.disabled) await loadParts(); if (part.disabled) return;
    const [config, split] = part.value.split("|"); load.disabled = true; status.replaceChildren(loadingHint(`lade ${amount.value} Zeilen von Hugging Face …`, false));
    try { mapping(await api("api/import/hf", { dataset: ds.value.trim(), config, split, count: +amount.value })); } catch (e) { status.replaceChildren(); errorBox(status, e); }
    load.disabled = false; } }, "Vorschau laden");
  const templates = el("div", { class: "import-templates" }, loadingHint("lädt Vorlagen …", false));
  api("api/import/hf/templates").then((j) => templates.replaceChildren(...j.templates.map((v) => el("button", { class: "import-template", onclick: async () => {
    ds.value = v.id; await loadParts(); const options = [...part.options].find((o) => o.value === v.config + "|" + v.split); if (options) part.value = options.value; } },
    el("b", {}, v.title), el("small", {}, v.info), el("code", {}, v.id))))).catch(() => templates.replaceChildren());
  openDialog("Hugging Face", "Öffentliche Datensätze direkt laden – z. B. bekannte Benchmarks.", '<span style="font-size:20px">🤗</span>',
    el("div", { class: "modelwin-section" }, el("b", {}, "Bekannte Benchmarks")), templates,
    el("div", { class: "modelwin-section" }, el("b", {}, "Oder einen beliebigen Datensatz")),
    el("div", { class: "import-row" }, field("Datensatz", ds), field("Teil", part), field("Anzahl", amount)),
    el("div", { class: "import-row" }, load), status);
}
function importKaggle() {
  const searchInput = el("input", { type: "search", placeholder: "Suchen – z. B. trivia, quiz, math … oder Kaggle-Link einfügen" });
  const header = el("div", { class: "kaggle-header" }), result = el("div", { class: "kaggle-result" }), status = el("div");
  const formatKb = (n) => n == null ? "" : n > 1e6 ? formatNumber(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
  const short = (n) => n == null ? "0" : n >= 1e6 ? formatNumber(n / 1e6) + " Mio." : n >= 1e3 ? formatNumber(n / 1e3) + " Tsd." : String(n);
  const isReference = (t) => /kaggle\.com\/datasets\//.test(t) || /^[\w.-]+\/[\w.-]+$/.test(t.trim());
  let run = 0, lastSearch = "";
  const searchRow = el("div", { class: "modelwin-search kaggle-search" }, el("span", { class: "kaggle-logo" }, "k"), searchInput);
  let datasetTitle = "";
  const loadFile = async (reference, fileName) => {
    status.replaceChildren(loadingHint(`lade ${fileName} und erkenne die Spalten …`, false));
    try { const j = await api("api/import/kaggle", { ref: reference, file: fileName }); j.kind === "sqlite" ? importSqlite(j) : mapping({ ...j.preview, title: datasetTitle }); }
    catch (e) { status.replaceChildren(); errorBox(status, e); } };
  const steps = (n) => el("div", { class: "kaggle-steps" }, ["Datensatz finden", "Datei wählen", "Spalten prüfen"].map((t, k) =>
    el("span", { class: k < n ? "ok" : k === n ? "on" : "" }, el("i", {}, k < n ? "✓" : String(k + 1)), t)));
  const showFiles = async (reference, caption) => {
    const n = ++run; status.replaceChildren(); searchRow.hidden = true; datasetTitle = caption || "";
    header.replaceChildren(steps(1));
    result.replaceChildren(loadingHint("lade Dateiliste …", false));
    try {
      const j = await api("api/import/kaggle/files", { ref: reference }); if (n !== run) return;
      const readable = j.files.filter((d) => d.readable), unsupported = j.files.length - readable.length;
      const testFile = readable.filter((d) => /test|eval|dev|valid/i.test(d.name)).sort((a, b) => (a.size || 0) - (b.size || 0))[0];
      const tip = testFile || [...readable].sort((a, b) => (a.size || 0) - (b.size || 0))[0];
      const row = (d) => el("button", { class: "import-file", onclick: () => loadFile(j.ref, d.name) },
        el("span", { html: ic("file") }), el("b", {}, d.name), el("small", {}, formatKb(d.size)));
      const datasetHeader = el("div", { class: "kaggle-ds" }, el("button", { class: "btn small", onclick: () => { searchRow.hidden = false; search(lastSearch); } }, "‹ Andere suchen"),
        el("div", {}, el("b", {}, caption || j.ref), el("small", {}, j.ref)));
      if (!readable.length) { result.replaceChildren(datasetHeader, el("div", { class: "box error" }, "Dieser Datensatz enthält keine Datei, die die App lesen kann (CSV, JSON, JSONL, Excel, SQLite).")); return; }
      const others = readable.filter((d) => d !== tip);
      result.replaceChildren(datasetHeader,
        el("div", { class: "kaggle-recommended" },
          el("div", { class: "kaggle-recommended-text" }, el("em", { class: "kaggle-tip" }, testFile ? "Empfohlen · Testteil" : "Empfohlen"),
            el("b", {}, tip.name), el("small", {}, `${formatKb(tip.size)} · ${testFile ? "der übliche Teil für Benchmarks" : "kleinste lesbare Datei"}`)),
          el("button", { class: "btn primary", onclick: () => loadFile(j.ref, tip.name) }, "Diese nehmen")),
        others.length ? el("details", { class: "kaggle-others" }, el("summary", {}, `Andere Dateien (${others.length})`),
          el("div", { class: "import-files" }, others.map(row)),
          el("div", { class: "small", style: "margin-top:6px" }, "„train“ ist Trainingsmaterial und meist deutlich größer.")) : "",
        unsupported ? el("div", { class: "small" }, `${unsupported} weitere Datei${unsupported === 1 ? "" : "en"} in einem nicht unterstützten Format ausgeblendet.`) : "");
      if (readable.length === 1) loadFile(j.ref, tip.name);
    } catch (e) { if (n === run) { result.replaceChildren(); errorBox(status, e); } }
  };
  const search = async (q) => {
    const n = ++run; lastSearch = q; status.replaceChildren();
    header.replaceChildren(steps(0), el("div", { class: "modelwin-section" }, el("b", {}, q ? `Ergebnisse für „${q}“` : "Empfohlen für Benchmarks"), q ? null : el("span", {}, "geprüft, laden ohne Anmeldung")));
    if (!q) { result.replaceChildren(loadingHint("lädt …", false));
      try { const v = await api("api/import/kaggle/templates"); if (n !== run) return;
        result.replaceChildren(el("div", { class: "import-templates" }, v.templates.map((t) => el("button", { class: "import-template", onclick: () => showFiles(t.ref, t.title) },
          el("b", {}, t.title), el("small", {}, t.info), el("code", { title: t.ref }, t.ref.split("/")[1]))))); } catch (e) { result.replaceChildren(); errorBox(status, e); }
      return; }
    result.replaceChildren(loadingHint("suche auf Kaggle …", false));
    try {
      const j = await api("api/import/kaggle/search", { q }); if (n !== run) return;
      if (!j.results.length) { result.replaceChildren(el("div", { class: "small", style: "padding:10px 2px" }, "Nichts gefunden – anderer Suchbegriff?")); return; }
      result.replaceChildren(el("div", { class: "kaggle-grid" }, j.results.map((t) => el("button", { class: "kaggle-card", onclick: () => showFiles(t.ref, t.title) },
        el("b", {}, t.title), t.subtitle ? el("small", {}, t.subtitle) : null,
        el("div", { class: "kaggle-meta" }, el("span", {}, formatKb(t.size)), el("span", {}, `${short(t.downloads)} Downloads`), el("span", {}, `${short(t.votes)} Stimmen`), t.license && t.license.length < 22 && t.license !== "Unknown" ? el("span", {}, t.license) : null,
          t.size > 30e6 ? el("span", { class: "kaggle-large" }, "sehr groß") : null),
        el("code", {}, t.ref)))));
    } catch (e) { if (n === run) { result.replaceChildren(); errorBox(status, e); } }
  };
  let debounce;
  searchInput.oninput = () => { clearTimeout(debounce); const t = searchInput.value.trim(); if (isReference(t)) return; debounce = setTimeout(() => search(t), 400); };
  searchInput.onkeydown = (ev) => { if (ev.key !== "Enter") return; clearTimeout(debounce); const t = searchInput.value.trim(); isReference(t) ? showFiles(t) : search(t); };
  searchInput.onpaste = () => setTimeout(() => { const t = searchInput.value.trim(); if (isReference(t)) showFiles(t); }, 0);
  openDialog("Kaggle", state.settings.kaggle_set ? "Öffentliche und eigene private Datensätze." : "Öffentliche Datensätze – ohne Anmeldung.", '<span class="kaggle-logo">k</span>',
    header, searchRow, result, status);
  searchInput.focus(); search("");
}
function importUrl() {
  const url = el("input", { type: "url", placeholder: "https://… (CSV, Excel, JSON, JSONL oder Google-Sheets-Freigabelink)" }), status = el("div");
  const load = el("button", { class: "btn primary", onclick: async () => {
    load.disabled = true; status.replaceChildren(loadingHint("lade …", false));
    try { mapping(await api("api/import/url", { url: url.value.trim() })); } catch (e) { status.replaceChildren(); errorBox(status, e); }
    load.disabled = false; } }, "Laden");
  url.onkeydown = (ev) => { if (ev.key === "Enter") load.click(); };
  openDialog("Link", "Tabelle aus dem Netz laden. Google Sheets: Freigabe „Jeder mit dem Link“ und den Link hier einfügen.", "datei",
    el("div", { class: "import-row" }, field("Adresse", url), load), status);
}
// database form: fields per kind (list from the server); credentials are never stored, only kind/server/database in the browser
const DB_FIELDS = { host: ["Server", "host.docker.internal oder Server"], port: ["Port", ""], database: ["Datenbank", "Datenbank"], user: ["Benutzer", "Benutzer"],
  password: ["Passwort", "Passwort"], ssl: ["Verschlüsselt (SSL/TLS)", ""], uri: ["Verbindungs-URI (optional)", "mongodb+srv://benutzer:passwort@cluster.example.net/datenbank"],
  url: ["Adresse", "http://host.docker.internal:9200"], account: ["Account-Kennung", "abc12345.eu-central-1"], token: ["Token", "Programmatic Access Token"],
  warehouse: ["Warehouse", "COMPUTE_WH"], schema: ["Schema", "PUBLIC"], role: ["Rolle (optional)", ""], collection: ["Collection", ""],
  query: ["SQL-Abfrage (nur SELECT)", "SELECT frage, antwort, thema FROM quiz"] };
const DB_SECRET_FIELDS = new Set(["password", "token", "uri"]);
async function importDatabase() {
  let kinds; try { kinds = (await api("api/import/db/kinds")).kinds; } catch (e) { toast(e.message); return; }
  let remembered = {}; try { remembered = JSON.parse(localStorage.getItem("mv-db") || "{}"); } catch {}
  const groups = [...new Set(kinds.map((a) => a.group))];
  const kind = el("select", {}, groups.map((g) => el("optgroup", { label: g }, kinds.filter((a) => a.group === g).map((a) => el("option", { value: a.id, selected: a.id === remembered.kind }, a.name)))));
  const fields = {}, form = el("div", { class: "db-form" }), hint = el("div"), status = el("div");
  const input = (k) => fields[k] ||= k === "ssl" ? el("input", { type: "checkbox" })
    : k === "query" ? el("textarea", { rows: 4, spellcheck: "false", style: "font-family:var(--mono);font-size:13px" })
    : el("input", { type: k === "port" ? "number" : DB_SECRET_FIELDS.has(k) ? "password" : "text", autocomplete: DB_SECRET_FIELDS.has(k) ? "new-password" : "off", spellcheck: "false" });
  const renderForm = () => {
    const a = kinds.find((x) => x.id === kind.value);
    hint.replaceChildren(...(a.hint ? [el("div", { class: "box", style: "font-size:13px" }, a.hint)] : []));
    const f = a.fields.map((k) => {
      const e = input(k), [label, placeholder] = DB_FIELDS[k];
      if (k === "ssl") { if (a.ssl && !e.dataset.touched) e.checked = true; e.onchange = () => e.dataset.touched = 1; return el("label", { class: "db-ssl" }, e, (a.labels || {})[k] || label); }
      e.placeholder = (a.placeholders || {})[k] ?? (k === "port" ? String(a.port || "") : placeholder);
      if (!e.value && !DB_SECRET_FIELDS.has(k) && remembered[a.id]?.[k]) e.value = remembered[a.id][k];
      return field((a.labels || {})[k] || label, e);
    });
    const wide = ["query", "uri"], full = f.filter((_, n) => wide.includes(a.fields[n])), rest = f.filter((_, n) => !wide.includes(a.fields[n]));
    const tableRows = []; for (let n = 0; n < rest.length; n += 3) tableRows.push(el("div", { class: "import-row" }, ...rest.slice(n, n + 3)));
    form.replaceChildren(...(a.fields.includes("uri") ? [full.shift()] : []), ...tableRows, ...full);
    load.hidden = a.family === "datei";   // file-based kinds (SQLite) are imported via the drop zone
  };
  const load = el("button", { class: "btn primary", onclick: async () => {
    const a = kinds.find((x) => x.id === kind.value), values = { kind: a.id };
    for (const k of a.fields) values[k] = k === "ssl" ? fields[k].checked : k === "port" ? (+fields[k].value || null) : fields[k].value;
    load.disabled = true; status.replaceChildren(loadingHint("frage die Datenbank ab …", false));
    try {
      const j = await api("api/import/db", values);
      remembered.kind = a.id; remembered[a.id] = Object.fromEntries(a.fields.filter((k) => !DB_SECRET_FIELDS.has(k) && k !== "ssl").map((k) => [k, values[k] ?? ""]));
      try { localStorage.setItem("mv-db", JSON.stringify(remembered)); } catch {}
      mapping(j);
    } catch (e) { status.replaceChildren(); errorBox(status, e); }
    load.disabled = false; } }, "Abfrage ausführen");
  kind.onchange = () => { status.replaceChildren(); renderForm(); };
  renderForm();
  openDialog("Datenbank", `${kinds.length} Arten · nur lesend, höchstens 5000 Zeilen. Passwörter und Tokens werden nicht gespeichert.`, "speicher",
    el("div", { class: "import-row" }, field("Art", kind)), hint, form, el("div", { class: "import-row" }, load), status);
}
function importSqlite(j) {
  const tab = el("select", {}, j.tables.map((t) => el("option", { value: t }, t))), query = el("textarea", { rows: 3, placeholder: "optional: SELECT … (statt ganzer Tabelle)" }), status = el("div");
  const load = el("button", { class: "btn primary", onclick: async () => {
    status.replaceChildren(loadingHint("lese …", false));
    try { mapping(await api("api/import/sqlite", { sqlite_id: j.sqlite_id, table: tab.value, query: query.value.trim() || null })); } catch (e) { status.replaceChildren(); errorBox(status, e); } } }, "Vorschau laden");
  openDialog("SQLite · " + j.name, `${j.tables.length} Tabelle${j.tables.length === 1 ? "" : "n"} gefunden. Die Datei wird nur gelesen.`, "speicher",
    el("div", { class: "import-row" }, field("Tabelle", tab)), field("SQL-Abfrage", query), el("div", { class: "import-row" }, load), status);
}
/* column mapping with preview */
function mapping(v, replace = null) {
  const columns = v.columns, suggested = v.suggestion || {};
  const choice = (value, required) => el("select", {}, required ? null : el("option", { value: "" }, "–"), columns.map((s) => el("option", { value: s, selected: s === value }, s)));
  const f = { question: choice(suggested.question, true), answer: choice(suggested.answer, true), options: choice(Array.isArray(suggested.options) ? "" : suggested.options), topic: choice(suggested.topic), context: choice(suggested.context), id: choice(suggested.id) };
  const optionColumns = Array.isArray(suggested.options) ? suggested.options : null;
  const safe = !!(suggested.question && suggested.answer);
  const nameInput = el("input", { type: "text", value: replace?.name || v.title || v.source.replace(/^Kaggle · /, "").replace(/\.[^.]+$/, "").replace(/_/g, " ").slice(0, 60) });
  // count: three buttons instead of a number field
  let amount = replace ? v.count : Math.min(v.count, 300);
  const stages = [...new Set([50, 300, v.count].filter((n) => n <= v.count))];
  const amountChoice = el("div", { class: "map-count" });
  const renderCount = () => amountChoice.replaceChildren(...stages.map((n) => el("button", { class: n === amount ? "on" : "", onclick: () => { amount = n; renderCount(); } },
    n === v.count && n > 300 ? `alle ${n.toLocaleString(locale())}` : String(n))));
  if (!stages.includes(amount)) stages.push(amount);
  renderCount();
  // readable summary + examples from the current mapping
  const optionsOf = (z) => {
    if (optionColumns && !f.options.value) return optionColumns.map((k) => [k, z[k]]).filter(([, t]) => t !== "" && t != null);
    const raw = f.options.value ? z[f.options.value] : null; if (!raw) return [];
    let l; try { l = JSON.parse(raw); } catch { l = String(raw).split(/\s*[|;\n]\s*/); }
    if (l && !Array.isArray(l) && Array.isArray(l.text)) l = l.text;
    return Array.isArray(l) ? l.map((t, k) => [String.fromCharCode(65 + k), typeof t === "object" ? (t.text ?? JSON.stringify(t)) : t]) : [];
  };
  const summary = el("div", { class: "map-summary" });
  const renderSummary = () => {
    const examples = v.rows.filter((z) => z[f.question.value]).slice(0, 2);
    const multipleChoice = examples.some((z) => optionsOf(z).length >= 2);
    const numberKind = !multipleChoice && examples.length && examples.every((z) => /-?\d[\d.,]*\s*$/.test(String(z[f.answer.value] ?? "")));
    const kind = multipleChoice ? `Multiple-Choice-Fragen (${optionsOf(examples[0]).map(([k]) => k).join("–").replace(/^(\w)–.*–(\w)$/, "$1–$2")})` : numberKind ? "Fragen mit Zahl als Antwort" : "Fragen mit Textantwort";
    summary.replaceChildren(
      el("div", { class: "map-title" }, el("span", { class: "map-ok", html: ic("check") }), el("div", {}, el("b", {}, `${v.count.toLocaleString(locale())} ${kind}`),
        el("small", {}, `Frage aus „${f.question.value}“ · Antwort aus „${f.answer.value}“${f.topic.value ? ` · Thema aus „${f.topic.value}“` : ""}`))),
      ...examples.map((z) => { const options = optionsOf(z), expected = String(z[f.answer.value] ?? "").trim();
        const correct = (k, t, n) => expected === k || expected.toLowerCase() === String(t).trim().toLowerCase() || expected === String(n);
        return el("div", { class: "map-example" }, el("p", {}, z[f.question.value]),
          options.length ? el("div", { class: "map-opts" }, options.map(([k, t], n) => el("span", { class: correct(k, t, n) ? "correct" : "" }, el("b", {}, k), String(t))))
            : el("div", { class: "map-expected" }, el("small", {}, "Soll"), expected.replace(/^[\s\S]*####\s*/, "") || "–")); }));
  };
  // table for the manual mapping
  const table = () => el("div", { class: "import-table" }, el("table", {}, el("tr", {}, columns.map((s) => {
    const role = Object.entries(f).find(([, e]) => e.value === s)?.[0] || (optionColumns && !f.options.value && optionColumns.includes(s) ? "options" : null);
    return el("th", { class: role ? "import-role " + role : "" }, s, role ? el("small", {}, { question: "Frage", answer: "Soll", options: "Optionen", topic: "Thema", context: "Kontext", id: "ID" }[role]) : null); })),
    v.rows.map((z) => el("tr", {}, columns.map((s) => el("td", {}, z[s] ?? ""))))));
  const preview = el("div", {}, table());
  const onMappingChange = () => { preview.replaceChildren(table()); if (f.question.value && f.answer.value) renderSummary(); };
  Object.values(f).forEach((e) => e.onchange = onMappingChange);
  if (safe) renderSummary();
  const status = el("div");
  const goButton = el("button", { class: "btn primary map-go", onclick: async () => {
    const z = Object.fromEntries(Object.entries(f).map(([k, e]) => [k, e.value || null]));
    if (optionColumns && !z.options) z.options = optionColumns;
    if (!z.question || !z.answer) { errorBox(status, new Error("Bitte Frage und Soll-Antwort auswählen.")); return; }
    goButton.disabled = true; status.replaceChildren(loadingHint("übernehme …", false));
    try {
      if (replace) await api("api/datasets/delete", { dataset: replace.id });
      const created = await api("api/import/apply", { import_id: v.import_id, name: nameInput.value, mapping: z, count: amount });
      $("#dialog").close(); selectNewDataset(created);
      dataTab.message = { ok: true, text: `„${created.name}“: ${created.tasks} Fragen (${scoringList(created)}).` };
      await loadDatasets(); showTab("tab-data");
    } catch (e) { status.replaceChildren(); errorBox(status, e); }
    goButton.disabled = false; } }, "Übernehmen");
  const manual = el("details", { class: "map-manual", open: !safe },
    el("summary", {}, safe ? "Spalten selbst zuordnen" : "Bitte Frage und Soll-Antwort auswählen"),
    el("div", { class: "map-fields" },
      el("div", { class: "import-row" }, field("Frage *", f.question), field("Soll-Antwort *", f.answer), field("Antwortmöglichkeiten", f.options)),
      optionColumns ? el("div", { class: "small" }, `Antwortmöglichkeiten sonst aus den Spalten ${optionColumns.join(", ")}.`) : "",
      el("div", { class: "import-row" }, field("Thema", f.topic), field("Kontext", f.context), field("ID", f.id)), preview));
  openDialog(safe ? "Fertig zum Übernehmen" : "Spalten zuordnen", v.source + (v.total > v.count ? ` · erste ${v.count.toLocaleString(locale())} von ${v.total.toLocaleString(locale())} Zeilen` : ""), "liste",
    safe ? summary : "", manual,
    el("div", { class: "map-footer" }, field("Name", nameInput), el("label", { class: "import-field", style: "flex:0 0 auto;min-width:0" }, el("span", {}, "Fragen im Test"), amountChoice), goButton), status);
}

/* ---------- Data ---------- */
const dataTab = { message: null, pending: {}, images: {}, raw: [] };   // pending: subject id → { tasks, reference, subjectName } until both files are there
// a freshly created dataset becomes the selected one
function selectNewDataset(d) { state.datasetId = d.id; localStorage.setItem("mv-dataset", d.id); delete state.taskCache[d.id]; }
const scoringList = (d) => (d.scorings || []).map((w) => SCORING_TEXT[w]).join(", ");
const readAsDataUrl = (file) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); });
const subjectOf = (j) => { const m = j.meta || {}; return { id: String(m.subject_id || m.subject || "fach").toLowerCase(), name: m.subject || m.subject_id || "Fach" }; };
async function acceptFiles(files) {
  dataTab.message = null;
  for (const f of files) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(f.name)) { dataTab.images[f.name] = await readAsDataUrl(f); continue; }
    const binary = /\.(xlsx|xlsm|db|sqlite3?)$/i.test(f.name);
    const text = binary ? null : await f.text();
    let j = null;
    if (/\.json$/i.test(f.name)) { try { j = JSON.parse(text); } catch { dataTab.message = { ok: false, text: `${f.name} ist kein gültiges JSON.` }; continue; } }
    if (j && !Array.isArray(j) && (Array.isArray(j.tasks) || Array.isArray(j.solutions))) {   // grading dataset (tasks + reference pair)
      const subject = subjectOf(j), w = (dataTab.pending[subject.id] ||= { subjectName: subject.name });
      if (Array.isArray(j.tasks)) { w.tasks = { name: f.name, content: j }; w.subjectName = subject.name; } else w.reference = { name: f.name, content: j };
    } else dataTab.raw.push({ name: f.name, text, file: binary ? f : null });   // generic tabular data
  }
  for (const d of dataTab.raw) {   // generic data: apply right away when the columns are clear, otherwise ask for the mapping
    dataTab.loading = true; renderData();
    try {
      const data = d.file ? await readAsDataUrl(d.file) : null;
      const j = await api("api/import/file", { name: d.name, ...(data ? { data } : { text: d.text }), images: Object.entries(dataTab.images).map(([name, image]) => ({ name, image })) });
      if (j.kind === "saved") {
        const created = j.dataset; selectNewDataset(created);
        dataTab.message = { ok: true, text: `„${created.name}“: ${created.tasks} Fragen erkannt (${scoringList(created)}).`, adjust: { preview: j.preview, ds: created } };
        dataTab.images = {}; await loadDatasets();
      } else if (j.kind === "sqlite") importSqlite(j);
      else mapping(j.preview);
    } catch (e) { dataTab.message = { ok: false, text: `${d.name}: ${e.message}` }; }
    dataTab.loading = false;
  }
  dataTab.raw = [];
  const complete = Object.entries(dataTab.pending).filter(([, w]) => w.tasks && w.reference);
  if (complete.length) {
    const subjects = complete.map(([, w]) => w.subjectName);
    let datasetName = subjects.join(" + "), n = 2;
    while (state.datasets.some((d) => d.name === datasetName)) datasetName = `${subjects.join(" + ")} (${n++})`;
    dataTab.loading = true; renderData();
    try {
      const images = Object.entries(dataTab.images).map(([name, image]) => ({ name, image }));
      const created = await api("api/datasets/upload", { name: datasetName, files: [...complete.flatMap(([, w]) => [w.tasks, w.reference]), ...images] });
      complete.forEach(([id]) => delete dataTab.pending[id]); dataTab.images = {};
      selectNewDataset(created);
      dataTab.message = { ok: true, text: `„${created.name}“ hinzugefügt: ${created.tasks} Aufgaben, ${created.answers} Antworten.` };
      await loadDatasets();
    } catch (e) { dataTab.message = { ok: false, text: e.message }; }
    dataTab.loading = false;
  }
  renderData();
}
async function renderData() {
  const visible = visibleDatasets(), ds = currentDataset();
  const input = el("input", { type: "file", accept: ".json,.jsonl,.csv,.tsv,.txt,.xlsx,.xlsm,.db,.sqlite,.sqlite3,application/json,text/csv,image/png,image/jpeg,image/webp,image/gif", multiple: true, hidden: true, onchange: () => { acceptFiles([...input.files]); input.value = ""; } });
  const zone = el("div", { class: "dropzone" + (dataTab.loading ? " loading" : ""), tabindex: 0, role: "button", onclick: () => input.click(), onkeydown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); input.click(); } } },
    dataTab.loading ? loadingHint("wird geprüft und hinzugefügt …") : [el("span", { class: "drop-ic", html: ic("upload") }), el("b", {}, "Dateien hierher ziehen oder klicken"),
      el("small", {}, "Fragen aus jedem Thema – oder Bewertungs-Datensätze (aufgaben.json + referenz.json)")], input);
  zone.ondragover = (ev) => { ev.preventDefault(); zone.classList.add("dragover"); };
  zone.ondragleave = () => zone.classList.remove("dragover");
  zone.ondrop = (ev) => { ev.preventDefault(); zone.classList.remove("dragover"); acceptFiles([...ev.dataTransfer.files]); };
  const pending = Object.entries(dataTab.pending);
  $("#data-side").replaceChildren(...[
    el("div", { class: "label" }, "Datensatz hinzufügen"), zone,
    el("div", { class: "import-sources" },
      el("button", { class: "import-source", onclick: importHuggingFace }, el("span", { style: "font-size:17px" }, "🤗"), "Hugging Face"),
      el("button", { class: "import-source", onclick: importKaggle }, el("span", { class: "kaggle-logo" }, "k"), "Kaggle"),
      el("button", { class: "import-source", onclick: importUrl, html: ic("file") + "Link" }),
      el("button", { class: "import-source", onclick: importDatabase, html: ic("chip") + "Datenbank" })),
    el("div", { class: "import-supported" },
      el("div", {}, el("small", {}, "Dateien"), SOURCES.files.map((q) => el("span", {}, q))),
      el("div", {}, el("small", {}, "Quellen"), SOURCES.extern.map((q) => el("span", {}, q)))),
    pending.length ? el("div", { class: "status-card warn" }, el("b", {}, "Noch nicht hochgeladen"),
      pending.map(([id, w]) => el("div", { class: "pending-row" }, el("span", { class: "subject" }, w.subjectName),
        el("span", { class: "file-tag " + (w.tasks ? "ok" : "missing") }, (w.tasks ? "✓ " : "fehlt: ") + "aufgaben.json"),
        el("span", { class: "file-tag " + (w.reference ? "ok" : "missing") }, (w.reference ? "✓ " : "fehlt: ") + "referenz.json"),
        el("button", { class: "remove", title: "verwerfen", html: ic("x"), onclick: () => { delete dataTab.pending[id]; renderData(); } }))),
      el("small", {}, "Pro Fach braucht es beide Dateien. Sobald die fehlende da ist, wird automatisch hochgeladen."),
      el("button", { class: "btn primary", style: "align-self:flex-start", html: ic("upload") + "Fehlende Datei auswählen", onclick: () => input.click() })) : null,
    dataTab.message ? (dataTab.message.ok
      ? el("div", { class: "status-card ok" }, el("b", {}, "Hochgeladen"), el("span", {}, dataTab.message.text),
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" },
            el("button", { class: "btn primary", onclick: () => { dataTab.message = null; showTab("tab-benchmark"); } }, "Jetzt Modelle vergleichen"),
            dataTab.message.adjust ? el("button", { class: "cs-link", onclick: () => mapping(dataTab.message.adjust.preview, dataTab.message.adjust.ds) }, "Spalten anpassen") : null))
      : el("div", { class: "status-card error" }, el("b", {}, "Nicht hochgeladen"), el("span", {}, dataTab.message.text))) : null,
    state.settings.show_demo ? null : el("button", { class: "pick-add", style: "width:100%;margin-top:8px", onclick: () => setDemo(true) }, el("span", {}, "+"), "Demo-Datensatz laden"),
    el("div", { class: "label" }, "Datensätze"),
    visible.length ? el("div", { class: "ds-karten", style: "grid-template-columns:1fr" }, visible.map((d) => el("div", { class: "ds-card" + (d.id === state.datasetId ? " on" : ""), onclick: async () => { state.datasetId = d.id; localStorage.setItem("mv-dataset", d.id); await loadDatasets(); renderData(); } },
      el("div", { style: "display:flex;align-items:center;gap:8px" }, el("b", {}, d.name), graderBadge(d), d.own ? el("button", { class: "ds-remove", title: "Datensatz entfernen", "aria-label": "Datensatz entfernen", html: ic("trash"),
        onclick: (ev) => { ev.stopPropagation(); removeDataset(d); } })
        : [el("span", { class: "pill", style: "margin-left:auto" }, "mitgeliefert"),
           el("button", { class: "ds-remove", style: "margin-left:4px", title: "Demo-Datensatz entfernen (lässt sich jederzeit wieder laden)", "aria-label": "Demo-Datensatz entfernen", html: ic("trash"),
             onclick: async (ev) => { ev.stopPropagation(); if (await ask("Demo-Datensatz entfernen? Du kannst ihn unter „Datensatz hinzufügen“ jederzeit wieder laden.", { title: "Demo-Datensatz entfernen?", okText: "Entfernen", danger: true })) setDemo(false); } })]),
      el("small", {}, d.error ? "Fehler: " + d.error : isQuestionDataset(d) ? `${d.tasks} Fragen` + (d.subjects.length > 3 ? ` · ${d.subjects.length} Themen` : d.subjects.length ? " · " + d.subjects.join(", ") : "") : `Bewerten · ${d.subjects.join(", ")} · ${d.tasks} Aufgaben · ${d.answers} Antworten`)))) : el("p", { class: "small" }, "Noch keiner – zieh oben deine Dateien hinein.")
  ].filter(Boolean));
  const right = $("#data-main");
  if (!ds) {
    const w = Object.values(dataTab.pending);
    right.replaceChildren(w.length
      ? el("div", { class: "empty-state" }, el("b", {}, "Fast fertig"), `Für ${w.map((x) => x.subjectName).join(", ")} fehlt noch ${w.map((x) => !x.tasks ? "aufgaben.json" : "referenz.json").join(" bzw. ")}. Leg sie links nach – dann wird automatisch hochgeladen.`)
      : el("div", { class: "empty-state" }, el("b", {}, "Noch kein eigener Datensatz"), "Links eine Datei hineinziehen oder aus Hugging Face, Kaggle, Link oder Datenbank laden – oder links den Demo-Datensatz laden."));
    return;
  }
  right.replaceChildren(loadingHint("lädt …"));
  let list; try { list = await loadTasks(ds.id); } catch (e) { right.replaceChildren(el("div", { class: "box error" }, e.message)); return; }
  renderEntries(ds, list);
}

// row header of a question: first line as title (when it looks like a heading), below it an excerpt with formulas
const md = (t) => el("div", { class: "md" }, ...markdownToDom(t));
function entriesText(question) {
  const rows = String(question || "").replace(/\r/g, "").split("\n").map((z) => z.trim()).filter(Boolean);
  const header = rows.length > 1 && rows[0].length <= 90 && !/[$?]/.test(rows[0]) ? rows.shift().replace(/^#+\s*|\*\*/g, "") : null;
  const rest = rows.join(" ").replace(/\*\*|__/g, "");
  const short = (t) => { let k = t.slice(0, 400); if ((k.match(/\$/g) || []).length % 2) k = k.slice(0, k.lastIndexOf("$")); return k; };   // never cut in the middle of a formula
  return [el("div", { class: "entries-text" }, el("b", { class: "entries-title" }, ...(header ? [header] : withFormulas(short(rest)))),
    header && rest ? el("span", { class: "entries-snippet" }, ...withFormulas(short(rest))) : "")];
}
/* entries of a dataset: list with multi-select (checkboxes, shift range, all), search, delete with undo */
const entries = { ds: null, ids: new Set(), last: null, filter: "", visibleCount: 150 };
function renderEntries(ds, list) {
  const right = $("#data-main"), questions = isQuestionDataset(ds), editable = !!ds.own;
  if (entries.ds !== ds.id) Object.assign(entries, { ds: ds.id, ids: new Set(), last: null, filter: "", visibleCount: 150 });
  const allIds = new Set(list.map((x) => String(x.id)));
  entries.ids.forEach((id) => { if (!allIds.has(id)) entries.ids.delete(id); });
  const text = (x) => (questions ? [x.id, x.question, x.answer, x.topic] : [x.id, x.topic, x.subject, x.task]).join(" ").toLowerCase();
  const filtered = () => entries.filter ? list.filter((x) => text(x).includes(entries.filter.toLowerCase())) : list;
  const unitText = (n) => questions ? (n === 1 ? "Frage" : "Fragen") : (n === 1 ? "Aufgabe" : "Aufgaben");

  const header = el("div", { class: "entries-header" }, el("h2", {}, ds.name),
    el("span", { class: "small" }, questions ? `${list.length} Fragen` : `${list.length} Aufgaben · ${ds.answers} Antworten`),
    editable ? el("button", { class: "btn small ds-delete", html: ic("trash") + "Datensatz entfernen", onclick: () => removeDataset(ds) }) : "");
  const all = el("input", { type: "checkbox", class: "entries-cb", title: "Alle (gefilterten) auswählen" });
  const search = el("input", { type: "search", class: "entries-search", placeholder: `${questions ? "Fragen" : "Aufgaben"} durchsuchen …`, value: entries.filter });
  const info = el("div", { class: "entries-info" }), listElement = el("div", { class: "entries-list" });

  const bar = () => {
    const v = filtered(), chosen = v.filter((x) => entries.ids.has(String(x.id))).length;
    all.checked = v.length > 0 && chosen === v.length; all.indeterminate = chosen > 0 && chosen < v.length;
    const n = entries.ids.size;
    info.replaceChildren(...(n ? [el("b", {}, `${n} ausgewählt`),
        el("button", { class: "btn small entries-delete", html: ic("trash") + "Löschen", onclick: deleteSelected }),
        el("button", { class: "cs-link", onclick: () => { entries.ids.clear(); entries.last = null; renderList(); } }, "Auswahl aufheben")]
      : [el("span", { class: "small" }, entries.filter ? `${v.length} von ${list.length} ${unitText(list.length)}` : editable ? "Einträge auswählen, um sie zu löschen" : "Mitgelieferte Daten – nur ansehen")]));
    barElement.classList.toggle("active", n > 0);
  };
  const select = (id, on, shift) => {
    const v = filtered().map((x) => String(x.id));
    if (shift && entries.last != null && v.includes(entries.last)) {
      const [a, b] = [v.indexOf(entries.last), v.indexOf(id)].sort((x, y) => x - y);
      v.slice(a, b + 1).forEach((k) => on ? entries.ids.add(k) : entries.ids.delete(k));
    } else on ? entries.ids.add(id) : entries.ids.delete(id);
    entries.last = id;
    listElement.querySelectorAll(".entries-row").forEach((z) => { const k = z.dataset.id, cb = z.querySelector(".entries-cb"); cb.checked = entries.ids.has(k); z.classList.toggle("selected", cb.checked); });
    bar();
  };
  const row = (x) => {
    const id = String(x.id), cb = el("input", { type: "checkbox", class: "entries-cb", checked: entries.ids.has(id), "aria-label": `${id} auswählen` });
    cb.onclick = (ev) => { ev.stopPropagation(); select(id, cb.checked, ev.shiftKey); };
    const headerRow = questions
      ? [el("span", { class: "id" }, id), ...entriesText(x.question), x.topic ? el("span", { class: "entries-chip", title: x.topic }, x.topic) : "", el("span", { class: "small" }, SCORING_TEXT[x.scoring])]
      : [el("span", { class: "id" }, id), el("b", { class: "entries-title" }, x.topic || x.subject), el("span", { class: "small entries-right" }, `${x.subject} · ${x.max_points} P. · ${x.answers.length} Antworten`)];
    const content = questions
      ? [x.context ? el("div", { class: "field-block" }, el("b", {}, "Kontext"), md(x.context)) : "",
         el("div", { class: "field-block" }, el("b", {}, "Frage"), md(x.question), x.options ? el("div", { style: "margin-top:6px" }, x.options.map((o, i) => el("div", {}, "ABCDEFGH"[i] + ") ", ...withFormulas(String(o))))) : "", imagesOf(ds.id, x)),
         el("div", { class: "field-block" }, el("b", {}, "Soll-Antwort · " + SCORING_TEXT[x.scoring]), md(x.answer))]
      : [el("div", { class: "field-block" }, el("b", {}, "Aufgabe"), md(x.task), imagesOf(ds.id, x)), x.hint ? el("div", { class: "field-block" }, el("b", {}, "Hinweis"), md(x.hint)) : "",
         el("details", {}, el("summary", { class: "small" }, "Musterlösung und Raster"), el("div", { class: "field-block", style: "margin-top:6px" }, el("b", {}, "Musterlösung"), md(x.model_solution)), el("div", { class: "field-block", style: "margin-top:6px" }, el("b", {}, "Raster"), x.rubric)),
         ...x.answers.map((a) => el("div", { class: "field-block" }, el("b", {}, `${a.id} · Referenz: Note ${a.reference.grade} (${a.reference.points} P.)` + (a.trap ? " · Falle" : "")), md(a.answer),
           a.reference.feedback ? el("div", { class: "small", style: "margin-top:4px" }, a.reference.feedback) : ""))];
    return el("details", { class: "task-card entries-row" + (entries.ids.has(id) ? " selected" : ""), "data-id": id },
      el("summary", {}, editable ? cb : "", ...headerRow), el("div", { class: "content" }, ...content));
  };
  const renderList = () => {
    const v = filtered();
    listElement.replaceChildren(...(v.length ? v.slice(0, entries.visibleCount).map(row) : [el("div", { class: "small", style: "padding:14px 4px" }, "Keine Treffer.")]),
      v.length > entries.visibleCount ? el("button", { class: "btn entries-more", onclick: () => { entries.visibleCount += 300; renderList(); } }, `Weitere anzeigen (${v.length - entries.visibleCount} übrig)`) : "");
    bar();
  };
  all.onclick = () => { const v = filtered(); v.forEach((x) => all.checked ? entries.ids.add(String(x.id)) : entries.ids.delete(String(x.id))); entries.last = null; renderList(); };
  let debounce; search.oninput = () => { clearTimeout(debounce); debounce = setTimeout(() => { entries.filter = search.value.trim(); entries.visibleCount = 150; renderList(); }, 150); };

  async function deleteSelected() {
    const ids = [...entries.ids], n = ids.length;
    if (n >= list.length) { removeDataset(ds); return; }
    try {
      const j = await api("api/datasets/entries/delete", { dataset: ds.id, ids });
      entries.ids.clear(); entries.last = null; delete state.taskCache[ds.id];
      await loadDatasets(); renderData();
      toast(`${j.deleted} ${unitText(j.deleted)} gelöscht`, "Rückgängig", async () => {
        await api("api/datasets/entries/restore", { dataset: ds.id, token: j.token });
        delete state.taskCache[ds.id]; entries.ids = new Set(ids); await loadDatasets(); renderData();
        toast(`${n} ${unitText(n)} wiederhergestellt`);
      });
    } catch (e) { toast(e.message); }
  }
  const barElement = el("div", { class: "entries-toolbar" }, editable ? all : "", search, info);
  document.onkeydown = (ev) => {   // Ctrl/Cmd+A selects all visible, Delete removes, Esc clears – only in the data tab without an open dialog or focused field
    if (state.tab !== "tab-data" || $("#dialog").open || !editable || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "a") { ev.preventDefault(); filtered().forEach((x) => entries.ids.add(String(x.id))); renderList(); }
    else if ((ev.key === "Delete" || ev.key === "Backspace") && entries.ids.size) { ev.preventDefault(); deleteSelected(); }
    else if (ev.key === "Escape" && entries.ids.size) { entries.ids.clear(); renderList(); }
  };
  right.replaceChildren(header, barElement, listElement);
  renderList();
}

/* small message at the bottom with an optional action (e.g. undo) */
function toast(text, action, fn, ms = 8000) {
  document.querySelector(".toast")?.remove();
  const t = el("div", { class: "toast", role: "status" }, el("span", {}, text),
    action ? el("button", { onclick: async () => { t.remove(); try { await fn(); } catch (e) { toast(e.message); } } }, action) : "",
    el("button", { class: "toast-close", title: "Schließen", html: ic("x"), onclick: () => t.remove() }));
  document.body.append(t); setTimeout(() => t.remove(), ms);
}
