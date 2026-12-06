import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/ci-install-x11-apt.sh', import.meta.url))
const linux = process.platform === 'linux'
function fixture(t, mode) {
  const dir = mkdtempSync(join(tmpdir(), 'dvr-x11-apt-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sources = join(dir, 'apt')
  mkdirSync(join(sources, 'sources.list.d'), { recursive: true })
  const source = 'Types: deb\nURIs: http://us-west-2.ec2.archive.ubuntu.com/ubuntu/\nSuites: resolute resolute-updates\nComponents: main universe\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n\nTypes: deb\nURIs: https://security.ubuntu.com/ubuntu/\nSuites: resolute-security\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n'
  const original = join(sources, 'sources.list.d', 'ubuntu.sources')
  writeFileSync(original, source)
  writeFileSync(join(sources, 'sources.list.d', 'mirror.list'), 'deb mirror+file:/etc/apt/apt-mirrors.txt noble main\n')
  writeFileSync(join(dir, 'sudo'), [
    '#!/usr/bin/env bash',
    'printf "%s\\n" "$*" >> "$CALL_LOG"',
    'if [[ "$*" == *"Dir::Etc::sourceparts="* ]]; then',
    '  for arg in "$@"; do',
    '    if [[ "$arg" == Dir::Etc::sourceparts=* ]]; then',
    '      cat "${arg#*=}/ubuntu.sources" > "$FALLBACK_LOG"',
    '      cat "${arg#*=}/mirror.list" >> "$FALLBACK_LOG"',
    '    fi',
    '  done',
    'fi',
    'if [[ "$*" == *"--no-download"* ]]; then',
    '  [[ "$MODE" != install-failure ]] || exit 42',
    '  exit 0',
    'fi',
    'if [[ "$*" == *"Dir::Etc::sourceparts="* ]]; then',
    '  if [[ "$MODE" == double-failure ]]; then echo "Connection timed out"; exit 100; fi',
    '  exit 0',
    'fi',
    'if [[ "$*" == *"update" ]]; then',
    '  if [[ "$MODE" == update-timeout ]]; then exit 124; fi',
    '  if [[ "$MODE" == update-killed ]]; then exit 137; fi',
    '  if [[ "$MODE" == killed-auth ]]; then echo "NO_PUBKEY"; exit 137; fi',
    '  if [[ "$MODE" == auth ]]; then echo "NO_PUBKEY; Connection timed out"; exit 100; fi',
    '  exit 0',
    'fi',
    'case "$MODE" in',
    '  download-timeout|double-failure) echo "Connection timed out"; exit 100 ;;',
    '  download-killed) exit 137 ;;',
    '  killed-integrity) echo "Hash Sum mismatch"; exit 137 ;;',
    '  integrity) echo "Hash Sum mismatch; Connection timed out"; exit 100 ;;',
    '  unknown) echo "Unable to locate package"; exit 100 ;;',
    'esac',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 })
  const calls = join(dir, 'calls')
  const fallback = join(dir, 'fallback')
  const result = spawnSync('bash', ['-c', 'source "$1"; install_x11 "$2"', 'test', script, sources], {
    encoding: 'utf8',
    env: { ...process.env, PATH: dir + ':' + process.env.PATH, MODE: mode, CALL_LOG: calls, FALLBACK_LOG: fallback },
    timeout: 10_000,
  })
  assert.equal(readFileSync(original, 'utf8'), source, 'system source never mutated')
  return { status: result.status, calls: readFileSync(calls, 'utf8').trim().split('\n'), fallback, output: result.stdout + result.stderr }
}

test('X11 apt uses bounded download then one offline install', { skip: !linux }, t => {
  const r = fixture(t, 'success')
  assert.equal(r.status, 0, r.output)
  assert.equal(r.calls.length, 3)
  assert.match(r.calls[0], /timeout --kill-after=10s 75s apt-get.*Acquire::Retries=1.*Error-Mode=any.*update$/)
  assert.match(r.calls[1], /120s apt-get.*install --download-only -y xvfb imagemagick scrot$/)
  assert.match(r.calls[2], /apt-get --no-download install -y xvfb imagemagick scrot$/)
})

for (const mode of ['update-timeout', 'download-timeout', 'update-killed', 'download-killed']) {
  test('X11 apt recovers ' + mode + ' using signed canonical source', { skip: !linux }, t => {
    const r = fixture(t, mode)
    assert.equal(r.status, 0, r.output)
    assert.equal(r.calls.length, mode.startsWith('update-') ? 4 : 5)
    const text = readFileSync(r.fallback, 'utf8')
    assert.match(text, /URIs: https:\/\/archive\.ubuntu\.com\/ubuntu\//)
    assert.match(text, /Suites: resolute resolute-updates/)
    assert.match(text, /Signed-By: \/usr\/share\/keyrings\/ubuntu-archive-keyring.gpg/)
    assert.match(text, /URIs: https:\/\/security\.ubuntu\.com\/ubuntu\//)
    assert.match(text, /deb https:\/\/archive\.ubuntu\.com\/ubuntu\/ noble main/)
    assert.equal(r.calls.filter(x => x.includes('--no-download')).length, 1)
  })
}
for (const mode of ['auth', 'integrity', 'unknown', 'double-failure', 'install-failure', 'killed-auth', 'killed-integrity']) {
  test('X11 apt fails closed on ' + mode, { skip: !linux }, t => {
    const r = fixture(t, mode)
    assert.equal(r.status, mode === 'install-failure' ? 42 : mode.startsWith('killed-') ? 137 : 100, r.output)
    assert.equal(r.calls.length, ({ auth: 1, integrity: 2, unknown: 2, 'double-failure': 3, 'install-failure': 3, 'killed-auth': 1, 'killed-integrity': 2 })[mode])
    assert.equal(r.calls.filter(x => x.includes('--no-download')).length, mode === 'install-failure' ? 1 : 0)
  })
}
