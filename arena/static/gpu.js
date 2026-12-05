"use strict";
// GPU utilization pill in the header.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- GPU utilization (header) ---------- */
let gpuPausedUntil = 0;
async function loadGpu() {
  if (document.hidden || Date.now() < gpuPausedUntil) return;
  try {
    const r = await fetch("api/gpu", { cache: "no-store" });
    if (!r.ok) { $("#gpu").hidden = true; gpuPausedUntil = Date.now() + 30000; return; }   // no utilization available: retry in 30 s
    // older GPU status samplers answer with German keys (jetzt/auslastung/verlauf) – accept both
    const j = await r.json(), now = j.now || j.jetzt, hist = j.history || j.verlauf || [];
    now.utilization ??= now.auslastung;
    $("#gpu").hidden = false;
    $("#gpu-text").innerHTML = `<b>${Math.round(now.utilization)} %</b> · ${formatNumber(now.vram_gb)}/${Math.round(now.vram_max_gb)} GB<span class="extra"> · ${Math.round(now.temp)} °C</span>`;
    if (j.tokens_total != null) {   // all tokens ever generated through this app (benchmark + chat)
      const tok = el("span", { class: "gpu-tokens", title: `Insgesamt ${j.tokens_total.toLocaleString(locale())} Token erzeugt – alle Benchmarks und Chats seit Beginn, auch gelöschte Ergebnisse` },
        el("span", { class: "divider" }), el("b", {}, new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(j.tokens_total)), el("span", {}, "Token gesamt"));
      $("#gpu-text").append(tok);
    }
    if (hist.length > 1) {
      const t0 = hist[0][0], t1 = hist[hist.length - 1][0], x = (t) => ((t - t0) / Math.max(1, t1 - t0) * 120).toFixed(1), y = (v, max) => (25 - v / max * 23).toFixed(1);
      const line = hist.map((v, i) => (i ? "L" : "M") + x(v[0]) + " " + y(v[1], 100)).join("");
      $("#gpu .ln").setAttribute("d", line); $("#gpu .fl").setAttribute("d", line + "L120 26L0 26Z");
      $("#gpu .vr").setAttribute("d", hist.map((v, i) => (i ? "L" : "M") + x(v[0]) + " " + y(v[2], now.vram_max_gb || 1)).join(""));
    }
  } catch { $("#gpu").hidden = true; }
}
loadGpu(); setInterval(loadGpu, 2000);

/* figures of a task: image + description (the models get the description as text) */
function imagesOf(ds, a, compact = false) {
  if (!a.figures?.length) return null;
  return el("div", { class: "figures" + (compact ? " compact" : "") }, a.figures.map((b) => el("figure", {},
    el("img", { src: `image?dataset=${encodeURIComponent(ds)}&path=${encodeURIComponent(b.path)}`, alt: b.description, loading: "lazy", onclick: (ev) => largeImage(ev.target.src, b.description),
      onerror: (ev) => ev.target.replaceWith(el("div", { class: "small" }, "(Bild fehlt)")) }),
    compact ? null : el("figcaption", {}, b.description))));
}
function largeImage(src, text) {
  const f = $("#dialog"); flow.isOpen = null;
  f.replaceChildren(el("div", { class: "dlg-header" }, el("div", {}, el("h2", {}, "Abbildung"), el("small", {}, "Die Modelle bekommen die Beschreibung als Text.")),
    el("button", { class: "close", title: "Schließen (Esc)", html: ic("x"), onclick: () => f.close() })),
    el("div", { class: "dlg-body" }, el("img", { src, style: "max-width:100%;border-radius:12px;background:#fff" }), el("p", { style: "margin:0;font-size:14.5px" }, text)));
  if (!f.open) f.showModal();
}
