# Tests

Standard library only – no pytest, no extra packages. Run everything from the project root.

## Unit and server tests

```sh
python3 -m unittest discover -s tests -t .
```

About 34 tests, ~12 s. They use a temporary data directory and a fake Ollama (`tests/fake_ollama.py`)
started in-process on a free port – no GPU, no network, no real models.

- `tests/environment.py` – shared setup: sets `DATA_DIR` / `OLLAMA_URL` / `CHECK_OLLAMA_UPDATES=0` before any `arena` module is
  imported, writes a tiny question dataset (or the old German data layout), and runs the real `server.py` as a subprocess (`AppServer`).
- `tests/test_units.py` – scoring (multiple choice, numbers, contains, exact, estimated free answers),
  JSON answer parsing, token limits, stream vs. non-stream equality, truncation detection and recompute,
  load-error classification, grader back-off, limit lock and closed HTTP errors, architecture read from the model file, live buffer,
  run resume and per-answer reconstruction day, data migration (backup, marker, idempotent) and conversion of German uploads.
- `tests/test_server.py` – a full run over HTTP (start, poll, results, run history, run detail, live tokens,
  architecture, resume, delete run, stop/validation errors, load errors, pages and redirects), migration of the old layout on server
  start and the reconstruction of legacy answers.

- `tests/test_net_view.py` – net view proxy: engine address (setting, Ollama host), conversation and limits sent to the engine,
  errors keep status and message, binary overview/values passed through unchanged with their checksum headers, the `/api/net/*`
  routes of the real server against `tests/fake_engine.py` (fake NetView engine with fixed values).

## End-to-end smoke test (browser)

```sh
node tests/e2e_smoke.mjs                 # needs Node ≥ 22 and Chromium (CHROMIUM=/path/to/chrome to override)
```

~25 s. Starts the fake Ollama, the server and headless Chromium, then in German and English: switches all tabs,
starts a run, checks the progress card, the model view (both views) and the runs view, and fails on JS exceptions
or on UI strings that are still German in the English UI (`window.SPRACHE.offen()`).

## Fake Ollama

`python3 tests/fake_ollama.py 11434` runs it standalone. Models: `fake:mini` (plain), `fake:thinker` (thinking
capability), `fake:always` (always thinks, no switch), `fake:broken` (load error: unknown architecture).
Every answer is `{"antwort": "B"}`; tokens carry fixed log-probabilities so results are deterministic.
