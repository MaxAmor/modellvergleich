"use strict";
// Downloads (header button + panel), models tab and the manage-models dialog.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Downloads (continue on the server, even when dialogs are closed) ---------- */
const downloads = { list: [], listeners: new Set(), lastStatus: {} };
const formatGb = (b) => formatNumber(b / 1e9);
// the server keeps download status codes German (wartet/laeuft/fertig/fehler/abgebrochen); the UI works with English codes
const DOWNLOAD_STATUS = { wartet: "waiting", laeuft: "running", fertig: "done", fehler: "error", abgebrochen: "cancelled" };
const fromServerDownload = (d) => ({ ...d, status: DOWNLOAD_STATUS[d.status] || d.status });
const isActiveDownload = (d) => d && (d.status === "running" || d.status === "waiting");
function downloadText(d) {
  if (d.status === "waiting") return "wartet auf einen freien Platz …";
  if (d.status === "done") return "✓ installiert";
  if (d.status === "error") return "Fehler: " + (d.error || "unbekannt");
  if (d.status === "cancelled") return "abgebrochen";
  if (d.step && (d.step.startsWith("Verbindung unterbrochen") || d.step.startsWith("Download hängt"))) return d.step;
  if (!d.total) return d.step ? "bereitet vor …" : "startet …";
  const rest = d.seconds_left ? ` · noch ${d.seconds_left >= 90 ? Math.round(d.seconds_left / 60) + " min" : d.seconds_left + " s"}` : "";
  return `${Math.round(d.fraction * 100)} % · ${formatGb(d.completed)} von ${formatGb(d.total)} GB` + (d.speed ? ` · ${formatNumber(d.speed / 1e6)} MB/s` : "") + rest;
}
const downloadFor = (modelName, repo) => downloads.list.find((x) => x.model === modelName || (repo && x.model.toLowerCase().startsWith(`hf.co/${repo}:`.toLowerCase())));
// Ollama library models go through /api/setup/pull, Hugging Face GGUF repos ("hf.co/<repo>:<quant>") through /api/hf/download
const requestDownload = (model, title) => model.startsWith("hf.co/")
  ? api("api/hf/download", { repo: model.slice(6).split(":")[0], quant: model.split(":")[1] || "", title })
  : api("api/setup/pull", { model, title });
async function startDownload(r, quant) {   // r: {base, id, title}
  const j = fromServerDownload(await requestDownload(r.base ? r.id : `hf.co/${r.id}:${quant}`, r.title || r.id));
  downloads.list = [j, ...downloads.list.filter((x) => x.model !== j.model)]; renderDownloads(); scheduleDownloads(400);
  return j;
}
let downloadTimer = null;
function scheduleDownloads(ms) { clearTimeout(downloadTimer); downloadTimer = setTimeout(refreshDownloads, ms); }
async function refreshDownloads() {
  try { downloads.list = (await api("api/downloads")).downloads.map(fromServerDownload); } catch {}
  let newlyDone = false;
  for (const d of downloads.list) {
    if (d.status === "done" && downloads.lastStatus[d.model] && downloads.lastStatus[d.model] !== "done") { newlyDone = true; toast(`${d.title} ist installiert`); }
    downloads.lastStatus[d.model] = d.status;
  }
  if (newlyDone) { await loadStatus(); render(); }
  renderDownloads();
  scheduleDownloads(downloads.list.some(isActiveDownload) ? 1000 : 5000);
}
function renderDownloads() {
  const active = downloads.list.filter(isActiveDownload), all = downloads.list;
  $("#dl-wrap").hidden = !all.length;
  const total = active.reduce((a, d) => a + (d.total || 0), 0), done = active.reduce((a, d) => a + (d.completed || 0), 0);
  $("#dl-ring").style.setProperty("--p", active.length ? (total ? done / total : 0) * 360 + "deg" : "360deg");
  $("#dl-button").classList.toggle("active", active.length > 0);
  $("#dl-count").hidden = !active.length; $("#dl-count").textContent = active.length;
  $("#dl-button").title = active.length ? `${active.length} Download${active.length === 1 ? "" : "s"} – ${downloadText(active[0])}` : "Downloads";
  if (!$("#dl-panel").hidden) downloadPanel();
  downloads.listeners.forEach((f) => f());
  if (state.tab === "tab-models") renderDownloadsTab();
}
function downloadRow(d, compact) {
  const active = isActiveDownload(d);
  return el("div", { class: "dl-row " + d.status },
    avatar(d.title, color(d.model), logoOrg(d.model, d.title)),
    el("div", { class: "dl-info" }, el("b", { title: d.model }, d.title), el("small", { title: d.detail || "" }, downloadText(d)),
      active ? el("div", { class: "progress-bar" + (d.status === "waiting" ? " waiting" : "") }, el("i", { style: `width:${Math.round(d.fraction * 100)}%` })) : ""),
    active ? el("button", { class: "dl-x", title: "Abbrechen", html: ic("x"), onclick: async () => { await api("api/downloads/cancel", { model: d.model }); scheduleDownloads(200); } })
      : d.status === "error" || d.status === "cancelled"
        ? el("button", { class: "cs-link", onclick: async () => { await requestDownload(d.model, d.title); scheduleDownloads(200); } }, "Erneut")
        : compact ? el("button", { class: "dl-x", title: "Aus der Liste nehmen", html: ic("x"), onclick: async () => { await api("api/downloads/remove", { model: d.model }); scheduleDownloads(100); } }) : "");
}
function downloadPanel() {
  const active = downloads.list.filter(isActiveDownload);
  $("#dl-panel").replaceChildren(el("div", { class: "dl-header" }, el("b", {}, "Downloads"),
      el("span", { class: "small" }, active.length ? `${active.length} aktiv · laufen weiter, auch wenn du Fenster schließt` : "alle fertig")),
    ...downloads.list.map((d) => downloadRow(d, true)));
}
$("#dl-button").onclick = (ev) => { ev.stopPropagation(); const p = $("#dl-panel"); p.hidden = !p.hidden; if (!p.hidden) downloadPanel(); };
document.addEventListener("click", (ev) => { if (!$("#dl-wrap").contains(ev.target)) $("#dl-panel").hidden = true; });
function renderDownloadsTab() {
  const box = $("#models-downloads"); if (!box) return;
  const list = downloads.list.filter((d) => d.status !== "done");
  box.hidden = !list.length;
  if (list.length) box.replaceChildren(el("div", { class: "models-dl-header" }, el("b", {}, "Wird heruntergeladen"), el("span", { class: "small" }, "läuft im Hintergrund weiter")), ...list.map((d) => downloadRow(d, false)));
}

/* ---------- Models tab: all installed models ---------- */
// bits per weight from the quantization: Q4_K_M → 4, Q8_0 → 8, IQ3_XS → 3, F16/BF16 → 16, MXFP4 → 4
const quantBits = (q) => { if (!q || q === "unknown") return null; const m = q.match(/^(?:I?Q|TQ)(\d)/i) || q.match(/^B?F(\d+)/i) || q.match(/FP(\d+)/i); return m ? +m[1] : null; };
const modelsTab = { search: null };
function filterModels() {   // search only from 6 models on; filters by name, tag, size, quantization
  const rows = [...$("#models-list").querySelectorAll(".models-row:not(.models-title)")];
  modelsTab.search.hidden = rows.length < 6 && !modelsTab.search.value;
  const w = modelsTab.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let visible = 0;
  rows.forEach((z) => { z.hidden = !w.every((x) => z.dataset.search.includes(x)); if (!z.hidden) visible++; });
  $("#models-list").querySelector(".models-no-match")?.remove();
  if (!visible && rows.length) $("#models-list").append(el("div", { class: "empty-state models-no-match" }, `Kein Modell passt zu „${modelsTab.search.value}“.`));
  $("#models-header .btn.primary").style.marginLeft = modelsTab.search.hidden ? "auto" : "";
}
async function renderModelsTab() {
  renderDownloadsTab();
  if (!modelsTab.search) modelsTab.search = el("input", { type: "search", class: "models-search", placeholder: "Modelle durchsuchen …", "aria-label": "Modelle durchsuchen", oninput: filterModels });
  $("#models-header").replaceChildren(el("div", {}, el("h2", { style: "margin:0;font-size:20px" }, "Deine Modelle"), el("span", { class: "small" }, state.status.ok ? "installiert in Ollama" : "Ollama nicht verbunden")),
    modelsTab.search, el("button", { class: "btn primary", style: modelsTab.search.hidden ? "margin-left:auto" : "", onclick: openModelWindow }, "+ Modell hinzufügen"));
  if (!$("#models-list").childElementCount) $("#models-list").replaceChildren(loadingHint("lädt Modelle …"));
  let list; try { list = (await api("api/models")).models; } catch (e) { $("#models-list").replaceChildren(el("div", { class: "box error" }, e.message)); return; }
  if (!list.length) { $("#models-list").replaceChildren(el("div", { class: "empty-state", style: "grid-column:1/-1" }, el("b", {}, "Noch keine Modelle"), "Füge dein erstes Modell hinzu – Empfehlungen passend zu deiner Grafikkarte.",
    el("div", { style: "margin-top:14px" }, el("button", { class: "btn primary", onclick: openModelWindow }, "+ Modell hinzufügen")))); return; }
  const header = el("div", { class: "models-row models-title" }, ["Modell", "Größe", "Kontext", "Kann", "Format", ""].map((t) => el("span", {}, t)));
  const ollamaHintEl = ollamaHint(list.map((m) => m.tag), true, true); if (ollamaHintEl) ollamaHintEl.style.gridColumn = "1/-1";
  $("#models-list").replaceChildren(...(ollamaHintEl ? [ollamaHintEl] : []), header, ...list.map((m) => {
    const caps = m.capabilities || [], loaded = m.loaded, bits = quantBits(m.quantization);
    const action = (icon, caption, fn, extraClass = "") => el("button", { class: "models-action " + extraClass, title: caption, "aria-label": caption, html: ic(icon), onclick: fn });
    return el("div", { class: "models-row", "data-search": [modelName(m.tag), m.tag, m.parameters, m.quantization].filter(Boolean).join(" ").toLowerCase() },
      el("div", { class: "models-model" }, modelAvatar(m.tag),
        el("div", { class: "modelwin-name" }, el("b", {}, modelName(m.tag)),
          loaded ? el("small", { class: "models-active" }, el("i"), "aktiv · " + (loaded.vram_gb ? `${formatNumber(loaded.vram_gb)} GB GPU` : `${formatNumber(loaded.total_gb)} GB CPU`)) : el("small", {}, m.tag),
          modelHints(m))),
      el("div", { class: "models-num" }, el("b", {}, m.file_gb ? formatNumber(m.file_gb) + " GB" : "–"), el("small", {}, m.parameters ? m.parameters.replace(/B$/, " Mrd. Parameter") : "")),
      el("div", { class: "models-num" }, el("b", {}, m.context ? Math.round(m.context / 1024) + "k" : "–"), el("small", {}, "Token")),
      el("div", { class: "models-caps" }, CAPABILITIES.map(([k, icon, caption]) => el("span", { class: caps.includes(k) ? "on" : "", title: (caps.includes(k) ? "" : "nicht: ") + caption, html: ic(icon) }))),
      el("div", { class: "models-num", title: "Quantisierung: wie stark die Gewichte komprimiert sind – weniger Bit = kleiner und schneller, aber ungenauer" },
        el("b", {}, bits ? bits + " Bit" : (m.quantization !== "unknown" && m.quantization) || "–"),
        el("small", {}, [bits ? m.quantization : null, m.architecture, m.layers ? m.layers + " Schichten" : null,
          m.experts ? `MoE ${m.experts_active || "?"}/${m.experts}` : null].filter(Boolean).join(" · "))),
      el("div", { class: "models-actions" },
        action("chat", "Im Chat testen", () => { chat.mode = "single"; chat.model = m.tag; localStorage.setItem("mv-chat-model", m.tag); showTab("tab-chat"); }),
        action("trophy", "Im Benchmark auswählen", () => { bench.selected.add(m.tag); localStorage.setItem("mv-models", JSON.stringify([...bench.selected])); showTab("tab-benchmark"); }),
        state.settings.manage_models ? action("trash", "Löschen", async () => {
          if (!await ask(`${modelName(m.tag)} löschen? Die Modelldatei wird aus Ollama entfernt.`, { title: "Modell löschen?", okText: "Löschen", danger: true })) return;
          try { await api("api/models/delete", { model: m.tag }); await loadStatus(); renderModelsTab(); } catch (err) { notice(err.message, "Löschen fehlgeschlagen"); } }, "remove") : null));
  }));  filterModels();
}

/* ---------- Manage models (dialog) ---------- */
const BASE_MODEL_INFO = [["qwen3.5:2b", "Alibaba", "Kleinstes Basismodell, liest Bilder.", 4], ["gemma4:e4b", "Google", "Stark bei wenig Speicher, liest Bilder.", 6],
  ["qwen3.5:9b", "Alibaba", "Mittelklasse, liest Bilder.", 8], ["qwen3:14b", "Alibaba", "Größtes Basismodell, nur Text.", 12]];
const modelWindow = { suggestions: null, search: "", results: null, sort: "popular" };
// Hugging Face sort values the server expects (they stay German)
const HF_SORT_PARAM = { popular: "beliebt", trending: "trend", newest: "neu" };
const MODEL_SORTS = [["popular", "Beliebt", "Beliebteste Modelle"], ["trending", "Im Trend", "Gerade im Trend auf Hugging Face"], ["newest", "Neueste", "Neueste Modelle"]];
// release date, outdated, duplicate – so nobody accidentally compares old or identical models
/* models Ollama cannot load – with the reason and, when an update helps, how to update Ollama */
const LOAD_ERROR_TEXT = { needs_update: "braucht ein neueres Ollama", not_chat: "kein Chat-Modell – nicht auswählbar", not_loadable: "kein Sprachmodell – lässt sich nicht laden", missing: "nicht mehr installiert" };
const LOAD_ERROR_SHORT = { needs_update: "Ollama-Update nötig", not_chat: "kein Chat-Modell", not_loadable: "lädt nicht", missing: "fehlt" };
const MODEL_WARNING_TEXT = { superseded: "veraltet", duplicate: "doppelt", outdated: "alt" };
const loadErrorOf = (tag) => (state.status.load_error || {})[tag] || null;
function ollamaHint(tags, isOpen = true, updateNote = false) {   // updateNote: also a calm note when merely a newer Ollama exists (Models tab)
  const loadErrors = Object.entries(state.status.load_error || {}).filter(([t]) => !tags || tags.includes(t));
  const needsUpdate = loadErrors.filter(([, x]) => x.kind === "needs_update"), o = state.status.ollama || {};
  const command = (caption, text) => el("div", {}, el("small", {}, caption), el("code", {}, text));
  const howTo = (open) => el("details", { open }, el("summary", {}, "So aktualisierst du Ollama"),
    el("div", { class: "ollama-command" }, o.bundled
      ? [command("Im Ordner der App (mitgeliefertes Ollama):", "docker compose pull ollama && docker compose up -d ollama")]
      : [command("Linux (auf dem Rechner, auf dem Ollama läuft):", "curl -fsSL https://ollama.com/install.sh | sh"),
         command("Ollama im Docker-Container:", "docker pull ollama/ollama  # danach den Container neu erstellen"),
         el("small", {}, "Windows und macOS: Ollama-App → „Restart to update“ oder neu laden von ollama.com/download"),
         el("small", {}, "Läuft Ollama auf einem anderen Rechner im Netz, dort aktualisieren – die App selbst hat aus Sicherheitsgründen keinen Zugriff darauf.")]));
  if (!needsUpdate.length) {   // no model needs it: a calm note, dismissable per version
    if (!updateNote || !o.update || !o.latest) return null;
    let dismissed = null; try { dismissed = localStorage.getItem("mv-ollama-update-dismissed"); } catch {}
    if (dismissed === o.latest) return null;
    const box = el("div", { class: "box info ollama-hint" },
      el("b", {}, `Ollama ${o.latest} ist verfügbar`), ` – installiert ist ${o.version || "?"}. Neue Modelle brauchen oft die neueste Version.`,
      howTo(false),
      el("button", { class: "btn small", onclick: () => { try { localStorage.setItem("mv-ollama-update-dismissed", o.latest); } catch {} box.remove(); } }, "Ausblenden"));
    return box;
  }
  const button = el("button", { class: "btn small", title: "Nach dem Update: Modelle erneut laden lassen", onclick: async () => {
    button.disabled = true; button.textContent = "prüft …";
    for (const [t] of needsUpdate) await api("api/models/probe", { model: t }).catch(() => {});
    await loadStatus(); render(); } }, "Erneut prüfen");
  return el("div", { class: "box warn ollama-hint" },
    el("b", {}, needsUpdate.length === 1 ? `${modelName(needsUpdate[0][0])} braucht ein neueres Ollama.` : `${needsUpdate.length} Modelle brauchen ein neueres Ollama.`), " ",
    `Installiert ist Version ${o.version || "?"}` + (o.latest && o.update ? `, die neueste ist ${o.latest}.` : ".") +
    ` Die Architektur ${[...new Set(needsUpdate.map(([, x]) => x.architecture).filter(Boolean))].map((a) => "„" + a + "“").join(", ") || ""} kennt diese Version noch nicht. Nach dem Update prüft die App die Modelle selbst neu.`,
    howTo(isOpen),
    state.benchmark?.job?.running ? "" : button);
}
const modelHints = (m) => {
  const chips = [];
  const loadError = m.load_error || loadErrorOf(m.tag);
  if (loadError) chips.push(el("span", { class: "models-warn load-error", title: loadError.reason }, LOAD_ERROR_SHORT[loadError.kind] || "lädt nicht"));
  if (m.date) { const [year, month] = m.date.split("-"); chips.push(el("span", { class: "modelwin-date" + (m.outdated ? " old" : ""), title: "Erschienen bzw. auf Hugging Face seit " + m.date },
    (month ? MONTHS[+month - 1] + " " : "") + year)); }
  if (m.successor) chips.push(el("span", { class: "models-warn", title: "Eine neuere Generation derselben Familie ist installiert – für aktuelle Vergleiche lieber die nehmen." }, "veraltet · " + modelName(m.successor) + " ist neuer"));
  else if (m.outdated) chips.push(el("span", { class: "models-warn", title: "Über zwei Jahre alt – neuere Modelle sind meist deutlich besser." }, "über 2 Jahre alt"));
  if (m.duplicates?.length) chips.push(el("span", { class: "models-warn", title: "Dasselbe Modell ist mehrfach installiert: " + m.duplicates.join(", ") }, "doppelt · auch als " + modelName(m.duplicates[0])));
  return chips.length ? el("div", { class: "modelwin-meta models-hints" }, chips) : null;
};
const modelAvatar = (tag, extraClass = "") => withLogo(el("span", { class: "modelwin-av " + extraClass, style: `--farbe:${color(tag)}` }, modelName(tag).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase()), logoOrg(tag));
const avatar = (text, avatarColor, org) => withLogo(el("span", { class: "modelwin-av", style: `--farbe:${avatarColor}` }, (text || "?").replace(/[^A-Za-zÄÖÜ]/g, "").slice(0, 2).toUpperCase() || "KI"), org);
function openModelWindow() {
  const f = $("#dialog"); flow.isOpen = null;
  const vram = state.settings.vram_gb || state.settings.detected?.vram_gb || 0, maxGb = vram ? Math.max(vram - 1.5, 1.5) : 6;
  const installedList = () => new Set(state.status.models || []);
  const content = el("div", { class: "modelwin-content" });
  
  const card = (r) => {
    const isInstalled = r.base ? installedList().has(r.id) : [...installedList()].some((t) => t.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase()));
    const footer = el("div", { class: "modelwin-footer" });
    let error = null;
    const button = el("button", { class: "modelwin-go", onclick: async () => {
      button.disabled = true; error = null;
      try {
        let quant = r.quant;
        if (!r.base && !quant) { const d = await api("api/hf/files?repo=" + encodeURIComponent(r.id)); const x = d.files.find((y) => /^Q4_K_M$/i.test(y.quant)) || d.files.find((y) => /Q4/i.test(y.quant)) || d.files[d.files.length - 1]; if (!x) throw new Error("keine passende Datei"); quant = x.quant; }
        await startDownload(r, quant);
      } catch (e) { error = e.message; }
      button.disabled = false; refresh();
    } }, "Installieren");
    const refresh = () => {   // state from the server: the download continues even after the dialog is closed
      const d = downloadFor(r.base ? r.id : null, r.base ? null : r.id), nowInstalled = isInstalled || installedList().has(r.id) || d?.status === "done";
      if (nowInstalled) footer.replaceChildren(el("span", { class: "modelwin-installed" }, "✓ installiert"));
      else if (isActiveDownload(d)) footer.replaceChildren(el("div", { class: "modelwin-percent" }, el("small", { title: d.detail || "" }, downloadText(d)), el("div", { class: "progress-bar" + (d.status === "waiting" ? " waiting" : "") }, el("i", { style: `width:${Math.round(d.fraction * 100)}%` }))));
      else footer.replaceChildren(...(error || d?.status === "error" ? [el("div", { class: "box error", style: "font-size:13px;margin-bottom:6px" }, error || d.error)] : []), button);
    };
    const listener = () => { if (!footer.isConnected && footer.dataset.seen) downloads.listeners.delete(listener); else { if (footer.isConnected) footer.dataset.seen = 1; refresh(); } };
    downloads.listeners.add(listener); refresh();
    const fits = r.fits !== false;
    return el("div", { class: "modelwin-card" + (isInstalled ? " present" : "") },
      el("div", { class: "modelwin-header" }, avatar(r.vendor || r.title, r.color || "#2a78d6", logoOrg(r.id, r.title, r.vendor)),
        el("div", { class: "modelwin-name" }, el("b", {}, r.title), el("small", {}, r.vendor || r.id)),
        r.base ? el("span", { class: "modelwin-badge" }, "Im Benchmark") : null),
      el("div", { class: "modelwin-meta" }, ...(r.meta || []).map((m) => typeof m === "string" ? el("span", {}, m) : el("span", { class: m.cls, title: m.title }, m.text)),
        el("span", { class: "modelwin-fit " + (fits ? "ok" : "warn") }, fits ? "passt auf deine Karte" : "zu groß – langsam")),
      r.reason_text ? el("p", {}, r.reason_text) : null, footer);
  };

  function renderModelWindow() {
    const parts = [];
    if (state.settings.manage_models) parts.push(el("div", { class: "modelwin-sort" }, el("span", {}, "Entdecken:"),
      MODEL_SORTS.map(([k, t]) => el("button", { class: modelWindow.results && modelWindow.sort === k ? "on" : "", onclick: () => { modelWindow.sort = k; search(true); } }, t))));
    if (modelWindow.results) {
      const caption = modelWindow.search ? `Suchergebnisse für „${modelWindow.search}“` : MODEL_SORTS.find(([k]) => k === modelWindow.sort)[2];
      parts.push(el("div", { class: "modelwin-section" }, el("b", {}, caption), el("button", { class: "cs-link", onclick: () => { modelWindow.results = null; modelWindow.search = ""; q.value = ""; renderModelWindow(); } }, "Zurück zu den Empfehlungen")),
        modelWindow.results.length ? el("div", { class: "modelwin-grid" }, modelWindow.results.map(card)) : el("p", { class: "small" }, "Keine passenden Modelle gefunden."));
    } else {
      const base = BASE_MODEL_INFO.filter(([t]) => !installedList().has(t)).map(([t, h, w, gb]) => ({ base: true, id: t, title: modelName(t), vendor: h, reason_text: w, color: color(t),
        meta: [`ab ${gb} GB`], fits: vram ? gb <= vram : gb <= 4 }));
      const hf = modelWindow.suggestions || [];
      parts.push(el("div", { class: "modelwin-section" }, el("b", {}, "Empfohlen"), modelWindow.suggestions == null ? loadingHint("lädt Vorschläge …", false) : null),
        el("div", { class: "modelwin-grid" }, [...base, ...hf].map(card)));
    }
    content.replaceChildren(...parts);
  }
  const q = el("input", { type: "text", value: modelWindow.search, placeholder: "Hugging Face durchsuchen – z. B. llama, mistral, phi" });
  const search = async (browse = false) => {
    modelWindow.search = q.value.trim(); if (!modelWindow.search && !browse) { modelWindow.results = null; renderModelWindow(); return; }
    content.replaceChildren(loadingHint("suche auf Hugging Face …"));
    try { const j = await api("api/hf/search?q=" + encodeURIComponent(modelWindow.search) + "&sort=" + HF_SORT_PARAM[modelWindow.sort]);
      modelWindow.results = j.results.map((t) => { const [h, n] = t.id.split("/"); return { id: t.id, title: n.replace(/-GGUF$/i, "").replace(/[-_]/g, " "), vendor: h,
        meta: [t.parameters && t.parameters, t.q4_gb && formatNumber(t.q4_gb) + " GB", t.vision && "liest Bilder", dateChip(t.date)].filter(Boolean), fits: !t.tight }; });
    } catch (e) { modelWindow.results = []; }
    renderModelWindow();
  };
  q.onkeydown = (ev) => { if (ev.key === "Enter") search(); };
  q.oninput = () => { if (!q.value.trim() && modelWindow.results) { modelWindow.results = null; modelWindow.search = ""; renderModelWindow(); } };
  f.style.setProperty("--nf", "#2a78d6");
  f.classList.add("wide");
  f.addEventListener("close", () => f.classList.remove("wide"), { once: true });
  f.replaceChildren(
    el("div", { class: "dlg-header" }, el("span", { class: "ic", html: ic("chip") }),
      el("div", {}, el("h2", {}, "Modelle"), el("small", {}, vram ? `Deine Karte: ${formatNumber(vram, 0)} GB – empfohlen wird, was hineinpasst.` : "Ohne Grafikkarte laufen nur kleine Modelle flüssig.")),
      el("button", { class: "close", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "dlg-body" },
      state.settings.manage_models ? el("label", { class: "modelwin-search" }, el("span", {}, "🤗"), q, el("button", { class: "btn primary small", onclick: () => search() }, "Suchen"))
        : el("div", { class: "box warn" }, "Modelle verwalten ist ausgeschaltet (Einstellungen → Sicherheit)."), content));
  renderModelWindow();
  if (!f.open) f.showModal();
  if (state.settings.manage_models && modelWindow.suggestions == null) api("api/hf/suggestions").then((v) => {
    modelWindow.suggestions = v.map((x) => { const [h, n] = x.vendor.split(" · "); return { id: x.id, title: n || x.vendor, vendor: h, reason_text: x.reason_text, quant: x.q4?.quant, color: "#6250d6",
      meta: [x.parameters, x.q4?.gb && formatNumber(x.q4.gb) + " GB", x.vision && "liest Bilder", dateChip(x.date)].filter(Boolean), fits: !x.q4?.tight }; });
    if (f.open && !modelWindow.results) renderModelWindow(); }).catch(() => { modelWindow.suggestions = []; if (f.open) renderModelWindow(); });
}
