#!/usr/bin/env bash
set -euo pipefail

echo "[secret-scan] Scanning repository files for sensitive credentials..."

PATTERN='(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|https?://[^/\s:@]+:[^/\s@]+@)'

FOUND=0
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  while IFS= read -r -d '' file; do
    [[ -f "$file" ]] || continue
    [[ "$file" == "scripts/secret-scan.sh" ]] && continue
    [[ "$file" == *"security.ts" ]] && continue
    if grep -En "$PATTERN" "$file" >/dev/null 2>&1; then
      echo "[secret-scan] POTENTIAL SECRET in $file:"
      grep -En "$PATTERN" "$file"
      FOUND=1
    fi
  done < <(git ls-files -z)
else
  while IFS= read -r -d '' file; do
    [[ "$file" == *"/node_modules/"* ]] && continue
    [[ "$file" == *"/lib/"* ]] && continue
    [[ "$file" == *"/dist/"* ]] && continue
    [[ "$file" == *"scripts/secret-scan.sh" ]] && continue
    [[ "$file" == *"security.ts" ]] && continue
    if grep -En "$PATTERN" "$file" >/dev/null 2>&1; then
      echo "[secret-scan] POTENTIAL SECRET in $file:"
      grep -En "$PATTERN" "$file"
      FOUND=1
    fi
  done < <(find . -type f -print0)
fi

if [[ "$FOUND" -ne 0 ]]; then
  echo "[secret-scan] FAILED: potential secrets detected."
  exit 1
fi

echo "[secret-scan] Clean: 0 secrets detected."
