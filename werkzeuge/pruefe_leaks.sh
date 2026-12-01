#!/usr/bin/env bash
# Moved to scripts/check_leaks.sh – kept for existing clones whose pre-commit hook still calls this path.
exec "$(dirname "$0")/../scripts/check_leaks.sh" "$@"
