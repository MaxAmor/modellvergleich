#!/usr/bin/env bash
# Kept for older instructions: builds the engine from source. Same as `python3 engine/install.py --build`.
#   CUDA=0 bash engine/build.sh    → CPU only        LLAMA_REF=<tag> → that llama.cpp version
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ARGS=(--build)
[ "${CUDA:-auto}" = "0" ] && ARGS+=(--backend cpu)
[ -n "${LLAMA_REF:-}" ] && { [ "$LLAMA_REF" = master ] || [ "$LLAMA_REF" = latest ] && ARGS+=(--update) || ARGS+=(--ref "$LLAMA_REF"); }
exec python3 "$HERE/install.py" "${ARGS[@]}" "$@"
