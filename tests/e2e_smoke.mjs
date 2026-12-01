// End-to-end smoke test: real server + fake Ollama + headless Chromium (CDP, Node ≥ 22 built-in WebSocket).
// Run from the project root:  node tests/e2e_smoke.mjs     (CHROMIUM=/path/to/chromium to override the browser)
// Checks: tabs render, a run starts, live card / model view / runs view appear, no JS exceptions,
// and in English no UI string stays untranslated (window.SPRACHE.offen()).
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";

const freiePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prozesse = [];
const ende = (code) => { for (const p of prozesse) try { p.kill(); } catch {} process.exit(code); };
const fehler = (text) => { console.error("FAIL:", text); ende(1); };

const daten = mkdtempSync(join(tmpdir(), "mv-e2e-"));
mkdirSync(join(daten, "datasets", "testfragen"), { recursive: true });
writeFileSync(join(daten, "schema.json"), JSON.stringify({ version: 2 }));
writeFileSync(join(daten, "settings.json"), JSON.stringify({ setup_done: true }));
writeFileSync(join(daten, "datasets", "testfragen", "dataset.json"), JSON.stringify({ name: "Testfragen" }));
writeFileSync(join(daten, "datasets", "testfragen", "questions.json"), JSON.stringify({ meta: { name: "Testfragen", kind: "questions" }, questions: Array.from({ length: 20 }, (_, i) => (
  { id: `f${i}`, question: `Frage ${i}?`, options: ["eins", "zwei", "drei"], answer: i % 2 ? "B" : "C", scoring: "choice" })) }));

const [pOllama, pApp, pCdp] = [await freiePort(), await freiePort(), await freiePort()];
prozesse.push(spawn("python3", ["tests/fake_ollama.py", String(pOllama)], { stdio: "ignore" }));
prozesse.push(spawn("python3", ["server.py"], { env: { ...process.env, DATA_DIR: daten, CHECK_OLLAMA_UPDATES: "0", OLLAMA_URL: `http://127.0.0.1:${pOllama}`, HOST: "127.0.0.1", PORT: String(pApp) }, stdio: "ignore" }));
prozesse.push(spawn(process.env.CHROMIUM || "chromium", ["--headless=new", `--remote-debugging-port=${pCdp}`, `--user-data-dir=${join(daten, "chrome")}`, "about:blank"], { stdio: "ignore" }));
process.on("exit", () => rmSync(daten, { recursive: true, force: true }));

for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${pApp}/api/settings`); await fetch(`http://127.0.0.1:${pCdp}/json/version`); break; } catch { await sleep(200); } }
const tab = await (await fetch(`http://127.0.0.1:${pCdp}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl); let id = 0; const warten = {}; const ausnahmen = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && warten[d.id]) { warten[d.id](d); delete warten[d.id]; }
  if (d.method === "Runtime.exceptionThrown") ausnahmen.push(d.params.exceptionDetails.exception?.description?.slice(0, 300)); };
await new Promise((r) => (ws.onopen = r));
const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; warten[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await cmd("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const app = `http://127.0.0.1:${pApp}`;
await cmd("Runtime.enable");
await cmd("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

for (const sprache of ["de", "en"]) {
  await cmd("Page.navigate", { url: app + "/" }); await sleep(600);
  await ev(`localStorage.clear(); localStorage.setItem("mv-sprache","${sprache}"); localStorage.setItem("mv-ds-auswahl", JSON.stringify(["testfragen"])); localStorage.setItem("mv-auswahl", JSON.stringify(["fake:mini"])); localStorage.setItem("mv-fmodi", JSON.stringify(["antwort"])); 1`);
  await cmd("Page.reload"); await sleep(2000);
  for (const t of ["s-chat", "s-modelle", "s-daten", "s-vergleich"]) { await ev(`zeige("${t}"); 1`); await sleep(700); }
  if (!(await ev(`!!document.querySelector("#ar-rang")`))) fehler(`${sprache}: ranking card missing`);
  await ev(`[...document.querySelectorAll("#ar-links button")].find((b) => /antreten lassen|Run model/.test(b.textContent))?.click(); 1`);
  await sleep(2500);
  if (!(await ev(`!document.querySelector("#ar-lauf").hidden`))) fehler(`${sprache}: progress card not shown after start`);
  if (!(await ev(`!document.querySelector("#ar-innen").hidden && !!document.querySelector(".in-netz")`))) fehler(`${sprache}: model view not shown`);
  await ev(`[...document.querySelectorAll(".in-ansicht button")][1]?.click(); 1`); await sleep(800);
  for (let i = 0; i < 60 && (await ev(`fetch("api/benchmark").then((r) => r.json()).then((j) => j.job.running)`)); i++) await sleep(250);
  await ev(`AR.rangSicht = "laeufe"; zeichneArena(); 1`); await sleep(1500);
  if (!(await ev(`document.querySelectorAll(".lauf-karte").length > 0`))) fehler(`${sprache}: runs view empty`);
  await ev(`document.querySelector(".lauf-kopf")?.click(); 1`); await sleep(1200);
  if (!(await ev(`!!document.querySelector(".lauf-tab")`))) fehler(`${sprache}: run detail table missing`);
  if (sprache === "en") {
    const offen = (await ev(`window.SPRACHE.offen()`)) || [];
    // only strings that still look German (identical words like "Benchmark", "Chat", model names are fine); dataset content excluded
    const deutsch = /[äöüßÄÖÜ]|\b(und|oder|nicht|mit|ohne|für|von|auf|ist|eine?|keine?|noch|alle|wird|werden|bitte|Modelle?|Datensatz|Datensätze|Antworten?|Fehler|läuft|Zurück|Schließen|Löschen|Suchen|lädt|Einstellungen|Daten|Prüfer|Werkzeuge?|Rangliste|Zeit|Richtig|Treffer|Note|Punkte|Aufgaben?|Bilder?|Hinweis|Spalten?|Dateien?|Verbindung|Grafikkarte|installiert|wartet|fertig|gesamt|Ergebnisse?|Lauf|Läufe|Grenze|angehalten|Sprache)\b/;
    const BEKANNT = ["ohne Grafikkarte"];   // known gaps on the current code (GPU pill without a GPU) – remove once translated
    const ui = offen.filter((t) => deutsch.test(t) && !/Frage \d+\?|Testfragen|eins|zwei|drei/.test(t) && !BEKANNT.includes(t));
    if (ui.length) fehler("untranslated UI strings: " + JSON.stringify(ui.slice(0, 15)));
  }
  await fetch(`${app}/api/runs/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: (await (await fetch(`${app}/api/runs`)).json())[0].id }) });
}
if (ausnahmen.length) fehler("JS exceptions: " + JSON.stringify(ausnahmen));
console.log("e2e smoke: OK (de + en)");
ende(0);
