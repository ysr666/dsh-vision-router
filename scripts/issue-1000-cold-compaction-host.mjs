// Two separate Host processes and one synthetic durable Session artifact.
// Run with pinned Host source/tsx or shipped rc.2 in Electron Node-only mode.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'set one exact Host source path or packaged anchor')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'Node-only packaged mode')
}
const worker = fileURLToPath(new URL('./issue-1000-automatic-compaction-host.mjs', import.meta.url))
const backend = anchor ? 'sqlite' : 'jsonl'
const temp = await mkdtemp(join(tmpdir(), 'dvr-compaction-cold-'))
try {
  const profile = await realpath(temp)
  const workerTmp = join(profile, 'tmp')
  await mkdir(workerTmp)
  const nodeArgs = [...process.execArgv]
  if (anchor && !nodeArgs.includes('--expose-internals')) nodeArgs.push('--expose-internals')
  const run = (coldStage) => {
    const child = spawnSync(process.execPath, [...nodeArgs, worker], {
      cwd: profile, timeout: 30_000, encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: profile, TMPDIR: workerTmp,
        DVR_COLD_COMPACTION_STAGE: coldStage, DVR_COLD_COMPACTION_PROFILE: profile,
        ...anchor ? { DSH_PACKAGED_ANCHOR: anchor, ELECTRON_RUN_AS_NODE: '1' } : {
          DSH_SOURCE_ROOT: resolve(source),
          TSX_TSCONFIG_PATH: process.env.TSX_TSCONFIG_PATH ?? join(resolve(source), 'tsconfig.json'),
        },
      },
    })
    assert.equal(child.error, undefined, coldStage)
    assert.equal(child.status, 0, coldStage + '\n' + child.stdout + child.stderr)
    const result = JSON.parse(child.stdout.trim())
    assert.equal(result.coldStage, coldStage)
    assert.equal(result.report.length, 1)
    return result
  }

  const seed = run('seed')
  const root = join(profile, 'sessions')
  const files = await readdir(root, { recursive: true })
  const candidates = files.filter(path => backend === 'sqlite'
    ? /(^|[/\\])sessions\.sqlite$/.test(path) : /\.jsonl$/.test(path))
  assert.equal(candidates.length, 1, 'must observe one real persisted fixture log after the seed process exits')
  assert.ok((await stat(join(root, candidates[0]))).size > 0)
  const resumed = run('resume')
  assert.notEqual(seed.pid, resumed.pid, 'the resumed Session must come from a second process')
  assert.equal(seed.host, resumed.host)
  assert.match(seed.report[0].checkpointFingerprint, /^[0-9a-f]{64}$/)
  assert.equal(seed.report[0].checkpointFingerprint, resumed.report[0].checkpointFingerprint)
  assert.deepEqual(seed.report[0].chatRoute, resumed.report[0].chatRoute)
  console.log(JSON.stringify({
    host: seed.host, sourcePin: seed.sourcePin, packagedHost: seed.packagedHost, backend,
    distinctProcesses: true, persistedArtifact: true, checkpointUnchanged: true, fixtureOnly: true,
    seed: seed.report[0], reopened: resumed.report[0],
  }))
} finally {
  await rm(temp, { recursive: true, force: true })
}
