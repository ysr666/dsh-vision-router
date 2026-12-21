import test from 'node:test'
import { lmStudioNativeOutcomeCases } from './fixtures/vision-http-lmstudio-native-outcomes.mjs'
import assert from 'node:assert/strict'
import { installLocalVisionStabilizer, triggerDesktopScreenshotPermission } from '../lib/local-vision-stabilizer.js'
import { callLocalBackend, localProvidersOf } from '../lib/core-primitives.js'
import { ImageResourceGovernor } from '../lib/image-resource-governor.js'
import { serializeVisionHttpMessages } from '../lib/vision-http-message-wire.js'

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

test('local vision-http wrapper carries Host system, token cap and sampling through each local wire format', async () => {
  const history = [
    { role: 'system', content: [{ type: 'text', text: 'history system' }] },
    { role: 'user', content: [{ type: 'text', text: 'question' }] },
  ]
  for (const fixture of [
    { section: 'localOllama', provider: 'local-ollama', format: 'openai',
      path: '/v1/chat/completions', limitField: 'max_tokens', stopField: 'stop',
      reply: { choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }] } },
    { section: 'localOllama', provider: 'local-ollama', format: 'anthropic',
      path: '/v1/messages', limitField: 'max_tokens', stopField: 'stop_sequences',
      reply: { content: [{ type: 'text', text: 'answer' }] } },
    { section: 'localLmStudio', provider: 'local-lmstudio', format: 'lmstudio',
      path: '/api/v1/chat', limitField: 'max_output_tokens',
      reply: { output: [{ type: 'message', content: 'answer' }] } },
  ]) {
    const harness = makeHarness({
      [fixture.section]: { enabled: true, baseURL: 'http://127.0.0.1:9/v1',
        model: 'vision-model', format: fixture.format, maxTokens: 321, temperature: 0.375, top_p: 0.81 },
    })
    const requests = []
    const providerTransport = {
      async fetch(url, options) {
        requests.push({ path: new URL(url).pathname, body: JSON.parse(options.body) })
        return new Response(JSON.stringify(fixture.reply), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      },
    }
    // Production registration wrapper and protocol serializers; only the
    // enclosing Host context and provider response are fixtures.
    const core = { ...makeCore(), callLocalBackend, localProvidersOf }
    const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core, { providerTransport })
    installSettingsLikeCore(stabilized)
    stabilized.llm.registerAdapter(['vision-http'], {
      async *stream() { assert.fail('the local wrapper must handle this route itself') },
    })
    const adapter = harness.adapters.get('vision-http')
    const stream = async (controls) => {
      const chunks = []
      for await (const chunk of adapter.stream({
        model: fixture.provider + '/vision-model',
        system: 'one-shot system',
        messages: history,
        ...controls,
      })) chunks.push(chunk)
      return chunks
    }
    for (const controls of [{}, { maxTokens: 17, temperature: 0, stop: [] }, { maxTokens: 512, temperature: 0.125 }]) {
      const chunks = await stream(controls)
      assert.ok(chunks.some(chunk => chunk.type === 'text-delta' && chunk.text === 'answer'), fixture.format)
      assert.equal(chunks.at(-1)?.reason?.kind, 'stop', fixture.format)
    }
    assert.equal(requests.length, 3, fixture.format)
    const [plain, smaller, larger] = requests
    for (const { path, body } of requests) {
      assert.equal(path, fixture.path)
      if (fixture.format === 'openai') {
        assert.deepEqual(body.messages, [
          { role: 'system', content: [{ type: 'text', text: 'one-shot system' }] },
          ...history,
        ])
      } else if (fixture.format === 'anthropic') {
        assert.equal(body.system, 'one-shot system\nhistory system')
        assert.deepEqual(body.messages, [history[1]])
      } else {
        assert.equal(body.system_prompt, 'one-shot system\nhistory system')
        assert.deepEqual(body.input, [{ type: 'text', content: 'question' }])
      }
    }
    assert.equal(plain.body[fixture.limitField], 321)
    assert.equal(smaller.body[fixture.limitField], 17)
    assert.equal(larger.body[fixture.limitField], 321)
    assert.equal(plain.body.temperature, 0.375, 'keep the configured temperature if caller omitted it')
    assert.equal(smaller.body.temperature, 0)
    assert.equal(larger.body.temperature, 0.125)
    for (const { body } of requests) {
      assert.equal(body.top_p, 0.81, 'keep the existing configured top_p')
      assert.equal('stop' in body, false)
      assert.equal('stop_sequences' in body, false)
    }
    const rejected = await stream({ maxTokens: 0 })
    assert.equal(rejected.length, 1)
    assert.equal(rejected[0].type, 'finish')
    assert.equal(rejected[0].reason?.kind, 'error')
    assert.equal(rejected[0].reason?.failure?.code, 'INVALID_REQUEST')
    assert.equal(requests.length, 3, 'invalid cap must not dispatch')

    const stop = ['  first stop  ', '\nsecond stop']
    const withStop = await stream({ stop })
    if (fixture.stopField === undefined) {
      assert.equal(withStop.length, 1)
      assert.equal(withStop[0].type, 'finish')
      assert.equal(withStop[0].reason?.kind, 'error')
      assert.equal(withStop[0].reason?.failure?.code, 'UNSUPPORTED_OPTION')
      assert.equal(requests.length, 3, 'native LM Studio stop must fail before dispatch')
    } else {
      assert.equal(withStop.at(-1)?.reason?.kind, 'stop')
      assert.equal(requests.length, 4)
      assert.deepEqual(requests[3].body[fixture.stopField], stop)
      assert.equal(fixture.stopField === 'stop' ? 'stop_sequences' in requests[3].body : 'stop' in requests[3].body, false)
    }
  }
})

test('LM Studio native Host wrapper rejects role loss and preserves adjacent user-image parts', async () => {
  const harness = makeHarness({
    downscale: false,
    localLmStudio: { enabled: true, model: 'fixture', format: 'lmstudio', baseURL: 'http://127.0.0.1:9/v1' },
  })
  const requests = []
  const providerTransport = {
    async fetch(url, options) {
      requests.push({ path: new URL(url).pathname, body: JSON.parse(options.body) })
      return Response.json({ output: [{ type: 'message', content: 'fixture answer' }] })
    },
  }
  const core = { ...makeCore(), callLocalBackend, localProvidersOf }
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core, { providerTransport })
  installSettingsLikeCore(stabilized)
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { assert.fail('the local wrapper must handle this route itself') },
  })
  const adapter = harness.adapters.get('vision-http')
  const run = async (messages) => {
    const chunks = []
    for await (const chunk of adapter.stream({
      provider: 'vision-http', model: 'local-lmstudio/fixture',
      system: 'one-shot system', messages,
    })) chunks.push(chunk)
    return chunks
  }
  const text = (role, value) => ({ role, content: [{ type: 'text', text: value }] })
  const image = { role: 'user', content: [
    { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } },
  ] }
  for (const role of ['assistant', 'tool', 'developer', 'system']) {
    const chunks = await run([image, text(role, 'later history')])
    assert.equal(chunks.length, 1, role)
    assert.equal(chunks[0].type, 'finish', role)
    assert.equal(chunks[0].reason?.kind, 'error', role)
    assert.equal(chunks[0].reason?.failure?.code, 'UNSUPPORTED_CONTENT', role)
    assert.equal(harness.attachmentReads(), 0, role)
    assert.equal(requests.length, 0, role)
  }
  const accepted = await run([
    text('system', 'leading Host system'), text('user', 'user text before'), image, text('user', 'user text after'),
  ])
  assert.deepEqual(accepted.at(-1), { type: 'finish', reason: { kind: 'stop' } })
  assert.equal(harness.attachmentReads(), 1)
  assert.equal(requests.length, 1)
  const [{ path, body }] = requests
  assert.equal(path, '/api/v1/chat')
  assert.equal(body.model, 'fixture')
  assert.equal(body.store, false)
  assert.equal(body.previous_response_id, undefined)
  assert.equal(body.system_prompt, 'one-shot system\nleading Host system')
  assert.deepEqual(body.input, [
    { type: 'text', content: 'user text before' },
    { type: 'image', data_url: 'data:image/png;base64,cG5n' },
    { type: 'text', content: 'user text after' },
  ])
})

test('local direct vision-http declines actual tool frames before the serializer or transport', async () => {
  const image = { role: 'user', content: [
    { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } },
  ] }
  const history = [
    { role: 'assistant', content: [{ type: 'tool-call', id: 'fixture-call', name: 'fixture', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'fixture-call', content: [{ type: 'text', text: 'fixture result' }] },
  ]
  for (const format of ['openai', 'anthropic']) {
    const harness = makeHarness({ localLmStudio: { enabled: true, model: 'fixture', format } })
    const core = makeCore()
    const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
    installSettingsLikeCore(stabilized)
    stabilized.llm.registerAdapter(['vision-http'], {
      async *stream() { assert.fail('the local wrapper owns this route') },
    })
    const run = (messages) => Array.fromAsync(harness.adapters.get('vision-http').stream({
      provider: 'vision-http', model: 'local-lmstudio/fixture', tools: [], messages,
    }))
    const rejected = await run([image, ...history])
    assert.deepEqual(rejected.map(chunk => chunk.type), ['finish'], format)
    assert.equal(rejected[0].reason.failure.code, 'UNSUPPORTED_CONTENT', format)
    assert.equal(harness.attachmentReads(), 0, format)
    assert.equal(core.calls.length, 0, format)
    assert.equal((await run([image])).at(-1).reason.kind, 'stop', format)
    assert.equal(harness.attachmentReads(), 1, format)
    assert.equal(core.calls.length, 1, format)
  }
})

test('local LM Studio native Host outcome is guarded without changing private strings', async () => {
  const base = { enabled: true, model: 'fixture', format: 'lmstudio', baseURL: 'http://127.0.0.1:9/v1' }
  const harness = makeHarness({ localLmStudio: base, downscale: false })
  const requests = []
  let fixture
  const providerTransport = {
    async fetch(url, options) {
      requests.push({ path: new URL(url).pathname, body: options.body })
      return new Response(fixture.body, { headers: { 'content-type': 'application/json' } })
    },
  }
  const core = { ...makeCore(), callLocalBackend, localProvidersOf }
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core, { providerTransport })
  installSettingsLikeCore(stabilized)
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { assert.fail('the local wrapper must handle this route itself') },
  })
  const adapter = harness.adapters.get('vision-http')
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }]
  for (fixture of lmStudioNativeOutcomeCases) {
    const chunks = []
    for await (const chunk of adapter.stream({
      provider: 'vision-http', model: 'local-lmstudio/fixture', maxTokens: 17, messages,
    })) chunks.push(chunk)
    assert.equal(chunks.at(-1)?.type, 'finish', fixture.name)
    assert.equal(chunks.at(-1)?.reason?.kind, fixture.expected.kind, fixture.name)
    assert.equal(chunks.at(-1)?.reason?.failure?.code, fixture.expected.code, fixture.name)
    assert.equal(chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join(''),
      fixture.expected.text ?? '', fixture.name)
    assert.ok(!chunks.some((chunk) => chunk.type === 'usage'), fixture.name)
  }
  assert.equal(requests.length, lmStudioNativeOutcomeCases.length)
  const privateProvider = localProvidersOf({ localLmStudio: base })[0]
  const legacy = () => callLocalBackend(privateProvider, messages, { maxTokens: 17, providerTransport })
  fixture = lmStudioNativeOutcomeCases[0]
  assert.equal(await legacy(), fixture.expected.text)
  assert.deepEqual(requests.at(-1), requests[0], 'Host observation never changes request bytes')
  fixture = lmStudioNativeOutcomeCases.find(({ name }) => name === 'empty output')
  assert.equal(await legacy(), '', 'legacy empty string is unchanged')
  fixture = lmStudioNativeOutcomeCases.find(({ name }) => name === 'reasoning only at cap')
  await assert.rejects(legacy(), { code: 'VISION_EMPTY_RESPONSE' })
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

function localImageFixture() {
  const harness = makeHarness({
    localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl' },
  })
  const core = makeCore()
  const { ctx: stabilized } = installLocalVisionStabilizer(harness.ctx, {}, core)
  installSettingsLikeCore(stabilized)
  stabilized.llm.registerAdapter(['vision-http'], {
    async *stream() { throw new Error('unexpected delegation') },
  })
  const image = { type: 'image', attachment: { attachmentId: 'retained', mediaType: 'image/png' } }
  const prompt = { type: 'text', text: 'describe' }
  const collect = (content, signal) => Array.fromAsync(harness.adapters.get('vision-http').stream({
    provider: 'vision-http',
    model: 'local-ollama/vl',
    messages: [{ role: 'user', content }],
    signal,
  }))
  return { harness, core, image, prompt, collect }
}

test('local vision fails closed on retained image delivery failures', async (t) => {
  for (const [label, attachmentService] of [
    ['unmounted service', () => undefined],
    ['throwing lookup', () => { throw new Error('private service path') }],
    ['throwing read', () => ({ async readImage() { throw new Error('private image path') } })],
    ['empty bytes', () => ({ async readImage() { return { data: Buffer.alloc(0) } } })],
  ]) {
    await t.test(label, async () => {
      const { harness, core, image, prompt, collect } = localImageFixture()
      const get = harness.ctx.get
      harness.ctx.get = (name) => name === 'attachments' ? attachmentService() : get(name)
      const warnings = []
      harness.ctx.logger.warn = (...args) => warnings.push(args)
      const chunks = await collect([image, prompt])
      assert.deepEqual(chunks, [{
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            code: 'VISION_IMAGE_DELIVERY_UNAVAILABLE',
            message: 'vision-http: retained image could not be delivered to the model',
          },
        },
      }])
      assert.equal(core.calls.length, 0, 'a retained image failure must prevent backend dispatch')
      assert.doesNotMatch(JSON.stringify(warnings), /private /)
    })
  }
})

test('local vision attachment service is optional for text and offload, and can mount later', async () => {
  const { harness, core, image, prompt, collect } = localImageFixture()
  const get = harness.ctx.get
  let service
  let lookups = 0
  harness.ctx.get = (name) => {
    if (name !== 'attachments') return get(name)
    lookups += 1
    return service
  }

  assert.equal((await collect([prompt])).at(-1)?.reason.kind, 'stop')
  assert.equal((await collect([{ ...image, offloaded: true }, prompt])).at(-1)?.reason.kind, 'stop')
  assert.equal(lookups, 0, 'neither text nor offloaded images need the service')
  assert.match(core.calls[1].messages[0].content[0].text, /image omitted to fit request image limits/)
  assert.equal((await collect([image, prompt])).at(-1)?.reason.failure.code, 'VISION_IMAGE_DELIVERY_UNAVAILABLE')
  assert.equal(core.calls.length, 2)

  const { signal } = new AbortController()
  const reads = []
  service = { async readImage(ref, readSignal) {
    reads.push({ ref, readSignal })
    return { data: Buffer.from('png') }
  } }
  assert.equal((await collect([image, prompt], signal)).at(-1)?.reason.kind, 'stop')
  assert.equal(lookups, 2, 'the later request reads the newly mounted service')
  assert.deepEqual(reads, [{ ref: image.attachment, readSignal: signal }])
  assert.equal(core.calls.length, 3)
  assert.equal(core.calls[2].options.signal, signal)
  assert.equal(core.calls[2].messages[0].content[0].type, 'image_url')
})

test('local vision does not dispatch if an attachment read returns after cancellation', { timeout: 5000 }, async () => {
  const { harness, core, image, prompt, collect } = localImageFixture()
  const get = harness.ctx.get
  const started = Promise.withResolvers()
  const stored = Promise.withResolvers()
  const controller = new AbortController()
  const reads = []
  harness.ctx.get = (name) => name === 'attachments' ? {
    readImage(ref, signal) {
      reads.push({ ref, signal })
      started.resolve()
      return stored.promise
    },
  } : get(name)
  const chunks = collect([image, prompt], controller.signal)
  await started.promise
  controller.abort()
  stored.resolve({ data: Buffer.from('png') })
  const aborted = [{ type: 'finish', reason: { kind: 'aborted' } }]
  assert.deepEqual(await chunks, aborted)
  assert.deepEqual(await collect([image, prompt], controller.signal), aborted)
  assert.deepEqual(reads, [{ ref: image.attachment, signal: controller.signal }])
  assert.equal(core.calls.length, 0)
})

test('public HTTP image projection cancels queued resize before transport', { timeout: 5000 }, async (t) => {
  for (const path of ['Core serializer', 'local registered wrapper']) {
    await t.test(path, async () => {
      const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 1 })
      const controller = new AbortController()
      const release = await governor.acquire(40)
      const queued = Promise.withResolvers()
      const { core, image, prompt, collect } = localImageFixture()
      let resized = 0
      const seenSignals = []
      core.downscaleImage = (bytes, _cap, options) => {
        seenSignals.push(options?.signal)
        const pending = governor.withBudget(40, options, () => {
          resized += 1
          return bytes
        })
        queued.resolve()
        return pending
      }
      const run = async (signal) => {
        if (path === 'local registered wrapper') return collect([image, prompt], signal)
        return serializeVisionHttpMessages({
          options: { messages: [{ role: 'user', content: [image, prompt] }], signal },
          getAttachments: () => ({ readImage: async () => ({ data: Buffer.from('png') }) }),
          throwIfVisionTaskAborted: (currentSignal) => currentSignal.throwIfAborted(),
          downscaleEnabled: () => true,
          downscaleImage: core.downscaleImage,
          downscaleMaxPixels: () => 4_000_000,
          toOpenAIContent: core.toOpenAIContent,
        })
      }
      const attempt = run(controller.signal)
      const observed = attempt.then((value) => value, (error) => error)
      try {
        await queued.promise
        assert.equal(governor.stats().queued, 1)
        assert.deepEqual(seenSignals, [controller.signal])
        controller.abort()
        if (path === 'local registered wrapper') {
          assert.deepEqual(await observed, [{ type: 'finish', reason: { kind: 'aborted' } }])
        } else {
          assert.equal(await observed, controller.signal.reason)
        }
        assert.equal(governor.stats().queued, 0)
        assert.equal(governor.stats().activeCount, 1, 'unrelated reservation stays held')
        assert.equal(resized, 0)
        assert.equal(core.calls.length, 0)
      } finally {
        controller.abort()
        release()
        await observed
      }
      const healthySignal = new AbortController().signal
      const healthy = await run(healthySignal)
      assert.deepEqual(seenSignals, [controller.signal, healthySignal])
      assert.equal(resized, 1)
      assert.equal(governor.stats().activeCount, 0)
      if (path === 'local registered wrapper') {
        assert.equal(healthy.at(-1)?.reason.kind, 'stop')
        assert.equal(core.calls.length, 1)
        assert.equal(core.calls[0].messages[0].content[0].type, 'image_url')
      } else {
        assert.equal(healthy[0].content[0].type, 'image_url')
      }
    })
  }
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

test('local OpenAI wrapper forwards provider completion without changing private local text callers', async () => {
  const { callLocalBackend } = await import('../lib/core-primitives.js')
  const harness = makeHarness({ localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl' } })
  const core = { ...makeCore(), callLocalBackend }
  let content = 'partial'
  let requests = 0
  const providerTransport = { async fetch(url) {
    requests += 1
    assert.equal(url, 'http://ollama/v1/chat/completions')
    return Response.json({
      choices: [{ message: { content }, finish_reason: 'length' }],
      usage: { prompt_tokens: 11, completion_tokens: 7, prompt_cache_hit_tokens: 3 },
    })
  } }
  const { ctx } = installLocalVisionStabilizer(harness.ctx, {}, core, { providerTransport })
  installSettingsLikeCore(ctx)
  ctx.llm.registerAdapter(['vision-http'], { async *stream() { throw new Error('unexpected delegation') } })
  const chunks = await Array.fromAsync(harness.adapters.get('vision-http').stream({
    provider: 'vision-http', model: 'local-ollama/vl',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'describe' }] }],
  }))
  assert.equal(requests, 1)
  assert.equal(chunks[1].text, 'partial')
  assert.deepEqual(chunks.slice(-2), [
    { type: 'usage', usage: { inputTokens: 8, outputTokens: 7, totalTokens: 18, cacheReadTokens: 3 } },
    { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
  assert.equal(chunks.filter((chunk) => chunk.type === 'finish' || chunk.type === 'usage').length, 2)

  content = ''
  const provider = { name: 'local-ollama', baseURL: 'http://ollama/v1', model: 'vl', apiKeyEnv: '' }
  await assert.rejects(callLocalBackend(provider, [], { providerTransport }),
    (error) => error?.code === 'VISION_EMPTY_RESPONSE')
  assert.equal(requests, 2)
})

test('local Messages wrapper forwards the Anthropic-compatible outcome to the Host stream', async () => {
  const { callLocalBackend } = await import('../lib/core-primitives.js')
  const config = { localOllama: { enabled: true, baseURL: 'http://ollama/v1', model: 'vl', format: 'anthropic' } }
  const harness = makeHarness(config)
  const core = { ...makeCore(), callLocalBackend }
  let requests = 0
  const providerTransport = { async fetch(url) {
    requests++
    assert.equal(url, 'http://ollama/v1/messages')
    return Response.json({
      stop_reason: 'max_tokens',
      content: [{ type: 'text', text: 'partial' }],
      usage: { input_tokens: 4, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 1 },
    })
  } }
  const { ctx } = installLocalVisionStabilizer(harness.ctx, {}, core, { providerTransport })
  installSettingsLikeCore(ctx)
  ctx.llm.registerAdapter(['vision-http'], { async *stream() { throw new Error('unexpected delegation') } })
  const chunks = await Array.fromAsync(harness.adapters.get('vision-http').stream({
    provider: 'vision-http', model: 'local-ollama/vl',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'describe' }] }],
  }))
  assert.equal(requests, 1)
  assert.equal(chunks[1].text, 'partial')
  assert.deepEqual(chunks.map((chunk) => chunk.type), ['block-start', 'text-delta', 'block-end', 'usage', 'finish'])
  assert.deepEqual(chunks.slice(-2), [
    { type: 'usage', usage: { inputTokens: 4, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 1, totalTokens: 13 } },
    { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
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
