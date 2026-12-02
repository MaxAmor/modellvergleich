#!/usr/bin/env bash
# Builds the Blick engine: fetches llama.cpp at a tested commit, adds engine/ as an example and compiles it.
#   bash engine/build.sh            → with CUDA when nvcc is found, else CPU
#   CUDA=0 bash engine/build.sh     → CPU only
# Result: engine/llama.cpp/build/bin/llama-blick-engine
set -euo pipefail
LLAMA_COMMIT=51b2562cd0db941d14dd58b39ccdd84c3ecd1086   # tested; newer versions support newer architectures
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/llama.cpp"
if [ ! -d "$SRC/.git" ]; then
  git clone --filter=blob:none https://github.com/ggml-org/llama.cpp "$SRC"
fi
git -C "$SRC" fetch -q origin "$LLAMA_COMMIT" 2>/dev/null || true
git -C "$SRC" checkout -q "${LLAMA_REF:-$LLAMA_COMMIT}"
mkdir -p "$SRC/examples/blick-engine"
cp "$HERE/blick-engine.cpp" "$HERE/CMakeLists.txt" "$SRC/examples/blick-engine/"
grep -q "add_subdirectory(blick-engine)" "$SRC/examples/CMakeLists.txt" || echo "add_subdirectory(blick-engine)" >> "$SRC/examples/CMakeLists.txt"
FLAGS=(-DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF)
if [ "${CUDA:-auto}" != "0" ] && command -v nvcc >/dev/null; then FLAGS+=(-DGGML_CUDA=ON); fi
cmake -S "$SRC" -B "$SRC/build" "${FLAGS[@]}"
cmake --build "$SRC/build" --target llama-blick-engine -j "$(nproc 2>/dev/null || echo 4)"
echo "fertig: $SRC/build/bin/llama-blick-engine"
