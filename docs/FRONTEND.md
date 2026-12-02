# Frontend layout

Plain HTML + classic scripts, no build step. UI text is German; `i18n.js` translates it in the browser.

| Path (served) | File | Content |
|---|---|---|
| `/` | `arena/app.html` | app page |
| `/setup` | `arena/setup.html` | setup wizard / settings (also shown in an iframe dialog from the app) |
| `/i18n.js` | `arena/i18n.js` | `window.I18N` (`code`, `locale`, `t`, `set`, `untranslated`), fires `i18n:change` |
| `/model_view.js` | `arena/model_view.js` | `window.ModelView` – live "Modell-Monitor" card |
| `/static/<name>.js`, `/static/<name>.css` | `arena/static/` | split scripts and styles (flat folder) |
| `/static/net_view.js` | `arena/static/net_view.js` | `window.NetView` – "Neuronales Netz" (Neural Net) card in the chat tab (`show(on)`, `ask()`, `stop()`), data from `/api/net/*` |

Script order in `app.html` (classic scripts sharing the global scope): `static/migrate_storage.js`, `i18n.js`, KaTeX,
`static/core.js`, `benchmark.js`, `models.js`, `chat.js`, `net_view.js`, `gpu.js`, `data.js`, `markdown.js`, `main.js` (starts the app), `model_view.js`.
`setup.html` loads `static/migrate_storage.js`, `i18n.js`, `static/setup.js`. MIME types: `text/javascript`, `text/css`.

## localStorage migration

`static/migrate_storage.js` runs first on both pages. For every old key of the glossary (`mv-sprache` … `mv-system`) it copies the
value to the new key (unless that exists already) and deletes the old key; values are translated where they are codes:
question modes (`antwort/denken/rechner` → `direct/reasoning/tools`), limit keys, run panel `innen` → `modelView`,
model view `schichten/entscheidungen` → `layers/decisions`, ranking mode/view, grader `an/aus` → `on/off`,
`mv-db` (`art` → `kind`, German form field names → English). Idempotent; does nothing when storage is blocked.

## Codes the server keeps German

Mapped once at the API boundary, the rest of the UI uses English codes:
download `status` (`wartet/laeuft/fertig/fehler/abgebrochen`, `models.js`/`setup.js` `fromServerDownload`),
question/pipeline stream `node` and `status` (`chat.js` `fromStreamEvent`), Hugging Face `sort` (`models.js` `HF_SORT_PARAM`),
database kind family `datei`. `/api/gpu` still answers with German keys (`jetzt`, `auslastung`, `verlauf`; `gpu.js` reads both).

## URL hashes

`#benchmark`, `#chat`, `#models`, `#data`, `#settings`, `#tools`, `#add-model`, `#import-hf|kaggle|link|db`;
setup sections `#connection`, `#hardware`, `#models`, `#test`, `#grader`, `#kaggle`, `#security`, `#reset`, wizard `#wizard`.
The old German hashes of the app page still work.

## Net view ("Neuronales Netz" / Neural Net)

`#chat-net` above the chat columns, switched by the chat option "Neuronales Netz" (`localStorage` `mv-net-view`). While it is on and a
single model is chosen, `chat.js` `sendToNet()` lets the NetView engine write the answer (no Ollama call). Hidden or scrolled away:
no polling and no drawing; switching off calls `/api/net/unload`. Model content (tokens, node names, values) carries `translate="no"`;
UI text is split into fixed text nodes so `i18n.js` can translate them (dictionary block "net view" + patterns).
Three views (`localStorage` `mv-net-mode`): `neurons` (trace backwards through `src`/`in` of the nodes, lines from `/api/net/contrib`,
per-neuron columns from `/api/net/pick`; in slow motion it follows the layer being computed), `grid` (overview squares), `depth`
(the overview squares as planes, drag to rotate). The info overlay has two games with the real numbers (add up a neuron, guess the token).
