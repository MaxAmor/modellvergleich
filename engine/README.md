# Blick-Engine – jede Zahl, die ein Modell berechnet

Ollama zeigt, welches Token ein Modell wählt, aber nicht, was dabei im Netz passiert. Die Blick-Engine rechnet mit **derselben
GGUF-Datei**, die Ollama schon heruntergeladen hat, und schreibt dabei **jeden Knoten des Rechengraphen** mit: die Aktivierungen
jedes Neurons, die Attention-Gewichte jedes Kopfes, den Gedächtnis-Zustand rekurrenter Schichten, die Experten-Wahl von
Mixture-of-Experts-Modellen und am Ende die Wahrscheinlichkeiten des nächsten Tokens. Nichts wird geschätzt oder simuliert.

Im Modellvergleich: Chat → Schalter **„Blick ins Netz“**. Aus = keine Anfrage, keine Rechnung, das Modell wird freigegeben.

## So funktioniert es

- **Alle Knoten:** llama.cpp ruft für jeden berechneten Knoten des ggml-Rechengraphen einen Callback auf (`cb_eval`). Die Engine
  kopiert dessen Werte in voller Genauigkeit (float32) – nur Sichten und Kopien desselben Speichers (VIEW, RESHAPE, PERMUTE, CPY …)
  lässt sie weg, weil sie keine neue Zahl enthalten.
- **Jedes Modell:** Schichten, Namen und Operationen kommen zur Laufzeit aus dem Graphen. Es gibt keinen Code für einzelne Modelle;
  alles, was llama.cpp laden kann, funktioniert – auch neue Modelle von Hugging Face. Getestet (2. 12. 2026) mit 15 Modellen aus
  6 Familien: Qwen 3.5 (2B, 4B, 9B; Gated-Delta-Net-Hybrid), Gemma 4 (E2B, E4B, 12B), LFM3 (Faltungs-Hybrid), Phi-4 mini,
  Granite 4 H (Mamba + Mixture of Experts), Llama-artige Modelle.
- **Attention-Gewichte sichtbar:** Flash-Attention verschmilzt die Attention zu einem Schritt, die Gewichte würden nie entstehen.
  Die Engine rechnet deshalb immer ohne Flash-Attention.
- **Nichts geht verloren:** Die Engine rechnet gierig (immer das wahrscheinlichste Token) und deterministisch. Schritte, die nicht
  mehr in den Arbeitsspeicher passen (`--ram-mb`), rechnet sie auf Anfrage aus denselben Token neu – ab dem nächsten gespeicherten
  Zwischenstand (alle 16 Token) – und vergleicht eine FNV-1a-Prüfsumme über jedes Byte jedes Knotens mit der Aufnahme. Die Ansicht
  zeigt, ob die Prüfsumme bitgleich ist. Gemessen: bitgleich auf CPU (auch mit anderer Thread-Zahl) und auf CUDA (RTX 3060).
- **Jede Linie ist ein echter Beitrag:** Für jedes Produkt mit einer Gewichtsmatrix (y = W·x) kennt die Engine die Matrix und
  den mitgeschriebenen Eingang. `/contrib` zerlegt ein Neuron y[j] in seine Beiträge W[j][i]·x[i] – die Gewichte liest sie dafür
  direkt aus der GGUF-Datei (im Original-Format, auch wenn llama.cpp sie im Speicher umgepackt oder auf die Grafikkarte gelegt hat)
  und rundet x genau so, wie llama.cpp es vor dem Skalarprodukt tut (Prozessor: q8_0/q8_K je nach Gewichtsformat, Grafikkarte: q8_1).
  Die Summe aller Beiträge trifft den Wert des Modells bis auf die Reihenfolge der float32-Additionen (gemessen am 2. 12. 2026 an allen
  Gewichtsprodukten von 15 Modellen, CPU und CUDA: meist ~1e-8 des Betrags, höchstens 1,5e-5). Ausnahme: Wählt die Grafikkarte für ein
  Produkt einen anderen Rechenweg (gesehen bei einem Q4_0-Modell, eine Matrix: 2e-3), zeigt die Ansicht die Abweichung als Zahl an.
- **Wenig Last:** Der Browser bekommt pro Token eine Übersicht (jeder Knoten als 8-Bit-Kästchen, große Knoten auf den Betrag-größten
  Wert einer Gruppe verdichtet, ~0,2–0,4 MB) höchstens etwa 6-mal pro Sekunde. Exakte Werte holt er nur für den Knoten, den man
  anklickt. Ist die Ansicht aus oder nicht sichtbar, fragt er nichts an. Ohne Anfrage gibt die Engine das Modell nach 2 Minuten frei.

Gemessen auf RTX 3060 (Qwen 3.5 2B, Q8_0): 122 Token/s ohne Mitschreiben, 17 Token/s mit allen Werten in voller Genauigkeit
(≈ 27 MB pro Token, davon ~19 MB Gedächtnis-Zustand der linearen Schichten).

## Bauen

Voraussetzungen: git, CMake ≥ 3.14, ein C++17-Compiler; für die Grafikkarte das CUDA-Toolkit (`nvcc`).

```sh
bash engine/build.sh          # mit CUDA, wenn nvcc gefunden wird, sonst CPU
CUDA=0 bash engine/build.sh   # nur CPU
```

Das Skript holt llama.cpp in der getesteten Version nach `engine/llama.cpp/` (nicht im Repo) und baut
`engine/llama.cpp/build/bin/llama-blick-engine`. Neuere Modell-Architekturen brauchen eine neuere llama.cpp-Version:
`LLAMA_REF=master bash engine/build.sh`.

## Starten

Auf dem Rechner, auf dem Ollama läuft (die Engine liest Ollamas Modelldateien):

```sh
engine/llama.cpp/build/bin/llama-blick-engine --host 0.0.0.0 --port 11436
```

| Option | Standard | Bedeutung |
|---|---|---|
| `--host`, `--port` | `127.0.0.1`, `11436` | Adresse der Engine. `0.0.0.0` nur im vertrauenswürdigen Netz – wie Ollama hat sie keine Anmeldung. |
| `--ollama URL` | `http://127.0.0.1:11434` | Ollama, das den Pfad der Modelldatei kennt (`/api/show`). |
| `--blobs DIR` | – | Läuft Ollama im Container, Ollamas Blob-Ordner aus Sicht der Engine, z. B. das Docker-Volume `…/models/blobs`. |
| `-ngl N` | `99` (alles) | Schichten auf der Grafikkarte. Reicht der Speicher nicht, nimmt die Engine selbst weniger (24, 16, 8, 0 = CPU) und zeigt es an. |
| `--ram-mb MB` | `2048` | Arbeitsspeicher für exakte Werte; ältere Schritte werden bei Bedarf nachgerechnet. |
| `-c CTX`, `-b N` | `4096`, `1024` | Kontextlänge; längster Prompt (ohne Flash-Attention wächst der Speicher mit dem Quadrat). |

Der Modellvergleich findet die Engine von selbst auf dem Ollama-Rechner unter Port 11436. Eine andere Adresse:
Umgebungsvariable `NET_ENGINE_URL` (z. B. in `.env`) oder Einstellung `net_engine_url`.

Engine und Ollama teilen sich die Grafikkarte: Vor dem Start einer Aufnahme gibt der Modellvergleich die in Ollama geladenen
Modelle frei. Während ein Benchmark läuft, startet keine Aufnahme.

## Schnittstelle

| Anfrage | Antwort |
|---|---|
| `GET /status` | geladenes Modell, laufende Sitzung, Speicher, GPU-Schichten |
| `POST /session` `{model \| model_path, messages \| prompt, max_tokens, think}` | startet eine Aufnahme (Chat-Vorlage des Modells) |
| `GET /session?since=&schemas=` | Token mit Wahrscheinlichkeit und Kandidaten (Text und Roh-Bytes), Knotenliste je Schritt-Art |
| `POST /session/stop`, `POST /unload` | anhalten; Modell freigeben |
| `GET /overview?step=&pos=&bins=` | binär: `uint32` Länge, JSON-Kopf (Knoten, Skala, Prüfsumme, gemessene Fertig-Zeitpunkte), dann `int8` je Kästchen |
| `GET /values?step=&node=&pos=&from=&count=` | binär `float32` (Little Endian), exakt; Kopfzeilen `X-Hash`, `X-Verified`, `X-Recomputed`, `X-Total` |
| `GET /contrib?step=&node=&pos=&rows=&cols=&ids=` | ein Gewichtsprodukt zerlegt: für die Neuronen `ids` (oder die `rows` größten) die `cols` stärksten Beiträge W[j][i]·x[i], die Gewichte, x exakt und gerundet, je Neuron Summe, Rest und Wert des Modells |
| `GET /pick?step=&node=&pos=&ids=&top=` | exakte Werte einzelner Elemente eines Knotens (und die Nummern der `top` größten) |

Jeder Knoten in der Knotenliste nennt außerdem seine Quellen (`src`, Index des mitgeschriebenen Knotens oder −1), bei Produkten
mit Gewichten den Namen der Matrix (`w`) und den Eingang (`in`). Damit verfolgt die Ansicht den Rechenweg rückwärts – ohne Wissen
über die Architektur.

`pos` wählt bei einem Prompt-Schritt (viele Token auf einmal) eine Position; Knoten ohne Token-Dimension (z. B. der Zustand)
kommen ganz.
