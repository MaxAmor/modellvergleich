"use strict";
// Settings dialog (setup page in an iframe) and app start. Loaded last.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Setup & settings as a dialog over the app ---------- */
function openSettings(section = "") {
  let d = $("#settings-window");
  if (!d) {
    d = el("dialog", { id: "settings-window", class: "settings-window" });
    d.addEventListener("close", async () => { d.replaceChildren(); await afterSettings(); });
    document.body.append(d);
  }
  const frame = el("iframe", { src: "/setup" + (section ? "#" + section : ""), title: "Einstellungen" });
  d.replaceChildren(frame);
  if (!d.open) d.showModal();
  frame.addEventListener("load", () => frame.contentWindow.focus());
}
let returnTarget = null;
window.addEventListener("message", (ev) => {
  const d = $("#settings-window");
  if (ev.origin !== location.origin || !d || ev.source !== d.querySelector("iframe")?.contentWindow) return;
  if (ev.data?.kind === "setup-done") { returnTarget = ev.data.target; d.close(); }
  if (ev.data?.kind === "restart") { Object.keys(localStorage).filter((x) => x.startsWith("mv-")).forEach((x) => localStorage.removeItem(x)); location.href = "/"; }
});
async function afterSettings() {   // settings may have changed: reload everything without reloading the page
  state.settings = await api("api/settings").catch(() => state.settings);
  setSystemPrompt();
  await loadStatus(); await loadDatasets();
  const target = tabFromHash("#" + ((returnTarget || "").split("#")[1] || "")); returnTarget = null;
  if (target) showTab(target); else render();
}
$("#settings-button").onclick = (ev) => { ev.preventDefault(); openSettings(); };

/* ---------- Start ---------- */
// URL hashes: #benchmark, #chat, #models, #data (+ #settings, #tools, #add-model, #import-*); old German hashes still work
const LEGACY_HASHES = { "#vergleich": "#benchmark", "#modelle": "#models", "#daten": "#data", "#einstellungen": "#settings", "#werkzeuge": "#tools", "#modell-hinzufuegen": "#add-model" };
const tabFromHash = (hash) => { const id = "tab-" + (LEGACY_HASHES[hash] || hash).slice(1); return hash.length > 1 && document.getElementById(id) ? id : null; };
(async () => {
  state.settings = await api("api/settings").catch(() => ({ show_demo: true }));
  setSystemPrompt();
  await loadStatus(); await loadDatasets();
  const anchor = LEGACY_HASHES[location.hash] || location.hash;
  showTab(anchor.startsWith("#import") ? "tab-data" : tabFromHash(anchor) || "tab-benchmark");
  if (anchor === "#add-model") { showTab("tab-models"); openModelWindow(); }
  refreshDownloads();
  if (!state.settings.setup_done) openSettings();            // first start: setup wizard as a dialog
  else if (anchor === "#settings") openSettings();
  if (anchor === "#tools") openToolsDialog();
  ({ "#import-hf": importHuggingFace, "#import-kaggle": importKaggle, "#import-link": importUrl, "#import-db": importDatabase })[anchor]?.();
  setInterval(async () => { const fingerprint = () => (state.status.models || []).join() + JSON.stringify(state.status.load_error || {}), before = fingerprint(); await loadStatus(); if (fingerprint() !== before) render(); }, 20000);
})();
