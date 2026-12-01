"use strict";
// Safe Markdown → DOM rendering with KaTeX formulas.
// Classic script: shares the global scope with the other files in arena/static/ (load order: see app.html).
/* ---------- Markdown → DOM (safe: only elements and text nodes, never innerHTML) ---------- */
// formulas ($…$, $$…$$, \(…\), \[…\]) with KaTeX (bundled, no internet needed); without KaTeX the text stays
const FORMULA_RE = /\$\$([^$]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;
function renderFormula(tex, block, raw) {
  if (!window.katex) return document.createTextNode(raw);
  const sp = el("span");
  tex = tex.replace(/(\d),(?=\d)/g, "$1{,}");   // German decimal comma without spacing
  try { katex.render(tex, sp, { throwOnError: false, displayMode: block, strict: "ignore" }); } catch { return document.createTextNode(raw); }
  return sp;
}
function withFormulas(t, next = (x) => [document.createTextNode(x)]) {
  const parts = []; let i = 0, m; FORMULA_RE.lastIndex = 0;
  const re = new RegExp(FORMULA_RE.source, "g");
  while ((m = re.exec(t))) {
    if (m.index > i) parts.push(...next(t.slice(i, m.index)));
    parts.push(renderFormula(m[1] ?? m[2] ?? m[3] ?? m[4], m[1] != null || m[2] != null, m[0]));
    i = re.lastIndex;
  }
  if (i < t.length) parts.push(...next(t.slice(i)));
  return parts;
}
function markdownToDom(text) {
  text = String(text || "").replace(/\$\$([\s\S]+?)\$\$/g, (m, x) => "$$" + x.replace(/\n/g, " ") + "$$").replace(/\\\[([\s\S]+?)\\\]/g, (m, x) => "\\[" + x.replace(/\n/g, " ") + "\\]");
  const inline = (t) => withFormulas(t, inlineMarkdown);
  const inlineMarkdown = (t) => {   // **bold**, *italic*, `code`, [text](https://…)
    const parts = [], re = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_)|(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))/g;
    let i = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > i) parts.push(document.createTextNode(t.slice(i, m.index)));
      if (m[1]) parts.push(el("code", {}, m[1].slice(1, -1)));
      else if (m[2]) parts.push(el("strong", {}, ...inline(m[2].slice(2, -2))));
      else if (m[3]) parts.push(el("em", {}, ...inline(m[3].slice(1, -1))));
      else if (m[4]) parts.push(el("a", { href: m[5], target: "_blank", rel: "noopener noreferrer" }, m[4].slice(1, m[4].indexOf("]"))));
      i = re.lastIndex;
    }
    if (i < t.length) parts.push(document.createTextNode(t.slice(i)));
    return parts;
  };
  const rows = String(text || "").replace(/\r/g, "").split("\n"), out = [];
  let k = 0;
  while (k < rows.length) {
    const z = rows[k];
    if (/^\s*```/.test(z)) {   // code block (also while still open during streaming)
      const code = []; k++;
      while (k < rows.length && !/^\s*```/.test(rows[k])) code.push(rows[k++]);
      k++; out.push(el("pre", {}, el("code", {}, code.join("\n")))); continue;
    }
    const h = z.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (h) { out.push(el("h" + Math.min(6, h[1].length + 2), {}, ...inline(h[2].replace(/\s#+\s*$/, "")))); k++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(z)) { out.push(el("hr")); k++; continue; }
    if (/^\s*>/.test(z)) { const b = []; while (k < rows.length && /^\s*>/.test(rows[k])) b.push(rows[k++].replace(/^\s*>\s?/, "")); out.push(el("blockquote", {}, ...markdownToDom(b.join("\n")))); continue; }
    if (/^\s*\|.*\|\s*$/.test(z) && k + 1 < rows.length && /^\s*\|?\s*:?-{2,}/.test(rows[k + 1])) {   // table
      const cells = (x) => x.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const header = cells(z); k += 2; const tableRows = [];
      while (k < rows.length && /^\s*\|.*\|\s*$/.test(rows[k])) tableRows.push(cells(rows[k++]));
      out.push(el("div", { class: "md-table" }, el("table", {}, el("tr", {}, header.map((c) => el("th", {}, ...inline(c)))), tableRows.map((r) => el("tr", {}, r.map((c) => el("td", {}, ...inline(c))))))));
      continue;
    }
    const li = z.match(/^\s*([-*+•]|\d+[.)])\s+(.*)$/);
    if (li) {   // list (numbered or bullets, indented sub-items one level)
      const number = /\d/.test(li[1]), list = el(number ? "ol" : "ul", number && parseInt(li[1]) !== 1 ? { start: parseInt(li[1]) } : {});
      while (k < rows.length) {
        const m = rows[k].match(/^(\s*)([-*+•]|\d+[.)])\s+(.*)$/);
        if (!m) { if (rows[k].trim() && /^\s{2,}/.test(rows[k]) && list.lastChild) { list.lastChild.append(document.createTextNode(" "), ...inline(rows[k].trim())); k++; continue; } break; }
        if (m[1].length >= 2 && list.lastChild) {
          let sublist = list.lastChild.querySelector(":scope > ul, :scope > ol");
          if (!sublist) { sublist = el(/\d/.test(m[2]) ? "ol" : "ul"); list.lastChild.append(sublist); }
          sublist.append(el("li", {}, ...inline(m[3])));
        } else list.append(el("li", {}, ...inline(m[3])));
        k++;
      }
      out.push(list); continue;
    }
    if (!z.trim()) { k++; continue; }
    const paragraph = [];
    while (k < rows.length && rows[k].trim() && !/^\s*(```|#{1,6}\s|>|([-*+•]|\d+[.)])\s)/.test(rows[k]) && !/^\s*\|.*\|\s*$/.test(rows[k])) paragraph.push(rows[k++]);
    if (!paragraph.length) { paragraph.push(rows[k++]); }
    const p = el("p");
    paragraph.forEach((a, n) => { if (n) p.append(el("br")); p.append(...inline(a)); });
    out.push(p);
  }
  return out;
}
