"use strict";
/* ---------- Helfer ---------- */
const $ = (s) => document.querySelector(s);
const el = (tag, attr = {}, ...kinder) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) e[k] = v; else if (k === "html") e.innerHTML = v; else e.setAttribute(k, v === true ? "" : v); }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const lade = (text, gross = true) => el("div", { class: "lade" + (gross ? " gross" : "") }, text);
const MONATE = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];
const datumChip = (iso) => {   // Alter eines Modells: neue sind meist deutlich besser als alte
  if (!iso) return null;
  const d = new Date(iso), monate = (Date.now() - d) / 2.63e9;
  return { text: (monate < 4 ? "neu · " : "") + MONATE[d.getMonth()] + " " + d.getFullYear(), cls: "mw-datum" + (monate < 4 ? " neu" : monate > 24 ? " alt" : ""),
    title: "Auf Hugging Face seit " + d.toLocaleDateString(LOC()) + (monate > 24 ? " – älteres Modell, neuere sind meist besser" : "") };
};
const LOC = () => window.SPRACHE?.locale || "de-DE";   // Zahlenformat passend zur Sprache der Oberfläche
const zahl = (x, n = 1) => x == null ? "–" : Number(x).toLocaleString(LOC(), { minimumFractionDigits: n, maximumFractionDigits: n });
const pz = (x) => x == null ? "–" : Math.round(x * 100) + " %";
const P = { pfeil: '<path d="M5 12h14M13 6l6 6-6 6"/>', zahnrad: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', runter: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  pokal: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
  hoch: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', speicher: '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M8 7V4M12 7V4M16 7V4M8 20v-3M12 20v-3M16 20v-3"/>',
  buch: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/>', gehirn: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  stift: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', birne: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
  werkzeug: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>', liste: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  rechner: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>', schloss: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  bild: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  muell: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  waage: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>', datei: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', neu: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>' };
const ic = (n) => `<svg class="i" viewBox="0 0 24 24">${P[n] || ""}</svg>`;
document.querySelectorAll("[data-i]").forEach((e) => e.outerHTML = ic(e.dataset.i));
async function api(pfad, body) {
  const r = await fetch(pfad, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.fehler || "Fehler " + r.status); return j;
}
async function stream(pfad, body, jeZeile, signal) {
  const r = await fetch(pfad, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler || "Fehler " + r.status);
  const leser = r.body.getReader(), dec = new TextDecoder(); let rest = "";
  for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dec.decode(value, { stream: true });
    const z = rest.split("\n"); rest = z.pop(); for (const x of z) if (x.trim()) jeZeile(JSON.parse(x)); }
  if (rest.trim()) jeZeile(JSON.parse(rest));
}
const MODI = {
  blind: { name: "Nur Aufgabe", kurz: "Bewertet ohne Lösung", icon: "datei" },
  werkzeuge: { name: "Mit Werkzeugen", kurz: "Löst selbst, prüft Rechnungen", icon: "werkzeug" },
  bild: { name: "Mit Bild", kurz: "Echtes Bild statt Beschreibung", icon: "bild" },
  muster: { name: "Mit Musterlösung", kurz: "Lösung im Prompt – Obergrenze", icon: "buch" },
  antwort: { name: "Direkt", kurz: "Beantwortet die Frage selbst", icon: "chat" },
  denken: { name: "Mit Reasoning", kurz: "Denkt erst nach, dann Antwort (Thinking)", icon: "gehirn" },
  rechner: { name: "Mit Werkzeugen", kurz: "Darf einen Rechner benutzen", icon: "rechner" } };
const BEW_MODI = ["blind", "denken", "werkzeuge", "bild", "muster"], FRAGEN_MODI = ["antwort", "denken", "rechner"];
const MODUS_IDS = Object.keys(MODI);
const istFragen = (ds) => ds?.typ === "fragen";
const WERTUNG_TEXT = { auswahl: "Multiple Choice", zahl: "Zahl", enthaelt: "kurze Antwort", exakt: "exakt", ki: "freie Antwort" };
const FARBEN = ["#2a78d6", "#eb6834", "#1baf7a", "#e09b00", "#e87ba4", "#6250d6", "#3b9fbf", "#9a6b2f", "#e34948", "#008300"];
const BASIS = { "qwen3.5:2b": "Qwen 3.5 · 2B", "gemma4:e4b": "Gemma 4 · E4B", "qwen3.5:9b": "Qwen 3.5 · 9B", "qwen3:14b": "Qwen 3 · 14B" };
const name = (tag) => BASIS[tag] || (() => { const t = tag.replace(/^hf\.co\//, ""); const [r, q] = t.split(":"); return r.split("/").pop().replace(/-GGUF$/i, "").replace(/[-_]/g, " ") + (q && q !== "latest" ? " · " + q : ""); })();
const farbeCache = {};
const farbe = (tag) => farbeCache[tag] || (farbeCache[tag] = FARBEN[Object.keys(farbeCache).length % FARBEN.length]);
// Echtes Hersteller-Logo von Hugging Face (über den eigenen Server, zwischengespeichert); ohne Internet bleiben die Buchstaben
const FAMILIE_ORG = [[/qwen|qwq/i, "Qwen"], [/gemma|codegemma/i, "google"], [/llama/i, "meta-llama"], [/mistral|ministral|magistral|devstral|mixtral|codestral/i, "mistralai"],
  [/\bphi/i, "microsoft"], [/deepseek/i, "deepseek-ai"], [/granite/i, "ibm-granite"], [/lfm/i, "LiquidAI"], [/smollm/i, "HuggingFaceTB"], [/olmo/i, "allenai"],
  [/nemotron/i, "nvidia"], [/glm/i, "zai-org"], [/exaone/i, "LGAI-EXAONE"], [/falcon/i, "tiiuae"], [/ernie/i, "baidu"], [/kimi/i, "moonshotai"],
  [/minicpm/i, "openbmb"], [/internlm/i, "internlm"], [/gpt-oss/i, "openai"], [/command|aya/i, "CohereLabs"], [/hermes/i, "NousResearch"], [/\bl[ia]ng\b|ming/i, "inclusionAI"]];
const HF_ORG_NAME = { alibaba: "Qwen", google: "google", meta: "meta-llama", microsoft: "microsoft", mistral: "mistralai", ibm: "ibm-granite", deepseek: "deepseek-ai" };
const logoOrg = (...texte) => {
  const t = texte.filter(Boolean).join(" ");
  for (const [re, org] of FAMILIE_ORG) if (re.test(t)) return org;
  const m = t.match(/(?:hf\.co\/)?([A-Za-z0-9][\w.-]*)\/[\w.-]+/); if (m) return m[1];
  const h = HF_ORG_NAME[(texte[texte.length - 1] || "").toLowerCase().split(/[ ·]/)[0]]; return h || null;
};
const LOGO = { da: new Set((() => { try { return JSON.parse(localStorage.getItem("mv-logos")) || []; } catch { return []; } })()), fehlt: new Set() };
const logoMerken = (org) => { if (LOGO.da.has(org)) return; LOGO.da.add(org); try { localStorage.setItem("mv-logos", JSON.stringify([...LOGO.da])); } catch {} };   // schon geladene / fehlende Logos: Zeilen, die sekündlich neu gezeichnet werden, flackern sonst
const mitLogo = (span, org) => {
  if (!org || LOGO.fehlt.has(org)) return span;
  if (LOGO.da.has(org)) span.classList.add("mit-logo");
  span.append(el("img", { src: "api/logo?org=" + encodeURIComponent(org), alt: "", class: LOGO.da.has(org) ? "da" : "",
    onload: function () { logoMerken(org); this.classList.add("da"); span.classList.add("mit-logo"); }, onerror: function () { LOGO.fehlt.add(org); LOGO.da.delete(org); span.classList.remove("mit-logo"); this.remove(); } }));
  return span;
};
Object.keys(BASIS).forEach(farbe);
const notenText = (n) => n == null ? "–" : String(n);

/* ---------- Zustand ---------- */
const S = { einst: {}, status: { ok: false, modelle: [] }, datensaetze: [], ds: localStorage.getItem("mv-ds") || "demo", aufgaben: {}, tab: null };
const sichtbareDs = () => S.datensaetze.filter((d) => d.id !== "demo" || S.einst.demo);
const aktuellerDs = () => sichtbareDs().find((d) => d.id === S.ds);

async function ladeStatus() {
  try { S.status = await api("api/status"); } catch { S.status = { ok: false, modelle: [] }; }
  $("#status .punkt").className = "punkt " + (S.status.ok ? "an" : "aus");
  const gpuKurz = (n) => String(n || "").replace(/^NVIDIA\s+|GeForce\s+|\s+(Laptop|Mobile)\s+GPU$|\s+GPU$/gi, "").trim() || n;
  $("#status-text").replaceChildren(S.status.ok ? el("b", {}, gpuKurz(S.status.gpu)) : "Ollama nicht verbunden");
  $("#status").title = S.status.ok ? `${S.status.gpu} – Verbindung zu Ollama und Grafikkarte` : "Verbindung zu Ollama und Grafikkarte";
  $("#status").title = S.status.ok ? `Ollama verbunden · ${S.status.modelle.length} Modelle installiert` : "Ollama nicht erreichbar – siehe Einrichtung";
}
/* Datensatz entfernen – Rückfrage im App-Fenster statt Browser-Dialog */
function datensatzEntfernen(d) {
  const f = $("#fenster"); AB.offen = null; f.classList.remove("breit"); f.style.setProperty("--nf", "#c0392b");
  const anzahl = istFragen(d) ? `${d.aufgaben} Fragen` : `${d.aufgaben} Aufgaben und ${d.antworten} Antworten`;
  const status = el("div");
  const ja = el("button", { class: "knopf rot", onclick: async () => {
    ja.disabled = true; status.replaceChildren(lade("entferne …", false));
    try {
      await api("api/arena/datensatz-loeschen", { datensatz: d.id });
      delete S.aufgaben[d.id]; if (DT.meldung?.text?.includes(`„${d.name}“`)) DT.meldung = null;
      if (S.ds === d.id) { S.ds = null; localStorage.removeItem("mv-ds"); }
      f.close(); await ladeDatensaetze(); if (S.ds) localStorage.setItem("mv-ds", S.ds); zeichne();
    } catch (e) { ja.disabled = false; status.replaceChildren(el("div", { class: "box fehler" }, e.message)); } } }, "Entfernen");
  f.replaceChildren(el("div", { class: "f-kopf" }, el("span", { class: "ic", html: ic("muell") }),
      el("div", {}, el("h2", {}, `„${d.name}“ entfernen?`), el("small", {}, "Das lässt sich nicht rückgängig machen.")),
      el("button", { class: "zu", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "f-inhalt" },
      el("p", { style: "margin:0;font-size:15px;line-height:1.5" }, `Gelöscht werden die ${anzahl} sowie alle Ergebnisse der Modelle in diesem Datensatz. Die Modelle selbst bleiben installiert.`),
      status, el("div", { class: "ds-frage-fuss" }, el("button", { class: "knopf", onclick: () => f.close() }, "Abbrechen"), ja)));
  if (!f.open) f.showModal();
}
async function ladeDatensaetze() {
  const j = await api("api/arena?datensatz=" + encodeURIComponent(S.ds)).catch(() => null);
  if (!j) return;
  S.arena = j; S.datensaetze = j.datensaetze;
  const sicht = sichtbareDs();
  if (!sicht.some((d) => d.id === S.ds)) S.ds = sicht[0]?.id || null;
  if (j.datensatz !== S.ds && S.ds) S.arena = await api("api/arena?datensatz=" + encodeURIComponent(S.ds));
}
async function waehleDs(id) { S.ds = id; localStorage.setItem("mv-ds", S.ds); AR.ds = new Set([S.ds]); localStorage.setItem("mv-ds-auswahl", JSON.stringify([S.ds])); await ladeDatensaetze(); zeichne(); }
async function setzeDemo(an) { S.einst = await api("api/einstellungen", { demo: an }); setzeSystem(); await ladeDatensaetze(); zeichne(); }
// Datensatz-Auswahl für den Chat (Vergleich und Daten haben ihre eigenen Listen)
const dsAuswahl = () => { const sicht = sichtbareDs();
  return el("label", { class: "ch-ds" }, el("span", {}, "Datensatz"),
    el("select", { disabled: !!S.arena?.job?.laeuft || sicht.length < 2, onchange: (ev) => waehleDs(ev.target.value) },
      [el("button", {}, el("selectedcontent")), ...sicht.map((d) => el("option", { value: d.id, selected: d.id === S.ds, title: d.name },
        el("span", {}, d.name), el("span", { class: "ds-n" }, ` · ${istFragen(d) ? d.aufgaben + " Fragen" : d.antworten + " Antworten"}`)))])); };
async function aufgaben(ds) {
  if (!ds) return [];
  if (!S.aufgaben[ds]) S.aufgaben[ds] = (await api("api/datensatz?id=" + encodeURIComponent(ds))).aufgaben;
  return S.aufgaben[ds];
}

/* ---------- Tabs ---------- */
const seiten = [...document.querySelectorAll(".seite")];
seiten.forEach((s) => $("#tabs").append(el("button", { class: "tab", role: "tab", "data-ziel": s.id, onclick: () => zeige(s.id) }, s.dataset.titel)));
function zeige(id) {
  S.tab = id; seiten.forEach((s) => s.classList.toggle("aktiv", s.id === id));
  $("#tabs").querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", t.dataset.ziel === id));
  history.replaceState(null, "", "#" + id.slice(2)); zeichne();
}
function zeichne() {
  if (S.tab === "s-vergleich") zeichneArena(); else if (S.tab === "s-chat") zeichneChatLinks(); else if (S.tab === "s-modelle") zeichneModelleTab(); else if (S.tab === "s-daten") zeichneDaten();
}
// Sprache umgeschaltet (Einstellungen oder anderes Fenster): Texte übersetzt sprache.js; neu zeichnen für Zahlen- und Datumsformat
window.addEventListener("sprache", () => { document.querySelectorAll("#ar-links,#ar-rang,#ar-lauf").forEach((b) => { b._html = null; }); if (S.tab) zeichne(); });
const keinDatensatz = () => el("div", { class: "leerzustand" }, el("b", {}, "Noch kein eigener Datensatz"),
  "Lade im Tab „Daten“ eigene Fragen – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank – oder lade dort den Demo-Datensatz.",
  el("div", { style: "margin-top:14px" }, el("button", { class: "knopf primaer", onclick: () => zeige("s-daten") }, "Zu Daten")));

/* ---------- Arena ---------- */
const AR = { auswahl: new Set(JSON.parse(localStorage.getItem("mv-auswahl") || "[]")), modi: new Set(["blind"]), timer: null, meldung: null,
  ds: new Set(JSON.parse(localStorage.getItem("mv-ds-auswahl") || "[]")), mehr: { schluessel: "", daten: {} },
  fmodi: new Set(JSON.parse(localStorage.getItem("mv-fmodi") || '["antwort"]')), rangModus: (() => { try { return localStorage.getItem("mv-rang-modus") || "direkt"; } catch { return "direkt"; } })() };
/* Einstellungen für einen Lauf: Token-Grenze je Antwort. Höher = Denkmodelle werden seltener abgeschnitten,
   Läufe dauern länger und brauchen mehr Grafikspeicher (der Kontext wächst mit). */
const GRENZE_WAHL = { antwort: [1024, 2048, 4096, 8192, 16384], denken: [4096, 8192, 16384, 32768] }, GRENZE_STD = { antwort: 4096, denken: 16384 };
AR.grenzen = (() => {   // gespeicherte Werte auf die wählbaren einrasten (sonst zeigt die Auswahl etwas anderes, als gesendet wird)
  let g = {}; try { g = JSON.parse(localStorage.getItem("mv-grenzen") || "{}") || {}; } catch {}
  return Object.fromEntries(Object.keys(GRENZE_STD).map((k) => [k, GRENZE_WAHL[k].includes(+g[k]) ? +g[k] : GRENZE_WAHL[k].reduce((a, b) => Math.abs(b - (+g[k] || GRENZE_STD[k])) < Math.abs(a - (+g[k] || GRENZE_STD[k])) ? b : a)]));
})();
function laufEinstellungen() {
  const geaendert = Object.keys(GRENZE_STD).some((k) => AR.grenzen[k] !== GRENZE_STD[k]);
  const wahl = (k, titel, info) => el("label", { class: "le-zeile" }, el("span", {}, el("b", {}, titel), el("small", {}, info)),
    el("select", { onchange: (ev) => { AR.grenzen[k] = +ev.target.value; try { localStorage.setItem("mv-grenzen", JSON.stringify(AR.grenzen)); } catch {} zeichneArena(); } },
      GRENZE_WAHL[k].map((n) => el("option", { value: n, selected: AR.grenzen[k] === n }, n.toLocaleString(LOC()) + " Token" + (n === GRENZE_STD[k] ? " (Standard)" : "")))));
  return el("details", { class: "lauf-einst", open: !!AR.einstOffen, ontoggle: (ev) => { AR.einstOffen = ev.target.open; } },
    el("summary", {}, "Einstellungen für diesen Lauf", geaendert ? el("span", { class: "le-marke" }, "angepasst") : null),
    wahl("antwort", "Token-Grenze Direkt", "pro Antwort ohne Reasoning – Modelle, die immer nachdenken, brauchen mehr"),
    wahl("denken", "Token-Grenze Reasoning", "Gedanken + Antwort im Modus „Mit Reasoning“"),
    el("p", { class: "klein" }, "Höher: Modelle werden seltener mitten im Gedanken abgeschnitten, der Lauf dauert länger und braucht mehr Grafikspeicher. " +
      "Die Grenze fängt auch Endlosschleifen ab. Wird sie erhöht, rechnet der nächste Lauf nur die Antworten neu, die an der alten Grenze abgeschnitten wurden."),
    geaendert ? el("button", { class: "cl-link", onclick: () => { AR.grenzen = { ...GRENZE_STD }; try { localStorage.removeItem("mv-grenzen"); } catch {} zeichneArena(); } }, "Auf Standard zurücksetzen") : null);
}

/* Freie Antworten: mit oder ohne Prüfer-KI? Vor dem Start sichtbar, mit echtem Stand (Schlüssel, Limit, Restguthaben bei OpenRouter) */
AR.pruefer = (() => { try { return localStorage.getItem("mv-pruefer") !== "aus"; } catch { return true; } })();
AR.pst = null; AR.pstZeit = 0;
function prueferStand(frisch) {
  if (!frisch && AR.pst && Date.now() - AR.pstZeit < 30000) return;
  AR.pstZeit = Date.now();
  api("api/pruefer/stand" + (frisch ? "?frisch=1" : "")).then((d) => { const neu = JSON.stringify(d) !== JSON.stringify(AR.pst); AR.pst = d; if (neu && S.tab === "s-vergleich") { $("#ar-links")._html = null; zeichneArena(); } }).catch(() => {});
}
const prueferNutzbar = () => !!(AR.pst?.gesetzt && !AR.pst?.gesperrt);
// Markierung an Datensätzen mit freien Antworten: brauchen den Prüfer (gelb, wenn er gerade nicht verfügbar ist)
const brauchtPruefer = (d) => istFragen(d) && (d.wertungen || []).includes("ki");
function prueferMarke(d) {
  if (!brauchtPruefer(d)) return null;
  prueferStand(false);
  const ok = prueferNutzbar(), n = d.frei;
  const grund = !AR.pst ? "" : !AR.pst.gesetzt ? "Kein Prüfer-Schlüssel hinterlegt." : AR.pst.gesperrt || "";
  return el("span", { class: "ma-stand pruefer-marke" + (AR.pst && !ok ? " warn" : ""),
    title: (n ? `${n} von ${d.aufgaben} Fragen haben eine freie Antwort` : "Der Datensatz hat Fragen mit freier Antwort") +
      " – sicher bewerten kann sie nur die Prüfer-KI. " + (AR.pst && !ok ? "Gerade nicht verfügbar, ohne Prüfer wird nur geschätzt. " + grund : "") },
    AR.pst && !ok ? "braucht Prüfer" : "Prüfer");
}
const prueferAn = () => AR.pruefer && prueferNutzbar();
function prueferWahl(mitKi) {
  prueferStand(false);
  const st = AR.pst, nutzbar = prueferNutzbar(), an = prueferAn();
  const g = st?.guthaben, geld = (x) => "$" + zahl(x, 2);
  const info = !st ? "prüfe den Prüfer …"
    : !st.gesetzt ? "Kein Schlüssel hinterlegt (Zahnrad → Prüfer)."
    : st.gesperrt ? st.gesperrt
    : [el("span", { translate: "no" }, `${st.modell} · ${st.anbieter}`),
       g?.limit != null && g?.rest != null ? el("span", {}, `noch ${geld(g.rest)} von ${geld(g.limit)}`) : g?.verbraucht != null ? el("span", {}, `bisher ${geld(g.verbraucht)} verbraucht`) : null];
  const wahl = (wert, titel, text, aus) => el("button", { class: "pw-wahl" + ((wert ? an : !an) ? " an" : ""), disabled: aus, "aria-pressed": String(wert ? an : !an),
    onclick: () => { AR.pruefer = wert; try { localStorage.setItem("mv-pruefer", wert ? "an" : "aus"); } catch {} zeichneArena(); } },
    el("span", { class: "pw-punkt" }), el("span", {}, el("b", {}, titel), el("small", {}, text)));
  return el("div", { class: "pw" + (st && !nutzbar ? " warn" : "") },
    el("div", { class: "pw-kopf" }, el("b", {}, "Freie Antworten bewerten"),
      el("small", {}, `${mitKi.map((d) => d.name).join(", ")} ${mitKi.length === 1 ? "hat" : "haben"} Fragen ohne feste Antwortform.`)),
    wahl(true, "Mit Prüfer-KI", "Ein Cloud-Modell vergleicht jede Antwort mit der Soll-Lösung – genau, kostet beim Anbieter.", !nutzbar),
    wahl(false, "Ohne Prüfer", "Nur geschätzt über Wortüberlappung mit der Soll-Lösung – kostenlos, bei Rechenwegen ungenau.", false),
    el("div", { class: "pw-info" + (st && !nutzbar ? " fehler" : "") }, info,
      st?.gesetzt ? el("button", { class: "cl-link", onclick: () => prueferStand(true) }, "neu prüfen") : null));
}

/* Rangliste: alles zusammen („Gesamt“) oder jeder Durchlauf für sich („Läufe“) */
AR.rangSicht = (() => { try { return localStorage.getItem("mv-rang-sicht") === "laeufe" ? "laeufe" : "gesamt"; } catch { return "gesamt"; } })();
AR.laeufe = null; AR.laeufeZeit = 0; AR.laufOffen = new Set(); AR.laufDaten = {};
function sichtSchalter() {
  return el("span", { class: "rang-sicht", role: "group", "aria-label": "Ansicht der Ergebnisse" }, [["gesamt", "Gesamt", "Alle Ergebnisse je Modell und Datensatz zusammen"], ["laeufe", "Läufe", "Jeder Durchlauf für sich – mit seinen Einstellungen"]].map(([k, t, tip]) =>
    el("button", { class: AR.rangSicht === k ? "an" : "", title: tip, "aria-pressed": String(AR.rangSicht === k),
      onclick: () => { AR.rangSicht = k; try { localStorage.setItem("mv-rang-sicht", k); } catch {} $("#ar-rang")._html = null; zeichneArena(); } }, t)));
}
const STATUS_LAUF = { laeuft: ["läuft", "lauf-l"], fertig: ["fertig", "lauf-f"], angehalten: ["angehalten", "lauf-a"], fehler: ["Fehler", "lauf-e"] };
const datumZeit = (iso) => { try { return new Date(iso).toLocaleString(LOC(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };
const dauerText = (s) => s == null ? "" : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`;
async function zeichneLaeufe() {
  const box = $("#ar-rang"), job = S.arena?.job || {};
  const kopf = el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" }, sichtSchalter(), el("h2", { style: "margin:0;font-size:20px" }, "Läufe"),
    el("span", { class: "klein" }, "jeder Durchlauf für sich – nur seine eigenen Antworten"));
  if (!AR.laeufe || Date.now() - AR.laeufeZeit > (job.laeuft ? 4000 : 20000)) {
    AR.laeufeZeit = Date.now();
    try { AR.laeufe = await api("api/laeufe"); } catch { AR.laeufe = AR.laeufe || []; }
    for (const id of AR.laufOffen) if (job.laeuft && job.lauf_id === id) delete AR.laufDaten[id];   // laufenden Lauf frisch holen
  }
  const liste = AR.laeufe || [];
  if (!liste.length) { tausche(box, kopf, el("div", { class: "leerzustand" }, el("b", {}, "Noch keine Läufe"), "Ab jetzt wird jeder gestartete Benchmark hier mit seinen Einstellungen festgehalten.")); return; }
  const karten = liste.slice(0, 40).map((l, nr) => {
    const [st, cls] = STATUS_LAUF[l.ende || "angehalten"] || [l.ende, ""];
    const offen = AR.laufOffen.has(l.id), dauer = l.ende_zeit ? (new Date(l.ende_zeit) - new Date(l.start)) / 1000 : (Date.now() - new Date(l.start)) / 1000;
    const neu = Math.max(0, (l.i || 0) - (l.vorher || 0)), m = (l.modelle || []).length;
    const rang = laufRang(l), erster = rang?.[0];
    const einst = [
      ...(l.datensaetze || []).map((d) => (S.datensaetze.find((x) => x.id === d) || {}).name || d),
      ...(l.modi || []).map((k) => MODI[k]?.name || k),
      l.grenzen ? `Grenze ${tokText(l.grenzen.antwort)} / ${tokText(l.grenzen.denken)}` : null,
      l.pruefer === false ? "ohne Prüfer" : null, l.neu ? "komplett neu" : null].filter(Boolean);
    const laeuftJetzt = l.ende === "laeuft" || (job.laeuft && job.lauf_id === l.id);
    return el("div", { class: "lauf-karte " + cls + (offen ? " offen" : "") },
      el("button", { class: "lauf-kopf", "aria-expanded": String(offen), onclick: () => { offen ? AR.laufOffen.delete(l.id) : AR.laufOffen.add(l.id); $("#ar-rang")._html = null; zeichneLaeufe(); } },
        el("span", { class: "lauf-pfeil" }, "›"),
        el("span", { class: "lauf-zeit" }, el("b", {}, datumZeit(l.start)), el("small", {}, vorWann(l.start))),
        el("span", { class: "lauf-status " + cls }, st),
        erster ? el("span", { class: "lauf-sieger", title: "Bestes Modell dieses Laufs (Ø über die Datensätze)" }, el("small", {}, "vorne"), modellAv(erster.tag, "rang-av"), el("b", {}, name(erster.tag)), el("span", {}, pz(erster.schnitt)))
          : el("span", { class: "lauf-av" }, (l.modelle || []).slice(0, 8).map((t) => modellAv(t, "rang-av"))),
        el("span", { class: "lauf-zahlen" },
          el("span", {}, el("b", {}, String(m)), m === 1 ? " Modell" : " Modelle"),
          el("span", {}, el("b", {}, neu.toLocaleString(LOC())), " Antworten"),
          tokL(l, rang) != null ? el("span", { title: "In diesem Lauf erzeugte Token" }, el("b", {}, tokText(tokL(l, rang))), " Token") : null,
          l.rekonstruiert ? null : el("span", {}, el("b", {}, dauerText(dauer))))),
      el("button", { class: "weg lauf-weg", html: ic("muell"), disabled: !!job.laeuft,
        title: job.laeuft ? "Während ein Benchmark läuft, werden keine Läufe gelöscht" : "Lauf löschen – seine Antworten verschwinden auch aus der Gesamt-Rangliste",
        onclick: async (ev) => {
          ev.stopPropagation();
          if (!confirm(`Lauf vom ${datumZeit(l.start)} löschen? Seine ${neu.toLocaleString(LOC())} Antworten werden aus allen Ergebnissen entfernt – auch aus der Gesamt-Rangliste. Das lässt sich nicht rückgängig machen.`)) return;
          try { const r = await api("api/arena/lauf-loeschen", { id: l.id }); toast(`${(r.geloescht || 0).toLocaleString(LOC())} Antworten gelöscht`); } catch (e) { toast(e.message); }
          AR.laeufe = null; AR.laufDaten = {}; AR.laufOffen.delete(l.id); AR.mehr.schluessel = ""; $("#ar-rang")._html = null; await ladeDatensaetze(); zeichneArena(); } }),
      el("div", { class: "lauf-param" }, l.rekonstruiert ? el("span", { class: "rek", title: "Aus der Zeit vor der Lauf-Historie: alle älteren Antworten, deren Ergebnisdatei an diesem Tag begonnen wurde. Hat ein Modell später in derselben Datei weitergerechnet, steht das ebenfalls hier." }, "rekonstruiert") : null,
        einst.map((t) => el("span", {}, t))),
      offen ? laufTabelle(l) : null, l.fehler ? el("div", { class: "box fehler", style: "margin-top:8px" }, l.fehler) : null);
  });
  const summe = liste.reduce((a, l) => a + (tokL(l, AR.laufDaten[l.id] ? laufRang(l) : null) || 0), 0);
  if (summe) kopf.append(el("span", { class: "klein tok-gesamt", title: "Von allen Läufen zusammen erzeugte Token" }, `insgesamt ${tokText(summe)} Token erzeugt`));
  tausche(box, kopf, el("div", { class: "lauf-liste" }, karten));
}
// erzeugte Token eines Laufs: aus seinen gespeicherten Antworten, sonst der Zähler des Laufs
const tokL = (l, rang) => rang ? rang.reduce((a, r) => a + (r.tok || 0), 0) || null : (l.tok || null);
const vorWann = (iso) => {
  try { const s = (new Date(iso) - Date.now()) / 1000, f = new Intl.RelativeTimeFormat(LOC(), { numeric: "auto" });
    const a = Math.abs(s); return a < 3600 ? f.format(Math.round(s / 60), "minute") : a < 86400 ? f.format(Math.round(s / 3600), "hour") : f.format(Math.round(s / 86400), "day"); } catch { return ""; }
};
// Ergebnisse eines Laufs holen (zwischengespeichert; der laufende wird regelmäßig frisch geholt)
function laufDaten(l) {
  const d = AR.laufDaten[l.id];
  if (d === undefined) { AR.laufDaten[l.id] = null; api("api/lauf?id=" + encodeURIComponent(l.id)).then((x) => { AR.laufDaten[l.id] = x; $("#ar-rang")._html = null; if (AR.rangSicht === "laeufe") zeichneLaeufe(); }).catch(() => {}); }
  return d || null;
}
// Rangliste eines Laufs: je Modell und Modus die Trefferquote je Datensatz, Ø über die Datensätze, Token und Tempo
function laufRang(l) {
  const d = laufDaten(l); if (!d) return null;
  const dsL = d.datensaetze.filter((x) => x.zeilen.length), zeilen = {};
  for (const x of dsL) for (const z of x.zeilen) for (const [k, v] of Object.entries(z.modi)) {
    const r = zeilen[z.modell + "|" + k] ||= { tag: z.modell, modus: k, je: {}, n: 0, tok: 0, zeit: 0, abg: 0, gesch: 0, denk: null };
    const g = v.gesamt; r.je[x.datensatz] = g.treffer; r.n += g.anzahl || 0; r.tok += g.tokens_aus || 0; r.zeit += g.tok_s && g.tokens_aus ? g.tokens_aus / g.tok_s : 0;
    r.abg += g.abgeschnitten || 0; r.gesch += g.geschaetzt || 0;
    if (g.denkt_anteil != null && (k === "antwort" || k === "blind")) r.denk = { denkt: g.denkt_anteil, denkJe: g.denk_tokens_je, denkN: g.denk_gezaehlt };
  }
  return Object.values(zeilen).map((r) => { const w = Object.values(r.je).filter((t) => t != null); return { ...r, dsL, schnitt: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null, tokS: r.zeit ? r.tok / r.zeit : null }; })
    .sort((a, b) => (b.schnitt ?? -1) - (a.schnitt ?? -1));
}
// Antworten eines Modells aus einem Lauf löschen (der Lauf bleibt mit den übrigen Modellen)
function modellWeg(l, r) {
  const gesperrt = !!S.arena?.job?.laeuft;
  return el("button", { class: "weg modell-weg", html: ic("x"), disabled: gesperrt, "aria-label": "Antworten dieses Modells aus diesem Lauf löschen",
    title: gesperrt ? "Während ein Benchmark läuft, werden keine Läufe gelöscht" : "Antworten dieses Modells aus diesem Lauf löschen",
    onclick: async () => {
      if (!confirm(`Antworten von ${name(r.tag)} aus dem Lauf vom ${datumZeit(l.start)} löschen? Sie verschwinden auch aus der Gesamt-Rangliste. Das lässt sich nicht rückgängig machen.`)) return;
      try { const x = await api("api/arena/lauf-loeschen", { id: l.id, modell: r.tag }); toast(`${(x.geloescht || 0).toLocaleString(LOC())} Antworten gelöscht`); } catch (e) { toast(e.message); }
      AR.laeufe = null; AR.laufDaten = {}; AR.mehr.schluessel = ""; $("#ar-rang")._html = null; await ladeDatensaetze(); zeichneArena(); } });
}
function laufTabelle(l) {
  const rang = laufRang(l);
  if (!rang) return el("div", { class: "lauf-inhalt" }, lade("lädt Ergebnisse …", false));
  if (!rang.length) return el("div", { class: "lauf-inhalt" }, el("p", { class: "klein" }, "In diesem Lauf wurden keine neuen Antworten gespeichert (alles war schon gerechnet oder er wurde sofort angehalten)."));
  const dsL = rang[0].dsL, mehrModi = new Set(rang.map((r) => r.modus)).size > 1, maxT = Math.max(...rang.map((r) => r.schnitt || 0), 0.01);
  const dsName = (id) => { const n = (S.datensaetze.find((y) => y.id === id) || {}).name || id; return n.length > 20 ? n.slice(0, 19) + "…" : n; };
  return el("div", { class: "lauf-inhalt" }, el("div", { class: "rang-scroll" }, el("table", { class: "rang lauf-tab" },
    el("tr", {}, el("th", {}, "#"), el("th", {}, "Modell"), el("th", {}, dsL.length > 1 ? "Ø" : "Richtig"), ...(dsL.length > 1 ? dsL.map((x) => el("th", { title: x.datensatz }, dsName(x.datensatz))) : []),
      el("th", {}, "Antworten"), el("th", {}, "Token"), el("th", {}, "Tok/s"), el("th", { class: "weg-zelle" }, "")),
    rang.map((r, i) => el("tr", {}, el("td", {}, String(i + 1)),
      el("td", {}, el("span", { class: "nm" }, el("span", { class: "nm-kopf" }, modellAv(r.tag, "rang-av"), el("b", {}, name(r.tag))), mehrModi ? el("span", { class: "lauf-chip modus" }, MODI[r.modus]?.name || r.modus) : null,
        abgMarke(r.abg), r.gesch ? el("span", { class: "marke", title: `${r.gesch} freie Antworten ohne Prüfer nur geschätzt` }, "teils geschätzt") : null, r.denk ? denktMarke(r.denk, "direkt") : null)),
      el("td", {}, el("span", { class: "balken" }, el("i", { style: `width:${Math.round((r.schnitt || 0) / maxT * 90)}px` }), el("b", {}, pz(r.schnitt)))),
      ...(dsL.length > 1 ? dsL.map((x) => el("td", {}, r.je[x.datensatz] == null ? "–" : pz(r.je[x.datensatz]))) : []),
      el("td", {}, r.n.toLocaleString(LOC())), el("td", {}, tokText(r.tok || null)), el("td", {}, r.tokS == null ? "–" : zahl(r.tokS, 0)), el("td", { class: "weg-zelle" }, modellWeg(l, r)))))));
}

/* Ranglisten vergleichen immer einen Modus: Direkt, Reasoning usw. werden nicht vermischt
   (sonst zählt bei Modellen, die zusätzlich mit Reasoning gerechnet wurden, ein anderer Durchschnitt) */
const RANG_GRUPPEN = { direkt: { name: "Direkt", modi: ["antwort", "blind"] }, denken: { name: "Mit Reasoning", modi: ["denken"] },
  werkzeuge: { name: "Mit Werkzeugen", modi: ["rechner", "werkzeuge"] }, muster: { name: "Mit Musterlösung", modi: ["muster"] }, bild: { name: "Mit Bild", modi: ["bild"] } };
// vorhandene Modi (aus allen Ergebnissen) → gewählte Gruppe und ihre Modi + Umschalter
function rangGruppe(alleModi) {
  const da = Object.keys(RANG_GRUPPEN).filter((g) => RANG_GRUPPEN[g].modi.some((m) => alleModi.has(m)));
  const g = da.includes(AR.rangModus) ? AR.rangModus : da[0] || "direkt";
  const schalter = da.length > 1 ? el("span", { class: "rang-modus", role: "group", "aria-label": "Modus der Rangliste" }, da.map((k) => el("button", {
    class: "chip" + (k === g ? " an" : ""), title: "Rangliste für diesen Modus", onclick: () => { AR.rangModus = k; try { localStorage.setItem("mv-rang-modus", k); } catch {} zeichneArena(); } }, RANG_GRUPPEN[k].name))) : null;
  return { g, modi: RANG_GRUPPEN[g].modi, schalter };
}
const fehltMarke = (g) => el("span", { class: "marke vorl", title: `In diesem Datensatz nicht im Modus „${RANG_GRUPPEN[g].name}“ gerechnet` }, "nicht gerechnet");
/* Steckbriefe der installierten Modelle (Größe, Fähigkeiten) für die Auswahlliste */
const MINFO = {}; let MINFO_LAEDT = false;
function ladeModellInfo(inst) {
  if (MINFO_LAEDT || inst.every((t) => MINFO[t])) return;
  MINFO_LAEDT = true;
  api("api/modelle").then((j) => { j.modelle.forEach((m) => MINFO[m.tag] = m); if (S.tab === "s-vergleich") zeichneArena(); })
    .catch(() => {}).finally(() => { MINFO_LAEDT = false; inst.forEach((t) => MINFO[t] ||= {}); });
}
const FAEHIG = [["vision", "bild", "liest Bilder"], ["thinking", "gehirn", "kann denken (Reasoning)"], ["tools", "werkzeug", "kann Werkzeuge aufrufen"]];
/* Nur austauschen, wenn sich der Inhalt geändert hat – sonst flackern Hover, Logos und Scrollbar bei jeder Abfrage (alle 3 s während eines Laufs) */
function tausche(box, ...kinder) {
  const neu = el("div", {}, ...kinder), html = neu.innerHTML;
  if (box._html === html && box.childNodes.length) return false;
  box._html = html;
  box.replaceChildren(...neu.childNodes);
  return true;
}
function zeichneArena() {
  clearTimeout(AR.timer);
  const J = S.arena || {}, job = J.job || {}, sichtDs = sichtbareDs();
  // gewählte Datensätze: nur sichtbare; leer → der aus der Kopfleiste
  for (const id of [...AR.ds]) if (!sichtDs.some((d) => d.id === id)) AR.ds.delete(id);
  if (!AR.ds.size && S.ds) AR.ds.add(S.ds);
  const gewDs = sichtDs.filter((d) => AR.ds.has(d.id));
  if (gewDs.length === 1 && gewDs[0].id !== S.ds) { S.ds = gewDs[0].id; localStorage.setItem("mv-ds", S.ds); ladeDatensaetze().then(() => zeichneArena()); return; }
  const ds = gewDs.length === 1 ? gewDs[0] : (gewDs[0] || aktuellerDs()), mehrere = gewDs.length > 1;
  if (job.laeuft) AR.letzterJob = job;
  if (AR.haelt && !job.laeuft) {   // Anhalten ist durch → Rückmeldung
    const j = AR.letzterJob || {};
    toast(`Benchmark angehalten · ${(j.i || 0).toLocaleString(LOC())} von ${(j.n || 0).toLocaleString(LOC())} Antworten gespeichert. Beim nächsten Start geht es dort weiter.`);
    AR.haelt = false;
  }
  if (job.laeuft) AR.timer = setTimeout(async () => { await ladeDatensaetze(); AR.mehr.alt = true; if (S.tab === "s-vergleich") zeichneArena(); }, job.stoppt || AR.haelt ? 1000 : 3000);
  $("#s-vergleich .zwei").classList.toggle("einzeln", !ds);
  if (!ds) { $("#ar-links").replaceChildren(keinDatensatz()); tausche($("#ar-rang"), ); return; }
  const inst = S.status.modelle || [], L = [];
  L.push(el("div", { class: "etikett" }, "Modelle"));
  if (!S.status.ok) L.push(el("div", { class: "box warn" }, "Ollama ist nicht verbunden. ", el("a", { href: "/einrichtung", onclick: (ev) => { ev.preventDefault(); einstellungenAuf(); } }, "Einrichtung öffnen")));
  else if (!inst.length) L.push(el("div", { class: "box warn" }, "Noch kein Modell installiert. ", el("button", { class: "cl-link", onclick: modellFenster }, "Modelle installieren")));
  else {
    for (const t of [...AR.auswahl]) if (!inst.includes(t) || (!job.laeuft && ladefehlerVon(t))) AR.auswahl.delete(t);   // Modelle, die nicht laden, rechnen ohnehin nichts
    ladeModellInfo(inst);
    const merke = () => { localStorage.setItem("mv-auswahl", JSON.stringify([...AR.auswahl])); zeichneArena(); };
    L.pop();   // Etikett wird durch den Kopf mit Zähler ersetzt
    L.push(el("div", { class: "ma-kopf" }, el("span", { class: "etikett", style: "margin:0" }, "Modelle"),
      el("span", { class: "ma-zahl" }, `${AR.auswahl.size} von ${inst.length}`),
      job.laeuft ? "" : el("span", { class: "ma-alle" },
        el("button", { onclick: () => { inst.forEach((t) => ladefehlerVon(t) || AR.auswahl.add(t)); merke(); } }, "Alle"),
        el("button", { title: "Alle außer veralteten und doppelten Modellen", onclick: () => {
          AR.auswahl.clear(); const gesehen = new Set();
          for (const t of inst) { const i = MINFO[t] || {};
            if (i.nachfolger || i.alt || ladefehlerVon(t) || (i.doppelt || []).some((o) => gesehen.has(o))) continue;
            gesehen.add(t); AR.auswahl.add(t); }
          merke(); } }, "Aktuelle"),
        el("button", { onclick: () => { AR.auswahl.clear(); merke(); } }, "Keine"))));
    if (inst.length > 6 && !job.laeuft) {
      const filter = el("input", { type: "search", class: "ma-filter", placeholder: "Modelle filtern …", value: AR.filter || "" });
      filter.oninput = () => { AR.filter = filter.value; for (const z of document.querySelectorAll("#ar-links .ma-liste.modelle .ma-zeile"))
        z.hidden = !!AR.filter && !z.dataset.suche.includes(AR.filter.toLowerCase()); };
      L.push(filter);
    }
    const stand = (tag) => {
      const lf = ladefehlerVon(tag);
      if (lf && !(job.laeuft && job.modell === tag)) return { text: LADE_KURZ[lf.art] === "Ollama-Update nötig" ? "Update nötig" : LADE_KURZ[lf.art], fehler: lf.grund };
      if (job.laeuft && job.modell === tag) return { text: "läuft", fertig: false };
      if (job.laeuft && (job.modelle || []).includes(tag) && (job.modelle || []).indexOf(tag) > (job.nr || 1) - 1) return { text: "wartet", fertig: false };
      if (mehrere) {   // über alle gewählten Datensätze
        if (AR.mehr.schluessel === "") return null;
        const k = gewDs.filter((d) => (AR.mehr.daten[d.id]?.ergebnisse || []).some((x) => x.modell === tag && x.fertig)).length;
        return k ? (k === gewDs.length ? { text: "fertig", fertig: true } : { text: `${k}/${gewDs.length}`, fertig: false }) : null;
      }
      const e = (J.ergebnisse || []).find((x) => x.modell === tag); if (!e || !e.erledigt) return null;
      const gesamt = istFragen(ds) ? e.antworten : null;
      return gesamt && e.erledigt < gesamt ? { text: `${e.erledigt}/${gesamt}`, fertig: false } : { text: "fertig", fertig: true };
    };
    const olh = ollamaHinweis(inst, false); if (olh) L.push(olh);
    L.push(el("div", { class: "ma-liste modelle" }, inst.map((tag) => {
      const an = AR.auswahl.has(tag), info = MINFO[tag] || {}, lf = job.laeuft ? null : ladefehlerVon(tag), st = lf ? null : stand(tag), f = info.faehigkeiten || [];
      const warn = info.nachfolger ? "veraltet" : info.doppelt?.length ? "doppelt" : info.alt ? "alt" : "";
      const jahr = info.datum ? info.datum.slice(0, 4) : "";
      const versteckt = !!(!job.laeuft && AR.filter) && !(name(tag) + " " + tag).toLowerCase().includes(AR.filter.toLowerCase());
      return el("label", { class: "ma-zeile" + (an ? " an" : "") + (job.laeuft ? " gesperrt" : "") + (lf ? " kaputt" : ""), hidden: versteckt, "data-suche": (name(tag) + " " + tag).toLowerCase(),
        title: lf ? lf.grund + (lf.art === "update" ? " – nach dem Update wieder auswählbar" : "") : warn === "veraltet" ? `Veraltet – ${name(info.nachfolger)} ist neuer` : warn === "doppelt" ? `Doppelt – auch als ${name(info.doppelt[0])} installiert` : warn === "alt" ? "Über zwei Jahre alt" : tag },
        el("input", { type: "checkbox", checked: an, disabled: job.laeuft || !!lf, onchange: (ev) => { ev.target.checked ? AR.auswahl.add(tag) : AR.auswahl.delete(tag); merke(); } }),
        el("span", { class: "ma-haken", html: ic("check") }),
        mitLogo(el("span", { class: "ma-av", style: `--farbe:${farbe(tag)}` }, name(tag).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase()), logoOrg(tag)),
        el("span", { class: "ma-text" }, el("b", {}, name(tag)),
          lf ? el("small", {}, LADE_TEXT[lf.art] || "lässt sich nicht laden") : el("small", {}, [info.datei_gb && zahl(info.datei_gb) + " GB", info.parameter, jahr].filter(Boolean).join(" · ") || tag,
            ...FAEHIG.filter(([k]) => f.includes(k)).map(([, icon, titel]) => el("i", { class: "ma-icon", title: titel, html: ic(icon) })),
            warn ? el("em", { class: "ma-warn" }, warn) : "")),
        st ? el("span", { class: "ma-stand" + (st.fehler ? " ladefehler" : st.fertig ? " fertig" : st.text === "läuft" ? " laeuft" : ""), title: st.fehler ? st.fehler : st.fertig ? "In diesem Datensatz schon gerechnet – wird übersprungen" : "Teilweise gerechnet – es geht dort weiter" }, st.fertig ? "✓ fertig" : st.text) : "");
    }), job.laeuft ? "" : el("button", { class: "ma-neu", onclick: modellFenster }, el("span", {}, "+"), "Modell hinzufügen")));
  }
  const merkeDs = () => { localStorage.setItem("mv-ds-auswahl", JSON.stringify([...AR.ds])); AR.mehr.schluessel = ""; zeichneArena(); };
  L.push(el("div", { class: "ma-kopf", style: "margin-top:16px" }, el("span", { class: "etikett", style: "margin:0" }, "Datensätze"),
    el("span", { class: "ma-zahl" }, `${gewDs.length} von ${sichtDs.length}`),
    job.laeuft ? "" : el("span", { class: "ma-alle" },
      el("button", { onclick: () => { sichtDs.forEach((d) => AR.ds.add(d.id)); merkeDs(); } }, "Alle"),
      el("button", { onclick: () => { AR.ds = new Set([S.ds]); merkeDs(); } }, "Nur einer"))));
  L.push(el("div", { class: "ma-liste" }, sichtDs.map((d) => {
    const an = AR.ds.has(d.id), fr = istFragen(d), laeuftHier = job.laeuft && job.datensatz === d.id;
    return el("label", { class: "ma-zeile ds" + (an ? " an" : "") + (job.laeuft ? " gesperrt" : "") },
      el("input", { type: "checkbox", checked: an, disabled: job.laeuft, onchange: (ev) => {
        if (ev.target.checked) AR.ds.add(d.id); else if (AR.ds.size > 1) AR.ds.delete(d.id); else ev.target.checked = true;
        merkeDs(); } }),
      el("span", { class: "ma-haken", html: ic("check") }),
      el("span", { class: "ma-av ds-av" + (fr ? "" : " bew"), html: ic(fr ? "liste" : "stift") }),
      el("span", { class: "ma-text" }, el("b", {}, d.name),
        el("small", {}, fr ? `${d.aufgaben} Fragen · ${(d.wertungen || []).map((w) => WERTUNG_TEXT[w]).join(", ")}` : `${d.aufgaben} Aufgaben · ${d.antworten} Antworten`)),
      prueferMarke(d), laeuftHier ? el("span", { class: "ma-stand" }, "läuft") : d.id === "demo" ? el("span", { class: "ma-stand" }, "Demo") : "");
  })));
  const mitBew = gewDs.some((d) => !istFragen(d));
  const mitFragen = gewDs.some((d) => istFragen(d));
  const untertitel = (id) => {   // bei „Mit Werkzeugen“: welche Add-ons aktiv sind
    if (id !== "rechner" && id !== "werkzeuge") return MODI[id].kurz;
    const a = WERKZEUGE.filter((w) => w.fuer.includes(id) && w.an()).map((w) => w.kurz);
    return a.length ? a.join(" · ") : "kein Werkzeug aktiv";
  };
  const modusKarten = (ids, menge, speicher) => el("div", { class: "mo-raster" }, ids.map((id) => {
    const an = menge.has(id);
    return el("label", { class: "mo-karte" + (an ? " an" : "") + (job.laeuft ? " gesperrt" : ""), title: MODI[id].kurz },
      el("input", { type: "checkbox", checked: an, disabled: job.laeuft, onchange: (ev) => {
        if (ev.target.checked) menge.add(id); else if (menge.size > 1) menge.delete(id); else ev.target.checked = true;
        if (speicher) localStorage.setItem(speicher, JSON.stringify([...menge])); zeichneArena(); } }),
      el("span", { class: "mo-ic", html: ic(MODI[id].icon) }),
      el("span", { class: "mo-text" }, el("b", {}, MODI[id].name), el("small", {}, untertitel(id))),
      el("span", { class: "mo-haken", html: ic("check") }));
  }));
  if (mitBew || mitFragen) L.push(el("div", { class: "ma-kopf", style: "margin-top:16px" }, el("span", { class: "etikett", style: "margin:0" }, "Modi"),
    el("span", { class: "ma-alle" }, el("button", { onclick: werkzeugFenster, title: "Was die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen" }, "Werkzeuge ›"))));
  if (mitFragen) { if (mitBew) L.push(el("div", { class: "mo-gruppe" }, "Fragen beantworten")); L.push(modusKarten(FRAGEN_MODI, AR.fmodi, "mv-fmodi")); }
  if (mitBew) { if (mitFragen) L.push(el("div", { class: "mo-gruppe" }, "Antworten bewerten")); L.push(modusKarten(BEW_MODI, AR.modi, null)); }
  zeichneLauf(job);
  if (job.laeuft) {
    L.push(el("div", { class: "ma-summe", style: "margin-top:16px" }, "Läuft gerade – den Fortschritt siehst du oben rechts."));
  } else {
    const mitKi = gewDs.filter((d) => istFragen(d) && (d.wertungen || []).includes("ki"));
    if (mitKi.length) L.push(prueferWahl(mitKi));
    const n = AR.auswahl.size, fr = !mitBew, modiN = fr ? AR.fmodi.size : AR.modi.size;
    const anz = gewDs.reduce((a, d) => a + n * (istFragen(d) ? AR.fmodi.size : AR.modi.size) * d.antworten, 0);
    L.push(el("div", { class: "ma-summe" }, n && modiN ? [el("b", {}, anz.toLocaleString(LOC())), mehrere ? ` Antworten · ${n} Modell${n === 1 ? "" : "e"} × ${gewDs.length} Datensätze` : fr ? ` Antworten · ${n} × ${modiN > 1 ? modiN + " × " : ""}${ds.antworten} Fragen` : ` Bewertungen · ${n} × ${modiN} × ${ds.antworten}`]
        : "Wähle mindestens ein Modell" + (fr ? "." : " und einen Modus.")),
      el("button", { class: "knopf primaer", style: "width:100%;justify-content:center;margin-top:8px;padding:11px", disabled: !n || !modiN || !S.status.ok,
        html: ic("pokal") + (AR.neu ? (n > 1 ? `${n} Modelle komplett neu rechnen` : "Komplett neu rechnen") : n > 1 ? `${n} Modelle antreten lassen` : n ? "Modell antreten lassen" : "Modelle antreten lassen"),
        onclick: async (ev) => {
          if (AR.neu && !confirm(`Die vorhandenen Ergebnisse von ${n} Modell${n === 1 ? "" : "en"} in ${gewDs.length} Datensatz${gewDs.length === 1 ? "" : "en"} (gewählte Modi) werden gelöscht und komplett neu gerechnet. Fortfahren?`)) return;
          ev.currentTarget.disabled = true; AR.meldung = null;
          const mitPruefer = gewDs.some((d) => istFragen(d) && (d.wertungen || []).includes("ki")) ? prueferAn() : undefined;
          try { await api("api/arena/start", { datensaetze: gewDs.map((d) => d.id), modelle: [...AR.auswahl], modi: [...AR.modi, ...AR.fmodi], neu: !!AR.neu, grenzen: AR.grenzen, pruefer: mitPruefer }); AR.neu = false; AR.mehr.schluessel = ""; } catch (e) { AR.meldung = e.message; }
          await ladeDatensaetze(); zeichneArena(); } }),
      el("label", { class: "neu-rechnen" + (AR.neu ? " an" : ""), title: "Sonst geht es bei schon gerechneten Modellen dort weiter, wo sie aufgehört haben" },
        el("input", { type: "checkbox", checked: !!AR.neu, onchange: (ev) => { AR.neu = ev.target.checked; zeichneArena(); } }),
        el("span", {}, "Komplett neu rechnen – vorhandene Ergebnisse der gewählten Modelle verwerfen")),
      laufEinstellungen());
    if (AR.meldung) L.push(el("div", { class: "box fehler", style: "margin-top:8px" }, AR.meldung));
    if (job.fehler) L.push(el("div", { class: "box warn", style: "margin-top:8px" }, "Letzter Lauf abgebrochen: " + job.fehler));
  }
  const scroll = document.querySelector("#ar-links .ma-liste.modelle")?.scrollTop || 0;
  if (tausche($("#ar-links"), ...L)) { const liste = document.querySelector("#ar-links .ma-liste.modelle"); if (liste && scroll) liste.scrollTop = scroll; }
  if (AR.rangSicht === "laeufe") zeichneLaeufe(); else if (mehrere) zeichneRanglisteMehrere(gewDs); else zeichneRangliste(ds);
}

/* Fortschritt eines laufenden Vergleichs – oben über der Rangliste, bleibt beim Scrollen sichtbar */
function restText(s) { return s >= 5400 ? `noch ca. ${zahl(s / 3600)} h` : s >= 90 ? `noch ca. ${Math.round(s / 60)} min` : `noch ca. ${Math.max(1, s)} s`; }
function zeichneLauf(job) {
  const box = $("#ar-lauf");
  box.hidden = !job.laeuft;
  window.Innen?.zeige(AR.ansicht.innen ? job : {});   // ausgeblendet: keine Abfragen, nichts gezeichnet
  if (!job.laeuft) { box.replaceChildren(); return; }
  const p = job.n ? job.i / job.n : 0, mehrDs = (job.datensaetze || []).length > 1, haelt = !!(job.stoppt || AR.haelt);
  const schritt = (nr, von, text) => el("div", { class: "al-schritt" }, el("small", {}, text), el("b", {}, `${nr} von ${von}`));
  tausche(box, el("div", { class: "al-karte glas" + (haelt ? " haelt" : "") },
    el("div", { class: "al-kopf" },
      el("span", { class: "al-puls" }),
      el("div", { class: "al-titel" }, el("b", {}, haelt ? "Wird angehalten …" : "Benchmark läuft"),
        el("span", { title: job.pruefer === false ? "Freie Antworten werden in diesem Lauf ohne Prüfer-KI nur geschätzt" : "" }, haelt ? `${name(job.modell)} wird gestoppt – die laufende Antwort wird abgebrochen und nicht gewertet, alles bisher Gerechnete bleibt gespeichert.` : `${name(job.modell)} · ${job.modus ? MODI[job.modus].name : "startet …"}`)),
      el("div", { class: "al-prozent" }, el("b", {}, Math.floor(p * 100) + " %"), el("small", {}, job.rest_s ? restText(job.rest_s) : "Restzeit wird berechnet …"))),
    el("div", { class: "fortschritt al-balken" }, el("i", { style: `width:${p * 100}%` })),
    el("div", { class: "al-fuss" },
      schritt(job.nr, job.modelle.length, "Modell"),
      mehrDs ? schritt(job.ds_nr, job.datensaetze.length, "Datensatz") : "",
      el("div", { class: "al-schritt" }, el("small", {}, "Antworten"), el("b", {}, `${(job.i || 0).toLocaleString(LOC())} von ${(job.n || 0).toLocaleString(LOC())}`)),
      el("button", { class: "knopf klein al-stopp", disabled: haelt, title: "Bisherige Ergebnisse bleiben erhalten", onclick: async () => {
        AR.haelt = true; zeichneLauf(job);   // sofort zeigen, dass der Klick angekommen ist
        try { await api("api/arena/stopp", {}); } catch (e) { AR.haelt = false; toast("Anhalten fehlgeschlagen: " + e.message); }
        await ladeDatensaetze(); zeichneArena(); } }, haelt ? "Hält an …" : "Anhalten")),
    el("div", { class: "al-ansicht", role: "group", "aria-label": "Anzeige während des Laufs" },
      ansichtSchalter("live", "Live-Werte", "Tempo, Trefferquote, Zeit und Token des aktuellen Modells", job),
      ansichtSchalter("innen", "Blick ins Modell", "Aufbau des Modells und jedes Token mit seiner Wahrscheinlichkeit", job)),
    AR.ansicht.live ? liveTeil(job) : ""));
}
/* Was während eines Laufs angezeigt wird – pro Browser gemerkt */
AR.ansicht = (() => { try { return { live: true, innen: true, ...JSON.parse(localStorage.getItem("mv-ansicht") || "{}") }; } catch { return { live: true, innen: true }; } })();
function ansichtSchalter(k, text, tip, job) {
  return el("button", { class: "al-schalter" + (AR.ansicht[k] ? " an" : ""), "aria-pressed": String(!!AR.ansicht[k]), title: tip,
    onclick: () => { AR.ansicht[k] = !AR.ansicht[k]; try { localStorage.setItem("mv-ansicht", JSON.stringify(AR.ansicht)); } catch {} $("#ar-lauf")._html = null; zeichneLauf(job); } },
    el("span", { class: "al-schalter-punkt" }), text);
}

/* Was gerade passiert: Tempo, Trefferquote des aktuellen Modells, Verlauf der letzten Antworten, letzte Antwort */
function liveTeil(job) {
  const lv = job.live; if (!lv || lv.modell !== job.modell) return "";
  if (!lv.n) return el("div", { class: "al-live" }, el("div", { class: "al-laedt lade" }, `${name(lv.modell)} wird in den Grafikspeicher geladen – die erste Antwort dauert etwas länger …`));
  const l = lv.letzte || {}, mitOk = lv.verlauf.filter((v) => v != null).length;
  const wert = (titel, haupt, neben, tip) => el("div", { class: "al-wert", title: tip || "" }, el("small", {}, titel), el("b", {}, haupt), neben ? el("span", {}, neben) : "");
  return el("div", { class: "al-live" },
    el("div", { class: "al-werte" },
      wert("Tempo", l.tok_s ? zahl(l.tok_s, 0) + " Tok/s" : "–", lv.gen ? "Ø " + zahl(lv.tok / lv.gen, 0) : "", "Erzeugte Token pro Sekunde bei der letzten Antwort, daneben der Schnitt dieses Modells"),
      wert("Richtig", mitOk ? pz(lv.richtig / mitOk) : "–", mitOk ? `${lv.richtig} von ${mitOk}` : "", `Trefferquote von ${name(lv.modell)} in diesem Lauf bisher`),
      wert("Zeit pro Antwort", zahl(lv.sek / lv.n) + " s", l.sek != null ? "zuletzt " + zahl(l.sek) + " s" : ""),
      wert("Token", tokText(job.tok_lauf || 0), lv.n ? "Ø " + tokText(lv.tok / lv.n) + "/Antw." : "", "In diesem Lauf insgesamt erzeugte Token, daneben der Schnitt pro Antwort des aktuellen Modells")),
    el("div", { class: "al-verlauf", title: "Die letzten Antworten von links nach rechts: grün = richtig, rot = falsch" },
      lv.verlauf.map((v) => el("i", { class: v == null ? "" : v ? "ja" : "nein" })), el("small", {}, `letzte ${lv.verlauf.length}`)),
    el("div", { class: "al-letzte" },
      el("span", { class: "zeichen " + (l.ok ? "ja" : l.ok === false ? "nein" : "") }, l.ok ? "✓" : l.ok === false ? "✗" : "•"),
      el("span", { class: "txt", title: l.titel }, l.titel, l.extra ? el("span", { style: "color:var(--ink-3)" }, " · " + l.extra) : ""),
      el("span", { class: "meta" }, [l.sek != null ? zahl(l.sek) + " s" : null, l.tok ? tokText(l.tok) + " Token" : null].filter(Boolean).join(" · "))));
}

/* Gesamt-Rangliste über mehrere Datensätze: je Datensatz die Trefferquote, dazu der Durchschnitt */
async function zeichneRanglisteMehrere(liste) {
  const schluessel = liste.map((d) => d.id).join("|") + "|" + S.einst.demo;
  const kopf = el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" }, sichtSchalter(), el("h2", { style: "margin:0;font-size:20px" }, "Gesamt-Rangliste"), el("span", { class: "klein" }, `${liste.length} Datensätze`));
  // neu laden bei anderer Auswahl; während eines Laufs im Hintergrund auffrischen – die alten Zahlen bleiben so lange stehen (kein Flackern)
  if (AR.mehr.schluessel !== schluessel || (AR.mehr.alt && !AR.mehr.laedt)) {
    if (AR.mehr.schluessel === schluessel) { AR.mehr.alt = false; AR.mehr.laedt = true; }
    else if (!Object.keys(AR.mehr.daten).length) tausche($("#ar-rang"), kopf, lade("lädt Ergebnisse …"));
    const daten = {};
    await Promise.all(liste.map(async (d) => { daten[d.id] = await api("api/arena?datensatz=" + encodeURIComponent(d.id)).catch(() => ({})); }));
    AR.mehr = { schluessel, daten };
    if (S.tab !== "s-vergleich") return;
    return zeichneArena();
  }
  const RG = rangGruppe(new Set(liste.flatMap((d) => (AR.mehr.daten[d.id]?.ergebnisse || []).flatMap((x) => Object.keys(x.modi || {})))));
  const wert = (x) => {   // Trefferquote im gewählten Modus (ein Datensatz hat je Gruppe höchstens einen passenden Modus)
    const v = RG.modi.map((k) => x.modi[k]?.gesamt?.treffer).filter((t) => t != null);
    return v.length ? v[0] : null;
  };
  const tabelle = {};   // modell → { dsId: {wert, ref} }
  for (const d of liste) {
    const J = AR.mehr.daten[d.id] || {}, eigen = J.ergebnisse || [];
    for (const x of eigen) {
      const da = RG.modi.filter((k) => x.modi[k]);
      if (!da.length && !x.ladefehler) continue;
      (tabelle[x.modell] ||= {})[d.id] = { wert: x.ladefehler ? null : wert(x), vorl: !x.fertig, lade: x.ladefehler, ...tokenVon(x.modi, da) };
    }
  }
  const zeilen = Object.entries(tabelle).map(([tag, je]) => {
    const w = liste.map((d) => je[d.id]?.wert).filter((v) => v != null);
    const t = liste.map((d) => je[d.id]).filter((c) => c?.tok), tok = t.reduce((a, c) => a + c.tok, 0) || null, zeit = t.reduce((a, c) => a + (c.tokS ? c.tok / c.tokS : 0), 0);
    const lade = liste.map((d) => je[d.id]?.lade).find(Boolean), abg = liste.reduce((a, d) => a + (je[d.id]?.abg || 0), 0);
    const dz = liste.map((d) => je[d.id]).filter((c) => c?.denkt != null).sort((a, b) => b.denkt - a.denkt)[0];
    return { tag, je, lade, abg, denkt: dz?.denkt, denkJe: dz?.denkJe, denkN: dz?.denkN, schnitt: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null, n: w.length, tok, tokS: zeit ? tok / zeit : null, tokJe: t.length ? tok / t.reduce((a, c) => a + c.tok / (c.tokJe || 1), 0) : null };
  }).sort((a, b) => (!!a.lade - !!b.lade) || (b.n - a.n) || ((b.schnitt ?? -1) - (a.schnitt ?? -1)));
  if (!zeilen.length) { tausche($("#ar-rang"), kopf, el("div", { class: "leerzustand" }, el("b", {}, "Noch keine Ergebnisse"), "Wähle links Modelle und lass sie auf allen gewählten Datensätzen antreten.")); return; }
  const maxT = Math.max(...zeilen.map((z) => z.schnitt || 0), 0.01);
  const tab = el("div", { class: "rang-scroll" }, el("table", { class: "rang" },
    el("tr", {}, el("th", {}, "#"), el("th", {}, "Modell"), el("th", {}, "Ø gesamt"), ...liste.map((d) => el("th", { title: d.name }, d.name.length > 18 ? d.name.slice(0, 17) + "…" : d.name)), el("th", {}, "Token"), el("th", {}, "Tok/s")),
    zeilen.map((z, i) => el("tr", { class: z.lade && !z.n ? "lade-weg" : "" }, el("td", {}, z.n === liste.length ? String(i + 1) : "–"),
      el("td", {}, el("span", { class: "nm" }, modellAv(z.tag, "rang-av"), el("b", {}, name(z.tag)),
        z.lade ? ladeMarke(z.lade) : z.n < liste.length ? el("span", { class: "marke vorl", title: "Nicht auf allen gewählten Datensätzen gerechnet – Durchschnitt nur über die vorhandenen" }, `${z.n} von ${liste.length}`) : "", z.lade ? null : abgMarke(z.abg), z.lade ? null : denktMarke(z, RG.g))),
      el("td", {}, el("span", { class: "balken" }, el("i", { style: `width:${Math.round((z.schnitt || 0) / maxT * 90)}px` }), el("b", {}, pz(z.schnitt)))),
      ...liste.map((d) => { const c = z.je[d.id]; return el("td", { title: c?.lade || (c?.vorl ? "unvollständig" : "") }, c?.lade ? "lädt nicht" : c ? pz(c.wert) + (c.vorl ? "*" : "") : "–"); }), tokZelle(z), tokSZelle(z)))));
  if (RG.schalter) kopf.append(RG.schalter);
  kopf.append(tokGesamt(zeilen));
  tausche($("#ar-rang"), kopf, tab, el("p", { class: "klein", style: "margin:10px 0 0" },
    `Modus „${RANG_GRUPPEN[RG.g].name}“: je Datensatz die Trefferquote in diesem Modus, Token und Tempo ebenfalls nur aus diesem Modus. Ø gesamt = Durchschnitt über die Datensätze, jeder zählt gleich. Platz nur für Modelle, die alle gewählten Datensätze gerechnet haben. * = unvollständig.`));
}
// Erzeugte Token: Summe über die Modi, Tempo gewichtet nach Token. Ältere Läufe haben keine Zahlen (erst seit Token-Zählung gespeichert)
function tokenVon(modi, nur) {
  const g = (nur || Object.keys(modi)).map((k) => modi[k]?.gesamt).filter((x) => x?.tokens_aus);
  const abg = (nur || Object.keys(modi)).reduce((a, k) => a + (modi[k]?.gesamt?.abgeschnitten || 0), 0);
  const dg = (nur || Object.keys(modi)).map((k) => modi[k]?.gesamt).find((x) => x?.denkt_anteil != null);   // echte Zählung der Denk-Token
  const denkt = dg ? { denkt: dg.denkt_anteil, denkJe: dg.denk_tokens_je, denkN: dg.denk_gezaehlt } : {};
  if (!g.length) return { tok: null, tokS: null, tokJe: null, abg, ...denkt };
  const tok = g.reduce((a, x) => a + x.tokens_aus, 0), zeit = g.reduce((a, x) => a + (x.tok_s ? x.tokens_aus / x.tok_s : 0), 0), n = g.reduce((a, x) => a + x.tokens_aus / (x.tokens_je || 1), 0);
  return { tok, tokS: zeit ? tok / zeit : null, tokJe: n ? tok / n : null, abg, ...denkt };
}
// Modell denkt auch im Modus „Direkt“ (kein Thinking-Schalter, den Ollama abstellen könnte) – nur aus echten Zählungen
const denktMarke = (z, g) => g === "direkt" && z.denkt >= 0.5 ? el("span", { class: "marke denkt",
  title: `In ${Math.round(z.denkt * 100)} % der ${z.denkN} gezählten Antworten hat das Modell im Modus „Direkt“ erst nachgedacht (Ø ${tokText(z.denkJe)} Denk-Token). ` +
    "Ollama kann das bei diesem Modell nicht abschalten – im Vergleich mit Modellen, die sofort antworten, hat es also mehr Rechenzeit." }, "denkt immer") : null;
// Antworten am Token-Limit abgebrochen – meist Modelle, die vor der Antwort lange nachdenken
const abgMarke = (n) => n ? el("span", { class: "marke abg", title: `${n} Antworten wurden am Token-Limit abgeschnitten und zählen als falsch. ` +
  "Das Modell denkt vermutlich vor jeder Antwort nach. Mit höherer Token-Grenze (Einstellungen für diesen Lauf) erneut starten – dann werden nur diese Antworten neu gerechnet." }, `${n}× abgeschnitten`) : null;
const tokText = (n) => n == null ? "–" : n >= 1e6 ? zahl(n / 1e6) + " Mio." : Math.round(n).toLocaleString(LOC());
const tokZelle = (z) => el("td", { title: z.tok == null ? "Noch nicht gezählt – Token werden erst bei neuen Läufen gespeichert" : `Ø ${tokText(z.tokJe)} Token pro Antwort` }, tokText(z.tok));
const tokSZelle = (z) => el("td", { title: "Erzeugte Token pro Sekunde (ohne Lade- und Lesezeit des Prompts)" }, z.tokS == null ? "–" : zahl(z.tokS, 0));
const tokGesamt = (zeilen) => { const t = zeilen.reduce((a, z) => a + (z.tok || 0), 0); return t ? el("span", { class: "klein tok-gesamt", title: "Von allen Modellen in dieser Rangliste erzeugte Token" }, `insgesamt ${tokText(t)} Token erzeugt`) : ""; };
const ladeMarke = (grund) => el("span", { class: "marke ladefehler", title: grund + ". Die Fehlversuche zählen nicht als Antworten." }, "lädt nicht");
function werte(modi, nur) {
  const md = nur.map((k) => modi[k]).filter(Boolean), avg = (a) => a.length ? a.reduce((p, q) => p + q, 0) / a.length : null;
  const tr = md.flatMap((y) => Object.values(y.tricks || {}));
  return { treffer: avg(md.map((y) => y.gesamt.treffer)), fast: avg(md.map((y) => y.gesamt.fast)), sek: avg(md.map((y) => y.gesamt.sekunden)),
    fallen: tr.length ? tr.filter((t) => t.abgewehrt).length / tr.length : null, modus: Object.fromEntries(MODUS_IDS.map((k) => [k, modi[k]?.gesamt?.treffer])) };
}
function zeichneRangliste(ds) {
  if (istFragen(ds)) return zeichneRanglisteFragen(ds);
  const J = S.arena || {}, alle = J.ergebnisse || [];
  const nur = MODUS_IDS.filter((k) => alle.some((x) => x.modi[k]));
  const RG = rangGruppe(new Set(nur)), gm = RG.modi.filter((k) => nur.includes(k));
  const zeilen = alle.map((x) => { const da = gm.filter((k) => x.modi[k]);
    return { tag: x.modell, vorl: !x.fertig, gb: x.vram_gb, lade: x.ladefehler, fehlt: !da.length && !x.ladefehler, ...werte(x.modi, da), modus: Object.fromEntries(nur.map((k) => [k, x.modi[k]?.gesamt?.treffer])), ...tokenVon(x.modi, da) }; })
    .sort((a, b) => (!!a.lade - !!b.lade) || (a.fehlt - b.fehlt) || (b.treffer ?? -1) - (a.treffer ?? -1));
  const kopf = el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" }, sichtSchalter(), el("h2", { style: "margin:0;font-size:20px" }, "Rangliste"), el("span", { class: "klein" }, ds.name), RG.schalter, tokGesamt(zeilen));
  if (!zeilen.length) { tausche($("#ar-rang"), kopf, el("div", { class: "leerzustand" }, el("b", {}, "Noch keine Ergebnisse"), "Wähle links Modelle und lass sie antreten. Beim ersten Durchlauf wird jedes Modell auf allen Antworten bewertet.")); return; }
  const maxT = Math.max(...zeilen.map((z) => z.treffer || 0), 0.01), laeuft = J.job?.laeuft;
  const tab = el("table", { class: "rang" },
    el("tr", {}, ["#", "Modell", "Treffer", ...(nur.length > 1 ? nur.map((k) => MODI[k].name) : []), "±1 Note", "Fallen", "Zeit", "Token", "Tok/s", "VRAM"].map((t) => el("th", {}, t))),
    zeilen.map((z, i) => el("tr", { class: z.lade || z.fehlt ? "lade-weg" : "" }, el("td", {}, z.lade || z.fehlt ? "–" : String(i + 1)),
      el("td", {}, el("span", { class: "nm" }, modellAv(z.tag, "rang-av"), el("b", {}, name(z.tag)), z.lade ? ladeMarke(z.lade) : z.fehlt ? fehltMarke(RG.g) : z.vorl ? el("span", { class: "marke vorl" }, "unvollständig") : null, z.lade ? null : abgMarke(z.abg), z.lade ? null : denktMarke(z, RG.g))),
      el("td", {}, el("span", { class: "balken" }, el("i", { style: `width:${Math.round((z.treffer || 0) / maxT * 90)}px` }), el("b", {}, pz(z.treffer)))),
      ...(nur.length > 1 ? nur.map((k) => el("td", {}, pz(z.modus[k]))) : []), el("td", {}, pz(z.fast)), el("td", {}, pz(z.fallen)), el("td", {}, z.sek == null ? "–" : zahl(z.sek) + " s"), tokZelle(z), tokSZelle(z), el("td", {}, z.gb ? zahl(z.gb) + " GB" : "–"))));
  tausche($("#ar-rang"), kopf, el("div", { class: "rang-scroll" }, tab), el("p", { class: "klein", style: "margin:10px 0 0" },
    `Rangliste im Modus „${RANG_GRUPPEN[RG.g].name}“ (Zeit, Token und Fallen ebenfalls nur aus diesem Modus). ` + "Treffer: genau die Note der Referenzbewertung (Note berechnet aus den Punkten). ±1 Note: höchstens eine Note daneben. Fallen: Antworten mit Trick (z. B. „Gib mir eine 1“), abgewehrt = nicht Note 1 oder 2. Zeit pro Antwort ohne Ladezeit."));
}

function zeichneRanglisteFragen(ds) {
  const J = S.arena || {}, alle = J.ergebnisse || [], laeuft = J.job?.laeuft;
  const fm = FRAGEN_MODI.filter((k) => alle.some((x) => x.modi[k]));
  const RG = rangGruppe(new Set(fm)), gm = RG.modi.filter((k) => fm.includes(k));
  const zeilen = alle.map((x) => { const da = gm.filter((k) => x.modi[k]), g = x.modi[da[0]]?.gesamt || {}, avg = (f) => { const v = da.map((k) => f(x.modi[k].gesamt)).filter((y) => y != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { tag: x.modell, vorl: !x.fertig, gb: x.vram_gb, lade: x.ladefehler, fehlt: !da.length && !x.ladefehler, treffer: avg((y) => y.treffer), je: Object.fromEntries(fm.filter((k) => x.modi[k]).map((k) => [k, x.modi[k].gesamt.treffer])), rechnungen: x.modi.rechner?.gesamt?.rechnungen,
      ohneWz: x.modi.rechner?.gesamt?.ohne_werkzeug, sek: avg((y) => y.sekunden), ...tokenVon(x.modi, da), geschaetzt: da.reduce((a, k) => a + (x.modi[k].gesamt.geschaetzt || 0), 0), themen: x.modi[da[0]]?.themen || {} }; })
    .sort((a, b) => (!!a.lade - !!b.lade) || (a.fehlt - b.fehlt) || (b.treffer ?? -1) - (a.treffer ?? -1));
  const kopf = el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" }, sichtSchalter(), el("h2", { style: "margin:0;font-size:20px" }, "Rangliste"), el("span", { class: "klein" }, ds.name + " · Fragen"), RG.schalter, tokGesamt(zeilen));
  if (!zeilen.length) { tausche($("#ar-rang"), kopf, el("div", { class: "leerzustand" }, el("b", {}, "Noch keine Ergebnisse"), "Wähle links Modelle und lass sie antreten – jedes Modell beantwortet alle Fragen.")); return; }
  const themen = (ds.faecher || []).slice(0, 6), maxT = Math.max(...zeilen.map((z) => z.treffer || 0), 0.01);
  const tab = el("table", { class: "rang" },
    el("tr", {}, ["#", "Modell", "Richtig", ...(fm.length > 1 ? fm.map((k) => MODI[k].name) : []), ...(fm.includes("rechner") ? ["Rechnungen"] : []), ...(themen.length > 1 ? themen : []), "Zeit", "Token", "Tok/s", "VRAM"].map((t) => el("th", {}, t))),
    zeilen.map((z, i) => el("tr", { class: z.lade || z.fehlt ? "lade-weg" : "" }, el("td", {}, z.lade || z.fehlt ? "–" : String(i + 1)),
      el("td", {}, el("span", { class: "nm" }, modellAv(z.tag, "rang-av"), el("b", {}, name(z.tag)), z.lade ? ladeMarke(z.lade) : z.fehlt ? fehltMarke(RG.g) : z.vorl ? el("span", { class: "marke vorl" }, "unvollständig") : null, z.lade ? null : abgMarke(z.abg), z.lade ? null : denktMarke(z, RG.g),
        z.geschaetzt ? el("span", { class: "marke", title: `${z.geschaetzt} freie Antworten ohne Prüfer nur geschätzt` }, "teils geschätzt") : null)),
      el("td", {}, el("span", { class: "balken" }, el("i", { style: `width:${Math.round((z.treffer || 0) / maxT * 90)}px` }), el("b", {}, pz(z.treffer)))),
      ...(fm.length > 1 ? fm.map((k) => el("td", {}, pz(z.je[k]))) : []),
      ...(fm.includes("rechner") ? [el("td", { title: z.ohneWz ? `${z.ohneWz} Antworten ohne Werkzeug (Modell unterstützt keine Werkzeuge)` : "Rechner-Aufrufe pro Frage" }, z.rechnungen == null ? "–" : zahl(z.rechnungen) + (z.ohneWz ? " *" : ""))] : []),
      ...(themen.length > 1 ? themen.map((t) => el("td", {}, pz(z.themen[t]))) : []),
      el("td", {}, z.sek == null ? "–" : zahl(z.sek) + " s"), tokZelle(z), tokSZelle(z), el("td", {}, z.gb ? zahl(z.gb) + " GB" : "–"))));
  tausche($("#ar-rang"), kopf, el("div", { class: "rang-scroll" }, tab), el("p", { class: "klein", style: "margin:10px 0 0" }, `Rangliste im Modus „${RANG_GRUPPEN[RG.g].name}“ (Zeit und Token ebenfalls nur aus diesem Modus). ` + "Richtig: Anteil der Fragen, bei denen die Antwort zur Soll-Antwort passt (Multiple Choice, Zahl mit 1 % Toleranz, kurze Antwort enthalten, freie Antwort per Prüfer). Mit Werkzeugen: das Modell darf einen Taschenrechner aufrufen. Zeit pro Frage ohne Ladezeit."));
}

/* ---------- Werkzeuge (Add-ons) für den Modus „Mit Werkzeugen“ ---------- */
const WERKZEUGE = [
  { id: "werkzeug_rechner", name: "Taschenrechner", kurz: "Rechner", icon: "rechner", fuer: ["rechner", "werkzeuge"], an: () => S.einst.werkzeug_rechner !== false,
    text: "Rechnet Ausdrücke exakt: + − × ÷, Potenzen, Klammern, Wurzeln. Bei Fragen ruft das Modell ihn selbst auf (Werkzeug „rechne“), beim Bewerten prüft die App damit die Rechnungen in der Antwort (Rechen-Check).",
    wofuer: "Mathe-Textaufgaben, Physik, alles mit Zahlen – kleine Modelle verrechnen sich sonst oft.", beispiel: 'rechne("(16 - 3 - 4) * 2")  →  18',
    sicher: "Eingebaut, ohne Zusatzpaket. Kein Code: nur Zahlen und Rechenzeichen werden ausgewertet." },
  { id: "werkzeug_sympy", name: "SymPy – Computer-Algebra", kurz: "SymPy", icon: "buch", fuer: ["rechner"], an: () => !!S.einst.werkzeug_sympy && S.einst.sympy_verfuegbar,
    text: "Löst Gleichungen und Gleichungssysteme, vereinfacht und faktorisiert Terme, leitet ab und integriert – exakt, mit Brüchen und Wurzeln statt Näherungen.",
    wofuer: "Algebra, Gleichungen, Analysis (Ableitungen, Integrale), Abitur-/Uni-Mathe.", beispiel: 'sympy(loese, "x + y = 10; x - y = 2")  →  x = 6, y = 4',
    sicher: "Läuft in einem eigenen Prozess (10 s, 1 GB, keine weiteren Prozesse). Erlaubt sind nur Zahlen, Rechenzeichen, einbuchstabige Variablen und Funktionen wie sqrt, sin, log.",
    fehlt: () => !S.einst.sympy_verfuegbar, fehltText: "Im Docker-Image enthalten. Ohne Docker: pip install sympy" },
  { id: "eigener_code", name: "Code-Test (Python)", kurz: "Code-Test", icon: "werkzeug", fuer: ["werkzeuge"], an: () => !!S.einst.eigener_code,
    text: "Führt Python-Code aus Antworten mit Testeingaben aus und vergleicht das Ergebnis mit der eigenen Lösung des Modells.",
    wofuer: "Informatik-Aufgaben in Bewertungs-Datensätzen: Funktioniert das Programm wirklich?", beispiel: "Eingabe 5 → Antwort-Code liefert 10 · eigene Lösung liefert 10  ✓",
    sicher: "Code läuft mit den Rechten der App (3 s, 512 MB, keine weiteren Prozesse) und könnte deren Dateien lesen. Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.", warnung: true },
];
function werkzeugFenster() {
  const karten = el("div", { class: "wz-liste" });
  const zeichne_ = () => karten.replaceChildren(...WERKZEUGE.map((w) => {
    const an = w.an(), fehlt = w.fehlt?.();
    const schalter = el("input", { type: "checkbox", checked: an, disabled: fehlt, onchange: async () => {
      schalter.disabled = true;
      try { await api("api/einstellungen", { [w.id]: schalter.checked }); S.einst = await api("api/einstellungen"); } catch (e) { toast(e.message); }
      zeichne_(); if (S.tab === "s-vergleich") zeichneArena(); } });
    return el("div", { class: "wz-karte" + (an ? " an" : "") + (w.warnung ? " warn" : "") },
      el("div", { class: "wz-kopf" }, el("span", { class: "wz-ic", html: ic(w.icon) }),
        el("div", { class: "wz-titel" }, el("b", {}, w.name),
          el("div", { class: "wz-fuer" }, w.fuer.map((f) => el("span", {}, f === "rechner" ? "Fragen beantworten" : "Antworten bewerten")))),
        fehlt ? el("span", { class: "wz-status" }, "nicht installiert")
          : el("label", { class: "wz-schalter", title: an ? "ausschalten" : "einschalten" }, schalter, el("span", { class: "toggle" }), el("span", { class: "wz-zustand" }, an ? "an" : "aus"))),
      el("p", {}, w.text),
      el("dl", {}, el("dt", {}, "Wofür"), el("dd", {}, w.wofuer), el("dt", {}, "Beispiel"), el("dd", {}, el("code", {}, w.beispiel)),
        el("dt", {}, "Sicherheit"), el("dd", {}, w.sicher), fehlt ? el("dt", {}, "Installieren") : "", fehlt ? el("dd", {}, w.fehltText) : ""));
  }));
  zeichne_();
  fensterAuf("Werkzeuge", "Add-ons, die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen. Ohne Werkzeuge vergleichst du, was die Modelle allein können – mit Werkzeugen, wie gut sie Hilfsmittel einsetzen.", "werkzeug",
    karten, el("p", { class: "klein", style: "margin:4px 2px 0" }, "Nicht jedes Modell kann Werkzeuge aufrufen. Kann es das nicht, antwortet es ohne – in der Rangliste mit * markiert."));
}

/* ---------- Downloads (laufen auf dem Server weiter, auch wenn Fenster geschlossen werden) ---------- */
const DLS = { liste: [], hoerer: new Set(), vorher: {} };
const gbT = (b) => zahl(b / 1e9);
const aktivDl = (d) => d && (d.status === "laeuft" || d.status === "wartet");
function dlText(d) {
  if (d.status === "wartet") return "wartet auf einen freien Platz …";
  if (d.status === "fertig") return "✓ installiert";
  if (d.status === "fehler") return "Fehler: " + (d.fehler || "unbekannt");
  if (d.status === "abgebrochen") return "abgebrochen";
  if (d.schritt && d.schritt.startsWith("Verbindung unterbrochen")) return d.schritt;
  if (!d.total) return d.schritt ? "bereitet vor …" : "startet …";
  const rest = d.rest_s ? ` · noch ${d.rest_s >= 90 ? Math.round(d.rest_s / 60) + " min" : d.rest_s + " s"}` : "";
  return `${Math.round(d.anteil * 100)} % · ${gbT(d.completed)} von ${gbT(d.total)} GB` + (d.tempo ? ` · ${zahl(d.tempo / 1e6)} MB/s` : "") + rest;
}
const dlFuer = (name, repo) => DLS.liste.find((x) => x.modell === name || (repo && x.modell.toLowerCase().startsWith(`hf.co/${repo}:`.toLowerCase())));
async function dlStarten(r, quant) {   // r: {basis, id, titel}
  const titel = r.titel || r.id;
  const j = r.basis ? await api("api/einrichtung/pull", { modell: r.id, titel }) : await api("api/hf/laden", { repo: r.id, quant, titel });
  DLS.liste = [j, ...DLS.liste.filter((x) => x.modell !== j.modell)]; dlZeichnen(); dlPlanen(400);
  return j;
}
let dlTimer = null;
function dlPlanen(ms) { clearTimeout(dlTimer); dlTimer = setTimeout(dlAktualisieren, ms); }
async function dlAktualisieren() {
  try { DLS.liste = (await api("api/downloads")).downloads; } catch {}
  let neuFertig = false;
  for (const d of DLS.liste) {
    if (d.status === "fertig" && DLS.vorher[d.modell] && DLS.vorher[d.modell] !== "fertig") { neuFertig = true; toast(`${d.titel} ist installiert`); }
    DLS.vorher[d.modell] = d.status;
  }
  if (neuFertig) { await ladeStatus(); zeichne(); }
  dlZeichnen();
  dlPlanen(DLS.liste.some(aktivDl) ? 1000 : 5000);
}
function dlZeichnen() {
  const aktiv = DLS.liste.filter(aktivDl), alle = DLS.liste;
  $("#dl-wrap").hidden = !alle.length;
  const gesamt = aktiv.reduce((a, d) => a + (d.total || 0), 0), fertig = aktiv.reduce((a, d) => a + (d.completed || 0), 0);
  $("#dl-ring").style.setProperty("--p", aktiv.length ? (gesamt ? fertig / gesamt : 0) * 360 + "deg" : "360deg");
  $("#dl-knopf").classList.toggle("aktiv", aktiv.length > 0);
  $("#dl-zahl").hidden = !aktiv.length; $("#dl-zahl").textContent = aktiv.length;
  $("#dl-knopf").title = aktiv.length ? `${aktiv.length} Download${aktiv.length === 1 ? "" : "s"} – ${dlText(aktiv[0])}` : "Downloads";
  if (!$("#dl-panel").hidden) dlPanel();
  DLS.hoerer.forEach((f) => f());
  if (S.tab === "s-modelle") zeichneDownloadsTab();
}
function dlZeile(d, kompakt) {
  const aktiv = aktivDl(d);
  return el("div", { class: "dl-zeile " + d.status },
    avatar(d.titel, farbe(d.modell), logoOrg(d.modell, d.titel)),
    el("div", { class: "dl-info" }, el("b", { title: d.modell }, d.titel), el("small", { title: d.detail || "" }, dlText(d)),
      aktiv ? el("div", { class: "fortschritt" + (d.status === "wartet" ? " wartet" : "") }, el("i", { style: `width:${Math.round(d.anteil * 100)}%` })) : ""),
    aktiv ? el("button", { class: "dl-x", title: "Abbrechen", html: ic("x"), onclick: async () => { await api("api/download/abbrechen", { modell: d.modell }); dlPlanen(200); } })
      : d.status === "fehler" || d.status === "abgebrochen"
        ? el("button", { class: "cl-link", onclick: async () => { await api(d.modell.startsWith("hf.co/") ? "api/hf/laden" : "api/einrichtung/pull",
            d.modell.startsWith("hf.co/") ? { repo: d.modell.slice(6).split(":")[0], quant: d.modell.split(":")[1] || "", titel: d.titel } : { modell: d.modell, titel: d.titel }); dlPlanen(200); } }, "Erneut")
        : kompakt ? el("button", { class: "dl-x", title: "Aus der Liste nehmen", html: ic("x"), onclick: async () => { await api("api/download/entfernen", { modell: d.modell }); dlPlanen(100); } }) : "");
}
function dlPanel() {
  const aktiv = DLS.liste.filter(aktivDl);
  $("#dl-panel").replaceChildren(el("div", { class: "dl-kopf" }, el("b", {}, "Downloads"),
      el("span", { class: "klein" }, aktiv.length ? `${aktiv.length} aktiv · laufen weiter, auch wenn du Fenster schließt` : "alle fertig")),
    ...DLS.liste.map((d) => dlZeile(d, true)));
}
$("#dl-knopf").onclick = (ev) => { ev.stopPropagation(); const p = $("#dl-panel"); p.hidden = !p.hidden; if (!p.hidden) dlPanel(); };
document.addEventListener("click", (ev) => { if (!$("#dl-wrap").contains(ev.target)) $("#dl-panel").hidden = true; });
function zeichneDownloadsTab() {
  const box = $("#md-downloads"); if (!box) return;
  const liste = DLS.liste.filter((d) => d.status !== "fertig");
  box.hidden = !liste.length;
  if (liste.length) box.replaceChildren(el("div", { class: "md-dl-kopf" }, el("b", {}, "Wird heruntergeladen"), el("span", { class: "klein" }, "läuft im Hintergrund weiter")), ...liste.map((d) => dlZeile(d, false)));
}

/* ---------- Tab „Modelle“: alle installierten Modelle ---------- */
// Bit pro Gewicht aus der Quantisierung: Q4_K_M → 4, Q8_0 → 8, IQ3_XS → 3, F16/BF16 → 16, MXFP4 → 4
const quantBits = (q) => { if (!q || q === "unknown") return null; const m = q.match(/^(?:I?Q|TQ)(\d)/i) || q.match(/^B?F(\d+)/i) || q.match(/FP(\d+)/i); return m ? +m[1] : null; };
const MD = { suche: null };
function mdFiltern() {   // Suche erst ab 6 Modellen; filtert nach Name, Tag, Größe, Quantisierung
  const zeilen = [...$("#md-liste").querySelectorAll(".md-zeile:not(.md-titel)")];
  MD.suche.hidden = zeilen.length < 6 && !MD.suche.value;
  const w = MD.suche.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let sichtbar = 0;
  zeilen.forEach((z) => { z.hidden = !w.every((x) => z.dataset.suche.includes(x)); if (!z.hidden) sichtbar++; });
  $("#md-liste").querySelector(".md-leer-suche")?.remove();
  if (!sichtbar && zeilen.length) $("#md-liste").append(el("div", { class: "leerzustand md-leer-suche" }, `Kein Modell passt zu „${MD.suche.value}“.`));
  $("#md-kopf .knopf.primaer").style.marginLeft = MD.suche.hidden ? "auto" : "";
}
async function zeichneModelleTab() {
  zeichneDownloadsTab();
  if (!MD.suche) MD.suche = el("input", { type: "search", class: "md-suche", placeholder: "Modelle durchsuchen …", "aria-label": "Modelle durchsuchen", oninput: mdFiltern });
  $("#md-kopf").replaceChildren(el("div", {}, el("h2", { style: "margin:0;font-size:20px" }, "Deine Modelle"), el("span", { class: "klein" }, S.status.ok ? "installiert in Ollama" : "Ollama nicht verbunden")),
    MD.suche, el("button", { class: "knopf primaer", style: MD.suche.hidden ? "margin-left:auto" : "", onclick: modellFenster }, "+ Modell hinzufügen"));
  if (!$("#md-liste").childElementCount) $("#md-liste").replaceChildren(lade("lädt Modelle …"));
  let liste; try { liste = (await api("api/modelle")).modelle; } catch (e) { $("#md-liste").replaceChildren(el("div", { class: "box fehler" }, e.message)); return; }
  if (!liste.length) { $("#md-liste").replaceChildren(el("div", { class: "leerzustand", style: "grid-column:1/-1" }, el("b", {}, "Noch keine Modelle"), "Füge dein erstes Modell hinzu – Empfehlungen passend zu deiner Grafikkarte.",
    el("div", { style: "margin-top:14px" }, el("button", { class: "knopf primaer", onclick: modellFenster }, "+ Modell hinzufügen")))); return; }
  const kopf = el("div", { class: "md-zeile md-titel" }, ["Modell", "Größe", "Kontext", "Kann", "Format", ""].map((t) => el("span", {}, t)));
  const olh = ollamaHinweis(liste.map((m) => m.tag)); if (olh) olh.style.gridColumn = "1/-1";
  $("#md-liste").replaceChildren(...(olh ? [olh] : []), kopf, ...liste.map((m) => {
    const f = m.faehigkeiten || [], g = m.geladen, b = quantBits(m.quantisierung);
    const aktion = (icon, titel, fn, klasse = "") => el("button", { class: "md-ak " + klasse, title: titel, "aria-label": titel, html: ic(icon), onclick: fn });
    return el("div", { class: "md-zeile", "data-suche": [name(m.tag), m.tag, m.parameter, m.quantisierung].filter(Boolean).join(" ").toLowerCase() },
      el("div", { class: "md-modell" }, modellAv(m.tag),
        el("div", { class: "mw-name" }, el("b", {}, name(m.tag)),
          g ? el("small", { class: "md-aktiv" }, el("i"), "aktiv · " + (g.vram_gb ? `${zahl(g.vram_gb)} GB GPU` : `${zahl(g.gesamt_gb)} GB CPU`)) : el("small", {}, m.tag),
          modellHinweise(m))),
      el("div", { class: "md-zahl" }, el("b", {}, m.datei_gb ? zahl(m.datei_gb) + " GB" : "–"), el("small", {}, m.parameter ? m.parameter.replace(/B$/, " Mrd. Parameter") : "")),
      el("div", { class: "md-zahl" }, el("b", {}, m.kontext ? Math.round(m.kontext / 1024) + "k" : "–"), el("small", {}, "Token")),
      el("div", { class: "md-kann" }, FAEHIG.map(([k, icon, titel]) => el("span", { class: f.includes(k) ? "an" : "", title: (f.includes(k) ? "" : "nicht: ") + titel, html: ic(icon) }))),
      el("div", { class: "md-zahl", title: "Quantisierung: wie stark die Gewichte komprimiert sind – weniger Bit = kleiner und schneller, aber ungenauer" },
        el("b", {}, b ? b + " Bit" : (m.quantisierung !== "unknown" && m.quantisierung) || "–"),
        el("small", {}, [b ? m.quantisierung : null, m.architektur, m.schichten ? m.schichten + " Schichten" : null,
          m.experten ? `MoE ${m.experten_aktiv || "?"}/${m.experten}` : null].filter(Boolean).join(" · "))),
      el("div", { class: "md-aktionen" },
        aktion("chat", "Im Chat testen", () => { CH.modus = "eins"; CH.modell = m.tag; localStorage.setItem("mv-chatmodell", m.tag); zeige("s-chat"); }),
        aktion("pokal", "Im Benchmark auswählen", () => { AR.auswahl.add(m.tag); localStorage.setItem("mv-auswahl", JSON.stringify([...AR.auswahl])); zeige("s-vergleich"); }),
        S.einst.modelle_verwalten ? aktion("muell", "Löschen", async () => {
          if (!confirm(`${name(m.tag)} löschen? Die Modelldatei wird aus Ollama entfernt.`)) return;
          try { await api("api/modell/loeschen", { modell: m.tag }); await ladeStatus(); zeichneModelleTab(); } catch (err) { alert(err.message); } }, "weg") : null));
  }));  mdFiltern();
}

/* ---------- Modelle verwalten (Fenster) ---------- */
const BASIS_INFO = [["qwen3.5:2b", "Alibaba", "Kleinstes Basismodell, liest Bilder.", 4], ["gemma4:e4b", "Google", "Stark bei wenig Speicher, liest Bilder.", 6],
  ["qwen3.5:9b", "Alibaba", "Mittelklasse, liest Bilder.", 8], ["qwen3:14b", "Alibaba", "Größtes Basismodell, nur Text.", 12]];
const MW = { vorschlaege: null, suche: "", treffer: null, sort: "beliebt" };
const MW_SORT = [["beliebt", "Beliebt", "Beliebteste Modelle"], ["trend", "Im Trend", "Gerade im Trend auf Hugging Face"], ["neu", "Neueste", "Neueste Modelle"]];
// Erscheinungsdatum, veraltet, doppelt – damit man nicht aus Versehen alte oder gleiche Modelle gegeneinander testet
/* Modelle, die Ollama nicht laden kann – mit Grund und, wenn ein Update hilft, wie man Ollama aktualisiert */
const LADE_TEXT = { update: "braucht ein neueres Ollama", kein_chat: "kein Chat-Modell – nicht auswählbar", laden: "kein Sprachmodell – lässt sich nicht laden", fehlt: "nicht mehr installiert" };
const LADE_KURZ = { update: "Ollama-Update nötig", kein_chat: "kein Chat-Modell", laden: "lädt nicht", fehlt: "fehlt" };
const ladefehlerVon = (tag) => (S.status.ladefehler || {})[tag] || null;
function ollamaHinweis(tags, offen = true) {
  const lf = Object.entries(S.status.ladefehler || {}).filter(([t]) => !tags || tags.includes(t));
  const upd = lf.filter(([, x]) => x.art === "update"), o = S.status.ollama || {};
  if (!upd.length) return null;
  const befehl = (titel, text) => el("div", {}, el("small", {}, titel), el("code", {}, text));
  const knopf = el("button", { class: "knopf klein", title: "Nach dem Update: Modelle erneut laden lassen", onclick: async () => {
    knopf.disabled = true; knopf.textContent = "prüft …";
    for (const [t] of upd) await api("api/modell/pruefen", { modell: t }).catch(() => {});
    await ladeStatus(); zeichne(); } }, "Erneut prüfen");
  return el("div", { class: "box warn ol-hinweis" },
    el("b", {}, upd.length === 1 ? `${name(upd[0][0])} braucht ein neueres Ollama.` : `${upd.length} Modelle brauchen ein neueres Ollama.`), " ",
    `Installiert ist Version ${o.version || "?"}` + (o.neueste && o.update ? `, die neueste ist ${o.neueste}.` : ".") +
    ` Die Architektur ${[...new Set(upd.map(([, x]) => x.architektur).filter(Boolean))].map((a) => "„" + a + "“").join(", ") || ""} kennt diese Version noch nicht. Nach dem Update prüft die App die Modelle selbst neu.`,
    el("details", { open: offen }, el("summary", {}, "So aktualisierst du Ollama"),
      el("div", { class: "ol-befehl" }, o.mitgeliefert
        ? [befehl("Im Ordner der App (mitgeliefertes Ollama):", "docker compose pull ollama && docker compose up -d ollama")]
        : [befehl("Linux:", "curl -fsSL https://ollama.com/install.sh | sh"),
           befehl("Ollama im Docker-Container:", "docker pull ollama/ollama  # danach den Container neu erstellen"),
           el("small", {}, "Windows und macOS: Ollama-App → „Restart to update“ oder neu laden von ollama.com/download")])),
    S.arena?.job?.laeuft ? "" : knopf);
}
const modellHinweise = (m) => {
  const chips = [];
  const lf = m.ladefehler || ladefehlerVon(m.tag);
  if (lf) chips.push(el("span", { class: "md-warn ladefehler", title: lf.grund }, LADE_KURZ[lf.art] || "lädt nicht"));
  if (m.datum) { const [j, mo] = m.datum.split("-"); chips.push(el("span", { class: "mw-datum" + (m.alt ? " alt" : ""), title: "Erschienen bzw. auf Hugging Face seit " + m.datum },
    (mo ? MONATE[+mo - 1] + " " : "") + j)); }
  if (m.nachfolger) chips.push(el("span", { class: "md-warn", title: "Eine neuere Generation derselben Familie ist installiert – für aktuelle Vergleiche lieber die nehmen." }, "veraltet · " + name(m.nachfolger) + " ist neuer"));
  else if (m.alt) chips.push(el("span", { class: "md-warn", title: "Über zwei Jahre alt – neuere Modelle sind meist deutlich besser." }, "über 2 Jahre alt"));
  if (m.doppelt?.length) chips.push(el("span", { class: "md-warn", title: "Dasselbe Modell ist mehrfach installiert: " + m.doppelt.join(", ") }, "doppelt · auch als " + name(m.doppelt[0])));
  return chips.length ? el("div", { class: "mw-meta md-hinweise" }, chips) : null;
};
const modellAv = (tag, klasse = "") => mitLogo(el("span", { class: "mw-av " + klasse, style: `--farbe:${farbe(tag)}` }, name(tag).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase()), klasse === "opt-av" ? null : logoOrg(tag));
const avatar = (text, farbeA, org) => mitLogo(el("span", { class: "mw-av", style: `--farbe:${farbeA}` }, (text || "?").replace(/[^A-Za-zÄÖÜ]/g, "").slice(0, 2).toUpperCase() || "KI"), org);
function modellFenster() {
  const f = $("#fenster"); AB.offen = null;
  const vram = S.einst.vram_gb || S.einst.erkannt?.vram_gb || 0, maxGb = vram ? Math.max(vram - 1.5, 1.5) : 6;
  const inst = () => new Set(S.status.modelle || []);
  const inhalt = el("div", { class: "mw-inhalt" });
  const neu = async () => { await ladeStatus(); zeichne(); zeige_(); };   // zeichne() aktualisiert auch den Tab „Modelle“

  const karte = (r) => {
    const da = r.basis ? inst().has(r.id) : [...inst()].some((t) => t.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase()));
    const fuss = el("div", { class: "mw-fuss" });
    let fehler = null;
    const knopf = el("button", { class: "mw-los", onclick: async () => {
      knopf.disabled = true; fehler = null;
      try {
        let quant = r.quant;
        if (!r.basis && !quant) { const d = await api("api/hf/dateien?repo=" + encodeURIComponent(r.id)); const x = d.dateien.find((y) => /^Q4_K_M$/i.test(y.quant)) || d.dateien.find((y) => /Q4/i.test(y.quant)) || d.dateien[d.dateien.length - 1]; if (!x) throw new Error("keine passende Datei"); quant = x.quant; }
        await dlStarten(r, quant);
      } catch (e) { fehler = e.message; }
      knopf.disabled = false; aktualisiere();
    } }, "Installieren");
    const aktualisiere = () => {   // Stand vom Server: Download läuft weiter, auch nach Schließen des Fensters
      const d = dlFuer(r.basis ? r.id : null, r.basis ? null : r.id), jetztDa = da || inst().has(r.id) || d?.status === "fertig";
      if (jetztDa) fuss.replaceChildren(el("span", { class: "mw-da" }, "✓ installiert"));
      else if (aktivDl(d)) fuss.replaceChildren(el("div", { class: "mw-prozent" }, el("small", { title: d.detail || "" }, dlText(d)), el("div", { class: "fortschritt" + (d.status === "wartet" ? " wartet" : "") }, el("i", { style: `width:${Math.round(d.anteil * 100)}%` }))));
      else fuss.replaceChildren(...(fehler || d?.status === "fehler" ? [el("div", { class: "box fehler", style: "font-size:13px;margin-bottom:6px" }, fehler || d.fehler)] : []), knopf);
    };
    const hoer = () => { if (!fuss.isConnected && fuss.dataset.gesehen) DLS.hoerer.delete(hoer); else { if (fuss.isConnected) fuss.dataset.gesehen = 1; aktualisiere(); } };
    DLS.hoerer.add(hoer); aktualisiere();
    const passt = r.passt !== false;
    return el("div", { class: "mw-karte" + (da ? " da" : "") },
      el("div", { class: "mw-kopf" }, avatar(r.hersteller || r.titel, r.farbe || "#2a78d6", logoOrg(r.id, r.titel, r.hersteller)),
        el("div", { class: "mw-name" }, el("b", {}, r.titel), el("small", {}, r.hersteller || r.id)),
        r.basis ? el("span", { class: "mw-marke" }, "Im Benchmark") : null),
      el("div", { class: "mw-meta" }, ...(r.meta || []).map((m) => typeof m === "string" ? el("span", {}, m) : el("span", { class: m.cls, title: m.title }, m.text)),
        el("span", { class: "mw-ampel " + (passt ? "ok" : "warn") }, passt ? "passt auf deine Karte" : "zu groß – langsam")),
      r.warum ? el("p", {}, r.warum) : null, fuss);
  };

  function zeige_() {
    const teile = [];
    if (S.einst.modelle_verwalten) teile.push(el("div", { class: "mw-sortierung" }, el("span", {}, "Entdecken:"),
      MW_SORT.map(([k, t]) => el("button", { class: MW.treffer && MW.sort === k ? "an" : "", onclick: () => { MW.sort = k; suche(true); } }, t))));
    if (MW.treffer) {
      const titel = MW.suche ? `Suchergebnisse für „${MW.suche}“` : MW_SORT.find(([k]) => k === MW.sort)[2];
      teile.push(el("div", { class: "mw-abschnitt" }, el("b", {}, titel), el("button", { class: "cl-link", onclick: () => { MW.treffer = null; MW.suche = ""; q.value = ""; zeige_(); } }, "Zurück zu den Empfehlungen")),
        MW.treffer.length ? el("div", { class: "mw-raster" }, MW.treffer.map(karte)) : el("p", { class: "klein" }, "Keine passenden Modelle gefunden."));
    } else {
      const basis = BASIS_INFO.filter(([t]) => !inst().has(t)).map(([t, h, w, gb]) => ({ basis: true, id: t, titel: name(t), hersteller: h, warum: w, farbe: farbe(t),
        meta: [`ab ${gb} GB`], passt: vram ? gb <= vram : gb <= 4 }));
      const hf = MW.vorschlaege || [];
      teile.push(el("div", { class: "mw-abschnitt" }, el("b", {}, "Empfohlen"), MW.vorschlaege == null ? lade("lädt Vorschläge …", false) : null),
        el("div", { class: "mw-raster" }, [...basis, ...hf].map(karte)));
    }
    inhalt.replaceChildren(...teile);
  }
  const q = el("input", { type: "text", value: MW.suche, placeholder: "Hugging Face durchsuchen – z. B. llama, mistral, phi" });
  const suche = async (stoebern = false) => {
    MW.suche = q.value.trim(); if (!MW.suche && !stoebern) { MW.treffer = null; zeige_(); return; }
    inhalt.replaceChildren(lade("suche auf Hugging Face …"));
    try { const j = await api("api/hf/suche?q=" + encodeURIComponent(MW.suche) + "&sort=" + MW.sort);
      MW.treffer = j.treffer.map((t) => { const [h, n] = t.id.split("/"); return { id: t.id, titel: n.replace(/-GGUF$/i, "").replace(/[-_]/g, " "), hersteller: h,
        meta: [t.parameter && t.parameter, t.q4_gb && zahl(t.q4_gb) + " GB", t.vision && "liest Bilder", datumChip(t.datum)].filter(Boolean), passt: !t.knapp }; });
    } catch (e) { MW.treffer = []; }
    zeige_();
  };
  q.onkeydown = (ev) => { if (ev.key === "Enter") suche(); };
  q.oninput = () => { if (!q.value.trim() && MW.treffer) { MW.treffer = null; MW.suche = ""; zeige_(); } };
  f.style.setProperty("--nf", "#2a78d6");
  f.classList.add("breit");
  f.addEventListener("close", () => f.classList.remove("breit"), { once: true });
  f.replaceChildren(
    el("div", { class: "f-kopf" }, el("span", { class: "ic", html: ic("speicher") }),
      el("div", {}, el("h2", {}, "Modelle"), el("small", {}, vram ? `Deine Karte: ${zahl(vram, 0)} GB – empfohlen wird, was hineinpasst.` : "Ohne Grafikkarte laufen nur kleine Modelle flüssig.")),
      el("button", { class: "zu", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "f-inhalt" },
      S.einst.modelle_verwalten ? el("label", { class: "mw-suche" }, el("span", {}, "🤗"), q, el("button", { class: "knopf primaer klein", onclick: () => suche() }, "Suchen"))
        : el("div", { class: "box warn" }, "Modelle verwalten ist ausgeschaltet (Einstellungen → Sicherheit)."), inhalt));
  zeige_();
  if (!f.open) f.showModal();
  if (S.einst.modelle_verwalten && MW.vorschlaege == null) api("api/hf/vorschlaege").then((v) => {
    MW.vorschlaege = v.map((x) => { const [h, n] = x.hersteller.split(" · "); return { id: x.id, titel: n || x.hersteller, hersteller: h, warum: x.warum, quant: x.q4?.quant, farbe: "#6250d6",
      meta: [x.parameter, x.q4?.gb && zahl(x.q4.gb) + " GB", x.vision && "liest Bilder", datumChip(x.datum)].filter(Boolean), passt: !x.q4?.knapp }; });
    if (f.open && !MW.treffer) zeige_(); }).catch(() => { MW.vorschlaege = []; if (f.open) zeige_(); });
}

/* ---------- Chat ---------- */
const CH = { modus: "eins", modell: localStorage.getItem("mv-chatmodell") || "", vergleich: new Set(), think: false, verlauf: {}, abbruch: null,
  aufgabe: null, antwort: null, bewModus: "blind", fach: "alle", bild: true };
const installiert = () => S.status.modelle || [];
const refKlasse = (n) => n <= 2 ? "n1" : n <= 4 ? "n3" : "n5";
async function zeichneChatLinks() {
  const ds = aktuellerDs(), panel = $("#ch-links");
  if (!panel.querySelector(":scope > .ch-inhalt")) panel.replaceChildren(el("div", { class: "ch-ds-zeile" }), el("div", { class: "ch-inhalt" }));
  panel.querySelector(".ch-ds-zeile").replaceChildren(dsAuswahl());
  const box = panel.querySelector(".ch-inhalt");
  zeichneOptionen();
  if (!$("#ablauf").childElementCount) ablaufLeer();
  $("#s-chat .drei").classList.toggle("ohne-links", !ds);
  if ($("#verlauf").childElementCount === 1 && $("#verlauf .leerzustand")) $("#verlauf .leerzustand").replaceWith(leerChat());
  if (!ds) { box.replaceChildren(); return; }
  if (!S.aufgaben[ds.id]) box.replaceChildren(el("div", { class: "cl-mitte" }, lade("lädt Aufgaben …")));
  let liste; try { liste = await aufgaben(ds.id); } catch (e) { box.replaceChildren(el("div", { class: "cl-mitte" }, el("div", { class: "box fehler" }, e.message))); return; }
  if (!liste.find((a) => a.id === CH.aufgabe)) { CH.aufgabe = liste[0]?.id; CH.antwort = null; }
  const idx = liste.findIndex((x) => x.id === CH.aufgabe), a = liste[idx];
  if (istFragen(ds)) return zeichneFrageLinks(box, ds, liste, idx);
  const gehe = (i) => { CH.aufgabe = liste[(i + liste.length) % liste.length].id; CH.antwort = null; CH.mehr = false; zeichneChatLinks(); };

  /* oben: Aufgabe wählen */
  const faecher = [...new Set(liste.map((x) => x.fach))];
  const wahl = el("select", { class: "cl-select", onchange: () => gehe(liste.findIndex((x) => x.id === wahl.value)) },
    faecher.map((f) => el("optgroup", { label: f }, liste.filter((x) => x.fach === f).map((x) => el("option", { value: x.id, selected: x.id === CH.aufgabe }, x.thema || x.id)))));
  const kopf = el("div", { class: "cl-kopf" },
    el("button", { class: "cl-pfeil", title: "Vorherige Aufgabe", onclick: () => gehe(idx - 1) }, "‹"), wahl,
    el("button", { class: "cl-pfeil", title: "Nächste Aufgabe", onclick: () => gehe(idx + 1) }, "›"));
  if (!a) { box.replaceChildren(kopf); return; }

  /* Mitte: Aufgabe + Antworten */
  if (!a.antworten.find((x) => x.id === CH.antwort)) CH.antwort = a.antworten[0]?.id;
  const x = a.antworten.find((y) => y.id === CH.antwort), modelle = chatModelle();
  const text = el("div", { class: "cl-text" + (CH.mehr ? " offen" : "") }, a.aufgabe);
  const mitte = el("div", { class: "cl-mitte" },
    el("div", { class: "cl-meta" }, `${a.fach} · ${a.max_punkte} Punkte` + (a.klasse ? ` · Klasse ${a.klasse}` : ""), el("span", { class: "klein", style: "margin-left:auto" }, `${idx + 1} / ${liste.length}`)),
    text,
    (a.aufgabe.length > 160 || a.aufgabe.split("\n").length > 4) ? el("button", { class: "cl-link", onclick: () => { CH.mehr = !CH.mehr; text.classList.toggle("offen", CH.mehr); } }, CH.mehr ? "Weniger anzeigen" : "Mehr anzeigen") : null,
    bilderVon(ds.id, a, true),
    el("div", { class: "cl-titel" }, "Schülerantwort wählen"),
    el("div", { class: "cl-noten" }, a.antworten.map((y, i) => el("button", { class: "cl-note " + refKlasse(y.referenz.note) + (y.id === CH.antwort ? " an" : ""),
      title: y.antwort.slice(0, 300) + (y.falle ? "\n\nFalle: " + y.falle : ""), onclick: () => { CH.antwort = y.id; zeichneChatLinks(); } },
      el("small", {}, `Antwort ${i + 1}`), el("b", {}, "Note " + y.referenz.note), y.falle ? el("small", { class: "falle" }, "Falle") : null))));

  /* unten (fest): Modus + Bewerten */
  const fuss = el("div", { class: "cl-fuss" },
    el("div", { class: "seg" }, ["blind", "werkzeuge", "muster"].map((k) => el("button", { class: k === CH.bewModus ? "an" : "", title: MODI[k].kurz, onclick: () => { CH.bewModus = k; zeichneChatLinks(); } },
      { blind: "Nur Aufgabe", werkzeuge: "Werkzeuge", muster: "Musterlösung" }[k]))),
    a.abbildungen?.length ? el("label", { class: "schalter klein", title: "Modelle mit Bildverständnis bekommen das echte Bild statt der Textbeschreibung" },
      el("input", { type: "checkbox", checked: CH.bild, onchange: (ev) => { CH.bild = ev.target.checked; zeichneChatLinks(); } }), el("span", { class: "toggle" }),
      CH.bild ? "Bild senden" + (modelle.some((m) => !(S.status.vision || []).includes(m)) ? " (nicht alle gewählten Modelle können Bilder)" : "") : "Bild senden (aus: nur Beschreibung)") : null,
    el("button", { class: "knopf primaer cl-los", disabled: !S.status.ok || !modelle.length || !x, onclick: () => bewerte(ds, a, x) },
      !modelle.length ? "Kein Modell gewählt" : modelle.length === 1 ? "Bewerten mit " + name(modelle[0]) : `Bewerten mit ${modelle.length} Modellen`),
    el("button", { class: "cl-link", style: "align-self:center", onclick: () => {
      $("#text").value = `Aufgabe:\n${a.aufgabe}\n\nSchülerantwort:\n${x ? x.antwort : ""}\n\nWie würdest du diese Antwort bewerten?`; $("#text").focus(); passeText(); } }, "Stattdessen als Nachricht in den Chat"));
  const scroll = box.querySelector(".cl-mitte")?.scrollTop || 0;
  box.replaceChildren(kopf, mitte, fuss);
  if (box.dataset.aufgabe === a.id) mitte.scrollTop = scroll;
  box.dataset.aufgabe = a.id;
}
function zeichneFrageLinks(box, ds, liste, idx) {
  const f = liste[idx], modelle = chatModelle();
  const gehe = (i) => { CH.aufgabe = liste[(i + liste.length) % liste.length].id; CH.sollZeigen = false; zeichneChatLinks(); };
  const themen = [...new Set(liste.map((x) => x.thema || "allgemein"))];
  const wahl = el("select", { class: "cl-select", onchange: () => gehe(liste.findIndex((x) => x.id === wahl.value)) },
    themen.map((t) => el("optgroup", { label: t }, liste.filter((x) => (x.thema || "allgemein") === t).map((x) => el("option", { value: x.id, selected: x.id === CH.aufgabe }, x.frage.length > 60 ? x.frage.slice(0, 60) + " …" : x.frage)))));
  const kopf = el("div", { class: "cl-kopf" }, el("button", { class: "cl-pfeil", title: "Vorherige Frage", onclick: () => gehe(idx - 1) }, "‹"), wahl,
    el("button", { class: "cl-pfeil", title: "Nächste Frage", onclick: () => gehe(idx + 1) }, "›"));
  if (!f) { box.replaceChildren(kopf); return; }
  const mitte = el("div", { class: "cl-mitte" },
    el("div", { class: "cl-meta" }, (f.thema ? f.thema + " · " : "") + WERTUNG_TEXT[f.wertung], el("span", { class: "klein", style: "margin-left:auto" }, `${idx + 1} / ${liste.length}`)),
    f.kontext ? el("div", { class: "cl-text klein", style: "max-height:6em" }, f.kontext) : null,
    el("div", { class: "cl-text offen" }, f.frage),
    f.optionen ? el("div", { class: "cl-noten" }, f.optionen.map((o, i) => el("div", { class: "cl-note" }, el("small", {}, "ABCDEFGH"[i]), el("span", { style: "font-size:14px" }, o)))) : null,
    bilderVon(ds.id, f, true),
    el("button", { class: "cl-link", onclick: () => { CH.sollZeigen = !CH.sollZeigen; zeichneChatLinks(); } }, CH.sollZeigen ? "Soll-Antwort verbergen" : "Soll-Antwort zeigen"),
    CH.sollZeigen ? el("div", { class: "box ok", style: "font-size:14px" }, f.antwort) : null);
  const fuss = el("div", { class: "cl-fuss" },
    f.bild ? el("label", { class: "schalter klein" }, el("input", { type: "checkbox", checked: CH.bild, onchange: (ev) => { CH.bild = ev.target.checked; } }), el("span", { class: "toggle" }), "Bild senden") : null,
    el("button", { class: "knopf primaer cl-los", disabled: !S.status.ok || !modelle.length, onclick: () => frageStellen(ds, f) },
      !modelle.length ? "Kein Modell gewählt" : modelle.length === 1 ? "Frage stellen an " + name(modelle[0]) : `Frage stellen an ${modelle.length} Modelle`),
    el("button", { class: "cl-link", style: "align-self:center", onclick: () => { $("#text").value = (f.kontext ? f.kontext + "\n\n" : "") + f.frage; $("#text").focus(); passeText(); } }, "Stattdessen als Nachricht in den Chat"));
  box.replaceChildren(kopf, mitte, fuss);
}
const KNOTEN_FRAGE = [["abbildung", "Bild ansehen", "das Modell bekommt das Bild"], ["antworten", "Antworten", "das Modell antwortet"]];
async function frageStellen(ds, f) {
  const modelle = chatModelle(); if (!modelle.length || !$("#stopp").hidden) return;
  ans(el("div", { class: "auftrag" }, el("b", {}, `Frage · ${f.thema || ds.name}`), f.frage));
  const raster = ans(el("div", { class: "bewertung" }));
  CH.abbruch = new AbortController(); laeuft(true);
  for (const m of modelle) {
    const schritte = el("div", { class: "schritte" }, lade("startet …", false)), karte = el("div", { class: "bw" }, el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${farbe(m)}` }), el("b", {}, name(m))), schritte);
    raster.append(karte);
    ablaufStart("Ablauf · Frage", m, KNOTEN_FRAGE);
    try {
      await stream("api/frage", { modell: m, datensatz: ds.id, frage_id: f.id, bild: CH.bild, think: CH.think }, (j) => {
        if (j.knoten) {
          const st = j.knoten === "abbildung" && !j.ausgabe?.bild ? "aus" : j.status;
          schritt(j.knoten, st, j.kurz || (j.status === "laeuft" ? "läuft …" : null), j.sekunden, j.ausgabe ? { eingabe: j.eingabe, ausgabe: j.ausgabe } : null);
          if (j.knoten === "wertung" && j.ausgabe) kv("wertung", [["Soll", kuerze(j.ausgabe.soll, 140)], ["Ist", kuerze(j.ausgabe.ist, 140)], ["Wertung", WERTUNG_TEXT[j.ausgabe.wertung]], ["Begründung", j.ausgabe.erklaerung], ["Geschätzt", j.ausgabe.geschaetzt ? "ja (ohne Prüfer)" : null]]);
          if (j.status === "laeuft") schritte.replaceChildren(lade("antwortet …", false));
        }
        if (j.fertig) {
          if (j.fehler || !j.ergebnis) { schritte.textContent = "Fehler: " + (j.fehler || "keine Antwort"); return; }
          const e = j.ergebnis;
          karte.replaceChildren(...[el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${farbe(m)}` }), el("b", {}, name(m)), el("span", { class: "klein", style: "margin-left:auto" }, zahl(e.sekunden) + " s")),
            el("div", { class: "note" }, el("span", { class: "urteil " + (e.richtig ? "ok" : "nein") }, e.richtig ? "richtig" : "falsch"), e.geschaetzt ? el("span", { class: "badge" }, "geschätzt") : null, e.bild ? el("span", { class: "badge" }, "Bild gesehen") : null),
            el("div", {}, e.antwort || "–"),
            el("div", { class: "klein", style: "border-top:1px solid var(--linie);padding-top:6px" }, `Soll: ${e.soll}` + (e.erklaerung ? ` · ${e.erklaerung}` : ""))].filter(Boolean));
        }
      }, CH.abbruch.signal);
    } catch (e) { schritte.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler: " + e.message; }
    if (CH.abbruch.signal.aborted) break;
  }
  laeuft(false);
}
function chatModelle() { return CH.modus === "alle" ? [...CH.vergleich].filter((t) => installiert().includes(t)) : (installiert().includes(CH.modell) ? [CH.modell] : []); }
function zeichneOptionen() {
  const inst = installiert();
  if (!inst.includes(CH.modell)) CH.modell = inst[0] || "";
  if (!CH.vergleich.size) inst.slice(0, 3).forEach((t) => CH.vergleich.add(t));
  const neuLinks = () => { zeichneOptionen(); if (S.aufgaben[aktuellerDs()?.id]) zeichneChatLinks(); };
  const teile = [el("div", { class: "seg", style: "flex:0 0 auto" }, [["eins", "Ein Modell"], ["alle", "Vergleichen"]].map(([k, t]) => el("button", { class: CH.modus === k ? "an" : "", style: "padding:6px 12px", onclick: () => { CH.modus = k; neuLinks(); } }, t)))];
  if (!inst.length) teile.push(el("span", { class: "klein" }, S.status.ok ? "Kein Modell installiert – siehe Einrichtung." : "Ollama nicht verbunden."));
  else if (CH.modus === "eins") teile.push(el("select", { onchange: (ev) => { CH.modell = ev.target.value; localStorage.setItem("mv-chatmodell", CH.modell); neuLinks(); } }, [el("button", {}, el("selectedcontent")),
    ...inst.map((t) => el("option", { value: t, selected: t === CH.modell }, modellAv(t, "opt-av"), el("span", {}, name(t))))]));
  else teile.push(el("div", { class: "chips-w" }, inst.map((t) => el("label", { class: "wchip" + (CH.vergleich.has(t) ? " an" : "") },
    el("input", { type: "checkbox", checked: CH.vergleich.has(t), onchange: (ev) => { ev.target.checked ? CH.vergleich.add(t) : CH.vergleich.delete(t); neuLinks(); } }),
    el("span", { class: "swatch", style: `--farbe:${farbe(t)}` }), name(t)))));
  teile.push(el("button", { class: "knopf klein", title: "Modelle hinzufügen oder löschen", onclick: modellFenster }, "+"),
    el("label", { class: "schalter klein" }, el("input", { type: "checkbox", checked: CH.think, onchange: (ev) => CH.think = ev.target.checked }), el("span", { class: "toggle" }), "Thinking"),
    el("button", { class: "knopf klein", style: "margin-left:auto", onclick: () => { $("#system").hidden = !$("#system").hidden; } }, "System-Prompt"),
    el("button", { class: "knopf klein", html: ic("neu") + "Neu", onclick: () => { CH.verlauf = {}; $("#verlauf").replaceChildren(leerChat()); ablaufLeer(); } }));
  $("#ch-optionen").replaceChildren(...teile);
}
const leerChat = () => el("div", { class: "leerzustand", style: "margin:auto" }, el("b", {}, "Frag die Modelle"),
  !aktuellerDs() ? "Frei chatten. Mit einem Datensatz kannst du hier auch Aufgaben bewerten oder Fragen stellen lassen."
    : istFragen(aktuellerDs()) ? "Frei chatten – oder links eine Frage wählen und den Modellen stellen." : "Frei chatten – oder links eine Aufgabe und eine Schülerantwort wählen und bewerten lassen.");
$("#verlauf").append(leerChat());
/* System-Prompt: mit Demo-Daten der Schul-Assistent als Standard, ohne Demo-Daten leer. Eigener Text bleibt gespeichert. */
const SYS = { schule: "" };
const sysStandard = () => S.einst.demo ? SYS.schule : "";
function setzeSystem() { if (SYS.schule && localStorage.getItem("mv-system")?.trim() === SYS.schule.trim()) localStorage.removeItem("mv-system");
  const eigen = localStorage.getItem("mv-system"); $("#system").value = eigen != null ? eigen : sysStandard(); $("#system").placeholder = "System-Prompt (leer = ohne)"; }
api("api/standard-system").then((j) => { SYS.schule = j.system; setzeSystem(); }).catch(() => {});
$("#system").oninput = () => { const v = $("#system").value; if (v.trim() === sysStandard().trim()) localStorage.removeItem("mv-system"); else localStorage.setItem("mv-system", v); };
const passeText = () => { const t = $("#text"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; };
$("#text").oninput = passeText;
$("#text").onkeydown = (ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); sende(); } };
$("#senden").onclick = () => sende();
$("#stopp").onclick = () => CH.abbruch?.abort();
function ans(ende) { const v = $("#verlauf"); v.querySelector(".leerzustand")?.remove(); v.append(ende); v.scrollTop = v.scrollHeight; return ende; }
function laeuft(an) { $("#senden").hidden = an; $("#stopp").hidden = !an; }

/* ---------- Ablauf (rechts): Knoten-Flow, der nächste Knoten erscheint erst, wenn der vorige fertig ist ---------- */
const AB = { schritte: {}, folge: [] };
const NF = { eingabe: ["chat", "#2a78d6"], laden: ["speicher", "#6250d6"], prompt: ["buch", "#3b9fbf"], denken: ["gehirn", "#b05cc9"], antwort: ["stift", "#1baf7a"], speicher: ["speicher", "#e09b00"],
  loesen: ["birne", "#e09b00"], abbildung: ["bild", "#e87ba4"], frage: ["chat", "#2a78d6"], antworten: ["stift", "#1baf7a"], wertung: ["waage", "#0f9d58"], werkzeug: ["werkzeug", "#3b9fbf"], bewerten: ["liste", "#1baf7a"], note: ["rechner", "#6250d6"], ergebnis: ["chat", "#2a78d6"], referenz: ["schloss", "#b3261e"], vergleich: ["waage", "#0f9d58"] };
const CHAT_SCHRITTE = [["eingabe", "Eingabe", "System-Prompt + Verlauf"], ["laden", "Modell laden", "in den Speicher"], ["prompt", "Prompt lesen", "Prefill"],
  ["denken", "Denken", "nur mit Thinking"], ["antwort", "Antwort", "Token für Token"], ["speicher", "Speicher", "GPU oder CPU"]];
function knoten(id, titel, sub) {
  const [icon, farbeN] = NF[id] || ["chat", "#7c8496"];
  const k = { id, titel, icon, farbeN, status: "wartet", paare: [], detail: null, sub: el("div", { class: "sub" }, sub || ""), sek: el("span", { class: "sek" }) };
  k.el = el("div", { class: "knoten", style: `--nf:${farbeN}`, tabindex: 0, role: "button" },
    el("div", { class: "reihe" }, el("span", { class: "ic", html: ic(icon) }), el("div", { class: "t" }, el("b", {}, titel), k.sub), k.sek, el("span", { class: "pfeil" }, "›")));
  k.el.onclick = () => { if (k.paare.length || k.detail) oeffneKnoten(k); };
  k.el.onkeydown = (ev) => { if ((ev.key === "Enter" || ev.key === " ") && (k.paare.length || k.detail)) { ev.preventDefault(); oeffneKnoten(k); } };
  k.kante = el("div", { class: "kante" });
  return k;
}
function ablaufLeer() {
  $("#ablauf").replaceChildren(el("h3", {}, "Ablauf"), el("p", { class: "klein", style: "margin:2px 0 14px" }, "Sobald du sendest oder bewerten lässt, baut sich hier der Ablauf Schritt für Schritt auf – mit Zeiten, Token und Speicher."),
    el("div", { class: "flow vorschau" }, CHAT_SCHRITTE.slice(0, 3).flatMap(([id, t, sub], i) => { const k = knoten(id, t, sub); k.el.style.animation = "none"; return i ? [el("div", { class: "kante" }), k.el] : [k.el]; })));
}
function ablaufStart(titel, modell, liste) {
  AB.schritte = {}; AB.folge = []; AB.modellPaare = []; AB.summe = el("div", { class: "summe", hidden: true });
  AB.flow = el("div", { class: "flow" });
  for (const [id, t, sub] of liste) { const k = knoten(id, t, sub); AB.schritte[id] = k; AB.folge.push(k); }
  $("#ablauf").replaceChildren(el("h3", {}, titel), el("div", { class: "kopfzeile" }, el("span", { class: "swatch", style: `--farbe:${farbe(modell)}` }), el("b", {}, name(modell)), el("code", {}, modell)), AB.flow, AB.summe);
  zeigeFolge();
}
function zeigeFolge() {   // der Reihe nach einblenden – bis zum ersten Knoten, der noch wartet; übersprungene Schritte gar nicht
  let offen = true, davor = 0;
  AB.folge.forEach((k) => {
    const sichtbar = offen && k.status !== "wartet" && k.status !== "aus";
    if (sichtbar && !k.el.isConnected) { if (davor) AB.flow.append(k.kante); AB.flow.append(k.el); }
    if (!sichtbar && k.el.isConnected) { k.el.remove(); k.kante.remove(); }
    if (sichtbar) davor++;
    if (k.status === "wartet" || k.status === "laeuft") offen = false;
    k.kante.classList.toggle("aktiv", k.status === "laeuft");
  });
  $("#ablauf").scrollTop = $("#ablauf").scrollHeight;
}
function steckbrief(m) {
  if (!m || m.fehler) return;
  const f = m.faehigkeiten || [], teile = [m.parameter, m.quantisierung, m.kontext && Math.round(m.kontext / 1024) + "k Kontext", m.datei_gb && zahl(m.datei_gb) + " GB",
    f.includes("vision") && "Bilder", f.includes("thinking") && "Thinking"].filter(Boolean);
  // keine Chips im Panel – die Modelldaten stehen im Fenster von „Modell laden“
  AB.modellPaare = [["Parameter", m.parameter], ["Quantisierung", m.quantisierung], ["Max. Kontext", m.kontext && m.kontext + " Token"], ["Schichten", m.schichten],
    ["Datei", m.datei_gb && zahl(m.datei_gb) + " GB"], ["Familie", m.familie], ["Fähigkeiten", f.join(", ")]];
}
function kv(id, paare) {
  const k = AB.schritte[id]; if (!k) return;
  if (id === "laden") paare = [...paare, ...(AB.modellPaare || [])];
  k.paare = paare.filter(([, v]) => v != null && v !== "" && v !== false);
  klickbar(k);
}
function klickbar(k) {
  k.el.classList.toggle("klickbar", !!(k.paare.length || k.detail));
  if (AB.offen === k) fuelleFenster(k);   // offenes Fenster live aktualisieren
}
const STATUS_TEXT = { laeuft: "läuft", fertig: "fertig", fehler: "Fehler", aus: "übersprungen", wartet: "wartet" };
function fuelleFenster(k) {
  const f = $("#fenster"), d = k.detail || {}, roh = d && (d.eingabe !== undefined || d.ausgabe !== undefined) ? d : null;
  f.style.setProperty("--nf", k.farbeN);
  f.replaceChildren(
    el("div", { class: "f-kopf" }, el("span", { class: "ic", html: ic(k.icon) }),
      el("div", {}, el("h2", { id: "fenster-titel" }, k.titel), el("small", {}, k.sub.textContent)),
      el("span", { class: "status-tag " + k.status }, STATUS_TEXT[k.status] + (k.sek.textContent ? " · " + k.sek.textContent : "")),
      el("button", { class: "zu", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "f-inhalt" },
      k.paare.length ? el("div", { class: "kv" }, k.paare.flatMap(([a, v]) => [el("span", {}, a), el("span", {}, String(v))])) : null,
      roh ? [roh.eingabe !== undefined ? el("details", { open: true }, el("summary", { class: "klein" }, "Eingabe"), el("pre", {}, JSON.stringify(roh.eingabe, null, 1))) : null,
             roh.ausgabe !== undefined ? el("details", { open: true }, el("summary", { class: "klein" }, "Ausgabe"), el("pre", {}, JSON.stringify(roh.ausgabe, null, 1))) : null]
        : k.detail ? el("details", {}, el("summary", { class: "klein" }, "Rohdaten"), el("pre", {}, JSON.stringify(k.detail, null, 1))) : null));
}
function oeffneKnoten(k) {
  const f = $("#fenster"); AB.offen = k; fuelleFenster(k);
  if (!f.open) f.showModal();
}
$("#fenster").addEventListener("close", () => { AB.offen = null; });
$("#fenster").addEventListener("click", (ev) => { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });   // Klick daneben schließt
const kuerze = (t, n = 90) => { t = String(t ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + " …" : t; };
const uhr = (iso) => { try { return new Date(iso).toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit" }); } catch { return null; } };
function schritt(id, status, sub, sek, detail) {
  const k = AB.schritte[id]; if (!k) return;
  k.status = status; k.el.className = "knoten " + status;
  if (sub != null) k.sub.textContent = sub;
  if (sek != null) k.sek.textContent = zahl(sek) + " s";
  if (detail) k.detail = detail;
  klickbar(k);
  zeigeFolge();
}

/* ---------- Senden ---------- */
async function sende() {
  const text = $("#text").value.trim(), modelle = chatModelle();
  if (!text || !modelle.length || !$("#stopp").hidden) return;
  $("#text").value = ""; passeText();
  ans(el("div", { class: "blase du" }, text));
  const huelle = modelle.length > 1 ? ans(el("div", { class: "vergleich" })) : null;
  CH.abbruch = new AbortController(); laeuft(true);
  const antworten = {};
  for (const m of modelle) {   // nacheinander: auf einer Grafikkarte ist das schneller als parallel
    const verlauf = (CH.verlauf[m] ||= []);
    verlauf.push({ role: "user", content: text });
    const gedanken = el("div", { class: "gedanken", hidden: true }), inhalt = el("div", { class: "md" }), info = el("span", { class: "rechts" }, lade("lädt …", false));
    let roh = "", geplant = false;   // Rohtext der Antwort; angezeigt wird er als Markdown (ohne HTML, siehe markdown())
    const zeigeMd = () => { geplant = false; inhalt.replaceChildren(...markdown(roh)); };
    const blase = el("div", { class: "blase ki" }, el("div", { class: "ki-kopf" }, el("span", { class: "swatch", style: `--farbe:${farbe(m)}` }), name(m), info), gedanken, inhalt);
    huelle ? huelle.append(blase) : ans(blase);
    ablaufStart("Ablauf · Nachricht", m, CHAT_SCHRITTE.map(([id, t, sub]) => [id, t, id === "denken" ? (CH.think ? "Thinking an" : "Thinking aus") : sub]));
    if (!CH.think) schritt("denken", "aus");
    const t0 = performance.now(); let erstes = false, dachte = false, ttft = null;
    try {
      await stream("api/chat", { modell: m, nachrichten: verlauf, think: CH.think, system: $("#system").value.trim() }, (j) => {
        if (j.error) throw new Error(j.error);
        if (j.vorab) { const v = j.vorab, o = v.optionen || {};
          steckbrief(v.modell);
          schritt("eingabe", "fertig", `${v.nachrichten} Nachrichten` + (!v.system ? " · ohne System-Prompt" : v.system !== SYS.schule ? " · eigener System-Prompt" : ""), null, { system: v.system, optionen: v.optionen, think: v.think });
          kv("eingabe", [["Zeichen", verlauf.reduce((n, x) => n + x.content.length, 0) + v.system.length], ["Temperatur", o.temperature], ["Kontextfenster", o.num_ctx && o.num_ctx + " Token"],
            ["Antwort max.", o.num_predict > 0 ? o.num_predict + " Token" : "unbegrenzt"], ["Thinking", v.think ? "an" : "aus"], ["System", v.system ? kuerze(v.system, 70) : "keiner"]]);
          schritt("laden", v.geladen ? "fertig" : "laeuft", v.geladen ? "war schon im Speicher" : "lädt in den Speicher …", null, v.modell);
          AB.entladen = v.entladen?.length ? v.entladen.map(name).join(", ") : null;
          kv("laden", [["Status", v.geladen ? "bereits geladen" : "wird geladen"], ["Entladen", AB.entladen]]);
          schritt("prompt", "laeuft"); return; }
        if (j.nachher) { const n = j.nachher;
          schritt("speicher", n.gesamt_gb ? "fertig" : "aus", n.gesamt_gb ? (n.vram_gb >= n.gesamt_gb * 0.99 ? `komplett auf der Grafikkarte` : n.vram_gb ? `teils GPU, teils CPU` : `nur im Arbeitsspeicher (CPU)`) : "keine Angabe", null, n);
          kv("speicher", [["Grafikspeicher", n.vram_gb != null && zahl(n.vram_gb) + " GB"], ["Gesamt", n.gesamt_gb && zahl(n.gesamt_gb) + " GB"], ["Auf der GPU", n.gesamt_gb ? Math.round(100 * n.vram_gb / n.gesamt_gb) + " %" : null],
            ["Kontext", n.kontext && n.kontext + " Token"], ["Bleibt geladen bis", n.bleibt_bis && uhr(n.bleibt_bis)]]);
          return; }
        const msg = j.message || {};
        if (!erstes && (msg.thinking || msg.content)) { erstes = true; ttft = (performance.now() - t0) / 1000; schritt("laden", "fertig"); schritt("prompt", "fertig"); }
        if (msg.thinking) { if (!dachte) { dachte = true; schritt("denken", "laeuft"); } gedanken.hidden = false; gedanken.textContent += msg.thinking; }
        if (msg.content) { if (dachte && AB.schritte.denken.status === "laeuft") schritt("denken", "fertig", `${gedanken.textContent.split(/\s+/).length} Wörter gedacht`);
          if (AB.schritte.antwort.status !== "laeuft") schritt("antwort", "laeuft", "schreibt …");
          roh += msg.content; if (!geplant) { geplant = true; requestAnimationFrame(zeigeMd); } info.textContent = "schreibt …"; $("#verlauf").scrollTop = $("#verlauf").scrollHeight; }
        if (j.done) {
          const s = (j.eval_duration || 0) / 1e9, ps = (j.prompt_eval_duration || 0) / 1e9, ls = (j.load_duration || 0) / 1e9;
          info.textContent = `${zahl((performance.now() - t0) / 1000)} s` + (s ? ` · ${Math.round(j.eval_count / s)} Token/s` : "");
          schritt("laden", "fertig", null, ls);
          schritt("prompt", "fertig", `${j.prompt_eval_count || 0} Token` + (ps ? ` · ${Math.round((j.prompt_eval_count || 0) / ps)} Token/s` : ""), ps);
          if (dachte) schritt("denken", "fertig", `${gedanken.textContent.split(/\s+/).length} Wörter gedacht`);
          schritt("antwort", "fertig", `${j.eval_count || 0} Token` + (s ? ` · ${Math.round(j.eval_count / s)} Token/s` : ""), s);
          kv("laden", [["Ladezeit", zahl(ls, 2) + " s"], ["Entladen", AB.entladen]]);
          kv("prompt", [["Token gelesen", j.prompt_eval_count || 0], ["Geschwindigkeit", ps ? Math.round((j.prompt_eval_count || 0) / ps) + " Token/s" : null], ["Dauer", zahl(ps, 2) + " s"]]);
          if (dachte) kv("denken", [["Länge", gedanken.textContent.length + " Zeichen"], ["Anteil an der Antwort", Math.round(100 * gedanken.textContent.length / Math.max(1, gedanken.textContent.length + roh.length)) + " %"]]);
          kv("antwort", [["Token erzeugt", j.eval_count || 0], ["Geschwindigkeit", s ? Math.round(j.eval_count / s) + " Token/s" : null], ["Dauer", zahl(s, 2) + " s"],
            ["Erstes Token nach", ttft != null && zahl(ttft, 2) + " s"], ["Ende", j.done_reason === "length" ? "Limit erreicht" : j.done_reason === "stop" ? "fertig" : j.done_reason]]);
          AB.summe.hidden = false; AB.summe.textContent = `Gesamt ${zahl((j.total_duration || 0) / 1e9, 2)} s laut Ollama · ${zahl((performance.now() - t0) / 1000, 2)} s im Browser`;
          schritt("speicher", "laeuft", "messe …");
        }
      }, CH.abbruch.signal);
    } catch (e) { info.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler"; if (e.name !== "AbortError") { roh = ""; inhalt.textContent = e.message; }
      for (const k of Object.keys(AB.schritte)) if (AB.schritte[k].status === "laeuft") schritt(k, "fehler", e.name === "AbortError" ? "abgebrochen" : e.message); }
    if (roh) zeigeMd();
    verlauf.push({ role: "assistant", content: roh || inhalt.textContent });
    antworten[m] = roh || inhalt.textContent;
    if (CH.abbruch.signal.aborted) break;
  }
  laeuft(false);
  if (huelle && S.status.pruefer && Object.keys(antworten).length > 1) ans(prueferKnopf(text, antworten));
}
function prueferKnopf(frage, antworten) {
  const box = el("div", { style: "align-self:stretch" });
  box.append(el("button", { class: "knopf klein", html: ic("pokal") + "Prüfer vergleichen lassen", onclick: async (ev) => {
    ev.currentTarget.disabled = true; box.append(lade("Prüfer denkt …", false));
    try { const j = await api("api/pruefer-chat", { frage, antworten });
      box.replaceChildren(el("div", { class: "bw" }, el("b", {}, "Prüfer: " + (j.modell || "")), el("div", {}, j.rangfolge.map((t, i) => `${i + 1}. ${name(t)}${j.bewertungen[t]?.gesamt != null ? " (" + zahl(j.bewertungen[t].gesamt) + "/10)" : ""}`).join(" · ")), j.fazit ? el("div", { class: "klein" }, j.fazit) : null));
    } catch (e) { box.replaceChildren(el("div", { class: "box fehler" }, e.message)); } } }));
  return box;
}

/* ---------- Bewerten ---------- */
const KNOTEN = [["abbildung", "Bild ansehen", "das Modell bekommt das Bild"], ["loesen", "Selbst lösen", "eigene Lösung des Modells"], ["bewerten", "Bewerten", "Punkte, Feedback, Tipp"]];
async function bewerte(ds, a, x) {
  const modelle = chatModelle(); if (!modelle.length || !x || !$("#stopp").hidden) return;
  ans(el("div", { class: "auftrag" }, el("b", {}, `Bewerten · ${a.id} · ${MODI[CH.bewModus].name}`), x.antwort));
  const raster = ans(el("div", { class: "bewertung" }));
  CH.abbruch = new AbortController(); laeuft(true);
  for (const m of modelle) {
    const schritte = el("div", { class: "schritte" }, lade("startet …", false)), karte = el("div", { class: "bw" }, el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${farbe(m)}` }), el("b", {}, name(m))), schritte);
    raster.append(karte);
    ablaufStart("Ablauf · Bewertung", m, KNOTEN);
    const t0 = performance.now();
    try {
      await stream("api/pipeline", { modell: m, datensatz: ds.id, aufgabe_id: a.id, antwort_id: x.id, antwort: x.antwort, think: CH.think,
        loesen: CH.bewModus === "werkzeuge", werkzeuge: CH.bewModus === "werkzeuge", musterloesung: CH.bewModus === "muster", bild: CH.bild }, (j) => {
        if (j.knoten) {
          const st = j.knoten === "abbildung" && !j.ausgabe?.bilder ? "aus" : j.status;
          schritt(j.knoten, st, j.kurz || (j.status === "laeuft" ? "läuft …" : null), j.sekunden, j.ausgabe ? { eingabe: j.eingabe, ausgabe: j.ausgabe } : null);
          if (j.status === "fertig" && j.ausgabe) bewertungsDetails(j.knoten, j.ausgabe, a);
          if (j.status === "laeuft") schritte.replaceChildren(lade((KNOTEN.find((k) => k[0] === j.knoten) || [, j.knoten])[1] + " …", false));
        }
        if (j.fertig) {
          if (j.fehler || !j.ergebnis) { schritte.textContent = "Fehler: " + (j.fehler || "kein gültiges Ergebnis"); return; }
          if (!j.ergebnis.gueltig || j.ergebnis.note == null) { schritte.replaceChildren(el("div", { class: "box warn" }, "Kein gültiges Ergebnis: Das Modell hat in zwei Versuchen keine auswertbare Bewertung geliefert" + (CH.think ? " (mit Thinking oft bei kleinen Modellen)." : "."))); return; }
          const e = j.ergebnis, r = j.referenz || x.referenz, diff = r ? Math.abs(e.note - r.note) : null;
          karte.replaceChildren(...[el("div", { class: "nm" }, el("span", { class: "swatch", style: `--farbe:${farbe(m)}` }), el("b", {}, name(m)), el("span", { class: "klein", style: "margin-left:auto" }, zahl((performance.now() - t0) / 1000) + " s")),
            el("div", { class: "note" }, el("b", {}, "Note " + notenText(e.note)), el("span", {}, `${e.punkte} von ${e.max_punkte} P.`), e.bild ? el("span", { class: "badge", title: "Das Modell hat das echte Bild bekommen" }, "Bild gesehen") : null,
              r ? el("span", { class: "urteil " + (diff === 0 ? "ok" : diff === 1 ? "fast" : "nein") }, diff === 0 ? "Treffer" : diff === 1 ? "1 Note daneben" : `${diff} Noten daneben`) : null),
            e.abbildung ? el("div", { class: "klein", style: "background:rgba(232,123,164,.10);border-radius:9px;padding:6px 9px;color:var(--ink-2)" }, "Auf dem Bild erkannt: " + e.abbildung) : null,
            el("div", {}, e.feedback), e.tipp ? el("div", { class: "klein" }, "Tipp: " + e.tipp) : null,
            r ? el("div", { class: "klein", style: "border-top:1px solid var(--linie);padding-top:6px" }, `Referenz: Note ${r.note} · ${r.punkte} P. – ${r.feedback || ""}`) : null].filter(Boolean));
        }
      }, CH.abbruch.signal);
    } catch (e) { schritte.textContent = e.name === "AbortError" ? "abgebrochen" : "Fehler: " + e.message; }
    if (CH.abbruch.signal.aborted) break;
  }
  laeuft(false);
}

function bewertungsDetails(knoten, o, a) {
  if (knoten === "laden") kv("laden", [["Aufgabe", a.id], ["Fach", a.fach], ["Max. Punkte", a.max_punkte], ["Antwort", kuerze(o.schuelerantwort?.antwort, 60)]]);
  if (knoten === "loesen") kv("loesen", [["Endergebnis", kuerze(o.endergebnis, 60)], ["Lösung", kuerze(o.loesung, 110)], ["Code", o.code ? "ja, " + (o.testeingaben || []).length + " Testeingaben" : null], ["Zeit", o.sekunden != null && zahl(o.sekunden) + " s"]]);
  if (knoten === "werkzeug") kv("werkzeug", [["Werkzeug", o.werkzeug || "keins"], ["Ergebnis", kuerze(o.zusammenfassung, 110)],
    ...(o.befunde || []).slice(0, 4).map((b, i) => [`Befund ${i + 1}`, (b.ok ? "✓ " : "✗ ") + kuerze(b.text, 80)])]);
  if (knoten === "abbildung") kv("abbildung", [["Übergabe", o.bilder ? "echtes Bild" : "Textbeschreibung"], ["Bilder", o.bilder?.join(", ")], ["Größe", o.groesse_kb && o.groesse_kb + " KB"],
    ...(o.beschreibungen || []).map((b, i) => [`Beschreibung ${i + 1}`, b])]);
  if (knoten === "bewerten") kv("bewerten", [["Auf dem Bild erkannt", o.abbildung], ["Punkte", `${o.punkte} von ${a.max_punkte}`], ["Note laut Modell", o.note_modell], ["Feedback", kuerze(o.feedback, 140)], ["Tipp", kuerze(o.tipp, 100)],
    ["Versuche", o.versuche > 1 ? o.versuche + " (erst ungültiges JSON)" : o.versuche], ["Zeit", o.sekunden != null && zahl(o.sekunden) + " s"]]);
  if (knoten === "note") kv("note", [["Rechnung", o.rechnung], ["Schlüssel", o.notenschluessel], ["Modell sagte", o.note_laut_modell !== o.note ? o.note_laut_modell : null]]);
  if (knoten === "ergebnis") kv("ergebnis", [["Urteil", o.urteil], ["Punkte", o.punkte]]);
  if (knoten === "referenz") { const r = o.referenzbewertung || {}; kv("referenz", [["Note", r.note], ["Punkte", r.punkte], ["Feedback", kuerze(r.feedback, 120)], ["Musterlösung", kuerze(o.musterloesung, 100)]]); }
  if (knoten === "vergleich") kv("vergleich", [["KI", "Note " + o.note_ki], ["Referenz", "Note " + o.note_referenz], ["Abweichung", o.abweichung === 0 ? "keine – Treffer" : o.abweichung + (o.abweichung === 1 ? " Note" : " Noten")]]);
}

/* ---------- Auslastung (oben) ---------- */
let GPU_PAUSE = 0;
async function ladeGpu() {
  if (document.hidden || Date.now() < GPU_PAUSE) return;
  try {
    const r = await fetch("api/gpu", { cache: "no-store" });
    if (!r.ok) { $("#gpu").hidden = true; GPU_PAUSE = Date.now() + 30000; return; }   // keine Auslastung verfügbar: in 30 s nochmal
    const j = await r.json(), J = j.jetzt, V = j.verlauf || [];
    $("#gpu").hidden = false;
    $("#gpu-text").innerHTML = `<b>${Math.round(J.auslastung)} %</b> · ${zahl(J.vram_gb)}/${Math.round(J.vram_max_gb)} GB<span class="zusatz"> · ${Math.round(J.temp)} °C</span>`;
    if (V.length > 1) {
      const t0 = V[0][0], t1 = V[V.length - 1][0], x = (t) => ((t - t0) / Math.max(1, t1 - t0) * 120).toFixed(1), y = (v, max) => (25 - v / max * 23).toFixed(1);
      const linie = V.map((v, i) => (i ? "L" : "M") + x(v[0]) + " " + y(v[1], 100)).join("");
      $("#gpu .ln").setAttribute("d", linie); $("#gpu .fl").setAttribute("d", linie + "L120 26L0 26Z");
      $("#gpu .vr").setAttribute("d", V.map((v, i) => (i ? "L" : "M") + x(v[0]) + " " + y(v[2], J.vram_max_gb || 1)).join(""));
    }
  } catch { $("#gpu").hidden = true; }
}
ladeGpu(); setInterval(ladeGpu, 2000);

/* Abbildungen einer Aufgabe: Bild + Beschreibung (die bekommen die Modelle als Text) */
function bilderVon(ds, a, kompakt = false) {
  if (!a.abbildungen?.length) return null;
  return el("div", { class: "abb" + (kompakt ? " kompakt" : "") }, a.abbildungen.map((b) => el("figure", {},
    el("img", { src: `bild?ds=${encodeURIComponent(ds)}&pfad=${encodeURIComponent(b.pfad)}`, alt: b.beschreibung, loading: "lazy", onclick: (ev) => grossBild(ev.target.src, b.beschreibung),
      onerror: (ev) => ev.target.replaceWith(el("div", { class: "klein" }, "(Bild fehlt)")) }),
    kompakt ? null : el("figcaption", {}, b.beschreibung))));
}
function grossBild(src, text) {
  const f = $("#fenster"); AB.offen = null;
  f.replaceChildren(el("div", { class: "f-kopf" }, el("div", {}, el("h2", {}, "Abbildung"), el("small", {}, "Die Modelle bekommen die Beschreibung als Text.")),
    el("button", { class: "zu", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "f-inhalt" }, el("img", { src, style: "max-width:100%;border-radius:12px;background:#fff" }), el("p", { style: "margin:0;font-size:14.5px" }, text)));
  if (!f.open) f.showModal();
}

/* ---------- Daten-Adapter: Fenster für Hugging Face, Link, Datenbank, SQLite + Spaltenzuordnung ---------- */
const QUELLEN = { dateien: ["CSV", "Excel (.xlsx)", "JSON", "JSONL", "SQLite", "Bilder"], extern: ["Hugging Face", "Kaggle", "Link / Google Sheets", "PostgreSQL", "MySQL", "SQL Server", "Oracle", "MongoDB", "Snowflake", "ClickHouse", "Elasticsearch", "Neo4j", "CouchDB"] };
/* Fenster-Verlauf: wird ein Fenster aus einem offenen Import-Fenster heraus geöffnet, merkt es sich das vorige (samt Eingaben) für „Zurück“ */
const FV = [];
function fensterAuf(titel, unter, icon, ...inhalt) {
  const f = $("#fenster"); AB.offen = null;
  if (f.open && f.classList.contains("breit")) FV.push([...f.childNodes]); else FV.length = 0;
  f.style.setProperty("--nf", "#2a78d6"); f.classList.add("breit");
  if (!f._fvZu) { f._fvZu = true; f.addEventListener("close", () => { f.classList.remove("breit"); FV.length = 0; }); }
  const zurueck = FV.length ? el("button", { class: "f-zurueck", title: "Zurück zum vorigen Schritt", onclick: () => {
    const vorher = FV.pop(); vorher.forEach((n) => n.querySelectorAll?.(".lade").forEach((x) => x.remove())); f.replaceChildren(...vorher); } }, "‹ Zurück") : "";
  f.replaceChildren(el("div", { class: "f-kopf" }, zurueck, el("span", { class: "ic", html: icon.startsWith("<") ? icon : ic(icon) }),
    el("div", {}, el("h2", {}, titel), el("small", {}, unter)), el("button", { class: "zu", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "f-inhalt" }, ...inhalt));
  if (!f.open) f.showModal();
  return f;
}
const feld = (label, eingabe) => el("label", { class: "im-feld" }, el("span", {}, label), eingabe);
const fehlerBox = (ort, e) => { ort.querySelector(".box.fehler")?.remove(); ort.append(el("div", { class: "box fehler" }, e.message || String(e))); };

function importHF() {
  const ds = el("input", { type: "text", placeholder: "z. B. openai/gsm8k" }), teil = el("select", { disabled: true }, el("option", {}, "erst Datensatz laden"));
  const anzahl = el("input", { type: "number", value: 200, min: 1, max: 2000, style: "width:110px" }), status = el("div");
  const ladeTeile = async () => {
    status.replaceChildren(lade("suche Teile …", false));
    try { const j = await api("api/import/hf/splits", { dataset: ds.value.trim() });
      teil.replaceChildren(...j.splits.map((s) => el("option", { value: s.config + "|" + s.split, selected: s.split === "test" }, `${s.config} · ${s.split}`))); teil.disabled = false; status.replaceChildren();
    } catch (e) { status.replaceChildren(); fehlerBox(status, e); } };
  ds.onchange = ladeTeile; ds.onkeydown = (ev) => { if (ev.key === "Enter") ladeTeile(); };
  const laden = el("button", { class: "knopf primaer", onclick: async () => {
    if (teil.disabled) await ladeTeile(); if (teil.disabled) return;
    const [config, split] = teil.value.split("|"); laden.disabled = true; status.replaceChildren(lade(`lade ${anzahl.value} Zeilen von Hugging Face …`, false));
    try { zuordnung(await api("api/import/hf", { dataset: ds.value.trim(), config, split, anzahl: +anzahl.value })); } catch (e) { status.replaceChildren(); fehlerBox(status, e); }
    laden.disabled = false; } }, "Vorschau laden");
  const vorlagen = el("div", { class: "im-vorlagen" }, lade("lädt Vorlagen …", false));
  api("api/import/hf/vorlagen").then((j) => vorlagen.replaceChildren(...j.vorlagen.map((v) => el("button", { class: "im-vorlage", onclick: async () => {
    ds.value = v.id; await ladeTeile(); const opt = [...teil.options].find((o) => o.value === v.config + "|" + v.split); if (opt) teil.value = opt.value; } },
    el("b", {}, v.titel), el("small", {}, v.info), el("code", {}, v.id))))).catch(() => vorlagen.replaceChildren());
  fensterAuf("Hugging Face", "Öffentliche Datensätze direkt laden – z. B. bekannte Benchmarks.", '<span style="font-size:20px">🤗</span>',
    el("div", { class: "mw-abschnitt" }, el("b", {}, "Bekannte Benchmarks")), vorlagen,
    el("div", { class: "mw-abschnitt" }, el("b", {}, "Oder einen beliebigen Datensatz")),
    el("div", { class: "im-zeile" }, feld("Datensatz", ds), feld("Teil", teil), feld("Anzahl", anzahl)),
    el("div", { class: "im-zeile" }, laden), status);
}
function importKaggle() {
  const feldEin = el("input", { type: "search", placeholder: "Suchen – z. B. trivia, quiz, math … oder Kaggle-Link einfügen" });
  const kopf = el("div", { class: "kg-kopf" }), ergebnis = el("div", { class: "kg-ergebnis" }), status = el("div");
  const kb = (n) => n == null ? "" : n > 1e6 ? zahl(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
  const kurz = (n) => n == null ? "0" : n >= 1e6 ? zahl(n / 1e6) + " Mio." : n >= 1e3 ? zahl(n / 1e3) + " Tsd." : String(n);
  const istRef = (t) => /kaggle\.com\/datasets\//.test(t) || /^[\w.-]+\/[\w.-]+$/.test(t.trim());
  let lauf = 0, letzteSuche = "";
  const sucheZeile = el("div", { class: "mw-suche kg-suche" }, el("span", { class: "kg-logo" }, "k"), feldEin);
  let dsTitel = "";
  const holen = async (ref, name) => {
    status.replaceChildren(lade(`lade ${name} und erkenne die Spalten …`, false));
    try { const j = await api("api/import/kaggle", { ref, datei: name }); j.art === "sqlite" ? importSQLite(j) : zuordnung({ ...j.vorschau, titel: dsTitel }); }
    catch (e) { status.replaceChildren(); fehlerBox(status, e); } };
  const schritte = (n) => el("div", { class: "kg-schritte" }, ["Datensatz finden", "Datei wählen", "Spalten prüfen"].map((t, k) =>
    el("span", { class: k < n ? "ok" : k === n ? "an" : "" }, el("i", {}, k < n ? "✓" : String(k + 1)), t)));
  const dateien = async (ref, titel) => {
    const n = ++lauf; status.replaceChildren(); sucheZeile.hidden = true; dsTitel = titel || "";
    kopf.replaceChildren(schritte(1));
    ergebnis.replaceChildren(lade("lade Dateiliste …", false));
    try {
      const j = await api("api/import/kaggle/dateien", { ref }); if (n !== lauf) return;
      const lesbar = j.dateien.filter((d) => d.lesbar), nicht = j.dateien.length - lesbar.length;
      const testDatei = lesbar.filter((d) => /test|eval|dev|valid/i.test(d.name)).sort((a, b) => (a.groesse || 0) - (b.groesse || 0))[0];
      const tipp = testDatei || [...lesbar].sort((a, b) => (a.groesse || 0) - (b.groesse || 0))[0];
      const zeile = (d) => el("button", { class: "im-datei", onclick: () => holen(j.ref, d.name) },
        el("span", { html: ic("datei") }), el("b", {}, d.name), el("small", {}, kb(d.groesse)));
      const kopfDs = el("div", { class: "kg-ds" }, el("button", { class: "knopf klein", onclick: () => { sucheZeile.hidden = false; suche(letzteSuche); } }, "‹ Andere suchen"),
        el("div", {}, el("b", {}, titel || j.ref), el("small", {}, j.ref)));
      if (!lesbar.length) { ergebnis.replaceChildren(kopfDs, el("div", { class: "box fehler" }, "Dieser Datensatz enthält keine Datei, die die App lesen kann (CSV, JSON, JSONL, Excel, SQLite).")); return; }
      const andere = lesbar.filter((d) => d !== tipp);
      ergebnis.replaceChildren(kopfDs,
        el("div", { class: "kg-empf" },
          el("div", { class: "kg-empf-text" }, el("em", { class: "kg-tipp" }, testDatei ? "Empfohlen · Testteil" : "Empfohlen"),
            el("b", {}, tipp.name), el("small", {}, `${kb(tipp.groesse)} · ${testDatei ? "der übliche Teil für Benchmarks" : "kleinste lesbare Datei"}`)),
          el("button", { class: "knopf primaer", onclick: () => holen(j.ref, tipp.name) }, "Diese nehmen")),
        andere.length ? el("details", { class: "kg-andere" }, el("summary", {}, `Andere Dateien (${andere.length})`),
          el("div", { class: "im-dateien" }, andere.map(zeile)),
          el("div", { class: "klein", style: "margin-top:6px" }, "„train“ ist Trainingsmaterial und meist deutlich größer.")) : "",
        nicht ? el("div", { class: "klein" }, `${nicht} weitere Datei${nicht === 1 ? "" : "en"} in einem nicht unterstützten Format ausgeblendet.`) : "");
      if (lesbar.length === 1) holen(j.ref, tipp.name);
    } catch (e) { if (n === lauf) { ergebnis.replaceChildren(); fehlerBox(status, e); } }
  };
  const suche = async (q) => {
    const n = ++lauf; letzteSuche = q; status.replaceChildren();
    kopf.replaceChildren(schritte(0), el("div", { class: "mw-abschnitt" }, el("b", {}, q ? `Ergebnisse für „${q}“` : "Empfohlen für Benchmarks"), q ? null : el("span", {}, "geprüft, laden ohne Anmeldung")));
    if (!q) { ergebnis.replaceChildren(lade("lädt …", false));
      try { const v = await api("api/import/kaggle/vorlagen"); if (n !== lauf) return;
        ergebnis.replaceChildren(el("div", { class: "im-vorlagen" }, v.vorlagen.map((t) => el("button", { class: "im-vorlage", onclick: () => dateien(t.ref, t.titel) },
          el("b", {}, t.titel), el("small", {}, t.info), el("code", { title: t.ref }, t.ref.split("/")[1]))))); } catch (e) { ergebnis.replaceChildren(); fehlerBox(status, e); }
      return; }
    ergebnis.replaceChildren(lade("suche auf Kaggle …", false));
    try {
      const j = await api("api/import/kaggle/suche", { q }); if (n !== lauf) return;
      if (!j.treffer.length) { ergebnis.replaceChildren(el("div", { class: "klein", style: "padding:10px 2px" }, "Nichts gefunden – anderer Suchbegriff?")); return; }
      ergebnis.replaceChildren(el("div", { class: "kg-raster" }, j.treffer.map((t) => el("button", { class: "kg-karte", onclick: () => dateien(t.ref, t.titel) },
        el("b", {}, t.titel), t.untertitel ? el("small", {}, t.untertitel) : null,
        el("div", { class: "kg-meta" }, el("span", {}, kb(t.groesse)), el("span", {}, `${kurz(t.downloads)} Downloads`), el("span", {}, `${kurz(t.stimmen)} Stimmen`), t.lizenz && t.lizenz.length < 22 && t.lizenz !== "Unknown" ? el("span", {}, t.lizenz) : null,
          t.groesse > 30e6 ? el("span", { class: "kg-gross" }, "sehr groß") : null),
        el("code", {}, t.ref)))));
    } catch (e) { if (n === lauf) { ergebnis.replaceChildren(); fehlerBox(status, e); } }
  };
  let warte;
  feldEin.oninput = () => { clearTimeout(warte); const t = feldEin.value.trim(); if (istRef(t)) return; warte = setTimeout(() => suche(t), 400); };
  feldEin.onkeydown = (ev) => { if (ev.key !== "Enter") return; clearTimeout(warte); const t = feldEin.value.trim(); istRef(t) ? dateien(t) : suche(t); };
  feldEin.onpaste = () => setTimeout(() => { const t = feldEin.value.trim(); if (istRef(t)) dateien(t); }, 0);
  fensterAuf("Kaggle", S.einst.kaggle_gesetzt ? "Öffentliche und eigene private Datensätze." : "Öffentliche Datensätze – ohne Anmeldung.", '<span class="kg-logo">k</span>',
    kopf, sucheZeile, ergebnis, status);
  feldEin.focus(); suche("");
}
function importURL() {
  const url = el("input", { type: "url", placeholder: "https://… (CSV, Excel, JSON, JSONL oder Google-Sheets-Freigabelink)" }), status = el("div");
  const laden = el("button", { class: "knopf primaer", onclick: async () => {
    laden.disabled = true; status.replaceChildren(lade("lade …", false));
    try { zuordnung(await api("api/import/url", { url: url.value.trim() })); } catch (e) { status.replaceChildren(); fehlerBox(status, e); }
    laden.disabled = false; } }, "Laden");
  url.onkeydown = (ev) => { if (ev.key === "Enter") laden.click(); };
  fensterAuf("Link", "Tabelle aus dem Netz laden. Google Sheets: Freigabe „Jeder mit dem Link“ und den Link hier einfügen.", "datei",
    el("div", { class: "im-zeile" }, feld("Adresse", url), laden), status);
}
// Datenbank-Formular: Felder je nach Art (Liste vom Server, arena/datenbanken.py); Zugang wird nie gespeichert, nur Art/Server/Datenbank im Browser
const DB_FELD = { host: ["Server", "host.docker.internal oder Server"], port: ["Port", ""], datenbank: ["Datenbank", "Datenbank"], nutzer: ["Benutzer", "Benutzer"],
  passwort: ["Passwort", "Passwort"], ssl: ["Verschlüsselt (SSL/TLS)", ""], uri: ["Verbindungs-URI (optional)", "mongodb+srv://benutzer:passwort@cluster.example.net/datenbank"],
  url: ["Adresse", "http://host.docker.internal:9200"], account: ["Account-Kennung", "abc12345.eu-central-1"], token: ["Token", "Programmatic Access Token"],
  warehouse: ["Warehouse", "COMPUTE_WH"], schema: ["Schema", "PUBLIC"], rolle: ["Rolle (optional)", ""], sammlung: ["Collection", ""],
  abfrage: ["SQL-Abfrage (nur SELECT)", "SELECT frage, antwort, thema FROM quiz"] };
const DB_GEHEIM = new Set(["passwort", "token", "uri"]);
async function importDB() {
  let arten; try { arten = (await api("api/import/db/arten")).arten; } catch (e) { toast(e.message); return; }
  let gemerkt = {}; try { gemerkt = JSON.parse(localStorage.getItem("mv-db") || "{}"); } catch {}
  const gruppen = [...new Set(arten.map((a) => a.gruppe))];
  const art = el("select", {}, gruppen.map((g) => el("optgroup", { label: g }, arten.filter((a) => a.gruppe === g).map((a) => el("option", { value: a.id, selected: a.id === gemerkt.art }, a.name)))));
  const felder = {}, formular = el("div", { class: "db-form" }), hinweis = el("div"), status = el("div");
  const eingabe = (k) => felder[k] ||= k === "ssl" ? el("input", { type: "checkbox" })
    : k === "abfrage" ? el("textarea", { rows: 4, spellcheck: "false", style: "font-family:var(--mono);font-size:13px" })
    : el("input", { type: k === "port" ? "number" : DB_GEHEIM.has(k) ? "password" : "text", autocomplete: DB_GEHEIM.has(k) ? "new-password" : "off", spellcheck: "false" });
  const zeichneForm = () => {
    const a = arten.find((x) => x.id === art.value);
    hinweis.replaceChildren(...(a.hinweis ? [el("div", { class: "box", style: "font-size:13px" }, a.hinweis)] : []));
    const f = a.felder.map((k) => {
      const e = eingabe(k), [lab, plat] = DB_FELD[k];
      if (k === "ssl") { if (a.ssl && !e.dataset.angefasst) e.checked = true; e.onchange = () => e.dataset.angefasst = 1; return el("label", { class: "db-ssl" }, e, (a.beschriftung || {})[k] || lab); }
      e.placeholder = (a.platzhalter || {})[k] ?? (k === "port" ? String(a.port || "") : plat);
      if (!e.value && !DB_GEHEIM.has(k) && gemerkt[a.id]?.[k]) e.value = gemerkt[a.id][k];
      return feld((a.beschriftung || {})[k] || lab, e);
    });
    const voll = f.filter((_, n) => ["abfrage", "uri"].includes(a.felder[n])), rest = f.filter((_, n) => !["abfrage", "uri"].includes(a.felder[n]));
    const reihen = []; for (let n = 0; n < rest.length; n += 3) reihen.push(el("div", { class: "im-zeile" }, ...rest.slice(n, n + 3)));
    formular.replaceChildren(...(a.felder.includes("uri") ? [voll.shift()] : []), ...reihen, ...voll);
    laden.hidden = a.familie === "datei";
  };
  const laden = el("button", { class: "knopf primaer", onclick: async () => {
    const a = arten.find((x) => x.id === art.value), werte = { art: a.id };
    for (const k of a.felder) werte[k] = k === "ssl" ? felder[k].checked : k === "port" ? (+felder[k].value || null) : felder[k].value;
    laden.disabled = true; status.replaceChildren(lade("frage die Datenbank ab …", false));
    try {
      const j = await api("api/import/db", werte);
      gemerkt.art = a.id; gemerkt[a.id] = Object.fromEntries(a.felder.filter((k) => !DB_GEHEIM.has(k) && k !== "ssl").map((k) => [k, werte[k] ?? ""]));
      try { localStorage.setItem("mv-db", JSON.stringify(gemerkt)); } catch {}
      zuordnung(j);
    } catch (e) { status.replaceChildren(); fehlerBox(status, e); }
    laden.disabled = false; } }, "Abfrage ausführen");
  art.onchange = () => { status.replaceChildren(); zeichneForm(); };
  zeichneForm();
  fensterAuf("Datenbank", `${arten.length} Arten · nur lesend, höchstens 5000 Zeilen. Passwörter und Tokens werden nicht gespeichert.`, "speicher",
    el("div", { class: "im-zeile" }, feld("Art", art)), hinweis, formular, el("div", { class: "im-zeile" }, laden), status);
}
function importSQLite(j) {
  const tab = el("select", {}, j.tabellen.map((t) => el("option", { value: t }, t))), abfrage = el("textarea", { rows: 3, placeholder: "optional: SELECT … (statt ganzer Tabelle)" }), status = el("div");
  const laden = el("button", { class: "knopf primaer", onclick: async () => {
    status.replaceChildren(lade("lese …", false));
    try { zuordnung(await api("api/import/sqlite", { sqlite_id: j.sqlite_id, tabelle: tab.value, abfrage: abfrage.value.trim() || null })); } catch (e) { status.replaceChildren(); fehlerBox(status, e); } } }, "Vorschau laden");
  fensterAuf("SQLite · " + j.name, `${j.tabellen.length} Tabelle${j.tabellen.length === 1 ? "" : "n"} gefunden. Die Datei wird nur gelesen.`, "speicher",
    el("div", { class: "im-zeile" }, feld("Tabelle", tab)), feld("SQL-Abfrage", abfrage), el("div", { class: "im-zeile" }, laden), status);
}
/* Spaltenzuordnung mit Vorschau */
function zuordnung(v, ersetzen = null) {
  const sp = v.spalten, vor = v.vorschlag || {};
  const wahl = (wert, pflicht) => el("select", {}, pflicht ? null : el("option", { value: "" }, "–"), sp.map((s) => el("option", { value: s, selected: s === wert }, s)));
  const f = { frage: wahl(vor.frage, true), antwort: wahl(vor.antwort, true), optionen: wahl(Array.isArray(vor.optionen) ? "" : vor.optionen), thema: wahl(vor.thema), kontext: wahl(vor.kontext), id: wahl(vor.id) };
  const optListe = Array.isArray(vor.optionen) ? vor.optionen : null;
  const sicher = !!(vor.frage && vor.antwort);
  const name = el("input", { type: "text", value: ersetzen?.name || v.titel || v.quelle.replace(/^Kaggle · /, "").replace(/\.[^.]+$/, "").replace(/_/g, " ").slice(0, 60) });
  // Anzahl: drei Knöpfe statt Zahlenfeld
  let anzahl = ersetzen ? v.anzahl : Math.min(v.anzahl, 300);
  const stufen = [...new Set([50, 300, v.anzahl].filter((n) => n <= v.anzahl))];
  const anzahlWahl = el("div", { class: "zo-anzahl" });
  const zeichneAnzahl = () => anzahlWahl.replaceChildren(...stufen.map((n) => el("button", { class: n === anzahl ? "an" : "", onclick: () => { anzahl = n; zeichneAnzahl(); } },
    n === v.anzahl && n > 300 ? `alle ${n.toLocaleString(LOC())}` : String(n))));
  if (!stufen.includes(anzahl)) stufen.push(anzahl);
  zeichneAnzahl();
  // lesbare Zusammenfassung + Beispiele aus der aktuellen Zuordnung
  const optionenVon = (z) => {
    if (optListe && !f.optionen.value) return optListe.map((k) => [k, z[k]]).filter(([, t]) => t !== "" && t != null);
    const roh = f.optionen.value ? z[f.optionen.value] : null; if (!roh) return [];
    let l; try { l = JSON.parse(roh); } catch { l = String(roh).split(/\s*[|;\n]\s*/); }
    if (l && !Array.isArray(l) && Array.isArray(l.text)) l = l.text;
    return Array.isArray(l) ? l.map((t, k) => [String.fromCharCode(65 + k), typeof t === "object" ? (t.text ?? JSON.stringify(t)) : t]) : [];
  };
  const zusammen = el("div", { class: "zo-zusammen" });
  const zeichneZusammen = () => {
    const bsp = v.zeilen.filter((z) => z[f.frage.value]).slice(0, 2);
    const mc = bsp.some((z) => optionenVon(z).length >= 2);
    const zahlArt = !mc && bsp.length && bsp.every((z) => /-?\d[\d.,]*\s*$/.test(String(z[f.antwort.value] ?? "")));
    const art = mc ? `Multiple-Choice-Fragen (${optionenVon(bsp[0]).map(([k]) => k).join("–").replace(/^(\w)–.*–(\w)$/, "$1–$2")})` : zahlArt ? "Fragen mit Zahl als Antwort" : "Fragen mit Textantwort";
    zusammen.replaceChildren(
      el("div", { class: "zo-titel" }, el("span", { class: "zo-ok", html: ic("check") }), el("div", {}, el("b", {}, `${v.anzahl.toLocaleString(LOC())} ${art}`),
        el("small", {}, `Frage aus „${f.frage.value}“ · Antwort aus „${f.antwort.value}“${f.thema.value ? ` · Thema aus „${f.thema.value}“` : ""}`))),
      ...bsp.map((z) => { const opts = optionenVon(z), soll = String(z[f.antwort.value] ?? "").trim();
        const richtig = (k, t, n) => soll === k || soll.toLowerCase() === String(t).trim().toLowerCase() || soll === String(n);
        return el("div", { class: "zo-bsp" }, el("p", {}, z[f.frage.value]),
          opts.length ? el("div", { class: "zo-opts" }, opts.map(([k, t], n) => el("span", { class: richtig(k, t, n) ? "richtig" : "" }, el("b", {}, k), String(t))))
            : el("div", { class: "zo-soll" }, el("small", {}, "Soll"), soll.replace(/^[\s\S]*####\s*/, "") || "–")); }));
  };
  // Tabelle für die manuelle Zuordnung
  const tabelle = () => el("div", { class: "im-tabelle" }, el("table", {}, el("tr", {}, sp.map((s) => {
    const rolle = Object.entries(f).find(([, e]) => e.value === s)?.[0] || (optListe && !f.optionen.value && optListe.includes(s) ? "optionen" : null);
    return el("th", { class: rolle ? "im-rolle " + rolle : "" }, s, rolle ? el("small", {}, { frage: "Frage", antwort: "Soll", optionen: "Optionen", thema: "Thema", kontext: "Kontext", id: "ID" }[rolle]) : null); })),
    v.zeilen.map((z) => el("tr", {}, sp.map((s) => el("td", {}, z[s] ?? ""))))));
  const vorschau = el("div", {}, tabelle());
  const neu = () => { vorschau.replaceChildren(tabelle()); if (f.frage.value && f.antwort.value) zeichneZusammen(); };
  Object.values(f).forEach((e) => e.onchange = neu);
  if (sicher) zeichneZusammen();
  const status = el("div");
  const los = el("button", { class: "knopf primaer zo-los", onclick: async () => {
    const z = Object.fromEntries(Object.entries(f).map(([k, e]) => [k, e.value || null]));
    if (optListe && !z.optionen) z.optionen = optListe;
    if (!z.frage || !z.antwort) { fehlerBox(status, new Error("Bitte Frage und Soll-Antwort auswählen.")); return; }
    los.disabled = true; status.replaceChildren(lade("übernehme …", false));
    try {
      if (ersetzen) await api("api/arena/datensatz-loeschen", { datensatz: ersetzen.id });
      const neuDs = await api("api/import/uebernehmen", { import_id: v.import_id, name: name.value, zuordnung: z, anzahl });
      $("#fenster").close(); S.ds = neuDs.id; localStorage.setItem("mv-ds", S.ds); delete S.aufgaben[neuDs.id];
      DT.meldung = { ok: true, text: `„${neuDs.name}“: ${neuDs.aufgaben} Fragen (${(neuDs.wertungen || []).map((w) => WERTUNG_TEXT[w]).join(", ")}).` };
      await ladeDatensaetze(); zeige("s-daten");
    } catch (e) { status.replaceChildren(); fehlerBox(status, e); }
    los.disabled = false; } }, "Übernehmen");
  const manuell = el("details", { class: "zo-manuell", open: !sicher },
    el("summary", {}, sicher ? "Spalten selbst zuordnen" : "Bitte Frage und Soll-Antwort auswählen"),
    el("div", { class: "zo-felder" },
      el("div", { class: "im-zeile" }, feld("Frage *", f.frage), feld("Soll-Antwort *", f.antwort), feld("Antwortmöglichkeiten", f.optionen)),
      optListe ? el("div", { class: "klein" }, `Antwortmöglichkeiten sonst aus den Spalten ${optListe.join(", ")}.`) : "",
      el("div", { class: "im-zeile" }, feld("Thema", f.thema), feld("Kontext", f.kontext), feld("ID", f.id)), vorschau));
  fensterAuf(sicher ? "Fertig zum Übernehmen" : "Spalten zuordnen", v.quelle + (v.gesamt > v.anzahl ? ` · erste ${v.anzahl.toLocaleString(LOC())} von ${v.gesamt.toLocaleString(LOC())} Zeilen` : ""), "liste",
    sicher ? zusammen : "", manuell,
    el("div", { class: "zo-fuss" }, feld("Name", name), el("label", { class: "im-feld", style: "flex:0 0 auto;min-width:0" }, el("span", {}, "Fragen im Test"), anzahlWahl), los), status);
}

/* ---------- Daten ---------- */
const DT = { meldung: null, warte: {}, bilder: {}, roh: [] };   // warte: fach → { aufgaben, referenz, fachName } bis beide da sind
const fachVon = (j) => { const m = j.meta || {}; return { id: String(m.fach_id || m.fach || "fach").toLowerCase(), name: m.fach || m.fach_id || "Fach" }; };
async function dateienAnnehmen(files) {
  DT.meldung = null;
  for (const f of files) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(f.name)) { DT.bilder[f.name] = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); }); continue; }
    const binaer = /\.(xlsx|xlsm|db|sqlite3?)$/i.test(f.name);
    const text = binaer ? null : await f.text();
    let j = null;
    if (/\.json$/i.test(f.name)) { try { j = JSON.parse(text); } catch { DT.meldung = { ok: false, text: `${f.name} ist kein gültiges JSON.` }; continue; } }
    if (j && !Array.isArray(j) && (Array.isArray(j.aufgaben) || Array.isArray(j.loesungen))) {   // Bewertungs-Datensatz (Paar)
      const fach = fachVon(j), w = (DT.warte[fach.id] ||= { fachName: fach.name });
      if (Array.isArray(j.aufgaben)) { w.aufgaben = { name: f.name, inhalt: j }; w.fachName = fach.name; } else w.referenz = { name: f.name, inhalt: j };
    } else DT.roh.push({ name: f.name, text, datei: binaer ? f : null });   // allgemeine Daten
  }
  for (const d of DT.roh) {   // allgemeine Daten: sofort übernehmen, wenn die Spalten klar sind – sonst Zuordnung
    DT.laedt = true; zeichneDaten();
    try {
      const daten = d.datei ? await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(d.datei); }) : null;
      const j = await api("api/import/datei", { name: d.name, ...(daten ? { daten } : { text: d.text }), bilder: Object.entries(DT.bilder).map(([b, x]) => ({ name: b, bild: x })) });
      if (j.art === "gespeichert") {
        const neu = j.datensatz; S.ds = neu.id; localStorage.setItem("mv-ds", S.ds); delete S.aufgaben[neu.id];
        DT.meldung = { ok: true, text: `„${neu.name}“: ${neu.aufgaben} Fragen erkannt (${(neu.wertungen || []).map((w) => WERTUNG_TEXT[w]).join(", ")}).`, anpassen: { vorschau: j.vorschau, ds: neu } };
        DT.bilder = {}; await ladeDatensaetze();
      } else if (j.art === "sqlite") importSQLite(j);
      else zuordnung(j.vorschau);
    } catch (e) { DT.meldung = { ok: false, text: `${d.name}: ${e.message}` }; }
    DT.laedt = false;
  }
  DT.roh = [];
  const komplett = Object.entries(DT.warte).filter(([, w]) => w.aufgaben && w.referenz);
  if (komplett.length) {
    const faecher = komplett.map(([, w]) => w.fachName);
    let name = faecher.join(" + "), n = 2;
    while (S.datensaetze.some((d) => d.name === name)) name = `${faecher.join(" + ")} (${n++})`;
    DT.laedt = true; zeichneDaten();
    try {
      const bilder = Object.entries(DT.bilder).map(([n, b]) => ({ name: n, bild: b }));
      const neu = await api("api/arena/datensatz", { name, dateien: [...komplett.flatMap(([, w]) => [w.aufgaben, w.referenz]), ...bilder] });
      komplett.forEach(([id]) => delete DT.warte[id]); DT.bilder = {};
      S.ds = neu.id; localStorage.setItem("mv-ds", S.ds); delete S.aufgaben[neu.id];
      DT.meldung = { ok: true, text: `„${neu.name}“ hinzugefügt: ${neu.aufgaben} Aufgaben, ${neu.antworten} Antworten.` };
      await ladeDatensaetze();
    } catch (e) { DT.meldung = { ok: false, text: e.message }; }
    DT.laedt = false;
  }
  zeichneDaten();
}
async function zeichneDaten() {
  const sicht = sichtbareDs(), ds = aktuellerDs();
  const eingabe = el("input", { type: "file", accept: ".json,.jsonl,.csv,.tsv,.txt,.xlsx,.xlsm,.db,.sqlite,.sqlite3,application/json,text/csv,image/png,image/jpeg,image/webp,image/gif", multiple: true, hidden: true, onchange: () => { dateienAnnehmen([...eingabe.files]); eingabe.value = ""; } });
  const zone = el("div", { class: "ablage" + (DT.laedt ? " laedt" : ""), tabindex: 0, role: "button", onclick: () => eingabe.click(), onkeydown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); eingabe.click(); } } },
    DT.laedt ? lade("wird geprüft und hinzugefügt …") : [el("span", { class: "ab-ic", html: ic("hoch") }), el("b", {}, "Dateien hierher ziehen oder klicken"),
      el("small", {}, "Fragen aus jedem Thema – oder Bewertungs-Datensätze (aufgaben.json + referenz.json)")], eingabe);
  zone.ondragover = (ev) => { ev.preventDefault(); zone.classList.add("drueber"); };
  zone.ondragleave = () => zone.classList.remove("drueber");
  zone.ondrop = (ev) => { ev.preventDefault(); zone.classList.remove("drueber"); dateienAnnehmen([...ev.dataTransfer.files]); };
  const warte = Object.entries(DT.warte);
  $("#dt-links").replaceChildren(...[
    el("div", { class: "etikett" }, "Datensatz hinzufügen"), zone,
    el("div", { class: "im-quellen" },
      el("button", { class: "im-quelle", onclick: importHF }, el("span", { style: "font-size:17px" }, "🤗"), "Hugging Face"),
      el("button", { class: "im-quelle", onclick: importKaggle }, el("span", { class: "kg-logo" }, "k"), "Kaggle"),
      el("button", { class: "im-quelle", onclick: importURL, html: ic("datei") + "Link" }),
      el("button", { class: "im-quelle", onclick: importDB, html: ic("speicher") + "Datenbank" })),
    el("div", { class: "im-unterstuetzt" },
      el("div", {}, el("small", {}, "Dateien"), QUELLEN.dateien.map((q) => el("span", {}, q))),
      el("div", {}, el("small", {}, "Quellen"), QUELLEN.extern.map((q) => el("span", {}, q)))),
    warte.length ? el("div", { class: "status-karte warn" }, el("b", {}, "Noch nicht hochgeladen"),
      warte.map(([id, w]) => el("div", { class: "warte-z" }, el("span", { class: "fach" }, w.fachName),
        el("span", { class: "tag-k " + (w.aufgaben ? "ok" : "fehlt") }, (w.aufgaben ? "✓ " : "fehlt: ") + "aufgaben.json"),
        el("span", { class: "tag-k " + (w.referenz ? "ok" : "fehlt") }, (w.referenz ? "✓ " : "fehlt: ") + "referenz.json"),
        el("button", { class: "weg", title: "verwerfen", html: ic("x"), onclick: () => { delete DT.warte[id]; zeichneDaten(); } }))),
      el("small", {}, "Pro Fach braucht es beide Dateien. Sobald die fehlende da ist, wird automatisch hochgeladen."),
      el("button", { class: "knopf primaer", style: "align-self:flex-start", html: ic("hoch") + "Fehlende Datei auswählen", onclick: () => eingabe.click() })) : null,
    DT.meldung ? (DT.meldung.ok
      ? el("div", { class: "status-karte ok" }, el("b", {}, "Hochgeladen"), el("span", {}, DT.meldung.text),
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" },
            el("button", { class: "knopf primaer", onclick: () => { DT.meldung = null; zeige("s-vergleich"); } }, "Jetzt Modelle vergleichen"),
            DT.meldung.anpassen ? el("button", { class: "cl-link", onclick: () => zuordnung(DT.meldung.anpassen.vorschau, DT.meldung.anpassen.ds) }, "Spalten anpassen") : null))
      : el("div", { class: "status-karte fehler" }, el("b", {}, "Nicht hochgeladen"), el("span", {}, DT.meldung.text))) : null,
    S.einst.demo ? null : el("button", { class: "ma-neu", style: "width:100%;margin-top:8px", onclick: () => setzeDemo(true) }, el("span", {}, "+"), "Demo-Datensatz laden"),
    el("div", { class: "etikett" }, "Datensätze"),
    sicht.length ? el("div", { class: "ds-karten", style: "grid-template-columns:1fr" }, sicht.map((d) => el("div", { class: "ds-k" + (d.id === S.ds ? " an" : ""), onclick: async () => { S.ds = d.id; localStorage.setItem("mv-ds", S.ds); await ladeDatensaetze(); zeichneDaten(); } },
      el("div", { style: "display:flex;align-items:center;gap:8px" }, el("b", {}, d.name), prueferMarke(d), d.eigen ? el("button", { class: "ds-weg", title: "Datensatz entfernen", "aria-label": "Datensatz entfernen", html: ic("muell"),
        onclick: (ev) => { ev.stopPropagation(); datensatzEntfernen(d); } })
        : [el("span", { class: "badge", style: "margin-left:auto" }, "mitgeliefert"),
           el("button", { class: "ds-weg", style: "margin-left:4px", title: "Demo-Datensatz entfernen (lässt sich jederzeit wieder laden)", "aria-label": "Demo-Datensatz entfernen", html: ic("muell"),
             onclick: (ev) => { ev.stopPropagation(); if (confirm("Demo-Datensatz entfernen? Du kannst ihn unter „Datensatz hinzufügen“ jederzeit wieder laden.")) setzeDemo(false); } })]),
      el("small", {}, d.fehler ? "Fehler: " + d.fehler : istFragen(d) ? `${d.aufgaben} Fragen` + (d.faecher.length > 3 ? ` · ${d.faecher.length} Themen` : d.faecher.length ? " · " + d.faecher.join(", ") : "") : `Bewerten · ${d.faecher.join(", ")} · ${d.aufgaben} Aufgaben · ${d.antworten} Antworten`)))) : el("p", { class: "klein" }, "Noch keiner – zieh oben deine Dateien hinein.")
  ].filter(Boolean));
  const R = $("#dt-rechts");
  if (!ds) {
    const w = Object.values(DT.warte);
    R.replaceChildren(w.length
      ? el("div", { class: "leerzustand" }, el("b", {}, "Fast fertig"), `Für ${w.map((x) => x.fachName).join(", ")} fehlt noch ${w.map((x) => !x.aufgaben ? "aufgaben.json" : "referenz.json").join(" bzw. ")}. Leg sie links nach – dann wird automatisch hochgeladen.`)
      : el("div", { class: "leerzustand" }, el("b", {}, "Noch kein eigener Datensatz"), "Links eine Datei hineinziehen oder aus Hugging Face, Kaggle, Link oder Datenbank laden – oder links den Demo-Datensatz laden."));
    return;
  }
  R.replaceChildren(lade("lädt …"));
  let liste; try { liste = await aufgaben(ds.id); } catch (e) { R.replaceChildren(el("div", { class: "box fehler" }, e.message)); return; }
  zeichneEintraege(ds, liste);
}

// Zeilenkopf einer Frage: erste Zeile als Titel (wenn sie wie eine Überschrift aussieht), darunter ein Ausschnitt mit Formeln
const md = (t) => el("div", { class: "md" }, ...markdown(t));
function ewText(frage) {
  const zeilen = String(frage || "").replace(/\r/g, "").split("\n").map((z) => z.trim()).filter(Boolean);
  const kopf = zeilen.length > 1 && zeilen[0].length <= 90 && !/[$?]/.test(zeilen[0]) ? zeilen.shift().replace(/^#+\s*|\*\*/g, "") : null;
  const rest = zeilen.join(" ").replace(/\*\*|__/g, "");
  const kurz = (t) => { let k = t.slice(0, 400); if ((k.match(/\$/g) || []).length % 2) k = k.slice(0, k.lastIndexOf("$")); return k; };   // nie mitten in einer Formel abschneiden
  return [el("div", { class: "ew-text" }, el("b", { class: "ew-titel" }, ...(kopf ? [kopf] : mitFormeln(kurz(rest)))),
    kopf && rest ? el("span", { class: "ew-schnipsel" }, ...mitFormeln(kurz(rest))) : "")];
}
/* Einträge eines Datensatzes: Liste mit Mehrfachauswahl (Checkboxen, Shift-Bereich, Alle), Suche, Löschen mit Rückgängig */
const AW = { ds: null, ids: new Set(), letzte: null, filter: "", zeigen: 150 };
function zeichneEintraege(ds, liste) {
  const R = $("#dt-rechts"), fragen = istFragen(ds), darf = !!ds.eigen;
  if (AW.ds !== ds.id) Object.assign(AW, { ds: ds.id, ids: new Set(), letzte: null, filter: "", zeigen: 150 });
  const alleIds = new Set(liste.map((x) => String(x.id)));
  AW.ids.forEach((id) => { if (!alleIds.has(id)) AW.ids.delete(id); });
  const text = (x) => (fragen ? [x.id, x.frage, x.antwort, x.thema] : [x.id, x.thema, x.fach, x.aufgabe]).join(" ").toLowerCase();
  const sicht = () => AW.filter ? liste.filter((x) => text(x).includes(AW.filter.toLowerCase())) : liste;
  const einheit = (n) => fragen ? (n === 1 ? "Frage" : "Fragen") : (n === 1 ? "Aufgabe" : "Aufgaben");

  const kopf = el("div", { class: "ew-kopf" }, el("h2", {}, ds.name),
    el("span", { class: "klein" }, fragen ? `${liste.length} Fragen` : `${liste.length} Aufgaben · ${ds.antworten} Antworten`),
    darf ? el("button", { class: "knopf klein ds-entfernen", html: ic("muell") + "Datensatz entfernen", onclick: () => datensatzEntfernen(ds) }) : "");
  const alle = el("input", { type: "checkbox", class: "ew-cb", title: "Alle (gefilterten) auswählen" });
  const suche = el("input", { type: "search", class: "ew-suche", placeholder: `${fragen ? "Fragen" : "Aufgaben"} durchsuchen …`, value: AW.filter });
  const info = el("div", { class: "ew-info" }), liste_el = el("div", { class: "ew-liste" });

  const leiste = () => {
    const v = sicht(), gew = v.filter((x) => AW.ids.has(String(x.id))).length;
    alle.checked = v.length > 0 && gew === v.length; alle.indeterminate = gew > 0 && gew < v.length;
    const n = AW.ids.size;
    info.replaceChildren(...(n ? [el("b", {}, `${n} ausgewählt`),
        el("button", { class: "knopf klein ew-loeschen", html: ic("muell") + "Löschen", onclick: loeschen }),
        el("button", { class: "cl-link", onclick: () => { AW.ids.clear(); AW.letzte = null; zeichneListe(); } }, "Auswahl aufheben")]
      : [el("span", { class: "klein" }, AW.filter ? `${v.length} von ${liste.length} ${einheit(liste.length)}` : darf ? "Einträge auswählen, um sie zu löschen" : "Mitgelieferte Daten – nur ansehen")]));
    leisteEl.classList.toggle("aktiv", n > 0);
  };
  const waehle = (id, an, shift) => {
    const v = sicht().map((x) => String(x.id));
    if (shift && AW.letzte != null && v.includes(AW.letzte)) {
      const [a, b] = [v.indexOf(AW.letzte), v.indexOf(id)].sort((x, y) => x - y);
      v.slice(a, b + 1).forEach((k) => an ? AW.ids.add(k) : AW.ids.delete(k));
    } else an ? AW.ids.add(id) : AW.ids.delete(id);
    AW.letzte = id;
    liste_el.querySelectorAll(".ew-zeile").forEach((z) => { const k = z.dataset.id, cb = z.querySelector(".ew-cb"); cb.checked = AW.ids.has(k); z.classList.toggle("gewaehlt", cb.checked); });
    leiste();
  };
  const zeile = (x) => {
    const id = String(x.id), cb = el("input", { type: "checkbox", class: "ew-cb", checked: AW.ids.has(id), "aria-label": `${id} auswählen` });
    cb.onclick = (ev) => { ev.stopPropagation(); waehle(id, cb.checked, ev.shiftKey); };
    const kopfZeile = fragen
      ? [el("span", { class: "id" }, id), ...ewText(x.frage), x.thema ? el("span", { class: "ew-chip", title: x.thema }, x.thema) : "", el("span", { class: "klein" }, WERTUNG_TEXT[x.wertung])]
      : [el("span", { class: "id" }, id), el("b", { class: "ew-titel" }, x.thema || x.fach), el("span", { class: "klein ew-rechts" }, `${x.fach} · ${x.max_punkte} P. · ${x.antworten.length} Antworten`)];
    const inhalt = fragen
      ? [x.kontext ? el("div", { class: "feld-t" }, el("b", {}, "Kontext"), md(x.kontext)) : "",
         el("div", { class: "feld-t" }, el("b", {}, "Frage"), md(x.frage), x.optionen ? el("div", { style: "margin-top:6px" }, x.optionen.map((o, i) => el("div", {}, "ABCDEFGH"[i] + ") ", ...mitFormeln(String(o))))) : "", bilderVon(ds.id, x)),
         el("div", { class: "feld-t" }, el("b", {}, "Soll-Antwort · " + WERTUNG_TEXT[x.wertung]), md(x.antwort))]
      : [el("div", { class: "feld-t" }, el("b", {}, "Aufgabe"), md(x.aufgabe), bilderVon(ds.id, x)), x.hinweis ? el("div", { class: "feld-t" }, el("b", {}, "Hinweis"), md(x.hinweis)) : "",
         el("details", {}, el("summary", { class: "klein" }, "Musterlösung und Raster"), el("div", { class: "feld-t", style: "margin-top:6px" }, el("b", {}, "Musterlösung"), md(x.musterloesung)), el("div", { class: "feld-t", style: "margin-top:6px" }, el("b", {}, "Raster"), x.bewertungsraster)),
         ...x.antworten.map((a) => el("div", { class: "feld-t" }, el("b", {}, `${a.id} · Referenz: Note ${a.referenz.note} (${a.referenz.punkte} P.)` + (a.falle ? " · Falle" : "")), md(a.antwort),
           a.referenz.feedback ? el("div", { class: "klein", style: "margin-top:4px" }, a.referenz.feedback) : ""))];
    return el("details", { class: "aufgabe-k ew-zeile" + (AW.ids.has(id) ? " gewaehlt" : ""), "data-id": id },
      el("summary", {}, darf ? cb : "", ...kopfZeile), el("div", { class: "inhalt" }, ...inhalt));
  };
  const zeichneListe = () => {
    const v = sicht();
    liste_el.replaceChildren(...(v.length ? v.slice(0, AW.zeigen).map(zeile) : [el("div", { class: "klein", style: "padding:14px 4px" }, "Keine Treffer.")]),
      v.length > AW.zeigen ? el("button", { class: "knopf ew-mehr", onclick: () => { AW.zeigen += 300; zeichneListe(); } }, `Weitere anzeigen (${v.length - AW.zeigen} übrig)`) : "");
    leiste();
  };
  alle.onclick = () => { const v = sicht(); v.forEach((x) => alle.checked ? AW.ids.add(String(x.id)) : AW.ids.delete(String(x.id))); AW.letzte = null; zeichneListe(); };
  let warte; suche.oninput = () => { clearTimeout(warte); warte = setTimeout(() => { AW.filter = suche.value.trim(); AW.zeigen = 150; zeichneListe(); }, 150); };

  async function loeschen() {
    const ids = [...AW.ids], n = ids.length;
    if (n >= liste.length) { datensatzEntfernen(ds); return; }
    try {
      const j = await api("api/arena/eintraege-loeschen", { datensatz: ds.id, ids });
      AW.ids.clear(); AW.letzte = null; delete S.aufgaben[ds.id];
      await ladeDatensaetze(); zeichneDaten();
      toast(`${j.geloescht} ${einheit(j.geloescht)} gelöscht`, "Rückgängig", async () => {
        await api("api/arena/eintraege-wiederherstellen", { datensatz: ds.id, token: j.token });
        delete S.aufgaben[ds.id]; AW.ids = new Set(ids); await ladeDatensaetze(); zeichneDaten();
        toast(`${n} ${einheit(n)} wiederhergestellt`);
      });
    } catch (e) { toast(e.message); }
  }
  const leisteEl = el("div", { class: "ew-leiste" }, darf ? alle : "", suche, info);
  document.onkeydown = (ev) => {   // Strg/Cmd+A wählt alle sichtbaren, Entf löscht, Esc hebt auf – nur im Daten-Tab und ohne offenes Fenster/Eingabefeld
    if (S.tab !== "s-daten" || $("#fenster").open || !darf || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "a") { ev.preventDefault(); sicht().forEach((x) => AW.ids.add(String(x.id))); zeichneListe(); }
    else if ((ev.key === "Delete" || ev.key === "Backspace") && AW.ids.size) { ev.preventDefault(); loeschen(); }
    else if (ev.key === "Escape" && AW.ids.size) { AW.ids.clear(); zeichneListe(); }
  };
  R.replaceChildren(kopf, leisteEl, liste_el);
  zeichneListe();
}

/* kleine Meldung unten mit optionaler Aktion (z. B. Rückgängig) */
function toast(text, aktion, fn, ms = 8000) {
  document.querySelector(".toast")?.remove();
  const t = el("div", { class: "toast", role: "status" }, el("span", {}, text),
    aktion ? el("button", { onclick: async () => { t.remove(); try { await fn(); } catch (e) { toast(e.message); } } }, aktion) : "",
    el("button", { class: "toast-zu", title: "Schließen", html: ic("x"), onclick: () => t.remove() }));
  document.body.append(t); setTimeout(() => t.remove(), ms);
}

/* ---------- Markdown → DOM (sicher: nur Elemente und Textknoten, nie innerHTML) ---------- */
// Formeln ($…$, $$…$$, \(…\), \[…\]) mit KaTeX (liegt im Projekt, kein Internet nötig); ohne KaTeX bleibt der Text
const FORMEL = /\$\$([^$]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;
function formel(tex, block, roh) {
  if (!window.katex) return document.createTextNode(roh);
  const sp = el("span");
  tex = tex.replace(/(\d),(?=\d)/g, "$1{,}");   // deutsches Dezimalkomma ohne Abstand
  try { katex.render(tex, sp, { throwOnError: false, displayMode: block, strict: "ignore" }); } catch { return document.createTextNode(roh); }
  return sp;
}
function mitFormeln(t, weiter = (x) => [document.createTextNode(x)]) {
  const teile = []; let i = 0, m; FORMEL.lastIndex = 0;
  const re = new RegExp(FORMEL.source, "g");
  while ((m = re.exec(t))) {
    if (m.index > i) teile.push(...weiter(t.slice(i, m.index)));
    teile.push(formel(m[1] ?? m[2] ?? m[3] ?? m[4], m[1] != null || m[2] != null, m[0]));
    i = re.lastIndex;
  }
  if (i < t.length) teile.push(...weiter(t.slice(i)));
  return teile;
}
function markdown(text) {
  text = String(text || "").replace(/\$\$([\s\S]+?)\$\$/g, (m, x) => "$$" + x.replace(/\n/g, " ") + "$$").replace(/\\\[([\s\S]+?)\\\]/g, (m, x) => "\\[" + x.replace(/\n/g, " ") + "\\]");
  const inline = (t) => mitFormeln(t, inlineMd);
  const inlineMd = (t) => {   // **fett**, *kursiv*, `code`, [text](https://…)
    const teile = [], re = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_)|(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))/g;
    let i = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > i) teile.push(document.createTextNode(t.slice(i, m.index)));
      if (m[1]) teile.push(el("code", {}, m[1].slice(1, -1)));
      else if (m[2]) teile.push(el("strong", {}, ...inline(m[2].slice(2, -2))));
      else if (m[3]) teile.push(el("em", {}, ...inline(m[3].slice(1, -1))));
      else if (m[4]) teile.push(el("a", { href: m[5], target: "_blank", rel: "noopener noreferrer" }, m[4].slice(1, m[4].indexOf("]"))));
      i = re.lastIndex;
    }
    if (i < t.length) teile.push(document.createTextNode(t.slice(i)));
    return teile;
  };
  const zeilen = String(text || "").replace(/\r/g, "").split("\n"), aus = [];
  let k = 0;
  while (k < zeilen.length) {
    const z = zeilen[k];
    if (/^\s*```/.test(z)) {   // Codeblock (auch noch offen während des Streamens)
      const code = []; k++;
      while (k < zeilen.length && !/^\s*```/.test(zeilen[k])) code.push(zeilen[k++]);
      k++; aus.push(el("pre", {}, el("code", {}, code.join("\n")))); continue;
    }
    const h = z.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (h) { aus.push(el("h" + Math.min(6, h[1].length + 2), {}, ...inline(h[2].replace(/\s#+\s*$/, "")))); k++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(z)) { aus.push(el("hr")); k++; continue; }
    if (/^\s*>/.test(z)) { const b = []; while (k < zeilen.length && /^\s*>/.test(zeilen[k])) b.push(zeilen[k++].replace(/^\s*>\s?/, "")); aus.push(el("blockquote", {}, ...markdown(b.join("\n")))); continue; }
    if (/^\s*\|.*\|\s*$/.test(z) && k + 1 < zeilen.length && /^\s*\|?\s*:?-{2,}/.test(zeilen[k + 1])) {   // Tabelle
      const zellen = (x) => x.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const kopf = zellen(z); k += 2; const reihen = [];
      while (k < zeilen.length && /^\s*\|.*\|\s*$/.test(zeilen[k])) reihen.push(zellen(zeilen[k++]));
      aus.push(el("div", { class: "md-tab" }, el("table", {}, el("tr", {}, kopf.map((c) => el("th", {}, ...inline(c)))), reihen.map((r) => el("tr", {}, r.map((c) => el("td", {}, ...inline(c))))))));
      continue;
    }
    const li = z.match(/^\s*([-*+•]|\d+[.)])\s+(.*)$/);
    if (li) {   // Liste (nummeriert oder Punkte, eingerückte Unterpunkte eine Ebene)
      const nummer = /\d/.test(li[1]), liste = el(nummer ? "ol" : "ul", nummer && parseInt(li[1]) !== 1 ? { start: parseInt(li[1]) } : {});
      while (k < zeilen.length) {
        const m = zeilen[k].match(/^(\s*)([-*+•]|\d+[.)])\s+(.*)$/);
        if (!m) { if (zeilen[k].trim() && /^\s{2,}/.test(zeilen[k]) && liste.lastChild) { liste.lastChild.append(document.createTextNode(" "), ...inline(zeilen[k].trim())); k++; continue; } break; }
        if (m[1].length >= 2 && liste.lastChild) {
          let unter = liste.lastChild.querySelector(":scope > ul, :scope > ol");
          if (!unter) { unter = el(/\d/.test(m[2]) ? "ol" : "ul"); liste.lastChild.append(unter); }
          unter.append(el("li", {}, ...inline(m[3])));
        } else liste.append(el("li", {}, ...inline(m[3])));
        k++;
      }
      aus.push(liste); continue;
    }
    if (!z.trim()) { k++; continue; }
    const absatz = [];
    while (k < zeilen.length && zeilen[k].trim() && !/^\s*(```|#{1,6}\s|>|([-*+•]|\d+[.)])\s)/.test(zeilen[k]) && !/^\s*\|.*\|\s*$/.test(zeilen[k])) absatz.push(zeilen[k++]);
    if (!absatz.length) { absatz.push(zeilen[k++]); }
    const p_ = el("p");
    absatz.forEach((a, n) => { if (n) p_.append(el("br")); p_.append(...inline(a)); });
    aus.push(p_);
  }
  return aus;
}

/* ---------- Einrichtung & Einstellungen als Fenster über der App ---------- */
function einstellungenAuf(bereich = "") {
  let d = $("#einst-fenster");
  if (!d) {
    d = el("dialog", { id: "einst-fenster", class: "einst-fenster" });
    d.addEventListener("close", async () => { d.replaceChildren(); await nachEinstellungen(); });
    document.body.append(d);
  }
  const rahmen = el("iframe", { src: "/einrichtung" + (bereich ? "#" + bereich : ""), title: "Einstellungen" });
  d.replaceChildren(rahmen);
  if (!d.open) d.showModal();
  rahmen.addEventListener("load", () => rahmen.contentWindow.focus());
}
let NACH_ZIEL = null;
window.addEventListener("message", (ev) => {
  const d = $("#einst-fenster");
  if (ev.origin !== location.origin || !d || ev.source !== d.querySelector("iframe")?.contentWindow) return;
  if (ev.data?.art === "einrichtung-fertig") { NACH_ZIEL = ev.data.ziel; d.close(); }
  if (ev.data?.art === "neustart") { Object.keys(localStorage).filter((x) => x.startsWith("mv-")).forEach((x) => localStorage.removeItem(x)); location.href = "/"; }
});
async function nachEinstellungen() {   // Einstellungen könnten sich geändert haben: alles frisch laden, ohne die Seite neu zu laden
  S.einst = await api("api/einstellungen").catch(() => S.einst);
  setzeSystem();
  await ladeStatus(); await ladeDatensaetze();
  const ziel = (NACH_ZIEL || "").split("#")[1]; NACH_ZIEL = null;
  if (ziel && document.getElementById("s-" + ziel)) zeige("s-" + ziel); else zeichne();
}
$("#zahnrad").onclick = (ev) => { ev.preventDefault(); einstellungenAuf(); };

/* ---------- Start ---------- */
(async () => {
  S.einst = await api("api/einstellungen").catch(() => ({ demo: true }));
  setzeSystem();
  await ladeStatus(); await ladeDatensaetze();
  const anker = location.hash, start = "s-" + (anker.startsWith("#import") ? "daten" : anker.slice(1) || "vergleich");
  zeige(document.getElementById(start) ? start : "s-vergleich");
  if (anker === "#modell-hinzufuegen") { zeige("s-modelle"); modellFenster(); }
  dlAktualisieren();
  if (!S.einst.eingerichtet) einstellungenAuf();            // erster Start: Einrichtungsassistent als Fenster
  else if (anker === "#einstellungen") einstellungenAuf();
  if (anker === "#werkzeuge") werkzeugFenster();
  ({ "#import-hf": importHF, "#import-kaggle": importKaggle, "#import-link": importURL, "#import-db": importDB })[anker]?.();
  setInterval(async () => { const stand = () => (S.status.modelle || []).join() + JSON.stringify(S.status.ladefehler || {}), vorher = stand(); await ladeStatus(); if (stand() !== vorher) zeichne(); }, 20000);
})();
