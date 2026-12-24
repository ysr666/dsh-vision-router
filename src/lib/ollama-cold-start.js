import { isVisionRouterOwnedAdapter } from './adapter-ownership.js'
import { normalizeRuntimeVisionConfig } from './runtime-config-normalizer.js'
import {
  METADATA_RESPONSE_MAX_BYTES,
  readResponseJsonBounded,
} from './http-body-limit.js'
import { stripTrailingSlashes } from './string-normalization.js'
import { blocksHaveRetainedImage } from './image-offload-compat.js'
import { bindOllamaResidencyRenewal, renewOllamaResidency } from './vision-http-completion-boundary.js'
import { isVisionChainDispatch } from './vision-tool-runtime-boundary.js'

export const OLLAMA_WARMUP_KEEP_ALIVE = '30m'
export const OLLAMA_WARMUP_TIMEOUT_MS = 120000
export const OLLAMA_PROBE_TIMEOUT_MS = 1500

// Capture the process fetch once, at module evaluation, exactly like the
// Router-owned provider transport. A per-call `(...args) =>
// globalThis.fetch(...args)` default would re-admit DVR's own later-installed
// process-wide fetch wrappers (legacy proxy boundary, i18n/pi-ai bridge) into
// Ollama warmup traffic, so the transport a warmup uses would depend on when
// the warmup happens to run. Probe-only traffic must stay on the same frozen
// transport as Router-owned provider calls.
const moduleFetch = typeof globalThis.fetch === 'function'
  ? globalThis.fetch.bind(globalThis)
  : undefined

function errorText(error) {
  return error && error.message ? error.message : String(error)
}

function isLoopbackHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

/**
 * Convert the configured OpenAI-compatible Ollama base URL into a native API
 * endpoint without losing a reverse-proxy path prefix.
 *
 *   http://127.0.0.1:11434/v1        -> /api/generate
 *   https://host.example/ollama/v1   -> /ollama/api/generate
 */
export function ollamaNativeApiUrl(baseURL, endpoint) {
  let url
  try {
    url = new URL(
      typeof baseURL === 'string' && baseURL !== ''
        ? baseURL
        : 'http://127.0.0.1:11434/v1',
    )
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  let prefix = stripTrailingSlashes(url.pathname)
  if (prefix.endsWith('/v1')) prefix = prefix.slice(0, -3)
  else if (prefix.endsWith('/api')) prefix = prefix.slice(0, -4)
  url.pathname = `${prefix}/api/${endpoint}`.replace(/\/{2,}/g, '/')
  url.search = ''
  url.hash = ''
  return url
}

export function isAutomaticOllamaWarmupAllowed(provider) {
  const url = ollamaNativeApiUrl(provider?.baseURL, 'generate')
  return url !== undefined && isLoopbackHost(url.hostname)
}

function providerKey(provider) {
  const url = ollamaNativeApiUrl(provider?.baseURL, 'generate')
  if (!url || typeof provider?.model !== 'string' || provider.model === '') return undefined
  return `${url.href}\n${provider.model}`
}

function timeoutSignal(ms, controllers) {
  const controller = new AbortController()
  controllers.add(controller)
  const timer = setTimeout(() => controller.abort(new Error('Ollama warmup timed out')), ms)
  return {
    signal: controller.signal,
    release() {
      clearTimeout(timer)
      controllers.delete(controller)
    },
  }
}

function abortReason(signal) {
  return signal?.reason instanceof Error
    ? signal.reason
    : new Error('Ollama warmup aborted')
}

function awaitAbortable(task, signal) {
  if (!signal || typeof signal.addEventListener !== 'function') return Promise.resolve(task)
  if (signal.aborted) return Promise.reject(abortReason(signal))
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      callback(value)
    }
    const onAbort = () => finish(reject, abortReason(signal))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(task).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    )
  })
}

async function cancelBody(response) {
  try {
    await response?.body?.cancel?.()
  } catch {
    /* diagnostics-only response */
  }
}

function comparableModelName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return name.endsWith(':latest') ? name.slice(0, -7) : name
}

function psContainsModel(payload, model) {
  const wanted = comparableModelName(model)
  if (wanted === '' || !Array.isArray(payload?.models)) return false
  return payload.models.some((entry) => {
    const names = [entry?.name, entry?.model]
    return names.some((name) => comparableModelName(name) === wanted)
  })
}

async function readOllamaJson(response, label) {
  return readResponseJsonBounded(response, METADATA_RESPONSE_MAX_BYTES, { label })
}

/**
 * Host-owned Ollama cold-start manager.
 *
 * The short /api/ps probe has two jobs:
 * 1. distinguish an unreachable/hung service from a merely cold model before
 *    granting the long preload allowance;
 * 2. avoid issuing an empty /api/generate on every image turn when the model is
 *    already resident.
 *
 * A cold model is preloaded with Ollama's native empty-generate mechanism and
 * keep_alive=30m. The response body is consumed completely before the manager
 * reports success; fetch resolving after headers alone is not sufficient proof
 * that the model finished loading.
 */
export function createOllamaWarmupManager({
  fetchImpl = moduleFetch,
  logger,
  probeTimeoutMs = OLLAMA_PROBE_TIMEOUT_MS,
  warmupTimeoutMs = OLLAMA_WARMUP_TIMEOUT_MS,
  keepAlive = OLLAMA_WARMUP_KEEP_ALIVE,
} = {}) {
  const inFlight = new Map()
  const controllers = new Set()
  let disposed = false
  let disposePromise

  const run = async (provider, reason, forceKeepAlive) => {
    const key = providerKey(provider)
    if (!key || disposed) return { ok: false, skipped: true, reason: 'invalid-or-disposed' }
    if (!isAutomaticOllamaWarmupAllowed(provider)) {
      return { ok: false, skipped: true, reason: 'non-loopback' }
    }

    const generateUrl = ollamaNativeApiUrl(provider.baseURL, 'generate')
    const psUrl = ollamaNativeApiUrl(provider.baseURL, 'ps')
    const startedAt = Date.now()
    let loaded = false

    const probe = timeoutSignal(probeTimeoutMs, controllers)
    try {
      const response = await awaitAbortable(
        fetchImpl(psUrl, { method: 'GET', signal: probe.signal }),
        probe.signal,
      )
      if (!response?.ok) {
        await awaitAbortable(cancelBody(response), probe.signal)
        return { ok: false, reason: `probe-http-${response?.status ?? 'unknown'}` }
      }
      const payload = await awaitAbortable(
        readOllamaJson(response, 'Ollama /api/ps response'),
        probe.signal,
      )
      loaded = psContainsModel(payload, provider.model)
      if (loaded && forceKeepAlive !== true) {
        return {
          ok: true,
          alreadyLoaded: true,
          durationMs: Date.now() - startedAt,
          keepAlive,
        }
      }
    } catch (error) {
      return { ok: false, reason: 'probe-failed', error }
    } finally {
      probe.release()
    }

    const warm = timeoutSignal(warmupTimeoutMs, controllers)
    try {
      const response = await awaitAbortable(fetchImpl(generateUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: provider.model,
          prompt: '',
          stream: false,
          keep_alive: keepAlive,
        }),
        signal: warm.signal,
      }), warm.signal)
      if (!response?.ok) {
        await awaitAbortable(cancelBody(response), warm.signal)
        return { ok: false, reason: `warmup-http-${response?.status ?? 'unknown'}` }
      }
      // Do not cancel a successful preload body. A real HTTP fetch resolves as
      // soon as headers are available, so draining the bounded JSON response is
      // what proves Ollama finished loading the model before the inference
      // deadline is allowed to start.
      await awaitAbortable(
        readOllamaJson(response, 'Ollama preload response'),
        warm.signal,
      )
      const durationMs = Date.now() - startedAt
      if (durationMs >= 1000) {
        try {
          logger?.info?.(
            'vision-router: local Ollama warmup ready [%s] reason=%s duration=%dms keep_alive=%s loaded=%s',
            provider.model,
            reason || 'unspecified',
            durationMs,
            keepAlive,
            loaded ? 'yes' : 'no',
          )
        } catch {
          /* diagnostics must not affect warmup */
        }
      }
      return { ok: true, durationMs, keepAlive, renewed: loaded }
    } catch (error) {
      return { ok: false, reason: 'warmup-failed', error }
    } finally {
      warm.release()
    }
  }

  const ensure = (provider, { reason = 'unspecified', forceKeepAlive = false } = {}) => {
    const key = providerKey(provider)
    if (!key || disposed) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'invalid-or-disposed' })
    }
    // Normal cold-load checks and forced residency renewals are separate work
    // classes. Two cold checks coalesce; two renewals coalesce. In ordinary
    // execution renewal only happens after inference, so the two classes do not
    // race each other on the hot path.
    const flightKey = `${key}\n${forceKeepAlive === true ? 'renew' : 'ensure'}`
    const current = inFlight.get(flightKey)
    if (current) return current
    const promise = run(provider, reason, forceKeepAlive === true)
      .catch((error) => ({ ok: false, reason: 'unexpected', error }))
      .finally(() => {
        if (inFlight.get(flightKey) === promise) inFlight.delete(flightKey)
      })
    inFlight.set(flightKey, promise)
    return promise
  }

  const background = (provider, options = {}) => {
    void ensure(provider, options).then((result) => {
      if (result.ok || result.skipped || disposed) return
      try {
        logger?.warn?.(
          'vision-router: local Ollama warmup skipped/failed [%s] reason=%s detail=%s',
          provider?.model || 'unknown',
          result.reason || 'unknown',
          result.error ? errorText(result.error) : 'no response',
        )
      } catch {
        /* diagnostics only */
      }
    })
  }

  const dispose = () => {
    if (disposePromise) return disposePromise
    disposed = true
    for (const controller of controllers) {
      try { controller.abort(new Error('Vision Router disposed')) } catch { /* best effort */ }
    }
    const admitted = [...inFlight.values()]
    disposePromise = Promise.allSettled(admitted).then(() => {
      controllers.clear()
      inFlight.clear()
    })
    return disposePromise
  }

  return { ensure, background, dispose }
}

function messagesContainImage(messages, _core) {
  if (!Array.isArray(messages)) return false
  return messages.some((message) => blocksHaveRetainedImage(message?.content))
}

function configuredRows(config) {
  if (Array.isArray(config?.providers) && config.providers.length > 0) {
    return config.providers.filter(
      (row) => row && typeof row.provider === 'string' && row.provider !== '',
    )
  }
  if (typeof config?.provider === 'string' && config.provider !== '') {
    return [{ provider: config.provider, model: config.model }]
  }
  return []
}

/**
 * routingPairs() places explicit non-vision-http adapters before local
 * Ollama/LM Studio, then ordinary vision-http rows. Local Ollama is therefore
 * first only when no explicit native adapter row exists.
 */
export function localOllamaIsPrimary(config) {
  return !configuredRows(config).some((row) => row.provider !== 'vision-http')
}

function hasIndependentHostSelection(payload, llm) {
  try {
    // The modern Host freezes this selection for the step. Do not read a
    // mutable next-turn selection, probe model metadata, or infer ownership
    // from a provider suffix. Older/ambiguous payloads keep the same wait.
    if (typeof payload.agent?.model?.current !== 'function') return false
    const { provider, model } = payload.modelSelection ?? {}
    if (typeof provider !== 'string' || provider === '' || provider === 'vision-http' ||
        typeof model !== 'string' || model === '') return false
    const registration = llm?.registration?.(provider)
    return registration?.provider?.id === provider &&
      typeof registration.adapter?.stream === 'function' && !isVisionRouterOwnedAdapter(registration.adapter)
  } catch {
    return false
  }
}

function hasIndependentNativeSelection(config, payload, llm) {
  return config.routing === false && config.tool === false && hasIndependentHostSelection(payload, llm)
}

function exactSelection(left, right) {
  return typeof left?.provider === 'string' && left.provider !== '' &&
    typeof left?.model === 'string' && left.model !== '' &&
    left.provider === right?.provider && left.model === right?.model
}

function hasExplicitOllamaRoute(payload, authority, provider, llm) {
  const route = payload?.modelSelection
  const expected = { provider: 'vision-http', model: `${provider.name}/${provider.model}` }
  if (!exactSelection(route, authority?.route) || !exactSelection(route, expected)) return false
  try {
    const registration = llm?.registration?.(route.provider)
    return registration?.provider?.id === route.provider && isVisionRouterOwnedAdapter(registration.adapter)
  } catch {
    return false
  }
}

function hasExactIndependentNativeImageStep(payload, authority, policy, llm) {
  // Do not probe or infer native image capability here. The existing Host
  // image-ownership boundary already resolved it for this step. A mismatched
  // (e.g. next-turn) selection may not veto a legitimately owned warmup.
  return policy?.ownership === 'native-image' &&
    exactSelection(payload?.modelSelection, authority?.route) &&
    exactSelection(payload?.modelSelection, policy?.route) &&
    hasIndependentHostSelection(payload, llm)
}

/**
 * Add cold-start handling around the existing local-vision stabilizer without
 * changing core routing semantics.
 *
 * Install this guard BEFORE installLocalVisionStabilizer(). That ordering lets
 * the guard observe the stabilizer's final vision-http adapter, so successful
 * local Ollama calls can renew residency in the background.
 */
export function installOllamaColdStartGuard(ctx, config = {}, core, options = {}) {
  config = normalizeRuntimeVisionConfig(config)
  if (!ctx || typeof ctx !== 'object') return ctx

  let rawScope
  let scopeUnwatch
  const manager = options.manager || createOllamaWarmupManager({ logger: options.logger ?? ctx.logger })
  const rawInject = typeof ctx.inject === 'function' ? ctx.inject.bind(ctx) : undefined
  const rawOn = typeof ctx.on === 'function' ? ctx.on.bind(ctx) : undefined
  const rawLlm = ctx.llm

  const actualConfig = () => {
    try {
      const value = rawScope && typeof rawScope.get === 'function' ? rawScope.get() : config
      return normalizeRuntimeVisionConfig(value && typeof value === 'object' ? value : config)
    } catch {
      return config
    }
  }

  const providerOf = (current) => {
    try {
      return core?.localOllamaProvidersOf?.(current)?.[0]
    } catch {
      return undefined
    }
  }

  // The switch gates speculative work only, not routing or residency renewal
  // after a successful real call. Pair each decision with one live snapshot.
  const automaticProvider = (current) =>
    current.localOllama?.autoWarmup === false ? undefined : providerOf(current)

  const backgroundWarm = (reason) => {
    const provider = automaticProvider(actualConfig())
    if (provider) manager.background(provider, { reason })
  }

  const bindScope = (scope, ownerCtx) => {
    if (!scope || typeof scope !== 'object') return
    rawScope = scope
    if (typeof scopeUnwatch === 'function') {
      try { scopeUnwatch() } catch { /* best effort */ }
      scopeUnwatch = undefined
    }

    // Own this dynamic Settings generation before it can start warmup work or
    // install a watcher. A rejected child fiber must never leave rawScope
    // pointing at a dead Settings service.
    try {
      ownerCtx?.effect?.(
        () => () => {
          if (rawScope === scope) rawScope = undefined
          if (typeof scopeUnwatch === 'function') {
            try { scopeUnwatch() } catch { /* best effort */ }
            scopeUnwatch = undefined
          }
        },
        'vision-router: Ollama warmup settings lifecycle',
      )
    } catch {
      if (rawScope === scope) rawScope = undefined
      return
    }

    backgroundWarm('settings-ready')
    if (typeof scope.watch === 'function') {
      try {
        scopeUnwatch = scope.watch(() => backgroundWarm('settings-changed'))
      } catch {
        scopeUnwatch = undefined
      }
    }
  }

  const wrapSettings = (settings, ownerCtx) =>
    new Proxy(settings, {
      get(target, property) {
        if (property !== 'register') {
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return (namespace, schema, registerOptions = {}) => {
          const scope = target.register(namespace, schema, registerOptions)
          if (namespace === 'vision-router') bindScope(scope, ownerCtx)
          return scope
        }
      },
    })

  const inject = rawInject
    ? (deps, callback) =>
        rawInject(deps, (childCtx) => {
          if (!Array.isArray(deps) || !deps.includes('settings') || !childCtx?.settings) {
            return callback(childCtx)
          }
          const wrapped = new Proxy(childCtx, {
            get(target, property) {
              if (property === 'settings') return wrapSettings(target.settings, childCtx)
              const value = Reflect.get(target, property, target)
              return typeof value === 'function' ? value.bind(target) : value
            },
          })
          return callback(wrapped)
        })
    : undefined

  const composedSessionWarmup = typeof options.bindSessionImageWarmup === 'function'
  const prepareImageStep = async (payload, authority, visionPolicy) => {
    const current = actualConfig()
    const provider = automaticProvider(current)
    if (!provider || !messagesContainImage(payload?.messages, core)) return
    // Runtime composition calls this only from the authoritative Session
    // boundary, after it promotes the exact assembled step. OFF must not
    // preload an unused visual model. An explicitly selected owned Ollama
    // chat route remains a real inference path even with optional tools OFF.
    if (composedSessionWarmup && authority?.enabled !== true &&
      !hasExplicitOllamaRoute(payload, authority, provider, rawLlm)) return
    const primary = localOllamaIsPrimary(current)
    const signal = payload.signal
    if (composedSessionWarmup && hasExactIndependentNativeImageStep(payload, authority, visionPolicy, rawLlm)) {
      // ON still gives the user DVR tools, so preserve the elected eager
      // background warmup without putting a native chat request behind it.
      signal?.throwIfAborted?.()
      manager.background(provider, { reason: 'image-pre-step-fallback' })
      return
    }
    if (primary) signal?.throwIfAborted?.()
    if (primary && !hasIndependentNativeSelection(current, payload, rawLlm)) {
      // Stop waiting with this Agent's turn, not with the shared preload.
      await awaitAbortable(manager.ensure(provider, { reason: 'image-pre-step-primary' }), signal)
      signal?.throwIfAborted?.()
    } else {
      manager.background(provider, { reason: 'image-pre-step-fallback' })
    }
  }

  // Standalone compatibility harnesses use this helper without the Session
  // owner. The composed DVR runtime must not install a second, earlier
  // pre-step wrapper which would run before Session authority is captured.
  const on = !composedSessionWarmup && rawOn
    ? (event, handler, ...rest) => {
        if (event !== 'agent/pre-step') return rawOn(event, handler, ...rest)
        return rawOn(event, async (...args) => {
          await prepareImageStep(args[0])
          return handler(...args)
        }, ...rest)
      }
    : undefined

  // Shared acceptance logic. A private describe drain must acknowledge the
  // same exact Ollama terminal as a public direct request; Chain still owns
  // its separate accept/close decision.
  const observeOllamaDispatch = async function* (source, options) {
    const chainDispatch = isVisionChainDispatch()
    let stop
    const renew = (provider) => {
      if (options?.signal?.aborted) return
      const current = providerOf(actualConfig())
      // A Settings replacement must not extend residence on a newly
      // selected model or endpoint for a previous generation's result.
      if (current?.model !== provider.model || current.baseURL !== provider.baseURL ||
          current.format !== provider.format) return
      manager.background(provider, { reason: 'post-success-renewal', forceKeepAlive: true })
    }
    for await (const chunk of source()) {
      if (bindOllamaResidencyRenewal(chunk, renew)) stop = chunk
      yield chunk
    }
    // Keep the usual direct full-drain behavior. Chain consumes one
    // terminal then closes its candidate; it acknowledges that frame
    // itself, without draining or waiting for residency I/O.
    if (!chainDispatch) renewOllamaResidency(stop, options?.model)
  }

  const wrapVisionHttpAdapter = (adapter) =>
    new Proxy(adapter, {
      get(target, property) {
        if (property !== 'stream') {
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return (options) => observeOllamaDispatch(() => target.stream(options), options)
      },
    })

  const llm = rawLlm && typeof rawLlm === 'object'
    ? new Proxy(rawLlm, {
        get(target, property) {
          if (property !== 'registerAdapter') {
            const value = Reflect.get(target, property, target)
            return typeof value === 'function' ? value.bind(target) : value
          }
          return (providers, adapter) => {
            const list = Array.isArray(providers) ? providers : []
            const wrapped = list.includes('vision-http') ? wrapVisionHttpAdapter(adapter) : adapter
            return target.registerAdapter(providers, wrapped)
          }
        },
      })
    : rawLlm

  try {
    ctx.effect?.(
      () => async () => {
        rawScope = undefined
        if (typeof scopeUnwatch === 'function') {
          try { scopeUnwatch() } catch { /* best effort */ }
          scopeUnwatch = undefined
        }
        await manager.dispose()
      },
      'vision-router: Ollama cold-start guard',
    )
  } catch {
    rawScope = undefined
    if (typeof scopeUnwatch === 'function') {
      try { scopeUnwatch() } catch { /* best effort */ }
      scopeUnwatch = undefined
    }
    void Promise.resolve(manager.dispose()).catch(() => {})
    return ctx
  }

  // Composition-level localOllama may already be enabled before Settings
  // mounts. Preload in the background; settings-ready coalesces with the same
  // route/model if it arrives while this is still running.
  options.offerOwnedOllamaObserver?.(observeOllamaDispatch)
  options.bindSessionImageWarmup?.(prepareImageStep)
  backgroundWarm('plugin-start')

  return new Proxy(ctx, {
    get(target, property) {
      if (property === 'inject' && inject) return inject
      if (property === 'on' && on) return on
      if (property === 'llm') return llm
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
