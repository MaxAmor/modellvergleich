# Blick-Engine – jede Zahl, die ein Modell berechnet

Ollama zeigt, welches Token ein Modell wählt, aber nicht, was dabei im Netz passiert. Die Blick-Engine rechnet mit **derselben
GGUF-Datei**, die Ollama schon heruntergeladen hat, und schreibt dabei **jeden Knoten des Rechengraphen** mit: die Aktivierungen
jedes Neurons, die Attention-Gewichte jedes Kopfes, den Gedächtnis-Zustand rekurrenter Schichten, die Experten-Wahl von
Mixture-of-Experts-Modellen und am Ende die Wahrscheinlichkeiten des nächsten Tokens. Nichts wird geschätzt oder simuliert.

Im Modellvergleich: Chat → Schalter **„Neuronales Netz“**. Aus = keine Anfrage, keine Rechnung, das Modell wird freigegeben.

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
  und rundet x genau so, wie llama.cpp es vor dem Skalarprodukt tut (welche Rundung, ermittelt die Engine aus den Zahlen selbst, s. u.).
  Die Summe aller Beiträge trifft den Wert des Modells bis auf die Reihenfolge der float32-Additionen (gemessen am 2. 12. 2026 an
  jedem Gewichtsprodukt von 17 Modellen im Prompt-Schritt und im letzten Schritt, CPU und CUDA: meist ~1e-8 des Betrags, höchstens
  6,6e-5). Bliebe auf einem neuen Rechenweg doch eine größere Abweichung, zeigt die Ansicht sie als Zahl an.
- **Wenig Last:** Der Browser bekommt pro Token eine Übersicht (jeder Knoten als 8-Bit-Kästchen, große Knoten auf den Betrag-größten
  Wert einer Gruppe verdichtet, ~0,2–0,4 MB) höchstens etwa 6-mal pro Sekunde. Exakte Werte holt er nur für den Knoten, den man
  anklickt. Ist die Ansicht aus oder nicht sichtbar, fragt er nichts an. Ohne Anfrage gibt die Engine das Modell nach 2 Minuten frei.

Gemessen auf RTX 3060 (Qwen 3.5 2B, Q8_0): 122 Token/s ohne Mitschreiben, 17 Token/s mit allen Werten in voller Genauigkeit
(≈ 27 MB pro Token, davon ~19 MB Gedächtnis-Zustand der linearen Schichten).

## Einrichten – Windows, Mac, Linux

Die Engine läuft nativ auf jedem System und nutzt die Grafik, die da ist: **Metal** auf dem Mac (Apple Silicon), **CUDA** auf
NVIDIA, **Vulkan** auf AMD-, Intel- und NVIDIA-Grafik (Windows, Linux), **ROCm** auf AMD unter Linux, sonst den **Prozessor**.
Sie läuft dort, wo Ollama läuft (sie liest Ollamas Modelldateien). Voraussetzung ist nur Python 3.

```sh
python engine/install.py --run        # Windows: py engine\install.py --run
```

Das Skript erkennt System und Grafik, lädt die passende fertige Engine aus den Releases dieses Projekts (Windows x64,
macOS Apple Silicon und Intel, Linux x64 und ARM; CPU, Vulkan, Metal) und startet sie. Gibt es keine passende fertige Engine
(z. B. CUDA oder ROCm), baut es sie aus dem Quellcode – dafür braucht es git, CMake und einen C++-Compiler (Windows: Visual
Studio Build Tools; für CUDA das CUDA Toolkit, für Vulkan das Vulkan SDK). Fehlen die Werkzeuge, nimmt es die nächstbessere
Variante (NVIDIA ohne CUDA Toolkit → Vulkan → Prozessor).

| Befehl | Wirkung |
|---|---|
| `python engine/install.py` | einrichten (fertige Engine oder bauen), nicht starten |
| `python engine/install.py --update` | neueste Engine – bzw. gebaut gegen das neueste llama.cpp-Release |
| `python engine/install.py --build --backend vulkan` | selbst bauen, Grafik-Backend wählen: `cpu`, `cuda`, `vulkan`, `metal`, `rocm` |
| `python engine/selftest.py --model qwen3.5:2b --engine http://127.0.0.1:11436` | prüft eine laufende Engine mit einem eigenen Modell (siehe unten) |

**Mit Docker und dem mitgelieferten Ollama:** in `.env` das `#` vor `COMPOSE_PROFILES=blick` entfernen, dann
`docker compose up -d`. Der erste Start baut die Engine (~10 min); sie teilt sich Netz und Modelle mit dem Ollama-Container,
der Modellvergleich findet sie von selbst. Mit NVIDIA (`compose.gpu.yml` aktiv) rechnet auch sie auf der Grafikkarte. Docker
auf dem Mac kann Metal nicht nutzen – dort Ollama und Engine direkt installieren.

## Neue Modelle und neue llama.cpp-Versionen

- **Neue Modelle** brauchen keinen Code: Schichten, Rechenschritte und der Rechenweg kommen zur Laufzeit aus dem Graphen. Wie
  der Eingang eines Produkts vor dem Skalarprodukt gerundet wird (8 Bit in Blöcken à 32 oder 256, 16 Bit, TF32 auf
  Tensor-Kernen oder gar nicht – je nach Grafik-Backend, Version und Rechenweg), probiert die Engine aus und nimmt die Rundung,
  mit der die Beiträge den Wert des Modells reproduzieren. So bleibt die Zerlegung auch auf neuen Backends exakt, ohne dass
  jemand Regeln nachpflegt. Der CUDA-Kern für viele Token auf einmal rechnet bei Formaten mit Versatz je Block (Q4_0, Q4_K,
  Q5_K, …) den Versatz mit einer eigenen, gerundeten Blocksumme; diesen kleinen Anteil weist die Antwort als `kernel` aus und
  zählt ihn zur Summe, ohne ihn auf einzelne Beiträge zu verteilen.
- **Neue Architekturen** (ein Modell läuft in Ollama, aber nicht in der Engine) brauchen ein neueres llama.cpp. Die Ansicht
  sagt das mit Namen der Architektur und der llama.cpp-Version der Engine; `python engine/install.py --update` holt die neueste.
- **Automatisch aktuell:** Jeden Montag baut der Workflow `.github/workflows/engine.yml` die Engine gegen das neueste
  llama.cpp-Release auf Windows, macOS und Linux und lässt den Selbsttest laufen. Besteht alles, schlägt er per Pull Request
  vor, die getestete Version (`engine/LLAMA_VERSION`) anzuheben; nach dem Merge erscheinen neue fertige Engines. Bricht etwas,
  öffnet er ein Issue, und die bisherige Engine bleibt.
- **Selbsttest:** `engine/selftest.py` zeichnet eine kurze Antwort auf, zerlegt **jedes** Gewichtsprodukt im Prompt-Schritt und im letzten Schritt und prüft, dass die
  Beiträge den Wert des Modells ergeben, rechnet jeden Schritt neu und prüft ihn bitgleich. Mit `--gguf datei.gguf` startet er
  `engine/bin` selbst, mit `--model` und `--engine` prüft er eine laufende Engine mit beliebigen Ollama-Modellen.

## Starten

`python engine/install.py --run` startet die Engine direkt. Von Hand:

```sh
engine/bin/llama-blick-engine --port 11436        # Windows: engine\bin\llama-blick-engine.exe --port 11436
```

| Option | Standard | Bedeutung |
|---|---|---|
| `--host`, `--port` | `127.0.0.1`, `11436` | Adresse der Engine. `0.0.0.0` nur im vertrauenswürdigen Netz – wie Ollama hat sie keine Anmeldung. Läuft der Modellvergleich in Docker und die Engine direkt auf einem Linux-Rechner, braucht es `0.0.0.0` (Docker Desktop auf Windows/Mac erreicht auch `127.0.0.1`). |
| `--ollama URL` | `http://127.0.0.1:11434` | Ollama, das den Pfad der Modelldatei kennt (`/api/show`). |
| `--blobs DIR` | – | Läuft Ollama im Container und die Engine nicht: Ollamas Blob-Ordner aus Sicht der Engine. |
| `-ngl N` | `99` (alles) | Schichten auf der Grafikkarte. Reicht der Speicher nicht, nimmt die Engine selbst weniger (24, 16, 8, 0 = CPU) und zeigt es an. |
| `--ram-mb MB` | `2048` | Arbeitsspeicher für exakte Werte; ältere Schritte werden bei Bedarf nachgerechnet. |
| `-c CTX`, `-b N` | `4096`, `1024` | Kontextlänge; längster Prompt (ohne Flash-Attention wächst der Speicher mit dem Quadrat). |
| `--allow-host NAME` | – | weiterer Rechnername, unter dem die Engine angesprochen werden darf (mehrfach möglich), s. u. |
| `--allow-model-path` | aus | erlaubt `model_path` (beliebige GGUF-Datei statt Ollama-Name) – nur für Tests und den Selbsttest |
| `--version` | | Engine- und llama.cpp-Version |

Der Modellvergleich findet die Engine von selbst auf dem Ollama-Rechner unter Port 11436. Eine andere Adresse:
Umgebungsvariable `NET_ENGINE_URL` (z. B. in `.env`) oder Einstellung `net_engine_url`.

**Schutz:** Die Engine hat keine Anmeldung, nimmt aber nur Anfragen an, die nicht aus einem Browser-Tab kommen: Anfragen mit
`Origin`-Kopf werden abgelehnt (kein CORS), POST nur als `application/json`, und der `Host`-Kopf muss eine IP-Adresse,
`localhost`, `host.docker.internal`, ein Name ohne Punkt (Docker-Dienstname) oder ein mit `--allow-host` erlaubter Name sein.
So kann eine fremde Webseite die Engine weder direkt noch über DNS-Rebinding steuern. Beliebige Dateien lädt sie nur mit
`--allow-model-path`. Läuft der Modellvergleich in Docker und die Engine direkt auf dem Rechner, erreicht er sie unter
`http://host.docker.internal:11436` (erlaubt) – ein anderer Rechnername braucht `--allow-host`.

**Lange Chats:** Passt der Verlauf nicht mehr in den Kontext (abzüglich `max_tokens`) oder in einen Batch, lässt die Engine die
ältesten Nachrichten weg, bis er passt; die Antwort nennt ihre Zahl (`trimmed_messages`), die Ansicht zeigt es an.

Engine und Ollama teilen sich die Grafikkarte: Vor dem Start einer Aufnahme gibt der Modellvergleich die in Ollama geladenen
Modelle frei. Während ein Benchmark läuft, startet keine Aufnahme.

## Schnittstelle

| Anfrage | Antwort |
|---|---|
| `GET /status` | llama.cpp-Version, Rechengeräte, geladenes Modell, laufende Sitzung, Speicher, GPU-Schichten |
| `POST /session` `{model \| model_path, messages \| prompt, max_tokens, think}` | startet eine Aufnahme (Chat-Vorlage des Modells) |
| `GET /session?since=&schemas=` | Token mit Wahrscheinlichkeit und Kandidaten (Text und Roh-Bytes), Knotenliste je Schritt-Art |
| `POST /session/stop`, `POST /unload` | anhalten; Modell freigeben |
| `GET /overview?step=&pos=&bins=` | binär: `uint32` Länge, JSON-Kopf (Knoten, Skala, Prüfsumme, gemessene Fertig-Zeitpunkte), dann `int8` je Kästchen |
| `GET /values?step=&node=&pos=&from=&count=` | binär `float32` (Little Endian), exakt; Kopfzeilen `X-Hash`, `X-Verified`, `X-Recomputed`, `X-Total` |
| `GET /contrib?step=&node=&pos=&rows=&cols=&ids=` | ein Gewichtsprodukt zerlegt: für die Neuronen `ids` (oder die `rows` größten) die `cols` stärksten Beiträge W[j][i]·x[i], die Gewichte, x exakt und gerundet, die ermittelte Rundung (`rounding`, `rounding_fit`: Abweichung je Kandidat), je Neuron Summe, Rest, Rundungsanteil des Kerns (`kernel`) und Wert des Modells |
| `GET /pick?step=&node=&pos=&ids=&top=` | exakte Werte einzelner Elemente eines Knotens (und die Nummern der `top` größten) |

Jeder Knoten in der Knotenliste nennt außerdem seine Quellen (`src`, Index des mitgeschriebenen Knotens oder −1), bei Produkten
mit Gewichten den Namen der Matrix (`w`) und den Eingang (`in`). Damit verfolgt die Ansicht den Rechenweg rückwärts – ohne Wissen
über die Architektur.

`pos` wählt bei einem Prompt-Schritt (viele Token auf einmal) eine Position; Knoten ohne Token-Dimension (z. B. der Zustand)
kommen ganz.
