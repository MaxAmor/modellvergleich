// Blick-Engine: records EVERY intermediate value a language model computes – real data only.
//
// It runs a GGUF model (the same file Ollama uses) with llama.cpp and hooks the ggml scheduler's eval callback,
// which hands over every node of the compute graph after it was computed. For each generation step it keeps the
// exact float values of all computed nodes (views/copies of the same memory are skipped – they add no information)
// plus an FNV-1a checksum of the exact bytes.
//
// Nothing is lost: values of old steps leave the RAM budget, but the run is deterministic (greedy decoding, flash
// attention off, same graph), so the engine recomputes any step on request and proves with the checksums that the
// recomputed values are bit for bit the recorded ones.
//
// Nothing is computed while nobody asks: the engine only works on POST /session; the browser view starts it.
//
// HTTP API (JSON unless noted):
//   GET  /status                      engine, loaded model, current session, memory
//   POST /session                     {model | model_path, messages | prompt, max_tokens, think}  → starts a recording
//   GET  /session                     tokens (text, probability, candidates), steps, node schema per step kind
//   POST /session/stop                stops the generation (recorded steps stay)
//   GET  /overview?step=&pos=&bins=   binary: every node of one step, each reduced to `bins` buckets (signed max |v|)
//   GET  /values?step=&pos=&node=&from=&count=   binary float32 LE: exact values (+ X-Hash, X-Verified headers)
//   POST /unload                      frees the model (the view was closed)
#include "arg.h"
#include "chat.h"
#include "common.h"
#include "ggml-backend.h"
#include "build-info.h"
#include "gguf.h"
#include "ggml.h"
#include "llama.h"
#include "log.h"

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <clocale>
#include <cmath>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <filesystem>
#include <fstream>
#include <map>
#include <mutex>
#include <shared_mutex>
#include <set>
#include <string>
#include <thread>
#include <vector>

using json = nlohmann::ordered_json;

// ------------------------------------------------------------------ configuration
struct engine_config {
    std::string host = "127.0.0.1";
    int port = 11436;
    std::string ollama = "http://127.0.0.1:11434";
    std::string blobs;   // Ollama's blob folder as seen by the engine (when Ollama runs in a container); empty: path as Ollama reports it
    int n_gpu_layers = 99;
    int n_ctx = 4096;
    int n_batch = 1024;   // longest prompt step (one ubatch: without flash attention the attention matrix grows with its square)
    int n_threads = 0;
    size_t ram_budget = (size_t) 2048 << 20;   // exact values kept in RAM; older steps are recomputed on request
    int max_tokens_limit = 2048;
    bool allow_model_path = false;          // POST /session may name a file directly (self-test); otherwise only Ollama models
    std::vector<std::string> allow_hosts;   // extra host names this engine may be addressed as (besides IPs, localhost, single names)
    int top_candidates = 8;
};

static engine_config CFG;
static const int CHECKPOINT_EVERY = 16;
static const double IDLE_UNLOAD_S = 120;   // nobody asked for this long (view hidden or closed): free the model

static double now_s() {
    return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

static uint64_t fnv1a(const uint8_t * p, size_t n, uint64_t h = 1469598103934665603ULL) {
    for (size_t i = 0; i < n; ++i) {
        h ^= p[i];
        h *= 1099511628211ULL;
    }
    return h;
}

static std::string to_hex(const std::string & s) {
    static const char * d = "0123456789abcdef";
    std::string r;
    for (unsigned char c : s) {
        r.push_back(d[c >> 4]);
        r.push_back(d[c & 15]);
    }
    return r;
}

static std::string hex64(uint64_t v) {
    char b[17];
    snprintf(b, sizeof(b), "%016llx", (unsigned long long) v);
    return b;
}

// Operations that only re-view or copy memory that another node already holds (no new information).
static bool is_view_like(ggml_op op) {
    switch (op) {
        case GGML_OP_NONE:
        case GGML_OP_VIEW:
        case GGML_OP_RESHAPE:
        case GGML_OP_PERMUTE:
        case GGML_OP_TRANSPOSE:
        case GGML_OP_CPY:
        case GGML_OP_CONT:
        case GGML_OP_SET_ROWS:
            return true;
        default:
            return false;
    }
}

// float results plus 32-bit integers (e.g. which experts a mixture-of-experts layer chose – exact as float up to 2^24)
static bool is_float_type(ggml_type t) {
    return t == GGML_TYPE_F32 || t == GGML_TYPE_F16 || t == GGML_TYPE_BF16 || t == GGML_TYPE_I32;
}

// "ffn_up-3" → layer 3, base "ffn_up"; names without a layer suffix → -1 (llama.cpp naming, valid for every model)
static void split_name(const std::string & name, std::string & base, int & layer) {
    layer = -1;
    base = name;
    const size_t dash = name.rfind('-');
    if (dash != std::string::npos && dash + 1 < name.size()) {
        bool digits = true;
        for (size_t i = dash + 1; i < name.size(); ++i) {
            if (!isdigit((unsigned char) name[i])) {
                digits = false;
                break;
            }
        }
        if (digits) {
            layer = atoi(name.c_str() + dash + 1);
            base = name.substr(0, dash);
        }
    }
}

// ------------------------------------------------------------------ recorded data
struct node_info {
    std::string name, base, op, type;
    int layer = -1;
    int64_t ne[4] = { 1, 1, 1, 1 };
    size_t count = 0;
    int token_dim = -1;   // dimension that runs over the tokens of the batch (-1: not per token)
    const ggml_tensor * weight = nullptr;   // MUL_MAT with a model weight: the weight matrix (rows = outputs)
    std::string weight_name;
    int input = -1;       // MUL_MAT: index of the captured node that is multiplied with the weight (-1: not captured)
    std::vector<int> src; // captured nodes this node is computed from (same order as ggml's src; -1: a weight or not captured)
};

struct candidate {
    int id;
    std::string text;
    float prob;
};

// the exact values of one step, per node; shared so a request can read them without copying under the lock
using step_values_t = std::shared_ptr<const std::vector<std::vector<float>>>;

struct step_record {
    int index = 0;
    std::vector<llama_token> input;        // tokens fed in this step (prompt: all of them)
    std::vector<std::string> input_text;
    int schema = -1;                       // index into session.schemas
    step_values_t values;                  // per node, exact (null when evicted)
    std::vector<uint64_t> hashes;          // per node, of the exact bytes as computed
    std::vector<float> times;              // per node, when it was ready (s after the step started)
    std::vector<uint8_t> checkpoint;       // model state after this step (every CHECKPOINT_EVERY steps) – recompute starts here
    size_t bytes = 0;
    bool evicted = false;
    double seconds = 0, started = 0;
    llama_token chosen = -1;               // token chosen after this step
    std::string chosen_text;
    float chosen_prob = 0;
    std::vector<candidate> candidates;
};

struct session_state {
    int id = 0;
    std::string model, model_path, status = "idle", error;
    std::vector<std::vector<node_info>> schemas;
    std::deque<step_record> steps;
    std::string text;
    double started = 0;
    size_t ram_used = 0;
    int max_tokens = 256;
    bool stop = false;
};

// capture modes for the eval callback
enum capture_mode { CAPTURE_STORE, CAPTURE_DISCARD };

struct capture_ctx {
    capture_mode mode = CAPTURE_STORE;
    std::vector<node_info> nodes;
    std::vector<std::vector<float>> values;
    std::vector<uint64_t> hashes;
    std::vector<float> times;          // seconds after the step started at which the node's values were ready (measured)
    std::vector<uint8_t> buf;
    std::map<const ggml_tensor *, int> index;   // tensor → captured node of this step
    int n_batch_tokens = 1;
    double started = 0;
};

static std::mutex g_mutex;            // guards g_session (HTTP threads vs. generation thread)
static std::mutex g_model_mutex;      // one computation at a time (generation or recompute)
static std::mutex g_control_mutex;    // start, stop-and-join and unload one after the other (g_worker, model load/free)
static session_state g_session;
static capture_ctx g_capture;
static llama_model * g_model = nullptr;
static std::shared_mutex g_weights_mutex;
// the model file itself: weights are read from it in their original format (on the CPU llama.cpp may repack them in memory,
// on the GPU they are in VRAM – the file is the same everywhere)
static gguf_context * g_gguf = nullptr;
static std::string g_gguf_path;
static void close_model_file() {
    if (g_gguf) gguf_free(g_gguf);
    g_gguf = nullptr;
    g_gguf_path.clear();
}
static void open_model_file(const std::string & path) {
    close_model_file();
    gguf_init_params params = { /*no_alloc =*/ true, /*ctx =*/ nullptr };
    g_gguf = gguf_init_from_file(path.c_str(), params);
    g_gguf_path = path;
}
// The model file opened for reading (UTF-8 path, also on Windows). One per request: several requests may read at once.
static bool open_for_reading(std::ifstream & file) {
#if defined(_WIN32)
    file.open(std::filesystem::u8path(g_gguf_path), std::ios::binary);
#else
    file.open(g_gguf_path, std::ios::binary);
#endif
    return file.is_open();
}
// one row of a weight matrix as float32, read from the model file
static bool read_weight_row(std::ifstream & file, const std::string & name, int64_t row, int64_t K, std::vector<float> & out, std::string & err,
                            std::vector<uint8_t> * raw_out = nullptr) {
    if (!g_gguf || !file.is_open()) { err = "Modelldatei nicht geöffnet"; return false; }
    const int64_t id = gguf_find_tensor(g_gguf, name.c_str());
    if (id < 0) { err = "Gewicht nicht in der Modelldatei: " + name; return false; }
    const ggml_type type = gguf_get_tensor_type(g_gguf, id);
    const auto * traits = ggml_get_type_traits(type);
    if (type != GGML_TYPE_F32 && (!traits || !traits->to_float)) { err = std::string("Gewichtsformat nicht lesbar: ") + ggml_type_name(type); return false; }
    const size_t row_bytes = ggml_row_size(type, K);
    std::vector<uint8_t> raw(row_bytes);
    const uint64_t at = gguf_get_data_offset(g_gguf) + gguf_get_tensor_offset(g_gguf, id) + (uint64_t) row * row_bytes;
    file.clear();
    file.seekg((std::streamoff) at);
    if (!file.read((char *) raw.data(), (std::streamsize) row_bytes)) { err = "Lesefehler in der Modelldatei"; return false; }
    out.resize(K);
    if (type == GGML_TYPE_F32) memcpy(out.data(), raw.data(), K * sizeof(float));
    else traits->to_float(raw.data(), out.data(), K);
    if (raw_out) *raw_out = std::move(raw);
    return true;
}

// Formats whose 32 weights of a block are a·q + b (an offset or minimum b per block of 32): b for each block of a row, read from
// the raw bytes in the GGUF layout (which never changes for a format). Empty for other formats. Used to reproduce the CUDA
// kernel for several tokens at once (MMQ): it multiplies b with the block sum of x in fp16, not with the sum of the rounded x.
static float half_at(const uint8_t * p) {
    ggml_fp16_t h;
    memcpy(&h, p, sizeof(h));
    return ggml_fp16_to_fp32(h);
}
static std::vector<float> block_offsets(ggml_type type, const std::vector<uint8_t> & raw, int64_t K) {
    std::vector<float> b;
    const uint8_t * p = raw.data();
    switch (type) {
        case GGML_TYPE_Q4_0:   // 18 bytes: d, 16 bytes of 4-bit q; w = d·(q − 8)
            for (int64_t k = 0; k < K / 32; ++k) b.push_back(-8.0f * half_at(p + 18 * k));
            break;
        case GGML_TYPE_Q4_1:   // 20 bytes: d, m, …; w = d·q + m
            for (int64_t k = 0; k < K / 32; ++k) b.push_back(half_at(p + 20 * k + 2));
            break;
        case GGML_TYPE_Q5_1:   // 24 bytes: d, m, …
            for (int64_t k = 0; k < K / 32; ++k) b.push_back(half_at(p + 24 * k + 2));
            break;
        case GGML_TYPE_Q4_K:   // 144 bytes per 256: d, dmin, 12 bytes of 6-bit scales and mins, …; w = d·sc·q − dmin·m
        case GGML_TYPE_Q5_K: { // 176 bytes per 256: same head
            const size_t size = type == GGML_TYPE_Q4_K ? 144 : 176;
            for (int64_t k = 0; k < K / 256; ++k) {
                const uint8_t * blk = p + size * k;
                const float dmin = half_at(blk + 2);
                const uint8_t * sc = blk + 4;
                for (int j = 0; j < 8; ++j) {
                    const uint8_t m = j < 4 ? sc[j + 4] & 63 : (uint8_t) ((sc[j + 4] >> 4) | ((sc[j] >> 6) << 4));
                    b.push_back(-dmin * m);
                }
            }
            break;
        }
        default:
            break;
    }
    if ((int64_t) b.size() * 32 != K) b.clear();
    return b;
}   // exclusive while the model is loaded or freed; shared while weights are read
static llama_context * g_ctx = nullptr;
static common_chat_templates_ptr g_templates;
static std::string g_loaded_path;
static std::thread g_worker;
static std::atomic<bool> g_busy{ false };
static double g_last_request = 0;

static bool eval_cb(struct ggml_tensor * t, bool ask, void * /*user*/) {
    if (ask) {
        return !is_view_like(t->op) && is_float_type(t->type);
    }
    if (is_view_like(t->op) || !is_float_type(t->type)) {
        return true;
    }
    auto & c = g_capture;
    const size_t n = ggml_nbytes(t);
    const uint8_t * data;
    if (ggml_backend_buffer_is_host(t->buffer)) {
        data = (const uint8_t *) t->data;
    } else {
        c.buf.resize(n);
        ggml_backend_tensor_get(t, c.buf.data(), 0, n);
        data = c.buf.data();
    }
    node_info info;
    info.name = t->name;
    split_name(info.name, info.base, info.layer);
    info.op = ggml_op_desc(t);
    info.type = ggml_type_name(t->type);
    for (int i = 0; i < 4; ++i) {
        info.ne[i] = t->ne[i];
    }
    info.count = (size_t) ggml_nelements(t);
    // the captured node behind a source: views, reshapes and copies of the same values in the same order are followed
    auto resolve = [&](const ggml_tensor * x) -> int {
        for (int hop = 0; x && hop < 8; ++hop) {
            auto it = c.index.find(x);
            if (it != c.index.end()) return it->second;
            const ggml_tensor * next = x->view_src ? x->view_src
                : (x->op == GGML_OP_RESHAPE || x->op == GGML_OP_CPY || x->op == GGML_OP_CONT || x->op == GGML_OP_VIEW) ? x->src[0] : nullptr;
            if (!next || ggml_nelements(next) != ggml_nelements(x) || !ggml_is_contiguous(x) || !ggml_is_contiguous(next) || x->view_offs) return -1;
            x = next;
        }
        return -1;
    };
    for (int k = 0; k < GGML_MAX_SRC && t->src[k]; ++k) {
        info.src.push_back(resolve(t->src[k]));
    }
    // a product with a model weight: remember the weight and which captured node is its input (views resolved)
    if (t->op == GGML_OP_MUL_MAT && t->src[0] && t->src[1] && t->src[0]->op == GGML_OP_NONE && t->src[0]->buffer &&
        ggml_backend_buffer_get_usage(t->src[0]->buffer) == GGML_BACKEND_BUFFER_USAGE_WEIGHTS && t->src[0]->ne[2] == 1 && t->src[0]->ne[3] == 1) {
        info.weight = t->src[0];
        info.weight_name = t->src[0]->name;
        info.input = info.src.size() > 1 ? info.src[1] : -1;
    }
    c.index[t] = (int) c.nodes.size();
    if (c.n_batch_tokens > 1) {
        // the dimension of the prompt tokens: the one whose size is the number of tokens. If two dimensions have that size
        // (e.g. as many tokens as attention heads), it is not certain which one – then the node is shown whole, never wrong.
        int matches = 0;
        for (int d = 1; d < 4; ++d) {
            if (t->ne[d] == c.n_batch_tokens) {
                if (!matches++) info.token_dim = d;
            }
        }
        if (matches > 1) info.token_dim = -1;
    } else {
        info.token_dim = -1;
    }
    c.hashes.push_back(fnv1a(data, n));
    c.times.push_back((float) (now_s() - c.started));
    if (c.mode == CAPTURE_STORE) {
        std::vector<float> v(info.count);
        // contiguous? ggml_nbytes covers the strided extent; read element by element through the strides
        const bool contiguous = ggml_is_contiguous(t);
        if (contiguous && t->type == GGML_TYPE_F32) {
            memcpy(v.data(), data, info.count * sizeof(float));
        } else {
            size_t k = 0;
            for (int64_t i3 = 0; i3 < t->ne[3]; ++i3) {
                for (int64_t i2 = 0; i2 < t->ne[2]; ++i2) {
                    for (int64_t i1 = 0; i1 < t->ne[1]; ++i1) {
                        for (int64_t i0 = 0; i0 < t->ne[0]; ++i0) {
                            const size_t off = i3 * t->nb[3] + i2 * t->nb[2] + i1 * t->nb[1] + i0 * t->nb[0];
                            float x;
                            if (t->type == GGML_TYPE_F32) {
                                memcpy(&x, data + off, sizeof(float));
                            } else if (t->type == GGML_TYPE_I32) {
                                int32_t iv;
                                memcpy(&iv, data + off, sizeof(iv));
                                x = (float) iv;
                            } else if (t->type == GGML_TYPE_F16) {
                                x = ggml_fp16_to_fp32(*(const ggml_fp16_t *) (data + off));
                            } else {
                                x = ggml_bf16_to_fp32(*(const ggml_bf16_t *) (data + off));
                            }
                            v[k++] = x;
                        }
                    }
                }
            }
        }
        c.values.push_back(std::move(v));
    }
    c.nodes.push_back(std::move(info));
    return true;
}

// ------------------------------------------------------------------ model handling
static std::string resolve_model_path(const std::string & model) {
    // Ollama knows where its GGUF file is: /api/show → modelfile "FROM /path/to/blob" (first FROM = weights)
    httplib::Client cli(CFG.ollama);
    cli.set_read_timeout(60, 0);
    json body = { { "model", model } };
    auto res = cli.Post("/api/show", body.dump(), "application/json");
    if (!res || res->status != 200) {
        throw std::runtime_error("Ollama kennt das Modell nicht: " + model);
    }
    json shown = json::parse(res->body);
    std::string mf = shown.value("modelfile", "");
    size_t pos = 0;
    while (pos < mf.size()) {
        size_t end = mf.find('\n', pos);
        std::string line = mf.substr(pos, end == std::string::npos ? std::string::npos : end - pos);
        if (line.rfind("FROM ", 0) == 0) {
            std::string path = line.substr(5);
            while (!path.empty() && isspace((unsigned char) path.back())) {
                path.pop_back();
            }
            if (!CFG.blobs.empty()) {
                path = CFG.blobs + "/" + path.substr(path.find_last_of("/\\") + 1);   // Ollama may report a Windows path
            }
            return path;
        }
        if (end == std::string::npos) {
            break;
        }
        pos = end + 1;
    }
    throw std::runtime_error("Modelldatei nicht gefunden für " + model);
}

// a fresh session; the id keeps counting up, so a client always sees that its session is gone (never an older id again)
static void reset_session_locked(const std::string & status = "idle") {
    const int next_id = g_session.id + 1;
    g_session = session_state();
    g_session.id = next_id;
    g_session.status = status;
}

static void unload_model() {
    std::unique_lock<std::shared_mutex> weights_lock(g_weights_mutex);
    close_model_file();
    if (g_ctx) {
        llama_free(g_ctx);
        g_ctx = nullptr;
    }
    if (g_model) {
        llama_model_free(g_model);
        g_model = nullptr;
    }
    g_templates.reset();
    g_loaded_path.clear();
}

static void new_context();
static int g_gpu_layers_used = 0;

// Loads the model with as many layers on the GPU as fit next to whatever else uses it (e.g. Ollama): all, then
// fewer, then CPU only. A context is created right away so the compute buffers are part of the check.
static void load_model(const std::string & path) {
    if (g_model && g_loaded_path == path) {
        return;
    }
    unload_model();
    std::vector<int> tries = { CFG.n_gpu_layers };
    for (int n : { 24, 16, 8, 0 }) {
        if (n < tries.back()) tries.push_back(n);
    }
    std::string arch;
    {
        gguf_init_params params = { /*no_alloc =*/ true, /*ctx =*/ nullptr };
        if (gguf_context * meta = gguf_init_from_file(path.c_str(), params)) {
            const int64_t key = gguf_find_key(meta, "general.architecture");
            if (key >= 0 && gguf_get_kv_type(meta, key) == GGUF_TYPE_STRING) arch = gguf_get_val_str(meta, key);
            gguf_free(meta);
        }
    }
    // The usual reason a model that runs in Ollama does not load here: an architecture newer than this engine's llama.cpp.
    std::string last_error = "Modell konnte nicht geladen werden: Architektur „" + (arch.empty() ? std::string("?") : arch) +
        "“ kennt diese Engine (llama.cpp " + llama_build_info() + ") vermutlich noch nicht. Neuere Engine: python engine/install.py --update";
    for (int layers : tries) {
        llama_model_params mp = llama_model_default_params();
        mp.n_gpu_layers = layers;
        {
            std::unique_lock<std::shared_mutex> weights_lock(g_weights_mutex);
            g_model = llama_model_load_from_file(path.c_str(), mp);
        }
        if (!g_model) {
            continue;
        }
        try {
            new_context();
        } catch (const std::exception & e) {
            last_error = e.what();
            std::unique_lock<std::shared_mutex> weights_lock(g_weights_mutex);
            llama_model_free(g_model);
            g_model = nullptr;
            continue;
        }
        g_gpu_layers_used = layers;
        g_loaded_path = path;
        {
            std::unique_lock<std::shared_mutex> weights_lock(g_weights_mutex);
            open_model_file(path);
        }
        g_templates = common_chat_templates_init(g_model, "");
        if (layers != CFG.n_gpu_layers) {
            fprintf(stderr, "loaded with %d GPU layers (not enough graphics memory for more)\n", layers);
        }
        return;
    }
    throw std::runtime_error(last_error);
}

static void new_context() {
    if (g_ctx) {
        llama_free(g_ctx);
        g_ctx = nullptr;
    }
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = CFG.n_ctx;
    cp.n_batch = CFG.n_batch;
    cp.n_ubatch = CFG.n_batch;
    cp.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_DISABLED;   // flash attention fuses away the attention weights
    cp.cb_eval = eval_cb;
    cp.cb_eval_user_data = nullptr;
    if (CFG.n_threads > 0) {
        cp.n_threads = CFG.n_threads;
        cp.n_threads_batch = CFG.n_threads;
    }
    g_ctx = llama_init_from_model(g_model, cp);
    if (!g_ctx) {
        throw std::runtime_error("Kontext konnte nicht angelegt werden");
    }
}

static std::string piece(llama_token t) {
    return common_token_to_piece(g_ctx, t);
}

// one decode step; returns false on error. Fills g_capture.
static bool decode_step(const std::vector<llama_token> & input, capture_mode mode) {
    g_capture = capture_ctx();
    g_capture.mode = mode;
    g_capture.n_batch_tokens = (int) input.size();
    g_capture.started = now_s();
    std::vector<llama_token> in = input;
    return llama_decode(g_ctx, llama_batch_get_one(in.data(), (int32_t) in.size())) == 0;
}

static int schema_for(session_state & s, const std::vector<node_info> & nodes) {
    for (size_t i = 0; i < s.schemas.size(); ++i) {
        const auto & sc = s.schemas[i];
        if (sc.size() != nodes.size()) {
            continue;
        }
        bool same = true;
        for (size_t k = 0; k < sc.size() && same; ++k) {
            same = sc[k].name == nodes[k].name && sc[k].op == nodes[k].op && sc[k].count == nodes[k].count &&
                   sc[k].token_dim == nodes[k].token_dim;
        }
        if (same) {
            return (int) i;
        }
    }
    s.schemas.push_back(nodes);
    return (int) s.schemas.size() - 1;
}

static void evict_if_needed(session_state & s) {
    for (auto & st : s.steps) {
        if (s.ram_used <= CFG.ram_budget) {
            break;
        }
        if (!st.evicted && &st != &s.steps.back()) {
            s.ram_used -= st.bytes;
            st.values.reset();
            st.evicted = true;
        }
    }
}

// greedy choice + real probabilities of the best candidates (softmax over all logits)
static void choose(step_record & st) {
    const llama_vocab * vocab = llama_model_get_vocab(g_model);
    const int n_vocab = llama_vocab_n_tokens(vocab);
    const float * logits = llama_get_logits_ith(g_ctx, -1);
    double mx = -INFINITY;
    for (int i = 0; i < n_vocab; ++i) {
        mx = std::max(mx, (double) logits[i]);
    }
    double sum = 0;
    for (int i = 0; i < n_vocab; ++i) {
        sum += std::exp((double) logits[i] - mx);
    }
    std::vector<int> idx(n_vocab);
    for (int i = 0; i < n_vocab; ++i) {
        idx[i] = i;
    }
    const int k = std::min(CFG.top_candidates, n_vocab);
    std::partial_sort(idx.begin(), idx.begin() + k, idx.end(), [&](int a, int b) { return logits[a] > logits[b]; });
    st.candidates.clear();
    for (int i = 0; i < k; ++i) {
        st.candidates.push_back({ idx[i], piece(idx[i]), (float) (std::exp((double) logits[idx[i]] - mx) / sum) });
    }
    st.chosen = idx[0];
    st.chosen_text = st.candidates[0].text;
    st.chosen_prob = st.candidates[0].prob;
}

static void generation_thread(std::vector<llama_token> prompt, int session_id) {
    std::lock_guard<std::mutex> model_lock(g_model_mutex);
    g_busy = true;
    try {
        if (!g_model) {
            throw std::runtime_error("Modell wurde freigegeben");
        }
        new_context();
        const llama_vocab * vocab = llama_model_get_vocab(g_model);
        std::vector<llama_token> input = prompt;
        for (int step = 0;; ++step) {
            {
                std::lock_guard<std::mutex> lock(g_mutex);
                if (g_session.id != session_id || g_session.stop || step >= g_session.max_tokens) {
                    break;
                }
            }
            step_record st;
            st.index = step;
            st.input = input;
            for (auto t : input) {
                st.input_text.push_back(piece(t));
            }
            st.started = now_s();
            if (!decode_step(input, CAPTURE_STORE)) {
                throw std::runtime_error("Rechenschritt fehlgeschlagen (Kontext voll?)");
            }
            st.seconds = now_s() - st.started;
            choose(st);
            st.values = std::make_shared<const std::vector<std::vector<float>>>(std::move(g_capture.values));
            st.hashes = std::move(g_capture.hashes);
            st.times = std::move(g_capture.times);
            if (step % CHECKPOINT_EVERY == 0) {
                st.checkpoint.resize(llama_state_seq_get_size(g_ctx, 0));
                st.checkpoint.resize(llama_state_seq_get_data(g_ctx, st.checkpoint.data(), st.checkpoint.size(), 0));
            }
            for (auto & v : *st.values) {
                st.bytes += v.size() * sizeof(float);
            }
            const bool end = llama_vocab_is_eog(vocab, st.chosen);
            const llama_token chosen = st.chosen;
            {
                std::lock_guard<std::mutex> lock(g_mutex);
                if (g_session.id != session_id) {
                    break;
                }
                st.schema = schema_for(g_session, g_capture.nodes);
                g_session.ram_used += st.bytes;
                g_session.text += end ? "" : st.chosen_text;
                g_session.steps.push_back(std::move(st));
                evict_if_needed(g_session);
                g_session.status = "running";
            }
            if (end) {
                break;
            }
            input = { chosen };
        }
        std::lock_guard<std::mutex> lock(g_mutex);
        if (g_session.id == session_id) {
            g_session.status = g_session.stop ? "stopped" : "finished";
        }
    } catch (const std::exception & e) {
        std::lock_guard<std::mutex> lock(g_mutex);
        if (g_session.id == session_id) {
            g_session.status = "error";
            g_session.error = e.what();
        }
    }
    g_busy = false;
}

// Recompute step `target` exactly as during the recording (same inputs, same capture set) and verify the hashes.
// Returns the values; `verified` tells whether every node's checksum matches the recording.
static std::vector<std::vector<float>> recompute(int target, bool & verified) {
    std::unique_lock<std::mutex> model_lock(g_model_mutex, std::try_to_lock);
    if (!model_lock.owns_lock()) {
        throw std::runtime_error("busy: Die Aufnahme läuft noch – ältere Schritte werden danach exakt nachgerechnet");
    }
    std::vector<std::vector<llama_token>> inputs;
    std::vector<uint64_t> want;
    std::vector<uint8_t> checkpoint;
    int first = 0;
    {
        std::lock_guard<std::mutex> lock(g_mutex);
        for (auto & st : g_session.steps) {
            if (st.index > target) {
                break;
            }
            inputs.push_back(st.input);
            if (st.index == target) {
                want = st.hashes;
            } else if (!st.checkpoint.empty()) {
                checkpoint = st.checkpoint;
                first = st.index + 1;
            }
        }
    }
    auto run = [&](int from, bool & ok) {
        std::vector<std::vector<float>> out;
        for (int i = from; i < (int) inputs.size(); ++i) {
            const bool last = i == target;
            if (!decode_step(inputs[i], last ? CAPTURE_STORE : CAPTURE_DISCARD)) {
                throw std::runtime_error("Nachrechnen fehlgeschlagen");
            }
            if (last) {
                out = std::move(g_capture.values);
                ok = g_capture.hashes == want;
            }
        }
        return out;
    };
    new_context();
    if (first > 0 && llama_state_seq_set_data(g_ctx, checkpoint.data(), checkpoint.size(), 0) > 0) {
        auto out = run(first, verified);
        if (verified) {
            return out;
        }
        new_context();   // the shortcut did not reproduce the bytes: recompute from the very first step
    }
    return run(0, verified);
}

// values of one step (from RAM, or recomputed); `session` tells which session they belong to
static bool step_values(int step, step_values_t & values, std::vector<node_info> & schema,
                        std::vector<uint64_t> & hashes, bool & verified, bool & recomputed, int * session = nullptr) {
    {
        std::lock_guard<std::mutex> lock(g_mutex);
        if (step < 0 || step >= (int) g_session.steps.size()) {
            return false;
        }
        auto & st = g_session.steps[step];
        schema = g_session.schemas[st.schema];
        hashes = st.hashes;
        if (session) *session = g_session.id;
        if (!st.evicted) {
            values = st.values;
            verified = true;
            recomputed = false;
            return true;
        }
    }
    recomputed = true;
    values = std::make_shared<const std::vector<std::vector<float>>>(recompute(step, verified));
    return true;
}

// slice of one node for prompt position `pos` along its token dimension (all values when not per token)
static std::vector<float> slice(const node_info & n, const std::vector<float> & v, int pos) {
    if (pos < 0 || n.token_dim < 1) {
        return v;
    }
    const int64_t * ne = n.ne;
    int64_t inner = 1;
    for (int d = 0; d < n.token_dim; ++d) {
        inner *= ne[d];
    }
    int64_t outer = 1;
    for (int d = n.token_dim + 1; d < 4; ++d) {
        outer *= ne[d];
    }
    const int64_t tokens = ne[n.token_dim];
    if (pos >= tokens) {
        return {};
    }
    std::vector<float> r;
    r.reserve(inner * outer);
    for (int64_t o = 0; o < outer; ++o) {
        const float * base = v.data() + (o * tokens + pos) * inner;
        r.insert(r.end(), base, base + inner);
    }
    return r;
}

// How x was rounded before the dot product. llama.cpp rounds the input of a product with a quantized weight to 8 bits
// (blocks of 32 with an fp16 scale: q8_0/q8_1; or blocks of 256 with a float scale: q8_K), to fp16 or not at all. Which one
// depends on the backend (CPU per weight format, CUDA, Vulkan, Metal …), its version and the kernel it picks. Instead of
// hard-coding that, every candidate is tried and the one whose sums reproduce the recorded y is used: the rounding is
// determined by the model's own numbers, so new backends and new llama.cpp versions are covered without changes.
static void round_blocks(std::vector<float> & x, int block, bool half_scale) {
    for (size_t b = 0; b + block <= x.size(); b += block) {
        float amax = 0;
        for (int i = 0; i < block; ++i) amax = std::max(amax, std::fabs(x[b + i]));
        const float d = amax / 127.0f, id = d ? 1.0f / d : 0.0f;
        const float ds = half_scale ? ggml_fp16_to_fp32(ggml_fp32_to_fp16(d)) : d;
        for (int i = 0; i < block; ++i) x[b + i] = (float) std::lround(x[b + i] * id) * ds;
    }
}
// The CUDA kernel for several tokens at once (MMQ) rounds a little differently: q = round(x · 127/amax), scale 1/(127/amax),
// kept as float or fp16 depending on the weight format.
static void round_blocks_mmq(std::vector<float> & x, int block, bool half_scale) {
    for (size_t b = 0; b + block <= x.size(); b += block) {
        float amax = 0;
        for (int i = 0; i < block; ++i) amax = std::max(amax, std::fabs(x[b + i]));
        const float d_inv = amax == 0.0f ? 0.0f : 127.0f / amax;
        const float d = amax == 0.0f ? 0.0f : 1.0f / d_inv;
        const float ds = half_scale ? ggml_fp16_to_fp32(ggml_fp32_to_fp16(d)) : d;
        for (int i = 0; i < block; ++i) x[b + i] = std::round(x[b + i] * d_inv) * ds;
    }
}
// TF32 (tensor cores, cuBLAS on NVIDIA from Ampere on): 10 bits of mantissa; round to nearest, ties away (cvt.rna) or cut off
static float to_tf32(float v, bool nearest) {
    uint32_t u;
    memcpy(&u, &v, 4);
    if ((u & 0x7f800000u) != 0x7f800000u) u = ((u + (nearest ? 0x1000u : 0u)) & 0xffffe000u);
    memcpy(&v, &u, 4);
    return v;
}
enum weight_rounding { W_NONE, W_F16, W_TF32, W_TF32_CUT };
static float round_weight(float w, weight_rounding r) {
    switch (r) {
        case W_F16: return ggml_fp16_to_fp32(ggml_fp32_to_fp16(w));
        case W_TF32: return to_tf32(w, true);
        case W_TF32_CUT: return to_tf32(w, false);
        default: return w;
    }
}
struct rounding_candidate {
    std::string name;
    std::vector<float> x;
    weight_rounding weights = W_NONE;   // the weights were rounded too (fp16 matrix product, or TF32 tensor cores, e.g. cuBLAS)
};
static std::vector<rounding_candidate> rounding_candidates(const std::vector<float> & x) {
    std::vector<rounding_candidate> out;
    out.push_back({ "keine", x });
    if (x.size() % 32 == 0) {
        out.push_back({ "q8_1", x });
        round_blocks(out.back().x, 32, true);
        out.push_back({ "q8_1_mmq", x });
        round_blocks_mmq(out.back().x, 32, false);
        out.push_back({ "q8_1_mmq_h", x });
        round_blocks_mmq(out.back().x, 32, true);
    }
    if (x.size() % 256 == 0) {
        out.push_back({ "q8_K", x });
        round_blocks(out.back().x, 256, false);
    }
    out.push_back({ "f16", x });
    for (float & v : out.back().x) v = ggml_fp16_to_fp32(ggml_fp32_to_fp16(v));
    out.push_back({ "bf16", x });
    for (float & v : out.back().x) v = ggml_bf16_to_fp32(ggml_fp32_to_bf16(v));
    out.push_back({ "f16+W16", out[out.size() - 2].x, W_F16 });
    out.push_back({ "tf32", x, W_TF32 });
    for (float & v : out.back().x) v = to_tf32(v, true);
    out.push_back({ "tf32_cut", x, W_TF32_CUT });
    for (float & v : out.back().x) v = to_tf32(v, false);
    out.push_back({ "q8_1_mmq_offset", {} });   // filled in by /contrib (needs the weights' block offsets)
    return out;
}

// ------------------------------------------------------------------ HTTP
static json node_json(const node_info & n, int i) {
    return { { "i", i }, { "name", n.name }, { "base", n.base }, { "layer", n.layer }, { "op", n.op }, { "type", n.type },
             { "ne", { n.ne[0], n.ne[1], n.ne[2], n.ne[3] } }, { "count", n.count }, { "token_dim", n.token_dim }, { "w", n.weight_name }, { "in", n.input }, { "src", n.src } };
}

static void cors(httplib::Response & res) {
    res.set_header("Cache-Control", "no-store");
}

// Only programs talk to the engine (the Modellvergleich server, the self-test), never a web page: a page in the browser could
// otherwise use it from any site. So: no CORS, requests that a browser marks as coming from a page (Origin) are refused, the
// host name must be one this engine is meant to be reached as (against DNS rebinding), and POST bodies must be JSON.
static bool host_allowed(std::string host) {
    if (host.empty()) return true;   // HTTP/1.0 clients
    if (host[0] == '[') return true;   // IPv6 literal
    host = host.substr(0, host.rfind(':') == std::string::npos ? host.size() : host.rfind(':'));
    std::transform(host.begin(), host.end(), host.begin(), [](unsigned char c) { return (char) std::tolower(c); });
    if (host == "localhost" || host == "host.docker.internal" || host.find('.') == std::string::npos) return true;   // single names: Docker services
    if (host.find_first_not_of("0123456789.") == std::string::npos) return true;   // IPv4 literal
    return std::find(CFG.allow_hosts.begin(), CFG.allow_hosts.end(), host) != CFG.allow_hosts.end();
}

static void send_json(httplib::Response & res, const json & j, int status = 200) {
    cors(res);
    res.status = status;
    res.set_content(j.dump(-1, ' ', false, json::error_handler_t::replace), "application/json");
}

int main(int argc, char ** argv) {
    std::setlocale(LC_NUMERIC, "C");
    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        auto next = [&]() { return i + 1 < argc ? std::string(argv[++i]) : std::string(); };
        if (a == "--host") CFG.host = next();
        else if (a == "--port") CFG.port = std::stoi(next());
        else if (a == "--ollama") CFG.ollama = next();
        else if (a == "--blobs") CFG.blobs = next();
        else if (a == "-ngl" || a == "--gpu-layers") CFG.n_gpu_layers = std::stoi(next());
        else if (a == "-c" || a == "--ctx") CFG.n_ctx = std::stoi(next());
        else if (a == "-b" || a == "--batch") CFG.n_batch = std::stoi(next());
        else if (a == "-t" || a == "--threads") CFG.n_threads = std::stoi(next());
        else if (a == "--ram-mb") CFG.ram_budget = (size_t) std::stoll(next()) << 20;
        else if (a == "--allow-host") CFG.allow_hosts.push_back(next());
        else if (a == "--allow-model-path") CFG.allow_model_path = true;
        else if (a == "--version") { printf("blick-engine 2, llama.cpp %s\n", llama_build_info()); return 0; }
        else {
            fprintf(stderr, "usage: %s [--host H] [--port P] [--ollama URL] [--blobs DIR] [-ngl N] [-c CTX] [-t THREADS] [--ram-mb MB] [--allow-host NAME] [--allow-model-path]\n", argv[0]);
            return 1;
        }
    }
    ggml_backend_load_all();   // GPU and CPU backends shipped as separate libraries (portable builds); no-op otherwise
    llama_backend_init();
    llama_log_set([](ggml_log_level level, const char * text, void *) {
        if (level >= GGML_LOG_LEVEL_WARN) fputs(text, stderr);
    }, nullptr);

    httplib::Server srv;
    srv.set_pre_routing_handler([](const httplib::Request & req, httplib::Response & res) {
        const char * refused = nullptr;
        if (req.has_header("Origin")) refused = "Anfragen aus dem Browser sind nicht erlaubt";
        else if (!host_allowed(req.get_header_value("Host"))) refused = "Unbekannter Hostname (--allow-host NAME)";
        else if (req.method == "POST" && req.get_header_value("Content-Type").rfind("application/json", 0) != 0) refused = "JSON erwartet (Content-Type: application/json)";
        else if (req.method != "GET" && req.method != "POST") refused = "Methode nicht erlaubt";
        if (!refused) return httplib::Server::HandlerResponse::Unhandled;
        send_json(res, { { "error", refused } }, 403);
        return httplib::Server::HandlerResponse::Handled;
    });

    srv.Get("/status", [](const httplib::Request &, httplib::Response & res) {
        std::lock_guard<std::mutex> lock(g_mutex);
        json devices = json::array();
        for (size_t d = 0; d < ggml_backend_dev_count(); ++d) {
            ggml_backend_dev_t dev = ggml_backend_dev_get(d);
            devices.push_back({ { "name", ggml_backend_dev_name(dev) }, { "description", ggml_backend_dev_description(dev) } });
        }
        send_json(res, { { "engine", "blick-engine" }, { "version", 2 }, { "llama_cpp", llama_build_info() }, { "devices", devices }, { "loaded", g_loaded_path },
                         { "busy", g_busy.load() }, { "session", g_session.id }, { "status", g_session.status },
                         { "steps", g_session.steps.size() }, { "ram_used", g_session.ram_used }, { "ram_budget", CFG.ram_budget },
                         { "gpu_layers", CFG.n_gpu_layers }, { "gpu_layers_used", g_gpu_layers_used }, { "ctx", CFG.n_ctx } });
    });

    srv.Post("/session", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        json body;
        try {
            body = json::parse(req.body);
        } catch (...) {
            return send_json(res, { { "error", "JSON erwartet" } }, 400);
        }
        const std::string model = body.value("model", "");
        std::string path = body.value("model_path", "");
        if (!path.empty() && !CFG.allow_model_path) {
            return send_json(res, { { "error", "model_path ist abgeschaltet (Engine mit --allow-model-path starten)" } }, 403);
        }
        std::lock_guard<std::mutex> control(g_control_mutex);
        // stop a running generation first
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session.stop = true;
        }
        if (g_worker.joinable()) {
            g_worker.join();
        }
        int id;
        {
            // the old answer ends here, before a model may be swapped (its node list points into the old model)
            std::lock_guard<std::mutex> lock(g_mutex);
            reset_session_locked("starting");
            id = g_session.id;
        }
        std::vector<llama_token> prompt;
        int trimmed = 0;
        try {
            std::lock_guard<std::mutex> model_lock(g_model_mutex);
            if (path.empty()) {
                path = resolve_model_path(model);
            }
            load_model(path);
            const llama_vocab * vocab = llama_model_get_vocab(g_model);
            const int max_tokens = std::clamp(body.value("max_tokens", 256), 1, CFG.max_tokens_limit);
            const auto fits = [&](size_t n) { return (int) n <= CFG.n_batch && (int) n + max_tokens + 2 < CFG.n_ctx; };
            if (body.contains("messages") && body["messages"].is_array()) {
                std::vector<common_chat_msg> msgs;
                for (auto & m : body["messages"]) {
                    if (!m.is_object()) continue;
                    common_chat_msg msg;
                    msg.role = m.value("role", "user");
                    msg.content = m.value("content", "");
                    msgs.push_back(msg);
                }
                // a long conversation: the oldest turns are left out until the prompt fits (system prompt and last question stay)
                for (;;) {
                    common_chat_templates_inputs in;
                    in.messages = msgs;
                    in.add_generation_prompt = true;
                    in.enable_thinking = body.value("think", false);
                    prompt = common_tokenize(vocab, common_chat_templates_apply(g_templates.get(), in).prompt.str(), llama_vocab_get_add_bos(vocab), true);
                    const size_t first = !msgs.empty() && msgs[0].role == "system" ? 1 : 0;
                    if (fits(prompt.size()) || msgs.size() <= first + 1) break;
                    msgs.erase(msgs.begin() + first);
                    ++trimmed;
                }
            } else {
                const std::string text = body.value("prompt", "");
                if (!text.empty()) prompt = common_tokenize(vocab, text, llama_vocab_get_add_bos(vocab), true);
            }
            if (prompt.empty()) {
                throw std::runtime_error("Kein Text");
            }
            if (!fits(prompt.size())) {
                throw std::runtime_error("Text zu lang für den Kontext (" + std::to_string(prompt.size()) + " Token, höchstens " +
                                         std::to_string(std::min(CFG.n_batch, CFG.n_ctx - max_tokens - 3)) + ")");
            }
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session.model = model;
            g_session.model_path = path;
            g_session.started = now_s();
            g_session.max_tokens = max_tokens;
        } catch (const std::exception & e) {
            std::lock_guard<std::mutex> lock(g_mutex);
            if (g_session.id == id) {
                g_session.status = "error";
                g_session.error = e.what();
            }
            return send_json(res, { { "error", e.what() } }, 400);
        }
        g_worker = std::thread(generation_thread, prompt, id);
        send_json(res, { { "session", id }, { "prompt_tokens", prompt.size() }, { "trimmed_messages", trimmed }, { "gpu_layers_used", g_gpu_layers_used } });
    });

    srv.Post("/session/stop", [](const httplib::Request &, httplib::Response & res) {
        std::lock_guard<std::mutex> lock(g_mutex);
        g_session.stop = true;
        send_json(res, { { "ok", true } });
    });

    srv.Post("/unload", [](const httplib::Request &, httplib::Response & res) {
        std::lock_guard<std::mutex> control(g_control_mutex);
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session.stop = true;
        }
        if (g_worker.joinable()) {
            g_worker.join();
        }
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            reset_session_locked();
        }
        std::lock_guard<std::mutex> model_lock(g_model_mutex);
        unload_model();
        send_json(res, { { "ok", true } });
    });

    srv.Get("/session", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        const int since = req.has_param("since") ? std::stoi(req.get_param_value("since")) : 0;
        std::lock_guard<std::mutex> lock(g_mutex);
        json steps = json::array();
        for (auto & st : g_session.steps) {
            if (st.index < since) {
                continue;
            }
            json cands = json::array();
            for (auto & c : st.candidates) {
                cands.push_back({ { "id", c.id }, { "text", c.text }, { "p", c.prob } });
            }
            steps.push_back({ { "i", st.index }, { "input", st.input_text }, { "schema", st.schema }, { "bytes", st.bytes },
                              { "in_ram", !st.evicted }, { "seconds", st.seconds }, { "t", st.started - g_session.started },
                              { "chosen", st.chosen_text }, { "chosen_hex", to_hex(st.chosen_text) }, { "p", st.chosen_prob }, { "candidates", cands } });
        }
        json schemas = json::array();
        const int known = req.has_param("schemas") ? std::stoi(req.get_param_value("schemas")) : 0;
        for (size_t i = known; i < g_session.schemas.size(); ++i) {
            json nodes = json::array();
            for (size_t k = 0; k < g_session.schemas[i].size(); ++k) {
                nodes.push_back(node_json(g_session.schemas[i][k], (int) k));
            }
            schemas.push_back({ { "id", i }, { "nodes", nodes } });
        }
        send_json(res, { { "session", g_session.id }, { "status", g_session.status }, { "error", g_session.error },
                         { "model", g_session.model }, { "steps", steps }, { "n_steps", g_session.steps.size() },
                         { "schemas", schemas }, { "n_schemas", g_session.schemas.size() }, { "ram_used", g_session.ram_used } });
    });

    // exact values of chosen elements of one node (e.g. the neurons a picture shows): /pick?step&node&pos&ids=1,5,9
    srv.Get("/pick", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        const int step = std::stoi(req.get_param_value("step"));
        const int node = std::stoi(req.get_param_value("node"));
        const int pos = req.has_param("pos") ? std::stoi(req.get_param_value("pos")) : -1;
        step_values_t shared_values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        int session = 0;
        try {
            if (!step_values(step, shared_values, schema, hashes, verified, recomputed, &session) || node < 0 || node >= (int) shared_values->size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        const std::vector<std::vector<float>> & values = *shared_values;
        std::vector<float> v = slice(schema[node], values[node], pos);
        int last = -1;
        if (pos < 0 && schema[node].token_dim >= 1 && schema[node].ne[schema[node].token_dim] > 1) {
            last = (int) schema[node].ne[schema[node].token_dim] - 1;
            v = slice(schema[node], values[node], last);
        }
        json out = json::array();
        const std::string ids = req.get_param_value("ids");
        for (size_t a = 0; a < ids.size() && out.size() < 1024;) {
            size_t b = ids.find(',', a);
            const long long i = std::atoll(ids.substr(a, b == std::string::npos ? std::string::npos : b - a).c_str());
            out.push_back(i >= 0 && i < (long long) v.size() ? json(v[i]) : json(nullptr));
            if (b == std::string::npos) break;
            a = b + 1;
        }
        // the largest |values| too, for a node the picture starts from
        json top = json::array();
        if (req.has_param("top")) {
            const int k = std::clamp(std::stoi(req.get_param_value("top")), 1, 256);
            std::vector<int> order(v.size());
            for (size_t i = 0; i < v.size(); ++i) order[i] = (int) i;
            const int kk = std::min<int>(k, (int) v.size());
            std::partial_sort(order.begin(), order.begin() + kk, order.end(), [&](int a, int b) { return std::fabs(v[a]) > std::fabs(v[b]); });
            for (int i = 0; i < kk; ++i) top.push_back(order[i]);
        }
        send_json(res, { { "values", out }, { "top", top }, { "n", v.size() }, { "pos", pos < 0 ? last : pos }, { "hash", hex64(hashes[node]) }, { "verified", verified }, { "recomputed", recomputed } });
    });

    // Exact decomposition of one weight product y = W·x for this token: contribution c[j][i] = W[j][i]·x[i].
    // rows: the `rows` outputs with the largest |y| (or the given list); columns: the `cols` inputs with the largest total
    // |contribution| to those rows. llama.cpp rounds x to its dot-product format before multiplying (e.g. 8 bit) – the same
    // rounding is applied here, and every row reports the sum of all its contributions next to the value the model computed.
    srv.Get("/contrib", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        const int step = std::stoi(req.get_param_value("step"));
        const int node = std::stoi(req.get_param_value("node"));
        int pos = req.has_param("pos") ? std::stoi(req.get_param_value("pos")) : -1;
        const int n_rows = std::clamp(req.has_param("rows") ? std::stoi(req.get_param_value("rows")) : 32, 1, 256);
        const int n_cols = std::clamp(req.has_param("cols") ? std::stoi(req.get_param_value("cols")) : 32, 1, 256);
        step_values_t shared_values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        int session = 0;
        try {
            if (!step_values(step, shared_values, schema, hashes, verified, recomputed, &session) || node < 0 || node >= (int) shared_values->size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        const std::vector<std::vector<float>> & values = *shared_values;
        const node_info & n = schema[node];
        if (!n.weight || n.input < 0) {
            return send_json(res, { { "error", "kein Produkt mit Gewichten" } }, 400);
        }
        std::shared_lock<std::shared_mutex> weights_lock(g_weights_mutex);   // reading weights may run next to a computation
        {
            // n.weight belongs to the model of that session: a new session (maybe another model) may have freed it
            std::lock_guard<std::mutex> lock(g_mutex);
            if (!g_model || g_session.id != session || g_session.model_path != g_loaded_path) {
                return send_json(res, { { "error", "Diese Antwort gehört nicht mehr zum geladenen Modell" } }, 409);
            }
        }
        const ggml_tensor * W = n.weight;
        const int64_t K = W->ne[0], M = W->ne[1];
        if (pos < 0 && (int64_t) values[node].size() > M && values[node].size() % M == 0) {
            pos = (int) (values[node].size() / M) - 1;   // prompt step: the last token (the one that predicts the answer)
        }
        const std::vector<float> y = slice(n, values[node], pos);
        std::vector<float> x = slice(schema[n.input], values[n.input], pos);
        const std::vector<float> x_exact = x;
        if ((int64_t) x.size() != K || (int64_t) y.size() != M) {
            return send_json(res, { { "error", "Form passt nicht" } }, 400);
        }
        std::vector<int> rows;
        if (req.has_param("ids")) {
            std::string ids = req.get_param_value("ids");
            for (size_t a = 0; a < ids.size();) {
                size_t b = ids.find(',', a);
                const int r = std::atoi(ids.substr(a, b == std::string::npos ? std::string::npos : b - a).c_str());
                if (r >= 0 && r < M && (int) rows.size() < 256) rows.push_back(r);
                if (b == std::string::npos) break;
                a = b + 1;
            }
        } else {
            std::vector<int> order(M);
            for (int64_t r = 0; r < M; ++r) order[r] = (int) r;
            const int k = (int) std::min<int64_t>(n_rows, M);
            std::partial_sort(order.begin(), order.begin() + k, order.end(), [&](int a, int b) { return std::fabs(y[a]) > std::fabs(y[b]); });
            rows.assign(order.begin(), order.begin() + k);
        }
        // weight rows (dequantized from the model file) and, for formats with an offset per block, those offsets
        std::vector<std::vector<float>> wrow(rows.size(), std::vector<float>(K));
        std::vector<std::vector<float>> offsets(rows.size());
        std::ifstream file;
        if (!open_for_reading(file)) {
            return send_json(res, { { "error", "Modelldatei nicht lesbar: " + g_gguf_path } }, 500);
        }
        for (size_t r = 0; r < rows.size(); ++r) {
            std::string err;
            std::vector<uint8_t> raw;
            if (!read_weight_row(file, n.weight_name, rows[r], K, wrow[r], err, &raw)) {
                return send_json(res, { { "error", err } }, 400);
            }
            offsets[r] = block_offsets(W->type, raw, K);
        }
        // MMQ with an offset format: x rounded with an fp16 scale; per block the offset meets half(d·Σq) instead of Σ(rounded x)
        std::vector<float> mmq_x, mmq_sum;   // rounded x; per block of 32 the fp16 sum the kernel uses
        if (!offsets.empty() && !offsets[0].empty()) {
            mmq_x = x_exact;
            for (int64_t b = 0; b + 32 <= K; b += 32) {
                float amax = 0;
                for (int i = 0; i < 32; ++i) amax = std::max(amax, std::fabs(x_exact[b + i]));
                const float d_inv = amax == 0.0f ? 0.0f : 127.0f / amax, d = amax == 0.0f ? 0.0f : 1.0f / d_inv;
                const float dh = ggml_fp16_to_fp32(ggml_fp32_to_fp16(d));
                int sum_q = 0;
                for (int i = 0; i < 32; ++i) {
                    const float q = std::round(x_exact[b + i] * d_inv);
                    sum_q += (int) q;
                    mmq_x[b + i] = q * dh;
                }
                mmq_sum.push_back(ggml_fp16_to_fp32(ggml_fp32_to_fp16(d * (float) sum_q)));
            }
        }
        // the part of row r that the kernel adds through the offsets beyond Σ w·x (0 for every other rounding)
        const auto kernel_term = [&](size_t r, const std::vector<float> & xr) {
            double t = 0;
            for (size_t k = 0; k < mmq_sum.size(); ++k) {
                double s = 0;
                for (int i = 0; i < 32; ++i) s += xr[32 * k + i];
                t += (double) offsets[r][k] * (mmq_sum[k] - s);
            }
            return t;
        };
        // the rounding of x: the candidate whose sums reproduce the recorded values best
        std::string rounding = "keine";
        weight_rounding weights_rounded = W_NONE;
        json fit = json::array();
        {
            double best = INFINITY;
            for (auto & cand : rounding_candidates(x_exact)) {
                if (cand.name == "q8_1_mmq_offset") {
                    if (mmq_sum.empty()) continue;
                    cand.x = mmq_x;
                }
                double err_sum = 0;
                for (size_t r = 0; r < rows.size(); ++r) {
                    double sum = 0;
                    for (int64_t i = 0; i < K; ++i) {
                        const float w = round_weight(wrow[r][i], cand.weights);
                        sum += (double) w * cand.x[i];
                    }
                    if (cand.name == "q8_1_mmq_offset") sum += kernel_term(r, cand.x);
                    err_sum += std::fabs(sum - y[rows[r]]);
                }
                fit.push_back({ { "rounding", cand.name }, { "deviation", err_sum } });
                if (err_sum < best * 0.999) {   // a later (more special) candidate only if clearly better
                    best = err_sum;
                    rounding = cand.name;
                    x = cand.x;
                    weights_rounded = cand.weights;
                }
            }
        }
        if (weights_rounded != W_NONE) {   // the product used rounded weights: the contributions are made of those values
            for (auto & row : wrow) for (float & w : row) w = round_weight(w, weights_rounded);
        }
        std::vector<double> col_total(K, 0.0);
        json out_rows = json::array();
        for (size_t r = 0; r < rows.size(); ++r) {
            double sum = 0, abs_total = 0;
            for (int64_t i = 0; i < K; ++i) {
                const double ci = (double) wrow[r][i] * x[i];
                sum += ci;
                abs_total += std::fabs(ci);
                col_total[i] += std::fabs(ci);
            }
            // the kernel's own rounding term (MMQ with an offset format): part of the sum, shown separately, never mixed into a line
            const double kernel = rounding == "q8_1_mmq_offset" ? kernel_term(r, x) : 0.0;
            sum += kernel;
            out_rows.push_back({ { "j", rows[r] }, { "y", y[rows[r]] }, { "sum", sum }, { "abs_total", abs_total }, { "kernel", kernel } });
        }
        std::vector<int> cols(K);
        for (int64_t i = 0; i < K; ++i) cols[i] = (int) i;
        const int kc = (int) std::min<int64_t>(n_cols, K);
        std::partial_sort(cols.begin(), cols.begin() + kc, cols.end(), [&](int a, int b) { return col_total[a] > col_total[b]; });
        cols.resize(kc);
        json c = json::array();
        for (size_t r = 0; r < rows.size(); ++r) {
            json line = json::array();
            double shown = 0;
            for (int i : cols) {
                const double ci = (double) wrow[r][i] * x[i];
                shown += std::fabs(ci);
                line.push_back((float) ci);
            }
            out_rows[r]["shown_abs"] = shown;
            double shown_sum = 0;
            for (int i : cols) shown_sum += (double) wrow[r][i] * x[i];
            out_rows[r]["rest"] = out_rows[r]["sum"].get<double>() - shown_sum;   // all other inputs together: lines + rest = sum
            c.push_back(line);
        }
        json xs = json::array(), xq = json::array();
        for (int i : cols) {
            xs.push_back(x_exact[i]);
            xq.push_back(x[i]);
        }
        for (size_t r = 0; r < rows.size(); ++r) {
            json wl = json::array();
            for (int i : cols) wl.push_back(wrow[r][i]);
            out_rows[r]["w"] = wl;   // the weights of the shown inputs (dequantized from the model file)
        }
        send_json(res, { { "step", step }, { "node", node }, { "pos", pos }, { "input", n.input }, { "weight", n.weight_name }, { "weight_type", ggml_type_name(W->type) },
                         { "in_features", K }, { "out_features", M }, { "rounding", rounding }, { "rounding_fit", fit }, { "rows", out_rows }, { "cols", cols }, { "x", xs }, { "x_rounded", xq },
                         { "c", c }, { "verified", verified }, { "recomputed", recomputed } });
    });

    // overview: header JSON + int8 buckets for every node. Each bucket holds the value with the largest magnitude in
    // its range (sign kept), scaled by the node's largest magnitude. With bins >= count every value is its own bucket.
    srv.Get("/overview", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        const int step = std::stoi(req.get_param_value("step"));
        const int pos = req.has_param("pos") ? std::stoi(req.get_param_value("pos")) : -1;
        const int bins = std::clamp(req.has_param("bins") ? std::stoi(req.get_param_value("bins")) : 256, 1, 1 << 16);
        step_values_t shared_values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        try {
            if (!step_values(step, shared_values, schema, hashes, verified, recomputed)) {
                return send_json(res, { { "error", "Schritt unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        const std::vector<std::vector<float>> & values = *shared_values;
        json nodes = json::array();
        std::string data;
        for (size_t k = 0; k < schema.size() && k < values.size(); ++k) {
            std::vector<float> v = slice(schema[k], values[k], pos);
            float amax = 0;
            for (float x : v) {
                if (std::isfinite(x)) amax = std::max(amax, std::fabs(x));
            }
            const size_t n = v.size();
            const size_t b = std::min<size_t>(bins, std::max<size_t>(n, 1));
            const size_t offset = data.size();
            std::vector<float> bucket(b, 0.0f);
            for (size_t j = 0; j < b; ++j) {
                const size_t lo = j * n / b, hi = std::max(lo + 1, (j + 1) * n / b);
                for (size_t q = lo; q < hi && q < n; ++q) {
                    if (std::isfinite(v[q]) && std::fabs(v[q]) > std::fabs(bucket[j])) bucket[j] = v[q];
                }
            }
            // colour scale: the 99th percentile of the magnitudes, so that a few huge values ("massive activations")
            // do not turn everything else black; larger values are shown at full colour (exact values: /values)
            std::vector<float> mags(b);
            for (size_t j = 0; j < b; ++j) mags[j] = std::fabs(bucket[j]);
            const size_t at = std::min(b - 1, (size_t) (b * 0.99));
            std::nth_element(mags.begin(), mags.begin() + at, mags.end());
            float scale = mags[at] > 0 ? mags[at] : amax;
            for (size_t j = 0; j < b; ++j) {
                const int qv = scale > 0 ? (int) std::lround(bucket[j] / scale * 127.0f) : 0;
                data.push_back((char) (int8_t) std::clamp(qv, -127, 127));
            }
            nodes.push_back({ { "i", k }, { "n", n }, { "bins", b }, { "amax", amax }, { "scale", scale }, { "offset", offset },
                              { "hash", hex64(hashes.size() > k ? hashes[k] : 0) } });
        }
        std::vector<float> times;
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            if (step < (int) g_session.steps.size()) times = g_session.steps[step].times;
        }
        json header = { { "step", step }, { "pos", pos }, { "verified", verified }, { "recomputed", recomputed }, { "nodes", nodes },
                        { "times", times } };
        std::string h = header.dump(-1, ' ', false, json::error_handler_t::replace);
        uint32_t len = (uint32_t) h.size();
        std::string out((const char *) &len, 4);
        out += h;
        out += data;
        cors(res);
        res.set_content(out, "application/octet-stream");
    });

    srv.Get("/values", [](const httplib::Request & req, httplib::Response & res) {
        g_last_request = now_s();
        const int step = std::stoi(req.get_param_value("step"));
        const int node = std::stoi(req.get_param_value("node"));
        const int pos = req.has_param("pos") ? std::stoi(req.get_param_value("pos")) : -1;
        step_values_t shared_values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        int session = 0;
        try {
            if (!step_values(step, shared_values, schema, hashes, verified, recomputed, &session) || node < 0 || node >= (int) shared_values->size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        const std::vector<std::vector<float>> & values = *shared_values;
        std::vector<float> v = slice(schema[node], values[node], pos);
        const size_t from = std::min<size_t>(req.has_param("from") ? std::stoull(req.get_param_value("from")) : 0, v.size());
        const size_t count = std::min<size_t>(req.has_param("count") ? std::stoull(req.get_param_value("count")) : v.size(), v.size() - from);
        cors(res);
        res.set_header("X-Hash", hex64(hashes[node]));
        res.set_header("X-Verified", verified ? "1" : "0");
        res.set_header("X-Recomputed", recomputed ? "1" : "0");
        res.set_header("X-Total", std::to_string(v.size()));
        res.set_content(std::string((const char *) (v.data() + from), count * sizeof(float)), "application/octet-stream");
    });

    std::thread([]() {
        for (;;) {
            std::this_thread::sleep_for(std::chrono::seconds(5));
            if (!g_model || g_busy || now_s() - g_last_request < IDLE_UNLOAD_S) continue;
            std::unique_lock<std::mutex> control(g_control_mutex, std::try_to_lock);
            if (!control.owns_lock()) continue;
            std::unique_lock<std::mutex> model_lock(g_model_mutex, std::try_to_lock);
            if (!model_lock.owns_lock() || !g_model) continue;
            {
                std::lock_guard<std::mutex> lock(g_mutex);
                reset_session_locked();
            }
            unload_model();
            fprintf(stderr, "idle: model freed\n");
        }
    }).detach();
    fprintf(stderr, "blick-engine on http://%s:%d (ollama %s, gpu layers %d, ram %zu MB)\n", CFG.host.c_str(), CFG.port,
            CFG.ollama.c_str(), CFG.n_gpu_layers, CFG.ram_budget >> 20);
    srv.listen(CFG.host, CFG.port);
    return 0;
}
