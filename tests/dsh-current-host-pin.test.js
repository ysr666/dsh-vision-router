import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CURRENT_HOST_RELEASE_SHA, CURRENT_HOST_PIN_PATH, readCurrentHostPin, validateCurrentHostPin } from '../scripts/dsh-current-host-pin.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = '42235f1263a2e7bd2e07617d27f498dcbb77a261'
test('Current Host gate source is exact, immutable, and independent of Alpha', () => {
  assert.equal(CURRENT_HOST_PIN_PATH, path.join(root, 'config/dsh-current-host-pin.json'))
  assert.deepEqual(readCurrentHostPin(), {version:'0.3.0-rc.5',sha:source})
  assert.equal(CURRENT_HOST_RELEASE_SHA,source)
  const alpha=JSON.parse(readFileSync(path.join(root,'config/dsh-alpha-settings-pin.json'),'utf8'))
  assert.match(alpha.version, /^\d+\.\d+\.\d+-alpha\.\d+$/)
  assert.notEqual(alpha.sha, source, 'fixed Current Host pin must not track the moving Alpha SHA')
})
test('Current Host pin strictly rejects version drift and malicious or malformed inputs', () => {
  for (const invalid of [null,[],{}, {version:'0.2.2-alpha.3',sha:source},{version:'0.2.2-rc.1',sha:source},{version:'0.2.2-rc.5',sha:source},{version:'0.3.0-rc.4',sha:source},{version:'0.3.0-rc.5',sha:'9c2670d3bce5275e0d1610272958121af87787bb'},{version:'0.3.0-rc.5\nfoo=1',sha:source},{version:'0.3.0-rc.5',sha:source+'\nfoo=1'},{version:'0.3.0-rc.5',sha:'f'.repeat(40)},{version:'0.3.0-rc.5',sha:'f'.repeat(40),other:true}]){
    assert.throws(()=>validateCurrentHostPin(invalid))
  }
})
test('Current Host read command creates exact GitHub step output and rejects writes', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'dvr-current-host-pin-'))
  try {
    const out=path.join(temp,'out')
    const script=path.join(root,'scripts/dsh-current-host-pin.mjs')
    const run=(args)=>spawnSync(process.execPath,[script,...args],{env:{...process.env,GITHUB_OUTPUT:out},encoding:'utf8'})
    assert.equal(run(['read']).status,0)
    assert.equal(readFileSync(out,'utf8'), 'version=0.3.0-rc.5\nsha='+source+'\n')
    assert.notEqual(run(['update',source]).status,0)
  }finally{rmSync(temp,{recursive:true,force:true})}
})
test('Current Host Host Gate validates exactly pinned source across all supported platforms', () => {
  const gate=readFileSync(path.join(root,'.github/workflows/dsh-current-host-gate.yml'),'utf8')
  const alpha=readFileSync(path.join(root,'.github/workflows/dsh-alpha-settings-host-gate.yml'),'utf8')
  const channels=readFileSync(path.join(root,'.github/workflows/dsh-latest-canary.yml'),'utf8')
  assert.match(channels, /- 'config\/dsh-current-host-pin\.json'/, 'a reviewed RC pin update also checks published channels')
  assert.match(channels, /dist_tag: latest\b/)
  assert.match(channels, /dist_tag: next\b/)
  const count=(str,needle)=>str.split(needle).length-1
  assert.equal(count(gate,'run: node dvr/scripts/dsh-current-host-pin.mjs read'),3)
  assert.equal(count(gate, 'ref: '+source+' # dsh-v0.3.0-rc.5 immutable reviewed release'),3)
  assert.equal(count(gate, 'ref: '+ '$'+'{{ steps.pin.outputs.sha }}'),0)
  assert.match(gate,/permissions:\n  contents: read/)
  assert.equal(count(gate,'persist-credentials: false'),6)
  assert.doesNotMatch(gate, /actions\/cache\/|dsh-build-cache|hashFiles\(/,
    'Current Host checkout and build must not restore or seed privileged Actions caches')
  assert.match(gate,/node: \[24\.22\.3, 26\.13\.1\]/)
  assert.equal(count(gate,'node-version: 24.22.3'),2)
  assert.doesNotMatch(gate, /24\.9\.0|24\.21\.0/, 'rc.5 cannot run on the previous Host toolchain')
  assert.match(gate,/DSH_EXPECTED_COMMIT: /)
  assert.match(gate,/DVR_EXPECT_NATIVE_SETTINGS_ICON: '1'/)
  assert.match(gate,/dsh-preview-settings-browser-lifecycle-smoke\.mjs/)
  assert.match(gate,/dsh017-desktop-multiplugin-smoke\.mjs/)
  assert.match(gate,/dsh-rc3-agent-order-contract\.mjs/)
  assert.match(gate, /dsh-rc3-session-batch-integration\.mjs/)
  assert.match(gate, /Verify DVR feed integration with real Current Host Session atomic batches/)
  assert.match(gate, /Verify upstream Current Host DeepSeek refusal terminal-code contract/)
  assert.match(gate, /packages\/llm\/llm-deepseek\/tests\/stream\.spec\.ts/)
  assert.match(gate, /Verify packed candidate install and recompose on real Current Host Host/)
  assert.match(gate, /DVR_SMOKE_PACKAGE_SPEC: file:/)
  assert.match(gate, /verify-packed-public-api\.mjs/)
  assert.match(gate, /DVR_SMOKE_PUBLISHED_VERSION: '3\.4\.0'/, 'historical npm version must be immutable')
  assert.match(gate, /Diagnose immutable published npm 3\.4\.0 on Current Host \(advisory\)/)
  assert.match(gate, /continue-on-error: true/, 'historical immutable artifact must not block current head qualification')
  assert.match(gate, /Record published npm 3\.4\.0 diagnostic separately from candidate/)
  const triggers = gate.split('\njobs:\n')[0]
  assert.match(triggers, /\non:\n  workflow_call:\n  workflow_dispatch:/,
    'latest RC is called from branch-protected CI and retains manual replay')
  assert.doesNotMatch(triggers, /^  (?:pull_request|push):/m,
    'standalone triggers must not duplicate the required CI Host run')
  assert.match(gate, /group: dvr-current-host-qualification-/,
    'reusable Host gate must not cancel its own CI caller')
  assert.equal((gate.match(/DVR_DESKTOP_CHECK_WHOLE_TURN_ROUTING: '1'/g) ?? []).length, 2)
  assert.match(gate,/Run default tool-only image conversation on Current Host/)
  assert.match(gate,/if: matrix.node == '24\.22\.3'/)
  assert.match(gate,/dsh-current-host-windows-desktop-diagnostics-\$\{\{ matrix.node \}\}/)

  const desktop = readFileSync(path.join(root,'scripts/dsh-desktop-renderer-e2e.mjs'),'utf8')
  assert.match(desktop,/DESKTOP_DYNAMIC_IMAGE_E2E_OK/)
  assert.match(desktop,/DESKTOP_TEXT_REVERSE_E2E_OK/)
  assert.match(desktop,/readHostModelSelections\(authenticatedHostUrl\)/)
  const scripts = new Set([...gate.matchAll(/(?:dvr\/|\.\.\/dvr\/)(scripts\/[a-zA-Z0-9-]+\.mjs)/g)].map((match) => match[1]))
  for (const script of scripts) assert.ok(readFileSync(path.join(root, script), 'utf8').length > 0, 'missing referenced script: ' + script)
  assert.doesNotMatch(gate,/node-version: 22\.19|dsh-alpha-pin\.mjs read|path: dsh-alpha|working-directory: dsh-alpha/)
  assert.match(alpha, /dsh-alpha-pin\.mjs read/)
  assert.doesNotMatch(alpha, /actions\/cache\/(?:restore|save)@/,
    'floating scheduled Alpha Host source must never touch a trusted shared Actions cache')
  assert.doesNotMatch(alpha, /^\s*cache:\s*pnpm/m,
    'floating Alpha Host may not persist a shared pnpm store')
  assert.doesNotMatch(alpha, /dsh-build-cache/,
    'all floating Alpha Host builds should execute in fresh job state')
  // Alpha runtime qualification is owned by its independent gate, not this RC pin test.
})
