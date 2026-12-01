#!/usr/bin/env bash
# Looks for things that don't belong in the repository before a commit/push.
#   scripts/check_leaks.sh            → every file git would check in (or all files if there is no repository yet)
#   scripts/check_leaks.sh --staged   → only the current commit
# Own terms (host names, IPs, names) go into .leak-denylist (one regex per line, NOT checked in).
set -euo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || (cd "$(dirname "$0")/.." && pwd))"

PATTERNS=(
  'sk-or-v1-[0-9a-f]{20,}' 'sk-[A-Za-z0-9_-]{30,}' 'hf_[A-Za-z0-9]{30,}' 'glpat-[A-Za-z0-9_-]{20}' 'gh[pousr]_[A-Za-z0-9]{30,}' 'AKIA[0-9A-Z]{16}'
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  '\b100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}\b'   # Tailscale / CGNAT
  '\b192\.168\.[0-9]{1,3}\.[0-9]{1,3}\b' '\b10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\b'
  '[a-z0-9-]+\.ts\.net' 'tail[0-9a-f]{6}' '/home/[a-z]' '/Users/[A-Za-z]'
)
if [[ -f .leak-denylist ]]; then
  while IFS= read -r line; do [[ -n "$line" && "$line" != \#* ]] && PATTERNS+=("$line"); done < .leak-denylist
fi
REGEX=$(IFS='|'; echo "${PATTERNS[*]}")

if [[ "${1:-}" == "--staged" ]]; then
  mapfile -t FILES < <(git diff --cached --name-only --diff-filter=ACM)
elif git rev-parse --git-dir >/dev/null 2>&1; then
  mapfile -t FILES < <(git ls-files --cached --others --exclude-standard)
else
  mapfile -t FILES < <(find . -type f -not -path './.git/*' -not -path './lokal/*' -not -name '.leak-denylist' -not -path '*/__pycache__/*' | sed 's|^\./||')
fi

FOUND=0
for file in "${FILES[@]}"; do
  [[ -f "$file" ]] || continue
  case "$file" in .leak-denylist|scripts/check_leaks.sh) continue;; esac
  # .env belongs to the project but must not contain keys that are set
  if [[ "$file" == .env ]] && grep -nE '^[A-Z_]*(KEY|TOKEN|SECRET)=.+' "$file"; then echo "   ↑ key in .env"; FOUND=1; fi
  if hits=$(grep -a -n -i -E "$REGEX" "$file" 2>/dev/null | cut -c1-160 | head -5); then
    [[ -n "$hits" ]] && { echo "── $file"; echo "$hits"; FOUND=1; }
  fi
  # PDF metadata: dates, tools, paths
  if [[ "$file" == *.pdf ]] && command -v pdfinfo >/dev/null; then
    pdfinfo "$file" 2>/dev/null | grep -E '^(Author|Creator|Producer|Title):' && { echo "   ↑ metadata in $file"; FOUND=1; } || true
  fi
done

if [[ $FOUND -ne 0 ]]; then echo; echo "Leak check: matches found (see above)."; exit 1; fi
echo "Leak check: ${#FILES[@]} files, no matches."
