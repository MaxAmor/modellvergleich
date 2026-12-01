# Glossary – binding rename map for the English refactor (phase 2)

All code identifiers, comments, docstrings, log messages, file names, API routes, JSON fields and storage keys
become English. Phase‑2 agents must use exactly the names below for everything that crosses a file boundary;
names that stay inside one file may be chosen freely (clear English, no abbreviations like `d`, `x`, `ds2`).

## What stays German

- **UI text** shown to people (the app's source language): strings in `app.html`, `setup.html`, `model_view.js`,
  messages returned to the browser for display (`{"error": "…"}` text), prompts sent to the models.
- **`i18n.js` dictionary keys** (German source text → English). Values stay English. Only the code around it is renamed.
- **Dataset content**: questions, answers, rubric text, demo dataset texts, subject folder names of the demo data
  (`daten/deutsch`, `…/mathe`) are content and are only moved (see files), not translated.
- **Model output** stored in results (`answer`, `raw`, `feedback`, …) – values are unchanged.
- The product name **Modellvergleich**.

## Files and modules

| old | new | notes |
|---|---|---|
| `server.py` | `server.py` | unchanged name |
| `arena/` | `arena/` | package name stays (English word) |
| `arena/herausforderer.py` | `arena/benchmark.py` | runs, results, datasets, run history |
| `arena/kern.py` | split: `arena/ollama.py` + `arena/grading.py` | `ollama.py`: HTTP client (`post`, `get`, `chat`, limits, capabilities, unload); `grading.py`: grading datasets (load entries, prompts, grade, metrics) |
| `arena/fragen.py` | `arena/questions.py` | question datasets: parse, map columns, ask, score |
| `arena/pruefer.py` | `arena/grader.py` | cloud AI grader |
| `arena/ladepruefung.py` | `arena/load_check.py` | can Ollama load a model? |
| `arena/innen.py` / `arena/innen.js` | `arena/model_view.py` / `arena/model_view.js` | "Blick ins Modell" |
| `arena/einstellungen.py` | `arena/settings.py` | |
| `arena/datenbanken.py` | `arena/databases.py` | |
| `arena/importe.py` | `arena/imports.py` | |
| `arena/werkzeuge.py` | `arena/tools.py` | calculator, SymPy, code test |
| `arena/downloads.py`, `arena/gpu_status.py` | unchanged | |
| `arena/einrichtung.html` | `arena/setup.html` | served at `/setup` (keep `/einrichtung` as redirect) |
| `arena/sprache.js` | `arena/i18n.js` | served at `/i18n.js` |
| `daten/` (demo dataset) | `demo_data/` | files inside renamed, see "Dataset files" |
| `vorlagen/` | `templates/` | |
| `werkzeuge/pruefe_leaks.sh` | `scripts/check_leaks.sh` | update the pre-commit hook in the same commit; keep a one-line shim at the old path for existing clones |

Environment variables: read the new name first, fall back to the old one (deployed `.env` files stay valid).

| old | new |
|---|---|
| `DATEN_DIR` | `DATA_DIR` |
| `HERAUSFORDERER_DIR` | `RESULTS_DIR` |
| `ERLAUBTE_HOSTS` | `ALLOWED_HOSTS` |
| `PRUEFER_URL`, `PRUEFER_MODELL`, `PRUEFER_API_KEY` | `GRADER_URL`, `GRADER_MODEL`, `GRADER_API_KEY` (`OPENROUTER_API_KEY` stays) |
| `OLLAMA_URL`, `GPU_NAME`, `GPU_STATUS_URL`, `HOST`, `PORT` | unchanged |

## Python: names used across modules

### `benchmark.py` (was `herausforderer.py`)

| old | new |
|---|---|
| `JOB` | `JOB` (dict keys see "Job status") |
| `starte(ds, modelle, modi, neu, grenzen, pruefer)` | `start_run(datasets, models, modes, recompute, limits, use_grader)` |
| `stoppe()` | `stop_run()` |
| `status()` | `job_status()` |
| `ergebnisse(ds)` | `results(dataset_id)` |
| `datensaetze()` | `list_datasets()` |
| `lade(ds)` | `load_dataset(dataset_id)` |
| `ordner_von(ds)` | `dataset_folder(dataset_id)` |
| `slug(text)` | `slug(text)` |
| `aufgaben_liste(ds)` | `task_list(dataset_id)` |
| `speichere_upload`, `speichere_fragen_liste` | `save_upload`, `save_question_list` |
| `loesche_datensatz`, `loesche_eintraege`, `stelle_wieder_her` | `delete_dataset`, `delete_entries`, `restore_entries` |
| `loesche_ergebnis(ds, tag)` | `delete_result(dataset_id, model)` |
| `alles_loeschen()` | `delete_everything()` |
| `laeufe()`, `lauf_ergebnisse(id)`, `lauf_loeschen(id)` | `list_runs()`, `run_results(run_id)`, `delete_run(run_id)` |
| `alte_laeufe_rekonstruieren()` | `reconstruct_legacy_runs()` |
| `MODI`, `FRAGEN_MODI` | `GRADING_MODES`, `QUESTION_MODES` |
| `Ladefehler` (exception) | `LoadError` |

### `ollama.py` + `grading.py` (were `kern.py`)

| old | new | module |
|---|---|---|
| `_post`, `_get` | `post`, `get` (public now) | ollama |
| `chat(modell, nachrichten, schema, think, max_tokens)` | `chat(model, messages, schema, think, max_tokens)` | ollama |
| `OPTIONEN` | `BASE_OPTIONS` | ollama |
| `GRENZEN`, `GRENZEN_STANDARD`, `GRENZEN_BEREICH` | `LIMITS`, `DEFAULT_LIMITS`, `LIMIT_RANGE` (keys `direct`, `reasoning`) | ollama |
| `setze_grenzen`, `kontext` | `set_limits`, `context_size` | ollama |
| `kann_bilder`, `kann_denken` | `supports_images`, `supports_thinking` | ollama |
| `entlade_alle` | `unload_all` | ollama |
| `ollama_url` | `ollama_url` (lives in settings) | settings |
| `token_summe` | `sum_tokens` | ollama |
| `MODELLE` | `BASE_MODELS` | grading |
| `DATEN` | `DEMO_DATA` | grading |
| `lade_eintraege` | `load_entries` | grading |
| `baue_prompt`, `prompt_blind`, `prompt_loesen`, `json_schema` | `build_prompt`, `prompt_blind`, `prompt_solve`, `json_schema` | grading |
| `bewerte_muster`, `bewerte_blind`, `loesen` | `grade_with_solution`, `grade_blind`, `solve` | grading |
| `kennzahlen` | `metrics` | grading |
| `NOTEN_TEXT`, `TRICK_SCHWELLE` | `GRADE_TEXT`, `TRAP_THRESHOLD` | grading |
| `_im_ordner` | `inside_folder` | grading |

### `questions.py` (was `fragen.py`)

| old | new |
|---|---|
| `lese`, `normalisiere`, `normalisiere_mit`, `zuordnung_raten` | `read_rows`, `normalize`, `normalize_with`, `guess_mapping` |
| `werte(f, ist)` | `score(question, answer)` |
| `gewaehlte_option` | `chosen_option` |
| `lies_antwort` | `parse_answer` |
| `beantworte` | `answer_question` |
| `prompt` | `build_prompt` |
| `MIT_PRUEFER` | `USE_GRADER` |
| `SCHEMA`, `SYSTEM` | `SCHEMA`, `SYSTEM_PROMPT` |

### `grader.py` (was `pruefer.py`)

`schluessel`→`api_key`, `modell`→`model`, `stand`→`status`, `gesperrt`→`locked_reason`, `SPERRE`→`LOCK`,
`urteil_frage`→`judge_answer`, `pruefe`→`review_grading`, `pruefe_chat`→`review_chat`, `_anfrage`→`request`.

### `load_check.py` (was `ladepruefung.py`)

`art`→`classify` (values below), `architektur`→`architecture`, `ladefehler_grund`→`reason`, `version`→`installed_version`,
`neueste`→`latest_version`, `update_verfuegbar`→`update_available`, `mitgeliefert`→`is_bundled`, `info`→`info`,
`merke`→`remember_failure`, `vergiss`→`remember_success`, `laedt`→`loads`, `alle`→`known_failures`,
`pruefe`→`probe`, `nachpruefen`→`probe_in_background`, `LADEFEHLER`→`LOAD_ERROR_MARKERS`.

### `model_view.py` (was `innen.py`)

`aufbau`→`architecture`, `LIVE`→`LIVE`, `TOP`→`TOP_CANDIDATES`, `Abgebrochen`→`Aborted`,
`antwort_start`→`answer_started`, `token`→`token`, `antwort_ende`→`answer_finished`, `wertung`→`verdict`, `live`→`live_since`.

### `settings.py`, `tools.py`, `downloads.py`, `databases.py`, `imports.py`

settings: `lade`→`load`, `get`→`get`, `speichere`→`save`, `oeffentlich`→`public`, `pruefer_key`→`grader_key`,
`kaggle_zugang`→`kaggle_credentials`, `max_modell_gb`→`max_model_gb`, `zuruecksetzen`→`reset`, `DATEN_DIR`→`DATA_DIR`.
tools: `pruefe`→`check_answer`, `cas`→`cas`, `sympy_verfuegbar`→`sympy_available`, `_wert`/`_normalisiere`→`evaluate`/`normalize` (public).
downloads: `starte`→`start`, `abbrechen`→`cancel`, `entfernen`→`remove`, `liste`→`list_downloads`, `_nach_fertig`→`ON_FINISHED`.
gpu_status: `Messung`→`Sampler`, `verfuegbar`→`available`.

## HTTP API (new English routes only; the frontend is changed in the same step)

| old | new |
|---|---|
| `GET /api/status` | `GET /api/status` |
| `GET /api/einstellungen`, `POST /api/einstellungen` | `/api/settings` |
| `GET /api/arena?datensatz=` | `GET /api/benchmark?dataset=` |
| `POST /api/arena/start`, `/api/arena/stopp` | `/api/benchmark/start`, `/api/benchmark/stop` |
| `POST /api/arena/datensatz`, `/api/arena/datensatz-loeschen` | `/api/datasets/upload`, `/api/datasets/delete` |
| `POST /api/arena/eintraege-loeschen`, `/api/arena/eintraege-wiederherstellen` | `/api/datasets/entries/delete`, `/api/datasets/entries/restore` |
| `POST /api/arena/ergebnis-loeschen` | `/api/results/delete` |
| `POST /api/arena/lauf-loeschen` | `/api/runs/delete` |
| `GET /api/laeufe`, `GET /api/lauf?id=` | `GET /api/runs`, `GET /api/runs/detail?id=` |
| `GET /api/datensatz?…` | `GET /api/datasets/content?…` |
| `GET /api/modelle`, `POST /api/modell/loeschen`, `POST /api/modell/pruefen` | `/api/models`, `/api/models/delete`, `/api/models/probe` |
| `GET /api/innen/aufbau?modell=`, `GET /api/innen/live?seit=` | `/api/model-view/architecture?model=`, `/api/model-view/live?since=` |
| `GET /api/pruefer/stand`, `POST /api/pruefer`, `POST /api/pruefer-chat` | `/api/grader/status`, `/api/grader/review`, `/api/grader/review-chat` |
| `POST /api/frage`, `POST /api/pipeline`, `POST /api/chat` | `/api/question`, `/api/pipeline`, `/api/chat` |
| `GET /api/downloads`, `POST /api/download/abbrechen`, `/api/download/entfernen` | `/api/downloads`, `/api/downloads/cancel`, `/api/downloads/remove` |
| `/api/einrichtung/ollama`, `…/suche`, `…/pull`, `…/gpu-test`, `…/gpu-status`, `…/pruefer-test`, `…/zuruecksetzen` | `/api/setup/ollama`, `/api/setup/search`, `/api/setup/pull`, `/api/setup/gpu-test`, `/api/setup/gpu-status`, `/api/setup/grader-test`, `/api/setup/reset` |
| `/api/hf/suche`, `/api/hf/dateien`, `/api/hf/vorschlaege`, `/api/hf/laden` | `/api/hf/search`, `/api/hf/files`, `/api/hf/suggestions`, `/api/hf/download` |
| `/api/import/datei`, `…/url`, `…/sqlite`, `…/db`, `…/db/arten`, `…/hf`, `…/hf/splits`, `…/hf/vorlagen`, `…/kaggle`, `…/kaggle/suche`, `…/kaggle/dateien`, `…/kaggle/vorlagen`, `…/uebernehmen` | `/api/import/file`, `/url`, `/sqlite`, `/db`, `/db/kinds`, `/hf`, `/hf/splits`, `/hf/templates`, `/kaggle`, `/kaggle/search`, `/kaggle/files`, `/kaggle/templates`, `/apply` |
| `GET /api/gpu`, `/api/logo`, `/api/standard-system` | `/api/gpu`, `/api/logo`, `/api/default-system-prompt` |
| `/einrichtung`, `/sprache.js`, `/innen.js` | `/setup` (old path → 302), `/i18n.js`, `/model_view.js` |

Error body: `{"fehler": …}` → `{"error": …}` everywhere (frontend `api()` reads `error`).

## JSON fields

### Job status (`/api/benchmark`.job, `JOB`)
`laeuft`→`running`, `stoppt`→`stopping`, `ende`→`outcome` (`fertig/angehalten/fehler`→`finished/stopped/failed`),
`fehler`→`error`, `datensatz`→`dataset`, `datensaetze`→`datasets`, `ds_nr`→`dataset_index`, `modelle`→`models`,
`modi`→`modes`, `nr`→`model_index`, `modell`→`model`, `modus`→`mode`, `i`→`done`, `n`→`total`, `grenzen`→`limits`,
`pruefer`→`use_grader`, `lauf_id`→`run_id`, `live`→`live`, `tok_lauf`→`run_tokens`, `rest_s`→`seconds_left`, `start`/`start_i` → `started_at`/`done_at_start`.
`live` object: `modell`→`model`, `phase`, `n`→`answers`, `richtig`→`correct`, `tok`→`tokens`, `gen`→`gen_seconds`,
`sek`→`seconds`, `verlauf`→`history`, `letzte`→`last` (`titel`→`title`, `ok`, `gueltig`→`valid`, `sek`→`seconds`, `tok`→`tokens`, `tok_s`, `extra`).

### Modes and scoring values (stored)
Modes: `antwort`→`direct`, `denken`→`reasoning`, `rechner`→`tools` (question datasets); `blind`→`blind`,
`werkzeuge`→`with_tools`, `muster`→`with_solution`, `bild`→`with_image`, `denken`→`reasoning` (grading datasets).
Scoring kinds (`wertung`→`scoring`): `auswahl`→`choice`, `zahl`→`number`, `enthaelt`→`contains`, `exakt`→`exact`, `ki`→`free`.
Limit kinds (`grenze_art`→`limit_kind`): `antwort`→`direct`, `denken`→`reasoning`.

### Result file `<data>/results/<dataset>/<model>.json` (was `<data>/arena/…`)
Top: `modell`→`model`, `datensatz`→`dataset`, `laeufe`→`modes` (mode → entry id → answer), `gestartet`→`started_at`,
`fertig`→`finished_at`, `vram_gb`, `loesungen`→`solutions`, `hinweise`→`notes`, `grenzen`→`limits`,
`ladefehler`→`load_error`, `ladefehler_ollama`→`load_error_ollama`.
Answer (question datasets): `gueltig`→`valid`, `antwort`→`answer`, `richtig`→`correct`, `wertung`→`scoring`,
`erklaerung`→`explanation`, `geschaetzt`→`estimated`, `sekunden`→`seconds`, `rechnungen`→`calculations`,
`hinweis`→`note`, `abgeschnitten`→`truncated`, `grenze`→`limit`, `grenze_art`→`limit_kind`, `tokens_aus`→`tokens_out`,
`tokens_ein`→`tokens_in`, `gen_s`, `denk_tokens`→`thinking_tokens`, `lauf`→`run`.
Answer (grading datasets): `gueltig`→`valid`, `punkte`→`points`, `note`→`grade`, `note_modell`→`grade_model`,
`feedback`, `tipp`→`tip`, `sekunden`→`seconds`, `abbildung`→`figure`, `roh`→`raw`, plus the token/limit/run fields above.
Aggregates in `/api/benchmark` (`modi.<mode>.gesamt`→`modes.<mode>.summary`): `anzahl`→`count`, `treffer`→`accuracy`,
`fast`→`within_one`, `gueltig`→`valid_share`, `sekunden`→`seconds`, `tokens_aus`→`tokens_out`, `tokens_ein`→`tokens_in`,
`tokens_je`→`tokens_per_answer`, `tok_s`, `abgeschnitten`→`truncated`, `geschaetzt`→`estimated`,
`denkt_anteil`→`thinking_share`, `denk_tokens_je`→`thinking_tokens_per_answer`, `denk_gezaehlt`→`thinking_counted`,
`rechnungen`→`calculations`, `ohne_werkzeug`→`without_tool`; `themen`→`topics`, `tricks`→`traps` (`abgewehrt`→`resisted`).
Per result row: `ergebnisse`→`results`, `erledigt`→`done`, `antworten`→`answers`, `ladefehler`→`load_error`.

### Run history `<data>/runs.json` (was `laeufe.json`)
`id`, `start`→`started_at`, `ende`→`outcome`, `ende_zeit`→`ended_at`, `datensaetze`→`datasets`, `modelle`→`models`,
`modi`→`modes`, `grenzen`→`limits`, `pruefer`→`use_grader`, `neu`→`recompute`, `n`→`total`, `vorher`→`done_before`,
`i`→`done`, `tok`→`tokens`, `fehler`→`error`, `rekonstruiert`→`reconstructed`. Reconstructed ids `alt-YYYY-MM-DD` → `legacy-YYYY-MM-DD`.
Run detail: `lauf`→`run`, `datensaetze`→`datasets`, `zeilen`→`rows`, `typ` (`fragen/bewertung`)→`kind` (`questions/grading`).

### Load failures `<data>/load_failures.json` (was `ladefehler.json`)
`art`→`kind` (`update/kein_chat/fehlt/laden`→`needs_update/not_chat/missing/not_loadable`), `grund`→`reason`,
`architektur`→`architecture`, `ollama`→`ollama_version`, `zeit`→`time`, `ok`.

### Settings `<data>/settings.json` (was `einstellungen.json`)
`eingerichtet`→`setup_done`, `ollama_url`, `vram_gb`, `gpu_name`, `pruefer_url`→`grader_url`, `pruefer_modell`→`grader_model`,
`pruefer_key`→`grader_key`, `modelle_verwalten`→`manage_models`, `eigener_code`→`run_code`, `werkzeug_rechner`→`tool_calculator`,
`werkzeug_sympy`→`tool_sympy`, `demo`→`show_demo`, `kaggle_nutzer`→`kaggle_user`, `kaggle_key`, `gpu_status_url`.
Public extras: `pruefer_key_gesetzt`→`grader_key_set`, `pruefer_key_aus_umgebung`→`grader_key_from_env`, `kaggle_gesetzt`→`kaggle_set`.

### Model-view live entries
`typ`→`kind` (`start/t/ende/wertung`→`start/token/end/verdict`), `s`→`seq`, `t`→`text`, `p`→`logprob`, `alt`→`alternatives`,
`d`→`thinking`, `z`→`time`, `titel`→`title`, `denken`→`reasoning`, `verpasst`→`missed`, `ok`, `text`;
response: `seq`, `boot`, `eintraege`→`entries`, `luecke`→`gap`, `jetzt`→`now`, `laeuft`→`running`.
Architecture: `modell`→`model`, `architektur`→`architecture`, `parameter`→`parameters`, `groesse`→`size_label`,
`quantisierung`→`quantization`, `quant_mix`, `schichten_anzahl`→`layer_count`, `breite`→`width`, `ffn_breite`→`ffn_width`,
`koepfe`→`heads`, `kopf_dim`→`head_dim`, `kontext_max`→`max_context`, `wortschatz`→`vocabulary`, `sliding_window`,
`experten`→`experts`, `experten_aktiv`→`experts_active`, `ssm`, `full_attention_interval`, `einbettung`→`embedding`,
`ausgabe`→`output` (`gebunden`→`tied`), `schichten`→`layers` (`nr`→`index`, `typ`→`kind` with `attention/lokal/linear/ssm`
→`attention/sliding/linear/ssm`, `koepfe`→`heads`, `kv_koepfe`→`kv_heads`, `parameter`→`parameters`, `quant`, `moe`,
`geteilter_experte`→`shared_expert`, `tensoren`→`tensors` with `name`, `typ`→`type`, `form`→`shape`, `parameter`→`parameters`);
parameter groups `attention/ssm/ffn/norm/sonst`→`…/other`.

### Grader status (`/api/grader/status`)
`gesetzt`→`key_set`, `modell`→`model`, `anbieter`→`provider`, `gesperrt`→`locked_reason`, `guthaben`→`credit` (`limit`, `rest`→`remaining`, `verbraucht`→`used`).

### Dataset files
Question dataset `fragen.json`→`questions.json`: `meta` (`name`, `typ`→`kind`), `fragen`→`questions` with `id`, `frage`→`question`,
`antwort`→`answer`, `optionen`→`options`, `wertung`→`scoring`, `thema`→`topic`, `kontext`→`context`, `bild`→`image`.
`datensatz.json`→`dataset.json` (`name`). Grading datasets: `aufgaben.json`→`tasks.json` (`aufgaben`→`tasks`: `thema`→`topic`,
`klasse`→`grade_level`, `aufgabentyp`→`task_type`, `aufgabe`→`task`, `hinweis`→`hint`, `max_punkte`→`max_points`,
`abbildungen`→`figures` (`datei`→`file`, `beschreibung`→`description`), `schuelerantworten`→`student_answers` (`antwort`→`answer`));
`meta` (`fach`→`subject`, `fach_id`→`subject_id`, `sprache`→`language`, …). `referenz.json`→`reference.json` (`loesungen`→`solutions`:
`musterloesung`→`model_solution`, `bewertungskriterien`→`rubric`, `bewertungen`→`gradings` (`antwort_id`→`answer_id`,
`punkte`→`points`, `referenz_feedback`→`reference_feedback`), `loesungsvarianten`→`solution_variants`).
**Uploads**: the importer keeps accepting the old German file and field names (users have such files) and converts them.

## Frontend

### localStorage (one-time copy old → new on page load, then delete old)
`mv-sprache`→`mv-language`, `mv-auswahl`→`mv-models`, `mv-ds`→`mv-dataset`, `mv-ds-auswahl`→`mv-datasets`,
`mv-fmodi`→`mv-question-modes`, `mv-grenzen`→`mv-limits`, `mv-ansicht`→`mv-run-panels`, `mv-innen-ansicht`→`mv-model-view`,
`mv-rang-modus`→`mv-ranking-mode`, `mv-rang-sicht`→`mv-ranking-view`, `mv-pruefer`→`mv-grader`, `mv-chatmodell`→`mv-chat-model`,
`mv-system`→`mv-system-prompt`, `mv-db`→`mv-db`, `mv-logos`→`mv-logos`.

### JS globals and shared helpers
`S`→`state`, `AR`→`bench`, `CH`→`chat`, `DT`→`dataTab`, `MD`→`modelsTab`, `MW`→`modelWindow`, `AW`→`entries`,
`AB`→`flow`, `DLS`/`DLW`→`downloads`/`setupDownloads`, `SPRACHE` (window)→`I18N` (`t`, `code`, `locale`, `setze`→`set`, `offen`→`untranslated`),
`Innen`→`ModelView`, `LOC()`→`locale()`, `zahl`→`formatNumber`, `pz`→`formatPercent`, `el`→`el`, `$`→`$`, `api`→`api`,
`tausche`→`replaceIfChanged`, `zeige`→`showTab`, `zeichne*`→`render*` (e.g. `zeichneArena`→`renderBenchmark`,
`zeichneRangliste*`→`renderRanking*`, `zeichneLaeufe`→`renderRuns`, `zeichneLauf`→`renderProgress`), `toast`→`toast`,
`name`→`modelName`, `modellAv`→`modelAvatar`, `MODI`→`MODES`, `RANG_GRUPPEN`→`RANKING_GROUPS`, `WERTUNG_TEXT`→`SCORING_TEXT`.
Global constants in UPPER_CASE English; functions in camelCase English.

### DOM ids and CSS classes
Tab sections: `s-vergleich`→`tab-benchmark`, `s-chat`→`tab-chat`, `s-modelle`→`tab-models`, `s-daten`→`tab-data`.
`ar-links`/`ar-rang`/`ar-lauf`/`ar-innen`→`bench-side`/`bench-ranking`/`bench-progress`/`bench-model-view`;
`ch-*`→`chat-*`, `dt-*`→`data-*`, `md-*`→`models-*`, `dl-*`→`dl-*`, `einst-fenster`→`settings-window`, `zahnrad`→`settings-button`,
`schritte`→`steps`, `karte`→`step-card`, `fenster`→`dialog`.
CSS prefixes: `al-` (progress)→`progress-`, `in-` (model view)→`mv-`, `lauf-`→`run-`, `ma-`→`pick-`, `mw-`→`modelwin-`,
`pw-`→`grader-choice-`, `le-`→`run-settings-`, `rang`→`ranking`, `knopf`→`btn`, `marke`→`badge`, `balken`→`bar`,
`fortschritt`→`progress-bar`, `leerzustand`→`empty-state`, `glas`→`glass`, `klein`→`small`. Other German class names: translate literally.

## Data migration (one-time, on server start)

1. Runs before the HTTP server starts and only when no run is active (same place as the legacy-run reconstruction).
2. Marker: `<data>/schema.json` with `{"version": 2}`. Version 1 = today's German layout (no marker). If version ≥ 2 → do nothing.
3. **Backup first**: copy the whole data dir (except backups and Ollama blobs) to `<data>/backup-before-english-<YYYYmmdd-HHMMSS>/`;
   abort the migration (keep serving the old layout read-only is NOT supported → log an error and exit) if the copy fails.
4. Rename files/folders: `einstellungen.json`→`settings.json`, `laeufe.json`→`runs.json`, `ladefehler.json`→`load_failures.json`,
   `arena/`→`results/`, dataset folders: `fragen.json`→`questions.json`, `datensatz.json`→`dataset.json`,
   `aufgaben.json`→`tasks.json`, `referenz.json`→`reference.json`.
5. Rewrite every JSON with the field maps above (keys and the enumerated values: modes, scoring, limit kinds, outcomes,
   load-failure kinds, reconstructed run ids). Unknown keys are kept unchanged. Write via temp file + rename.
6. Write the marker last. Re-running is a no-op (idempotent); a crash mid-way leaves no marker, so the next start
   restores from nothing but simply re-applies the (idempotent) key mapping to already-converted files.
7. Log one line: how many files were converted and where the backup is.
8. Tests: a fixture data dir in the old layout (copy of what `tests/` creates today) must convert, and all characterization
   tests must pass against the new names.

## Backend additions and deviations (phase 2 backend)

The table above did not cover every payload. The backend makes **all** API fields English; these are the names it uses
(request fields in the same words). Values that the UI compares as codes stay as they are and are listed explicitly.

**Files/folders added to the map**: `<data>/datensaetze/`→`datasets/`, `<data>/papierkorb/`→`trash/`; `vorlagen/beispiel.*`→`templates/example.*`;
new modules `arena/datasets.py`, `run_history.py`, `migration.py`, `hardware.py`, `huggingface.py`, `catalog.py` (split out of
`herausforderer.py` and `server.py`). Dataset meta also maps `lizenz`→`license`, `hinweis`→`note`, schema `…aufgaben/1`→`…tasks/1`,
`…referenz/1`→`…reference/1`; student answers `falle`→`trap`; own solutions in result files `loesung/endergebnis/testeingaben`→`solution/final_result/test_inputs`.
Env: `CHECK_OLLAMA_UPDATES=0` disables the GitHub release check (tests, offline).

**Routes**: as in the table, plus `/bild?ds=&pfad=`→`/image?dataset=&path=`, `/vorlage/…`→`/templates/example.csv|.jsonl` and
`/templates/<subject>/tasks.json|reference.json`, `/static/<name>.js|.css` (split frontend files). `POST /api/grader/review` is not provided:
the old `/api/pruefer` had no handler (dead), and `grader.review_grading` had no caller – removed.

**Status** `/api/status`: `ok, models, vision, extra[{tag, size_gb, parameters, quantization, family}], gpu, use_grader` (a grader key is set),
`setup_done, ollama{version, latest, update, bundled}, load_error{<tag>: failure record}, error`. `latest` comes from a background cache only.
**Settings** GET adds `base_models[{tag, name, gpu_class, gpu_class_short, target_gb}], max_model_gb, detected{name, vram_gb, estimated, vendor,
source, others[{name, vram_gb, kind: amd-apu|intel-card|intel-igpu}]}, sympy_available`; POST also takes `grader_key_delete`, `kaggle_delete`.
**Benchmark start** body: `datasets, dataset, models, modes, recompute, limits, use_grader`, optional `resume_run_id` (restart continues that run entry).
`job.live.phase` values stay `laedt`/`antwortet`. **Dataset list** items: `id, name, own, kind (questions|grading), subjects, tasks, answers,
scorings, images, free_answers, error`. **Upload** files: `{name, content}` / `{name, image}` / `{name, text}` (old `inhalt`/`bild` accepted).
**Dataset content** tasks: questions = dataset fields + `kind: "question"`, `figures`; grading = `id, subject, topic, grade_level, task_type, hint,
max_points, model_solution, rubric, task, figures[{path, description}], answers[{id, answer, trap, reference{points, grade, feedback}}]`.
**Entries delete** → `{token, deleted, …descriptor}`; **runs delete** → `{deleted}`.
**Models** `/api/models`: `models[{tag, family, parameters, quantization, format, capabilities, context, layers, architecture, experts, experts_active,
file_gb, error, loaded{vram_gb, total_gb}, date, outdated, duplicates, successor, load_error}], ollama`.
**Downloads**: `model, title, status, completed, total, fraction, speed, seconds_left, step, error, detail, started_at, ended_at`;
status values stay `wartet/laeuft/fertig/fehler/abgebrochen`.
**Hugging Face**: search `{results[{id, downloads, parameters, q4_gb, vision, license, tight, date}], too_large, blocked}`, sort values stay
`beliebt/trend/neu`; files `{repo, files[{file, quant, gb, fits, tight}], vision, hidden, license}`; suggestions `[{id, vendor, reason_text,
parameters, q4, vision, license, downloads, date}]`; download body `{repo, quant, title}`.
**Setup**: search `{current, candidates[{url, ok, version, models, error}], in_container}`; gpu-status `{ok, name, vram_max_gb, utilization, error}`;
gpu-test `{model, seconds, total_gb, vram_gb, gpu_share}`; grader-test `{ok, answer, seconds}`; reset body `{confirmation}`; pull body `{model, title}`.
**Imports**: preview `{import_id, source, count, total, columns, rows, suggestion}`; mapping keys `question, answer, options, topic, context, id,
image, scoring` (German keys accepted); file import body `{name, data|text, images[{name, image}]}` → `{kind: sqlite|saved|preview, sqlite_id, tables,
name, dataset, preview}`; sqlite `{sqlite_id, table, query}`; hf `{dataset, config, split, count}`; kaggle `{ref, file}`, search `{q, sort}` →
`{results[{ref, title, subtitle, size, downloads, votes, license, updated}]}`, files `{ref, files[{name, size, readable}]}`; templates
`{templates[{…, title, info}]}`; apply `{import_id, name, mapping, count}`. DB kinds `{kinds[{id, name, group, family, port, fields, labels,
placeholders, hint, ssl}]}`, request `kind` + form fields `host, port, database, user, password, ssl, query, uri, url, account, token, warehouse,
schema, role, collection` (German names accepted).
**Grader review-chat** body `{question, answers{model: text}, reference, image}` → `{model, seconds, cost, conclusion, ranking, letters,
reviews{<model>: {correctness, helpfulness, reference, comment, letter, summary}}}`.
**Chat** body `{model, messages, think, system, system_mode, temperature}`; first line `{before{loaded, unloaded, images, messages, think, options,
system, model, url}}`, then Ollama's lines, last line `{after{vram_gb, total_gb, context, kept_until}}`.
**Question / pipeline streams**: events `{node, status, short, seconds, input, output}`; node ids (`frage, abbildung, antworten, wertung, laden, loesen,
werkzeug, bewerten, note, ergebnis, referenz, vergleich`) and status values (`laeuft, fertig, fehler, aus`) stay; the last line is
`{done: true, result, reference?, error?}`. Question body `{model, dataset, question_id, image, think}`; result adds `expected, image, label`;
`wertung` output `{expected, actual, scoring, explanation, estimated}`. Pipeline body `{model, dataset, task_id, answer_id, answer, think, image,
solve, with_tools, model_solution, examples, ocr}`; result = grading answer fields + `max_points, image`; `reference` = `{points, grade, feedback}`;
tool output `{tool, findings[{ok, text}], summary}`; own solution `{solution, final_result, code, test_inputs, seconds}`.
**Run reconstruction** (answers without `run`): one `legacy-YYYY-MM-DD` run per day, where the day is the answer's own timestamp (`time`)
if it has one, else the day the result file was started (`started_at`), else the file's modification day.
