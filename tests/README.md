# Tests

Standard library only – no pytest, no extra packages. Run everything from the project root.

## Unit and server tests

```sh
python3 -m unittest discover -s tests -t .
```

About 22 tests, ~10 s. They use a temporary data directory and a fake Ollama (`tests/fake_ollama.py`)
started in-process on a free port – no GPU, no network, no real models.

- `tests/umgebung.py` – shared setup: sets `DATEN_DIR` / `OLLAMA_URL` before any `arena` module is imported,
  writes a tiny question dataset, and runs the real `server.py` as a subprocess (`AppServer`).
- `tests/test_einheiten.py` – grading (multiple choice, numbers, contains, exact, estimated free answers),
  JSON answer parsing, token limits, stream vs. non-stream equality, truncation detection and recompute,
  load-error classification, grader back-off and limit lock, architecture read from the model file, live buffer.
- `tests/test_server.py` – a full run over HTTP (start, poll, results, run history, run detail, live tokens,
  architecture, delete run, stop/validation errors, load errors) and the reconstruction of legacy answers.

## End-to-end smoke test (browser)

```sh
node tests/e2e_smoke.mjs                 # needs Node ≥ 22 and Chromium (CHROMIUM=/path/to/chrome to override)
```

~25 s. Starts the fake Ollama, the server and headless Chromium, then in German and English: switches all tabs,
starts a run, checks the progress card, the model view (both views) and the runs view, and fails on JS exceptions
or on UI strings that are still German in the English UI (`window.SPRACHE.offen()`).

## Fake Ollama

`python3 tests/fake_ollama.py 11434` runs it standalone. Models: `fake:mini` (plain), `fake:denker` (thinking
capability), `fake:immer` (always thinks, no switch), `fake:kaputt` (load error: unknown architecture).
Every answer is `{"antwort": "B"}`; tokens carry fixed log-probabilities so results are deterministic.
