// Host-owned workspace artifact publication. The plugin's cache, OCR install
// tree, policy sidecars and native worker temp files are NOT workspace files.
import path from 'node:path'
import { realpath, lstat, utimes } from 'node:fs/promises'
import { writeArtifactFile, writePersistentArtifactFile, normalizeArtifactsDir, ARTIFACT_RUNS_DIR, ARTIFACT_HANDOFF_RUN_ID } from './artifact-boundary.js'
import { currentVisionTurnBudget, currentVisionTurnBudgetSignal } from './turn-budget-context.js'
import { isManagedArtifactRunName, scheduleArtifactRetention } from './artifact-retention.js'
import { combineSignals } from './vision-resilience.js'

function components(value) {
  const raw = String(value ?? '')
  if (!raw || path.isAbsolute(raw) || path.win32.isAbsolute(raw) || /[:\x00]/.test(raw)) throw Error('vision-router: artifact path must be relative')
  const parts = raw.split(/[\\/]+/).filter(part => part !== '' && part !== '.')
  if (!parts.length || parts.some(part => part === '..')) throw Error('vision-router: artifact path must stay inside its directory')
  return parts
}
function get(ctx, key) { return typeof ctx?.get === 'function' ? ctx.get(key) : undefined }
export function workspaceFilesystemOf(ctx, exec) {
  // Agent scopes may not expose a filesystem provider on older Hosts. In that
  // case the Host root provider is the shared backend; policyOf still resolves
  // the calling Session's own policy before any sandboxed mutation.
  const scopedContext = exec?.agent?.ctx
  const fs = get(scopedContext, 'fs')
  return fs === undefined
    ? { scope: ctx, fs: get(ctx, 'fs'), scopedContext }
    : { scope: scopedContext, fs, scopedContext }
}
function policyOf(fs, exec, service) {
  if (fs.sandboxMode !== undefined && typeof service?.resolve !== 'function') {
    throw Error('vision-router: sandboxPolicy is required for workspace artifact writes')
  }
  const policy = service?.resolve?.({ session: exec?.agent?.session })
  if (fs.sandboxMode !== undefined && !policy) throw Error('vision-router: cannot resolve Session sandbox policy')
  return policy
}
function checkAbort(signal) { signal?.throwIfAborted() }
async function prepareTarget(fs, cwd, baseParts, parts, signal) {
  const opts = { cwd, signal }
  const root = await fs.resolve('.', opts)
  const rootInfo = await fs.stat(root, signal)
  if (rootInfo?.type !== 'directory') throw Error('vision-router: Session workspace is unavailable')
  for (let i = 1; i <= parts.length; i++) {
    checkAbort(signal)
    const relative = parts.slice(0, i).join('/')
    const entry = await fs.lstat(relative, { cwd }, signal)
    if (entry && entry.type !== (i === parts.length ? 'file' : 'directory')) {
      throw Error('vision-router: artifact path contains a symlink or non-regular entry')
    }
    const candidate = await fs.resolve(relative, opts)
    if (!fs.contains(root, candidate)) throw Error('vision-router: artifact target escapes the session workspace')
  }
  const base = await fs.resolve(baseParts.join('/'), opts)
  const target = await fs.resolve(parts.join('/'), opts)
  if (!fs.contains(root, base) || !fs.contains(base, target) || base.targetKey === target.targetKey) {
    throw Error('vision-router: artifact target escapes its directory')
  }
  const existing = await fs.stat(target, signal)
  if (existing && existing.type !== 'file') throw Error('vision-router: artifact target is not a regular file')
  return { root, base, target, existing }
}
async function scheduleLocalRetention(fs, cwd, baseParts, runId, policy) {
  if (!runId || typeof fs.processPathFromHostPath !== 'function') return
  try {
    const localRoot = await realpath(cwd)
    const mapped = fs.processPathFromHostPath(localRoot)
    if (mapped !== localRoot) return
    if (policy && policy.mode !== 'danger-full-access' && policy.mode !== 'workspace-write') return
    if (policy?.mode === 'workspace-write' && await realpath(policy.workspaceRoot) !== localRoot) return
    const lexical = path.join(localRoot, ...baseParts)
    const root = await realpath(lexical)
    if (root !== lexical) return
    const runs = path.join(root, ARTIFACT_RUNS_DIR)
    if (!(await lstat(runs)).isDirectory() || await realpath(runs) !== runs) return
    if (runId === ARTIFACT_HANDOFF_RUN_ID) {
      const handoff = path.join(runs, runId)
      if ((await lstat(handoff)).isDirectory() && await realpath(handoff) === handoff) {
        const now = new Date(); await utimes(handoff, now, now)
      }
    }
    const relative = path.relative(localRoot, root)
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return
    scheduleArtifactRetention(path.join(root, ARTIFACT_RUNS_DIR), { protectRunId: runId })
    scheduleArtifactRetention(root, { protectRunId: runId })
  } catch { /* retention never changes a successful publication receipt */ }
}

/** All workspace artifact writers prefer Host.writeBytes. Never retry a
 * failed Host write with Node fs: policy denial, cancellation and ambiguous
 * completion are final. Legacy Hosts with no byte-write seam retain the
 * previous hardened writer, including atomic publication and retention.
 */
export async function publishWorkspaceArtifact(ctx, exec, workspace, artifactsDir, relativePath, data, { persistent = false, temporary = false } = {}) {
  const { fs, scope, scopedContext } = workspaceFilesystemOf(ctx, exec)
  const sandboxPolicy = get(scope, 'sandboxPolicy') ?? get(scopedContext, 'sandboxPolicy')
  const requiresSandboxPolicy = fs?.sandboxMode !== undefined || sandboxPolicy !== undefined
  if (typeof fs?.writeBytes !== 'function') {
    // A policy-aware Host without the byte-write seam cannot safely authorize
    // a process-local mutation. Truly legacy, unconfined Hosts retain the
    // previous hardened writer.
    if (fs?.sandboxMode !== undefined || sandboxPolicy !== undefined) {
      throw Error('vision-router: Host has no authorized byte-write capability')
    }
    return (persistent ? writePersistentArtifactFile : writeArtifactFile)(workspace, artifactsDir, relativePath, data)
  }
  if (fs.sandboxMode === undefined && sandboxPolicy !== undefined) {
    throw Error('vision-router: Host filesystem does not enforce the available sandbox policy')
  }
  if (typeof fs.contains !== 'function' || typeof fs.lstat !== 'function' ||
      typeof fs.stat !== 'function' || typeof fs.processPath !== 'function') {
    throw Error('vision-router: incomplete Host workspace write capability')
  }
  const signal = combineSignals(currentVisionTurnBudgetSignal(), exec?.signal)
  const cwd = exec?.agent?.session?.header?.cwd
  if (typeof cwd !== 'string' || !cwd) throw Error('vision-router: workspace artifacts require a Session workspace')
  const baseParts = components(normalizeArtifactsDir(artifactsDir))
  const run = currentVisionTurnBudget()?.artifactRunId
  const runId = persistent ? ARTIFACT_HANDOFF_RUN_ID : isManagedArtifactRunName(run) ? run : undefined
  const parts = [...baseParts, ...(runId ? [ARTIFACT_RUNS_DIR, runId] : []), ...components(relativePath)]
  const { target, existing } = await prepareTarget(fs, cwd, baseParts, parts, signal)
  checkAbort(signal)
  // The path walk is asynchronous. Re-resolve the Session policy and confirm
  // sandbox enforcement at the mutation boundary, not before the path walk.
  const currentSandboxPolicy = get(scope, 'sandboxPolicy') ?? get(scopedContext, 'sandboxPolicy')
  if (requiresSandboxPolicy && (fs.sandboxMode === undefined || currentSandboxPolicy === undefined)) {
    throw Error('vision-router: Host sandbox authority was withdrawn during artifact preparation')
  }
  if (fs.sandboxMode === undefined && currentSandboxPolicy !== undefined) {
    throw Error('vision-router: Host filesystem does not enforce the available sandbox policy')
  }
  const policy = policyOf(fs, exec, currentSandboxPolicy)
  const expected = existing ? { kind: 'replaceIfVersion', version: existing.version } : { kind: 'createIfAbsent' }
  const bytes = typeof data === 'string' ? Buffer.from(data) : new Uint8Array(data)
  const outcome = await fs.writeBytes(target, bytes, expected, signal, policy)
  if (!outcome || !['create', 'update'].includes(outcome.operation) || outcome.version === undefined) {
    throw Error('vision-router: Host did not confirm workspace artifact publication')
  }
  await scheduleLocalRetention(fs, cwd, baseParts, runId, policy)
  const result = fs.processPath(target)
  if (temporary) {
    // The caller owns this specific published version. Cleanup uses the same
    // Host execution world and must not delete a later replacement.
    return { path: result, dispose: async () => {
      if (typeof fs.deleteFile !== 'function') return
      try { await fs.deleteFile(target, { version: outcome.version }, undefined, policy) } catch {}
    } }
  }
  return result
}
