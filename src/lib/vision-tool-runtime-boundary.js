import { createHash, randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { retainArtifactRun } from './artifact-retention.js'
import {
  currentVisionTurnBudget,
  runWithVisionTurnBudget,
} from './turn-budget-context.js'
import {
  describeCacheKey,
  HttpEndpointRevisionTracker,
  LiveDescribeCache,
} from './runtime-reliability.js'
import { projectDelegatedCallConfig } from './delegated-call-config.js'
import { createVisionDescribeSingleFlight } from './vision-describe-singleflight.js'
import { isVisionRouterOwnedAdapter } from './adapter-ownership.js'
import { VISION_RESULT_CODES } from './vision-resilience.js'
import { rawSessionIdentity } from './session-affinity.js'

const toolRuntime = new AsyncLocalStorage()

/** Only a direct Host adapter request, not a DVR-owned nested dispatch. */
export function isDirectVisionHttpDispatch() {
  return toolRuntime.getStore()?.callConfigAuthority === undefined
}

// A nested drain cannot commit a Chain candidate; the outer adapter must
// accept its own terminal after any held output is published.
export function isVisionChainDispatch() {
  return toolRuntime.getStore()?.delegationOwner === 'vision-chain'
}
/** Staged private dispatcher authority: exact currently executing owned tool. */
function privateLocalToolAuthority(exec, name) {
  const state = toolRuntime.getStore()
  const runtime = state?.ownedVisionRuntime
  if (state?.name !== name || !runtime || !state.session ||
      state.session !== exec?.agent?.session || state.ownedVisionAgent !== exec?.agent) return undefined
  const assertOwner = () => {
    state.signal?.throwIfAborted?.()
    const active = toolRuntime.getStore()
    if ((active !== state && active?.privateLocalToolOwner !== state) || state.finished ||
        runtime.revision() !== state.ownedVisionRevision || runtime.config()?.tool === false) {
      throw Object.assign(new Error('private local Vision tool authority changed'),
        { code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED' })
    }
  }
  return {
    assertOwner,
    stream(open, options) {
      assertOwner()
      const projected = projectDelegatedCallConfig(options)
      const signal = combineSignals(state.signal, projected?.signal)
      const call = signal === projected?.signal ? projected : { ...projected, signal }
      const nested = { ...state, signal, privateLocalToolOwner: state }
      const iterable = iterateUnderRuntimeState(toolRuntime.run(nested, () => open(call)), nested)
      return runtime.visionSubcallAudit?.observe(state.session, iterable) ?? iterable
    },
  }
}

export function privateLocalDescribeAuthority(exec) {
  return privateLocalToolAuthority(exec, 'vision_describe')
}

export function privateLocalStructuredDescribeAuthority(exec, args) {
  if (args?.json !== true || !Array.isArray(args.attachmentIds) || args.attachmentIds.length !== 1 ||
      (args.paths !== undefined && (!Array.isArray(args.paths) || args.paths.length !== 0))) return undefined
  const id = args.attachmentIds[0]
  // Projected text-only handles have already used the original Session
  // canonicalization. Core must still resolve/read/publish this actual upload.
  if (typeof id !== 'string' || !/^sha256:[0-9a-f]{64}$/i.test(id.trim())) return undefined
  return privateLocalToolAuthority(exec, 'vision_describe')
}

// Capture only the original plan, before the first asynchronous image read.
// The core still proves attachment ownership before any I/O.
export function captureStructuredLocalDescribe(runtime, exec, args) {
  const authority = typeof runtime?.selectPrivateLocalStructuredDescribe === 'function'
    ? privateLocalStructuredDescribeAuthority(exec, args) : undefined
  return { authority, plan: authority && runtime.selectPrivateLocalStructuredDescribe(authority.assertOwner) }
}

export function selectLocalDescribe({
  runtime, exec, pair, wantJson, usablePairs, httpFallbacks, httpRoute, structuredAuthority, structuredPlan,
}) {
  if (structuredPlan) return { authority: structuredAuthority, stream: structuredPlan.stream }
  const authority = !wantJson && pair.provider === httpRoute && usablePairs.length === 1 && httpFallbacks.length === 0 &&
      typeof runtime?.selectPrivateLocalDescribe === 'function' ? privateLocalDescribeAuthority(exec) : undefined
  return { authority, stream: authority && runtime.selectPrivateLocalDescribe(pair.model, authority.assertOwner) }
}

export function rejectPrivateLocalToolCredential(privateKeyless) {
  if (privateKeyless === true) {
    throw Object.assign(new Error('an authenticated channel cannot join private local vision'), {
      code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED',
    })
  }
}

export function assertPrivateLocalToolRoute(plan, pairs, fallbacks, httpRoute, tool) {
  if (plan && (pairs.length !== 1 || fallbacks.length !== 0 ||
      pairs[0].provider !== httpRoute || pairs[0].model !== plan.model)) {
    throw Object.assign(new Error('private local ' + tool + ' route changed'), {
      code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED',
    })
  }
}

export function answerPrivateLocalTool(visionAnswer, authority, stream, pair, messages, signal, rawId) {
  const sessionId = rawSessionIdentity(rawId)
  return visionAnswer({ stream: (options) => authority.stream(stream, options) }, {
    provider: pair.provider, model: pair.model, messages, maxTokens: 4096, signal,
    ...(sessionId === undefined ? {} : { sessionId }),
  })
}

function stagedCoordinateTool(name) {
  return name === 'vision_ground' || name === 'vision_detect'
}

/** The coordinate-frame owner selects before the first asynchronous source read;
 * only its successfully authorized and framed upload carries the captured plan. */
export function preparePrivateLocalGrounding(exec, select, name = 'vision_ground') {
  if (typeof select !== 'function' || !stagedCoordinateTool(name)) return undefined
  const state = toolRuntime.getStore()
  const authority = privateLocalToolAuthority(exec, name)
  const plan = authority && select(authority.assertOwner)
  if (!plan) return undefined
  return (invoke) => {
    authority.assertOwner()
    const nested = { ...state, privateLocalToolOwner: state, privateGrounding: { plan, authority } }
    return toolRuntime.run(nested, invoke)
  }
}

export function privateLocalGroundingFor(exec, name = 'vision_ground') {
  const state = toolRuntime.getStore()
  return stagedCoordinateTool(name) && state?.name === name && state.session === exec?.agent?.session &&
    state.ownedVisionAgent === exec?.agent ? state.privateGrounding : undefined
}

const wrappedContexts = new WeakMap()
const runtimeStates = new WeakMap()
const wrappedFileSystems = new WeakMap()
// Settings proxies are cached per underlying service/scope and per runtime
// state. Re-creating them on every `ctx.settings` read would re-run scope
// activation and register a second lifecycle effect for the same generation.
const wrappedSettings = new WeakMap()
const wrappedScopes = new WeakMap()
const wrappedLlms = new WeakMap()
const wrappedAdapters = new WeakMap()
const wrappedDelegatingAdapters = new WeakMap()
const wrappedTransparentAdapters = new WeakMap()
const MAX_TRANSPARENT_REASONING_MEMORY = 512
// An adapter may ignore cancellation and never settle iterator.return().
// Always attempt teardown, but do not let a broken third-party cleanup pin
// the caller indefinitely. Healthy cleanup still completes normally.
const STREAM_ITERATOR_CLEANUP_GRACE_MS = 1000
const VISION_FAILURE_RESULT_CODES = new Set(Object.values(VISION_RESULT_CODES))

function cacheableVisionDescribeResult(value) {
  // Empty model/tool output is not evidence. Caching it makes a transient
  // backend failure permanent for the same attachment and question.
  if (value === null || value === undefined) return false
  let parsed = value
  if (typeof value === 'string') {
    if (value.trim() === '') return false
    try {
      parsed = JSON.parse(value)
    } catch {
      return true
    }
  }
  if (parsed === null || parsed === undefined) return false
  if (typeof parsed === 'string' && parsed.trim() === '') return false
  if (typeof parsed !== 'object' || Array.isArray(parsed)) return true
  return !(parsed.ok === false && VISION_FAILURE_RESULT_CODES.has(parsed.code))
}

function usableSignal(value) {
  return value && typeof value === 'object' && typeof value.aborted === 'boolean' ? value : undefined
}

function combineSignals(...signals) {
  const list = signals.map(usableSignal).filter(Boolean)
  if (list.length === 0) return undefined
  if (list.length === 1) return list[0]
  return AbortSignal.any(list)
}

function toolAbortError() {
  const error = new Error('vision tool execution aborted')
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  return error
}

function toolDisabledError(name) {
  const error = new Error(`${name}: vision tools are disabled in the Vision Router settings`)
  error.code = 'VISION_TOOLS_DISABLED'
  return error
}

async function executeAbortable(signal, execute) {
  if (!signal) return execute()
  if (signal.aborted) throw toolAbortError()
  let abortHandler
  const aborted = new Promise((_, reject) => {
    abortHandler = () => reject(toolAbortError())
    signal.addEventListener('abort', abortHandler, { once: true })
  })
  try {
    return await Promise.race([Promise.resolve().then(execute), aborted])
  } finally {
    if (abortHandler) signal.removeEventListener('abort', abortHandler)
  }
}

function sessionCwd(exec) {
  const cwd = exec?.agent?.session?.header?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
}

function stableRuntimeConfigSignature(value) {
  if (!value || typeof value !== 'object') return '{}'
  try {
    // Every live setting may change the tool's answer (model pairs, fallback
    // order, downscale policy, prompt mode, etc.). Hash the full configuration
    // rather than retaining its secrets or relying on a partial field whitelist.
    return createHash('sha256').update(JSON.stringify(value)).digest('hex')
  } catch {
    // Cyclic/unserializable settings must never keep a stale cache revision.
    return randomUUID()
  }
}

function createRuntimeState(initialConfig = {}, visionSubcallAudit) {
  const cache = new LiveDescribeCache()
  const shareDescribe = createVisionDescribeSingleFlight()
  const uploadScopes = new WeakMap()
  const endpoints = new HttpEndpointRevisionTracker()
  const transparentReasoning = new Map()
  const fallbackConfig = {
    cache: true,
    cacheMaxEntries: 200,
    cacheTtlSeconds: 3600,
    httpProviders: [],
    proxy: '',
    proxyHosts: [],
    ...(initialConfig && typeof initialConfig === 'object' && !Array.isArray(initialConfig)
      ? initialConfig
      : {}),
  }
  let config = fallbackConfig
  let signature = stableRuntimeConfigSignature(config)
  let revision = 0
  let activeSettingsGeneration
  // scope -> { runtimeState, token, ownsLifecycle }: the generation registry
  // that makes repeated activation idempotent per runtime.
  const wiredScopes = new WeakMap()

  const noteConfig = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return config
    const nextSignature = stableRuntimeConfigSignature(value)
    if (nextSignature !== signature) {
      signature = nextSignature
      revision += 1
      cache.clear()
    }
    config = value
    cache.reconfigure({
      maxEntries: Number(value.cacheMaxEntries),
      ttlMs: Number(value.cacheTtlSeconds) * 1000,
    })
    endpoints.project(value.httpProviders)
    return config
  }

  const activateSettingsScope = (scope, ownerCtx, runtimeState) => {
    if (!scope || (typeof scope !== 'object' && typeof scope !== 'function')) return undefined
    // Registering the same scope twice (repeated `ctx.settings` reads, a
    // generation that re-registers its namespace) must not stack lifecycle
    // owners or mint a competing generation: reuse the existing one.
    const known = wiredScopes.get(scope)
    if (known && known.runtimeState === runtimeState) {
      if (activeSettingsGeneration?.token !== known.token) {
        activeSettingsGeneration = { token: known.token, scope, ownsLifecycle: known.ownsLifecycle }
      }
      return known.token
    }
    const token = {}
    // Lifecycle ownership is an optimisation, not a precondition: a context
    // without `effect()` (harness contexts, non-Cordis embeddings) still needs
    // live settings to reach the runtime, but the generation must then be the
    // most recently registered scope so a stale scope cannot outrank it.
    let ownsLifecycle = false
    try {
      if (typeof ownerCtx?.effect === 'function') {
        ownerCtx.effect(
          () => () => {
            if (activeSettingsGeneration?.token !== token) return
            activeSettingsGeneration = undefined
            noteConfig(fallbackConfig)
          },
          'vision-router: tool runtime settings lifecycle',
        )
        ownsLifecycle = true
      }
    } catch {
      ownsLifecycle = false
    }
    wiredScopes.set(scope, { runtimeState, token, ownsLifecycle })
    activeSettingsGeneration = { token, scope, ownsLifecycle }
    try {
      if (typeof scope.get === 'function') noteConfig(scope.get())
    } catch {
      // Boot config remains authoritative until the scope becomes readable.
    }
    return token
  }

  const noteSettingsConfig = (token, value) => {
    // Only the active generation may write config. An unowned generation is
    // still "the active one" while it is the latest registration, so a
    // lifecycle-less context keeps its watch path exactly as before the token
    // existed, while a retired generation can no longer resurrect stale config.
    if (token === undefined || activeSettingsGeneration?.token !== token) return false
    noteConfig(value)
    return true
  }

  const rememberTransparentReasoning = (key, value) => {
    if (transparentReasoning.size >= MAX_TRANSPARENT_REASONING_MEMORY && !transparentReasoning.has(key)) {
      const oldest = transparentReasoning.keys().next().value
      if (oldest !== undefined) transparentReasoning.delete(oldest)
    }
    transparentReasoning.delete(key)
    transparentReasoning.set(key, value)
  }

  const recallTransparentReasoning = (key) => {
    if (!transparentReasoning.has(key)) return undefined
    const value = transparentReasoning.get(key)
    transparentReasoning.delete(key)
    transparentReasoning.set(key, value)
    return value
  }

  return {
    cache,
    shareDescribe,
    uploadScope(session, agent) {
      let agents = uploadScopes.get(session)
      if (!agents) uploadScopes.set(session, agents = new WeakMap())
      let token = agents.get(agent)
      if (!token) agents.set(agent, token = randomUUID())
      return token
    },
    visionSubcallAudit,
    endpoints,
    noteConfig,
    activateSettingsScope,
    noteSettingsConfig,
    config: () => config,
    revision: () => revision,
    rememberTransparentReasoning,
    recallTransparentReasoning,
  }
}

function configuredVisionTaskSignal(config) {
  const timeoutMs = Number(config?.visionTaskTimeoutMs)
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return undefined
  return AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs)))
}

function stateFor(name, exec, config) {
  const ambient = currentVisionTurnBudget()
  return {
    name,
    session: exec?.agent?.session,
    cwd: sessionCwd(exec),
    // Own the complete wall-clock task budget at the outermost runtime seam.
    // Some Host services (notably AttachmentStore.saveImage in DSH 0.1.3) do
    // not accept an AbortSignal. executeAbortable still races this signal so a
    // hung Host promise cannot keep the user turn open forever; every wrapped
    // fs/LLM call also observes the same merged cancellation after a late
    // continuation settles.
    signal: combineSignals(
      ambient?.signal,
      usableSignal(exec?.signal),
      configuredVisionTaskSignal(config),
    ),
    artifactRunId: `.vision-run-${Date.now().toString(36)}-${randomUUID()}`,
    disableCoreCache: name === 'vision_describe',
    // Every model call made from a Vision Router tool is a real authority
    // handoff. The selected target adapter, not the tool's generic defaults,
    // owns reasoning/sampling/output-limit call config.
    callConfigAuthority: 'target',
  }
}

function withMergedTurnSignal(state, execute) {
  const ambient = currentVisionTurnBudget()
  const combined = combineSignals(ambient?.signal, state.signal)
  const next = ambient && typeof ambient === 'object'
    ? { ...ambient, artifactRunId: state.artifactRunId }
    : { artifactRunId: state.artifactRunId }
  if (combined) next.signal = combined
  return runWithVisionTurnBudget(next, execute)
}

function wrapFileSystem(fs) {
  if (!fs || (typeof fs !== 'object' && typeof fs !== 'function')) return fs
  const cached = wrappedFileSystems.get(fs)
  if (cached) return cached
  const wrapped = new Proxy(fs, {
    get(target, property) {
      if (property === 'resolve') {
        const resolve = Reflect.get(target, property, target)
        if (typeof resolve !== 'function') return resolve
        return (value, options) => {
          const state = toolRuntime.getStore()
          const source = options && typeof options === 'object' ? options : undefined
          const cwd = source?.cwd ?? state?.cwd
          const signal = combineSignals(source?.signal, state?.signal)
          if (cwd === undefined && signal === undefined && source === undefined) return resolve.call(target, value)
          return resolve.call(target, value, {
            ...(source ?? {}),
            ...(cwd === undefined ? {} : { cwd }),
            ...(signal === undefined ? {} : { signal }),
          })
        }
      }
      if (property === 'readBytes') {
        const readBytes = Reflect.get(target, property, target)
        if (typeof readBytes !== 'function') return readBytes
        return (targetRef, signal, maxBytes) => {
          const state = toolRuntime.getStore()
          return readBytes.call(target, targetRef, combineSignals(signal, state?.signal), maxBytes)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrappedFileSystems.set(fs, wrapped)
  return wrapped
}

function projectLiveSettings(value, runtimeState, settingsToken) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  if (settingsToken !== undefined && runtimeState.noteSettingsConfig(settingsToken, value) !== true) {
    return value
  }
  if (settingsToken === undefined) runtimeState.noteConfig(value)
  const toolState = toolRuntime.getStore()
  const httpProviders = runtimeState.endpoints.project(value.httpProviders)
  const suppressCoreCache = toolState?.disableCoreCache === true && value.cache !== false
  if (httpProviders === value.httpProviders && !suppressCoreCache) return value
  return {
    ...value,
    ...(httpProviders === value.httpProviders ? {} : { httpProviders }),
    ...(suppressCoreCache ? { cache: false } : {}),
  }
}

function wrapSettingsScope(scope, runtimeState, settingsToken) {
  if (!scope || (typeof scope !== 'object' && typeof scope !== 'function')) return scope
  const cached = wrappedScopes.get(scope)
  if (cached && cached.runtimeState === runtimeState && cached.token === settingsToken) return cached.wrapped
  const wrapped = new Proxy(scope, {
    get(target, property) {
      if (property === 'get') {
        const get = Reflect.get(target, property, target)
        if (typeof get !== 'function') return get
        return (...args) => projectLiveSettings(get.apply(target, args), runtimeState, settingsToken)
      }
      if (property === 'watch') {
        const watch = Reflect.get(target, property, target)
        if (typeof watch !== 'function') return watch
        return (callback, ...rest) => watch.call(target, (...args) => {
          try {
            const get = Reflect.get(target, 'get', target)
            if (typeof get === 'function') runtimeState.noteSettingsConfig(settingsToken, get.call(target))
          } catch {
            // Diagnostics refresh is best effort.
          }
          return typeof callback === 'function' ? callback(...args) : undefined
        }, ...rest)
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrappedScopes.set(scope, { runtimeState, token: settingsToken, wrapped })
  return wrapped
}

function wrapSettingsService(settings, runtimeState, ownerCtx) {
  if (!settings || (typeof settings !== 'object' && typeof settings !== 'function')) return settings
  const cached = wrappedSettings.get(settings)
  if (cached && cached.runtimeState === runtimeState) return cached.wrapped
  const wrapped = new Proxy(settings, {
    get(target, property) {
      if (property === 'register') {
        const register = Reflect.get(target, property, target)
        if (typeof register !== 'function') return register
        return (namespace, ...args) => {
          const scope = register.call(target, namespace, ...args)
          if (namespace !== 'vision-router') return scope
          const settingsToken = runtimeState.activateSettingsScope(scope, ownerCtx, runtimeState)
          if (settingsToken === undefined) return scope
          return wrapSettingsScope(scope, runtimeState, settingsToken)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrappedSettings.set(settings, { runtimeState, wrapped })
  return wrapped
}

function wrapSettingsContext(ctx, runtimeState) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function') || !ctx.settings) return ctx
  const settings = wrapSettingsService(ctx.settings, runtimeState, ctx)
  return new Proxy(ctx, {
    get(target, property) {
      if (property === 'settings') return settings
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function wrapVisionHttpAdapter(adapter, runtimeState) {
  if (!adapter || (typeof adapter !== 'object' && typeof adapter !== 'function')) return adapter
  let byRuntime = wrappedAdapters.get(adapter)
  if (!byRuntime) {
    byRuntime = new WeakMap()
    wrappedAdapters.set(adapter, byRuntime)
  }
  const cached = byRuntime.get(runtimeState)
  if (cached) return cached
  const wrapped = new Proxy(adapter, {
    get(target, property) {
      if (property !== 'stream') {
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const stream = Reflect.get(target, property, target)
      if (typeof stream !== 'function') return stream
      return async function* streamWithEndpointAlias(options) {
        const mapped = runtimeState.endpoints.mapModelId(options?.model)
        const next = mapped === options?.model ? options : { ...(options ?? {}), model: mapped }
        const parent = toolRuntime.getStore()
        const state = {
          ...(parent && typeof parent === 'object' ? parent : {}),
          signal: combineSignals(parent?.signal, next?.signal),
        }
        yield* iterateUnderRuntimeState(stream.call(target, next), state)
      }
    },
  })
  byRuntime.set(runtimeState, wrapped)
  return wrapped
}

function visionChainAdapter(adapter, routes) {
  if (!adapter || (typeof adapter !== 'object' && typeof adapter !== 'function')) return false
  if (typeof adapter.providerInfo !== 'function') return false
  for (const route of routes) {
    try {
      const name = adapter.providerInfo(String(route))?.name
      if (name === 'Vision Chain') return true
    } catch {
      // Provider metadata is advisory; another route may still identify it.
    }
  }
  return false
}

function visionRouterOwnedAdapter(adapter) {
  return isVisionRouterOwnedAdapter(adapter)
}

function explicitReasoningEffort(options) {
  const value = options?.reasoningEffort
  return typeof value === 'string' && value !== '' ? value : undefined
}

function sessionIdentity(options) {
  const value = options?.sessionId
  return value === undefined || value === null || String(value) === '' ? undefined : String(value)
}

function transparentReasoningKey(state, options) {
  const sessionId = state?.transparentSessionId
  const provider = options?.provider
  const model = options?.model
  if (
    typeof sessionId !== 'string' || sessionId === '' ||
    typeof provider !== 'string' || provider === '' ||
    typeof model !== 'string' || model === ''
  ) return undefined
  return `${sessionId}\u0000${provider}\u0000${model}`
}

function projectTransparentCallConfig(options, state, runtimeState) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return options
  const key = transparentReasoningKey(state, options)
  const explicit = state?.transparentExplicitReasoning
  if (explicit !== undefined) {
    if (key !== undefined) runtimeState.rememberTransparentReasoning(key, explicit)
    return options.reasoningEffort === explicit ? options : { ...options, reasoningEffort: explicit }
  }

  const remembered = key === undefined ? undefined : runtimeState.recallTransparentReasoning(key)
  if (remembered !== undefined) {
    return options.reasoningEffort === remembered ? options : { ...options, reasoningEffort: remembered }
  }

  // Core 1.7.x still carries a provider/model-only wrapper cache. Without an
  // exact session proof, discard only that potentially stale injected effort;
  // all other caller-owned generation config remains transparent.
  if (!Object.hasOwn(options, 'reasoningEffort')) return options
  const { reasoningEffort: _reasoningEffort, ...rest } = options
  return rest
}

async function closeStreamIterator(iterator, state) {
  if (typeof iterator.return !== 'function') return
  let timeout
  try {
    // The race installs a rejection handler even if the grace period wins, so
    // a late adapter failure does not surface as an unhandled rejection.
    await Promise.race([
      Promise.resolve().then(() => toolRuntime.run(state, () => iterator.return())),
      new Promise((resolve) => {
        timeout = setTimeout(resolve, STREAM_ITERATOR_CLEANUP_GRACE_MS)
      }),
    ])
  } catch (error) {
    // A cancelled request must remain a cancellation, not become a secondary
    // adapter teardown failure. Preserve cleanup errors on normal closes.
    if (!state.signal?.aborted) throw error
  } finally {
    clearTimeout(timeout)
  }
}

async function* iterateUnderRuntimeState(iterable, state) {
  const iterator = toolRuntime.run(state, () => iterable[Symbol.asyncIterator]())
  let completed = false
  try {
    while (true) {
      // A noncooperative adapter may ignore the signal and never resolve next.
      // Race the caller's cancellation without mutating the original iterator.
      const item = await executeAbortable(state.signal, () =>
        toolRuntime.run(state, () => iterator.next()))
      if (state.signal?.aborted) throw toolAbortError()
      if (item.done) {
        completed = true
        return
      }
      yield item.value
    }
  } finally {
    if (!completed) await closeStreamIterator(iterator, state)
  }
}

function wrapDelegatingAdapter(adapter, runtimeState) {
  if (!adapter || (typeof adapter !== 'object' && typeof adapter !== 'function')) return adapter
  let byRuntime = wrappedDelegatingAdapters.get(adapter)
  if (!byRuntime) {
    byRuntime = new WeakMap()
    wrappedDelegatingAdapters.set(adapter, byRuntime)
  }
  const cached = byRuntime.get(runtimeState)
  if (cached) return cached
  const wrapped = new Proxy(adapter, {
    get(target, property) {
      if (property !== 'stream') {
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const stream = Reflect.get(target, property, target)
      if (typeof stream !== 'function') return stream
      return function streamWithDelegatedCallAuthority(options) {
        const parent = toolRuntime.getStore()
        const state = {
          ...(parent && typeof parent === 'object' ? parent : {}),
          signal: combineSignals(parent?.signal, options?.signal),
          callConfigAuthority: 'target',
          delegationOwner: 'vision-chain',
        }
        const iterable = toolRuntime.run(state, () => stream.call(target, options))
        return iterateUnderRuntimeState(iterable, state)
      }
    },
  })
  byRuntime.set(runtimeState, wrapped)
  return wrapped
}

function wrapTransparentAdapter(adapter, runtimeState) {
  if (!adapter || (typeof adapter !== 'object' && typeof adapter !== 'function')) return adapter
  let byRuntime = wrappedTransparentAdapters.get(adapter)
  if (!byRuntime) {
    byRuntime = new WeakMap()
    wrappedTransparentAdapters.set(adapter, byRuntime)
  }
  const cached = byRuntime.get(runtimeState)
  if (cached) return cached
  const wrapped = new Proxy(adapter, {
    get(target, property) {
      if (property !== 'stream') {
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const stream = Reflect.get(target, property, target)
      if (typeof stream !== 'function') return stream
      return function streamWithTransparentCallAuthority(options) {
        const parent = toolRuntime.getStore()
        const state = {
          ...(parent && typeof parent === 'object' ? parent : {}),
          signal: combineSignals(parent?.signal, options?.signal),
          callConfigAuthority: 'transparent',
          transparentExplicitReasoning: explicitReasoningEffort(options),
          transparentSessionId: sessionIdentity(options),
        }
        const iterable = toolRuntime.run(state, () => stream.call(target, options))
        return iterateUnderRuntimeState(iterable, state)
      }
    },
  })
  byRuntime.set(runtimeState, wrapped)
  return wrapped
}

function wrapLlm(llm, runtimeState) {
  if (!llm || (typeof llm !== 'object' && typeof llm !== 'function')) return llm
  let byRuntime = wrappedLlms.get(llm)
  if (!byRuntime) {
    byRuntime = new WeakMap()
    wrappedLlms.set(llm, byRuntime)
  }
  const cached = byRuntime.get(runtimeState)
  if (cached) return cached
  const wrapped = new Proxy(llm, {
    get(target, property) {
      if (property === 'stream') {
        const stream = Reflect.get(target, property, target)
        if (typeof stream !== 'function') return stream
        return (options) => {
          const state = toolRuntime.getStore()
          const projected = state?.callConfigAuthority === 'target'
            ? projectDelegatedCallConfig(options)
            : state?.callConfigAuthority === 'transparent'
              ? projectTransparentCallConfig(options, state, runtimeState)
              : options
          const signal = combineSignals(projected?.signal, state?.signal)
          const call = signal === undefined || signal === projected?.signal
            ? projected
            : { ...(projected ?? {}), signal }
          const outgoing = stream.call(target, call)
          // Count only tool-owned LLM streams. This deliberately does not claim
          // to observe the Host's main, title, or all adapter retry calls.
          return state?.session && runtimeState.visionSubcallAudit
            ? runtimeState.visionSubcallAudit.observe(state.session, outgoing)
            : outgoing
        }
      }
      if (property === 'registerAdapter') {
        const register = Reflect.get(target, property, target)
        if (typeof register !== 'function') return register
        return (routes, adapter, ...rest) => {
          const list = Array.isArray(routes) ? routes : [routes]
          const visionHttp = list.some((route) => String(route) === 'vision-http')
          let nextAdapter = visionHttp ? wrapVisionHttpAdapter(adapter, runtimeState) : adapter
          if (visionChainAdapter(nextAdapter, list)) {
            nextAdapter = wrapDelegatingAdapter(nextAdapter, runtimeState)
          } else if (!visionHttp && visionRouterOwnedAdapter(nextAdapter)) {
            nextAdapter = wrapTransparentAdapter(nextAdapter, runtimeState)
          }
          return register.call(target, routes, nextAdapter, ...rest)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  byRuntime.set(runtimeState, wrapped)
  return wrapped
}

/**
 * Cache access for the core's already-authorized, canonical upload path.
 * The caller must resolve and read every source through Session authority and
 * finish image publication before get(). No raw attachment ID is sufficient.
 * Reuse the existing byte/entry/TTL-bounded answer cache, not a second pool.
 */
export function authorizedDescribeCacheFor(exec, taskSignal) {
  const state = toolRuntime.getStore()
  const session = exec?.agent?.session
  const agent = exec?.agent
  if (state?.name !== 'vision_describe' || !state.ownedVisionRuntime ||
      state.session !== session || state.ownedVisionAgent !== agent ||
      !session || typeof session !== 'object' || !agent || typeof agent !== 'object') return undefined
  const runtime = state.ownedVisionRuntime
  const revision = state.ownedVisionRevision
  const valid = () => runtime.config().cache !== false &&
    runtime.revision() === revision && !state.finished && !state.signal?.aborted && !taskSignal?.aborted
  if (!valid()) return undefined
  const token = runtime.uploadScope(session, agent)
  const keyOf = key => 'authorized-upload:' + createHash('sha256')
    .update(JSON.stringify([token, revision, key])).digest('hex')
  return {
    get(key) { return valid() ? runtime.cache.get(keyOf(key)) : undefined },
    set(key, value) {
      if (valid() && cacheableVisionDescribeResult(value)) runtime.cache.set(keyOf(key), value)
    },
  }
}

async function executeVisionTool(def, args, exec, execute, wrappedCtx, runtimeState) {
  const liveConfig = runtimeState.config()
  if (liveConfig?.tool === false) throw toolDisabledError(def.name)

  const state = stateFor(def.name, exec, liveConfig)
  if (def.name === 'vision_describe' || stagedCoordinateTool(def.name)) {
    state.ownedVisionRuntime = runtimeState
    state.ownedVisionRevision = runtimeState.revision()
    state.ownedVisionAgent = exec?.agent
  }
  const releaseArtifactRun = retainArtifactRun(state.artifactRunId)
  try {
    return await toolRuntime.run(state, () => withMergedTurnSignal(state, () =>
      executeAbortable(state.signal, async () => {
        if (def.name !== 'vision_describe') return execute(args, exec)
        const currentConfig = runtimeState.config()
        let cacheKey
        if (currentConfig.cache !== false) {
          try {
            cacheKey = await describeCacheKey(wrappedCtx, args, exec, runtimeState.revision())
            if (cacheKey) {
              const hit = runtimeState.cache.get(cacheKey)
              if (hit !== undefined) return hit
            }
          } catch {
            cacheKey = undefined
          }
        }
        // Only authorized local-image content hashes can be coalesced. The
        // Session and Host parent signal MUST both match: separate callers
        // still own their cancellation and tool capability checks.
        const cacheRevision = runtimeState.revision()
        const perform = async () => {
          // A peer can miss the completed cache while hashing its own image,
          // then enter here after the first in-flight entry was retired.
          // Recheck at dispatch so that race cannot bill twice.
          if (cacheKey && runtimeState.config().cache !== false &&
              runtimeState.revision() === cacheRevision) {
            const completed = runtimeState.cache.get(cacheKey)
            if (completed !== undefined) return completed
          }
          const result = await execute(args, exec)
          if (
            cacheKey &&
            runtimeState.config().cache !== false &&
            runtimeState.revision() === cacheRevision &&
            !state.signal?.aborted &&
            cacheableVisionDescribeResult(result)
          ) {
            runtimeState.cache.set(cacheKey, result)
          }
          return result
        }
        return runtimeState.shareDescribe(
          exec?.agent?.session, exec?.agent, usableSignal(exec?.signal),
          cacheKey, perform,
        )
      }),
    ))
  } finally {
    state.finished = true
    releaseArtifactRun()
  }
}

/**
 * DSH's durable attachment contract adds originalDimensions when host-side
 * normalization downsizes an image. Core 1.7.x returns that attachment
 * envelope from vision_present while declaring a strict schema, so older
 * declarations reject the host's legitimate field before render (#287).
 * Patch only that one tool definition and keep every strict boundary intact.
 */
export function normalizeVisionPresentOutputSchema(def) {
  if (!def || def.name !== 'vision_present') return def
  const schema = def.output?.schema
  const attachment = schema?.properties?.attachment
  const properties = attachment?.properties
  if (!properties || properties.originalDimensions !== undefined) return def

  return {
    ...def,
    output: {
      ...def.output,
      schema: {
        ...schema,
        properties: {
          ...schema.properties,
          attachment: {
            ...attachment,
            properties: {
              ...properties,
              originalDimensions: {
                type: 'object',
                properties: {
                  width: { type: 'integer' },
                  height: { type: 'integer' },
                },
                required: ['width', 'height'],
                additionalProperties: false,
              },
            },
          },
        },
      },
    },
  }
}

function wrapTools(tools, wrappedCtx, runtimeState) {
  if (!tools || (typeof tools !== 'object' && typeof tools !== 'function')) return tools
  return new Proxy(tools, {
    get(target, property) {
      if (property !== 'register') {
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const register = Reflect.get(target, property, target)
      if (typeof register !== 'function') return register
      return (def) => {
        const normalizedDef = normalizeVisionPresentOutputSchema(def)
        if (!normalizedDef || typeof normalizedDef.name !== 'string' || !normalizedDef.name.startsWith('vision_') || typeof normalizedDef.execute !== 'function') {
          return register.call(target, normalizedDef)
        }
        const execute = normalizedDef.execute
        return register.call(target, {
          ...normalizedDef,
          execute(args, exec) {
            return executeVisionTool(normalizedDef, args, exec, execute, wrappedCtx, runtimeState)
          },
        })
      }
    },
  })
}

export function installVisionToolRuntimeBoundary(ctx, initialConfig = {}, visionSubcallAudit) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) return ctx
  const cached = wrappedContexts.get(ctx)
  if (cached) return cached

  const runtimeState = createRuntimeState(initialConfig, visionSubcallAudit)
  let wrapped
  wrapped = new Proxy(ctx, {
    get(target, property) {
      if (property === 'tools') return wrapTools(Reflect.get(target, property, target), wrapped, runtimeState)
      if (property === 'llm') return wrapLlm(Reflect.get(target, property, target), runtimeState)
      if (property === 'fs') return wrapFileSystem(Reflect.get(target, property, target))
      if (property === 'get') {
        const get = Reflect.get(target, property, target)
        if (typeof get !== 'function') return get
        return (name, ...args) => {
          const value = get.call(target, name, ...args)
          return name === 'fs' ? wrapFileSystem(value) : value
        }
      }
      if (property === 'inject') {
        const inject = Reflect.get(target, property, target)
        if (typeof inject !== 'function') return inject
        return (dependencies, callback, ...rest) => {
          if (!Array.isArray(dependencies) || !dependencies.includes('settings') || typeof callback !== 'function') {
            return inject.call(target, dependencies, callback, ...rest)
          }
          return inject.call(target, dependencies, (childCtx) => callback(wrapSettingsContext(childCtx, runtimeState)), ...rest)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrappedContexts.set(ctx, wrapped)
  runtimeStates.set(wrapped, runtimeState)
  let lifecycleOwned = false
  try {
    if (typeof ctx.effect === 'function') {
      ctx.effect(
        () => () => {
          if (wrappedContexts.get(ctx) === wrapped) wrappedContexts.delete(ctx)
        },
        'vision-router: vision tool runtime context lifecycle',
      )
      lifecycleOwned = true
    }
  } catch {
    // Keep the current returned view usable as a one-shot boundary.
  }
  // runtimeState captures this generation's config/cache/endpoint revision.
  if (!lifecycleOwned && wrappedContexts.get(ctx) === wrapped) wrappedContexts.delete(ctx)
  return wrapped
}

export function getVisionToolRuntimeState(ctx) {
  return runtimeStates.get(ctx)
}