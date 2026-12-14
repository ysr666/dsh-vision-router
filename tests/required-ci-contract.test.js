import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('PRs always publish both real branch-protected contract checks', () => {
  assert.match(workflow, /\n  pull_request:\s*\n/, 'PR CI must never be paths-filtered')
  const contract = workflow.match(/\n  contract:\n([\s\S]*?)(?=\n  [a-z][a-z-]*:\n|$)/)?.[1]
  assert.ok(contract, 'contract job must exist')
  assert.ok(contract.includes('name: contract (${{ matrix.node }})'))
  assert.match(contract, /node:\s*\['24\.9\.0', '24\.21\.0'\]/)
  assert.match(contract, /pnpm install --frozen-lockfile/)
  assert.match(contract, /pnpm typecheck/)
  assert.match(contract, /pnpm lint/)
  assert.match(contract, /node --test tests\/dsh-support-window\.test\.js/)
  assert.doesNotMatch(contract, /if:\s*false|continue-on-error:\s*true/)
})

test('retired semantic lanes have one required default-suite owner', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const files = pkg.scripts.test.match(/tests\/[A-Za-z0-9._/-]+\.test\.js/g) ?? []
  for (const name of ["architecture-closure.yml","p1-routing-parity.yml","p2-data-boundary.yml","p3-compat-convergence.yml","issue-865-final-closure.yml"]) {
    assert.throws(() => readFileSync(new URL('../.github/workflows/' + name, import.meta.url)), { code: 'ENOENT' })
  }
  for (const file of ["tests/architecture-contract-baseline.test.js","tests/capability-shadow-retirement.test.js","tests/compat-inventory-completeness.test.js","tests/core-vision-surface-parity.test.js","tests/final-architecture-closure.test.js","tests/presentation-convergence-parity.test.js","tests/presentation-switch.test.js","tests/session-runtime-core-wiring.test.js","tests/session-vision-runtime-parity.test.js","tests/vision-execution-order-apply.test.js","tests/vision-execution-order-core-wiring.test.js","tests/vision-execution-order-plan-parity.test.js","tests/vision-execution-order.test.js","tests/vision-routing-evidence-parity.test.js","tests/vision-routing-runtime-parity.test.js","tests/legacy-global-proxy-boundary.test.js","tests/p2-exit-gate.test.js","tests/session-surface-policy.test.js","tests/session-vision-index.test.js","tests/vision-artifact-store.test.js","tests/vision-provider-transport.test.js","tests/dsh-support-window.test.js","tests/p3-entry-composition.test.js","tests/p3-web-modularization.test.js"]) {
    assert.equal(files.filter(path => path === file).length, 1, file + ' must execute exactly once in the required default suite')
  }
  for (const file of ['tests/core.test.js', 'tests/bundle-defaults.test.js', 'tests/qa-runtime-identity.test.js', 'tests/vision-resilience.test.js', 'tests/native-ocr-host-canary.test.js', 'tests/runtime-e2e.test.js', 'tests/issue-865-vision-subcall-accounting.test.js', 'tests/issue-865-inflight-vision-describe.test.js', 'tests/session-cache-usage-command.test.js', 'tests/issue-865-cache-ab-report.test.js', 'tests/issue-865-stable-v2-default-performance.test.js', 'tests/issue-865-session-image-projection-mode.test.js', 'tests/issue-865-append-only-image-evidence.test.js']) {
    assert.equal(files.filter(path => path === file).length, 1, file + ' must retain the #865 regression')
  }
  assert.match(workflow, /run: pnpm test/)
})
test('branch protection requires trusted impact and all three real Host results', () => {
  assert.match(workflow, /\n  host_impact:\n/)
  // CodeQL recognizes PR checkout AND PR-head git fetch. Both are forbidden.
  const impactJob = workflow.split('\n  host_impact:\n')[1]?.split('\n  # All three Host contracts')[0]
  assert.ok(impactJob, 'trusted classifier job must exist')
  assert.doesNotMatch(impactJob, /actions\/checkout@|\bgit (?:fetch|checkout|pull|worktree|switch)\b|\bgh pr checkout\b/)
  assert.ok(impactJob.includes('GH_TOKEN: ${{ github.token }}'))
  assert.ok(impactJob.includes('pull-requests: read'))
  assert.ok(impactJob.includes('contents: read'))
  assert.ok(impactJob.includes('gh api "$api/pulls/$PR_NUMBER"'))
  assert.ok(impactJob.includes('gh api "$api/pulls/$PR_NUMBER/files?per_page=100"'))
  assert.ok(impactJob.includes('count > 100'))
  assert.ok(impactJob.includes('unknown-or-renamed-paths'))
  assert.ok(impactJob.includes('.head.sha == $head'))
  assert.ok(impactJob.includes('.base.sha == $base'))
  assert.ok(impactJob.includes('gh api "$api/contents/scripts/ci-heavy-host-impact.mjs?ref=$BASE_SHA"'))
  assert.ok(impactJob.includes('gh api "$api/contents/package.json?ref=$HEAD_SHA"'))
  assert.ok(impactJob.includes('node "$RUNNER_TEMP/trusted-host-impact.mjs"'))
  assert.doesNotMatch(impactJob, /(?:pnpm|npm) (?:install|run|exec)|node scripts\//)
  for (const [name, target] of [
    ['floor_qualification', 'dsh-021-rc5-validation.yml'],
    ['recommended_qualification', 'dsh-022-rc1-host-gate.yml'],
    ['host_qualification', 'dsh-current-host-gate.yml'],
  ]) {
    const job = workflow.split('\n  ' + name + ':\n')[1]?.split(/\n  [a-z][a-z_-]*:\n/)[0]
    assert.ok(job, name + ' must be a real called workflow')
    assert.match(job, /needs: \[host_impact, test\]/)
    assert.match(job, /if: needs\.host_impact\.outputs\.heavy == 'true' && needs\.test\.result == 'success'/)
    assert.ok(job.includes('uses: ./.github/workflows/' + target))
    assert.doesNotMatch(job, /continue-on-error:/)
  }
  const contract = workflow.match(/\n  contract:\n([\s\S]*?)(?=\n  [a-z][a-z-]*:\n|$)/)?.[1]
  assert.ok(contract)
  assert.match(contract, /needs: \[test, host_impact, floor_qualification, recommended_qualification, host_qualification, preview_qualification, ocr_runtime_qualification, ocr_full_qualification\]/)
  assert.match(contract, /if: always\(\)/)
  assert.match(contract, /CORE_RESULT: \$\{\{ needs\.test\.result \}\}/)
  assert.match(contract, /if \[ "\$CORE_RESULT" != success \]; then/)
  assert.match(contract, /CLASSIFIER_RESULT: \$\{\{ needs\.host_impact\.result \}\}/)
  assert.match(contract, /HOST_IMPACT: \$\{\{ needs\.host_impact\.outputs\.heavy \}\}/)
  for (const key of ['FLOOR_RESULT', 'RECOMMENDED_RESULT', 'LATEST_RESULT']) {
    assert.ok(contract.includes(key + ': ${{ needs.'), 'missing real required Host result: ' + key)
  }
  assert.match(contract, /if \[ "\$CLASSIFIER_RESULT" != success \]; then/)
  assert.match(contract, /if \[ "\$HOST_IMPACT" = true \]; then/)
  assert.match(contract, /if \[ "\$HOST_IMPACT" = false \]; then/)
  assert.match(contract, /if \[ "\$result" != success \]; then/)
  assert.match(contract, /if \[ "\$result" != skipped \]; then/)
  assert.match(contract, /Invalid trusted impact verdict/)
  assert.doesNotMatch(contract, /continue-on-error: true/)
})

test('actual protected CI shell rejects a missing, failed or skipped Host contract', (t) => {
  // GitHub's required contracts run on Ubuntu; never make Windows npm test
  // depend on Git Bash being installed on the user's PATH.
  if (process.platform === 'win32') {
    t.skip('Bash policy execution is verified by the required Ubuntu CI contracts')
    return
  }
  const start = workflow.indexOf('      - name: Enforce trusted impact and all three exact Host results')
  assert.ok(start >= 0, 'real protection script must exist')
  const runStart = workflow.indexOf('        run: |\n', start)
  const runEnd = workflow.indexOf('\n      - uses:', runStart)
  assert.ok(runStart > start && runEnd > runStart, 'bounded real shell guard expected')
  const script = workflow.slice(runStart + '        run: |\n'.length, runEnd)
    .split('\n').map((line) => line.startsWith('          ') ? line.slice(10) : line).join('\n')
  assert.match(script, /set -euo pipefail/)

  const invoke = (classifierResult, impact, floor, recommended, latest, coreResult = 'success', lanes = {}) => {
    const result = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        CORE_RESULT: coreResult,
        CLASSIFIER_RESULT: classifierResult,
        HOST_IMPACT: impact,
        FLOOR_RESULT: floor,
        RECOMMENDED_RESULT: recommended,
        LATEST_RESULT: latest,
        PREVIEW_PLAN: 'true',
        ALPHA2_PLAN: 'true',
        OCR_PLAN: 'full',
        PREVIEW_RESULT: 'success',
        OCR_RUNTIME_RESULT: 'skipped',
        OCR_FULL_RESULT: 'success',
        ...lanes,
      },
    })
    assert.equal(result.error, undefined, 'bash guard must execute')
    return result.status
  }
  assert.equal(invoke('success', 'true', 'success', 'success', 'success'), 0)
  assert.equal(invoke('success', 'false', 'skipped', 'skipped', 'skipped'), 0)
  const run = lanes => invoke('success', 'true', 'success', 'success', 'success', 'success', lanes)
  assert.equal(run({ PREVIEW_PLAN: 'false', ALPHA2_PLAN: 'false', PREVIEW_RESULT: 'skipped', OCR_PLAN: 'none', OCR_FULL_RESULT: 'skipped' }), 0)
  assert.equal(run({ OCR_PLAN: 'runtime', OCR_RUNTIME_RESULT: 'success', OCR_FULL_RESULT: 'skipped' }), 0)
  assert.equal(run({ ALPHA2_PLAN: 'false' }), 0)
  for (const bad of ['failure', 'cancelled', 'skipped', '', 'unknown']) {
    assert.notEqual(run({ PREVIEW_RESULT: bad }), 0)
    assert.notEqual(run({ OCR_FULL_RESULT: bad }), 0)
    assert.notEqual(run({ OCR_PLAN: 'runtime', OCR_RUNTIME_RESULT: bad, OCR_FULL_RESULT: 'skipped' }), 0)
  }
  for (const lanes of [
    { PREVIEW_PLAN: 'invalid' }, { OCR_PLAN: 'invalid' }, { ALPHA2_PLAN: '' }, { PREVIEW_PLAN: 'false', PREVIEW_RESULT: 'skipped', ALPHA2_PLAN: 'true' },
    { PREVIEW_PLAN: 'false' }, { OCR_PLAN: 'none' },
    { OCR_RUNTIME_RESULT: 'success' },
  ]) assert.notEqual(run(lanes), 0)

  for (const bad of ['failure', 'cancelled', 'skipped', '', 'unknown']) {
    assert.notEqual(invoke('success', 'true', 'success', 'success', 'success', bad), 0)
    assert.notEqual(invoke('success', 'false', 'skipped', 'skipped', 'skipped', bad), 0)
  }

  for (const bad of ['failure', 'cancelled', 'skipped', '']) {
    for (let gate = 0; gate < 3; gate += 1) {
      const statuses = ['success', 'success', 'success']
      statuses[gate] = bad
      assert.notEqual(invoke('success', 'true', ...statuses), 0, 'heavy gate ' + gate + ': ' + bad)
    }
  }
  for (const bad of ['success', 'failure', 'cancelled', '']) {
    assert.notEqual(invoke('success', 'false', bad, 'skipped', 'skipped'), 0,
      'unexpected light-only Host state: ' + bad)
  }
  for (const bad of ['failure', 'cancelled', 'skipped', '']) {
    assert.notEqual(invoke(bad, 'false', 'skipped', 'skipped', 'skipped'), 0,
      'unverified classifier state: ' + bad)
  }
  for (const bad of ['', 'unknown', 'TRUE', '0']) {
    assert.notEqual(invoke('success', bad, 'success', 'success', 'success'), 0,
      'unverified impact classification: ' + bad)
  }
})

test('trusted API classifier treats renames and incomplete path lists as heavy', () => {
  const impactJob = workflow.split('\n  host_impact:\n')[1]?.split('\n  # All three Host contracts')[0]
  assert.ok(impactJob.includes('length == $n'))
  assert.ok(impactJob.includes('unknown-or-renamed-paths'))
  assert.ok(impactJob.includes('.status == "removed"'))
  assert.ok(impactJob.includes('count > 100'))
  const rc5 = readFileSync(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(rc5, /git (?:diff|fetch)[^\n]*\$BASE_SHA|needs\.impact\.outputs/)
  assert.match(workflow, /floor_qualification:[\s\S]*?if: needs\.host_impact\.outputs\.heavy == 'true'/)
})

test('actual OCR export guard confines evidence and authorization to the selected event SHA', (t) => {
  if (process.platform === 'win32') {
    t.skip('Bash guard verified on Linux required CI')
    return
  }
  const audit = readFileSync(new URL('../.github/workflows/native-ocr-clean-audit.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const begin = audit.indexOf('        run: |\n')
  const end = audit.indexOf('\n  windows-uninstall-probe:', begin)
  assert.ok(begin >= 0 && end > begin)
  const script = audit.slice(begin + '        run: |\n'.length, end).split('\n').map(line => line.startsWith('          ') ? line.slice(10) : line).join('\n')
  const sha = 'a'.repeat(40)
  const root = mkdtempSync(join(tmpdir(), 'dvr-ocr-guard-'))
  let seq = 0
  try {
    const invoke = (overrides) => {
      const output = join(root, 'output-' + (++seq))
      const result = spawnSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: {...process.env, GITHUB_SHA: sha, GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_REPOSITORY: 'ysr666/dsh-vision-router', GITHUB_ACTOR: 'ysr666', GITHUB_TRIGGERING_ACTOR: 'ysr666',
          GITHUB_REF: 'refs/heads/main', GITHUB_OUTPUT: output, VERIFY_ONLY: 'false',
          SOURCE_SHA: sha, RESOURCE_VERSION: '1.0.1', CONFIRMATION: 'EXPORT BOTH NPM OCR PACKAGES', ...overrides},
      })
      assert.equal(result.error, undefined)
      return { status: result.status, output: result.status === 0 ? readFileSync(output, 'utf8') : '' }
    }
    for (const event of ['pull_request', 'workflow_dispatch']) {
      assert.deepEqual(invoke({GITHUB_EVENT_NAME: event, VERIFY_ONLY: 'true', GITHUB_ACTOR: 'external'}),
        {status: 0, output: 'authorized=no\nresource_version=0.0.1\n'})
    }
    assert.deepEqual(invoke({}), {status: 0, output: 'authorized=yes\nresource_version=1.0.1\n'})
    for (const overrides of [
      {GITHUB_EVENT_NAME: 'pull_request'}, {GITHUB_ACTOR: 'external'},
      {GITHUB_TRIGGERING_ACTOR: 'external'}, {GITHUB_REPOSITORY: 'fork/repo'},
      {GITHUB_REF: 'refs/heads/unreviewed'}, {SOURCE_SHA: 'b'.repeat(40)},
      {GITHUB_SHA: 'main'}, {CONFIRMATION: 'yes'}, {RESOURCE_VERSION: '0.0.0'},
    ]) assert.notEqual(invoke(overrides).status, 0)
  } finally { rmSync(root, {recursive: true, force: true}) }
})

test('workflow inventory has explicit long-lived responsibility and no historical Issue entrypoints', async () => {
  const { readdir } = await import('node:fs/promises')
  const directory = new URL('../.github/workflows/', import.meta.url)
  const owners = {
    'adversarial-compat-hardening.yml': 'cross-platform capture and generated artifact regressions',
    'adversarial-fuzz.yml': 'independent security fuzz scheduling',
    'browser-p1-acceptance.yml': 'real Chromium interaction',
    'ci.yml': 'required dual-Node core and trusted semantic scheduling',
    'dependency-review.yml': 'independent dependency review',
    'development-validation.yml': 'opt-in development and visual review',
    'dsh-021-rc5-validation.yml': 'minimum supported Host',
    'dsh-022-rc1-host-gate.yml': 'recommended Host',
    'dsh-alpha-canary.yml': 'floating Alpha native and provider lifecycle',
    'dsh-alpha-pin-refresh.yml': 'reviewed pin update proposal',
    'dsh-alpha-settings-host-gate.yml': 'exact Alpha settings qualification',
    'dsh-current-host-gate.yml': 'current supported RC Host',
    'dsh-latest-canary.yml': 'published release channel surveillance',
    'dsh-pinned-preview-contracts.yml': 'immutable preview-specific regressions',
    'dsh-upstream-web-modules-watch.yml': 'upstream Web seam surveillance',
    'fetch-wrapper-composition.yml': 'cross-platform verified native pnpm and wire composition',
    'hol-plugin-security.yml': 'independent plugin security scanner',
    'native-ocr-clean-audit.yml': 'native reconstruction and explicitly authorized export',
    'native-ocr-runtime-contracts.yml': 'read-only runtime and uninstall verification',
    'release.yml': 'independent protected package publication',
    'resource-stress.yml': 'scheduled and scoped cross-platform resource stress',
    'scorecard.yml': 'independent repository supply-chain scan',
  }
  const active = (await readdir(directory)).filter(name => /\.ya?ml$/.test(name)).sort()
  assert.deepEqual(active, Object.keys(owners).sort(), 'new workflows require explicit durable ownership review; use an existing semantic lane where possible')
  const dev = readFileSync(new URL('development-validation.yml', directory), 'utf8')
  for (const marker of ['feature/product-ux-refinement', 'review/product-ux-stage/', 'review/product-ux-final/', 'options: [quick, web, host, stage, final]', 'exact-host-settings:', 'exact-desktop-settings:', 'DVR_PRODUCT_UX_CAPTURE_ZH', 'product-ux-web-', 'product-ux-desktop-', 'fonts-noto-cjk', 'dsh-desktop-renderer-e2e.mjs', 'dsh-preview-settings-browser-lifecycle-smoke.mjs']) {
    assert.ok(dev.includes(marker), marker)
  }
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  for (const file of ['tests/architecture-contract-baseline.test.js', 'tests/alpha1-settings-factory-lifecycle.test.js', 'tests/remote-settings-v2-contract.test.js']) assert.ok(manifest.scripts.test.includes(file), file)
  assert.match(readFileSync(new URL('./remote-settings-v2-contract.test.js', import.meta.url), 'utf8'), /import '\.\/dsh017-settings-session-compat\.cases\.js'/)
})
