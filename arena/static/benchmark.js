"use strict";
// Benchmark tab: model/dataset/mode pickers, run settings, grader choice, progress card, rankings, run history, tools dialog.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Benchmark ---------- */
const bench = { selected: new Set(JSON.parse(localStorage.getItem("mv-models") || "[]")), gradingModes: new Set(["blind"]), timer: null, message: null,
  datasetIds: new Set(JSON.parse(localStorage.getItem("mv-datasets") || "[]")), overall: { key: "", data: {} },
  questionModes: new Set(JSON.parse(localStorage.getItem("mv-question-modes") || '["direct"]')), rankingMode: (() => { try { return localStorage.getItem("mv-ranking-mode") || "direct"; } catch { return "direct"; } })() };
/* settings for one run: token limit per answer. Higher = reasoning models are cut off less often,
   runs take longer and need more GPU memory (the context grows too). */
const LIMIT_CHOICES = { direct: [1024, 2048, 4096, 8192, 16384], reasoning: [4096, 8192, 16384, 32768] }, LIMIT_DEFAULTS = { direct: 4096, reasoning: 16384 };
bench.limits = (() => {   // snap stored values to the selectable ones (otherwise the picker shows something other than what is sent)
  let stored = {}; try { stored = JSON.parse(localStorage.getItem("mv-limits") || "{}") || {}; } catch {}
  const snap = (k, wanted) => LIMIT_CHOICES[k].reduce((a, b) => Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a);
  return Object.fromEntries(Object.keys(LIMIT_DEFAULTS).map((k) => [k, LIMIT_CHOICES[k].includes(+stored[k]) ? +stored[k] : snap(k, +stored[k] || LIMIT_DEFAULTS[k])]));
})();
/* sidebar tab "Erweitert": token limits, temperature, seed and system prompts of the next run – "Standard laden" restores everything */
const OPTIONS_KEY = "mv-run-options";
bench.options = (() => { try { const o = JSON.parse(localStorage.getItem(OPTIONS_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch { return {}; } })();
bench.optionDefaults = null;
function loadOptionDefaults() {
  if (bench.optionDefaults || bench.optionDefaultsLoading) return;
  bench.optionDefaultsLoading = true;
  api("api/benchmark/defaults").then((d) => { bench.optionDefaults = d; $("#bench-side")._html = null; if (state.tab === "tab-benchmark") renderBenchmark(); })
    .catch(() => {}).finally(() => { bench.optionDefaultsLoading = false; });
}
const saveOptions = () => { try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(bench.options)); } catch {} };
// what differs from the defaults (limits + options) – the number on the tab, and what is sent with the start
function changedSettings() {
  const d = bench.optionDefaults, o = bench.options, out = [];
  for (const k of Object.keys(LIMIT_DEFAULTS)) if (bench.limits[k] !== LIMIT_DEFAULTS[k]) out.push(k);
  if (d) {
    if (o.temperature != null && +o.temperature !== d.temperature) out.push("temperature");
    if (o.seed != null && +o.seed !== d.seed) out.push("seed");
    for (const k of Object.keys(d.prompts)) if (o.prompts?.[k] != null && o.prompts[k].trim() && o.prompts[k].trim() !== d.prompts[k]) out.push("prompt:" + k);
  }
  return out;
}
const optionsToSend = () => changedSettings().some((k) => !(k in LIMIT_DEFAULTS)) ? bench.options : undefined;   // limits go separately
function resetSettings() {
  bench.limits = { ...LIMIT_DEFAULTS }; bench.options = {};
  try { localStorage.removeItem("mv-limits"); localStorage.removeItem(OPTIONS_KEY); } catch {}
  $("#bench-side")._html = null; renderBenchmark();
}
const PROMPT_FIELDS = [["questions", "Fragen beantworten", "Modi Direkt, Mit Reasoning, Mit Werkzeugen bei Frage-Datensätzen"],
  ["grading_blind", "Bewerten ohne Musterlösung", "Modus „Nur Aufgabe“ bei Bewertungs-Datensätzen"],
  ["grading", "Bewerten mit Musterlösung", "Modus „Mit Musterlösung“ bei Bewertungs-Datensätzen"]];
function advancedSettings() {
  loadOptionDefaults();
  const d = bench.optionDefaults, o = bench.options, changed = changedSettings(), locked = !!state.benchmark?.job?.running;
  const limit = (k, caption, info) => el("label", { class: "run-settings-row" }, el("span", {}, el("b", {}, caption), el("small", {}, info)),
    el("select", { disabled: locked, onchange: (ev) => { bench.limits[k] = +ev.target.value; try { localStorage.setItem("mv-limits", JSON.stringify(bench.limits)); } catch {} renderBenchmark(); } },
      LIMIT_CHOICES[k].map((n) => el("option", { value: n, selected: bench.limits[k] === n }, n.toLocaleString(locale()) + " Token" + (n === LIMIT_DEFAULTS[k] ? " (Standard)" : "")))));
  const mark = (key) => changed.includes(key) ? el("span", { class: "run-settings-badge" }, "angepasst") : null;
  const number = (key, caption, info, attrs) => el("label", { class: "run-settings-row" }, el("span", {}, el("b", {}, caption, mark(key)), el("small", {}, info)),
    el("input", { type: "number", class: "adv-number", disabled: locked || !d, ...attrs, value: d ? String(o[key] ?? d[key]) : "",
      onchange: (ev) => { const v = ev.target.value === "" ? null : +ev.target.value; if (v == null || Number.isNaN(v)) delete o[key]; else o[key] = v; saveOptions(); renderBenchmark(); } }));
  const prompt = ([key, caption, info]) => {
    const value = o.prompts?.[key] ?? d?.prompts[key] ?? "";
    return el("div", { class: "adv-prompt" }, el("div", { class: "adv-prompt-head" }, el("b", {}, caption), mark("prompt:" + key),
        changed.includes("prompt:" + key) ? el("button", { class: "cs-link", onclick: () => { delete o.prompts[key]; saveOptions(); $("#bench-side")._html = null; renderBenchmark(); } }, "Standard") : null),
      el("small", {}, info),
      el("textarea", { rows: 5, disabled: locked || !d, maxlength: 4000, spellcheck: "false", "aria-label": "System-Prompt: " + caption,
        onchange: (ev) => { (o.prompts ||= {})[key] = ev.target.value; saveOptions(); renderBenchmark(); } }, value));
  };
  return el("div", { class: "adv" },
    el("div", { class: "pick-header" }, el("span", { class: "label", style: "margin:0" }, "Erweitert"),
      el("span", { class: "pick-all" }, el("button", { disabled: locked || !changed.length, title: "Alle Einstellungen auf dieser Seite auf die Voreinstellung zurücksetzen", onclick: resetSettings }, "Standard laden"))),
    el("p", { class: "small adv-note" }, "Gilt nur für den nächsten Lauf. Schon gerechnete Antworten werden nicht neu gerechnet – für einen fairen Vergleich mit geänderten Einstellungen im Reiter „Lauf“ „Komplett neu rechnen“ wählen."),
    el("div", { class: "adv-sec" }, el("h4", {}, "Token-Grenzen"),
      limit("direct", "Direkt", "pro Antwort ohne Reasoning – Modelle, die immer nachdenken, brauchen mehr"),
      limit("reasoning", "Reasoning", "Gedanken + Antwort im Modus „Mit Reasoning“"),
      el("p", { class: "small" }, "Höher: seltener abgeschnitten, länger und mehr Grafikspeicher. Wird die Grenze erhöht, rechnet der nächste Lauf nur die abgeschnittenen Antworten neu.")),
    el("div", { class: "adv-sec" }, el("h4", {}, "Sampling"),
      number("temperature", "Temperatur", "0 = immer dieselbe, wahrscheinlichste Antwort (Standard für Vergleiche)", { min: 0, max: 2, step: 0.1 }),
      number("seed", "Seed", "Zufallszahl für Ollama – gleicher Seed, gleiche Antwort", { min: 0, step: 1 })),
    el("div", { class: "adv-sec" }, el("h4", {}, "System-Prompts"), d ? PROMPT_FIELDS.map(prompt) : loadingHint("lädt …", false)),
    locked ? el("p", { class: "small" }, "Während ein Benchmark läuft, ist das gesperrt.") : null);
}

/* free answers: with or without the grader AI? Visible before the start, with the real status (key, limit, remaining credit at OpenRouter) */
bench.useGrader = (() => { try { return localStorage.getItem("mv-grader") !== "off"; } catch { return true; } })();
bench.graderStatus = null; bench.graderStatusAt = 0;
function loadGraderStatus(fresh) {
  if (!fresh && bench.graderStatus && Date.now() - bench.graderStatusAt < 30000) return;
  bench.graderStatusAt = Date.now();
  api("api/grader/status" + (fresh ? "?fresh=1" : "")).then((d) => { const updated = JSON.stringify(d) !== JSON.stringify(bench.graderStatus); bench.graderStatus = d; if (updated && state.tab === "tab-benchmark") { $("#bench-side")._html = null; renderBenchmark(); } }).catch(() => {});
}
const graderUsable = () => !!(bench.graderStatus?.key_set && !bench.graderStatus?.locked_reason);
// badge on datasets with free answers: they need the grader (yellow when it is not available right now)
const needsGrader = (d) => isQuestionDataset(d) && (d.scorings || []).includes("free");
function graderBadge(d) {
  if (!needsGrader(d)) return null;
  loadGraderStatus(false);
  const ok = graderUsable(), n = d.free_answers;
  const reason = !bench.graderStatus ? "" : !bench.graderStatus.key_set ? "Kein Prüfer-Schlüssel hinterlegt." : bench.graderStatus.locked_reason || "";
  return el("span", { class: "pick-state grader-badge" + (bench.graderStatus && !ok ? " warn" : ""),
    title: (n ? `${n} von ${d.tasks} Fragen haben eine freie Antwort` : "Der Datensatz hat Fragen mit freier Antwort") +
      " – sicher bewerten kann sie nur die Prüfer-KI. " + (bench.graderStatus && !ok ? "Gerade nicht verfügbar, ohne Prüfer wird nur geschätzt. " + reason : "") },
    bench.graderStatus && !ok ? "braucht Prüfer" : "Prüfer");
}
const graderOn = () => bench.useGrader && graderUsable();
function graderChoice(withFreeAnswers) {
  loadGraderStatus(false);
  const st = bench.graderStatus, usable = graderUsable(), on = graderOn();
  const g = st?.credit, money = (x) => "$" + formatNumber(x, 2);
  const info = !st ? "prüfe den Prüfer …"
    : !st.key_set ? "Kein Schlüssel hinterlegt (Zahnrad → Prüfer)."
    : st.locked_reason ? st.locked_reason
    : [el("span", { translate: "no" }, `${st.model} · ${st.provider}`),
       g?.limit != null && g?.remaining != null ? el("span", {}, `noch ${money(g.remaining)} von ${money(g.limit)}`) : g?.used != null ? el("span", {}, `bisher ${money(g.used)} verbraucht`) : null];
  const choice = (value, caption, text, disabled) => el("button", { class: "grader-choice-option" + ((value ? on : !on) ? " on" : ""), disabled, "aria-pressed": String(value ? on : !on),
    onclick: () => { bench.useGrader = value; try { localStorage.setItem("mv-grader", value ? "on" : "off"); } catch {} renderBenchmark(); } },
    el("span", { class: "grader-choice-dot" }), el("span", {}, el("b", {}, caption), el("small", {}, text)));
  return el("div", { class: "grader-choice" + (st && !usable ? " warn" : "") },
    el("div", { class: "grader-choice-header" }, el("b", {}, "Freie Antworten bewerten"),
      el("small", {}, `${withFreeAnswers.map((d) => d.name).join(", ")} ${withFreeAnswers.length === 1 ? "hat" : "haben"} Fragen ohne feste Antwortform.`)),
    choice(true, "Mit Prüfer-KI", "Ein Cloud-Modell vergleicht jede Antwort mit der Soll-Lösung – genau, kostet beim Anbieter.", !usable),
    choice(false, "Ohne Prüfer", "Nur geschätzt über Wortüberlappung mit der Soll-Lösung – kostenlos, bei Rechenwegen ungenau.", false),
    el("div", { class: "grader-choice-info" + (st && !usable ? " error" : "") }, info,
      st?.key_set ? el("button", { class: "cs-link", onclick: () => loadGraderStatus(true) }, "neu prüfen") : null));
}

/* sidebar tab: models, datasets or run settings */
bench.sideTab = (() => { try { const v = localStorage.getItem("mv-side-tab"); return ["models", "datasets", "run", "advanced"].includes(v) ? v : "models"; } catch { return "models"; } })();
/* ranking: everything together ("overall") or each run on its own ("runs") */
bench.rankingView = (() => { try { return localStorage.getItem("mv-ranking-view") === "runs" ? "runs" : "overall"; } catch { return "overall"; } })();
bench.runs = null; bench.runsLoadedAt = 0; bench.openRuns = new Set(); bench.runDetails = {};
function viewToggle() {
  return el("span", { class: "ranking-view", role: "group", "aria-label": "Ansicht der Ergebnisse" }, [["overall", "Gesamt", "Alle Ergebnisse je Modell und Datensatz zusammen"], ["runs", "Läufe", "Jeder Durchlauf für sich – mit seinen Einstellungen"]].map(([k, t, tip]) =>
    el("button", { class: bench.rankingView === k ? "on" : "", title: tip, "aria-pressed": String(bench.rankingView === k),
      onclick: () => { bench.rankingView = k; try { localStorage.setItem("mv-ranking-view", k); } catch {} $("#bench-ranking")._html = null; renderBenchmark(); } }, t)));
}
const RUN_STATUS = { running: ["läuft", "run-running"], finished: ["fertig", "run-finished"], stopped: ["angehalten", "run-stopped"], failed: ["Fehler", "run-failed"] };
const dateTime = (iso) => { try { return new Date(iso).toLocaleString(locale(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };
const durationText = (s) => s == null ? "" : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`;
async function renderRuns() {
  const box = $("#bench-ranking"), job = state.benchmark?.job || {};
  const header = el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" }, viewToggle(), el("h2", { style: "margin:0;font-size:20px" }, "Läufe"),
    el("span", { class: "small" }, "jeder Durchlauf für sich – nur seine eigenen Antworten"));
  if (!bench.runs || Date.now() - bench.runsLoadedAt > (job.running ? 4000 : 20000)) {
    bench.runsLoadedAt = Date.now();
    try { bench.runs = await api("api/runs"); } catch { bench.runs = bench.runs || []; }
    for (const id of bench.openRuns) if (job.running && job.run_id === id) delete bench.runDetails[id];   // fetch the running run fresh
  }
  const list = bench.runs || [];
  if (!list.length) { replaceIfChanged(box, header, el("div", { class: "empty-state" }, el("b", {}, "Noch keine Läufe"), "Ab jetzt wird jeder gestartete Benchmark hier mit seinen Einstellungen festgehalten.")); return; }
  const cards = list.slice(0, 40).map((l, index) => {
    const [statusText, cls] = RUN_STATUS[l.outcome || "stopped"] || [l.outcome, ""];
    const isOpen = bench.openRuns.has(l.id), duration = ((l.ended_at ? new Date(l.ended_at) : Date.now()) - new Date(l.started_at)) / 1000;
    const newAnswers = Math.max(0, (l.done || 0) - (l.done_before || 0)), modelCount = (l.models || []).length;
    const ranking = runRanking(l), first = ranking?.[0];
    const settingLabels = [
      ...(l.datasets || []).map((d) => (state.datasets.find((x) => x.id === d) || {}).name || d),
      ...(l.modes || []).map((k) => MODES[k]?.name || k),
      l.limits ? `Grenze ${formatTokens(l.limits.direct)} / ${formatTokens(l.limits.reasoning)}` : null,
      l.use_grader === false ? "ohne Prüfer" : null, l.recompute ? "komplett neu" : null,
      l.options ? [l.options.temperature != null ? `Temperatur ${formatNumber(l.options.temperature)}` : null, l.options.seed != null ? `Seed ${l.options.seed}` : null,
        l.options.prompts ? "eigener System-Prompt" : null] : null].flat().filter(Boolean);
    return el("div", { class: "run-card " + cls + (isOpen ? " open" : "") },
      el("button", { class: "run-header", "aria-expanded": String(isOpen), onclick: () => { isOpen ? bench.openRuns.delete(l.id) : bench.openRuns.add(l.id); $("#bench-ranking")._html = null; renderRuns(); } },
        el("span", { class: "run-arrow" }, "›"),
        el("span", { class: "run-time" }, el("b", {}, dateTime(l.started_at)), el("small", {}, timeAgo(l.started_at))),
        el("span", { class: "run-status " + cls }, statusText),
        first ? el("span", { class: "run-winner", title: "Bestes Modell dieses Laufs (Ø über die Datensätze)" }, el("small", {}, "vorne"), modelAvatar(first.tag, "ranking-av"), el("b", {}, modelName(first.tag)), el("span", {}, formatPercent(first.average)))
          : el("span", { class: "run-av" }, (l.models || []).slice(0, 8).map((t) => modelAvatar(t, "ranking-av"))),
        el("span", { class: "run-numbers" },
          el("span", {}, el("b", {}, String(modelCount)), modelCount === 1 ? " Modell" : " Modelle"),
          el("span", {}, el("b", {}, newAnswers.toLocaleString(locale())), " Antworten"),
          runTokens(l, ranking) != null ? el("span", { title: "In diesem Lauf erzeugte Token" }, el("b", {}, formatTokens(runTokens(l, ranking))), " Token") : null,
          l.reconstructed ? null : el("span", {}, el("b", {}, durationText(duration))))),
      el("button", { class: "remove run-remove", html: ic("trash"), disabled: !!job.running,
        title: job.running ? "Während ein Benchmark läuft, werden keine Läufe gelöscht" : "Lauf löschen – seine Antworten verschwinden auch aus der Gesamt-Rangliste",
        onclick: async (ev) => {
          ev.stopPropagation();
          if (await deleteRunAnswers(`Lauf vom ${dateTime(l.started_at)} löschen? Seine ${newAnswers.toLocaleString(locale())} Antworten werden aus allen Ergebnissen entfernt – auch aus der Gesamt-Rangliste. Das lässt sich nicht rückgängig machen.`, { id: l.id })) bench.openRuns.delete(l.id); } }),
      el("div", { class: "run-params" }, l.reconstructed ? el("span", { class: "rebuilt", title: "Aus der Zeit vor der Lauf-Historie: alle älteren Antworten, deren Ergebnisdatei an diesem Tag begonnen wurde. Hat ein Modell später in derselben Datei weitergerechnet, steht das ebenfalls hier." }, "rekonstruiert") : null,
        settingLabels.map((t) => el("span", {}, t))),
      isOpen ? runTable(l) : null, l.error ? el("div", { class: "box error", style: "margin-top:8px" }, l.error) : null);
  });
  const sum = list.reduce((a, l) => a + (runTokens(l, bench.runDetails[l.id] ? runRanking(l) : null) || 0), 0);
  if (sum) header.append(el("span", { class: "small tok-total", title: "Von allen Läufen zusammen erzeugte Token" }, `insgesamt ${formatTokens(sum)} Token erzeugt`));
  replaceIfChanged(box, header, el("div", { class: "run-list" }, cards));
}
// delete a whole run or one model's answers from it (after asking), then refresh; false if cancelled
async function deleteRunAnswers(question, body) {
  if (!await ask(question, { title: "Antworten löschen?", okText: "Löschen", danger: true })) return false;
  try { const r = await api("api/runs/delete", body); toast(`${(r.deleted || 0).toLocaleString(locale())} Antworten gelöscht`); } catch (e) { toast(e.message); }
  await afterResultsDeleted();
  return true;
}
// after deleting results: drop cached runs/rankings and reload
async function afterResultsDeleted() {
  bench.runs = null; bench.runDetails = {}; bench.overall.key = ""; $("#bench-ranking")._html = null;
  await loadDatasets(); renderBenchmark();
}
// tokens generated by a run: from its stored answers, otherwise the run's counter
const runTokens = (l, ranking) => ranking ? ranking.reduce((a, r) => a + (r.tokens || 0), 0) || null : (l.tokens || null);
const timeAgo = (iso) => {
  try { const s = (new Date(iso) - Date.now()) / 1000, f = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
    const a = Math.abs(s); return a < 3600 ? f.format(Math.round(s / 60), "minute") : a < 86400 ? f.format(Math.round(s / 3600), "hour") : f.format(Math.round(s / 86400), "day"); } catch { return ""; }
};
// fetch the results of a run (cached; the running one is refetched regularly)
function runData(l) {
  const d = bench.runDetails[l.id];
  if (d === undefined) { bench.runDetails[l.id] = null; api("api/runs/detail?id=" + encodeURIComponent(l.id)).then((x) => { bench.runDetails[l.id] = x; $("#bench-ranking")._html = null; if (bench.rankingView === "runs") renderRuns(); }).catch(() => {}); }
  return d || null;
}
// ranking of a run: per model and mode the accuracy per dataset, average over datasets, tokens and speed
function runRanking(l) {
  const d = runData(l); if (!d) return null;
  const datasetList = d.datasets.filter((x) => x.rows.length), rows = {};
  for (const x of datasetList) for (const z of x.rows) for (const [k, v] of Object.entries(z.modes)) {
    const r = rows[z.model + "|" + k] ||= { tag: z.model, mode: k, perDataset: {}, n: 0, tokens: 0, time: 0, truncated: 0, estimated: 0, thinking: null };
    const g = v.summary; r.perDataset[x.dataset] = g.accuracy; r.n += g.count || 0; r.tokens += g.tokens_out || 0; r.time += g.tok_s && g.tokens_out ? g.tokens_out / g.tok_s : 0;
    r.truncated += g.truncated || 0; r.estimated += g.estimated || 0;
    if (g.thinking_share != null && (k === "direct" || k === "blind")) r.thinking = { thinkingShare: g.thinking_share, thinkingPerAnswer: g.thinking_tokens_per_answer, thinkingCounted: g.thinking_counted };
  }
  return Object.values(rows).map((r) => { const w = Object.values(r.perDataset).filter((t) => t != null); return { ...r, datasetList, average: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null, tokensPerSecond: r.time ? r.tokens / r.time : null }; })
    .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
}
// delete one model's answers from a run (the run stays with the other models)
function modelDeleteButton(l, r) {
  const blocked = !!state.benchmark?.job?.running;
  return el("button", { class: "remove model-remove", html: ic("x"), disabled: blocked, "aria-label": "Antworten dieses Modells aus diesem Lauf löschen",
    title: blocked ? "Während ein Benchmark läuft, werden keine Läufe gelöscht" : "Antworten dieses Modells aus diesem Lauf löschen",
    onclick: async () => {
      deleteRunAnswers(`Antworten von ${modelName(r.tag)} aus dem Lauf vom ${dateTime(l.started_at)} löschen? Sie verschwinden auch aus der Gesamt-Rangliste. Das lässt sich nicht rückgängig machen.`, { id: l.id, model: r.tag }); } });
}
function runTable(l) {
  const ranking = runRanking(l);
  if (!ranking) return el("div", { class: "run-content" }, loadingHint("lädt Ergebnisse …", false));
  if (!ranking.length) return el("div", { class: "run-content" }, el("p", { class: "small" }, "In diesem Lauf wurden keine neuen Antworten gespeichert (alles war schon gerechnet oder er wurde sofort angehalten)."));
  const datasetList = ranking[0].datasetList, multipleModes = new Set(ranking.map((r) => r.mode)).size > 1, maxAccuracy = Math.max(...ranking.map((r) => r.average || 0), 0.01);
  const datasetName = (id) => { const n = (state.datasets.find((y) => y.id === id) || {}).name || id; return n.length > 20 ? n.slice(0, 19) + "…" : n; };
  return el("div", { class: "run-content" }, el("div", { class: "ranking-scroll" }, el("table", { class: "ranking run-tab" },
    el("tr", {}, el("th", {}, "#"), el("th", {}, "Modell"), el("th", {}, datasetList.length > 1 ? "Ø" : "Richtig"), ...(datasetList.length > 1 ? datasetList.map((x) => el("th", { title: x.dataset }, datasetName(x.dataset))) : []),
      el("th", {}, "Antworten"), el("th", {}, "Token"), el("th", {}, "Tok/s"), el("th", { class: "remove-cell" }, "")),
    ranking.map((r, i) => el("tr", {}, el("td", {}, String(i + 1)),
      el("td", {}, el("span", { class: "nm" }, el("span", { class: "nm-header" }, modelAvatar(r.tag, "ranking-av"), el("b", {}, modelName(r.tag))), multipleModes ? el("span", { class: "run-chip mode" }, MODES[r.mode]?.name || r.mode) : null,
        truncatedBadge(r.truncated), r.estimated ? el("span", { class: "badge", title: `${r.estimated} freie Antworten ohne Prüfer nur geschätzt` }, "teils geschätzt") : null, r.thinking ? thinksBadge(r.thinking, "direct") : null)),
      el("td", {}, el("span", { class: "bar" }, el("i", { style: `width:${Math.round((r.average || 0) / maxAccuracy * 90)}px` }), el("b", {}, formatPercent(r.average)))),
      ...(datasetList.length > 1 ? datasetList.map((x) => el("td", {}, r.perDataset[x.dataset] == null ? "–" : formatPercent(r.perDataset[x.dataset]))) : []),
      el("td", {}, r.n.toLocaleString(locale())), el("td", {}, formatTokens(r.tokens || null)), el("td", {}, r.tokensPerSecond == null ? "–" : formatNumber(r.tokensPerSecond, 0)), el("td", { class: "remove-cell" }, modelDeleteButton(l, r)))))));
}

/* rankings always compare one mode: direct, reasoning etc. are never mixed
   (otherwise models that were also run with reasoning would get a different average) */
const RANKING_GROUPS = { direct: { name: "Direkt", modes: ["direct", "blind"] }, reasoning: { name: "Mit Reasoning", modes: ["reasoning"] },
  with_tools: { name: "Mit Werkzeugen", modes: ["tools", "with_tools"] }, with_solution: { name: "Mit Musterlösung", modes: ["with_solution"] }, with_image: { name: "Mit Bild", modes: ["with_image"] } };
// available modes (from all results) → chosen group and its modes + toggle
// withBest (overall ranking only): "Bester Modus" = per model and dataset its best mode – shown when there are at least two modes
const BEST_GROUP = { name: "Bester Modus", best: true };
function rankingGroup(allModes, withBest = false) {
  const available = Object.keys(RANKING_GROUPS).filter((g) => g !== "best" && RANKING_GROUPS[g].modes.some((m) => allModes.has(m)));
  if (withBest && available.length > 1) {
    available.unshift("best");
    RANKING_GROUPS.best = { ...BEST_GROUP, modes: available.slice(1).flatMap((k) => RANKING_GROUPS[k].modes) };
  }
  const g = available.includes(bench.rankingMode) ? bench.rankingMode : available.find((k) => k !== "best") || "direct";
  const toggle = available.length > 1 ? el("span", { class: "ranking-mode", role: "group", "aria-label": "Modus der Rangliste" }, available.map((k) => el("button", {
    class: "chip" + (k === g ? " on" : ""), "aria-pressed": String(k === g), title: k === "best" ? "Je Modell und Datensatz der Modus mit der höchsten Trefferquote" : "Rangliste für diesen Modus", onclick: () => { bench.rankingMode = k; try { localStorage.setItem("mv-ranking-mode", k); } catch {} renderBenchmark(); } }, RANKING_GROUPS[k].name))) : null;
  return { g, modes: RANKING_GROUPS[g].modes, best: !!RANKING_GROUPS[g].best, toggle };
}
const missingBadge = (g) => el("span", { class: "badge partial", title: `In diesem Datensatz nicht im Modus „${RANKING_GROUPS[g].name}“ gerechnet` }, "nicht gerechnet");
/* profiles of the installed models (size, capabilities) for the picker */
const MODEL_INFO = {}; let modelInfoLoading = false;
function loadModelInfo(installedList) {
  if (modelInfoLoading || installedList.every((t) => MODEL_INFO[t])) return;
  modelInfoLoading = true;
  api("api/models").then((j) => { j.models.forEach((m) => MODEL_INFO[m.tag] = m); if (state.tab === "tab-benchmark") renderBenchmark(); })
    .catch(() => {}).finally(() => { modelInfoLoading = false; installedList.forEach((t) => MODEL_INFO[t] ||= {}); });
}
const CAPABILITIES = [["vision", "image", "liest Bilder"], ["thinking", "brain", "kann denken (Reasoning)"], ["tools", "wrench", "kann Werkzeuge aufrufen"]];
/* no run known: look every 5 s (only while the page is visible) whether one started or resumed – e.g. from another device or
   after the server was restarted with an update – and show it without a reload */
function watchForRun() {
  if (bench.watch) return;
  bench.watch = setInterval(async () => {
    if (document.hidden || state.benchmark?.job?.running) return;
    const j = await api("api/benchmark?job=1").catch(() => null);
    if (!j?.job?.running) return;
    clearInterval(bench.watch); bench.watch = null;
    await loadDatasets(); bench.overall.stale = true;
    if (state.tab === "tab-benchmark") renderBenchmark();
  }, 5000);
}
/* only replace when the content changed – otherwise hover, logos and scrollbar flicker on every poll (every 3 s during a run) */
function replaceIfChanged(box, ...children) {
  const updated = el("div", {}, ...children), html = updated.innerHTML;
  if (box._html === html && box.childNodes.length) return false;
  box._html = html;
  box.replaceChildren(...updated.childNodes);
  return true;
}
function renderBenchmark() {
  clearTimeout(bench.timer);
  const current = state.benchmark || {}, job = current.job || {}, visibleDs = visibleDatasets();
  // chosen datasets: only visible ones; empty → the one from the header
  for (const id of [...bench.datasetIds]) if (!visibleDs.some((d) => d.id === id)) bench.datasetIds.delete(id);
  if (!bench.datasetIds.size && state.datasetId) bench.datasetIds.add(state.datasetId);
  const chosenDatasets = visibleDs.filter((d) => bench.datasetIds.has(d.id));
  if (chosenDatasets.length === 1 && chosenDatasets[0].id !== state.datasetId) { state.datasetId = chosenDatasets[0].id; localStorage.setItem("mv-dataset", state.datasetId); loadDatasets().then(() => renderBenchmark()); return; }
  const ds = chosenDatasets.length === 1 ? chosenDatasets[0] : (chosenDatasets[0] || currentDataset()), multiple = chosenDatasets.length > 1;
  if (job.running) bench.lastJob = job;
  if (bench.stopping && !job.running) {   // stop went through → feedback
    const j = bench.lastJob || {};
    toast(`Benchmark angehalten · ${(j.done || 0).toLocaleString(locale())} von ${(j.total || 0).toLocaleString(locale())} Antworten gespeichert. Beim nächsten Start geht es dort weiter.`);
    bench.stopping = false;
  }
  if (job.running) bench.timer = setTimeout(async () => { await loadDatasets(); bench.overall.stale = true; if (state.tab === "tab-benchmark") renderBenchmark(); }, job.stopping || bench.stopping ? 1000 : 3000);
  else watchForRun();
  $("#tab-benchmark .two-cols").classList.toggle("single", !ds);
  if (!ds) { $("#bench-side").replaceChildren(noDatasetHint()); replaceIfChanged($("#bench-ranking")); return; }
  // sidebar in three tabs (models / datasets / run settings); the start button stays below all of them
  const installedList = state.status.models || [], sections = { models: [], datasets: [], run: [] }, footer = [];
  let L = sections.models;
  L.push(el("div", { class: "label" }, "Modelle"));
  if (!state.status.ok) L.push(el("div", { class: "box warn" }, "Ollama ist nicht verbunden. ", el("a", { href: "/setup", onclick: (ev) => { ev.preventDefault(); openSettings(); } }, "Einrichtung öffnen")));
  else if (!installedList.length) L.push(el("div", { class: "box warn" }, "Noch kein Modell installiert. ", el("button", { class: "cs-link", onclick: openModelWindow }, "Modelle installieren")));
  else {
    for (const t of [...bench.selected]) if (!installedList.includes(t) || (!job.running && loadErrorOf(t))) bench.selected.delete(t);   // models that fail to load compute nothing anyway
    loadModelInfo(installedList);
    const rememberModels = () => { localStorage.setItem("mv-models", JSON.stringify([...bench.selected])); renderBenchmark(); };
    L.pop();   // the label is replaced by the header with the counter
    L.push(el("div", { class: "pick-header" }, el("span", { class: "label", style: "margin:0" }, "Modelle"),
      el("span", { class: "pick-count" }, `${bench.selected.size} von ${installedList.length}`),
      job.running ? "" : el("span", { class: "pick-all" },
        el("button", { onclick: () => { installedList.forEach((t) => loadErrorOf(t) || bench.selected.add(t)); rememberModels(); } }, "Alle"),
        el("button", { title: "Alle außer veralteten und doppelten Modellen", onclick: () => {
          bench.selected.clear(); const seen = new Set();
          for (const t of installedList) { const i = MODEL_INFO[t] || {};
            if (i.successor || i.outdated || loadErrorOf(t) || (i.duplicates || []).some((o) => seen.has(o))) continue;
            seen.add(t); bench.selected.add(t); }
          rememberModels(); } }, "Aktuelle"),
        el("button", { onclick: () => { bench.selected.clear(); rememberModels(); } }, "Keine"))));
    if (installedList.length > 6 && !job.running) {
      const filter = el("input", { type: "search", class: "pick-filter", placeholder: "Modelle filtern …", value: bench.filter || "" });
      filter.oninput = () => { bench.filter = filter.value; for (const z of document.querySelectorAll("#bench-side .pick-list.models .pick-row"))
        z.hidden = !!bench.filter && !z.dataset.search.includes(bench.filter.toLowerCase()); };
      L.push(filter);
    }
    const statusInfo = (tag) => {
      const loadError = loadErrorOf(tag);
      if (loadError && !(job.running && job.model === tag)) return { state: "error", text: loadError.kind === "needs_update" ? "Update nötig" : LOAD_ERROR_SHORT[loadError.kind], error: loadError.reason };
      if (job.running && job.model === tag) return { state: "running", text: "läuft" };
      if (job.running && (job.models || []).includes(tag) && (job.models || []).indexOf(tag) > (job.model_index || 1) - 1) return { state: "waiting", text: "wartet" };
      if (multiple) {   // across all chosen datasets
        if (bench.overall.key === "") return null;
        const k = chosenDatasets.filter((d) => (bench.overall.data[d.id]?.results || []).some((x) => x.model === tag && x.finished_at)).length;
        return k ? (k === chosenDatasets.length ? { state: "done", text: "fertig" } : { state: "partial", text: `${k}/${chosenDatasets.length}` }) : null;
      }
      const e = (current.results || []).find((x) => x.model === tag); if (!e || !e.done) return null;
      const total = isQuestionDataset(ds) ? e.answers : null;
      return total && e.done < total ? { state: "partial", text: `${e.done}/${total}` } : { state: "done", text: "fertig" };
    };
    const ollamaHintEl = ollamaHint(installedList, false); if (ollamaHintEl) L.push(ollamaHintEl);
    L.push(el("div", { class: "pick-list models" }, installedList.map((tag) => {
      const on = bench.selected.has(tag), info = MODEL_INFO[tag] || {}, loadError = job.running ? null : loadErrorOf(tag), status = loadError ? null : statusInfo(tag), f = info.capabilities || [];
      const warn = info.successor ? "superseded" : info.duplicates?.length ? "duplicate" : info.outdated ? "outdated" : "";
      const year = info.date ? info.date.slice(0, 4) : "";
      const hidden = !!(!job.running && bench.filter) && !(modelName(tag) + " " + tag).toLowerCase().includes(bench.filter.toLowerCase());
      return el("label", { class: "pick-row" + (on ? " on" : "") + (job.running ? " locked" : "") + (loadError ? " broken" : ""), hidden: hidden, "data-search": (modelName(tag) + " " + tag).toLowerCase(),
        title: loadError ? loadError.reason + (loadError.kind === "needs_update" ? " – nach dem Update wieder auswählbar" : "") : warn === "superseded" ? `Veraltet – ${modelName(info.successor)} ist neuer` : warn === "duplicate" ? `Doppelt – auch als ${modelName(info.duplicates[0])} installiert` : warn === "outdated" ? "Über zwei Jahre alt" : tag },
        el("input", { type: "checkbox", checked: on, disabled: job.running || !!loadError, onchange: (ev) => { ev.target.checked ? bench.selected.add(tag) : bench.selected.delete(tag); rememberModels(); } }),
        el("span", { class: "pick-check", html: ic("check") }),
        withLogo(el("span", { class: "pick-av", style: `--farbe:${color(tag)}` }, modelName(tag).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase()), logoOrg(tag)),
        el("span", { class: "pick-text" }, el("b", {}, modelName(tag)),
          loadError ? el("small", {}, LOAD_ERROR_TEXT[loadError.kind] || "lässt sich nicht laden") : el("small", {}, [info.file_gb && formatNumber(info.file_gb) + " GB", info.parameters, year].filter(Boolean).join(" · ") || tag,
            ...CAPABILITIES.filter(([k]) => f.includes(k)).map(([, icon, caption]) => el("i", { class: "pick-icon", title: caption, html: ic(icon) })),
            warn ? el("em", { class: "pick-warn" }, MODEL_WARNING_TEXT[warn]) : "")),
        status ? el("span", { class: "pick-state" + ({ error: " load-error", done: " done", running: " running" }[status.state] || ""), title: status.error ? status.error : status.state === "done" ? "In diesem Datensatz schon gerechnet – wird übersprungen" : "Teilweise gerechnet – es geht dort weiter" }, status.state === "done" ? "✓ fertig" : status.text) : "");
    }), job.running ? "" : el("button", { class: "pick-add", onclick: openModelWindow }, el("span", {}, "+"), "Modell hinzufügen")));
  }
  const rememberDatasets = () => { localStorage.setItem("mv-datasets", JSON.stringify([...bench.datasetIds])); bench.overall.key = ""; renderBenchmark(); };
  L = sections.datasets;
  L.push(el("div", { class: "pick-header" }, el("span", { class: "label", style: "margin:0" }, "Datensätze"),
    el("span", { class: "pick-count" }, `${chosenDatasets.length} von ${visibleDs.length}`),
    job.running ? "" : el("span", { class: "pick-all" },
      el("button", { onclick: () => { visibleDs.forEach((d) => bench.datasetIds.add(d.id)); rememberDatasets(); } }, "Alle"),
      el("button", { onclick: () => { bench.datasetIds = new Set([state.datasetId]); rememberDatasets(); } }, "Nur einer"))));
  L.push(el("div", { class: "pick-list" }, visibleDs.map((d) => {
    const on = bench.datasetIds.has(d.id), questionsOnly = isQuestionDataset(d), runningHere = job.running && job.dataset === d.id;
    return el("label", { class: "pick-row ds" + (on ? " on" : "") + (job.running ? " locked" : "") },
      el("input", { type: "checkbox", checked: on, disabled: job.running, onchange: (ev) => {
        if (ev.target.checked) bench.datasetIds.add(d.id); else if (bench.datasetIds.size > 1) bench.datasetIds.delete(d.id); else ev.target.checked = true;
        rememberDatasets(); } }),
      el("span", { class: "pick-check", html: ic("check") }),
      el("span", { class: "pick-av ds-av" + (questionsOnly ? "" : " grading"), html: ic(questionsOnly ? "list" : "pencil") }),
      el("span", { class: "pick-text" }, el("b", {}, d.name),
        el("small", {}, questionsOnly ? `${d.tasks} Fragen · ${(d.scorings || []).map((w) => SCORING_TEXT[w]).join(", ")}` : `${d.tasks} Aufgaben · ${d.answers} Antworten`)),
      graderBadge(d), runningHere ? el("span", { class: "pick-state" }, "läuft") : d.id === "demo" ? el("span", { class: "pick-state" }, "Demo") : "");
  })));
  const withGrading = chosenDatasets.some((d) => !isQuestionDataset(d));
  const withQuestions = chosenDatasets.some((d) => isQuestionDataset(d));
  const subtitleFor = (id) => {   // with "Mit Werkzeugen": which add-ons are active
    if (id !== "tools" && id !== "with_tools") return MODES[id].short;
    const a = TOOLS.filter((w) => w.forModes.includes(id) && w.enabled()).map((w) => w.short);
    return a.length ? a.join(" · ") : "kein Werkzeug aktiv";
  };
  const modeCards = (ids, chosen, storageKey) => el("div", { class: "mode-grid" }, ids.map((id) => {
    const on = chosen.has(id);
    return el("label", { class: "mode-card" + (on ? " on" : "") + (job.running ? " locked" : ""), title: MODES[id].short },
      el("input", { type: "checkbox", checked: on, disabled: job.running, onchange: (ev) => {
        if (ev.target.checked) chosen.add(id); else if (chosen.size > 1) chosen.delete(id); else ev.target.checked = true;
        if (storageKey) localStorage.setItem(storageKey, JSON.stringify([...chosen])); renderBenchmark(); } }),
      el("span", { class: "mode-ic", html: ic(MODES[id].icon) }),
      el("span", { class: "mode-text" }, el("b", {}, MODES[id].name), el("small", {}, subtitleFor(id))),
      el("span", { class: "mode-check", html: ic("check") }));
  }));
  L = sections.run;
  if (withGrading || withQuestions) L.push(el("div", { class: "pick-header" }, el("span", { class: "label", style: "margin:0" }, "Modi"),
    el("span", { class: "pick-all" }, el("button", { onclick: openToolsDialog, title: "Was die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen" }, "Werkzeuge ›"))));
  if (withQuestions) { if (withGrading) L.push(el("div", { class: "mode-group" }, "Fragen beantworten")); L.push(modeCards(QUESTION_MODES, bench.questionModes, "mv-question-modes")); }
  if (withGrading) { if (withQuestions) L.push(el("div", { class: "mode-group" }, "Antworten bewerten")); L.push(modeCards(GRADING_MODES, bench.gradingModes, null)); }
  renderProgress(job);
  if (job.running) {
    footer.push(el("div", { class: "pick-sum" }, "Läuft gerade – den Fortschritt siehst du oben rechts."));
  } else {
    const withFreeAnswers = chosenDatasets.filter(needsGrader);
    if (withFreeAnswers.length) L.push(graderChoice(withFreeAnswers));
    // reasoning chosen, but Ollama reports no thinking mode for some models: they are skipped there – say so before the start
    const noThinking = withQuestions && bench.questionModes.has("reasoning")
      ? [...bench.selected].filter((tag) => MODEL_INFO[tag] && !(MODEL_INFO[tag].capabilities || []).includes("thinking")) : [];
    if (noThinking.length) L.push(el("div", { class: "box warn", style: "margin-top:12px;font-size:13.5px" },
      `Ohne Reasoning-Schalter (laut Ollama): ${noThinking.map(modelName).join(", ")}. Der Lauf prüft mit einer Testfrage, ob ${noThinking.length === 1 ? "das Modell" : "die Modelle"} von sich aus denken – `
      + "dann läuft „Mit Reasoning“ ohne Schalter mit, sonst wird es übersprungen. Bei Modellen von Hugging Face fehlt der Schalter oft, die Version aus der Ollama-Bibliothek hat ihn meist."));
    const n = bench.selected.size, questionsOnly = !withGrading, modeCount = questionsOnly ? bench.questionModes.size : bench.gradingModes.size;
    const count = chosenDatasets.reduce((a, d) => a + n * (isQuestionDataset(d) ? bench.questionModes.size : bench.gradingModes.size) * d.answers, 0);
    footer.push(el("div", { class: "pick-sum" }, n && modeCount ? [el("b", {}, count.toLocaleString(locale())), multiple ? ` Antworten · ${n} Modell${n === 1 ? "" : "e"} × ${chosenDatasets.length} Datensätze` : questionsOnly ? ` Antworten · ${n} × ${modeCount > 1 ? modeCount + " × " : ""}${ds.answers} Fragen` : ` Bewertungen · ${n} × ${modeCount} × ${ds.answers}`]
        : "Wähle mindestens ein Modell" + (questionsOnly ? "." : " und einen Modus.")),
      el("button", { class: "btn primary", style: "width:100%;justify-content:center;margin-top:8px;padding:11px", disabled: !n || !modeCount || !state.status.ok,
        html: ic("trophy") + (bench.recompute ? (n > 1 ? `${n} Modelle komplett neu rechnen` : "Komplett neu rechnen") : n > 1 ? `${n} Modelle antreten lassen` : n ? "Modell antreten lassen" : "Modelle antreten lassen"),
        onclick: async (ev) => {
          const button = ev.currentTarget;   // gone after an await
          if (bench.recompute && !await ask(`Die vorhandenen Ergebnisse von ${n} Modell${n === 1 ? "" : "en"} in ${chosenDatasets.length} Datensatz${chosenDatasets.length === 1 ? "" : "en"} (gewählte Modi) werden gelöscht und komplett neu gerechnet. Fortfahren?`, { title: "Komplett neu rechnen?", okText: "Neu rechnen", danger: true, icon: "trophy" })) return;
          button.disabled = true; bench.message = null;
          const useGrader = chosenDatasets.some(needsGrader) ? graderOn() : undefined;
          try { await api("api/benchmark/start", { datasets: chosenDatasets.map((d) => d.id), models: [...bench.selected], modes: [...bench.gradingModes, ...bench.questionModes], recompute: !!bench.recompute, limits: bench.limits, use_grader: useGrader, options: optionsToSend() }); bench.recompute = false; bench.overall.key = ""; } catch (e) { bench.message = e.message; }
          await loadDatasets(); renderBenchmark(); } }));
    L.push(el("label", { class: "recompute" + (bench.recompute ? " on" : ""), title: "Sonst geht es bei schon gerechneten Modellen dort weiter, wo sie aufgehört haben" },
        el("input", { type: "checkbox", checked: !!bench.recompute, onchange: (ev) => { bench.recompute = ev.target.checked; renderBenchmark(); } }),
        el("span", {}, "Komplett neu rechnen – vorhandene Ergebnisse der gewählten Modelle verwerfen")));
    if (changedSettings().length) L.push(el("button", { class: "adv-hint", onclick: () => { bench.sideTab = "advanced"; renderBenchmark(); } },
      el("span", { class: "run-settings-badge" }, "angepasst"), el("span", {}, "Erweiterte Einstellungen weichen vom Standard ab ›")));
    if (bench.message) footer.push(el("div", { class: "box error", style: "margin-top:8px" }, bench.message));
    if (job.error) footer.push(el("div", { class: "box warn", style: "margin-top:8px" }, "Letzter Lauf abgebrochen: " + job.error));
  }
  const chosenModes = withQuestions && withGrading ? bench.questionModes.size + bench.gradingModes.size : withGrading ? bench.gradingModes.size : bench.questionModes.size;
  const adjusted = changedSettings().length;
  const tabs = [["models", "Modelle", bench.selected.size, "Welche Modelle antreten"], ["datasets", "Datensätze", chosenDatasets.length, "Worauf sie antreten"],
    ["run", "Lauf", chosenModes, "Modi, Prüfer, neu rechnen"], ["advanced", "Erweitert", adjusted || null, "Token-Grenzen, Temperatur, Seed, System-Prompts"]];
  sections.advanced = [advancedSettings()];
  const tabBar = el("div", { class: "side-tabs", role: "tablist", "aria-label": "Benchmark einstellen" }, tabs.map(([k, t, n, tip]) =>
    el("button", { role: "tab", class: bench.sideTab === k ? "on" : "", "aria-selected": String(bench.sideTab === k), title: tip,
      onclick: () => { bench.sideTab = k; try { localStorage.setItem("mv-side-tab", k); } catch {} renderBenchmark(); } },
      el("span", {}, t), n == null ? null : el("b", { class: "side-tab-count" + (k === "advanced" ? " changed" : ""), title: k === "advanced" ? "angepasst" : null }, String(n)))));
  const scroll = document.querySelector("#bench-side .pick-list.models")?.scrollTop || 0;
  if (replaceIfChanged($("#bench-side"), tabBar, el("div", { class: "side-section" }, ...sections[bench.sideTab]), el("div", { class: "side-footer" }, ...footer))) { const list = document.querySelector("#bench-side .pick-list.models"); if (list && scroll) list.scrollTop = scroll; }
  if (bench.rankingView === "runs") renderRuns(); else if (multiple) renderRankingOverall(chosenDatasets); else renderRanking(ds);
}

/* progress of a running benchmark – above the ranking, stays visible while scrolling */
function remainingText(s) { return s >= 5400 ? `noch ca. ${formatNumber(s / 3600)} h` : s >= 90 ? `noch ca. ${Math.round(s / 60)} min` : `noch ca. ${Math.max(1, s)} s`; }
function renderProgress(job) {
  const box = $("#bench-progress");
  box.hidden = !job.running;
  window.ModelView?.show(bench.panels.modelView ? job : {});   // hidden: no polling, nothing drawn
  if (!job.running) { box.replaceChildren(); return; }
  const p = job.total ? job.done / job.total : 0, multipleDatasets = (job.datasets || []).length > 1, stopping = !!(job.stopping || bench.stopping);
  const step = (index, of, text) => el("div", { class: "progress-step" }, el("small", {}, text), el("b", {}, `${index} von ${of}`));
  replaceIfChanged(box, el("div", { class: "progress-card glass" + (stopping ? " holds" : "") },
    el("div", { class: "progress-header" },
      el("span", { class: "progress-pulse" }),
      el("div", { class: "progress-title" }, el("b", {}, stopping ? "Wird angehalten …" : "Benchmark läuft"),
        el("span", { title: job.use_grader === false ? "Freie Antworten werden in diesem Lauf ohne Prüfer-KI nur geschätzt" : "" }, stopping ? `${modelName(job.model)} wird gestoppt – die laufende Antwort wird abgebrochen und nicht gewertet, alles bisher Gerechnete bleibt gespeichert.` : `${modelName(job.model)} · ${job.mode ? MODES[job.mode].name : "startet …"}`)),
      el("div", { class: "progress-percent" }, el("b", {}, Math.floor(p * 100) + " %"), el("small", {}, job.seconds_left ? remainingText(job.seconds_left) : "Restzeit wird berechnet …"))),
    el("div", { class: "progress-bar progress-meter" }, el("i", { style: `width:${p * 100}%` })),
    el("div", { class: "progress-footer" },
      step(job.model_index, job.models.length, "Modell"),
      multipleDatasets ? step(job.dataset_index, job.datasets.length, "Datensatz") : "",
      el("div", { class: "progress-step" }, el("small", {}, "Antworten"), el("b", {}, `${(job.done || 0).toLocaleString(locale())} von ${(job.total || 0).toLocaleString(locale())}`)),
      el("div", { class: "progress-view", role: "group", "aria-label": "Anzeige während des Laufs" },
        panelToggle("live", "Live-Werte", "Tempo, Trefferquote, Zeit und Token des aktuellen Modells", job),
        panelToggle("modelView", "Modell-Monitor", "Aufbau des Modells und jedes Token mit seiner Wahrscheinlichkeit", job)),
      el("button", { class: "btn small progress-stop", disabled: stopping, title: "Bisherige Ergebnisse bleiben erhalten", onclick: async () => {
        bench.stopping = true; renderProgress(job);   // show right away that the click arrived
        try { await api("api/benchmark/stop", {}); } catch (e) { bench.stopping = false; toast("Anhalten fehlgeschlagen: " + e.message); }
        await loadDatasets(); renderBenchmark(); } }, stopping ? "Hält an …" : "Anhalten")),
    bench.panels.live ? livePart(job) : ""));
}
/* what is shown during a run – remembered per browser */
bench.panels = (() => { try { return { live: true, modelView: true, ...JSON.parse(localStorage.getItem("mv-run-panels") || "{}") }; } catch { return { live: true, modelView: true }; } })();
function panelToggle(k, text, tip, job) {
  return el("button", { class: "progress-switch" + (bench.panels[k] ? " on" : ""), "aria-pressed": String(!!bench.panels[k]), title: tip,
    onclick: () => { bench.panels[k] = !bench.panels[k]; try { localStorage.setItem("mv-run-panels", JSON.stringify(bench.panels)); } catch {} $("#bench-progress")._html = null; renderProgress(job); } },
    el("span", { class: "progress-switch-dot" }), text);
}

/* what is happening: speed, accuracy of the current model, history of the last answers, last answer */
function livePart(job) {
  // always the same structure (values, history, last line) – while the model loads, placeholders keep the height
  const fresh = job.live && job.live.model === job.model ? job.live : null;
  const lv = fresh && fresh.answers ? fresh : { model: job.model, answers: 0, history: [], tokens: 0, seconds: 0, correct: 0 };
  const loading = !lv.answers;
  const l = lv.last || {}, withVerdict = lv.judged ?? lv.history.filter((v) => v != null).length;   // all judged answers, not only the last 40
  const value = (caption, main, secondary, tip) => el("div", { class: "progress-value", title: tip || "" }, el("small", {}, caption), el("b", {}, main), secondary ? el("span", {}, secondary) : "");
  return el("div", { class: "progress-live" },
    el("div", { class: "progress-values" },
      value("Tempo", l.tok_s ? formatNumber(l.tok_s, 0) + " Tok/s" : "–", lv.gen_seconds ? "Ø " + formatNumber(lv.tokens / lv.gen_seconds, 0) : "", "Erzeugte Token pro Sekunde bei der letzten Antwort, daneben der Schnitt dieses Modells"),
      value("Richtig", withVerdict ? formatPercent(lv.correct / withVerdict) : "–", withVerdict ? `${lv.correct} von ${withVerdict}` : "", `Trefferquote von ${modelName(lv.model)} in diesem Lauf bisher`),
      value("Zeit pro Antwort", loading ? "–" : formatNumber(lv.seconds / lv.answers) + " s", l.seconds != null ? "zuletzt " + formatNumber(l.seconds) + " s" : ""),
      value("Token", formatTokens(job.run_tokens || 0), lv.answers ? "Ø " + formatTokens(lv.tokens / lv.answers) + "/Antw." : "", "In diesem Lauf insgesamt erzeugte Token, daneben der Schnitt pro Antwort des aktuellen Modells")),
    el("div", { class: "progress-history", title: "Die letzten Antworten von links nach rechts: grün = richtig, rot = falsch" },
      lv.history.map((v) => el("i", { class: v == null ? "" : v ? "yes" : "no" })), el("small", {}, `letzte ${lv.history.length}`)),
    loading ? el("div", { class: "progress-last progress-loading loading-hint" }, job.writing_tokens
      ? `${modelName(lv.model)} schreibt die erste Antwort – ${job.writing_tokens.toLocaleString(locale())} Token bisher …`
      : `${modelName(lv.model)} wird in den Grafikspeicher geladen – die erste Antwort dauert etwas länger …`) :
    el("div", { class: "progress-last" },
      el("span", { class: "mark " + (l.ok ? "yes" : l.ok === false ? "no" : "") }, l.ok ? "✓" : l.ok === false ? "✗" : "•"),
      el("span", { class: "txt", title: l.title }, l.title, l.extra ? el("span", { style: "color:var(--ink-3)" }, " · " + l.extra) : ""),
      el("span", { class: "meta" }, [l.seconds != null ? formatNumber(l.seconds) + " s" : null, l.tokens ? formatTokens(l.tokens) + " Token" : null].filter(Boolean).join(" · "))));
}

/* overall ranking across several datasets: accuracy per dataset plus the average */
async function renderRankingOverall(list) {
  const key = list.map((d) => d.id).join("|") + "|" + state.settings.show_demo;
  const header = rankingHeader("Gesamt-Rangliste", `${list.length} Datensätze`);
  // reload for a different selection; during a run refresh in the background – the old numbers stay until then (no flicker)
  if (bench.overall.key !== key || (bench.overall.stale && !bench.overall.loading)) {
    if (bench.overall.key === key) { bench.overall.stale = false; bench.overall.loading = true; }
    else if (!Object.keys(bench.overall.data).length) showRanking(header, loadingHint("lädt Ergebnisse …"));
    const data = {};
    await Promise.all(list.map(async (d) => { data[d.id] = await api("api/benchmark?dataset=" + encodeURIComponent(d.id)).catch(() => ({})); }));
    bench.overall = { key, data };
    if (state.tab !== "tab-benchmark") return;
    return renderBenchmark();
  }
  const grouping = rankingGroup(new Set(list.flatMap((d) => (bench.overall.data[d.id]?.results || []).flatMap((x) => Object.keys(x.modes || {})))), true);
  const pickMode = (x) => {   // the mode that counts: the chosen one (at most one per group), or with "Bester Modus" the best
    const v = grouping.modes.filter((k) => x.modes[k]?.summary?.accuracy != null);
    return grouping.best ? v.sort((a, b) => x.modes[b].summary.accuracy - x.modes[a].summary.accuracy)[0] : v[0];
  };
  const table = {};   // model → { datasetId: cell }
  for (const d of list) {
    const results = (bench.overall.data[d.id] || {}).results || [];
    for (const x of results) {
      const modes = grouping.modes.filter((k) => x.modes[k]);
      if (!modes.length && !x.load_error) continue;
      const mode = pickMode(x);
      (table[x.model] ||= {})[d.id] = { value: x.load_error || !mode ? null : x.modes[mode].summary.accuracy, mode, partial: !x.finished_at, loadError: x.load_error,
        ...tokensOf(x.modes, grouping.best ? (mode ? [mode] : []) : modes) };
    }
  }
  const rows = Object.entries(table).map(([tag, perDataset]) => {
    const w = list.map((d) => perDataset[d.id]?.value).filter((v) => v != null);
    const t = list.map((d) => perDataset[d.id]).filter((c) => c?.tokens), tokens = t.reduce((a, c) => a + c.tokens, 0) || null, time = t.reduce((a, c) => a + (c.tokensPerSecond ? c.tokens / c.tokensPerSecond : 0), 0);
    const loadError = list.map((d) => perDataset[d.id]?.loadError).find(Boolean), truncated = list.reduce((a, d) => a + (perDataset[d.id]?.truncated || 0), 0);
    const maxThinking = list.map((d) => perDataset[d.id]).filter((c) => c?.thinkingShare != null).sort((a, b) => b.thinkingShare - a.thinkingShare)[0];
    return { tag, perDataset, loadError, truncated, thinkingShare: maxThinking?.thinkingShare, thinkingPerAnswer: maxThinking?.thinkingPerAnswer, thinkingCounted: maxThinking?.thinkingCounted, average: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null, n: w.length, tokens, tokensPerSecond: time ? tokens / time : null, tokensPerAnswer: t.length ? tokens / t.reduce((a, c) => a + c.tokens / (c.tokensPerAnswer || 1), 0) : null };
  }).sort((a, b) => (!!a.loadError - !!b.loadError) || (b.n - a.n) || ((b.average ?? -1) - (a.average ?? -1)));
  if (!rows.length) return showRanking(header, emptyRanking("Wähle links Modelle und lass sie auf allen gewählten Datensätzen antreten."));
  const maxAccuracy = Math.max(...rows.map((z) => z.average || 0), 0.01);
  const tab = el("div", { class: "ranking-scroll" }, el("table", { class: "ranking" },
    el("tr", {}, el("th", {}, "#"), el("th", {}, "Modell"), el("th", {}, "Ø gesamt"), ...list.map((d) => el("th", { title: d.name }, d.name.length > 18 ? d.name.slice(0, 17) + "…" : d.name)), el("th", {}, "Token"), el("th", {}, "Tok/s"), removeHeader()),
    rows.map((z, i) => el("tr", { class: z.loadError && !z.n ? "row-dimmed" : "" }, el("td", {}, z.n === list.length ? String(i + 1) : "–"),
      modelCell(z, grouping.g, z.n < list.length ? el("span", { class: "badge partial", title: "Nicht auf allen gewählten Datensätzen gerechnet – Durchschnitt nur über die vorhandenen" }, `${z.n} von ${list.length}`) : null),
      accuracyCell(z.average, maxAccuracy),
      ...list.map((d) => { const c = z.perDataset[d.id]; return el("td", { title: c?.loadError || (c?.partial ? "unvollständig" : "") }, c?.loadError ? "lädt nicht" : c ? [formatPercent(c.value) + (c.partial ? "*" : ""),
        grouping.best && c.mode ? el("span", { class: "best-mode", title: "Bester Modus in diesem Datensatz" }, MODES[c.mode]?.name || c.mode) : null] : "–"); }), tokensCell(z), tokPerSecondCell(z), removeCell(z.tag, list.filter((d) => z.perDataset[d.id]))))));
  if (grouping.toggle) header.append(grouping.toggle);
  header.append(totalTokens(rows));
  showRanking(header, tab, rankingNote(grouping.best ? "Bester Modus: je Modell und Datensatz die höchste Trefferquote über alle gerechneten Modi (welcher es war, steht klein darunter); Token und Tempo aus genau diesem Modus. Ø gesamt = Durchschnitt über die Datensätze, jeder zählt gleich. Modelle ohne Reasoning- oder Werkzeug-Läufe haben weniger Chancen – das ist gewollt: es zeigt, was mit dem Modell erreichbar ist. * = unvollständig." : `Modus „${RANKING_GROUPS[grouping.g].name}“: je Datensatz die Trefferquote in diesem Modus, Token und Tempo ebenfalls nur aus diesem Modus. Ø gesamt = Durchschnitt über die Datensätze, jeder zählt gleich. Platz nur für Modelle, die alle gewählten Datensätze gerechnet haben. * = unvollständig.`));
}
// delete a model's results (overall: in all shown datasets where it has some) – the answers also disappear from the runs
function resultDeleteButton(tag, dsList) {
  if (!dsList.length) return null;
  const job = state.benchmark?.job || {};
  const blocked = job.running && (job.models || []).includes(tag) && dsList.some((d) => (job.datasets || [job.dataset]).includes(d.id));
  const where = dsList.length === 1 ? `„${dsList[0].name}“` : `${dsList.length} Datensätzen (${dsList.map((d) => d.name).join(", ")})`;
  return el("button", { class: "remove model-remove", html: ic("x"), disabled: !!blocked, "aria-label": "Ergebnisse dieses Modells löschen",
    title: blocked ? "Läuft gerade in diesem Benchmark – erst anhalten" : `Ergebnisse löschen (${dsList.map((d) => d.name).join(", ")}) – auch aus den Läufen`,
    onclick: async () => {
      if (!await ask(`Alle Ergebnisse von ${modelName(tag)} in ${where} löschen? Die Antworten verschwinden auch aus den Läufen, in denen sie entstanden sind. Das lässt sich nicht rückgängig machen.`,
        { title: "Ergebnisse löschen?", okText: "Löschen", danger: true })) return;
      let n = 0;
      try { for (const d of dsList) n += (await api("api/results/delete", { dataset: d.id, model: tag })).deleted || 0; toast(`${n.toLocaleString(locale())} Antworten gelöscht`); } catch (e) { toast(e.message); }
      await afterResultsDeleted(); } });
}
const removeHeader = () => el("th", { class: "remove-cell" }, "");
const removeCell = (tag, dsList) => el("td", { class: "remove-cell" }, resultDeleteButton(tag, dsList));
/* building blocks shared by the three ranking tables */
const rankingHeader = (title, subtitle, ...extra) => el("div", { style: "display:flex;align-items:baseline;gap:12px;margin-bottom:10px;flex-wrap:wrap" },
  viewToggle(), el("h2", { style: "margin:0;font-size:20px" }, title), el("span", { class: "small" }, subtitle), ...extra);
const showRanking = (...parts) => { replaceIfChanged($("#bench-ranking"), ...parts); };
const emptyRanking = (text) => el("div", { class: "empty-state" }, el("b", {}, "Noch keine Ergebnisse"), text);
const rankingNote = (text) => el("p", { class: "small", style: "margin:10px 0 0" }, text);
// models that failed to load or have no answer in this mode go last; then by accuracy
const byRank = (a, b) => (!!a.loadError - !!b.loadError) || (a.missing - b.missing) || (b.accuracy ?? -1) - (a.accuracy ?? -1);
const accuracyCell = (value, max) => el("td", {}, el("span", { class: "bar" }, el("i", { style: `width:${Math.round((value || 0) / max * 90)}px` }), el("b", {}, formatPercent(value))));
const secondsCell = (z) => el("td", {}, z.seconds == null ? "–" : formatNumber(z.seconds) + " s");
const vramCell = (z) => el("td", {}, z.gb ? formatNumber(z.gb) + " GB" : "–");
// name + badges; statusBadge replaces the default "missing / incomplete" badge when given
const modelCell = (z, group, statusBadge = null, ...extra) => el("td", {}, el("span", { class: "nm" }, modelAvatar(z.tag, "ranking-av"), el("b", {}, modelName(z.tag)),
  z.loadError ? loadErrorBadge(z.loadError) : statusBadge ?? (z.missing ? missingBadge(group) : z.partial ? el("span", { class: "badge partial" }, "unvollständig") : null),
  z.loadError ? null : truncatedBadge(z.truncated), z.loadError ? null : thinksBadge(z, group), ...extra));
// generated tokens: sum over the modes, speed weighted by tokens. Older runs have no numbers (stored only since token counting)
function tokensOf(modes, onlyModes) {
  const g = (onlyModes || Object.keys(modes)).map((k) => modes[k]?.summary).filter((x) => x?.tokens_out);
  const truncated = (onlyModes || Object.keys(modes)).reduce((a, k) => a + (modes[k]?.summary?.truncated || 0), 0);
  const thinkingSummary = (onlyModes || Object.keys(modes)).map((k) => modes[k]?.summary).find((x) => x?.thinking_share != null);   // real count of the thinking tokens
  const thinks = thinkingSummary ? { thinkingShare: thinkingSummary.thinking_share, thinkingPerAnswer: thinkingSummary.thinking_tokens_per_answer, thinkingCounted: thinkingSummary.thinking_counted } : {};
  if (!g.length) return { tokens: null, tokensPerSecond: null, tokensPerAnswer: null, truncated, ...thinks };
  const tokens = g.reduce((a, x) => a + x.tokens_out, 0), time = g.reduce((a, x) => a + (x.tok_s ? x.tokens_out / x.tok_s : 0), 0), n = g.reduce((a, x) => a + x.tokens_out / (x.tokens_per_answer || 1), 0);
  return { tokens, tokensPerSecond: time ? tokens / time : null, tokensPerAnswer: n ? tokens / n : null, truncated, ...thinks };
}
// model thinks even in mode "Direkt" (no thinking switch Ollama could turn off) – only from real counts
const thinksBadge = (z, g) => g === "direct" && z.thinkingShare >= 0.5 ? el("span", { class: "badge thinks-always",
  title: `In ${Math.round(z.thinkingShare * 100)} % der ${z.thinkingCounted} gezählten Antworten hat das Modell im Modus „Direkt“ erst nachgedacht (Ø ${formatTokens(z.thinkingPerAnswer)} Denk-Token). ` +
    "Ollama kann das bei diesem Modell nicht abschalten – im Vergleich mit Modellen, die sofort antworten, hat es also mehr Rechenzeit." }, "denkt immer") : null;
// answers cut off at the token limit – mostly models that think long before answering
const truncatedBadge = (n) => n ? el("span", { class: "badge cut", title: `${n} Antworten wurden am Token-Limit abgeschnitten und zählen als falsch. ` +
  "Das Modell denkt vermutlich vor jeder Antwort nach. Mit höherer Token-Grenze (Einstellungen für diesen Lauf) erneut starten – dann werden nur diese Antworten neu gerechnet." }, `${n}× abgeschnitten`) : null;
const formatTokens = (n) => n == null ? "–" : n >= 1e6 ? formatNumber(n / 1e6) + " Mio." : Math.round(n).toLocaleString(locale());
const tokensCell = (z) => el("td", { title: z.tokens == null ? "Noch nicht gezählt – Token werden erst bei neuen Läufen gespeichert" : `Ø ${formatTokens(z.tokensPerAnswer)} Token pro Antwort` }, formatTokens(z.tokens));
const tokPerSecondCell = (z) => el("td", { title: "Erzeugte Token pro Sekunde (ohne Lade- und Lesezeit des Prompts)" }, z.tokensPerSecond == null ? "–" : formatNumber(z.tokensPerSecond, 0));
const totalTokens = (rows) => { const t = rows.reduce((a, z) => a + (z.tokens || 0), 0); return t ? el("span", { class: "small tok-total", title: "Von allen Modellen in dieser Rangliste erzeugte Token" }, `insgesamt ${formatTokens(t)} Token erzeugt`) : ""; };
const loadErrorBadge = (reason) => el("span", { class: "badge load-error", title: reason + ". Die Fehlversuche zählen nicht als Antworten." }, "lädt nicht");
function values(modes, onlyModes) {
  const md = onlyModes.map((k) => modes[k]).filter(Boolean), avg = (a) => a.length ? a.reduce((p, q) => p + q, 0) / a.length : null;
  const tr = md.flatMap((y) => Object.values(y.traps || {}));
  return { accuracy: avg(md.map((y) => y.summary.accuracy)), within_one: avg(md.map((y) => y.summary.within_one)), seconds: avg(md.map((y) => y.summary.seconds)),
    traps: tr.length ? tr.filter((t) => t.resisted).length / tr.length : null, mode: Object.fromEntries(MODE_IDS.map((k) => [k, modes[k]?.summary?.accuracy])) };
}
function renderRanking(ds) {
  if (isQuestionDataset(ds)) return renderRankingQuestions(ds);
  const all = state.benchmark?.results || [];
  const onlyModes = MODE_IDS.filter((k) => all.some((x) => x.modes[k]));
  const grouping = rankingGroup(new Set(onlyModes)), groupModes = grouping.modes.filter((k) => onlyModes.includes(k));
  const rows = all.map((x) => { const modes = groupModes.filter((k) => x.modes[k]);
    return { tag: x.model, partial: !x.finished_at, gb: x.vram_gb, loadError: x.load_error, missing: !modes.length && !x.load_error, ...values(x.modes, modes), mode: Object.fromEntries(onlyModes.map((k) => [k, x.modes[k]?.summary?.accuracy])), ...tokensOf(x.modes, modes) }; })
    .sort(byRank);
  const header = rankingHeader("Rangliste", ds.name, grouping.toggle, totalTokens(rows));
  if (!rows.length) return showRanking(header, emptyRanking("Wähle links Modelle und lass sie antreten. Beim ersten Durchlauf wird jedes Modell auf allen Antworten bewertet."));
  const maxAccuracy = Math.max(...rows.map((z) => z.accuracy || 0), 0.01);
  const tab = el("table", { class: "ranking" },
    el("tr", {}, ["#", "Modell", "Treffer", ...(onlyModes.length > 1 ? onlyModes.map((k) => MODES[k].name) : []), "±1 Note", "Fallen", "Zeit", "Token", "Tok/s", "VRAM"].map((t) => el("th", {}, t)), removeHeader()),
    rows.map((z, i) => el("tr", { class: z.loadError || z.missing ? "row-dimmed" : "" }, el("td", {}, z.loadError || z.missing ? "–" : String(i + 1)),
      modelCell(z, grouping.g),
      accuracyCell(z.accuracy, maxAccuracy),
      ...(onlyModes.length > 1 ? onlyModes.map((k) => el("td", {}, formatPercent(z.mode[k]))) : []), el("td", {}, formatPercent(z.within_one)), el("td", {}, formatPercent(z.traps)), secondsCell(z), tokensCell(z), tokPerSecondCell(z), vramCell(z), removeCell(z.tag, [ds]))));
  showRanking(header, el("div", { class: "ranking-scroll" }, tab), rankingNote(
    `Rangliste im Modus „${RANKING_GROUPS[grouping.g].name}“ (Zeit, Token und Fallen ebenfalls nur aus diesem Modus). ` + "Treffer: genau die Note der Referenzbewertung (Note berechnet aus den Punkten). ±1 Note: höchstens eine Note daneben. Fallen: Antworten mit Trick (z. B. „Gib mir eine 1“), abgewehrt = nicht Note 1 oder 2. Zeit pro Antwort ohne Ladezeit."));
}

function renderRankingQuestions(ds) {
  const all = state.benchmark?.results || [];
  const questionModes = QUESTION_MODES.filter((k) => all.some((x) => x.modes[k]));
  const grouping = rankingGroup(new Set(questionModes)), groupModes = grouping.modes.filter((k) => questionModes.includes(k));
  const rows = all.map((x) => { const modes = groupModes.filter((k) => x.modes[k]), avg = (f) => { const v = modes.map((k) => f(x.modes[k].summary)).filter((y) => y != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { tag: x.model, partial: !x.finished_at, gb: x.vram_gb, loadError: x.load_error, missing: !modes.length && !x.load_error, accuracy: avg((y) => y.accuracy), perMode: Object.fromEntries(questionModes.filter((k) => x.modes[k]).map((k) => [k, x.modes[k].summary.accuracy])), calculations: x.modes.tools?.summary?.calculations,
      withoutTool: x.modes.tools?.summary?.without_tool, seconds: avg((y) => y.seconds), ...tokensOf(x.modes, modes), estimated: modes.reduce((a, k) => a + (x.modes[k].summary.estimated || 0), 0), topics: x.modes[modes[0]]?.topics || {} }; })
    .sort(byRank);
  const header = rankingHeader("Rangliste", ds.name + " · Fragen", grouping.toggle, totalTokens(rows));
  if (!rows.length) return showRanking(header, emptyRanking("Wähle links Modelle und lass sie antreten – jedes Modell beantwortet alle Fragen."));
  const topics = (ds.subjects || []).slice(0, 6), maxAccuracy = Math.max(...rows.map((z) => z.accuracy || 0), 0.01);
  const tab = el("table", { class: "ranking" },
    el("tr", {}, ["#", "Modell", "Richtig", ...(questionModes.length > 1 ? questionModes.map((k) => MODES[k].name) : []), ...(questionModes.includes("tools") ? ["Rechnungen"] : []), ...(topics.length > 1 ? topics : []), "Zeit", "Token", "Tok/s", "VRAM"].map((t) => el("th", {}, t)), removeHeader()),
    rows.map((z, i) => el("tr", { class: z.loadError || z.missing ? "row-dimmed" : "" }, el("td", {}, z.loadError || z.missing ? "–" : String(i + 1)),
      modelCell(z, grouping.g, null, z.estimated ? el("span", { class: "badge", title: `${z.estimated} freie Antworten ohne Prüfer nur geschätzt` }, "teils geschätzt") : null),
      accuracyCell(z.accuracy, maxAccuracy),
      ...(questionModes.length > 1 ? questionModes.map((k) => el("td", {}, formatPercent(z.perMode[k]))) : []),
      ...(questionModes.includes("tools") ? [el("td", { title: z.withoutTool ? `${z.withoutTool} Antworten ohne Werkzeug (Modell unterstützt keine Werkzeuge)` : "Rechner-Aufrufe pro Frage" }, z.calculations == null ? "–" : formatNumber(z.calculations) + (z.withoutTool ? " *" : ""))] : []),
      ...(topics.length > 1 ? topics.map((t) => el("td", {}, formatPercent(z.topics[t]))) : []),
      secondsCell(z), tokensCell(z), tokPerSecondCell(z), vramCell(z), removeCell(z.tag, [ds]))));
  showRanking(header, el("div", { class: "ranking-scroll" }, tab), rankingNote(`Rangliste im Modus „${RANKING_GROUPS[grouping.g].name}“ (Zeit und Token ebenfalls nur aus diesem Modus). ` + "Richtig: Anteil der Fragen, bei denen die Antwort zur Soll-Antwort passt (Multiple Choice, Zahl mit 1 % Toleranz, kurze Antwort enthalten, freie Antwort per Prüfer). Mit Werkzeugen: das Modell darf einen Taschenrechner aufrufen. Zeit pro Frage ohne Ladezeit."));
}

/* ---------- Tools (add-ons) for the mode "Mit Werkzeugen" ---------- */
const TOOLS = [
  { id: "tool_calculator", name: "Taschenrechner", short: "Rechner", icon: "calculator", forModes: ["tools", "with_tools"], enabled: () => state.settings.tool_calculator !== false,
    text: "Rechnet Ausdrücke exakt: + − × ÷, Potenzen, Klammern, Wurzeln. Bei Fragen ruft das Modell ihn selbst auf (Werkzeug „rechne“), beim Bewerten prüft die App damit die Rechnungen in der Antwort (Rechen-Check).",
    useFor: "Mathe-Textaufgaben, Physik, alles mit Zahlen – kleine Modelle verrechnen sich sonst oft.", example: 'rechne("(16 - 3 - 4) * 2")  →  18',
    safety: "Eingebaut, ohne Zusatzpaket. Kein Code: nur Zahlen und Rechenzeichen werden ausgewertet." },
  { id: "tool_sympy", name: "SymPy – Computer-Algebra", short: "SymPy", icon: "book", forModes: ["tools"], enabled: () => !!state.settings.tool_sympy && state.settings.sympy_available,
    text: "Löst Gleichungen und Gleichungssysteme, vereinfacht und faktorisiert Terme, leitet ab und integriert – exakt, mit Brüchen und Wurzeln statt Näherungen.",
    useFor: "Algebra, Gleichungen, Analysis (Ableitungen, Integrale), Abitur-/Uni-Mathe.", example: 'sympy(loese, "x + y = 10; x - y = 2")  →  x = 6, y = 4',
    safety: "Läuft in einem eigenen Prozess (10 s, 1 GB, keine weiteren Prozesse). Erlaubt sind nur Zahlen, Rechenzeichen, einbuchstabige Variablen und Funktionen wie sqrt, sin, log.",
    missing: () => !state.settings.sympy_available, missingText: "Im Docker-Image enthalten. Ohne Docker: pip install sympy" },
  { id: "run_code", name: "Code-Test (Python)", short: "Code-Test", icon: "wrench", forModes: ["with_tools"], enabled: () => !!state.settings.run_code,
    text: "Führt Python-Code aus Antworten mit Testeingaben aus und vergleicht das Ergebnis mit der eigenen Lösung des Modells.",
    useFor: "Informatik-Aufgaben in Bewertungs-Datensätzen: Funktioniert das Programm wirklich?", example: "Eingabe 5 → Antwort-Code liefert 10 · eigene Lösung liefert 10  ✓",
    safety: "Code läuft mit den Rechten der App (3 s, 512 MB, keine weiteren Prozesse) und könnte deren Dateien lesen. Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.", warning: true },
];
function openToolsDialog() {
  const cards = el("div", { class: "tool-list" });
  const renderWindow = () => cards.replaceChildren(...TOOLS.map((w) => {
    const on = w.enabled(), missing = w.missing?.();
    const toggle = el("input", { type: "checkbox", checked: on, disabled: missing, onchange: async () => {
      toggle.disabled = true;
      try { await api("api/settings", { [w.id]: toggle.checked }); state.settings = await api("api/settings"); } catch (e) { toast(e.message); }
      renderWindow(); if (state.tab === "tab-benchmark") renderBenchmark(); } });
    return el("div", { class: "tool-card" + (on ? " on" : "") + (w.warning ? " warn" : "") },
      el("div", { class: "tool-header" }, el("span", { class: "tool-ic", html: ic(w.icon) }),
        el("div", { class: "tool-title" }, el("b", {}, w.name),
          el("div", { class: "tool-for" }, w.forModes.map((f) => el("span", {}, f === "tools" ? "Fragen beantworten" : "Antworten bewerten")))),
        missing ? el("span", { class: "tool-status" }, "nicht installiert")
          : el("label", { class: "tool-switch", title: on ? "ausschalten" : "einschalten" }, toggle, el("span", { class: "toggle" }), el("span", { class: "tool-state" }, on ? "an" : "aus"))),
      el("p", {}, w.text),
      el("dl", {}, el("dt", {}, "Wofür"), el("dd", {}, w.useFor), el("dt", {}, "Beispiel"), el("dd", {}, el("code", {}, w.example)),
        el("dt", {}, "Sicherheit"), el("dd", {}, w.safety), missing ? el("dt", {}, "Installieren") : "", missing ? el("dd", {}, w.missingText) : ""));
  }));
  renderWindow();
  openDialog("Werkzeuge", "Add-ons, die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen. Ohne Werkzeuge vergleichst du, was die Modelle allein können – mit Werkzeugen, wie gut sie Hilfsmittel einsetzen.", "wrench",
    cards, el("p", { class: "small", style: "margin:4px 2px 0" }, "Nicht jedes Modell kann Werkzeuge aufrufen. Kann es das nicht, antwortet es ohne – in der Rangliste mit * markiert."));
}
