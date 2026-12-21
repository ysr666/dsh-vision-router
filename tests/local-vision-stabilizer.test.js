import test from 'node:test'
import assert from 'node:assert/strict'
import { installLocalVisionStabilizer, triggerDesktopScreenshotPermission } from '../lib/local-vision-stabilizer.js'

function makeCore() {
  const calls = []
  const localProvidersOf = (config = {}) => {
    const out = []
    if (config.localOllama?.enabled === true) out.push({
      name: 'local-ollama', baseURL: config.localOllama.baseURL || 'http://ollama/v1',
      model: config.localOllama.model || 'qwen2.5vl', maxTokens: 2048,
      ...(typeof config.localOllama.temperature === 'number' ? { temperature: config.localOllama.temperature } : {}),
      ...(typeof config.localOllama.top_p === 'number' ? { top_p: config.localOllama.top_p } : {}),
      ...(config.localOllama.format === 'anthropic' ? { format: 'anthropic' } : {}),
    })
    if (config.localLmStudio?.enabled === true && config.localLmStudio.model) out.push({
      name: 'local-lmstudio', baseURL: config.localLmStudio.baseURL || 'http://lm/v1',
      model: config.localLmStudio.model, maxTokens: 2048,
      ...(typeof config.localLmStudio.temperature === 'number' ? { temperature: config.localLmStudio.temperature } : {}),
      ...(typeof config.localLmStudio.top_p === 'number' ? { top_p: config.localLmStudio.top_p } : {}),
      ...(config.localLmStudio.format === 'anthropic' ? { format: 'anthropic' } : {}),
    })
    return out
  }
  return {
    calls,
    localProvidersOf,
    toOpenAIContent(blocks, bytesOf) {
      return blocks.map((block) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from(bytesOf(block.attachment)).toString('base64')}` } }))
    },
    downscaleImage: async (bytes) => bytes,
    localDescribePrompt: () => 'describe',
    async callLocalBackend(provider, messages, options) {
      calls.push({ provider, messages, options })
      return 'local answer'
    },
    classifyVisionFailure: () => ({ kind: 'other' }),
    VISION_FAILURE_KINDS: { AUTH: 'auth', RATE_LIMIT: 'rate-limit', TIMEOUT: 'timeout' },
  }
}

function makeHarness(initial = {}) {
  let settings = { ...initial }
  let watcher
  let scopeReads = 0
  const handlers = new Map()
  const toolDefs = new Map()
  const adapters = new Map()
  const webRoutes = new Map()
  let attachmentReads = 0
  const scope = {
    get() { scopeReads += 1; return settings },
    watch(fn) { watcher = fn; return () => { if (watcher === fn) watcher = undefined } },
  }
  const settingsCtx = { settings: { register: () => scope }, effect() {} }
  const webCtx = {
    webServer: {
      register(spec) {
        webRoutes.set(spec.path, spec)
        return () => webRoutes.delete(spec.path)
      },
    },
    effect(fn) { return fn() },
  }
  const ctx = {
    logger: { warn() {}, info() {}, error() {} },
    tools: {
      register(def) {
        toolDefs.set(def.name, def)
        return () => { if (toolDefs.get(def.name) === def) toolDefs.delete(def.name) }
      },
    },
    llm: {
      registerAdapter(providers, adapter) {
        for (const provider of providers) adapters.set(provider, adapter)
        return () => { for (const provider of providers) if (adapters.get(provider) === adapter) adapters.delete(provider) }
      },
    },
    get(name) {
      if (name === 'attachments') return {
        readImage: async () => {
          attachmentReads += 1
          return { data: Buffer.from('png') }
        },
      }
      if (name === 'credentials') return { resolve: async () => ({ value: '' }) }
      return undefined
    },
    on(event, handler) { handlers.set(event, handler); return () => handlers.delete(event) },
    inject(deps, callback) {
      if (deps.includes('settings')) callback(settingsCtx)
      if (deps.includes('webServer')) callback(webCtx)
    },
    effect(fn) { return fn() },
  }
  return {
    ctx, scope, handlers, toolDefs, adapters, webRoutes, webCtx,
    attachmentReads: () => attachmentReads,
    scopeReads: () => scopeReads,
    setSettings(next) { settings = { ...next }; if (watcher) watcher(settings) },
    signalSettings() { if (watcher) watcher() },
  }
}

function installSettingsLikeCore(stabilized) {
  let seenScope
  stabilized.inject(['settings'], (sctx) => {
    seenScope = sctx.settings.register('vision-router', {}, { base: {} })
    seenScope.watch(() => {})
  })
  return () => seenScope
}

test('legacy instantDescribe and localDescribeStyle stay loadable but cannot create a second automatic first pass', () => {
  const harness = makeHarness({ instantDescribe: true, localDescribeStyle: 'plain', timeoutMs: 120000 })
  const core = makeCore()
  const { ctx: stabilized, bootConfig } = installLocalVisionStabilizer(
    harness.ctx,
    { instantDescribe: true, localDescribeStyle: 'plain' },
    core,
  )
  const scopeOf = installSettingsLikeCore(stabilized)
  assert.equal(bootConfig.instantDescribe, false)
  assert.equal(bootConfig.localDescribeStyle, 'structured')
  assert.equal(scopeOf().get().instantDescribe, false)
  assert.equal(scopeOf().get().localDescribeStyle, 'structured')
  assert.equal(scopeOf().get().timeoutMs, 120000)
})

test('local vision consumes one settings snapshot and advances it from watch events', () => {
  const harness = makeHarness({ timeoutMs: 120000 })
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, makeCore())
  const scopeOf = installSettingsLikeCore(stabilized)

  assert.equal(scopeOf().get().timeoutMs, 120000)
  assert.equal(scopeOf().get().timeoutMs, 120000)
  assert.equal(harness.scopeReads(), 1, 'runtime reads must not repeatedly pull the Host settings scope')

  harness.setSettings({ timeoutMs: 45000 })
  assert.equal(scopeOf().get().timeoutMs, 45000)
  assert.equal(harness.scopeReads(), 1, 'watch payloads advance the snapshot without another pull')

  harness.signalSettings()
  assert.equal(harness.scopeReads(), 2, 'payload-free watch events perform one defensive refresh')
})

test('macOS screenshot permission probe runs screencapture once and removes its temporary file', async () => {
  let call
  let removed
  const result = await triggerDesktopScreenshotPermission({
    platform: 'darwin',
    tempDir: '/tmp',
    run: async (...args) => { call = args },
    remove: async (target) => { removed = target },
  })
  assert.equal(result.ok, true)
  assert.equal(result.requested, true)
  assert.equal(call[0], 'screencapture')
  assert.deepEqual(call[1].slice(0, 2), ['-x', '-m'])
  assert.equal(call[1][2], removed)
})

test('local registered vision HTTP cancels image preparation without dispatch', { timeout: 5000 }, async (t) => {
  for (const phase of ['pre', 'read', 'resize', 'healthy', 'provider-error']) {
    await t.test(phase, async () => {
      const harness = makeHarness({ localOllama: { enabled: true, model: 'vl' } })
      const core = makeCore()
      const controller = new AbortController()
      const reached = Promise.withResolvers()
      const pending = Promise.withResolvers()
      const resizeSignals = []
      let reads = 0
      let resized = 0
      const get = harness.ctx.get.bind(harness.ctx)
      harness.ctx.get = (name) => name === 'attachments' ? {
        async readImage() {
          reads++
          if (phase === 'read') {
            reached.resolve()
            await pending.promise
          }
          return { data: Buffer.from('png') }
        },
      } : get(name)
      core.downscaleImage = async (bytes, _cap, options) => {
        resizeSignals.push(options?.signal)
        if (phase === 'resize') {
          options?.signal?.addEventListener('abort', () => pending.reject(options.signal.reason), { once: true })
          reached.resolve()
          await pending.promise
        }
        resized++
        return bytes
      }
      if (phase === 'provider-error') core.callLocalBackend = async () => { throw new Error('fixture provider failed') }
      const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
      installSettingsLikeCore(stabilized)
      stabilized.llm.registerAdapter(['vision-http'], { async *stream() { assert.fail('must use local transport') } })
      const adapter = harness.adapters.get('vision-http')
      if (phase === 'pre') controller.abort()
      const attempt = Array.fromAsync(adapter.stream({
        model: 'local-ollama/vl', signal: controller.signal,
        messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] }],
      }))
      if (phase === 'read' || phase === 'resize') {
        try {
          await reached.promise
          if (phase === 'resize') assert.deepEqual(resizeSignals, [controller.signal])
          controller.abort()
        } finally {
          pending.resolve()
          await attempt
        }
      }
      const chunks = await attempt
      if (phase === 'pre' || phase === 'read' || phase === 'resize') {
        assert.deepEqual(chunks, [{ type: 'finish', reason: { kind: 'aborted' } }])
        assert.equal(core.calls.length, 0)
        assert.equal(resized, 0)
        assert.equal(reads, phase === 'pre' ? 0 : 1)
        assert.deepEqual(resizeSignals, phase === 'resize' ? [controller.signal] : [])
      } else if (phase === 'healthy') {
        assert.equal(core.calls.length, 1)
        assert.equal(resized, 1)
        assert.deepEqual(resizeSignals, [controller.signal])
        assert.equal(core.calls[0].messages[0].content[0].image_url.url, 'data:image/png;base64,cG5n')
        assert.equal(chunks.find(chunk => chunk.type === 'text-delta')?.text, 'local answer')
        assert.deepEqual(chunks.filter(chunk => chunk.type === 'finish'), [{ type: 'finish', reason: { kind: 'stop' } }])
      } else {
        assert.deepEqual(chunks, [{ type: 'finish', reason: { kind: 'error',
          failure: { message: 'fixture provider failed', code: 'HTTP_PROVIDER_FAILED' } } }])
      }
    })
  }
})

test('vision-http dispatches OpenAI local providers through callLocalBackend so sampling is preserved', async () => {
  const harness = makeHarness({
    localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl', temperature: 0.3, top_p: 0.7 },
  })
  const core = makeCore()
  const providerTransport = { fetch() {} }
  const { ctx: stabilized } = installLocalVisionStabilizer(
    harness.ctx,
    {},
    core,
    { providerTransport },
  )
  installSettingsLikeCore(stabilized)
  let delegated = 0
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { delegated += 1; yield { type: 'finish', reason: { kind: 'stop' } } },
  })
  const chunks = []
  for await (const chunk of harness.adapters.get('vision-http').stream({
    model: 'local-ollama/vl',
    messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }, { type: 'text', text: 'what' }] }],
  })) chunks.push(chunk)
  assert.equal(delegated, 0)
  assert.equal(core.calls.length, 1)
  assert.equal(core.calls[0].provider.temperature, 0.3)
  assert.equal(core.calls[0].provider.top_p, 0.7)
  assert.equal(core.calls[0].options.providerTransport, providerTransport)
  assert.ok(chunks.some((chunk) => chunk.type === 'text-delta' && chunk.text === 'local answer'))
})

test('local vision serializer projects offloaded history images to text without reading bytes', async () => {
  const harness = makeHarness({
    localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl' },
  })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
  })
  for await (const _chunk of harness.adapters.get('vision-http').stream({
    model: 'local-ollama/vl',
    messages: [{
      role: 'user',
      content: [
        {
          type: 'image',
          offloaded: true,
          attachment: { attachmentId: 'sha256:local-old', mediaType: 'image/png' },
        },
        { type: 'text', text: 'continue' },
      ],
    }],
  })) {
    // drain
  }
  assert.equal(harness.attachmentReads(), 0)
  assert.equal(core.calls.length, 1)
  const content = core.calls[0].messages[0].content
  assert.equal(content.some((block) => block.type === 'image_url'), false)
  assert.match(content[0].text, /image omitted to fit request image limits/)
  assert.deepEqual(content[1], { type: 'text', text: 'continue' })
})

test('vision-http leaves non-local models on the original adapter unchanged', async () => {
  const harness = makeHarness({ localOllama: { enabled: true, model: 'vl' } })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  let delegated = 0
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { delegated += 1; yield { type: 'finish', reason: { kind: 'stop' } } },
  })
  for await (const _ of harness.adapters.get('vision-http').stream({ model: 'ovh/Qwen3.5', messages: [] })) {}
  assert.equal(delegated, 1)
  assert.equal(core.calls.length, 0)
})

test('desktop screenshot tool follows the persisted setting and remains absent when disabled', () => {
  const harness = makeHarness({ desktopScreenshot: false })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  stabilized.tools.register({ name: 'vision_describe', execute() {} })
  stabilized.tools.register({ name: 'vision_screenshot', execute() {} })
  assert.equal(harness.toolDefs.has('vision_screenshot'), false)
  harness.setSettings({ desktopScreenshot: true })
  assert.equal(harness.toolDefs.has('vision_screenshot'), true)
  harness.setSettings({ desktopScreenshot: false })
  assert.equal(harness.toolDefs.has('vision_screenshot'), false)
})

test('desktop screenshot permission route is registered and gated by the persisted opt-in', async () => {
  const harness = makeHarness({ desktopScreenshot: false })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  const route = harness.webRoutes.get('/_dsh/vision-router/request-screenshot-permission')
  assert.ok(route)
  const invoke = async () => {
    let status
    let body = ''
    await route.handler({ method: 'POST' }, {
      setHeader() {},
      writeHead(code) { status = code },
      end(value) { body = String(value ?? '') },
    })
    return { status, body: JSON.parse(body) }
  }
  const disabled = await invoke()
  assert.equal(disabled.status, 409)
  harness.setSettings({ desktopScreenshot: true })
  const enabled = await invoke()
  assert.equal(enabled.status, 200)
  assert.equal(enabled.body.ok, true)
  assert.equal(enabled.body.platform, process.platform)
})

test('webServer child contexts pass through unchanged for DSH rc.6 route ownership', () => {
  const harness = makeHarness({})
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  let seen
  stabilized.inject(['webServer'], (webCtx) => { seen = webCtx })
  assert.equal(seen, harness.webCtx)
})


function makeLifecycleHarness(initial = {}) {
  let settings = { ...initial }
  let watcher
  let scope
  let settingsCtx
  let webCtx
  let webRoutes = new Map()
  const toolDefs = new Map()
  const settingsCallbacks = []
  const webCallbacks = []
  let settingsCleanups = []
  let webCleanups = []

  const makeEffect = (bucket) => (effect) => {
    const cleanup = effect()
    if (typeof cleanup === 'function') bucket.push(cleanup)
    return cleanup
  }
  const makeScope = () => ({
    get: () => settings,
    watch(fn) {
      watcher = fn
      return () => { if (watcher === fn) watcher = undefined }
    },
  })
  const makeSettingsCtx = () => ({
    settings: { register: () => scope },
    effect: makeEffect(settingsCleanups),
  })
  const makeWebCtx = () => {
    const routes = new Map()
    webRoutes = routes
    const server = {
      register(spec) {
        routes.set(spec.path, spec)
        return () => {
          if (routes.get(spec.path) === spec) routes.delete(spec.path)
        }
      },
    }
    return { webServer: server, effect: makeEffect(webCleanups) }
  }
  const dispose = (bucket) => {
    for (const cleanup of bucket.splice(0).reverse()) cleanup()
  }

  scope = makeScope()
  settingsCtx = makeSettingsCtx()
  webCtx = makeWebCtx()

  const ctx = {
    logger: { warn() {}, info() {}, error() {} },
    tools: {
      register(def) {
        toolDefs.set(def.name, def)
        return () => { if (toolDefs.get(def.name) === def) toolDefs.delete(def.name) }
      },
    },
    llm: { registerAdapter() { return () => {} } },
    get() { return undefined },
    on() { return () => {} },
    effect(effect) { return effect() },
    inject(deps, callback) {
      if (deps.includes('settings')) {
        settingsCallbacks.push(callback)
        callback(settingsCtx)
      }
      if (deps.includes('webServer')) {
        webCallbacks.push(callback)
        callback(webCtx)
      }
    },
  }

  return {
    ctx,
    toolDefs,
    get webRoutes() { return webRoutes },
    disposeSettings() {
      dispose(settingsCleanups)
      settingsCleanups = []
      watcher = undefined
    },
    restoreSettings(next) {
      settings = { ...next }
      watcher = undefined
      scope = makeScope()
      settingsCtx = makeSettingsCtx()
      for (const callback of settingsCallbacks) callback(settingsCtx)
    },
    cycleWebServer() {
      const previous = webRoutes
      dispose(webCleanups)
      webCleanups = []
      webCtx = makeWebCtx()
      for (const callback of webCallbacks) callback(webCtx)
      return { previous, current: webRoutes }
    },
  }
}

test('stabilizer releases a stale settings scope when the settings service unloads and rebinds on restore', () => {
  const harness = makeLifecycleHarness({ desktopScreenshot: true })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(
    harness.ctx,
    { desktopScreenshot: false },
    core,
  )
  installSettingsLikeCore(stabilized)
  stabilized.tools.register({ name: 'vision_screenshot', execute() {} })
  assert.equal(harness.toolDefs.has('vision_screenshot'), true)

  harness.disposeSettings()
  assert.equal(harness.toolDefs.has('vision_screenshot'), false)

  harness.restoreSettings({ desktopScreenshot: true })
  assert.equal(harness.toolDefs.has('vision_screenshot'), true)
})

test('screenshot permission route follows webServer replacement instead of staying bound to the old server', () => {
  const harness = makeLifecycleHarness({ desktopScreenshot: true })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  stabilized.inject(['webServer'], (webCtx) => { void webCtx.webServer })

  const path = '/_dsh/vision-router/request-screenshot-permission'
  assert.equal(harness.webRoutes.has(path), true)
  const { previous, current } = harness.cycleWebServer()
  assert.equal(previous.has(path), false)
  assert.equal(current.has(path), true)
})

test('local stabilizer rolls back admitted routes when parent lifecycle ownership fails', () => {
  const harness = makeHarness({ desktopScreenshot: true })
  harness.ctx.effect = () => { throw new Error('inactive fiber') }

  const installed = installLocalVisionStabilizer(harness.ctx, {}, makeCore())

  assert.equal(installed.ctx, harness.ctx, 'an unowned generation must not expose the private runtime wrapper')
  assert.equal(
    harness.webRoutes.has('/_dsh/vision-router/request-screenshot-permission'),
    false,
    'the route admitted before parent ownership must be withdrawn',
  )
})

test('local vision treats a throwing optional attachment probe as unavailable instead of failing the turn', async () => {
  const harness = makeHarness({
    localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl' },
  })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
  })
  harness.ctx.get = () => { throw new Error('Host service graph unavailable') }

  for await (const _chunk of harness.adapters.get('vision-http').stream({
    model: 'local-ollama/vl',
    messages: [{
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'x' } },
        { type: 'text', text: 'continue without image bytes' },
      ],
    }],
  })) {
    // drain
  }

  assert.equal(core.calls.length, 1)
  assert.equal(core.calls[0].messages[0].content.some((block) => block.type === 'image_url'), false)
})

test('local stabilizer does not retain a Settings scope whose child lifecycle owner is rejected', () => {
  const harness = makeHarness({ desktopScreenshot: true })
  const originalInject = harness.ctx.inject.bind(harness.ctx)
  const rejectedScope = {
    get() { return { desktopScreenshot: true } },
    watch() { throw new Error('watch must not be installed') },
  }
  harness.ctx.inject = (deps, callback) => {
    if (deps.includes('settings')) {
      return callback({
        settings: { register: () => rejectedScope },
        effect() { throw new Error('inactive settings fiber') },
      })
    }
    return originalInject(deps, callback)
  }

  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, makeCore())
  stabilized.inject(['settings'], (settingsCtx) => {
    const returned = settingsCtx.settings.register('vision-router', {}, { base: {} })
    assert.equal(returned, rejectedScope, 'failed child ownership must return the unwrapped Host scope')
  })

  stabilized.tools.register({ name: 'vision_screenshot', execute() {} })
  assert.equal(
    harness.toolDefs.has('vision_screenshot'),
    false,
    'dead Settings generation must not remain authoritative for screenshot enablement',
  )
})

test('screenshot permission route is withdrawn when webServer child ownership is rejected', () => {
  const harness = makeHarness({ desktopScreenshot: true })
  harness.webCtx.effect = () => { throw new Error('inactive webServer fiber') }

  installLocalVisionStabilizer(harness.ctx, {}, makeCore())

  assert.equal(
    harness.webRoutes.has('/_dsh/vision-router/request-screenshot-permission'),
    false,
    'caller-owned WebServer route must not survive a rejected child lifecycle owner',
  )
})

test('mounted-tool ledger distinguishes conditional definitions from successful Host registrations', () => {
  const harness = makeHarness({ desktopScreenshot: false })
  const { ctx } = installLocalVisionStabilizer(harness.ctx, {}, makeCore())
  installSettingsLikeCore(ctx)
  const owner = Symbol.for('dsh-vision-router.tool-owner')
  const names = Symbol.for('dsh-vision-router.mounted-tool-names')
  const dispose = ctx.tools.register({ name: 'vision_describe', [owner]: true, execute() {} })
  const disposeScreenshot = ctx.tools.register({ name: 'vision_screenshot', [owner]: true, execute() {} })
  ctx.tools.register({ name: 'vision_foreign', execute() {} })
  assert.deepEqual(ctx.tools[names](), ['vision_describe'])
  harness.setSettings({ desktopScreenshot: true })
  assert.deepEqual(ctx.tools[names](), ['vision_describe', 'vision_screenshot'])
  harness.setSettings({ desktopScreenshot: false })
  assert.deepEqual(ctx.tools[names](), ['vision_describe'])
  disposeScreenshot()
  dispose()
  assert.deepEqual(ctx.tools[names](), [])
})
