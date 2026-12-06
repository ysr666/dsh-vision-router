// Host-owned workspace artifact publication. The plugin's cache, OCR install
// tree, policy sidecars and native worker temp files are NOT workspace files.
import path from 'node:path'
import { writeArtifactFile, writePersistentArtifactFile, normalizeArtifactsDir, ARTIFACT_RUNS_DIR, ARTIFACT_HANDOFF_RUN_ID } from './artifact-boundary.js'
import { currentVisionTurnBudget, currentVisionTurnBudgetSignal } from './turn-budget-context.js'
import { isManagedArtifactRunName } from './artifact-retention.js'
import { combineSignals } from './vision-resilience.js'

function components(value) {
  const raw = String(value ?? '')
  if (!raw || path.isAbsolute(raw) || path.win32.isAbsolute(raw) || /[:\x00]/.test(raw)) throw Error('vision-router: artifact path must be relative')
  const parts = raw.split(/[\\/]+/).filter(part => part !== '' && part !== '.')
  if (!parts.length || parts.some(part => part === '..')) throw Error('vision-router: artifact path must stay inside its directory')
  return parts
}
function get(ctx, key) { return typeof ctx?.get === 'function' ? ctx.get(key) : undefined }
const CORDIS_ORIGINAL = Symbol.for('cordis.original')
function serviceIdentity(value) {
  // Cordis gives each get() a fresh traceable proxy. Compare only the
  // underlying identity; all operations still use the scoped Host proxy.
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) return value
  try {
    const original = value[CORDIS_ORIGINAL]
    return original && (typeof original === 'object' || typeof original === 'function') ? original : value
  } catch { return value }
}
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
/** All workspace artifact writers prefer Host.writeBytes. Never retry a
 * failed Host write with Node fs: policy denial, cancellation and ambiguous
 * completion are final. Legacy Hosts with no byte-write seam retain the
 * previous hardened writer, including atomic publication.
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
  const agent = exec?.agent
  const session = agent?.session
  const cwd = session?.header?.cwd
  if (typeof cwd !== 'string' || !cwd) throw Error('vision-router: workspace artifacts require a Session workspace')
  const baseParts = components(normalizeArtifactsDir(artifactsDir))
  const run = currentVisionTurnBudget()?.artifactRunId
  const runId = persistent ? ARTIFACT_HANDOFF_RUN_ID : isManagedArtifactRunName(run) ? run : undefined
  const parts = [...baseParts, ...(runId ? [ARTIFACT_RUNS_DIR, runId] : []), ...components(relativePath)]
  const { target, existing } = await prepareTarget(fs, cwd, baseParts, parts, signal)
  checkAbort(signal)
  // The path walk is asynchronous. Re-resolve the Session policy and confirm
  // sandbox enforcement at the mutation boundary, not before the path walk.
  const mutationAuthority = () => {
    if (serviceIdentity(exec?.agent) !== serviceIdentity(agent) ||
        exec?.agent?.session !== session || session?.header?.cwd !== cwd) {
      throw Error('vision-router: Session identity changed during artifact preparation')
    }
    const current = workspaceFilesystemOf(ctx, exec)
    if (!current.fs || serviceIdentity(current.fs) !== serviceIdentity(fs) ||
        current.scope !== scope || current.scopedContext !== scopedContext) {
      throw Error('vision-router: Host filesystem authority changed during artifact preparation')
    }
    const service = get(current.scope, 'sandboxPolicy') ?? get(current.scopedContext, 'sandboxPolicy')
    if (requiresSandboxPolicy && (current.fs.sandboxMode === undefined || service === undefined)) {
      throw Error('vision-router: Host sandbox authority was withdrawn during artifact preparation')
    }
    if (current.fs.sandboxMode === undefined && service !== undefined) {
      throw Error('vision-router: Host filesystem does not enforce the available sandbox policy')
    }
    return { fs: current.fs, policy: policyOf(current.fs, exec, service) }
  }
  const authority = mutationAuthority()
  checkAbort(signal)
  if (typeof authority.fs.writeBytes !== 'function') throw Error('vision-router: Host byte-write capability was withdrawn')
  const expected = existing ? { kind: 'replaceIfVersion', version: existing.version } : { kind: 'createIfAbsent' }
  const bytes = typeof data === 'string' ? Buffer.from(data) : new Uint8Array(data)
  const outcome = await authority.fs.writeBytes(target, bytes, expected, signal, authority.policy)
  if (!outcome || !['create', 'update'].includes(outcome.operation) || outcome.version === undefined) {
    throw Error('vision-router: Host did not confirm workspace artifact publication')
  }
  // Workspace retention requires a Host-owned, conditional directory deletion
  // contract. Do not schedule process-local recursive removal of workspace data.
  const result = authority.fs.processPath(target)
  if (temporary) {
    // A cleanup receipt identifies a file version, not a durable permission.
    // Re-resolve the original Session and Host authority on every disposal.
    return { path: result, dispose: async () => {
      try {
        const current = mutationAuthority()
        if (typeof current.fs.deleteFile !== 'function') return
        await current.fs.deleteFile(target, { version: outcome.version }, undefined, current.policy)
      } catch { /* best effort; no fallback after denial or loss of authority */ }
    } }
  }
  return result
}
