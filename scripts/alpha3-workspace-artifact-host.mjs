// Exact alpha.3 backend: exercise the shipping DVR publication boundary
// against the real LocalFileSystem and SandboxedFileSystem, not a mock writer.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, symlink, stat, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { publishWorkspaceArtifact } from '../lib/workspace-artifact-writer.js'

const root = resolve(process.env.DSH_SOURCE_ROOT)
const requireHost = createRequire(join(root, 'packages/fs/fs-local/package.json'))
const { Context } = await import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href)
const { default: SandboxedFileSystem } = await import(pathToFileURL(join(root, 'packages/fs/fs-sandbox/src/index.ts')).href)
const temp = await realpath(await mkdtemp(join(tmpdir(), 'dvr-alpha3-fs-')))
const workspace = join(temp, 'workspace')
const outside = join(temp, 'outside')
await mkdir(workspace)
await mkdir(outside)
const ctx = new Context()
let policy = { mode: 'workspace-write', workspaceRoot: workspace }
const session = { id: 'fixture', header: { cwd: workspace } }
ctx.provide('sandboxPolicy', { defaultMode: 'workspace-write', resolve(input) {
  assert.equal(input?.session, session)
  return policy
} })
try {
  await ctx.plugin(SandboxedFileSystem, { cwd: outside, diffBasisMaxBytes: 1024 * 1024 })
  const exec = { agent: { ctx, session } }
  const bytes = Uint8Array.of(0, 255, 42, 128)
  const publish = (name, data = bytes, opts) => publishWorkspaceArtifact(ctx, exec, workspace, 'artifacts', name, data, opts)
  const first = await publish('nested/test.bin')
  assert.deepEqual(await readFile(first), Buffer.from(bytes))
  assert.equal(first, join(workspace, 'artifacts', 'nested', 'test.bin'))
  const updated = await publish('nested/test.bin', Uint8Array.of(7,8))
  assert.deepEqual(await readFile(updated), Buffer.from([7,8]))
  const transient = await publish('frame.bin', bytes, { temporary: true })
  await publish('frame.bin', Uint8Array.of(9))
  await transient.dispose()
  assert.deepEqual(await readFile(transient.path), Buffer.from([9]), 'cleanup must not remove a later publication')
  const disposable = await publish('frame2.bin', bytes, { temporary: true })
  await disposable.dispose()
  await assert.rejects(stat(disposable.path), { code: 'ENOENT' })
  const revoked = await publish('revoked.bin', bytes, { temporary: true })
  policy = { mode: 'read-only', workspaceRoot: workspace }
  await revoked.dispose()
  assert.deepEqual(await readFile(revoked.path), Buffer.from(bytes), 'revoked write authority must prevent cleanup')
  policy = { mode: 'workspace-write', workspaceRoot: workspace }
  await revoked.dispose()
  await assert.rejects(stat(revoked.path), { code: 'ENOENT' })
  const persistent = await publish('handoff.bin', bytes, { persistent: true })
  assert.match(persistent, /\.runs[\\/]\.vision-run-handoff[\\/]/)
  assert.deepEqual(await readFile(persistent), Buffer.from(bytes))
  await symlink(outside, join(workspace,'artifacts','escape'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(publish('escape/forbidden.bin'), /symlink|escapes/)
  await assert.rejects(publish('../traversal.bin'), /inside|relative/)
  policy = { mode: 'read-only', workspaceRoot: workspace }
  await assert.rejects(publish('denied.bin'), e => e?.code === 'FS_SANDBOX_DENIED')
  await assert.rejects(stat(join(workspace, 'artifacts', 'denied.bin')), { code: 'ENOENT' })
  policy = { mode: 'workspace-write', workspaceRoot: workspace }
  const controller = new AbortController()
  controller.abort()
  exec.signal = controller.signal
  await assert.rejects(publish('cancel.bin'))
  await assert.rejects(stat(join(workspace, 'artifacts', 'cancel.bin')), { code: 'ENOENT' })
  await assert.rejects(stat(join(outside, 'forbidden.bin')), { code: 'ENOENT' })
  console.log(JSON.stringify({ scenario: 'actual sandboxed Host writeBytes', byteRoundtrip: true,
    guardedCleanup: true, nestedCreation: true, handoff: true, deniedNoFallback: true,
    symlinkRejected: true, cancelled: true, workspaceNotHostCwd: true }))
} finally {
  try { await ctx.fiber.dispose() } finally { await rm(temp, { recursive: true, force: true }) }
}
