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

test('architecture closure never shadows branch-required CI contract check names', () => {
  const architecture = readFileSync(new URL('../.github/workflows/architecture-closure.yml', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n')
  const job = architecture.match(/\n  contract:\n([\s\S]*?)(?=\n  [a-z][a-z_-]*:\n|$)/)?.[1]
  assert.ok(job, 'architecture contract job must remain active')
  assert.ok(job.includes('name: architecture contract (${{ matrix.node }})'))
  assert.match(job, /node:\s*\['24\.9\.0', '24\.21\.0'\]/)
  assert.doesNotMatch(job, /^    name: contract \(/m)
  // Only the required CI workflow may publish these two exact status names.
  const ci = workflow.match(/\n  contract:\n([\s\S]*?)(?=\n  [a-z][a-z_-]*:\n|$)/)?.[1]
  assert.ok(ci?.includes('name: contract (${{ matrix.node }})'))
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
  assert.equal(run({ PREVIEW_PLAN: 'false', PREVIEW_RESULT: 'skipped', OCR_PLAN: 'none', OCR_FULL_RESULT: 'skipped' }), 0)
  assert.equal(run({ OCR_PLAN: 'runtime', OCR_RUNTIME_RESULT: 'success', OCR_FULL_RESULT: 'skipped' }), 0)
  for (const bad of ['failure', 'cancelled', 'skipped', '', 'unknown']) {
    assert.notEqual(run({ PREVIEW_RESULT: bad }), 0)
    assert.notEqual(run({ OCR_FULL_RESULT: bad }), 0)
    assert.notEqual(run({ OCR_PLAN: 'runtime', OCR_RUNTIME_RESULT: bad, OCR_FULL_RESULT: 'skipped' }), 0)
  }
  for (const lanes of [
    { PREVIEW_PLAN: 'invalid' }, { OCR_PLAN: 'invalid' },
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
