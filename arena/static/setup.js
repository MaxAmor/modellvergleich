"use strict";
const $ = (s) => document.querySelector(s);
const el = (tag, attr = {}, ...kinder) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) e[k] = v; else if (k === "html") e.innerHTML = v; else e.setAttribute(k, v === true ? "" : v); }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const lade = (text, gross = true) => el("div", { class: "lade" + (gross ? " gross" : "") }, text);
const zahl = (x, n = 1) => Number(x).toLocaleString(window.SPRACHE?.locale || "de-DE", { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });
async function api(pfad, body) {
  const r = await fetch(pfad, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`);
  return j;
}
const speichere = (d) => api("/api/einstellungen", d).then((e) => Object.assign(E, e));

let E = {}, SUCHE = null, SCHRITT = 0;
const GROESSEN = [0, 4, 6, 8, 12, 16, 24, 48];

const SCHRITTE = [
  { titel: "Start", zeichne: start },
  { titel: "Ollama", einst: "Verbindung", id: "verbindung", zeichne: ollama },
  { titel: "Hardware", einst: "Hardware", id: "hardware", zeichne: hardware },
  { titel: "Modelle", einst: "Modelle", id: "modelle", zeichne: modelle },
  { titel: "Test", einst: "GPU-Test", id: "test", zeichne: test },
  { titel: "Prüfer", einst: "Prüfer", id: "pruefer", zeichne: pruefer },
  { titel: "Kaggle", einst: "Kaggle", id: "kaggle", zeichne: kaggle, nurEinst: true },   // nur in den Einstellungen, nicht im Assistenten
  { titel: "Sicherheit", einst: "Sicherheit", id: "sicherheit", zeichne: sicherheit },
  { titel: "Zurücksetzen", einst: "Zurücksetzen", id: "zuruecksetzen", zeichne: zuruecksetzen, nurEinst: true },
  { titel: "Fertig", zeichne: fertig },
];

/* Nach der ersten Einrichtung: Einstellungsseite (Bereiche links, Speichern statt Weiter). Assistent: /einrichtung#assistent */
let EINST = false;
/* Schritte, die das Ergebnis der Ollama-Suche brauchen, warten darauf – alle anderen erscheinen sofort */
function zeichneSchritt() {
  const s = SCHRITTE[SCHRITT], k = $("#karte");
  if (!SUCHE && [modelle, test, fertig].includes(s.zeichne)) {
    k.replaceChildren(lade("prüfe die Verbindung zu Ollama …"));
    const nr = SCHRITT; SUCHE_P.then(() => { if (SCHRITT === nr) zeichneSchritt(); });
    return;
  }
  k.replaceChildren(); s.zeichne(k);
}
function zeige(i) {
  const alt = SCHRITT;
  SCHRITT = Math.max(0, Math.min(SCHRITTE.length - 1, i));
  if (!EINST && SCHRITTE[SCHRITT].nurEinst) return zeige(SCHRITT + (SCHRITT >= alt ? 1 : -1));
  if (EINST) {
    const bereiche = SCHRITTE.map((s, k) => [s, k]).filter(([s]) => s.einst);
    $("#schritte").replaceChildren(...bereiche.map(([s, k]) => el("button", { class: k === SCHRITT ? "an" : "", onclick: () => { history.replaceState(null, "", "#" + s.id); zeige(k); } }, s.einst)),
      el("div", { class: "einst-fuss" }, sprachWahl(true), el("a", { href: "#assistent", onclick: () => setTimeout(() => location.reload(), 0) }, "Einrichtungsassistent neu starten")));
    zeichneSchritt();
    return;
  }
  $("#schritte").replaceChildren(...SCHRITTE.map((s, k) => [s, k]).filter(([s]) => !s.nurEinst).map(([s, k], n) => el("button", { class: (k === SCHRITT ? "an" : "") + (k < SCHRITT ? " ok" : ""), onclick: () => zeige(k) }, el("b", {}, n + 1), s.titel)));
  zeichneSchritt();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function unten(karte, { zurueck = true, weiter = "Weiter", beiWeiter, extra } = {}) {
  if (EINST) {   // Einstellungen: nur Speichern, keine Navigation
    if (!beiWeiter) return el("span");
    const ok = el("span", { class: "klein", style: "color:#0b7a44" });
    const w = el("button", { class: "knopf primaer", onclick: async () => { w.disabled = true; ok.textContent = "";
      try { if ((await beiWeiter()) !== false) ok.textContent = "✓ Gespeichert"; } catch (e) { fehler(karte, e); } finally { w.disabled = false; } } }, "Speichern");
    karte.append(el("div", { class: "unten" }, ok, el("div", { class: "rechts" }, w)));
    return w;
  }
  const w = el("button", { class: "knopf primaer", onclick: async () => { w.disabled = true; try { if (beiWeiter && (await beiWeiter()) === false) return; zeige(SCHRITT + 1); } catch (e) { fehler(karte, e); } finally { w.disabled = false; } } }, weiter);
  karte.append(el("div", { class: "unten" }, zurueck ? el("button", { class: "knopf", onclick: () => zeige(SCHRITT - 1) }, "Zurück") : null, extra || null, el("div", { class: "rechts" }, w)));
  return w;
}
function fehler(karte, e) { karte.querySelector(".box.fehler")?.remove(); karte.querySelector(".unten").before(el("div", { class: "box fehler" }, String(e.message || e))); }

/* Sprache der Oberfläche (sprache.js übersetzt die angezeigten Texte) */
function sprachWahl(klein = false) {
  const jetzt = window.SPRACHE?.code || "de";
  return el("div", { class: "sprache-wahl" + (klein ? " klein" : ""), role: "group", "aria-label": "Sprache / Language", translate: "no" },
    klein ? null : el("span", {}, "Sprache · Language"),
    [["de", "Deutsch"], ["en", "English"]].map(([c, t]) => el("button", { class: c === jetzt ? "an" : "", lang: c, onclick: () => {
      window.SPRACHE?.setze(c); zeige(SCHRITT); } }, t)));
}

/* ---------- 1 Start ---------- */
function start(k) {
  k.append(sprachWahl(),
    el("h2", {}, E.eingerichtet ? "Einstellungen" : "Willkommen"),
    el("p", { class: "unter" }, "Vergleiche lokale Sprachmodelle auf deinen eigenen Daten – Fragen aus jedem Thema oder Bewertungsaufgaben. Zum Ausprobieren sind Demo-Daten dabei."),
    el("div", { class: "tour" },
      el("div", {}, el("b", {}, "Benchmark"), el("small", {}, "Beliebig viele Modelle treten auf demselben Datensatz an. Die Rangliste zeigt, welches am häufigsten richtig liegt.")),
      el("div", {}, el("b", {}, "Chat"), el("small", {}, "Frei mit den Modellen chatten oder eine Aufgabe aus dem Datensatz bewerten lassen – mehrere Modelle nebeneinander.")),
      el("div", {}, el("b", {}, "Daten"), el("small", {}, "Eigene Fragen als Datei (CSV, Excel, JSON …) oder direkt aus Hugging Face, Kaggle, einem Link oder einer Datenbank."))),
    el("p", { class: "leer", style: "margin:16px 0 0;font-size:15px" }, "Die Einrichtung dauert 2–5 Minuten plus Download der Modelle. Alles lässt sich später über das Zahnrad oben rechts ändern."));
  unten(k, { zurueck: false, weiter: "Einrichten", extra: el("button", { class: "knopf", onclick: async () => { await speichere({ eingerichtet: true }); zurApp("/"); } }, "Erst mal nur umsehen") });
}

/* ---------- 2 Ollama ---------- */
function ollama(k) {
  k.append(el("h2", {}, "Verbindung zu Ollama"),
    el("p", { class: "unter" }, "Ollama führt die Modelle aus – hier auf diesem Rechner oder auf einem GPU-Server im Netz. Ich suche an den üblichen Stellen."));
  const liste = el("div", { class: "wahl-liste" }, lade("Suche Ollama an den üblichen Adressen …"));
  const LOKAL = ["http://ollama:11434", "http://host.docker.internal:11434", "http://localhost:11434"];
  const istServer = (u) => u && !LOKAL.includes(u);
  const srvOllama = el("input", { type: "text", placeholder: "http://gpu-server:11434", value: istServer(E.ollama_url) ? E.ollama_url : "" });
  const srvGpu = el("input", { type: "text", placeholder: "http://gpu-server:11435/gpu (optional)", value: E.gpu_status_url || "" });
  srvOllama.oninput = () => { const m = srvOllama.value.trim().match(/^(https?:\/\/[^/:]+)/); srvGpu.placeholder = m ? `${m[1]}:11435/gpu (optional)` : "http://gpu-server:11435/gpu (optional)"; };
  const srvErg = el("div");
  const verbinde = el("button", { class: "knopf", onclick: async () => {
    const url = srvOllama.value.trim().replace(/\/+$/, ""), gurl = srvGpu.value.trim();
    if (!url) { srvErg.replaceChildren(el("div", { class: "box fehler" }, "Gib die Ollama-Adresse des Servers ein.")); return; }
    srvErg.replaceChildren(lade("teste Verbindung …"));
    try {
      const t = await api("/api/einrichtung/ollama", { url });
      if (!t.ok) { srvErg.replaceChildren(el("div", { class: "box fehler" }, "Ollama nicht erreichbar: " + t.fehler)); return; }
      SUCHE.kandidaten = [...SUCHE.kandidaten.filter((x) => x.url !== t.url), t]; WAHL = t.url; zeichneListe();
      const teile = [el("div", { class: "box ok" }, `Ollama ${t.version} erreichbar · ${t.modelle.length} Modell${t.modelle.length === 1 ? "" : "e"} installiert`)];
      GPU_URL = "";
      if (gurl) { const g = await api("/api/einrichtung/gpu-status", { url: gurl });
        if (g.ok) { GPU_URL = gurl; teile.push(el("div", { class: "box ok", style: "margin-top:6px" }, `Auslastung erreichbar: ${g.name} · ${zahl(g.vram_max_gb, 0)} GB · gerade ${Math.round(g.auslastung)} %`)); }
        else teile.push(el("div", { class: "box warn", style: "margin-top:6px" }, "Auslastung nicht erreichbar (" + g.fehler + "). Ollama funktioniert trotzdem, nur die Live-Kurve fehlt.")); }
      srvErg.replaceChildren(...teile);
    } catch (e) { srvErg.replaceChildren(el("div", { class: "box fehler" }, e.message)); } } }, "Verbinden & testen");
  const srvForm = el("div", { class: "srv-form", hidden: !istServer(E.ollama_url) },
    el("div", { class: "zeile" }, el("label", { class: "feld" }, el("span", {}, "Ollama auf dem Server"), srvOllama), el("label", { class: "feld" }, el("span", {}, "Auslastung (optional)"), srvGpu)),
    el("div", { class: "zeile" }, verbinde), srvErg,
    el("details", {}, el("summary", {}, "Was muss auf dem Server laufen?"),
      el("p", { style: "font-size:15px" }, "Ollama muss im Netz lauschen: ", el("code", {}, "OLLAMA_HOST=0.0.0.0:11434"), " (bei systemd: ", el("code", {}, "systemctl edit ollama"), ")."),
      el("p", { style: "font-size:15px" }, "Für die Auslastung (optional) die Datei ", el("code", {}, "arena/gpu_status.py"), " aus diesem Projekt auf den Server kopieren und starten: ", el("code", {}, "python3 gpu_status.py --host 0.0.0.0"), ". Sie gibt nur Messwerte heraus."),
      el("p", { style: "font-size:15px" }, "Beide Ports nur in einem vertrauenswürdigen Netz freigeben, am besten über ein VPN.")));
  const srvKnopf = el("button", { class: "wahl srv-knopf", style: "width:100%;text-align:left;margin-top:10px", onclick: () => {
    srvForm.hidden = !srvForm.hidden; srvKnopf.classList.toggle("an", !srvForm.hidden); if (!srvForm.hidden) srvOllama.focus(); } },
    el("span", { class: "t" }, el("b", {}, "GPU-Server im Netz verwenden"), el("small", {}, "Optional – wenn die Modelle auf einem stärkeren Rechner laufen sollen")),
    el("span", { class: "rechts" }, istServer(E.ollama_url) ? el("span", { class: "tag ok" }, "aktiv") : el("span", { class: "tag nein" }, "einrichten")));
  if (!srvForm.hidden) srvKnopf.classList.add("an");
  k.append(liste, srvKnopf, srvForm,
    el("details", {}, el("summary", {}, "Welche Verbindung ist die richtige?"),
      el("p", { style: "font-size:15px" }, el("b", {}, "Ollama im Container"), " ist mitgeliefert und läuft sofort, ohne Grafikkarte aber nur auf der CPU (langsam). Mit NVIDIA-Karte schaltest du die GPU im Schritt „Test“ frei."),
      el("p", { style: "font-size:15px" }, el("b", {}, "Ollama auf diesem Rechner"), " ist die beste Wahl auf Mac (Apple-Chip), mit AMD-Karten oder wenn Ollama schon installiert ist: ", el("a", { href: "https://ollama.com/download", target: "_blank", rel: "noopener" }, "ollama.com/download"), "."),
      el("p", { style: "font-size:15px" }, el("b", {}, "GPU-Server"), " lohnt sich, wenn dein Rechner keine oder eine kleine Grafikkarte hat und im Netz ein stärkerer Rechner steht.")));
  let WAHL = E.ollama_url, GPU_URL = E.gpu_status_url || "";
  function zeichneListe() {
    const namen = { "http://ollama:11434": ["Ollama im Container", "mitgeliefert, startet mit docker compose"], "http://host.docker.internal:11434": ["Ollama auf diesem Rechner", "außerhalb von Docker installiert"], "http://localhost:11434": ["Ollama lokal", "ohne Docker gestartet"] };
    const kand = SUCHE.kandidaten.filter((x) => x.ok || x.url === E.ollama_url || namen[x.url]?.[0] !== "Ollama lokal" || !SUCHE.im_container);
    if (!kand.some((x) => x.ok) && !WAHL) WAHL = kand[0]?.url;
    if (kand.some((x) => x.ok) && !kand.find((x) => x.url === WAHL)?.ok) WAHL = kand.find((x) => x.ok).url;
    liste.replaceChildren(...kand.map((x) => { const [n, b] = namen[x.url] || ["GPU-Server", "im Netz"];
      return el("label", { class: "wahl" + (WAHL === x.url ? " an" : "") + (x.ok ? "" : " aus") },
        el("input", { type: "radio", name: "ollama", checked: WAHL === x.url, disabled: !x.ok, onchange: () => { WAHL = x.url; zeichneListe(); } }),
        el("span", { class: "t" }, el("b", {}, n), el("small", {}, b + " · ", el("span", { class: "mono" }, x.url))),
        el("span", { class: "rechts" }, x.ok ? el("span", { class: "tag ok" }, `Ollama ${x.version} · ${x.modelle.length} Modell${x.modelle.length === 1 ? "" : "e"}`) : el("span", { class: "tag nein" }, "nicht erreichbar"))); }),
      kand.some((x) => x.ok) ? "" : el("div", { class: "box warn" }, "Kein Ollama gefunden. Startest du mit Docker, prüfe, ob der Container läuft: ", el("code", {}, "docker compose ps"), ". Ohne Ollama kannst du trotzdem die Daten ansehen."));
  }
  if (SUCHE) zeichneListe(); else liste.replaceChildren(lade("suche Ollama …"));
  api("/api/einrichtung/suche").then((s) => { SUCHE = s; zeichneListe(); }).catch((e) => liste.replaceChildren(el("div", { class: "box fehler" }, e.message)));
  unten(k, { beiWeiter: async () => { if (WAHL && SUCHE?.kandidaten.find((x) => x.url === WAHL)?.ok) {
    await speichere({ ollama_url: WAHL, gpu_status_url: istServer(WAHL) ? GPU_URL : "" });
    E.erkannt = (await api("/api/einstellungen")).erkannt; } } });
}
const aktuell = () => SUCHE?.kandidaten.find((x) => x.url === E.ollama_url);

/* ---------- 3 Hardware ---------- */
const stufe = (v) => GROESSEN.filter((g) => g && g <= v + 0.3).pop() || 0;
/* Grafik laut Browser (WebGL) – funktioniert auch unter Windows/Mac, wo der Container keine Hardware sieht. Bleibt lokal. */
function browserGrafik() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl && gl.getExtension("WEBGL_debug_renderer_info");
    const roh = String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)) || "");
    if (!roh || /swiftshader|llvmpipe|software/i.test(roh)) return null;
    const m = roh.match(/ANGLE \(([^,]+),\s*(.+?)(?:\s*\(0x[0-9a-f]+\))?\s*(?:Direct3D|OpenGL|Vulkan|Metal|,|\)$)/i);
    const apple = roh.match(/Apple (M\d[\w ]*?)(?:,|\)|$)/);
    const name = apple ? "Apple " + apple[1].trim() : (m ? m[2] : roh).replace(/\((R|TM)\)/gi, "").replace(/\s*\(.*$/, "").replace(/\s+/g, " ").trim().slice(0, 60);
    const t = (m ? m[1] + " " + m[2] : roh).toLowerCase();
    const art = /nvidia|geforce|rtx|quadro/.test(t) ? "nvidia" : /apple|\bm\d/.test(t) ? "apple"
      : /intel/.test(t) ? (/arc\(?\s*a\d|arc b\d|a770|a750|a580|a380|b580|b570/.test(t) ? "intel-karte" : "intel-igpu")
      : /amd|radeon/.test(t) ? (/rx\s?\d|radeon pro|w\d{4}/.test(t) ? "amd-karte" : "amd-apu") : "andere";
    return { name, art };
  } catch { return null; }
}
const GRAFIK_ART = {
  "amd-apu": "die eingebaute Grafik des Prozessors (Speicher aus dem Arbeitsspeicher). Im Container nutzt Ollama sie nicht; mit Ollama direkt auf dem Rechner können manche neueren AMD-Chips sie nutzen.",
  "amd-karte": "eine AMD-Grafikkarte. Im Container nutzt Ollama sie nicht; Ollama direkt auf dem Rechner unterstützt viele Radeon-Karten.",
  "intel-igpu": "die eingebaute Grafik des Prozessors. Ollama nutzt sie meist nicht – die Modelle laufen dann auf dem Prozessor. Kleine Modelle (2–4 B) gehen trotzdem gut.",
  "intel-karte": "eine Intel-Grafikkarte mit eigenem Speicher. Im Container nutzt Ollama sie nicht; mit Ollama direkt auf dem Rechner je nach Version möglich.",
  "andere": "eine Grafik, die Ollama im Container nicht nutzt.",
};
/* Downloads laufen auf dem Server im Hintergrund – hier nur den Stand abfragen */
const DLW = { liste: [], hoerer: new Set() };
let dlwTimer = null;
function dlwPlanen(ms) { clearTimeout(dlwTimer); dlwTimer = setTimeout(dlwAktualisieren, ms); }
async function dlwAktualisieren() {
  try { DLW.liste = (await api("/api/downloads")).downloads; } catch {}
  DLW.hoerer.forEach((f) => f());
  dlwPlanen(DLW.liste.some((d) => d.status === "laeuft" || d.status === "wartet") ? 1000 : 5000);
}
function dlwText(d) {
  if (d.status === "wartet") return "wartet – höchstens zwei Downloads gleichzeitig";
  if (d.schritt && d.schritt.startsWith("Verbindung unterbrochen")) return d.schritt;
  if (!d.total) return "startet …";
  const rest = d.rest_s ? ` · noch ${d.rest_s >= 90 ? Math.round(d.rest_s / 60) + " min" : d.rest_s + " s"}` : "";
  return `${Math.round(d.anteil * 100)} % · ${zahl(d.completed / 1e9)} von ${zahl(d.total / 1e9)} GB` + (d.tempo ? ` · ${zahl(d.tempo / 1e6)} MB/s` : "") + rest;
}
dlwAktualisieren();

/* Anleitung mit Knöpfen: Ollama direkt auf dem Rechner installieren, verbinden, GPU testen */
function grafikHilfe(art) {
  const ua = navigator.userAgent, os = /Windows/i.test(ua) ? "win" : /Mac/i.test(ua) ? "mac" : "linux";
  const nurCpu = art === "intel-igpu";
  const download = { win: ["Ollama für Windows herunterladen", "https://ollama.com/download/windows"],
                     mac: ["Ollama für Mac herunterladen", "https://ollama.com/download/mac"] }[os];
  const nachInstall = { win: "Installer ausführen – Ollama startet danach von selbst (Symbol unten rechts in der Taskleiste).",
                        mac: "Ollama in den Programme-Ordner ziehen und einmal öffnen (Symbol oben in der Menüleiste).",
                        linux: "Damit der Container Ollama erreicht, muss es im Netz lauschen: OLLAMA_HOST=0.0.0.0 (bei systemd: systemctl edit ollama)." }[os];
  const ergebnis = el("div");
  const verbinde = el("button", { class: "knopf primaer klein", onclick: async () => {
    verbinde.disabled = true; ergebnis.replaceChildren(lade("suche Ollama auf diesem Rechner …"));
    const kandidaten = SUCHE?.im_container === false ? ["http://localhost:11434"] : ["http://host.docker.internal:11434", "http://localhost:11434"];
    let t = null;
    for (const url of kandidaten) { try { const r = await api("/api/einrichtung/ollama", { url }); if (r.ok) { t = r; break; } } catch {} }
    if (t) {
      await speichere({ ollama_url: t.url, gpu_status_url: "" });
      SUCHE = await api("/api/einrichtung/suche").catch(() => SUCHE);
      ergebnis.replaceChildren(el("div", { class: "box ok", style: "margin-top:8px" }, `Verbunden mit Ollama ${t.version} auf diesem Rechner · ${t.modelle.length} Modell${t.modelle.length === 1 ? "" : "e"} installiert.`),
        el("div", { class: "leer", style: "font-size:13.5px;margin-top:6px" }, "Das mitgelieferte Ollama im Container brauchst du jetzt nicht mehr. Optional abschalten: in der Datei ",
          el("code", {}, ".env"), " das # vor ", el("code", {}, "COMPOSE_FILE=compose.yml:compose.ohne-ollama.yml"), " entfernen, dann im Projektordner ", el("code", {}, "docker compose stop ollama"), "."));
    } else ergebnis.replaceChildren(el("div", { class: "box warn", style: "margin-top:8px" },
      "Noch nicht erreichbar. Ist Ollama installiert und gestartet? " + (os === "win" ? "Unter Windows: Symbol unten rechts in der Taskleiste." : os === "mac" ? "Auf dem Mac: Symbol oben in der Menüleiste." : "Unter Linux: läuft der Dienst und lauscht auf 0.0.0.0?") + " Dann nochmal klicken."));
    verbinde.disabled = false; } }, "Jetzt verbinden");
  const schritt = (nr, titel, ...inhalt) => el("div", { class: "hilfe-schritt" }, el("span", { class: "hilfe-nr" }, nr), el("div", {}, el("b", {}, titel), ...inhalt));
  return el("div", { class: "box hilfe", style: "margin-top:8px" },
    el("b", { style: "font-size:15px" }, nurCpu ? "So geht's am einfachsten – in zwei Schritten:" : "So nutzt du diese Grafik – in zwei Schritten:"),
    schritt(1, "Ollama auf diesem Rechner installieren",
      download ? el("div", { style: "margin-top:6px" }, el("a", { class: "knopf klein install", href: download[1], target: "_blank", rel: "noopener" }, download[0]))
               : befehl("curl -fsSL https://ollama.com/install.sh | sh"),
      el("div", { class: "leer", style: "font-size:13.5px;margin-top:4px" }, nachInstall)),
    schritt(2, "Mit der App verbinden", el("div", { style: "margin-top:6px" }, verbinde), ergebnis),
    el("div", { class: "leer", style: "font-size:13.5px;margin-top:10px" }, nurCpu
      ? "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Läuft es auf dem Prozessor, ist das normal: hier „keine – nur CPU“ lassen, die Vorschläge zeigen dann kleine Modelle (2–4 B)."
      : "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Wenn nicht, hier „keine – nur CPU“ wählen."));
}

function hardware(k) {
  const er = E.erkannt || {};
  let wahl = E.vram_gb ? stufe(E.vram_gb) : (er.vram_gb ? stufe(er.vram_gb) : 0);
  const name = el("input", { placeholder: "z. B. Laptop-GPU (nur für die Anzeige)", value: E.gpu_name || er.name || "", maxlength: 60 });
  k.append(el("h2", {}, "Deine Hardware"),
    el("p", { class: "unter" }, "Wie viel Grafikspeicher (VRAM) hat die Karte, auf der Ollama läuft? Danach richten sich die Modell-Vorschläge."));
  if (er.vram_gb) {
    const passt = E.vram_gb && stufe(E.vram_gb) === stufe(er.vram_gb);
    k.append(el("div", { class: "box ok zeile", style: "justify-content:space-between" },
      el("span", {}, "Erkannt: ", el("b", {}, (er.name || "Grafikkarte") + ` · ${er.geschaetzt ? "vermutlich " : ""}${zahl(er.vram_gb, 0)} GB Grafikspeicher`),
        passt || !E.vram_gb ? " – ist ausgewählt." + (er.geschaetzt ? " Stimmt das nicht, wähle unten." : "") : ""),
      passt || !E.vram_gb ? null : el("button", { class: "knopf klein", onclick: () => { wahl = stufe(er.vram_gb); name.value = er.name || ""; zeichne(); } }, "Übernehmen")));
  } else if (er.name) {
    k.append(el("div", { class: "box info" }, "Erkannt: ", el("b", {}, er.name), ". Wie viel Grafikspeicher sie hat, weiß ich nicht – wähle ihn bitte unten."));
  } else {
    const b = browserGrafik();   // Unter Windows/Mac sieht der Container keine Grafik – der Browser schon
    k.append(el("div", { class: "box info" }, b
      ? ["Im Container keine Grafikkarte sichtbar. Dein Browser läuft auf: ", el("b", {}, b.name), "."]
      : "Keine Grafikkarte gefunden. Mit Apple-Chip oder einer anderen Karte: wähle den Speicher unten, sonst „keine – nur CPU“."));
    if (b?.art === "nvidia") k.append(el("div", { class: "box warn", style: "margin-top:8px;font-size:14px" },
      "Das ist eine NVIDIA-Karte – die kann Ollama im Container nutzen: im Schritt „GPU-Test“ (bzw. Zahnrad → GPU-Test) den GPU-Modus einschalten."));
    else if (b && b.art !== "apple") k.append(grafikHilfe(b.art));
  }
  for (const x of er.weitere || []) k.append(el("div", { class: "box info", style: "margin-top:8px;font-size:14px" },
    er.vram_gb ? "Außerdem erkannt: " : "Erkannt: ", el("b", {}, x.name + (x.vram_gb ? ` · ${zahl(x.vram_gb, 0)} GB${x.art === "intel-karte" ? "" : " aus dem Arbeitsspeicher"}` : "")),
    " – " + GRAFIK_ART[x.art]));
  if (!er.vram_gb && (er.weitere || []).length) k.append(grafikHilfe(er.weitere[0].art));
  const raster = el("div", { class: "raster", style: "margin-top:14px" });
  const zeichne = () => raster.replaceChildren(...GROESSEN.map((gb) => el("label", { class: "wahl" + (wahl === gb ? " an" : "") },
    el("input", { type: "radio", name: "vram", checked: wahl === gb, hidden: true, onchange: () => { wahl = gb; zeichne(); } }),
    el("span", { class: "t" }, el("b", {}, gb ? gb + " GB" : "keine"), el("small", {}, gb ? (gb >= 48 ? "oder mehr" : "VRAM") : "nur CPU")))));
  zeichne();
  k.append(raster, el("label", { class: "feld" }, el("span", {}, "Anzeigename (optional)"), name),
    el("details", {}, el("summary", {}, "Wo finde ich das selbst?"),
      el("p", { style: "font-size:15px" }, "Linux/Windows mit NVIDIA: ", el("code", {}, "nvidia-smi"), " im Terminal, Spalte „Memory“. Windows: Task-Manager → Leistung → GPU → „Dedizierter GPU-Speicher“. Mac mit Apple-Chip: etwa zwei Drittel des Arbeitsspeichers.")));
  unten(k, { beiWeiter: () => speichere({ vram_gb: wahl || null, gpu_name: name.value.trim() }) });
}

/* ---------- 4 Modelle ---------- */
const maxGb = () => E.vram_gb ? Math.max(E.vram_gb - 1.5, 1.5) : 6;
// Hersteller-Logos wie in der App (über den eigenen Server von Hugging Face, zwischengespeichert); ohne Internet bleiben die Buchstaben
const FAMILIE_ORG = [[/qwen|qwq/i, "Qwen"], [/gemma|codegemma/i, "google"], [/llama/i, "meta-llama"], [/mistral|ministral|magistral|devstral|mixtral|codestral/i, "mistralai"],
  [/\bphi/i, "microsoft"], [/deepseek|\br1\b/i, "deepseek-ai"], [/granite/i, "ibm-granite"], [/lfm/i, "LiquidAI"], [/smollm/i, "HuggingFaceTB"], [/olmo/i, "allenai"],
  [/nemotron/i, "nvidia"], [/glm/i, "zai-org"], [/exaone/i, "LGAI-EXAONE"], [/falcon/i, "tiiuae"], [/gpt-oss/i, "openai"], [/hermes/i, "NousResearch"]];
const HF_ORG_NAME = { alibaba: "Qwen", google: "google", meta: "meta-llama", microsoft: "microsoft", mistral: "mistralai", ibm: "ibm-granite", deepseek: "deepseek-ai", nvidia: "nvidia" };
const logoOrg = (...texte) => {
  const t = texte.filter(Boolean).join(" ");
  for (const [re, org] of FAMILIE_ORG) if (re.test(t)) return org;
  const m = t.match(/(?:hf\.co\/)?([A-Za-z0-9][\w.-]*)\/[\w.-]+/); if (m) return m[1];
  return HF_ORG_NAME[(texte[texte.length - 1] || "").toLowerCase().split(/[ ·]/)[0]] || null;
};
const mitLogo = (span, org) => {
  if (!org) return span;
  span.append(el("img", { src: "/api/logo?org=" + encodeURIComponent(org), alt: "",
    onload: function () { this.classList.add("da"); span.classList.add("mit-logo"); }, onerror: function () { this.remove(); } }));
  return span;
};

function modelle(k) {
  const verbunden = aktuell()?.ok;
  k.append(el("h2", {}, "Modelle installieren"),
    el("p", { class: "unter" }, "Installiere die Modelle, die du vergleichen willst – oder überspringe den Schritt und mach das später."));
  if (!verbunden) { k.append(el("div", { class: "box warn" }, "Ollama ist nicht verbunden. Gehe zurück zu Schritt 2 oder überspringe diesen Schritt.")); unten(k, { weiter: "Überspringen" }); return; }
  const vram = E.vram_gb || 0, installiert = new Set(aktuell().modelle);
  let weiterKnopf;
  const merke = () => { SUCHE.kandidaten = SUCHE.kandidaten.map((x) => x.url === E.ollama_url ? { ...x, modelle: [...installiert] } : x); if (weiterKnopf) weiterKnopf.textContent = installiert.size ? "Weiter" : "Ohne Modelle weiter"; };
  const istDa = (r) => r.basis ? installiert.has(r.id) : [...installiert].some((t) => t.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase()));

  /* eine Karte wie im Modelle-Fenster der App: Basismodell (Ollama-Bibliothek) oder Hugging Face */
  const FARBEN = ["#2a78d6", "#eb6834", "#1baf7a", "#e09b00", "#e87ba4", "#6250d6", "#3b9fbf", "#9a6b2f"];
  const farbeVon = (t) => FARBEN[[...String(t)].reduce((a, c) => a + c.charCodeAt(0), 0) % FARBEN.length];
  const avatar = (text, f, org) => mitLogo(el("span", { class: "mw-av", style: `--farbe:${f}` }, (text || "?").replace(/[^A-Za-zÄÖÜ]/g, "").slice(0, 2).toUpperCase() || "KI"), org);
  const zeile = (r) => {
    const da = istDa(r), passt = r.passt !== false;
    const fuss = el("div", { class: "mw-fuss" });
    let fehler = null;
    const knopf = el("button", { class: "mw-los", onclick: async () => {
      knopf.disabled = true; fehler = null;
      try {
        let quant = r.quant;
        if (!r.basis && !quant) { const d = await api("/api/hf/dateien?repo=" + encodeURIComponent(r.id)); const f = d.dateien.find((x) => /^Q4_K_M$/i.test(x.quant)) || d.dateien.find((x) => /Q4/i.test(x.quant)) || d.dateien[d.dateien.length - 1]; if (!f) throw new Error("keine passende Datei"); quant = f.quant; }
        const j = r.basis ? await api("/api/einrichtung/pull", { modell: r.id, titel: r.titel }) : await api("/api/hf/laden", { repo: r.id, quant, titel: r.titel });
        DLW.liste = [j, ...DLW.liste.filter((x) => x.modell !== j.modell)]; dlwPlanen(400);
      } catch (e) { fehler = e.message; }
      knopf.disabled = false; aktualisiere();
    } }, "Installieren");
    const aktualisiere = () => {   // Stand vom Server – der Download läuft dort weiter, auch wenn der Assistent geschlossen wird
      const d = DLW.liste.find((x) => x.modell === r.id || (!r.basis && x.modell.toLowerCase().startsWith(`hf.co/${r.id}:`.toLowerCase())));
      if (d?.status === "fertig" && !istDa(r)) { installiert.add(d.modell); merke(); }
      if (istDa(r)) { fuss.replaceChildren(el("span", { class: "mw-da" }, "✓ installiert")); karte?.classList.add("da"); }
      else if (d && (d.status === "laeuft" || d.status === "wartet")) fuss.replaceChildren(el("div", { class: "mw-prozent" }, el("small", {}, dlwText(d)),
        el("div", { class: "fortschritt" + (d.status === "wartet" ? " wartet" : "") }, el("i", { style: `width:${Math.round(d.anteil * 100)}%` }))));
      else fuss.replaceChildren(...(fehler || d?.status === "fehler" ? [el("div", { class: "box fehler", style: "font-size:13px;padding:8px 10px;margin-bottom:6px" }, fehler || d.fehler)] : []), knopf);
    };
    let karte = null;
    const hoer = () => { if (!fuss.isConnected && fuss.dataset.gesehen) DLW.hoerer.delete(hoer); else { if (fuss.isConnected) fuss.dataset.gesehen = 1; aktualisiere(); } };
    DLW.hoerer.add(hoer); aktualisiere();
    karte = el("div", { class: "mw-karte" + (da ? " da" : "") },
      el("div", { class: "mw-kopf" }, avatar(r.hersteller || r.titel, farbeVon(r.id), logoOrg(r.id, r.titel, r.hersteller)),
        el("div", { class: "mw-name" }, el("b", {}, r.titel), el("small", {}, r.hersteller || r.id)),
        r.basis ? el("span", { class: "mw-marke" }, "Im Benchmark") : ""),
      el("div", { class: "mw-meta" }, ...(r.meta || []).map((m) => el("span", {}, m)),
        el("span", { class: "mw-ampel " + (passt ? "ok" : "warn") }, passt ? (vram ? "passt auf deine Karte" : "läuft auch ohne Grafikkarte") : (vram ? "zu groß – langsam" : "ohne Grafikkarte langsam"))),
      r.warum ? el("p", {}, r.warum) : "", fuss);
    return karte;
  };
  const BASIS_INFO = { "qwen3.5:2b": ["Alibaba", "Kleinstes Basismodell, liest Bilder."], "gemma4:e4b": ["Google", "Stark bei wenig Speicher, liest Bilder."],
    "qwen3.5:9b": ["Alibaba", "Mittelklasse, liest Bilder."], "qwen3:14b": ["Alibaba", "Größtes Basismodell, nur Text."] };
  const basis = E.modelle_basis.map((m) => ({ basis: true, id: m.tag, titel: m.name, hersteller: (BASIS_INFO[m.tag] || [])[0], warum: (BASIS_INFO[m.tag] || [])[1],
    meta: [`ab ${m.gb_ziel} GB`], passt: vram ? m.gb_ziel <= vram : m.gb_ziel <= 4 }));
  basis.sort((a, b) => (b.passt - a.passt));
  const liste = el("div", { class: "mw-inhalt" });
  const raster = (karten) => el("div", { class: "mw-raster" }, karten);
  let vorschlaege = null;
  const gruppe = (titel) => el("div", { class: "mw-abschnitt" }, el("b", {}, titel));
  const zeigeStart = () => liste.replaceChildren(gruppe("Die Basismodelle des Benchmarks"), raster(basis.map(zeile)), gruppe("Vorschläge von Hugging Face"),
    vorschlaege == null ? lade("lade Vorschläge …", false) : vorschlaege.length ? raster(vorschlaege.map(zeile)) : el("p", { class: "klein" }, "Keine Vorschläge, die auf deine Karte passen."));
  const q = el("input", { placeholder: "Hugging Face durchsuchen, z. B. llama, mistral, phi …", style: "flex:1;padding:10px 13px;border-radius:12px;border:1px solid var(--linie);background:#fff" });
  const suche = async () => {
    const wort = q.value.trim(); if (!wort) { zeigeStart(); return; }
    liste.replaceChildren(lade("suche auf Hugging Face …"));
    try { const j = await api("/api/hf/suche?q=" + encodeURIComponent(wort));
      const treffer = j.treffer.map((t) => { const [h, n] = t.id.split("/"); return { id: t.id, titel: (n || t.id).replace(/-GGUF$/i, "").replace(/[-_]/g, " "), hersteller: h,
        meta: [t.parameter, t.q4_gb && zahl(t.q4_gb) + " GB", t.vision && "liest Bilder"].filter(Boolean), passt: !t.knapp }; });
      liste.replaceChildren(gruppe(`Treffer für „${wort}“`), treffer.length ? raster(treffer.map(zeile)) : el("p", { class: "klein" }, "Keine passenden Modelle gefunden."),
        j.zu_gross ? el("p", { class: "klein" }, `${j.zu_gross} Treffer ausgeblendet: zu groß für ${zahl(maxGb())} GB.`) : null);
    } catch (e) { liste.replaceChildren(el("div", { class: "box fehler" }, e.message)); } };
  q.onkeydown = (ev) => { if (ev.key === "Enter") suche(); };
  q.oninput = () => { if (!q.value.trim()) zeigeStart(); };
  k.append(el("div", { class: "zeile hf-titel" }, el("span", { class: "hf", "aria-hidden": "true" }, "🤗"), q, el("button", { class: "knopf", onclick: suche }, "Suchen")),
    el("p", { class: "klein", style: "margin:6px 0 0" }, `Es erscheinen nur Modelle, die mit Kontext in ${zahl(maxGb())} GB passen (4-Bit-Version). Download einmalig, je Modell ca. 2–10 GB – läuft im Hintergrund weiter, auch wenn du den Assistenten schließt.`),
    liste);
  zeigeStart();
  if (E.modelle_verwalten) api("/api/hf/vorschlaege").then((v) => { vorschlaege = v.map((x) => ({ id: x.id, titel: (x.id.split("/")[1] || x.id).replace(/-GGUF$/i, "").replace(/[-_]/g, " "), hersteller: x.hersteller, warum: x.warum, quant: x.q4?.quant,
      meta: [x.parameter, x.q4?.gb && zahl(x.q4.gb) + " GB", x.vision && "liest Bilder"].filter(Boolean) })); if (!q.value.trim()) zeigeStart(); })
    .catch(() => { vorschlaege = []; if (!q.value.trim()) zeigeStart(); });
  else vorschlaege = [];
  weiterKnopf = unten(k);
  merke();
}

/* ---------- 5 Test ---------- */
let TEST = null;
function test(k) {
  k.append(el("h2", {}, "Test: läuft es auf der Grafikkarte?"),
    el("p", { class: "unter" }, "Ich lade das kleinste installierte Modell und frage Ollama, wie viel davon im Grafikspeicher liegt."));
  const verbunden = aktuell()?.ok, inst = (aktuell()?.modelle || []);
  const tag = E.modelle_basis.map((m) => m.tag).find((t) => inst.includes(t)) || inst[0];
  const erg = el("div");
  if (!verbunden || !tag) {
    const ziel = SCHRITTE.findIndex((x) => x.id === (verbunden ? "modelle" : "verbindung"));
    k.append(el("div", { class: "box warn zeile", style: "justify-content:space-between" },
      el("span", {}, verbunden ? "Für den Test brauchst du zuerst ein installiertes Modell." : "Ollama ist noch nicht verbunden."),
      el("button", { class: "knopf primaer klein", onclick: () => { if (EINST) history.replaceState(null, "", "#" + SCHRITTE[ziel].id); zeige(ziel); } }, verbunden ? "Zu den Modellen" : "Zur Verbindung")));
    unten(k, { weiter: "Überspringen" }); return;
  }
  const knopf = el("button", { class: "knopf primaer", onclick: async () => {
    knopf.disabled = true; erg.replaceChildren(lade(`lade ${tag} in den Speicher … (beim ersten Mal bis zu einer Minute)`));
    try { const t = await api("/api/einrichtung/gpu-test", { modell: tag }); TEST = t;
      const gpu = t.anteil_gpu >= 0.99, teil = t.anteil_gpu > 0 && !gpu;
      erg.replaceChildren(el("div", { class: "box " + (gpu ? "ok" : "warn") }, gpu ? `Läuft komplett auf der Grafikkarte: ${zahl(t.vram_gb)} GB im VRAM, geladen in ${zahl(t.sekunden)} s.`
        : teil ? `Läuft nur teilweise auf der Grafikkarte (${Math.round(t.anteil_gpu * 100)} %). Das Modell ist zu groß für den VRAM, der Rest läuft langsam auf der CPU.`
        : `Läuft auf der CPU (${zahl(t.gesamt_gb)} GB im Arbeitsspeicher). Das funktioniert, ist aber deutlich langsamer.`),
        gpu ? "" : gpuHilfe());
    } catch (e) { erg.replaceChildren(el("div", { class: "box fehler" }, e.message)); }
    knopf.disabled = false; knopf.textContent = "Test wiederholen";
  } }, "Test starten");
  k.append(el("div", { class: "zeile" }, knopf, el("span", { class: "leer mono" }, tag)), erg);
  unten(k);
}
function befehl(text) {
  const knopf = el("button", { class: "knopf klein", style: "position:absolute;top:8px;right:8px", onclick: async () => { await navigator.clipboard?.writeText(text); knopf.textContent = "kopiert"; setTimeout(() => knopf.textContent = "Kopieren", 1500); } }, "Kopieren");
  return el("div", { style: "position:relative" }, el("pre", {}, text), knopf);
}
function gpuHilfe() {
  const container = E.ollama_url === "http://ollama:11434", er = E.erkannt || {};
  if (!container) return el("div", { class: "box info" }, el("b", {}, "Ollama läuft außerhalb dieses Containers"),
    el("p", { style: "margin:6px 0 0" }, "Prüfe auf dem Rechner mit Ollama, ob die Grafikkarte erkannt wird (", el("code", {}, "ollama ps"), " zeigt „GPU“ oder „CPU“). Bei NVIDIA hilft meist ein aktueller Treiber."));
  if (er.hersteller !== "nvidia") return el("div", { class: "box info" }, el("b", {}, "Schneller mit Grafikkarte"),
    el("p", { style: "margin:6px 0 0" }, "Mac (Apple-Chip) oder AMD-Karte: Ollama direkt installieren (", el("a", { href: "https://ollama.com/download", target: "_blank", rel: "noopener" }, "ollama.com/download"), ") und in Schritt 2 „Ollama auf diesem Rechner“ wählen. Ohne Grafikkarte bleibt es bei der CPU – dafür sind die kleinen Modelle gedacht."));
  return el("div", { class: "box info" },
    el("b", {}, `So nutzt Ollama deine ${er.name || "NVIDIA-Karte"}`),
    el("p", { style: "margin:6px 0" }, "1. Einmalig das NVIDIA Container Toolkit installieren und bei Docker anmelden (Terminal):"),
    befehl("sudo pacman -S nvidia-container-toolkit      # Arch\n# Ubuntu/Debian/Fedora: siehe Link unten\nsudo nvidia-ctk runtime configure --runtime=docker\nsudo systemctl restart docker"),
    el("p", { style: "margin:4px 0 8px;font-size:14px" }, "Andere Systeme: ", el("a", { href: "https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html", target: "_blank", rel: "noopener" }, "Installationsanleitung von NVIDIA"), ". Windows: Docker Desktop mit WSL2 bringt es mit."),
    el("p", { style: "margin:6px 0" }, "2. Im Projektordner die GPU in der Datei ", el("code", {}, ".env"), " einschalten und neu starten:"),
    befehl("sed -i 's/^# COMPOSE_FILE=/COMPOSE_FILE=/' .env\ndocker compose up -d"),
    el("p", { style: "margin:4px 0 0;font-size:14px" }, "Ohne Terminal: ", el("code", {}, ".env"), " im Editor öffnen und das ", el("code", {}, "#"), " vor ", el("code", {}, "COMPOSE_FILE"), " löschen. Danach hier „Test wiederholen“."));
}

/* ---------- 6 Prüfer ---------- */
function pruefer(k) {
  k.append(el("h2", {}, "Prüfer (optional)"),
    el("p", { class: "unter" }, "Ein starkes Cloud-Modell beurteilt als Gutachter, wie gut die lokalen Modelle bewertet haben. Jede OpenAI-kompatible API funktioniert. Ohne Schlüssel bleiben die gespeicherten Prüfer-Ergebnisse sichtbar."));
  const VORLAGEN = { "OpenRouter": "https://openrouter.ai/api/v1/chat/completions", "OpenAI": "https://api.openai.com/v1/chat/completions", "Eigene Adresse": "" };
  const anbieter = el("select", {}, Object.keys(VORLAGEN).map((n) => el("option", { value: n, selected: VORLAGEN[n] === E.pruefer_url }, n)));
  if (!Object.values(VORLAGEN).includes(E.pruefer_url)) anbieter.value = "Eigene Adresse";
  const url = el("input", { value: E.pruefer_url }), modell = el("input", { value: E.pruefer_modell });
  const key = el("input", { type: "password", autocomplete: "off", placeholder: E.pruefer_key_gesetzt ? "gespeichert – leer lassen, um ihn zu behalten (gilt nur für diese Adresse)" : "sk-…" });
  anbieter.onchange = () => { if (VORLAGEN[anbieter.value]) url.value = VORLAGEN[anbieter.value]; if (anbieter.value === "OpenAI" && modell.value.includes("/")) modell.value = "gpt-4.1-mini"; };
  const erg = el("div");
  k.append(el("div", { class: "zeile" }, el("label", { class: "feld", style: "flex:0 0 190px" }, el("span", {}, "Anbieter"), anbieter), el("label", { class: "feld" }, el("span", {}, "Adresse"), url)),
    el("label", { class: "feld" }, el("span", {}, "Modell"), modell),
    E.pruefer_key_aus_umgebung ? el("div", { class: "box info" }, "Der Schlüssel kommt aus der Umgebung (PRUEFER_API_KEY in .env).")
      : el("label", { class: "feld" }, el("span", {}, "API-Schlüssel"), key),
    el("p", { class: "leer", style: "font-size:14px;margin:0" }, "Der Schlüssel bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben. Er gilt nur für diese Adresse – wechselst du sie, gib ihn neu ein. Für jede Prüfung gehen Aufgabe, Musterlösung und Antworten an diesen Anbieter (keine echten personenbezogenen Daten verwenden) und kosten dort meist Bruchteile eines Cents."),
    el("div", { class: "zeile", style: "margin-top:12px" },
      el("button", { class: "knopf", onclick: async () => { erg.replaceChildren(lade("teste Verbindung …"));
        try { await sichern(); const t = await api("/api/einrichtung/pruefer-test", {}); erg.replaceChildren(el("div", { class: "box ok" }, `Verbunden (${zahl(t.sekunden)} s). Antwort: „${t.antwort || "–"}“`)); }
        catch (e) { erg.replaceChildren(el("div", { class: "box fehler" }, e.message)); } } }, "Speichern & testen"),
      E.pruefer_key_gesetzt && !E.pruefer_key_aus_umgebung ? el("button", { class: "knopf", onclick: async () => { await speichere({ pruefer_key_loeschen: true }); zeige(SCHRITT); } }, "Schlüssel löschen") : null),
    erg);
  const sichern = () => speichere({ pruefer_url: url.value.trim(), pruefer_modell: modell.value.trim(), ...(key.value.trim() ? { pruefer_key: key.value.trim() } : {}) });
  unten(k, { beiWeiter: sichern });
}

/* ---------- Zurücksetzen (nur Einstellungen), doppelt bestätigt ---------- */
function zuruecksetzen(k) {
  k.append(el("h2", {}, "Alles zurücksetzen"),
    el("p", { class: "unter" }, "Setzt die App auf den Zustand nach der Installation zurück. Danach startet der Einrichtungsassistent von vorn."),
    el("div", { class: "reset-liste" },
      el("div", { class: "weg" }, el("b", {}, "Wird gelöscht"),
        el("ul", {}, el("li", {}, "alle Einstellungen (Verbindung, Hardware, Sicherheit, Werkzeuge)"), el("li", {}, "gespeicherte Schlüssel (Prüfer, Kaggle)"),
          el("li", {}, "alle eigenen Datensätze"), el("li", {}, "alle Ergebnisse und Läufe"))),
      el("div", { class: "bleibt" }, el("b", {}, "Bleibt erhalten"),
        el("ul", {}, el("li", {}, "die in Ollama installierten Modelle"), el("li", {}, "der mitgelieferte Demo-Datensatz")))));
  const bereich = el("div");
  const erster = el("button", { class: "knopf reset-knopf", onclick: () => {
    erster.hidden = true;
    const eingabe = el("input", { placeholder: "zurücksetzen", autocomplete: "off", spellcheck: false });
    const fehler = el("div");
    const los = el("button", { class: "knopf reset-endgueltig", disabled: true, onclick: async () => {
      los.disabled = true; fehler.replaceChildren(lade("setze zurück …"));
      try {
        await api("/api/einrichtung/zuruecksetzen", { bestaetigung: eingabe.value });
        Object.keys(localStorage).filter((x) => x.startsWith("mv-")).forEach((x) => localStorage.removeItem(x));
        if (EINGEBETTET) window.parent.postMessage({ art: "neustart" }, location.origin);
        else location.href = "/";
      } catch (e) { los.disabled = false; fehler.replaceChildren(el("div", { class: "box fehler", style: "margin-top:8px" }, e.message)); }
    } }, "Endgültig zurücksetzen");
    eingabe.oninput = () => { los.disabled = eingabe.value.trim().toLowerCase() !== "zurücksetzen"; };
    eingabe.onkeydown = (ev) => { if (ev.key === "Enter" && !los.disabled) los.click(); };
    bereich.replaceChildren(el("div", { class: "box fehler", style: "margin-top:14px" },
      el("b", {}, "Sicher? Das lässt sich nicht rückgängig machen."),
      el("div", { style: "margin:8px 0 6px" }, "Zur Bestätigung ", el("code", {}, "zurücksetzen"), " eintippen:"),
      el("div", { class: "zeile" }, el("label", { class: "feld", style: "flex:1" }, eingabe), los,
        el("button", { class: "knopf", onclick: () => zeige(SCHRITT) }, "Abbrechen")), fehler));
    eingabe.focus();
  } }, "Alles zurücksetzen …");
  k.append(el("div", { style: "margin-top:16px" }, erster), bereich);
}

/* ---------- Kaggle (nur Einstellungen) ---------- */
function kaggle(k) {
  k.append(el("h2", {}, "Kaggle (optional)"),
    el("p", { class: "unter" }, "Öffentliche Kaggle-Datensätze lädst du im Daten-Tab ohne Zugang. Nur für private Datensätze trägst du hier deinen API-Token ein."));
  const nutzer = el("input", { value: E.kaggle_nutzer || "", placeholder: "Kaggle-Benutzername", autocomplete: "off" });
  const key = el("input", { type: "password", autocomplete: "off", placeholder: E.kaggle_gesetzt ? "gespeichert – leer lassen, um ihn zu behalten" : "Key aus kaggle.json" });
  const datei = el("input", { type: "file", accept: ".json,application/json", style: "display:none", onchange: async () => {
    try { const j = JSON.parse(await datei.files[0].text()); if (j.username) nutzer.value = j.username; if (j.key) key.value = j.key; }
    catch { alert("Das ist keine gültige kaggle.json."); } } });
  k.append(
    el("div", { class: "box info" }, "Token erzeugen: kaggle.com → Settings → API → „Create New Token“. Die geladene kaggle.json kannst du direkt hier einlesen."),
    el("div", { class: "zeile", style: "margin:12px 0" }, el("button", { class: "knopf", onclick: () => datei.click() }, "kaggle.json einlesen"), datei),
    el("label", { class: "feld" }, el("span", {}, "Benutzername"), nutzer),
    el("label", { class: "feld" }, el("span", {}, "Key"), key),
    el("p", { class: "leer", style: "font-size:14px;margin:0" }, "Der Key bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben."),
    E.kaggle_gesetzt ? el("div", { class: "zeile", style: "margin-top:12px" }, el("button", { class: "knopf", onclick: async () => { await speichere({ kaggle_loeschen: true }); zeige(SCHRITT); } }, "Zugang löschen")) : "");
  unten(k, { beiWeiter: () => speichere({ kaggle_nutzer: nutzer.value.trim(), ...(key.value.trim() ? { kaggle_key: key.value.trim() } : {}) }) });
}

/* ---------- 7 Sicherheit ---------- */
function schalter(titel, wert, an, aus) {
  const cb = el("input", { type: "checkbox", checked: wert }), text = el("small"), zustand = el("span", { class: "zustand" });
  const neu = () => { text.textContent = cb.checked ? an : aus; zustand.textContent = cb.checked ? "AN" : "AUS"; zustand.className = "zustand " + (cb.checked ? "an" : "aus"); };
  cb.onchange = neu; neu();
  return { cb, el: el("label", { class: "schalter" }, el("span", { class: "text" }, el("b", {}, titel), text), cb, el("span", { class: "rechts-s" }, el("span", { class: "toggle" }), zustand)) };
}
function sicherheit(k) {
  k.append(el("h2", {}, "Sicherheit"),
    el("p", { class: "unter" }, "Die Oberfläche hat kein Login und ist nur auf diesem Rechner erreichbar. Mit diesen Schaltern legst du fest, was sie darf."));
  const s1 = schalter("Modelle über die Oberfläche verwalten", E.modelle_verwalten,
    "Hier im Assistenten (Schritt Modelle) kannst du Modelle von Hugging Face suchen und installieren.",
    "Modelle installierst du nur noch hier im Assistenten (Basismodelle) oder im Terminal mit „ollama pull“.");
  const s2 = schalter("Code in Antworten ausführen", E.eigener_code,
    "Code in Antworten wird im Modus „Mit Werkzeugen“ gestartet und getestet (höchstens 3 Sekunden, 512 MB, keine weiteren Prozesse). Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.",
    "Code wird nie gestartet – das Modell bewertet ihn nur. Empfohlen, vor allem bei Datensätzen aus fremder Quelle.");
  k.append(s1.el, s2.el,
    el("details", {}, el("summary", {}, "Von anderen Geräten im Netz zugreifen?"),
      el("p", { style: "font-size:15px" }, "Nur hinter einem Zugang mit Login (Reverse-Proxy oder VPN). Dann in ", el("code", {}, ".env"), " die Zeilen ", el("code", {}, "BIND=0.0.0.0"), " und ", el("code", {}, "ERLAUBTE_HOSTS"), " (mit dem Host-Namen) setzen und neu starten.")));
  unten(k, { beiWeiter: () => speichere({ modelle_verwalten: s1.cb.checked, eigener_code: s2.cb.checked }) });
}

/* ---------- 8 Fertig ---------- */
function fertig(k) {
  const o = aktuell(), ok = o?.ok, inst = o?.modelle || [], er = E.erkannt || {};
  const basis = E.modelle_basis.filter((m) => inst.includes(m.tag)).map((m) => m.name), extra = inst.filter((t) => !E.modelle_basis.some((m) => m.tag === t)).length;
  const zeile = (stand, titel, text) => el("div", { class: "status" }, el("i", { class: "p " + stand }), el("b", {}, titel), el("span", {}, text));
  const gpuText = TEST ? (TEST.anteil_gpu >= 0.99 ? "Modelle laufen auf der Grafikkarte" : TEST.anteil_gpu > 0 ? "Modelle laufen teilweise auf der CPU" : "Modelle laufen auf der CPU (langsam)") : "noch nicht getestet";
  k.append(el("h2", {}, ok ? "Alles bereit" : "Bereit – ohne Live-Funktionen"),
    el("p", { class: "unter" }, ok ? "So ist dein Modellvergleich eingerichtet:" : "Ollama ist nicht verbunden. Du kannst Daten ansehen; Benchmark und Chat brauchen Ollama."),
    el("div", { class: "status-liste" },
      zeile(ok ? "ok" : "warn", "Ollama", ok ? `verbunden · Version ${o.version}` : "nicht verbunden"),
      zeile(E.vram_gb ? "ok" : "", "Grafikkarte", (E.gpu_name || er.name || (E.vram_gb ? "Grafikkarte" : "keine")) + (E.vram_gb ? ` · ${zahl(E.vram_gb, 0)} GB` : "") + " · " + gpuText),
      zeile(inst.length ? "ok" : "warn", "Modelle", inst.length ? (basis.join(", ") || "") + (extra ? `${basis.length ? " + " : ""}${extra} weitere` : "") : "keine installiert"),
      zeile(E.pruefer_key_gesetzt ? "ok" : "", "Prüfer", E.pruefer_key_gesetzt ? `aktiv · ${E.pruefer_modell}` : "aus – gespeicherte Urteile bleiben sichtbar"),
      zeile("ok", "Sicherheit", `nur dieser Rechner · Modelle verwalten ${E.modelle_verwalten ? "an" : "aus"} · Code ausführen ${E.eigener_code ? "an" : "aus"}`)),
    el("div", { class: "abschnitt" }, "Als Nächstes"),
    el("div", { class: "weiter-karten" },
      karte(1, "Daten wählen", "Demo-Daten nutzen oder eigene Fragen laden – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank.", "Daten öffnen", "/#daten"),
      karte(2, "Modelle vergleichen", "Im Tab „Benchmark“ Modelle auswählen und starten – die Rangliste zeigt, welches am besten bewertet.", "Benchmark öffnen", "/#vergleich", !ok),
      karte(3, "Chatten und testen", "Einzelne Aufgaben bewerten lassen oder frei chatten, mehrere Modelle nebeneinander.", "Chat öffnen", "/#chat", !ok)),
    el("p", { class: "leer", style: "font-size:14px;margin:14px 0 0" }, "Alle Einstellungen öffnest du jederzeit über das Zahnrad oben rechts."));
  unten(k, { weiter: "Los geht's", beiWeiter: async () => { await speichere({ eingerichtet: true }); history.replaceState(null, "", "/einrichtung"); zurApp("/"); return false; } });
}
function karte(nr, titel, text, knopf, ziel, aus) {
  return el("div", {}, el("span", { class: "nr" }, nr), el("b", {}, titel), el("small", {}, text),
    el("button", { class: "knopf", disabled: aus, onclick: async () => { await speichere({ eingerichtet: true }); zurApp(ziel); } }, knopf));
}

/* In der App als Fenster eingebettet? Dann schließt „Zur App“/Esc das Fenster, statt die Seite zu wechseln */
const EINGEBETTET = window.parent !== window;
function zurApp(ziel = "/") {
  if (EINGEBETTET) window.parent.postMessage({ art: "einrichtung-fertig", ziel }, location.origin);
  else location.href = ziel;
}
if (EINGEBETTET) {
  document.body.classList.add("eingebettet");
  $("#zu-x").hidden = false; $("#zu-x").onclick = () => zurApp(null);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !document.querySelector("select:open")) zurApp(null); });
}
$("#karte").replaceChildren(lade("lese die Einstellungen …"));
// Ollama-Suche läuft parallel im Hintergrund (kann im Container ein paar Sekunden dauern) – die Seite wartet nicht darauf
const SUCHE_P = api("/api/einrichtung/suche").then((x) => { SUCHE = x; }).catch(() => { SUCHE = { kandidaten: [] }; });
api("/api/einstellungen").then(async (e) => { E = e; $("#zum-dashboard").hidden = !E.eingerichtet || EINGEBETTET;
  EINST = E.eingerichtet && location.hash !== "#assistent" && !/^#\d+$/.test(location.hash);
  if (EINST) { document.title = "Einstellungen · Modellvergleich"; $("#titel").textContent = "Einstellungen"; $("#rahmen").classList.add("einst"); }
  if (EINST) zeige(Math.max(1, SCHRITTE.findIndex((s) => s.id === location.hash.slice(1))));
  else zeige((parseInt(location.hash.slice(1)) || 1) - 1); })
  .catch((e) => $("#karte").replaceChildren(el("div", { class: "box fehler" }, "Server nicht erreichbar: " + e.message)));
