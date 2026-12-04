"use strict";
const $ = (s) => document.querySelector(s);
const el = (tag, attr = {}, ...children) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) e[k] = v; else if (k === "html") e.innerHTML = v; else e.setAttribute(k, v === true ? "" : v); }
  for (const k of children.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const loadingHint = (text, formatLarge = true) => el("div", { class: "loading-hint" + (formatLarge ? " large" : "") }, text);
const formatNumber = (x, n = 1) => Number(x).toLocaleString(window.I18N?.locale || "de-DE", { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });
async function api(path, body) {
  const r = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}
const saveSettings = (d) => api("/api/settings", d).then((e) => Object.assign(settings, e));

let settings = {}, ollamaSearch = null, step = 0;
const VRAM_SIZES = [0, 4, 6, 8, 12, 16, 24, 48];

const STEPS = [
  { title: "Start", render: start },
  { title: "Ollama", settings: "Verbindung", id: "connection", render: ollama },
  { title: "Hardware", settings: "Hardware", id: "hardware", render: hardware },
  { title: "Modelle", settings: "Modelle", id: "models", render: models },
  { title: "Test", settings: "GPU-Test", id: "test", render: test },
  { title: "Prüfer", settings: "Prüfer", id: "grader", render: grader },
  { title: "Kaggle", settings: "Kaggle", id: "kaggle", render: kaggle, settingsOnly: true },   // settings only, not in the wizard
  { title: "Sicherheit", settings: "Sicherheit", id: "security", render: security },
  { title: "Zurücksetzen", settings: "Zurücksetzen", id: "reset", render: reset, settingsOnly: true },
  { title: "Fertig", render: done },
];

/* After the first setup: settings page (sections on the left, Save instead of Next). Wizard: /setup#wizard */
let SETTINGS_MODE = false;
/* steps that need the Ollama search result wait for it – all others appear right away */
function renderStep() {
  const s = STEPS[step], k = $("#step-card");
  if (!ollamaSearch && [models, test, done].includes(s.render)) {
    k.replaceChildren(loadingHint("prüfe die Verbindung zu Ollama …"));
    const index = step; ollamaSearchDone.then(() => { if (step === index) renderStep(); });
    return;
  }
  k.replaceChildren(); s.render(k);
}
function showTab(i) {
  const old = step;
  step = Math.max(0, Math.min(STEPS.length - 1, i));
  if (!SETTINGS_MODE && STEPS[step].settingsOnly) return showTab(step + (step >= old ? 1 : -1));
  if (SETTINGS_MODE) {
    const sections = STEPS.map((s, k) => [s, k]).filter(([s]) => s.settings);
    $("#steps").replaceChildren(...sections.map(([s, k]) => el("button", { class: k === step ? "on" : "", onclick: () => { history.replaceState(null, "", "#" + s.id); showTab(k); } }, s.settings)),
      el("div", { class: "settings-footer" }, languagePicker(true), el("a", { href: "#wizard", onclick: () => setTimeout(() => location.reload(), 0) }, "Einrichtungsassistent neu starten")));
    renderStep();
    return;
  }
  $("#steps").replaceChildren(...STEPS.map((s, k) => [s, k]).filter(([s]) => !s.settingsOnly).map(([s, k], n) => el("button", { class: (k === step ? "on" : "") + (k < step ? " ok" : ""), onclick: () => showTab(k) }, el("b", {}, n + 1), s.title)));
  renderStep();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function footerButtons(card, { back = true, next = "Weiter", onNext, extra } = {}) {
  if (SETTINGS_MODE) {   // settings: only save, no navigation
    if (!onNext) return el("span");
    const ok = el("span", { class: "small", style: "color:#0b7a44" });
    const w = el("button", { class: "btn primary", onclick: async () => { w.disabled = true; ok.textContent = "";
      try { if ((await onNext()) !== false) ok.textContent = "✓ Gespeichert"; } catch (e) { error(card, e); } finally { w.disabled = false; } } }, "Speichern");
    card.append(el("div", { class: "bottom" }, ok, el("div", { class: "right" }, w)));
    return w;
  }
  const w = el("button", { class: "btn primary", onclick: async () => { w.disabled = true; try { if (onNext && (await onNext()) === false) return; showTab(step + 1); } catch (e) { error(card, e); } finally { w.disabled = false; } } }, next);
  card.append(el("div", { class: "bottom" }, back ? el("button", { class: "btn", onclick: () => showTab(step - 1) }, "Zurück") : null, extra || null, el("div", { class: "right" }, w)));
  return w;
}
function error(card, e) { card.querySelector(".box.error")?.remove(); card.querySelector(".bottom").before(el("div", { class: "box error" }, String(e.message || e))); }

/* UI language (i18n.js translates the displayed texts) */
function languagePicker(small = false) {
  const now = window.I18N?.code || "de";
  return el("div", { class: "language-choice" + (small ? " small" : ""), role: "group", "aria-label": "Sprache / Language", translate: "no" },
    small ? null : el("span", {}, "Sprache · Language"),
    [["de", "Deutsch"], ["en", "English"]].map(([c, t]) => el("button", { class: c === now ? "on" : "", lang: c, onclick: () => {
      window.I18N?.set(c); showTab(step); } }, t)));
}

/* ---------- 1 Start ---------- */
function start(k) {
  k.append(languagePicker(),
    el("h2", {}, settings.setup_done ? "Einstellungen" : "Willkommen"),
    el("p", { class: "subtitle" }, "Vergleiche lokale Sprachmodelle auf deinen eigenen Daten – Fragen aus jedem Thema oder Bewertungsaufgaben. Zum Ausprobieren sind Demo-Daten dabei."),
    el("div", { class: "tour" },
      el("div", {}, el("b", {}, "Benchmark"), el("small", {}, "Beliebig viele Modelle treten auf demselben Datensatz an. Die Rangliste zeigt, welches am häufigsten richtig liegt.")),
      el("div", {}, el("b", {}, "Chat"), el("small", {}, "Frei mit den Modellen chatten oder eine Aufgabe aus dem Datensatz bewerten lassen – mehrere Modelle nebeneinander.")),
      el("div", {}, el("b", {}, "Daten"), el("small", {}, "Eigene Fragen als Datei (CSV, Excel, JSON …) oder direkt aus Hugging Face, Kaggle, einem Link oder einer Datenbank."))),
    el("p", { class: "empty", style: "margin:16px 0 0;font-size:15px" }, "Die Einrichtung dauert 2–5 Minuten plus Download der Modelle. Alles lässt sich später über das Zahnrad oben rechts ändern."));
  footerButtons(k, { back: false, next: "Einrichten", extra: el("button", { class: "btn", onclick: async () => { await saveSettings({ setup_done: true }); toApp("/"); } }, "Erst mal nur umsehen") });
}

/* ---------- 2 Ollama ---------- */
function ollama(k) {
  k.append(el("h2", {}, "Verbindung zu Ollama"),
    el("p", { class: "subtitle" }, "Ollama führt die Modelle aus – hier auf diesem Rechner oder auf einem GPU-Server im Netz. Ich suche an den üblichen Stellen."));
  const list = el("div", { class: "choice-list" }, loadingHint("Suche Ollama an den üblichen Adressen …"));
  const LOCAL_HOSTS = ["http://ollama:11434", "http://host.docker.internal:11434", "http://localhost:11434"];
  const isServer = (u) => u && !LOCAL_HOSTS.includes(u);
  const serverOllama = el("input", { type: "text", placeholder: "http://gpu-server:11434", value: isServer(settings.ollama_url) ? settings.ollama_url : "" });
  const serverGpu = el("input", { type: "text", placeholder: "http://gpu-server:11435/gpu (optional)", value: settings.gpu_status_url || "" });
  serverOllama.oninput = () => { const m = serverOllama.value.trim().match(/^(https?:\/\/[^/:]+)/); serverGpu.placeholder = m ? `${m[1]}:11435/gpu (optional)` : "http://gpu-server:11435/gpu (optional)"; };
  const serverResult = el("div");
  const connect = el("button", { class: "btn", onclick: async () => {
    const url = serverOllama.value.trim().replace(/\/+$/, ""), gpuUrl = serverGpu.value.trim();
    if (!url) { serverResult.replaceChildren(el("div", { class: "box error" }, "Gib die Ollama-Adresse des Servers ein.")); return; }
    serverResult.replaceChildren(loadingHint("teste Verbindung …"));
    try {
      const t = await api("/api/setup/ollama", { url });
      if (!t.ok) { serverResult.replaceChildren(el("div", { class: "box error" }, "Ollama nicht erreichbar: " + t.error)); return; }
      ollamaSearch.candidates = [...ollamaSearch.candidates.filter((x) => x.url !== t.url), t]; CHOICES = t.url; renderList();
      const parts = [el("div", { class: "box ok" }, `Ollama ${t.version} erreichbar · ${t.models.length} Modell${t.models.length === 1 ? "" : "e"} installiert`)];
      GPU_URL = "";
      if (gpuUrl) { const g = await api("/api/setup/gpu-status", { url: gpuUrl });
        if (g.ok) { GPU_URL = gpuUrl; parts.push(el("div", { class: "box ok", style: "margin-top:6px" }, `Auslastung erreichbar: ${g.name} · ${formatNumber(g.vram_max_gb, 0)} GB · gerade ${Math.round(g.utilization)} %`)); }
        else parts.push(el("div", { class: "box warn", style: "margin-top:6px" }, "Auslastung nicht erreichbar (" + g.error + "). Ollama funktioniert trotzdem, nur die Live-Kurve fehlt.")); }
      serverResult.replaceChildren(...parts);
    } catch (e) { serverResult.replaceChildren(el("div", { class: "box error" }, e.message)); } } }, "Verbinden & testen");
  const serverForm = el("div", { class: "srv-form", hidden: !isServer(settings.ollama_url) },
    el("div", { class: "row" }, el("label", { class: "field" }, el("span", {}, "Ollama auf dem Server"), serverOllama), el("label", { class: "field" }, el("span", {}, "Auslastung (optional)"), serverGpu)),
    el("div", { class: "row" }, connect), serverResult,
    el("details", {}, el("summary", {}, "Was muss auf dem Server laufen?"),
      el("p", { style: "font-size:15px" }, "Ollama muss im Netz lauschen: ", el("code", {}, "OLLAMA_HOST=0.0.0.0:11434"), " (bei systemd: ", el("code", {}, "systemctl edit ollama"), ")."),
      el("p", { style: "font-size:15px" }, "Für die Auslastung (optional) die Datei ", el("code", {}, "arena/gpu_status.py"), " aus diesem Projekt auf den Server kopieren und starten: ", el("code", {}, "python3 gpu_status.py --host 0.0.0.0"), ". Sie gibt nur Messwerte heraus."),
      el("p", { style: "font-size:15px" }, "Beide Ports nur in einem vertrauenswürdigen Netz freigeben, am besten über ein VPN.")));
  const serverButton = el("button", { class: "choice srv-btn", style: "width:100%;text-align:left;margin-top:10px", onclick: () => {
    serverForm.hidden = !serverForm.hidden; serverButton.classList.toggle("on", !serverForm.hidden); if (!serverForm.hidden) serverOllama.focus(); } },
    el("span", { class: "t" }, el("b", {}, "GPU-Server im Netz verwenden"), el("small", {}, "Optional – wenn die Modelle auf einem stärkeren Rechner laufen sollen")),
    el("span", { class: "right" }, isServer(settings.ollama_url) ? el("span", { class: "tag ok" }, "aktiv") : el("span", { class: "tag no" }, "einrichten")));
  if (!serverForm.hidden) serverButton.classList.add("on");
  k.append(list, serverButton, serverForm,
    el("details", {}, el("summary", {}, "Welche Verbindung ist die richtige?"),
      el("p", { style: "font-size:15px" }, el("b", {}, "Ollama im Container"), " ist mitgeliefert und läuft sofort, ohne Grafikkarte aber nur auf der CPU (langsam). Mit NVIDIA-Karte schaltest du die GPU im Schritt „Test“ frei."),
      el("p", { style: "font-size:15px" }, el("b", {}, "Ollama auf diesem Rechner"), " ist die beste Wahl auf Mac (Apple-Chip), mit AMD-Karten oder wenn Ollama schon installiert ist: ", el("a", { href: "https://ollama.com/download", target: "_blank", rel: "noopener" }, "ollama.com/download"), "."),
      el("p", { style: "font-size:15px" }, el("b", {}, "GPU-Server"), " lohnt sich, wenn dein Rechner keine oder eine kleine Grafikkarte hat und im Netz ein stärkerer Rechner steht.")));
  let CHOICES = settings.ollama_url, GPU_URL = settings.gpu_status_url || "";
  function renderList() {
    const names = { "http://ollama:11434": ["Ollama im Container", "mitgeliefert, startet mit docker compose"], "http://host.docker.internal:11434": ["Ollama auf diesem Rechner", "außerhalb von Docker installiert"], "http://localhost:11434": ["Ollama lokal", "ohne Docker gestartet"] };
    const candidates = ollamaSearch.candidates.filter((x) => x.ok || x.url === settings.ollama_url || names[x.url]?.[0] !== "Ollama lokal" || !ollamaSearch.in_container);
    if (!candidates.some((x) => x.ok) && !CHOICES) CHOICES = candidates[0]?.url;
    if (candidates.some((x) => x.ok) && !candidates.find((x) => x.url === CHOICES)?.ok) CHOICES = candidates.find((x) => x.ok).url;
    list.replaceChildren(...candidates.map((x) => { const [n, b] = names[x.url] || ["GPU-Server", "im Netz"];
      return el("label", { class: "choice" + (CHOICES === x.url ? " on" : "") + (x.ok ? "" : " off") },
        el("input", { type: "radio", name: "ollama", checked: CHOICES === x.url, disabled: !x.ok, onchange: () => { CHOICES = x.url; renderList(); } }),
        el("span", { class: "t" }, el("b", {}, n), el("small", {}, b + " · ", el("span", { class: "mono" }, x.url))),
        el("span", { class: "right" }, x.ok ? el("span", { class: "tag ok" }, `Ollama ${x.version} · ${x.models.length} Modell${x.models.length === 1 ? "" : "e"}`) : el("span", { class: "tag no" }, "nicht erreichbar"))); }),
      candidates.some((x) => x.ok) ? "" : el("div", { class: "box warn" }, "Kein Ollama gefunden. Startest du mit Docker, prüfe, ob der Container läuft: ", el("code", {}, "docker compose ps"), ". Ohne Ollama kannst du trotzdem die Daten ansehen."));
  }
  if (ollamaSearch) renderList(); else list.replaceChildren(loadingHint("suche Ollama …"));
  api("/api/setup/search").then((s) => { ollamaSearch = s; renderList(); }).catch((e) => list.replaceChildren(el("div", { class: "box error" }, e.message)));
  footerButtons(k, { onNext: async () => { if (CHOICES && ollamaSearch?.candidates.find((x) => x.url === CHOICES)?.ok) {
    await saveSettings({ ollama_url: CHOICES, gpu_status_url: isServer(CHOICES) ? GPU_URL : "" });
    settings.detected = (await api("/api/settings")).detected; } } });
}
const current = () => ollamaSearch?.candidates.find((x) => x.url === settings.ollama_url);

/* ---------- 3 Hardware ---------- */
const stage = (v) => VRAM_SIZES.filter((g) => g && g <= v + 0.3).pop() || 0;
/* GPU as reported by the browser (WebGL) – also works on Windows/Mac where the container sees no hardware. Stays local. */
function browserGraphics() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const extension = gl && gl.getExtension("WEBGL_debug_renderer_info");
    const raw = String((extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)) || "");
    if (!raw || /swiftshader|llvmpipe|software/i.test(raw)) return null;
    const m = raw.match(/ANGLE \(([^,]+),\s*(.+?)(?:\s*\(0x[0-9a-f]+\))?\s*(?:Direct3D|OpenGL|Vulkan|Metal|,|\)$)/i);
    const apple = raw.match(/Apple (M\d[\w ]*?)(?:,|\)|$)/);
    const name = apple ? "Apple " + apple[1].trim() : (m ? m[2] : raw).replace(/\((R|TM)\)/gi, "").replace(/\s*\(.*$/, "").replace(/\s+/g, " ").trim().slice(0, 60);
    const t = (m ? m[1] + " " + m[2] : raw).toLowerCase();
    const kind = /nvidia|geforce|rtx|quadro/.test(t) ? "nvidia" : /apple|\bm\d/.test(t) ? "apple"
      : /intel/.test(t) ? (/arc\(?\s*a\d|arc b\d|a770|a750|a580|a380|b580|b570/.test(t) ? "intel-card" : "intel-igpu")
      : /amd|radeon/.test(t) ? (/rx\s?\d|radeon pro|w\d{4}/.test(t) ? "amd-card" : "amd-apu") : "other";
    return { name, kind };
  } catch { return null; }
}
const GRAPHICS_KIND = {
  "amd-apu": "die eingebaute Grafik des Prozessors (Speicher aus dem Arbeitsspeicher). Im Container nutzt Ollama sie nicht; mit Ollama direkt auf dem Rechner können manche neueren AMD-Chips sie nutzen.",
  "amd-card": "eine AMD-Grafikkarte. Im Container nutzt Ollama sie nicht; Ollama direkt auf dem Rechner unterstützt viele Radeon-Karten.",
  "intel-igpu": "die eingebaute Grafik des Prozessors. Ollama nutzt sie meist nicht – die Modelle laufen dann auf dem Prozessor. Kleine Modelle (2–4 B) gehen trotzdem gut.",
  "intel-card": "eine Intel-Grafikkarte mit eigenem Speicher. Im Container nutzt Ollama sie nicht; mit Ollama direkt auf dem Rechner je nach Version möglich.",
  "other": "eine Grafik, die Ollama im Container nicht nutzt.",
};
/* downloads run on the server in the background – this only polls their state */
// the server keeps download status codes German; the UI works with English codes
const DOWNLOAD_STATUS = { wartet: "waiting", laeuft: "running", fertig: "done", fehler: "error", abgebrochen: "cancelled" };
const fromServerDownload = (d) => ({ ...d, status: DOWNLOAD_STATUS[d.status] || d.status });
const setupDownloads = { list: [], listeners: new Set() };
let setupDownloadTimer = null;
function scheduleSetupDownloads(ms) { clearTimeout(setupDownloadTimer); setupDownloadTimer = setTimeout(refreshSetupDownloads, ms); }
async function refreshSetupDownloads() {
  try { setupDownloads.list = (await api("/api/downloads")).downloads.map(fromServerDownload); } catch {}
  setupDownloads.listeners.forEach((f) => f());
  scheduleSetupDownloads(setupDownloads.list.some((d) => d.status === "running" || d.status === "waiting") ? 1000 : 5000);
}
function setupDownloadText(d) {
  if (d.status === "waiting") return "wartet – höchstens zwei Downloads gleichzeitig";
  if (d.step && (d.step.startsWith("Verbindung unterbrochen") || d.step.startsWith("Download hängt"))) return d.step;
  if (!d.total) return "startet …";
  const rest = d.seconds_left ? ` · noch ${d.seconds_left >= 90 ? Math.round(d.seconds_left / 60) + " min" : d.seconds_left + " s"}` : "";
  return `${Math.round(d.fraction * 100)} % · ${formatNumber(d.completed / 1e9)} von ${formatNumber(d.total / 1e9)} GB` + (d.speed ? ` · ${formatNumber(d.speed / 1e6)} MB/s` : "") + rest;
}
refreshSetupDownloads();

/* guide with buttons: install Ollama directly on the computer, connect, test the GPU */
function graphicsHelp(kind) {
  const ua = navigator.userAgent, os = /Windows/i.test(ua) ? "win" : /Mac/i.test(ua) ? "mac" : "linux";
  const cpuOnly = kind === "intel-igpu";
  const download = { win: ["Ollama für Windows herunterladen", "https://ollama.com/download/windows"],
                     mac: ["Ollama für Mac herunterladen", "https://ollama.com/download/mac"] }[os];
  const afterInstall = { win: "Installer ausführen – Ollama startet danach von selbst (Symbol unten rechts in der Taskleiste).",
                        mac: "Ollama in den Programme-Ordner ziehen und einmal öffnen (Symbol oben in der Menüleiste).",
                        linux: "Damit der Container Ollama erreicht, muss es im Netz lauschen: OLLAMA_HOST=0.0.0.0 (bei systemd: systemctl edit ollama)." }[os];
  const result = el("div");
  const connect = el("button", { class: "btn primary small", onclick: async () => {
    connect.disabled = true; result.replaceChildren(loadingHint("suche Ollama auf diesem Rechner …"));
    const candidates = ollamaSearch?.in_container === false ? ["http://localhost:11434"] : ["http://host.docker.internal:11434", "http://localhost:11434"];
    let t = null;
    for (const url of candidates) { try { const r = await api("/api/setup/ollama", { url }); if (r.ok) { t = r; break; } } catch {} }
    if (t) {
      await saveSettings({ ollama_url: t.url, gpu_status_url: "" });
      ollamaSearch = await api("/api/setup/search").catch(() => ollamaSearch);
      result.replaceChildren(el("div", { class: "box ok", style: "margin-top:8px" }, `Verbunden mit Ollama ${t.version} auf diesem Rechner · ${t.models.length} Modell${t.models.length === 1 ? "" : "e"} installiert.`),
        el("div", { class: "empty", style: "font-size:13.5px;margin-top:6px" }, "Das mitgelieferte Ollama im Container brauchst du jetzt nicht mehr. Optional abschalten: in der Datei ",
          el("code", {}, ".env"), " das # vor ", el("code", {}, "COMPOSE_FILE=compose.yml:compose.ohne-ollama.yml"), " entfernen, dann im Projektordner ", el("code", {}, "docker compose stop ollama"), "."));
    } else result.replaceChildren(el("div", { class: "box warn", style: "margin-top:8px" },
      "Noch nicht erreichbar. Ist Ollama installiert und gestartet? " + (os === "win" ? "Unter Windows: Symbol unten rechts in der Taskleiste." : os === "mac" ? "Auf dem Mac: Symbol oben in der Menüleiste." : "Unter Linux: läuft der Dienst und lauscht auf 0.0.0.0?") + " Dann nochmal klicken."));
    connect.disabled = false; } }, "Jetzt verbinden");
  const step = (index, caption, ...content) => el("div", { class: "help-step" }, el("span", { class: "help-nr" }, index), el("div", {}, el("b", {}, caption), ...content));
  return el("div", { class: "box help", style: "margin-top:8px" },
    el("b", { style: "font-size:15px" }, cpuOnly ? "So geht's am einfachsten – in zwei Schritten:" : "So nutzt du diese Grafik – in zwei Schritten:"),
    step(1, "Ollama auf diesem Rechner installieren",
      download ? el("div", { style: "margin-top:6px" }, el("a", { class: "btn small install", href: download[1], target: "_blank", rel: "noopener" }, download[0]))
               : command("curl -fsSL https://ollama.com/install.sh | sh"),
      el("div", { class: "empty", style: "font-size:13.5px;margin-top:4px" }, afterInstall)),
    step(2, "Mit der App verbinden", el("div", { style: "margin-top:6px" }, connect), result),
    el("div", { class: "empty", style: "font-size:13.5px;margin-top:10px" }, cpuOnly
      ? "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Läuft es auf dem Prozessor, ist das normal: hier „keine – nur CPU“ lassen, die Vorschläge zeigen dann kleine Modelle (2–4 B)."
      : "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Wenn nicht, hier „keine – nur CPU“ wählen."));
}

function hardware(k) {
  const recognized = settings.detected || {};
  let choice = settings.vram_gb ? stage(settings.vram_gb) : (recognized.vram_gb ? stage(recognized.vram_gb) : 0);
  const gpuNameInput = el("input", { placeholder: "z. B. Laptop-GPU (nur für die Anzeige)", value: settings.gpu_name || recognized.name || "", maxlength: 60 });
  k.append(el("h2", {}, "Deine Hardware"),
    el("p", { class: "subtitle" }, "Wie viel Grafikspeicher (VRAM) hat die Karte, auf der Ollama läuft? Danach richten sich die Modell-Vorschläge."));
  if (recognized.vram_gb) {
    const matches = settings.vram_gb && stage(settings.vram_gb) === stage(recognized.vram_gb);
    k.append(el("div", { class: "box ok row", style: "justify-content:space-between" },
      el("span", {}, "Erkannt: ", el("b", {}, (recognized.name || "Grafikkarte") + ` · ${recognized.estimated ? "vermutlich " : ""}${formatNumber(recognized.vram_gb, 0)} GB Grafikspeicher`),
        matches || !settings.vram_gb ? " – ist ausgewählt." + (recognized.estimated ? " Stimmt das nicht, wähle unten." : "") : ""),
      matches || !settings.vram_gb ? null : el("button", { class: "btn small", onclick: () => { choice = stage(recognized.vram_gb); gpuNameInput.value = recognized.name || ""; render(); } }, "Übernehmen")));
  } else if (recognized.name) {
    k.append(el("div", { class: "box info" }, "Erkannt: ", el("b", {}, recognized.name), ". Wie viel Grafikspeicher sie hat, weiß ich nicht – wähle ihn bitte unten."));
  } else {
    const b = browserGraphics();   // on Windows/Mac the container sees no GPU – the browser does
    k.append(el("div", { class: "box info" }, b
      ? ["Im Container keine Grafikkarte sichtbar. Dein Browser läuft auf: ", el("b", {}, b.name), "."]
      : "Keine Grafikkarte gefunden. Mit Apple-Chip oder einer anderen Karte: wähle den Speicher unten, sonst „keine – nur CPU“."));
    if (b?.kind === "nvidia") k.append(el("div", { class: "box warn", style: "margin-top:8px;font-size:14px" },
      "Das ist eine NVIDIA-Karte – die kann Ollama im Container nutzen: im Schritt „GPU-Test“ (bzw. Zahnrad → GPU-Test) den GPU-Modus einschalten."));
    else if (b && b.kind !== "apple") k.append(graphicsHelp(b.kind));
  }
  for (const x of recognized.others || []) k.append(el("div", { class: "box info", style: "margin-top:8px;font-size:14px" },
    recognized.vram_gb ? "Außerdem erkannt: " : "Erkannt: ", el("b", {}, x.name + (x.vram_gb ? ` · ${formatNumber(x.vram_gb, 0)} GB${x.kind === "intel-card" ? "" : " aus dem Arbeitsspeicher"}` : "")),
    " – " + GRAPHICS_KIND[x.kind]));
  if (!recognized.vram_gb && (recognized.others || []).length) k.append(graphicsHelp(recognized.others[0].kind));
  const grid = el("div", { class: "grid", style: "margin-top:14px" });
  const render = () => grid.replaceChildren(...VRAM_SIZES.map((gb) => el("label", { class: "choice" + (choice === gb ? " on" : "") },
    el("input", { type: "radio", name: "vram", checked: choice === gb, hidden: true, onchange: () => { choice = gb; render(); } }),
    el("span", { class: "t" }, el("b", {}, gb ? gb + " GB" : "keine"), el("small", {}, gb ? (gb >= 48 ? "oder mehr" : "VRAM") : "nur CPU")))));
  render();
  k.append(grid, el("label", { class: "field" }, el("span", {}, "Anzeigename (optional)"), gpuNameInput),
    el("details", {}, el("summary", {}, "Wo finde ich das selbst?"),
      el("p", { style: "font-size:15px" }, "Linux/Windows mit NVIDIA: ", el("code", {}, "nvidia-smi"), " im Terminal, Spalte „Memory“. Windows: Task-Manager → Leistung → GPU → „Dedizierter GPU-Speicher“. Mac mit Apple-Chip: etwa zwei Drittel des Arbeitsspeichers.")));
  footerButtons(k, { onNext: () => saveSettings({ vram_gb: choice || null, gpu_name: gpuNameInput.value.trim() }) });
}

/* ---------- 4 Models ---------- */
const maxGb = () => settings.vram_gb ? Math.max(settings.vram_gb - 1.5, 1.5) : 6;
// vendor logos as in the app (from Hugging Face via our own server, cached); without internet the letters stay
const FAMILY_ORG = [[/qwen|qwq/i, "Qwen"], [/gemma|codegemma/i, "google"], [/llama/i, "meta-llama"], [/mistral|ministral|magistral|devstral|mixtral|codestral/i, "mistralai"],
  [/\bphi/i, "microsoft"], [/deepseek|\br1\b/i, "deepseek-ai"], [/granite/i, "ibm-granite"], [/lfm/i, "LiquidAI"], [/smollm/i, "HuggingFaceTB"], [/olmo/i, "allenai"],
  [/nemotron/i, "nvidia"], [/glm/i, "zai-org"], [/exaone/i, "LGAI-EXAONE"], [/falcon/i, "tiiuae"], [/gpt-oss/i, "openai"], [/hermes/i, "NousResearch"]];
const HF_ORG_NAME = { alibaba: "Qwen", google: "google", meta: "meta-llama", microsoft: "microsoft", mistral: "mistralai", ibm: "ibm-granite", deepseek: "deepseek-ai", nvidia: "nvidia" };
const logoOrg = (...texts) => {
  const t = texts.filter(Boolean).join(" ");
  for (const [re, org] of FAMILY_ORG) if (re.test(t)) return org;
  const m = t.match(/(?:hf\.co\/)?([A-Za-z0-9][\w.-]*)\/[\w.-]+/); if (m) return m[1];
  return HF_ORG_NAME[(texts[texts.length - 1] || "").toLowerCase().split(/[ ·]/)[0]] || null;
};
const withLogo = (span, org) => {
  if (!org) return span;
  span.append(el("img", { src: "/api/logo?org=" + encodeURIComponent(org), alt: "",
    onload: function () { this.classList.add("present"); span.classList.add("with-logo"); }, onerror: function () { this.remove(); } }));
  return span;
};

function models(k) {
  const connected = current()?.ok;
  k.append(el("h2", {}, "Modelle installieren"),
    el("p", { class: "subtitle" }, "Installiere die Modelle, die du vergleichen willst – oder überspringe den Schritt und mach das später."));
  if (!connected) { k.append(el("div", { class: "box warn" }, "Ollama ist nicht verbunden. Gehe zurück zu Schritt 2 oder überspringe diesen Schritt.")); footerButtons(k, { next: "Überspringen" }); return; }
  const vram = settings.vram_gb || 0, installed = new Set(current().models);
  let nextButton;
  const remember = () => { ollamaSearch.candidates = ollamaSearch.candidates.map((x) => x.url === settings.ollama_url ? { ...x, models: [...installed] } : x); if (nextButton) nextButton.textContent = installed.size ? "Weiter" : "Ohne Modelle weiter"; };
  const isInstalled = (r) => r.base ? installed.has(r.id) : [...installed].some((t) => t.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase()));

  /* a card as in the app's models dialog: base model (Ollama library) or Hugging Face */
  const COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#e09b00", "#e87ba4", "#6250d6", "#3b9fbf", "#9a6b2f"];
  const colorOf = (t) => COLORS[[...String(t)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const avatar = (text, f, org) => withLogo(el("span", { class: "modelwin-av", style: `--farbe:${f}` }, (text || "?").replace(/[^A-Za-zÄÖÜ]/g, "").slice(0, 2).toUpperCase() || "KI"), org);
  const row = (r) => {
    const installedNow = isInstalled(r), fits = r.fits !== false;
    const footer = el("div", { class: "modelwin-footer" });
    let error = null;
    const button = el("button", { class: "modelwin-go", onclick: async () => {
      button.disabled = true; error = null;
      try {
        let quant = r.quant;
        if (!r.base && !quant) { const d = await api("/api/hf/files?repo=" + encodeURIComponent(r.id)); const f = d.files.find((x) => /^Q4_K_M$/i.test(x.quant)) || d.files.find((x) => /Q4/i.test(x.quant)) || d.files[d.files.length - 1]; if (!f) throw new Error("keine passende Datei"); quant = f.quant; }
        const j = r.base ? await api("/api/setup/pull", { model: r.id, title: r.title }) : await api("/api/hf/download", { repo: r.id, quant, title: r.title });
        setupDownloads.list = [j, ...setupDownloads.list.filter((x) => x.model !== j.model)]; scheduleSetupDownloads(400);
      } catch (e) { error = e.message; }
      button.disabled = false; refresh();
    } }, "Installieren");
    const refresh = () => {   // state from the server – the download continues there, even when the wizard is closed
      const d = setupDownloads.list.find((x) => x.model === r.id || (!r.base && x.model.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase())));
      if (d?.status === "done" && !isInstalled(r)) { installed.add(d.model); remember(); }
      if (isInstalled(r)) { footer.replaceChildren(el("span", { class: "modelwin-installed" }, "✓ installiert")); card?.classList.add("present"); }
      else if (d && (d.status === "running" || d.status === "waiting")) footer.replaceChildren(el("div", { class: "modelwin-percent" }, el("small", {}, setupDownloadText(d)),
        el("div", { class: "progress-bar" + (d.status === "waiting" ? " waiting" : "") }, el("i", { style: `width:${Math.round(d.fraction * 100)}%` }))));
      else footer.replaceChildren(...(error || d?.status === "error" ? [el("div", { class: "box error", style: "font-size:13px;padding:8px 10px;margin-bottom:6px" }, error || d.error)] : []), button);
    };
    let card = null;
    const listener = () => { if (!footer.isConnected && footer.dataset.seen) setupDownloads.listeners.delete(listener); else { if (footer.isConnected) footer.dataset.seen = 1; refresh(); } };
    setupDownloads.listeners.add(listener); refresh();
    card = el("div", { class: "modelwin-card" + (installedNow ? " present" : "") },
      el("div", { class: "modelwin-header" }, avatar(r.vendor || r.title, colorOf(r.id), logoOrg(r.id, r.title, r.vendor)),
        el("div", { class: "modelwin-name" }, el("b", {}, r.title), el("small", {}, r.vendor || r.id)),
        r.base ? el("span", { class: "modelwin-badge" }, "Im Benchmark") : ""),
      el("div", { class: "modelwin-meta" }, ...(r.meta || []).map((m) => el("span", {}, m)),
        el("span", { class: "modelwin-fit " + (fits ? "ok" : "warn") }, fits ? (vram ? "passt auf deine Karte" : "läuft auch ohne Grafikkarte") : (vram ? "zu groß – langsam" : "ohne Grafikkarte langsam"))),
      r.reason_text ? el("p", {}, r.reason_text) : "", footer);
    return card;
  };
  const BASE_MODEL_INFO = { "qwen3.5:2b": ["Alibaba", "Kleinstes Basismodell, liest Bilder."], "gemma4:e4b": ["Google", "Stark bei wenig Speicher, liest Bilder."],
    "qwen3.5:9b": ["Alibaba", "Mittelklasse, liest Bilder."], "qwen3:14b": ["Alibaba", "Größtes Basismodell, nur Text."] };
  const base = settings.base_models.map((m) => ({ base: true, id: m.tag, title: m.name, vendor: (BASE_MODEL_INFO[m.tag] || [])[0], reason_text: (BASE_MODEL_INFO[m.tag] || [])[1],
    meta: [`ab ${m.target_gb} GB`], fits: vram ? m.target_gb <= vram : m.target_gb <= 4 }));
  base.sort((a, b) => (b.fits - a.fits));
  const list = el("div", { class: "modelwin-content" });
  const grid = (cards) => el("div", { class: "modelwin-grid" }, cards);
  let suggestions = null;
  const group = (caption) => el("div", { class: "modelwin-section" }, el("b", {}, caption));
  const showStart = () => list.replaceChildren(group("Die Basismodelle des Benchmarks"), grid(base.map(row)), group("Vorschläge von Hugging Face"),
    suggestions == null ? loadingHint("lade Vorschläge …", false) : suggestions.length ? grid(suggestions.map(row)) : el("p", { class: "small" }, "Keine Vorschläge, die auf deine Karte passen."));
  const q = el("input", { placeholder: "Hugging Face durchsuchen, z. B. llama, mistral, phi …", style: "flex:1;padding:10px 13px;border-radius:12px;border:1px solid var(--linie);background:#fff" });
  const search = async () => {
    const word = q.value.trim(); if (!word) { showStart(); return; }
    list.replaceChildren(loadingHint("suche auf Hugging Face …"));
    try { const j = await api("/api/hf/search?q=" + encodeURIComponent(word));
      const hits = j.accuracy.map((t) => { const [h, n] = t.id.split("/"); return { id: t.id, title: (n || t.id).replace(/-GGUF$/i, "").replace(/[-_]/g, " "), vendor: h,
        meta: [t.parameters, t.q4_gb && formatNumber(t.q4_gb) + " GB", t.vision && "liest Bilder"].filter(Boolean), fits: !t.tight }; });
      list.replaceChildren(group(`Treffer für „${word}“`), hits.length ? grid(hits.map(row)) : el("p", { class: "small" }, "Keine passenden Modelle gefunden."),
        j.too_large ? el("p", { class: "small" }, `${j.too_large} Treffer ausgeblendet: zu groß für ${formatNumber(maxGb())} GB.`) : null);
    } catch (e) { list.replaceChildren(el("div", { class: "box error" }, e.message)); } };
  q.onkeydown = (ev) => { if (ev.key === "Enter") search(); };
  q.oninput = () => { if (!q.value.trim()) showStart(); };
  k.append(el("div", { class: "row hf-title" }, el("span", { class: "hf", "aria-hidden": "true" }, "🤗"), q, el("button", { class: "btn", onclick: search }, "Suchen")),
    el("p", { class: "small", style: "margin:6px 0 0" }, `Es erscheinen nur Modelle, die mit Kontext in ${formatNumber(maxGb())} GB passen (4-Bit-Version). Download einmalig, je Modell ca. 2–10 GB – läuft im Hintergrund weiter, auch wenn du den Assistenten schließt.`),
    list);
  showStart();
  if (settings.manage_models) api("/api/hf/suggestions").then((v) => { suggestions = v.map((x) => ({ id: x.id, title: (x.id.split("/")[1] || x.id).replace(/-GGUF$/i, "").replace(/[-_]/g, " "), vendor: x.vendor, reason_text: x.reason_text, quant: x.q4?.quant,
      meta: [x.parameters, x.q4?.gb && formatNumber(x.q4.gb) + " GB", x.vision && "liest Bilder"].filter(Boolean) })); if (!q.value.trim()) showStart(); })
    .catch(() => { suggestions = []; if (!q.value.trim()) showStart(); });
  else suggestions = [];
  nextButton = footerButtons(k);
  remember();
}

/* ---------- 5 Test ---------- */
let gpuTest = null;
function test(k) {
  k.append(el("h2", {}, "Test: läuft es auf der Grafikkarte?"),
    el("p", { class: "subtitle" }, "Ich lade das kleinste installierte Modell und frage Ollama, wie viel davon im Grafikspeicher liegt."));
  const connected = current()?.ok, installedList = (current()?.models || []);
  const tag = settings.base_models.map((m) => m.tag).find((t) => installedList.includes(t)) || installedList[0];
  const outcome = el("div");
  if (!connected || !tag) {
    const target = STEPS.findIndex((x) => x.id === (connected ? "models" : "connection"));
    k.append(el("div", { class: "box warn row", style: "justify-content:space-between" },
      el("span", {}, connected ? "Für den Test brauchst du zuerst ein installiertes Modell." : "Ollama ist noch nicht verbunden."),
      el("button", { class: "btn primary small", onclick: () => { if (SETTINGS_MODE) history.replaceState(null, "", "#" + STEPS[target].id); showTab(target); } }, connected ? "Zu den Modellen" : "Zur Verbindung")));
    footerButtons(k, { next: "Überspringen" }); return;
  }
  const button = el("button", { class: "btn primary", onclick: async () => {
    button.disabled = true; outcome.replaceChildren(loadingHint(`lade ${tag} in den Speicher … (beim ersten Mal bis zu einer Minute)`));
    try { const t = await api("/api/setup/gpu-test", { model: tag }); gpuTest = t;
      const gpu = t.gpu_share >= 0.99, part = t.gpu_share > 0 && !gpu;
      outcome.replaceChildren(el("div", { class: "box " + (gpu ? "ok" : "warn") }, gpu ? `Läuft komplett auf der Grafikkarte: ${formatNumber(t.vram_gb)} GB im VRAM, geladen in ${formatNumber(t.seconds)} s.`
        : part ? `Läuft nur teilweise auf der Grafikkarte (${Math.round(t.gpu_share * 100)} %). Das Modell ist zu groß für den VRAM, der Rest läuft langsam auf der CPU.`
        : `Läuft auf der CPU (${formatNumber(t.total_gb)} GB im Arbeitsspeicher). Das funktioniert, ist aber deutlich langsamer.`),
        gpu ? "" : gpuHelp());
    } catch (e) { outcome.replaceChildren(el("div", { class: "box error" }, e.message)); }
    button.disabled = false; button.textContent = "Test wiederholen";
  } }, "Test starten");
  k.append(el("div", { class: "row" }, button, el("span", { class: "empty mono" }, tag)), outcome);
  footerButtons(k);
}
function command(text) {
  const button = el("button", { class: "btn small", style: "position:absolute;top:8px;right:8px", onclick: async () => { await navigator.clipboard?.writeText(text); button.textContent = "kopiert"; setTimeout(() => button.textContent = "Kopieren", 1500); } }, "Kopieren");
  return el("div", { style: "position:relative" }, el("pre", {}, text), button);
}
function gpuHelp() {
  const container = settings.ollama_url === "http://ollama:11434", recognized = settings.detected || {};
  if (!container) return el("div", { class: "box info" }, el("b", {}, "Ollama läuft außerhalb dieses Containers"),
    el("p", { style: "margin:6px 0 0" }, "Prüfe auf dem Rechner mit Ollama, ob die Grafikkarte erkannt wird (", el("code", {}, "ollama ps"), " zeigt „GPU“ oder „CPU“). Bei NVIDIA hilft meist ein aktueller Treiber."));
  if (recognized.vendor !== "nvidia") return el("div", { class: "box info" }, el("b", {}, "Schneller mit Grafikkarte"),
    el("p", { style: "margin:6px 0 0" }, "Mac (Apple-Chip) oder AMD-Karte: Ollama direkt installieren (", el("a", { href: "https://ollama.com/download", target: "_blank", rel: "noopener" }, "ollama.com/download"), ") und in Schritt 2 „Ollama auf diesem Rechner“ wählen. Ohne Grafikkarte bleibt es bei der CPU – dafür sind die kleinen Modelle gedacht."));
  return el("div", { class: "box info" },
    el("b", {}, `So nutzt Ollama deine ${recognized.name || "NVIDIA-Karte"}`),
    el("p", { style: "margin:6px 0" }, "1. Einmalig das NVIDIA Container Toolkit installieren und bei Docker anmelden (Terminal):"),
    command("sudo pacman -S nvidia-container-toolkit      # Arch\n# Ubuntu/Debian/Fedora: siehe Link unten\nsudo nvidia-ctk runtime configure --runtime=docker\nsudo systemctl restart docker"),
    el("p", { style: "margin:4px 0 8px;font-size:14px" }, "Andere Systeme: ", el("a", { href: "https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html", target: "_blank", rel: "noopener" }, "Installationsanleitung von NVIDIA"), ". Windows: Docker Desktop mit WSL2 bringt es mit."),
    el("p", { style: "margin:6px 0" }, "2. Im Projektordner die GPU in der Datei ", el("code", {}, ".env"), " einschalten und neu starten:"),
    command("sed -i 's/^# COMPOSE_FILE=/COMPOSE_FILE=/' .env\ndocker compose up -d"),
    el("p", { style: "margin:4px 0 0;font-size:14px" }, "Ohne Terminal: ", el("code", {}, ".env"), " im Editor öffnen und das ", el("code", {}, "#"), " vor ", el("code", {}, "COMPOSE_FILE"), " löschen. Danach hier „Test wiederholen“."));
}

/* ---------- 6 Grader ---------- */
function grader(k) {
  k.append(el("h2", {}, "Prüfer (optional)"),
    el("p", { class: "subtitle" }, "Ein starkes Cloud-Modell beurteilt als Gutachter, wie gut die lokalen Modelle bewertet haben. Jede OpenAI-kompatible API funktioniert. Ohne Schlüssel bleiben die gespeicherten Prüfer-Ergebnisse sichtbar."));
  const TEMPLATES = { "OpenRouter": "https://openrouter.ai/api/v1/chat/completions", "OpenAI": "https://api.openai.com/v1/chat/completions", "Eigene Adresse": "" };
  const provider = el("select", {}, Object.keys(TEMPLATES).map((n) => el("option", { value: n, selected: TEMPLATES[n] === settings.grader_url }, n)));
  if (!Object.values(TEMPLATES).includes(settings.grader_url)) provider.value = "Eigene Adresse";
  const url = el("input", { value: settings.grader_url }), model = el("input", { value: settings.grader_model });
  const key = el("input", { type: "password", autocomplete: "off", placeholder: settings.grader_key_set ? "gespeichert – leer lassen, um ihn zu behalten (gilt nur für diese Adresse)" : "sk-…" });
  provider.onchange = () => { if (TEMPLATES[provider.value]) url.value = TEMPLATES[provider.value]; if (provider.value === "OpenAI" && model.value.includes("/")) model.value = "gpt-4.1-mini"; };
  const outcome = el("div");
  k.append(el("div", { class: "row" }, el("label", { class: "field", style: "flex:0 0 190px" }, el("span", {}, "Anbieter"), provider), el("label", { class: "field" }, el("span", {}, "Adresse"), url)),
    el("label", { class: "field" }, el("span", {}, "Modell"), model),
    settings.grader_key_from_env ? el("div", { class: "box info" }, "Der Schlüssel kommt aus der Umgebung (PRUEFER_API_KEY in .env).")
      : el("label", { class: "field" }, el("span", {}, "API-Schlüssel"), key),
    el("p", { class: "empty", style: "font-size:14px;margin:0" }, "Der Schlüssel bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben. Er gilt nur für diese Adresse – wechselst du sie, gib ihn neu ein. Für jede Prüfung gehen Aufgabe, Musterlösung und Antworten an diesen Anbieter (keine echten personenbezogenen Daten verwenden) und kosten dort meist Bruchteile eines Cents."),
    el("div", { class: "row", style: "margin-top:12px" },
      el("button", { class: "btn", onclick: async () => { outcome.replaceChildren(loadingHint("teste Verbindung …"));
        try { await save(); const t = await api("/api/setup/grader-test", {}); outcome.replaceChildren(el("div", { class: "box ok" }, `Verbunden (${formatNumber(t.seconds)} s). Antwort: „${t.answer || "–"}“`)); }
        catch (e) { outcome.replaceChildren(el("div", { class: "box error" }, e.message)); } } }, "Speichern & testen"),
      settings.grader_key_set && !settings.grader_key_from_env ? el("button", { class: "btn", onclick: async () => { await saveSettings({ grader_key_delete: true }); showTab(step); } }, "Schlüssel löschen") : null),
    outcome);
  const save = () => saveSettings({ grader_url: url.value.trim(), grader_model: model.value.trim(), ...(key.value.trim() ? { grader_key: key.value.trim() } : {}) });
  footerButtons(k, { onNext: save });
}

/* ---------- Reset (settings only), confirmed twice ---------- */
function reset(k) {
  k.append(el("h2", {}, "Alles zurücksetzen"),
    el("p", { class: "subtitle" }, "Setzt die App auf den Zustand nach der Installation zurück. Danach startet der Einrichtungsassistent von vorn."),
    el("div", { class: "reset-list" },
      el("div", { class: "remove" }, el("b", {}, "Wird gelöscht"),
        el("ul", {}, el("li", {}, "alle Einstellungen (Verbindung, Hardware, Sicherheit, Werkzeuge)"), el("li", {}, "gespeicherte Schlüssel (Prüfer, Kaggle)"),
          el("li", {}, "alle eigenen Datensätze"), el("li", {}, "alle Ergebnisse und Läufe"))),
      el("div", { class: "kept" }, el("b", {}, "Bleibt erhalten"),
        el("ul", {}, el("li", {}, "die in Ollama installierten Modelle"), el("li", {}, "der mitgelieferte Demo-Datensatz")))));
  const section = el("div");
  const first = el("button", { class: "btn reset-btn", onclick: () => {
    first.hidden = true;
    const input = el("input", { placeholder: "zurücksetzen", autocomplete: "off", spellcheck: false });
    const error = el("div");
    const goButton = el("button", { class: "btn reset-final", disabled: true, onclick: async () => {
      goButton.disabled = true; error.replaceChildren(loadingHint("setze zurück …"));
      try {
        await api("/api/setup/reset", { confirmation: input.value });
        Object.keys(localStorage).filter((x) => x.startsWith("mv-")).forEach((x) => localStorage.removeItem(x));
        if (EMBEDDED) window.parent.postMessage({ kind: "restart" }, location.origin);
        else location.href = "/";
      } catch (e) { goButton.disabled = false; error.replaceChildren(el("div", { class: "box error", style: "margin-top:8px" }, e.message)); }
    } }, "Endgültig zurücksetzen");
    input.oninput = () => { goButton.disabled = input.value.trim().toLowerCase() !== "zurücksetzen"; };
    input.onkeydown = (ev) => { if (ev.key === "Enter" && !goButton.disabled) goButton.click(); };
    section.replaceChildren(el("div", { class: "box error", style: "margin-top:14px" },
      el("b", {}, "Sicher? Das lässt sich nicht rückgängig machen."),
      el("div", { style: "margin:8px 0 6px" }, "Zur Bestätigung ", el("code", {}, "zurücksetzen"), " eintippen:"),
      el("div", { class: "row" }, el("label", { class: "field", style: "flex:1" }, input), goButton,
        el("button", { class: "btn", onclick: () => showTab(step) }, "Abbrechen")), error));
    input.focus();
  } }, "Alles zurücksetzen …");
  k.append(el("div", { style: "margin-top:16px" }, first), section);
}

/* ---------- Kaggle (settings only) ---------- */
function kaggle(k) {
  k.append(el("h2", {}, "Kaggle (optional)"),
    el("p", { class: "subtitle" }, "Öffentliche Kaggle-Datensätze lädst du im Daten-Tab ohne Zugang. Nur für private Datensätze trägst du hier deinen API-Token ein."));
  const user = el("input", { value: settings.kaggle_user || "", placeholder: "Kaggle-Benutzername", autocomplete: "off" });
  const key = el("input", { type: "password", autocomplete: "off", placeholder: settings.kaggle_set ? "gespeichert – leer lassen, um ihn zu behalten" : "Key aus kaggle.json" });
  const file = el("input", { type: "file", accept: ".json,application/json", style: "display:none", onchange: async () => {
    try { const j = JSON.parse(await file.files[0].text()); if (j.username) user.value = j.username; if (j.key) key.value = j.key; }
    catch { alert("Das ist keine gültige kaggle.json."); } } });
  k.append(
    el("div", { class: "box info" }, "Token erzeugen: kaggle.com → Settings → API → „Create New Token“. Die geladene kaggle.json kannst du direkt hier einlesen."),
    el("div", { class: "row", style: "margin:12px 0" }, el("button", { class: "btn", onclick: () => file.click() }, "kaggle.json einlesen"), file),
    el("label", { class: "field" }, el("span", {}, "Benutzername"), user),
    el("label", { class: "field" }, el("span", {}, "Key"), key),
    el("p", { class: "empty", style: "font-size:14px;margin:0" }, "Der Key bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben."),
    settings.kaggle_set ? el("div", { class: "row", style: "margin-top:12px" }, el("button", { class: "btn", onclick: async () => { await saveSettings({ kaggle_delete: true }); showTab(step); } }, "Zugang löschen")) : "");
  footerButtons(k, { onNext: () => saveSettings({ kaggle_user: user.value.trim(), ...(key.value.trim() ? { kaggle_key: key.value.trim() } : {}) }) });
}

/* ---------- 7 Security ---------- */
function toggle(caption, value, on, out) {
  const cb = el("input", { type: "checkbox", checked: value }), text = el("small"), condition = el("span", { class: "state" });
  const updated = () => { text.textContent = cb.checked ? on : out; condition.textContent = cb.checked ? "AN" : "AUS"; condition.className = "state " + (cb.checked ? "on" : "off"); };
  cb.onchange = updated; updated();
  return { cb, el: el("label", { class: "switch" }, el("span", { class: "text" }, el("b", {}, caption), text), cb, el("span", { class: "right-s" }, el("span", { class: "toggle" }), condition)) };
}
function security(k) {
  k.append(el("h2", {}, "Sicherheit"),
    el("p", { class: "subtitle" }, "Die Oberfläche hat kein Login und ist nur auf diesem Rechner erreichbar. Mit diesen Schaltern legst du fest, was sie darf."));
  const s1 = toggle("Modelle über die Oberfläche verwalten", settings.manage_models,
    "Hier im Assistenten (Schritt Modelle) kannst du Modelle von Hugging Face suchen und installieren.",
    "Modelle installierst du nur noch hier im Assistenten (Basismodelle) oder im Terminal mit „ollama pull“.");
  const s2 = toggle("Code in Antworten ausführen", settings.run_code,
    "Code in Antworten wird im Modus „Mit Werkzeugen“ gestartet und getestet (höchstens 3 Sekunden, 512 MB, keine weiteren Prozesse). Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.",
    "Code wird nie gestartet – das Modell bewertet ihn nur. Empfohlen, vor allem bei Datensätzen aus fremder Quelle.");
  k.append(s1.el, s2.el,
    el("details", {}, el("summary", {}, "Von anderen Geräten im Netz zugreifen?"),
      el("p", { style: "font-size:15px" }, "Nur hinter einem Zugang mit Login (Reverse-Proxy oder VPN). Dann in ", el("code", {}, ".env"), " die Zeilen ", el("code", {}, "BIND=0.0.0.0"), " und ", el("code", {}, "ERLAUBTE_HOSTS"), " (mit dem Host-Namen) setzen und neu starten.")));
  footerButtons(k, { onNext: () => saveSettings({ manage_models: s1.cb.checked, run_code: s2.cb.checked }) });
}

/* ---------- 8 Done ---------- */
function done(k) {
  const o = current(), ok = o?.ok, installedList = o?.models || [], recognized = settings.detected || {};
  const base = settings.base_models.filter((m) => installedList.includes(m.tag)).map((m) => m.name), extra = installedList.filter((t) => !settings.base_models.some((m) => m.tag === t)).length;
  const row = (statusInfo, caption, text) => el("div", { class: "status" }, el("i", { class: "p " + statusInfo }), el("b", {}, caption), el("span", {}, text));
  const gpuText = gpuTest ? (gpuTest.gpu_share >= 0.99 ? "Modelle laufen auf der Grafikkarte" : gpuTest.gpu_share > 0 ? "Modelle laufen teilweise auf der CPU" : "Modelle laufen auf der CPU (langsam)") : "noch nicht getestet";
  k.append(el("h2", {}, ok ? "Alles bereit" : "Bereit – ohne Live-Funktionen"),
    el("p", { class: "subtitle" }, ok ? "So ist dein Modellvergleich eingerichtet:" : "Ollama ist nicht verbunden. Du kannst Daten ansehen; Benchmark und Chat brauchen Ollama."),
    el("div", { class: "status-list" },
      row(ok ? "ok" : "warn", "Ollama", ok ? `verbunden · Version ${o.version}` : "nicht verbunden"),
      row(settings.vram_gb ? "ok" : "", "Grafikkarte", (settings.gpu_name || recognized.name || (settings.vram_gb ? "Grafikkarte" : "keine")) + (settings.vram_gb ? ` · ${formatNumber(settings.vram_gb, 0)} GB` : "") + " · " + gpuText),
      row(installedList.length ? "ok" : "warn", "Modelle", installedList.length ? (base.join(", ") || "") + (extra ? `${base.length ? " + " : ""}${extra} weitere` : "") : "keine installiert"),
      row(settings.grader_key_set ? "ok" : "", "Prüfer", settings.grader_key_set ? `aktiv · ${settings.grader_model}` : "aus – gespeicherte Urteile bleiben sichtbar"),
      row("ok", "Sicherheit", `nur dieser Rechner · Modelle verwalten ${settings.manage_models ? "an" : "aus"} · Code ausführen ${settings.run_code ? "an" : "aus"}`)),
    el("div", { class: "section" }, "Als Nächstes"),
    el("div", { class: "next-cards" },
      card(1, "Daten wählen", "Demo-Daten nutzen oder eigene Fragen laden – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank.", "Daten öffnen", "/#data"),
      card(2, "Modelle vergleichen", "Im Tab „Benchmark“ Modelle auswählen und starten – die Rangliste zeigt, welches am besten bewertet.", "Benchmark öffnen", "/#benchmark", !ok),
      card(3, "Chatten und testen", "Einzelne Aufgaben bewerten lassen oder frei chatten, mehrere Modelle nebeneinander.", "Chat öffnen", "/#chat", !ok)),
    el("p", { class: "empty", style: "font-size:14px;margin:14px 0 0" }, "Alle Einstellungen öffnest du jederzeit über das Zahnrad oben rechts."));
  footerButtons(k, { next: "Los geht's", onNext: async () => { await saveSettings({ setup_done: true }); history.replaceState(null, "", "/setup"); toApp("/"); return false; } });
}
function card(index, caption, text, button, target, disabled) {
  return el("div", {}, el("span", { class: "nr" }, index), el("b", {}, caption), el("small", {}, text),
    el("button", { class: "btn", disabled, onclick: async () => { await saveSettings({ setup_done: true }); toApp(target); } }, button));
}

/* embedded in the app as a dialog? Then "back to app"/Esc closes the dialog instead of navigating */
const EMBEDDED = window.parent !== window;
function toApp(target = "/") {
  if (EMBEDDED) window.parent.postMessage({ kind: "setup-done", target }, location.origin);
  else location.href = target;
}
if (EMBEDDED) {
  document.body.classList.add("embedded");
  $("#close-x").hidden = false; $("#close-x").onclick = () => toApp(null);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !document.querySelector("select:open")) toApp(null); });
}
$("#step-card").replaceChildren(loadingHint("lese die Einstellungen …"));
// the Ollama search runs in the background (can take a few seconds in a container) – the page does not wait for it
const ollamaSearchDone = api("/api/setup/search").then((x) => { ollamaSearch = x; }).catch(() => { ollamaSearch = { candidates: [] }; });
api("/api/settings").then(async (e) => { settings = e; $("#to-dashboard").hidden = !settings.setup_done || EMBEDDED;
  SETTINGS_MODE = settings.setup_done && location.hash !== "#wizard" && !/^#\d+$/.test(location.hash);
  if (SETTINGS_MODE) { document.title = "Einstellungen · Modellvergleich"; $("#page-title").textContent = "Einstellungen"; $("#frame").classList.add("settings"); }
  if (SETTINGS_MODE) showTab(Math.max(1, STEPS.findIndex((s) => s.id === location.hash.slice(1))));
  else showTab((parseInt(location.hash.slice(1)) || 1) - 1); })
  .catch((e) => $("#step-card").replaceChildren(el("div", { class: "box error" }, "Server nicht erreichbar: " + e.message)));
