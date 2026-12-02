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

struct step_record {
    int index = 0;
    std::vector<llama_token> input;        // tokens fed in this step (prompt: all of them)
    std::vector<std::string> input_text;
    int schema = -1;                       // index into session.schemas
    std::vector<std::vector<float>> values;   // per node, exact (empty when evicted)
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
static bool read_weight_row(std::ifstream & file, const std::string & name, int64_t row, int64_t K, std::vector<float> & out, std::string & err) {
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
    return true;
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
        for (int d = 1; d < 4; ++d) {
            if (t->ne[d] == c.n_batch_tokens) {
                info.token_dim = d;
                break;
            }
        }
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
        "“ kennt diese Engine (llama.cpp " + llama_build_info() + ") vermutlich noch nicht. Neuere Engine: python engine/setup.py --update";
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
            st.values.clear();
            st.values.shrink_to_fit();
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
        new_context();
        const llama_vocab * vocab = llama_model_get_vocab(g_model);
        std::vector<llama_token> input = prompt;
        for (int step = 0;; ++step) {
            {
                std::lock_guard<std::mutex> lock(g_mutex);
                if (g_session.id != session_id || g_session.stop || step > g_session.max_tokens) {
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
            st.values = std::move(g_capture.values);
            st.hashes = std::move(g_capture.hashes);
            st.times = std::move(g_capture.times);
            if (step % CHECKPOINT_EVERY == 0) {
                st.checkpoint.resize(llama_state_seq_get_size(g_ctx, 0));
                st.checkpoint.resize(llama_state_seq_get_data(g_ctx, st.checkpoint.data(), st.checkpoint.size(), 0));
            }
            for (auto & v : st.values) {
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

// values of one step (from RAM, or recomputed); pos: token position inside a prompt step (-1: whole tensor)
static bool step_values(int step, std::vector<std::vector<float>> & values, std::vector<node_info> & schema,
                        std::vector<uint64_t> & hashes, bool & verified, bool & recomputed) {
    {
        std::lock_guard<std::mutex> lock(g_mutex);
        if (step < 0 || step >= (int) g_session.steps.size()) {
            return false;
        }
        auto & st = g_session.steps[step];
        schema = g_session.schemas[st.schema];
        hashes = st.hashes;
        if (!st.evicted) {
            values = st.values;
            verified = true;
            recomputed = false;
            return true;
        }
    }
    recomputed = true;
    values = recompute(step, verified);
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
struct rounding_candidate {
    std::string name;
    std::vector<float> x;
    bool weights_f16 = false;   // the weights too were converted to fp16 (dequantize + fp16 matrix product, e.g. cuBLAS)
};
static std::vector<rounding_candidate> rounding_candidates(const std::vector<float> & x) {
    std::vector<rounding_candidate> out;
    out.push_back({ "keine", x });
    if (x.size() % 32 == 0) {
        out.push_back({ "q8_1", x });
        round_blocks(out.back().x, 32, true);
    }
    if (x.size() % 256 == 0) {
        out.push_back({ "q8_K", x });
        round_blocks(out.back().x, 256, false);
    }
    out.push_back({ "f16", x });
    for (float & v : out.back().x) v = ggml_fp16_to_fp32(ggml_fp32_to_fp16(v));
    out.push_back({ "bf16", x });
    for (float & v : out.back().x) v = ggml_bf16_to_fp32(ggml_fp32_to_bf16(v));
    out.push_back({ "f16+W16", out[out.size() - 2].x, true });
    return out;
}

// ------------------------------------------------------------------ HTTP
static json node_json(const node_info & n, int i) {
    return { { "i", i }, { "name", n.name }, { "base", n.base }, { "layer", n.layer }, { "op", n.op }, { "type", n.type },
             { "ne", { n.ne[0], n.ne[1], n.ne[2], n.ne[3] } }, { "count", n.count }, { "token_dim", n.token_dim }, { "w", n.weight_name }, { "in", n.input }, { "src", n.src } };
}

static void cors(httplib::Response & res) {
    res.set_header("Access-Control-Allow-Origin", "*");
    res.set_header("Cache-Control", "no-store");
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
        else if (a == "--version") { printf("blick-engine 2, llama.cpp %s\n", llama_build_info()); return 0; }
        else {
            fprintf(stderr, "usage: %s [--host H] [--port P] [--ollama URL] [--blobs DIR] [-ngl N] [-c CTX] [-t THREADS] [--ram-mb MB]\n", argv[0]);
            return 1;
        }
    }
    ggml_backend_load_all();   // GPU and CPU backends shipped as separate libraries (portable builds); no-op otherwise
    llama_backend_init();
    llama_log_set([](ggml_log_level level, const char * text, void *) {
        if (level >= GGML_LOG_LEVEL_WARN) fputs(text, stderr);
    }, nullptr);

    httplib::Server srv;
    srv.Options(R"(.*)", [](const httplib::Request &, httplib::Response & res) {
        cors(res);
        res.set_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.set_header("Access-Control-Allow-Headers", "Content-Type");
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
        // stop a running generation first
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session.stop = true;
        }
        if (g_worker.joinable()) {
            g_worker.join();
        }
        std::vector<llama_token> prompt;
        std::string model = body.value("model", ""), path = body.value("model_path", "");
        try {
            std::lock_guard<std::mutex> model_lock(g_model_mutex);
            if (path.empty()) {
                path = resolve_model_path(model);
            }
            load_model(path);
            std::string text;
            if (body.contains("messages")) {
                common_chat_templates_inputs in;
                for (auto & m : body["messages"]) {
                    common_chat_msg msg;
                    msg.role = m.value("role", "user");
                    msg.content = m.value("content", "");
                    in.messages.push_back(msg);
                }
                in.add_generation_prompt = true;
                in.enable_thinking = body.value("think", false);
                text = common_chat_templates_apply(g_templates.get(), in).prompt.str();
            } else {
                text = body.value("prompt", "");
            }
            if (text.empty()) {
                return send_json(res, { { "error", "Kein Text" } }, 400);
            }
            const llama_vocab * vocab = llama_model_get_vocab(g_model);
            prompt = common_tokenize(vocab, text, llama_vocab_get_add_bos(vocab), true);
            if ((int) prompt.size() > CFG.n_batch || (int) prompt.size() + 2 >= CFG.n_ctx) {
                return send_json(res, { { "error", "Text zu lang für den Kontext" } }, 400);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 400);
        }
        int id;
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            const int next_id = g_session.id + 1;
            g_session = session_state();
            g_session.id = next_id;
            g_session.model = model;
            g_session.model_path = path;
            g_session.status = "starting";
            g_session.started = now_s();
            g_session.max_tokens = std::clamp(body.value("max_tokens", 256), 1, CFG.max_tokens_limit);
            id = g_session.id;
        }
        g_worker = std::thread(generation_thread, prompt, id);
        send_json(res, { { "session", id }, { "prompt_tokens", prompt.size() }, { "gpu_layers_used", g_gpu_layers_used } });
    });

    srv.Post("/session/stop", [](const httplib::Request &, httplib::Response & res) {
        std::lock_guard<std::mutex> lock(g_mutex);
        g_session.stop = true;
        send_json(res, { { "ok", true } });
    });

    srv.Post("/unload", [](const httplib::Request &, httplib::Response & res) {
        {
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session.stop = true;
        }
        if (g_worker.joinable()) {
            g_worker.join();
        }
        std::lock_guard<std::mutex> model_lock(g_model_mutex);
        unload_model();
        std::lock_guard<std::mutex> lock(g_mutex);
        g_session = session_state();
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
        std::vector<std::vector<float>> values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        try {
            if (!step_values(step, values, schema, hashes, verified, recomputed) || node < 0 || node >= (int) values.size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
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
        std::vector<std::vector<float>> values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        try {
            if (!step_values(step, values, schema, hashes, verified, recomputed) || node < 0 || node >= (int) values.size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        const node_info & n = schema[node];
        if (!n.weight || n.input < 0) {
            return send_json(res, { { "error", "kein Produkt mit Gewichten" } }, 400);
        }
        std::shared_lock<std::shared_mutex> weights_lock(g_weights_mutex);   // reading weights may run next to a computation
        if (!g_model) {
            return send_json(res, { { "error", "Modell nicht geladen" } }, 409);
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
        // weight rows (dequantized from the model file)
        std::vector<std::vector<float>> wrow(rows.size(), std::vector<float>(K));
        std::ifstream file;
        if (!open_for_reading(file)) {
            return send_json(res, { { "error", "Modelldatei nicht lesbar: " + g_gguf_path } }, 500);
        }
        for (size_t r = 0; r < rows.size(); ++r) {
            std::string err;
            if (!read_weight_row(file, n.weight_name, rows[r], K, wrow[r], err)) {
                return send_json(res, { { "error", err } }, 400);
            }
        }
        // the rounding of x: the candidate whose sums reproduce the recorded values best
        std::string rounding = "keine";
        bool weights_f16 = false;
        json fit = json::array();
        {
            double best = INFINITY;
            const bool can_f16 = W->type != GGML_TYPE_F32;
            for (auto & cand : rounding_candidates(x_exact)) {
                if (cand.weights_f16 && !can_f16) continue;
                double err_sum = 0;
                for (size_t r = 0; r < rows.size(); ++r) {
                    double sum = 0;
                    for (int64_t i = 0; i < K; ++i) {
                        const float w = cand.weights_f16 ? ggml_fp16_to_fp32(ggml_fp32_to_fp16(wrow[r][i])) : wrow[r][i];
                        sum += (double) w * cand.x[i];
                    }
                    err_sum += std::fabs(sum - y[rows[r]]);
                }
                fit.push_back({ { "rounding", cand.name }, { "deviation", err_sum } });
                if (err_sum < best * 0.999) {   // a later (more special) candidate only if clearly better
                    best = err_sum;
                    rounding = cand.name;
                    x = cand.x;
                    weights_f16 = cand.weights_f16;
                }
            }
        }
        if (weights_f16) {   // the product used the weights in fp16: the contributions are those values
            for (auto & row : wrow) for (float & w : row) w = ggml_fp16_to_fp32(ggml_fp32_to_fp16(w));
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
            out_rows.push_back({ { "j", rows[r] }, { "y", y[rows[r]] }, { "sum", sum }, { "abs_total", abs_total } });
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
        std::vector<std::vector<float>> values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        try {
            if (!step_values(step, values, schema, hashes, verified, recomputed)) {
                return send_json(res, { { "error", "Schritt unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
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
        std::vector<std::vector<float>> values;
        std::vector<node_info> schema;
        std::vector<uint64_t> hashes;
        bool verified = false, recomputed = false;
        try {
            if (!step_values(step, values, schema, hashes, verified, recomputed) || node < 0 || node >= (int) values.size()) {
                return send_json(res, { { "error", "unbekannt" } }, 404);
            }
        } catch (const std::exception & e) {
            return send_json(res, { { "error", e.what() } }, 500);
        }
        std::vector<float> v = slice(schema[node], values[node], pos);
        const size_t from = std::min<size_t>(req.has_param("from") ? std::stoull(req.get_param_value("from")) : 0, v.size());
        const size_t count = std::min<size_t>(req.has_param("count") ? std::stoull(req.get_param_value("count")) : v.size(), v.size() - from);
        cors(res);
        res.set_header("X-Hash", hex64(hashes[node]));
        res.set_header("X-Verified", verified ? "1" : "0");
        res.set_header("X-Recomputed", recomputed ? "1" : "0");
        res.set_header("X-Total", std::to_string(v.size()));
        res.set_header("Access-Control-Expose-Headers", "X-Hash, X-Verified, X-Recomputed, X-Total");
        res.set_content(std::string((const char *) (v.data() + from), count * sizeof(float)), "application/octet-stream");
    });

    std::thread([]() {
        for (;;) {
            std::this_thread::sleep_for(std::chrono::seconds(5));
            if (!g_model || g_busy || now_s() - g_last_request < IDLE_UNLOAD_S) continue;
            std::unique_lock<std::mutex> model_lock(g_model_mutex, std::try_to_lock);
            if (!model_lock.owns_lock() || !g_model) continue;
            unload_model();
            std::lock_guard<std::mutex> lock(g_mutex);
            g_session = session_state();
            fprintf(stderr, "idle: model freed\n");
        }
    }).detach();
    fprintf(stderr, "blick-engine on http://%s:%d (ollama %s, gpu layers %d, ram %zu MB)\n", CFG.host.c_str(), CFG.port,
            CFG.ollama.c_str(), CFG.n_gpu_layers, CFG.ram_budget >> 20);
    srv.listen(CFG.host, CFG.port);
    return 0;
}
