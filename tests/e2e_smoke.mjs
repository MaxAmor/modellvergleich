// End-to-end smoke test: real server + fake Ollama + headless Chromium (CDP, Node ≥ 22 built-in WebSocket).
// Run from the project root:  node tests/e2e_smoke.mjs     (CHROMIUM=/path/to/chromium to override the browser)
// Checks: tabs render, a run starts, live card / model view / runs view appear, no JS exceptions,
// the one-time localStorage migration (old German keys → English keys),
// and in English no UI string stays untranslated (window.I18N.untranslated()).
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const processes = [];
const finish = (code) => { for (const p of processes) try { p.kill(); } catch {} process.exit(code); };
const fail = (text) => { console.error("FAIL:", text); finish(1); };

const dataDir = mkdtempSync(join(tmpdir(), "mv-e2e-"));
mkdirSync(join(dataDir, "datasets", "testfragen"), { recursive: true });
writeFileSync(join(dataDir, "schema.json"), JSON.stringify({ version: 2 }));
writeFileSync(join(dataDir, "settings.json"), JSON.stringify({ setup_done: true }));
writeFileSync(join(dataDir, "datasets", "testfragen", "dataset.json"), JSON.stringify({ name: "Testfragen" }));
writeFileSync(join(dataDir, "datasets", "testfragen", "questions.json"), JSON.stringify({ meta: { name: "Testfragen", kind: "questions" }, questions: Array.from({ length: 20 }, (_, i) => (
  { id: `f${i}`, question: `Frage ${i}?`, options: ["eins", "zwei", "drei"], answer: i % 2 ? "B" : "C", scoring: "choice" })) }));

// E2E_PORTS="ollama,app,cdp" pins the ports (e.g. on a shared machine); otherwise free ones are picked
const [ollamaPort, appPort, cdpPort] = process.env.E2E_PORTS ? process.env.E2E_PORTS.split(",").map(Number) : [await freePort(), await freePort(), await freePort()];
processes.push(spawn("python3", ["tests/fake_ollama.py", String(ollamaPort)], { stdio: "ignore" }));
processes.push(spawn("python3", ["server.py"], { env: { ...process.env, DATA_DIR: dataDir, CHECK_OLLAMA_UPDATES: "0", OLLAMA_URL: `http://127.0.0.1:${ollamaPort}`, HOST: "127.0.0.1", PORT: String(appPort) }, stdio: "ignore" }));
processes.push(spawn(process.env.CHROMIUM || "chromium", ["--headless=new", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${join(dataDir, "chrome")}`, "about:blank"], { stdio: "ignore" }));
process.on("exit", () => rmSync(dataDir, { recursive: true, force: true }));

for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${appPort}/api/settings`); await fetch(`http://127.0.0.1:${cdpPort}/json/version`); break; } catch { await sleep(200); } }
const tab = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl); let id = 0; const pending = {}; const exceptions = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending[d.id]) { pending[d.id](d); delete pending[d.id]; }
  if (d.method === "Runtime.exceptionThrown") exceptions.push(d.params.exceptionDetails.exception?.description?.slice(0, 300)); };
await new Promise((r) => (ws.onopen = r));
const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pending[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await cmd("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const app = `http://127.0.0.1:${appPort}`;
await cmd("Runtime.enable");
await cmd("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

for (const lang of ["de", "en"]) {
  await cmd("Page.navigate", { url: app + "/" }); await sleep(600);
  // German pass: store the OLD German keys – the page must migrate them; English pass: the new keys directly
  await ev(lang === "de"
    ? `localStorage.clear(); localStorage.setItem("mv-sprache","de"); localStorage.setItem("mv-ds-auswahl", JSON.stringify(["testfragen"])); localStorage.setItem("mv-auswahl", JSON.stringify(["fake:mini"])); localStorage.setItem("mv-fmodi", JSON.stringify(["antwort"])); localStorage.setItem("mv-rang-sicht", "gesamt"); 1`
    : `localStorage.clear(); localStorage.setItem("mv-language","en"); localStorage.setItem("mv-datasets", JSON.stringify(["testfragen"])); localStorage.setItem("mv-models", JSON.stringify(["fake:mini"])); localStorage.setItem("mv-question-modes", JSON.stringify(["direct"])); 1`);
  await cmd("Page.reload"); await sleep(2000);
  if (lang === "de") {
    const keys = await ev(`JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])))`);
    const stored = JSON.parse(keys || "{}");
    if (stored["mv-sprache"] || stored["mv-auswahl"] || stored["mv-fmodi"]) fail("old localStorage keys not removed: " + keys);
    if (stored["mv-language"] !== "de" || stored["mv-question-modes"] !== '["direct"]' || stored["mv-ranking-view"] !== "overall") fail("localStorage not migrated: " + keys);
  }
  for (const t of ["tab-chat", "tab-models", "tab-data", "tab-benchmark"]) { await ev(`showTab("${t}"); 1`); await sleep(700); }
  if (!(await ev(`!!document.querySelector("#bench-ranking")`))) fail(`${lang}: ranking card missing`);
  await ev(`[...document.querySelectorAll("#bench-side button")].find((b) => /antreten lassen|Run model/.test(b.textContent))?.click(); 1`);
  await sleep(2500);
  if (!(await ev(`!document.querySelector("#bench-progress").hidden`))) fail(`${lang}: progress card not shown after start`);
  if (!(await ev(`!document.querySelector("#bench-model-view").hidden && !!document.querySelector(".mv-net")`))) fail(`${lang}: model view not shown`);
  await ev(`[...document.querySelectorAll(".mv-view button")][1]?.click(); 1`); await sleep(800);
  for (let i = 0; i < 60 && (await ev(`fetch("api/benchmark").then((r) => r.json()).then((j) => j.job.running)`)); i++) await sleep(250);
  await ev(`bench.rankingView = "runs"; renderBenchmark(); 1`); await sleep(1500);
  if (!(await ev(`document.querySelectorAll(".run-card").length > 0`))) fail(`${lang}: runs view empty`);
  await ev(`document.querySelector(".run-header")?.click(); 1`); await sleep(1200);
  if (!(await ev(`!!document.querySelector(".run-tab")`))) fail(`${lang}: run detail table missing`);
  if (lang === "en") {
    const untranslated = (await ev(`window.I18N.untranslated()`)) || [];
    // only strings that still look German (identical words like "Benchmark", "Chat", model names are fine); dataset content excluded
    const looksGerman = /[äöüßÄÖÜ]|\b(und|oder|nicht|mit|ohne|für|von|auf|ist|eine?|keine?|noch|alle|wird|werden|bitte|Modelle?|Datensatz|Datensätze|Antworten?|Fehler|läuft|Zurück|Schließen|Löschen|Suchen|lädt|Einstellungen|Daten|Prüfer|Werkzeuge?|Rangliste|Zeit|Richtig|Treffer|Note|Punkte|Aufgaben?|Bilder?|Hinweis|Spalten?|Dateien?|Verbindung|Grafikkarte|installiert|wartet|fertig|gesamt|Ergebnisse?|Lauf|Läufe|Grenze|angehalten|Sprache)\b/;
    const uiStrings = untranslated.filter((t) => looksGerman.test(t) && !/Frage \d+\?|Testfragen|eins|zwei|drei/.test(t));
    if (uiStrings.length) fail("untranslated UI strings: " + JSON.stringify(uiStrings.slice(0, 15)));
  }
  await fetch(`${app}/api/runs/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: (await (await fetch(`${app}/api/runs`)).json())[0].id }) });
}
if (exceptions.length) fail("JS exceptions: " + JSON.stringify(exceptions));
console.log("e2e smoke: OK (de + en)");
finish(0);
