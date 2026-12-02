import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

function fixture(t, mode) {
  const dir = mkdtempSync(join(tmpdir(), 'dvr-playwright-ci-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  copyFileSync(new URL('../scripts/ci-install-playwright-chromium.sh', import.meta.url), join(dir, 'install.sh'))
  writeFileSync(join(dir, 'ci-prefer-ubuntu-archive.sh'), '#!/usr/bin/env bash\nprintf "mirror\\n" >> "$CALL_LOG"\n')
  const mock = [
    '#!/usr/bin/env bash',
    'printf "%s\\n" "$*" >> "$CALL_LOG"',
    'if [[ "$*" == *"install-deps --dry-run chromium" ]]; then',
    '  case "$MODE" in',
    '    ready|download-failure) echo "All system dependencies are installed."; exit 0 ;;',
    '    old) echo "apt-get install -y packages"; exit 0 ;;',
    '    misleading) echo "All system dependencies are installed."; exit 1 ;;',
    '    *) echo "Missing system dependencies"; exit 1 ;;',
    '  esac',
    'fi',
    'if [[ "$MODE" == download-failure ]]; then exit 7; fi',
    'if [[ "$MODE" == full-failure ]]; then exit 8; fi',
    'exit 0',
    '',
  ].join('\n')
  writeFileSync(join(dir, 'pnpm'), mock, { mode: 0o755 })
  const log = join(dir, 'calls')
  const result = spawnSync('bash', [join(dir, 'install.sh')], {
    cwd: dir, env: { ...process.env, PATH: dir + ':' + process.env.PATH, CALL_LOG: log, MODE: mode }, encoding: 'utf8',
  })
  const calls = readFileSync(log, 'utf8').trim().split('\n')
  return { status: result.status, calls }
}
const cli = '--filter @deepseek-ai/dsh-web-frontend exec playwright '
test('exact Chromium installer skips apt only after positive verified readiness', { skip: process.platform !== 'linux' }, t => {
  const { status, calls } = fixture(t, 'ready')
  assert.equal(status, 0)
  assert.deepEqual(calls, [cli + 'install-deps --dry-run chromium', cli + 'install chromium'])
})
for (const mode of ['old', 'missing', 'misleading', 'full-failure']) {
  test('Chromium installer falls back on ' + mode, { skip: process.platform !== 'linux' }, t => {
    const { status, calls } = fixture(t, mode)
    assert.equal(status, mode === 'full-failure' ? 8 : 0)
    assert.deepEqual(calls, [cli + 'install-deps --dry-run chromium', 'mirror', cli + 'install --with-deps chromium'])
  })
}
test('exact browser download failure is not reported as success', { skip: process.platform !== 'linux' }, t => {
  const { status, calls } = fixture(t, 'download-failure')
  assert.equal(status, 7)
  assert.deepEqual(calls, [cli + 'install-deps --dry-run chromium', cli + 'install chromium'])
})
