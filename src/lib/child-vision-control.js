// Nonresident child policy control: SessionQuery reads an immutable prepared
// observation without registering an Agent. Never manufacture a live Agent
// from a client supplied ID or mutate Host history outside its own API.
import { isVisionRouterOwnedAdapter } from './adapter-ownership.js'
import { registeredControlAdapter, nativeControlUserAuthority, readNativeVisionControlState } from './native-vision-control-state.js'
import { userSessionVisionPolicy } from './session-vision-policy.js'
import { sessionVisionPolicyForAuthority, UNVERIFIED_SESSION_VISION_POLICY } from './session-vision-mode-authority.js'
import { setTimeout as delay } from 'node:timers/promises'

const unavailable = reason => ({ kind: 'unavailable', reason })
const sameRoute = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model
function service(ctx, name) { try { return ctx.get?.(name) } catch { return undefined } }

async function observationOf(query, id, signal) {
  const observation = await query.observeSession(id, { signal })
  try {
    const header = observation.header
    const identity = observation.projections?.values?.subagent
    const route = observation.projections?.values?.modelSelection?.next
    if (header?.id !== id || header.origin !== 'subagent' ||
        typeof header.parentSession !== 'string' || !header.parentSession ||
        identity?.mode !== 'continuable' || !Number.isSafeInteger(identity.seq) ||
        !Number.isSafeInteger(observation.cursor) ||
        identity.seq < observation.inheritedEventCount || identity.seq > observation.cursor ||
        typeof observation.revision !== 'string' || !observation.revision) return undefined
    return {
      parent: header.parentSession, identitySeq: identity.seq,
      route: typeof route?.provider === 'string' && route.provider &&
        typeof route?.model === 'string' && route.model ? { provider: route.provider, model: route.model } : undefined,
      source: observation.source,
      cursor: observation.cursor,
      revision: observation.revision,
    }
  } finally { observation[Symbol.dispose]() }
}

async function coldTarget(ctx, id, signal) {
  const agents = service(ctx, 'agents'), subagents = service(ctx, 'subagents'), query = service(ctx, 'sessionQuery')
  if (typeof agents?.get !== 'function' || typeof subagents?.rootOf !== 'function' ||
      typeof subagents?.selectModelByUser !== 'function' || typeof query?.observeSession !== 'function') return undefined
  if (agents.get(id)) return undefined
  const child = await observationOf(query, id, signal)
  if (!child || child.source !== 'prepared' || !child.route) return undefined
  const seen = new Set([id])
  let ancestor = child.parent
  // Require the same living tree root as the Host's child model-selection
  // contract; no arbitrary historical record can grant user control.
  for (let depth = 0; depth < 32; depth++) {
    signal?.throwIfAborted()
    if (seen.has(ancestor)) return undefined
    seen.add(ancestor)
    const live = agents.get(ancestor)
    if (live) {
      if (live.session?.header?.origin === 'subagent' && !nativeControlUserAuthority(ctx, live)) return undefined
      const root = subagents.rootOf(live)
      if (!root || agents.get(root.id) !== root || agents.get(id)) return undefined
      return { ...child, root, agents }
    }
    const parent = await observationOf(query, ancestor, signal)
    if (!parent || parent.source !== 'prepared') return undefined
    ancestor = parent.parent
  }
}

function stillCold(target, id) {
  return !!target && !target.agents.get(id) && target.agents.get(target.root.id) === target.root
}
function sameColdAuthority(before, after, id) {
  return !!before && !!after && stillCold(before, id) && stillCold(after, id) &&
    before.root === after.root && before.parent === after.parent &&
    before.identitySeq === after.identitySeq && before.cursor === after.cursor &&
    before.revision === after.revision && sameRoute(before.route, after.route)
}

async function resolveCold(ctx, id, signal) {
  try {
    const target = await coldTarget(ctx, id, signal)
    if (!target) return { view: unavailable('inactive-session') }
    const adapter = registeredControlAdapter(ctx, target.route.provider)
    if (!adapter) return { view: unavailable('no-registration') }
    if (isVisionRouterOwnedAdapter(adapter)) return { view: { kind: 'legacy', reason: 'dvr-wrapper', selection: target.route } }
    const info = await ctx.llm.resolveModelInfo(target.route.provider, target.route.model, signal)
    if (!stillCold(target, id) || signal?.aborted || registeredControlAdapter(ctx, target.route.provider) !== adapter) {
      return { view: unavailable('stale-selection') }
    }
    if (!Array.isArray(info?.inputModalities) ||
        (info.provider !== undefined && info.provider !== target.route.provider) ||
        (info.id !== undefined && info.id !== target.route.model)) return { view: unavailable('metadata-unavailable') }
    let fresh
    try { fresh = await coldTarget(ctx, id, signal) } catch { return { view: unavailable('stale-selection') } }
    if (!sameColdAuthority(target, fresh, id) ||
        registeredControlAdapter(ctx, fresh.route.provider) !== adapter || signal?.aborted) {
      return { view: unavailable('stale-selection') }
    }
    if (!info.inputModalities.includes('image')) return { view: { kind: 'legacy', reason: 'text-only', selection: fresh.route } }
    return { target: fresh, adapter }
  } catch { return { view: unavailable('inactive-session') } }
}

/**
 * Separate child control: strict Gateway resource lookup authorizes the
 * exact child before any read. Live children reuse the existing mutation
 * owner. Cold writes record Session-wide user intent, not a model selection;
 * the model route is revalidated before admission, but the intent applies
 * to subsequent steps even if Host selects another route afterwards.
 */
export function createChildVisionControl(ctx, store, options) {
  const intents = new Map()
  const mutationTails = new Map()
  const read = async (id, signal) => {
    const live = service(ctx, 'agents')?.get?.(id)
    if (live) {
      if (live.session?.header?.origin !== 'subagent') return unavailable('inactive-session')
      return readNativeVisionControlState(ctx, store, live, { ...options, signal })
    }
    const resolved = await resolveCold(ctx, id, signal)
    if (resolved.view) return resolved.view
    try {
      if (!store.durable) return unavailable('policy-store-unavailable')
      if (store.get(id) === undefined && typeof store.hydrate === 'function') await store.hydrate(id)
      const policy = sessionVisionPolicyForAuthority(store, id)
      if (policy === UNVERIFIED_SESSION_VISION_POLICY) return unavailable('policy-read-failed')
      let fresh
      try { fresh = await coldTarget(ctx, id, signal) } catch { return unavailable('stale-selection') }
      if (!sameColdAuthority(resolved.target, fresh, id) ||
          registeredControlAdapter(ctx, fresh.route.provider) !== resolved.adapter || signal?.aborted) {
        return unavailable('stale-selection')
      }
      const allowed = options.toolEnabled?.() !== false
      return { kind: 'native', selection: fresh.route,
        enabled: allowed && policy?.enabled === true, requestedEnabled: policy?.enabled === true,
        canEnable: allowed, durable: true }
    } catch { return unavailable('policy-read-failed') }
  }
  const error = text => ({ kind: 'error', text })
  const set = async (id, request, signal) => {
    const live = service(ctx, 'agents')?.get?.(id)
    if (live) {
      if (live.session?.header?.origin !== 'subagent') return error('Not an interactive child Session.')
      return options.mutate(live, request, signal)
    }
    if (signal?.aborted || !store.durable || (request.enabled && options.toolEnabled?.() === false)) {
      return error('Child policy storage or tools are unavailable.')
    }
    const intent = {}
    intents.set(id, intent)
    let committed
    try {
      const resolved = await resolveCold(ctx, id, signal)
      if (!resolved.target || !sameRoute(resolved.target.route, request.selection)) {
        return error('Child route is unavailable or changed.')
      }
      // Serialize durable writes per cold Session. A newer intent supersedes
      // older work before commit; if an older write is already in flight, the
      // newer write commits after it and therefore remains authoritative.
      const previous = mutationTails.get(id) ?? Promise.resolve()
      committed = previous.catch(() => {}).then(async () => {
        if (intents.get(id) !== intent || signal?.aborted || !store.durable ||
            (request.enabled && options.toolEnabled?.() === false)) return false
        const fresh = await coldTarget(ctx, id, signal)
        if (!sameColdAuthority(resolved.target, fresh, id) ||
            !sameRoute(fresh.route, request.selection) ||
            registeredControlAdapter(ctx, fresh.route.provider) !== resolved.adapter ||
            intents.get(id) !== intent || signal?.aborted || !store.durable ||
            (request.enabled && options.toolEnabled?.() === false)) return false
        const saved = await store.set(id, userSessionVisionPolicy(request.enabled))
        return store.durable === true && saved?.source === 'user' && saved.enabled === request.enabled && intents.get(id) === intent
      })
      mutationTails.set(id, committed)
      const applied = await committed
      if (!applied) return error('Child changed before Vision intent was admitted.')
      return { kind: 'success', text: 'Child Session Vision policy stored; model selection unchanged.' }
    } catch { return error('Child Vision policy could not be stored.') }
    finally {
      if (intents.get(id) === intent) intents.delete(id)
      if (committed && mutationTails.get(id) === committed) mutationTails.delete(id)
    }
  }
  const observe = (id, callerSignal) => {
    const lifetime = new AbortController()
    const signal = callerSignal ? AbortSignal.any([callerSignal, lifetime.signal]) : lifetime.signal
    // A provider can ignore AbortSignal. Closing an observation must still
    // release a pending next() immediately, without starting another read or
    // letting a retired read emit a frame.
    const readOrStop = () => new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', stop)
        resolve(value)
      }
      const stop = () => finish(undefined)
      if (signal.aborted) { stop(); return }
      signal.addEventListener('abort', stop, { once: true })
      void read(id, signal).then(finish, () => finish(unavailable('policy-read-failed')))
    })
    const stream = (async function* () {
      let prior
      while (!signal.aborted) {
        const view = await readOrStop()
        if (signal.aborted || !view) return
        const token = JSON.stringify(view)
        if (token !== prior) { prior = token; yield view }
        try { await delay(500, undefined, { signal }) } catch { return }
      }
    })()
    return {
      [Symbol.asyncIterator]() { return this },
      next() { return stream.next() },
      return() { lifetime.abort(); return stream.return(undefined) },
    }
  }
  return { read, set, observe }
}
