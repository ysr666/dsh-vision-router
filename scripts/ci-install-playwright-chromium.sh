#!/usr/bin/env bash
# Run from the exact Host workspace root, after its frozen dependency install.
# Never substitute a different browser revision or restore a shared cache.
set -euo pipefail
export LC_ALL=C
if output="$(pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install-deps --dry-run chromium 2>&1)"; then
  printf '%s\n' "$output"
  if grep -Fxq 'All system dependencies are installed.' <<< "$output"; then
    echo 'DVR Chromium setup: system dependencies verified; no apt installation needed.'
    pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install chromium
    exit 0
  fi
else
  printf '%s\n' "$output"
fi
echo 'DVR Chromium setup: missing or unverified system dependencies; full installation.'
# Keep the runner's configured signed apt sources. Do not force a public
# mirror, hard-coded distribution codename, or historical DNS address.
# The exact RC5 browser job has demonstrated that the runner mirror works
# even when the canonical archive preflight fails.
pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install --with-deps chromium
