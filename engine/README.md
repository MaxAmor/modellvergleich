# NetView engine – every number a model computes

Ollama shows which token a model picks, but not what happens inside the network on the way. The NetView engine runs **the same
GGUF file** that Ollama has already downloaded and records **every node of the compute graph** while it does: the activation of
every neuron, the attention weights of every head, the memory state of recurrent layers, the expert choice of mixture-of-experts
models and, at the end, the probabilities of the next token. Nothing is estimated or simulated.

In Modellvergleich: Chat → switch **"Neural Net"** (German UI: "Neuronales Netz"). Off = no request, no computation, the model is
unloaded.

## How it works

- **Every node:** llama.cpp calls a callback (`cb_eval`) for every node of the ggml compute graph it computes. The engine copies
  its values at full precision (float32). It only skips views and copies of the same memory (VIEW, RESHAPE, PERMUTE, CPY …),
  because they hold no new number.
- **Every model:** layers, names and operations come from the graph at runtime. There is no code for single models; everything
  llama.cpp can load works, including new models from Hugging Face. Tested (2 Dec 2026) with 17 models from 6 families: Qwen 3.5
  (2B, 4B, 9B; gated delta net hybrid), Gemma 4 (E2B, E4B, 12B), LFM3 (convolution hybrid), Phi-4 mini, Granite 4 H (Mamba +
  mixture of experts), Llama-style models.
- **Attention weights visible:** flash attention fuses attention into one step, so the weights would never exist. The engine
  therefore always runs without flash attention.
- **Nothing gets lost:** the engine decodes greedily (always the most likely token) and deterministically. Steps that no longer
  fit into memory (`--ram-mb`) are recomputed on request from the same tokens – starting at the nearest saved checkpoint (every
  16 tokens) – and an FNV-1a checksum over every byte of every node is compared with the recording. The view shows whether the
  checksum is bit-identical. Measured: bit-identical on the CPU (also with a different thread count) and on CUDA (RTX 3060).
- **Every line is a real contribution:** for every product with a weight matrix (y = W·x) the engine knows the matrix and the
  recorded input. `/contrib` splits a neuron y[j] into its contributions W[j][i]·x[i]. It reads the weights straight from the
  GGUF file (in their original format, even when llama.cpp repacked them in memory or moved them to the graphics card) and rounds
  x exactly the way llama.cpp does before the dot product (the engine works out which rounding from the numbers, see below).
  The sum of all contributions hits the model's value up to the order of the float32 additions (measured on 2 Dec 2026 on every
  weight product of 17 models in the prompt step and the last step, CPU and CUDA: mostly ~1e-8 of the magnitude, at most
  6.6e-5). Should a new compute path still leave a larger deviation, the view shows it as a number.
- **Light load:** per token the browser gets an overview (every node as 8-bit blocks, large nodes reduced to the largest
  magnitude of a group, ~0.2–0.4 MB) at most about 6 times per second. It fetches exact values only for the node you click. When
  the view is off or out of sight, it requests nothing. Without requests the engine unloads the model after 2 minutes.

Measured on an RTX 3060 (Qwen 3.5 2B, Q8_0): 122 tokens/s without recording, 17 tokens/s with every value at full precision
(≈ 27 MB per token, ~19 MB of it the memory state of the linear layers).

## Setup – Windows, Mac, Linux

The engine runs natively on every system and uses the graphics that is there: **Metal** on a Mac (Apple Silicon), **CUDA** on
NVIDIA, **Vulkan** on AMD, Intel and NVIDIA graphics (Windows, Linux), **ROCm** on AMD under Linux, otherwise the **CPU**. It
runs where Ollama runs (it reads Ollama's model files). The only requirement is Python 3.

```sh
python engine/install.py --run        # Windows: py engine\install.py --run
```

The script detects the system and graphics, downloads the matching ready-made engine from this project's releases (Windows x64,
macOS Apple Silicon and Intel, Linux x64 and ARM; CPU, Vulkan, Metal) and starts it. If there is no matching ready-made engine
(e.g. CUDA or ROCm), it builds one from source. That needs git, CMake and a C++ compiler (Windows: Visual Studio Build Tools;
for CUDA the CUDA Toolkit, for Vulkan the Vulkan SDK). If the tools are missing, it takes the next best option (NVIDIA without
the CUDA Toolkit → Vulkan → CPU).

| Command | Effect |
|---|---|
| `python engine/install.py` | set up (ready-made engine or build), don't start |
| `python engine/install.py --update` | newest engine – or built against the newest llama.cpp release |
| `python engine/install.py --build --backend vulkan` | build it yourself, pick the graphics backend: `cpu`, `cuda`, `vulkan`, `metal`, `rocm` |
| `python engine/selftest.py --model qwen3.5:2b --engine http://127.0.0.1:11436` | check a running engine with any model (see below) |

**With Docker and the bundled Ollama:** in `.env` remove the `#` before `COMPOSE_PROFILES=netview`, then `docker compose up -d`.
The first start builds the engine (~10 min); it shares network and models with the Ollama container, and Modellvergleich finds
it on its own. With NVIDIA (`compose.gpu.yml` active) it computes on the graphics card too. Docker on a Mac cannot use Metal –
install Ollama and the engine directly there.

## New models and new llama.cpp versions

- **New models** need no code: layers, operations and the compute path come from the graph at runtime. How the input of a
  product is rounded before the dot product (8 bit in blocks of 32 or 256, 16 bit, TF32 on tensor cores or not at all –
  depending on graphics backend, version and compute path), the engine tries out, and it takes the rounding with which the
  contributions reproduce the model's value. So the decomposition stays exact on new backends without anyone maintaining rules.
  For formats with an offset per block (Q4_0, Q4_K, Q5_K, …) the CUDA kernel for many tokens at once computes the offset with
  its own rounded block sum; the answer reports this small part as `kernel` and counts it into the sum without spreading it over
  single contributions.
- **New architectures** (a model runs in Ollama but not in the engine) need a newer llama.cpp. The view says so, naming the
  architecture and the engine's llama.cpp version; `python engine/install.py --update` fetches the newest.
- **Up to date on its own:** every Monday the workflow `.github/workflows/engine.yml` builds the engine against the newest
  llama.cpp release on Windows, macOS and Linux and runs the self-test. If everything passes, it proposes in a pull request to
  raise the tested version (`engine/LLAMA_VERSION`); after the merge, new ready-made engines are published. If something
  breaks, it opens an issue and the current engine stays.
- **Self-test:** `engine/selftest.py` records a short answer, splits **every** weight product in the prompt step and in the last
  step and checks that the contributions add up to the model's value, recomputes every step and checks it is bit-identical.
  With `--gguf file.gguf` it starts `engine/bin` itself; with `--model` and `--engine` it checks a running engine with any
  Ollama models.

## Running

`python engine/install.py --run` starts the engine directly. By hand:

```sh
engine/bin/llama-netview-engine --port 11436        # Windows: engine\bin\llama-netview-engine.exe --port 11436
```

| Option | Default | Meaning |
|---|---|---|
| `--host`, `--port` | `127.0.0.1`, `11436` | Address of the engine. `0.0.0.0` only in a trusted network – like Ollama it has no login. If Modellvergleich runs in Docker and the engine directly on a Linux machine, `0.0.0.0` is needed (Docker Desktop on Windows/Mac also reaches `127.0.0.1`). |
| `--ollama URL` | `http://127.0.0.1:11434` | Ollama, which knows the path of the model file (`/api/show`). |
| `--blobs DIR` | – | If Ollama runs in a container and the engine doesn't: Ollama's blob folder as seen by the engine. |
| `-ngl N` | `99` (all) | Layers on the graphics card. If memory runs short, the engine takes fewer by itself (24, 16, 8, 0 = CPU) and shows it. |
| `--ram-mb MB` | `2048` | Memory for exact values; older steps are recomputed when needed. |
| `-c CTX`, `-b N` | `4096`, `1024` | Context length; longest prompt (without flash attention, memory grows with the square). |
| `--allow-host NAME` | – | another host name under which the engine may be addressed (repeatable), see below |
| `--allow-model-path` | off | allows `model_path` (any GGUF file instead of an Ollama name) – only for tests and the self-test |
| `--version` | | engine and llama.cpp version |

Modellvergleich finds the engine by itself on the Ollama machine at port 11436. Another address: environment variable
`NET_ENGINE_URL` (e.g. in `.env`) or the setting `net_engine_url`.

**Protection:** the engine has no login, but only accepts requests that do not come from a browser tab: requests with an
`Origin` header are refused (no CORS), POST only as `application/json`, and the `Host` header must be an IP address,
`localhost`, `host.docker.internal`, a name without a dot (Docker service name) or a name allowed with `--allow-host`. So a
foreign web page can control the engine neither directly nor through DNS rebinding. It loads arbitrary files only with
`--allow-model-path`. If Modellvergleich runs in Docker and the engine directly on the computer, it reaches it at
`http://host.docker.internal:11436` (allowed) – any other host name needs `--allow-host`.

**Long chats:** if the history no longer fits into the context (minus `max_tokens`) or into one batch, the engine leaves out the
oldest messages until it fits; the answer gives their number (`trimmed_messages`), and the view shows it.

Engine and Ollama share the graphics card: before a recording starts, Modellvergleich unloads the models loaded in Ollama.
While a benchmark runs, no recording starts.

## API

| Request | Response |
|---|---|
| `GET /status` | llama.cpp version, compute devices, loaded model, running session, memory, GPU layers |
| `POST /session` `{model \| model_path, messages \| prompt, max_tokens, think}` | starts a recording (the model's chat template) |
| `GET /session?since=&schemas=` | tokens with probability and candidates (text and raw bytes), node list per kind of step |
| `POST /session/stop`, `POST /unload` | stop; unload the model |
| `GET /overview?step=&pos=&bins=` | binary: `uint32` length, JSON header (nodes, scale, checksum, measured finish times), then `int8` per block |
| `GET /values?step=&node=&pos=&from=&count=` | binary `float32` (little endian), exact; headers `X-Hash`, `X-Verified`, `X-Recomputed`, `X-Total` |
| `GET /contrib?step=&node=&pos=&rows=&cols=&ids=` | one weight product split up: for the neurons `ids` (or the `rows` largest) the `cols` strongest contributions W[j][i]·x[i], the weights, x exact and rounded, the rounding found (`rounding`, `rounding_fit`: deviation per candidate), per neuron sum, rest, the kernel's rounding part (`kernel`) and the model's value |
| `GET /pick?step=&node=&pos=&ids=&top=` | exact values of single elements of a node (and the indices of the `top` largest) |

Every node in the node list also names its sources (`src`, index of the recorded node or −1), and for products with weights the
name of the matrix (`w`) and the input (`in`). With that the view traces the compute path backwards – without knowing the
architecture.

`pos` picks a position in a prompt step (many tokens at once); nodes without a token dimension (e.g. the state) come whole.
