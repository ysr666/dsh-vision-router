import { execFile } from 'node:child_process'
import { unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { sameOriginRequest } from './adversarial-hardening.js'
import { objectRecord } from './core-primitives.js'
import { normalizeRuntimeVisionConfig } from './runtime-config-normalizer.js'
import {
  resolveVisionHttpMaxTokens, resolveVisionHttpSampling, visionHttpHistoryFailure, visionHttpSystemMessage,
} from './vision-http-request-controls.js'
import { visionHttpCompletionFinish } from './vision-http-completion-boundary.js'
import { isDirectVisionHttpDispatch } from './vision-tool-runtime-boundary.js'
import { isOffloadedImageBlock, offloadedImagePlaceholder } from './image-offload-compat.js'

/**
 * Narrow runtime guard around the local-vision features merged in #141.
 *
 * The large router core stays untouched: this layer only fixes seams that are
 * specific to opt-in local vision, while non-local providers continue through
 * the original adapters byte-for-byte.
 */
export async function triggerDesktopScreenshotPermission(rawOptions) {
  const {
    platform = typeof process !== 'undefined' ? process.platform : '',
    run = promisify(execFile),
    remove = unlink,
    tempDir = tmpdir(),
  } = objectRecord(rawOptions) ?? {}
  // Windows has no Screen Recording privacy prompt equivalent and Linux
  // capture permission is compositor-specific. macOS is the platform where
  // enabling this feature must proactively cross an OS privacy boundary.
  if (platform !== 'darwin') return { ok: true, platform, requested: false }
  const target = path.join(
    tempDir,
    `vision-screenshot-permission-${Date.now()}-${Math.floor(Math.random() * 1e9)}.png`,
  )
  try {
    await run('screencapture', ['-x', '-m', target], { timeout: 15000 })
    return { ok: true, platform, requested: true }
  } catch (error) {
    return {
      ok: false,
      platform,
      requested: true,
      error: error && error.message ? error.message : String(error),
    }
  } finally {
    try { await remove(target) } catch { /* best effort */ }
  }
}

// Explicit projection from internal composition inputs. No profile, public
// setting, process flag or unrelated runtime capability can arm a trial.
export function stagedLocalVisionOptions(runtime) {
  return {
    internalPhaseCDescribe: runtime?.internalPhaseCDescribe === true,
    internalPhaseCGround: runtime?.internalPhaseCGround === true,
    internalPhaseCDetect: runtime?.internalPhaseCDetect === true,
    internalPhaseCStructuredDescribe: runtime?.internalPhaseCStructuredDescribe === true,
  }
}

export function installLocalVisionStabilizer(ctx, config = {}, core, installOptions = {}) {
  config = normalizeRuntimeVisionConfig(config)
  if (!ctx || typeof ctx !== 'object') return { ctx, bootConfig: config }

  let rawScope
  let preStepDepth = 0
  let wrapperStreamDepth = 0
  let screenshotCandidate
  let screenshotHandle
  let screenshotMountedDef
  const screenshotPermissionRoutes = new Map()

  const rawTools = ctx.tools
  // Root-registry Hosts expose model entries, not necessarily the nested
  // registrations (PTC exposes only run_code). Keep the actual successful DVR
  // mounts at the boundary that owns conditional screenshot registration.
  const mountedOwnedTools = new Map()
  const registerMountedTool = (definition) => {
    const visible = definition?.[Symbol.for('dsh-vision-router.tool-visibility')]
    let handle
    if (typeof visible === 'function') {
      // Modern Host asks included sources for the viewing Agent, before
      // applying its own inherited restrictions. DVR intent must not be
      // represented as an ancestor deny that also masks independent children.
      if (typeof rawTools.include !== 'function') throw new Error('DVR scoped tool inclusion unavailable')
      if (definition.guidance) throw new Error('DVR scoped tool guidance requires explicit registration')
      handle = rawTools.include({
        get: (name, scope) => name === definition.name && visible(scope) ? definition : undefined,
        getAll: scope => visible(scope) ? [definition] : [],
      })
    } else {
      handle = rawTools.register(definition)
    }
    if (definition?.[Symbol.for('dsh-vision-router.tool-owner')] !== true) return handle
    const token = {}
    mountedOwnedTools.set(definition.name, token)
    if (typeof handle !== 'function') return handle
    let active = true
    return () => {
      if (!active) return
      active = false
      try {
        return handle()
      } finally {
        if (mountedOwnedTools.get(definition.name) === token) mountedOwnedTools.delete(definition.name)
      }
    }
  }
  const rawLlm = ctx.llm
  const rawInject = typeof ctx.inject === 'function' ? ctx.inject.bind(ctx) : undefined
  const rawOn = typeof ctx.on === 'function' ? ctx.on.bind(ctx) : undefined

  const positive = (value, fallback) =>
    Number.isFinite(value) && value > 0 ? Number(value) : fallback

  let resolvedConfig = config
  let phaseCEpoch = 0
  const stagedDescribe = installOptions.internalPhaseCDescribe === true && typeof installOptions.observeOwnedOllama === 'function'
  const stagedGround = installOptions.internalPhaseCGround === true
  const stagedDetect = installOptions.internalPhaseCDetect === true
  const stagedStructuredDescribe = installOptions.internalPhaseCStructuredDescribe === true
  const stagedLocal = stagedDescribe || stagedGround || stagedDetect || stagedStructuredDescribe

  const captureConfig = (value, scope = rawScope) => {
    if (stagedLocal) phaseCEpoch++
    try {
      let candidate = value
      if ((!candidate || typeof candidate !== 'object') && scope && typeof scope.get === 'function') {
        candidate = scope.get()
      }
      resolvedConfig = normalizeRuntimeVisionConfig(
        candidate && typeof candidate === 'object' ? candidate : config,
      )
    } catch {
      resolvedConfig = config
    }
    return resolvedConfig
  }

  const actualConfig = () => resolvedConfig

  const localTaskBudget = (value = actualConfig()) =>
    Math.max(
      1000,
      Math.min(
        positive(value.timeoutMs, 120000),
        positive(value.visionTaskTimeoutMs, 120000),
      ),
    )

  const configForCore = () => {
    const actual = actualConfig()
    // `instantDescribe` / `localDescribeStyle` are retained in the schema only
    // so old profiles keep loading. The public model now has exactly one
    // automatic first-pass switch: structuredVisionBootstrap (1+x). Keep the
    // old automatic caption path disabled and use one fixed structured prompt
    // for the optional screenshot-identify helper.
    return { ...actual, instantDescribe: false, localDescribeStyle: 'structured' }
  }

  const unmountScreenshot = () => {
    if (typeof screenshotHandle === 'function') {
      try { screenshotHandle() } catch { /* best effort */ }
    }
    screenshotHandle = undefined
    screenshotMountedDef = undefined
  }

  const syncScreenshot = () => {
    if (!screenshotCandidate || !rawTools || typeof rawTools.register !== 'function') return
    const current = actualConfig()
    // desktopScreenshot owns schema exposure. The global tool toggle is a live
    // execution permission enforced by the runtime boundary (and the captured
    // execute guard below), so flipping it must not churn the tool schema.
    if (current.desktopScreenshot !== true) {
      unmountScreenshot()
      return
    }
    if (screenshotHandle && screenshotMountedDef === screenshotCandidate) return
    unmountScreenshot()
    screenshotHandle = registerMountedTool(screenshotCandidate)
    screenshotMountedDef = screenshotCandidate
  }

  // Core must construct the screenshot definition even when the persisted
  // setting is currently off, otherwise a later GUI opt-in has nothing to
  // register. The settings base is replaced with the real config below, so
  // this construction-only flag never changes the user's resolved default.
  const bootConfig = { ...config, desktopScreenshot: true, instantDescribe: false, localDescribeStyle: 'structured' }

  const tools = rawTools && typeof rawTools === 'object'
    ? new Proxy(rawTools, {
        get(target, property) {
          if (property === Symbol.for('dsh-vision-router.mounted-tool-names')) {
            return () => [...mountedOwnedTools.keys()]
          }
          if (property !== 'register') {
            const value = Reflect.get(target, property, target)
            return typeof value === 'function' ? value.bind(target) : value
          }
          return (def) => {
            if (def && def.name === 'vision_screenshot') {
              const candidate =
                typeof def.execute === 'function'
                  ? {
                      ...def,
                      async execute(args, exec) {
                        if (actualConfig().tool === false) {
                          throw new Error(
                            'vision_screenshot: vision tools are disabled in the Vision Router settings',
                          )
                        }
                        return def.execute.call(this, args, exec)
                      },
                    }
                  : def
              screenshotCandidate = candidate
              syncScreenshot()
              let active = true
              return () => {
                if (!active) return
                active = false
                if (screenshotCandidate === candidate) screenshotCandidate = undefined
                if (screenshotMountedDef === candidate) unmountScreenshot()
              }
            }
            return registerMountedTool(def)
          }
        },
      })
    : rawTools

  const resolveCredential = async (ref) => {
    if (typeof ref !== 'string' || ref === '') return undefined
    try {
      return (await ctx.get('credentials')?.resolve(ref))?.value
    } catch {
      return undefined
    }
  }

  const localMessages = async (options) => {
    const { signal } = options
    let attachments
    const current = actualConfig()
    const messages = []
    for (const message of options.messages ?? []) {
      if (!message || !Array.isArray(message.content)) continue
      const content = []
      for (const block of message.content) {
        if (block?.type === 'image') {
          if (isOffloadedImageBlock(block)) {
            content.push({ type: 'text', text: offloadedImagePlaceholder(block) })
            continue
          }
          try {
            signal?.throwIfAborted()
            if (!block.attachment) return undefined
            // The optional Host service can mount or change between requests.
            // Only retained pixels need it, not text or offloaded occurrences.
            attachments ??= ctx.get?.('attachments')
            if (typeof attachments?.readImage !== 'function') return undefined
            const stored = await attachments.readImage(block.attachment, signal)
            signal?.throwIfAborted()
            let bytes = stored?.data
            if (current.downscale !== false && bytes instanceof Uint8Array && bytes.byteLength > 0) {
              bytes = await core.downscaleImage(
                bytes,
                positive(current.downscaleMaxPixels, 4000000),
                { signal },
              )
              signal?.throwIfAborted()
            }
            if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return undefined
            content.push(...core.toOpenAIContent([block], () => bytes))
          } catch {
            signal?.throwIfAborted()
            return undefined
          }
        } else if (block && block.type === 'tool-result') {
          const parts = []
          for (const nested of Array.isArray(block.content) ? block.content : []) {
            if (nested && nested.type === 'text' && typeof nested.text === 'string') {
              parts.push(nested.text)
            } else if (nested && nested.type === 'image') {
              if (isOffloadedImageBlock(nested)) {
                parts.push(offloadedImagePlaceholder(nested))
              } else {
                const attachment = nested.attachment || {}
                const id = attachment.attachmentId || attachment.id || 'unknown'
                parts.push(
                  `[attached image: ${id}] this tool result contained an image; ` +
                    'inspect it with vision_describe (or re-read it with read_image)',
                )
              }
            }
          }
          if (parts.length > 0) {
            const call = typeof block.toolCallId === 'string' ? block.toolCallId : ''
            content.push({
              type: 'text',
              text: `[tool result${call ? ` ${call}` : ''}]\n${parts.join('\n')}`,
            })
          }
        } else if (block && block.type === 'text' && typeof block.text === 'string') {
          content.push({ type: 'text', text: block.text })
        }
      }
      if (content.length > 0) messages.push({ role: message.role, content })
    }
    const systemMessage = visionHttpSystemMessage(options.system)
    return systemMessage === undefined ? messages : [systemMessage, ...messages]
  }

  // Reuse exactly the installed local substream: image/MIME projection,
  // sampling, usage, typed termination, residency provenance. The public
  // adapter and the gated tool canary differ only in their dispatch authority.
  const streamConfiguredLocal = async function* (local, options, providerTransport = installOptions?.providerTransport) {
    const maxTokens = resolveVisionHttpMaxTokens(local.maxTokens, options.maxTokens)
    if (maxTokens === undefined) {
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            code: 'INVALID_REQUEST',
            message: 'vision-http: maxTokens must be a positive safe integer',
          },
        },
      }
      return
    }
    const historyFailure = visionHttpHistoryFailure(local.format, options.messages, isDirectVisionHttpDispatch())
    if (historyFailure !== undefined) {
      yield { type: 'finish', reason: { kind: 'error', failure: historyFailure } }
      return
    }
    const sampling = resolveVisionHttpSampling(local.format, options)
    if (sampling.failure !== undefined) {
      yield { type: 'finish', reason: { kind: 'error', failure: sampling.failure } }
      return
    }
    try {
      options.signal?.throwIfAborted()
      const messages = await localMessages(options)
      options.signal?.throwIfAborted()
      if (messages === undefined) {
        ctx.logger?.warn('vision-http: retained image delivery failed; refusing text-only downgrade')
        yield {
          type: 'finish',
          reason: {
            kind: 'error',
            failure: {
              code: 'VISION_IMAGE_DELIVERY_UNAVAILABLE',
              message: 'vision-http: retained image could not be delivered to the model',
            },
          },
        }
        return
      }
      // Keep the local dispatcher: it owns each protocol's sampling
      // settings and the selected provider transport.
      let completion
      const text = await core.callLocalBackend(local, messages, {
        maxTokens,
        ...sampling.controls,
        signal: options.signal,
        providerTransport,
        resolveCredential,
        onOpenAICompletion: (result) => { completion = result },
        onAnthropicCompletion: (result) => { completion = result },
        onLmStudioNativeCompletion: (result) => { completion = result },
      })
      options.signal?.throwIfAborted()
      if (text !== '') {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      }
      if (completion?.usage !== undefined) yield { type: 'usage', usage: completion.usage }
      yield visionHttpCompletionFinish(completion, local)
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error?.code === 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED') {
        yield { type: 'finish', reason: { kind: 'error', failure: {
          code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED', message: 'private local Vision authority changed before dispatch',
        } } }
        return
      }
      const classification = core.classifyVisionFailure(error)
      const kinds = core.VISION_FAILURE_KINDS || {}
      const code =
        classification.kind === kinds.CONTENT_REFUSED && kinds.CONTENT_REFUSED !== undefined
          ? 'CONTENT_REFUSED'
          : classification.kind === kinds.AUTH
            ? 'AUTH'
          : classification.kind === kinds.RATE_LIMIT
            ? 'RATE_LIMIT'
            : classification.kind === kinds.TIMEOUT
              ? 'TIMEOUT'
              : 'HTTP_PROVIDER_FAILED'
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: error && error.message ? error.message : String(error),
            code,
          },
        },
      }
    }
  }

  const wrapVisionHttpAdapter = (adapter) =>
    new Proxy(adapter, {
      get(target, property) {
        if (property !== 'stream') {
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return async function* stream(options) {
          const local = core.localProvidersOf(actualConfig())
            .find((provider) => `${provider.name}/${provider.model}` === options.model)
          if (!local) {
            yield* target.stream(options)
            return
          }
          if (options.signal?.aborted) {
            yield { type: 'finish', reason: { kind: 'aborted' } }
            return
          }
          try {
            yield* streamConfiguredLocal(local, options)
          } catch (error) {
            if (!options.signal?.aborted) throw error
            yield { type: 'finish', reason: { kind: 'aborted' } }
          }
        }
      },
    })

  let phaseCActive = false
  if (stagedLocal && typeof installOptions.providerTransport?.fetch === 'function' &&
      typeof ctx.effect === 'function') {
    ctx.effect(() => {
      phaseCActive = true
      return () => { phaseCActive = false; phaseCEpoch++ }
    }, 'vision-router: staged private local tool experiment')
  }

  const phaseCLiveLocal = (model) => {
    const settings = actualConfig()
    if (!phaseCActive || settings.localOnlyVision !== true || settings.tool === false ||
        settings.routing !== false || (typeof settings.proxy === 'string' && settings.proxy.trim() !== '')) return
    const available = core.localProvidersOf(settings)
    if (available.length !== 1) return
    const local = available[0]
    // These are independent DVR-owned, keyless OpenAI-compatible rows on
    // the existing loopback contract. Native LM Studio/Anthropic stay public.
    if (!['local-ollama', 'local-lmstudio'].includes(local.name) || (local.format ?? 'openai') !== 'openai' ||
        `${local.name}/${local.model}` !== model || local.apiKeyEnv) return
    let endpoint
    try {
      const base = new URL(local.baseURL)
      // The private canary intentionally excludes every non-loopback or proxy route.
      if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password ||
          base.search || base.hash || !/^\/v1\/?$/.test(base.pathname)) return
      const wireBase = local.baseURL.replace(/\/$/, '')
      if (wireBase !== `${base.origin}/v1`) return
      endpoint = `${wireBase}/chat/completions`
    } catch { return }
    return { local, endpoint,
      facts: JSON.stringify([local.name, local.baseURL, local.model, local.format, local.maxTokens,
        local.temperature, local.top_p, local.reasoningEffort,
        settings.downscale, settings.downscaleMaxPixels]),
    }
  }

  // No Host registration or catalog lookup at the private dispatch seam. The
  // existing planner and the exact live tool invocation remain authoritative.
  const selectPrivateLocalStream = (currentPlan, assertToolOwner, { beforeAudit = false } = {}) => {
    const plan = currentPlan()
    if (plan === undefined || typeof assertToolOwner !== 'function') return undefined
    const epoch = phaseCEpoch
    const recheck = (signal) => {
      signal?.throwIfAborted()
      assertToolOwner()
      const next = currentPlan()
      if (next === undefined || epoch !== phaseCEpoch || next.facts !== plan.facts || next.endpoint !== plan.endpoint) {
        throw Object.assign(new Error('private local Vision authority changed before dispatch'),
          { code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED' })
      }
    }
    return (options) => {
      // A correction whose authority is already gone must not create a
      // failed stream row that obscures usage from its actual first request.
      if (beforeAudit) recheck(options.signal)
      const transport = installOptions.providerTransport
      const guardedTransport = {
        ...transport,
        fetch(input, init, context) {
          recheck(options.signal)
          // No awaited proxy lease is possible in this one qualified lane:
          // the Router still owns the provider fetch, credentials, readers,
          // response compatibility retries and the merged task signal.
          if (String(input) !== plan.endpoint || init?.method !== 'POST') {
            throw Object.assign(new Error('private local Vision transport is not the admitted endpoint'),
              { code: 'DVR_PRIVATE_LOCAL_AUTHORITY_CHANGED' })
          }
          return transport.fetch(input, { ...init, redirect: 'error' }, { ...context, allowProxy: false })
        },
      }
      const dispatch = async function* () {
        recheck(options.signal)
        yield* streamConfiguredLocal(plan.local, options, guardedTransport)
      }
      // Native terminal residency belongs to Ollama only. The LM Studio row
      // gets the same tool/audit owner without any Ollama probe or warmup.
      return plan.local.name === 'local-ollama'
        ? installOptions.observeOwnedOllama(dispatch, options)
        : dispatch()
    }
  }

  const selectPrivateLocalDescribe = (model, assertToolOwner) => stagedDescribe
    ? selectPrivateLocalStream(() => phaseCLiveLocal(model), assertToolOwner)
    : undefined

  // Separate staged tools can only reuse one explicit keyless LM Studio
  // row. This is a narrowing of the existing planner, not a second planner.
  const phaseCSingleLocalLmStudio = () => {
    const settings = actualConfig()
    if (settings.freeFallback !== false || settings.localOllama?.enabled === true ||
        settings.providers?.length || settings.fallbacks?.length || settings.httpProviders?.length) return undefined
    const local = core.localLmStudioProvidersOf(settings)[0]
    if (!local) return undefined
    const model = `${local.name}/${local.model}`
    const plan = phaseCLiveLocal(model)
    return plan && { ...plan, model }
  }
  const selectPrivateLocalPlan = (currentPlan, assertToolOwner, options) => {
    const model = currentPlan()?.model
    if (model === undefined) return undefined
    const stream = selectPrivateLocalStream(currentPlan, assertToolOwner, options)
    return stream && { model, stream }
  }
  const selectPrivateLocalGround = (assertToolOwner) => stagedGround
    ? selectPrivateLocalPlan(phaseCSingleLocalLmStudio, assertToolOwner)
    : undefined
  const phaseCNoExplicitProxyLocalPlan = () => {
    // Do not inspect proxy values or override the Host's ambient dispatcher.
    // An explicit environment opt-in is outside this test-only private lane.
    if (typeof process === 'undefined' || ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY',
      'http_proxy', 'https_proxy', 'all_proxy', 'NODE_USE_ENV_PROXY']
      .some(name => Object.hasOwn(process.env, name))) return undefined
    return phaseCSingleLocalLmStudio()
  }
  const selectPrivateLocalDetect = (assertToolOwner) => stagedDetect
    ? selectPrivateLocalPlan(phaseCNoExplicitProxyLocalPlan, assertToolOwner, { beforeAudit: true })
    : undefined
  const selectPrivateLocalStructuredDescribe = (assertToolOwner) => stagedStructuredDescribe
    ? selectPrivateLocalPlan(phaseCNoExplicitProxyLocalPlan, assertToolOwner, { beforeAudit: true })
    : undefined

  const isWrapperRoute = (provider) => {
    if (typeof provider !== 'string' || provider === '') return false
    const current = actualConfig()
    const wrapper =
      typeof current.wrapperRoute === 'string' && current.wrapperRoute !== ''
        ? current.wrapperRoute
        : 'deepseek-vision'
    return provider === wrapper || provider === 'deepseek-official' || provider.endsWith('-vision')
  }

  const wrapWrapperAdapter = (adapter) =>
    new Proxy(adapter, {
      get(target, property) {
        if (property !== 'stream') {
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return async function* stream(options) {
          wrapperStreamDepth += 1
          try {
            yield* target.stream(options)
          } finally {
            wrapperStreamDepth = Math.max(0, wrapperStreamDepth - 1)
          }
        }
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
            let wrapped = adapter
            if (list.includes('vision-http')) wrapped = wrapVisionHttpAdapter(wrapped)
            else if (list.some(isWrapperRoute)) wrapped = wrapWrapperAdapter(wrapped)
            return target.registerAdapter(providers, wrapped)
          }
        },
      })
    : rawLlm

  const wrapScope = (scope) =>
    new Proxy(scope, {
      get(target, property) {
        if (property === 'get') return () => configForCore()
        if (property === 'watch') {
          const watch = Reflect.get(target, property, target)
          if (typeof watch !== 'function') return watch
          return (listener) =>
            watch.call(target, (...args) => {
              if (rawScope === target) captureConfig(args[0], target)
              syncScreenshot()
              return listener(...args)
            })
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })

  const wrapSettings = (settings, ownerCtx) =>
    new Proxy(settings, {
      get(target, property) {
        if (property !== 'register') {
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return (namespace, schema, options = {}) => {
          // Core receives bootConfig only so it constructs the screenshot tool;
          // resolved Settings must still inherit the user's real composition
          // config (where desktopScreenshot remains false unless opted in).
          const fixedOptions =
            namespace === 'vision-router' ? { ...options, base: config } : options
          const scope = target.register(namespace, schema, fixedOptions)
          if (namespace === 'vision-router') {
            rawScope = scope
            // The Settings service is dynamic. Establish ownership before the
            // scope can change screenshot state or install wrapped watchers.
            try {
              ownerCtx?.effect?.(
                () => () => {
                  if (rawScope !== scope) return
                  rawScope = undefined
                  if (stagedLocal) phaseCEpoch++
                  resolvedConfig = config
                  syncScreenshot()
                },
                'vision-router: local settings scope lifecycle',
              )
            } catch {
              if (rawScope === scope) rawScope = undefined
              resolvedConfig = config
              return scope
            }
            captureConfig(undefined, scope)
            syncScreenshot()
            return wrapScope(scope)
          }
          return scope
        }
      },
    })

  const releaseScreenshotPermissionRoute = (webServer, handle) => {
    if (!screenshotPermissionRoutes.has(webServer)) return
    if (screenshotPermissionRoutes.get(webServer) !== handle) return
    try {
      if (typeof handle === 'function') handle()
    } catch {
      /* best effort */
    }
    screenshotPermissionRoutes.delete(webServer)
  }

  const ensureScreenshotPermissionRoute = (webServer, ownerCtx) => {
    if (!webServer || typeof webServer.register !== 'function') return
    if (screenshotPermissionRoutes.has(webServer)) return
    const handle = webServer.register({
      path: '/_dsh/vision-router/request-screenshot-permission',
      handler: async (req, res) => {
        res.setHeader?.('content-type', 'application/json')
        if (req.method !== 'POST') {
          res.writeHead(405, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'method not allowed' }))
          return
        }
        if (!sameOriginRequest(req)) {
          res.writeHead(403, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'cross-origin screenshot permission request rejected' }))
          return
        }
        const current = actualConfig()
        if (current.tool === false) {
          res.writeHead(409, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'vision tools are disabled' }))
          return
        }
        if (current.desktopScreenshot !== true) {
          res.writeHead(409, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'desktop screenshot is disabled' }))
          return
        }
        const result = await triggerDesktopScreenshotPermission()
        res.writeHead(result.ok ? 200 : 500, { 'content-type': 'application/json' })
        res.end(JSON.stringify(result))
      },
    })
    screenshotPermissionRoutes.set(webServer, handle)
    // Multiple core injections share one webServer instance. The Map prevents
    // duplicate routes, while the first owning child fiber removes the route
    // when that server instance disappears so a replacement can mount afresh.
    try {
      ownerCtx?.effect?.(
        () => () => releaseScreenshotPermissionRoute(webServer, handle),
        'vision-router: screenshot permission route lifecycle',
      )
    } catch {
      // webServer.register() is caller-owned in supported DSH Hosts. If this
      // injected child cannot own the disposer, withdraw the route now rather
      // than keeping it alive until the parent DVR generation eventually exits.
      releaseScreenshotPermissionRoute(webServer, handle)
    }
  }

  // Register the screenshot-permission endpoint from its own raw webServer
  // injection. Do not proxy core webServer child contexts: DSH 0.1.0-rc.6
  // associates effect ownership with the original injected child context, and
  // substituting a Proxy caused later route effects (update/self-update/model
  // capabilities) to disappear while the first route survived (#160).
  try {
    rawInject?.(['webServer'], (ownerCtx) => {
      ensureScreenshotPermissionRoute(ownerCtx?.webServer, ownerCtx)
    })
  } catch (error) {
    ctx.logger?.warn(
      'vision-router: screenshot permission route injection failed: %s',
      error && error.message ? error.message : String(error),
    )
  }

  const inject = rawInject
    ? (deps, callback) =>
        rawInject(deps, (childCtx) => {
          let wrapped = childCtx
          if (Array.isArray(deps) && deps.includes('settings') && childCtx?.settings) {
            const parent = wrapped
            wrapped = new Proxy(parent, {
              get(target, property) {
                if (property === 'settings') return wrapSettings(target.settings, childCtx)
                const value = Reflect.get(target, property, target)
                return typeof value === 'function' ? value.bind(target) : value
              },
            })
          }
          return callback(wrapped)
        })
    : undefined

  const on = rawOn
    ? (event, handler) => {
        if (event !== 'agent/pre-step') return rawOn(event, handler)
        return rawOn(event, async (...args) => {
          preStepDepth += 1
          try {
            return await handler(...args)
          } finally {
            preStepDepth = Math.max(0, preStepDepth - 1)
          }
        })
      }
    : undefined

  const disposeLifecycle = () => {
    rawScope = undefined
    unmountScreenshot()
    for (const [webServer, handle] of screenshotPermissionRoutes) {
      releaseScreenshotPermissionRoute(webServer, handle)
    }
    screenshotPermissionRoutes.clear()
  }

  try {
    ctx.effect?.(
      () => disposeLifecycle,
      'vision-router: local vision stabilizer',
    )
  } catch {
    // Routes/settings state may already have been admitted above. Roll them
    // back immediately and do not expose an unowned wrapper to this generation.
    disposeLifecycle()
    return { ctx, bootConfig }
  }

  const stabilizedCtx = new Proxy(ctx, {
    get(target, property) {
      if (property === 'tools') return tools
      if (property === 'llm') return llm
      if (property === 'inject' && inject) return inject
      if (property === 'on' && on) return on
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  return {
    ctx: stabilizedCtx, bootConfig, selectPrivateLocalDescribe, selectPrivateLocalGround, selectPrivateLocalDetect,
    selectPrivateLocalStructuredDescribe,
  }
}
