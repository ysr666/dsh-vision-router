#!/usr/bin/env bash
# Run from the exact Host workspace root, after its frozen dependency install.
# Never substitute a different browser revision or restore a shared cache.
set -euo pipefail
script_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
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
bash "$script_dir/ci-prefer-ubuntu-archive.sh"
pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install --with-deps chromium
