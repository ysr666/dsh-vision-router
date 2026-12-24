import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {
  bindOllamaResidencyRenewal, renewOllamaResidency, visionHttpCompletionFinish,
} from '../lib/vision-http-completion-boundary.js'
import {
  OLLAMA_WARMUP_KEEP_ALIVE,
  createOllamaWarmupManager,
  installOllamaColdStartGuard,
  localOllamaIsPrimary,
  ollamaNativeApiUrl,
} from '../lib/ollama-cold-start.js'
import { VISION_ROUTER_ADAPTER_OWNER } from '../lib/adapter-ownership.js'

async function startOllamaFake({ warmDelayMs = 0 } = {}) {
  const requests = []
  const server = createServer(async (req, res) => {
    if (req.url === '/api/ps' && req.method === 'GET') {
      requests.push({ path: req.url, method: req.method })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ models: [] }))
      return
    }
    if (req.url === '/api/generate' && req.method === 'POST') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      requests.push({ path: req.url, method: req.method, body })
      if (warmDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, warmDelayMs))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ done: true, response: '' }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseURL: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

test('native Ollama URL keeps a reverse-proxy prefix while replacing /v1', () => {
  assert.equal(
    ollamaNativeApiUrl('http://127.0.0.1:11434/v1', 'generate').href,
    'http://127.0.0.1:11434/api/generate',
  )
  assert.equal(
    ollamaNativeApiUrl('https://example.test/ollama/v1/', 'ps').href,
    'https://example.test/ollama/api/ps',
  )
})

test('warmup coalesces concurrent cold loads and uses Ollama documented preload + keep_alive', async () => {
  const fake = await startOllamaFake({ warmDelayMs: 40 })
  const manager = createOllamaWarmupManager()
  try {
    const provider = { name: 'local-ollama', baseURL: fake.baseURL, model: 'qwen2.5vl' }
    const [a, b] = await Promise.all([
      manager.ensure(provider, { reason: 'one' }),
      manager.ensure(provider, { reason: 'two' }),
    ])
    assert.equal(a.ok, true)
    assert.equal(b.ok, true)
    assert.equal(fake.requests.filter((request) => request.path === '/api/ps').length, 1)
    const generate = fake.requests.filter((request) => request.path === '/api/generate')
    assert.equal(generate.length, 1)
    assert.deepEqual(generate[0].body, {
      model: 'qwen2.5vl',
      prompt: '',
      stream: false,
      keep_alive: OLLAMA_WARMUP_KEEP_ALIVE,
    })
  } finally {
    manager.dispose()
    await fake.close()
  }
})

test('automatic warmup is loopback-only and never turns a configured remote URL into a new side effect', async () => {
  let calls = 0
  const manager = createOllamaWarmupManager({
    fetchImpl: async () => {
      calls += 1
      throw new Error('must not be called')
    },
  })
  try {
    const result = await manager.ensure({
      name: 'local-ollama',
      baseURL: 'https://ollama.example/v1',
      model: 'vl',
    })
    assert.equal(result.ok, false)
    assert.equal(result.skipped, true)
    assert.equal(result.reason, 'non-loopback')
    assert.equal(calls, 0)
  } finally {
    manager.dispose()
  }
})

test('a dead Ollama is bounded by the short reachability probe, not the long model-load timeout', async () => {
  const manager = createOllamaWarmupManager({
    probeTimeoutMs: 20,
    warmupTimeoutMs: 1000,
    fetchImpl: async (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
      }),
  })
  const startedAt = Date.now()
  try {
    const result = await manager.ensure({
      name: 'local-ollama',
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'vl',
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'probe-failed')
    assert.ok(Date.now() - startedAt < 300, 'dead service should fail at the probe boundary')
  } finally {
    manager.dispose()
  }
})

test('routing order identifies when local Ollama is the first real backend', () => {
  assert.equal(
    localOllamaIsPrimary({ providers: [{ provider: 'vision-http', model: 'ovh/qwen' }] }),
    true,
  )
  assert.equal(
    localOllamaIsPrimary({
      providers: [
        { provider: 'vision-http', model: 'ovh/qwen' },
        { provider: 'zhipu-glm', model: 'glm-4.6v-flash' },
      ],
    }),
    false,
  )
})

function makeGuardHarness(settings) {
  const handlers = new Map()
  const adapters = new Map()
  const scope = {
    get: () => settings,
    watch() { return () => {} },
  }
  const settingsCtx = { settings: { register: () => scope }, effect() {} }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    llm: {
      registerAdapter(providers, adapter) {
        for (const provider of providers) adapters.set(provider, adapter)
        return () => {}
      },
    },
    on(event, handler) {
      handlers.set(event, handler)
      return () => handlers.delete(event)
    },
    inject(deps, callback) {
      if (deps.includes('settings')) callback(settingsCtx)
    },
    effect() {},
  }
  const core = {
    localOllamaProvidersOf(config) {
      if (config.localOllama?.enabled !== true) return []
      return [{
        name: 'local-ollama',
        baseURL: config.localOllama.baseURL || 'http://127.0.0.1:11434/v1',
        model: config.localOllama.model || 'qwen2.5vl',
      }]
    },
    blocksHaveImage(content) {
      return Array.isArray(content) && content.some((block) => block?.type === 'image')
    },
  }
  return { ctx, core, handlers, adapters, settingsCtx }
}

test('autoWarmup opt-out gates all speculative paths, not inference or post-success renewal', async () => {
  const settings = { localOllama: { enabled: true, autoWarmup: false }, providers: [] }
  const harness = makeGuardHarness(settings)
  let notify
  let realStreams = 0
  const admission = []
  const manager = {
    ensure(_provider, { reason }) { admission.push(reason); return Promise.resolve({ ok: true }) },
    background(_provider, { reason }) { admission.push(reason) },
    dispose() {},
  }
  harness.settingsCtx.settings.register = () => ({
    get: () => settings,
    watch(callback) { notify = callback; return () => {} },
  })
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.inject(['settings'], ({ settings: service }) => service.register('vision-router', {}))
  notify()
  const image = { messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] }] }
  guarded.on('agent/pre-step', async () => 'next')
  const step = harness.handlers.get('agent/pre-step')
  assert.equal(await step(image), 'next')
  settings.providers = [{ provider: 'other', model: 'vision' }]
  assert.equal(await step(image), 'next')
  assert.deepEqual(admission, [], 'no manager admission, including no ps probes or preload wait')

  guarded.llm.registerAdapter(['vision-http'], {
    async *stream() {
      realStreams++
      yield visionHttpCompletionFinish({ text: 'fixture', reason: { kind: 'stop' } },
        harness.core.localOllamaProvidersOf(settings)[0])
    },
  })
  const chunks = await Array.fromAsync(harness.adapters.get('vision-http').stream({ model: 'local-ollama/qwen2.5vl' }))
  assert.equal(realStreams, 1)
  assert.equal(chunks[0].reason.kind, 'stop')
  assert.deepEqual(admission, ['post-success-renewal'])

  settings.localOllama.autoWarmup = true
  notify()
  await step(image)
  settings.localOllama.autoWarmup = false
  notify()
  await step(image)
  assert.deepEqual(admission, ['post-success-renewal', 'settings-changed', 'image-pre-step-fallback'])
})

test('omitted or explicitly enabled autoWarmup preserves default startup and live Settings behavior', async () => {
  for (const option of [{}, { autoWarmup: true }]) {
    const base = { localOllama: { enabled: true, model: 'base', ...option } }
    let current = { localOllama: { enabled: true, model: 'saved', ...option } }
    let notify
    const harness = makeGuardHarness(base)
    harness.settingsCtx.settings.register = () => ({
      get: () => current,
      watch(callback) { notify = callback; return () => {} },
    })
    const calls = []
    const record = (provider, { reason }) => { calls.push([reason, provider.model]) }
    const guarded = installOllamaColdStartGuard(harness.ctx, base, harness.core, {
      manager: { ensure: record, background: record, dispose() {} },
    })
    guarded.inject(['settings'], ({ settings }) => settings.register('vision-router', {}))
    guarded.on('agent/pre-step', () => 'next')
    const step = harness.handlers.get('agent/pre-step')
    const image = { messages: [{ content: [{ type: 'image', attachment: { attachmentId: 'fixture' } }] }] }
    notify()
    await step(image)
    current = { localOllama: { enabled: true, model: 'new', autoWarmup: false } }
    notify()
    await step(image)
    assert.deepEqual(calls, [
      ['plugin-start', 'base'], ['settings-ready', 'saved'],
      ['settings-changed', 'saved'], ['image-pre-step-primary', 'saved'],
    ])
  }
})

test('primary local Ollama cold load finishes in pre-step before the vision task starts', async () => {
  const settings = {
    localOllama: { enabled: true, model: 'qwen2.5vl' },
    providers: [{ provider: 'vision-http', model: 'ovh/qwen' }],
  }
  const harness = makeGuardHarness(settings)
  let releaseWarmup
  let handlerCalled = false
  const calls = []
  const manager = {
    ensure(provider, options) {
      calls.push(['ensure', provider.model, options.reason])
      return new Promise((resolve) => { releaseWarmup = () => resolve({ ok: true }) })
    },
    background(provider, options) { calls.push(['background', provider.model, options.reason]) },
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.on('agent/pre-step', async () => { handlerCalled = true; return { kind: 'pass' } })

  const pending = harness.handlers.get('agent/pre-step')({
    messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] }],
  })
  await Promise.resolve()
  assert.equal(handlerCalled, false, 'core pre-step must not start while the primary local model is cold')
  assert.ok(calls.some((call) => call[0] === 'ensure' && call[2] === 'image-pre-step-primary'))
  releaseWarmup()
  await pending
  assert.equal(handlerCalled, true)
})

test('primary Ollama pre-step cancellation detaches one waiter without aborting a shared load', async () => {
  const settings = { localOllama: { enabled: true, model: 'fixture' } }
  const harness = makeGuardHarness(settings)
  const shared = Promise.withResolvers()
  const ensureOptions = []
  const manager = {
    ensure(_provider, options) {
      ensureOptions.push(options)
      return shared.promise
    },
    background() {},
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  const handled = []
  guarded.on('agent/pre-step', (payload, next) => {
    handled.push([payload, next])
    return next()
  })
  const controller = new AbortController()
  const other = new AbortController()
  const messages = [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'fixture' } }] }]
  const cancelled = { messages, signal: controller.signal }
  const survivor = { messages, signal: other.signal }
  const next = () => Promise.resolve({ kind: 'pass' })
  const hook = harness.handlers.get('agent/pre-step')
  const first = hook(cancelled, next)
  let survivorSettled = false
  const second = hook(survivor, next).then(result => { survivorSettled = true; return result })

  const cause = new Error('fixture cancel')
  controller.abort(cause)
  await assert.rejects(first, error => error === cause)
  assert.equal(survivorSettled, false)
  assert.equal(other.signal.aborted, false)
  assert.deepEqual(handled, [])
  assert.deepEqual(ensureOptions, [
    { reason: 'image-pre-step-primary' }, { reason: 'image-pre-step-primary' },
  ], 'neither turn signal may be given to the shared preload manager')
  await assert.rejects(hook(cancelled, next), error => error === cause)
  assert.equal(ensureOptions.length, 2, 'a pre-cancelled waiter starts no new load')

  shared.resolve({ ok: true })
  assert.deepEqual(await second, { kind: 'pass' })
  assert.deepEqual(handled, [[survivor, next]], 'Host callback receives the unchanged second argument')
})

test('primary Ollama pre-step handles cancellation just after its preload wait settles', async () => {
  const settings = { localOllama: { enabled: true, model: 'fixture' } }
  const harness = makeGuardHarness(settings)
  const ready = Promise.withResolvers()
  const manager = { ensure: () => ready.promise, background() {}, dispose() {} }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.on('agent/pre-step', () => assert.fail('a cancelled turn must not call the next handler'))
  const controller = new AbortController()
  const cause = new Error('fixture cancel')
  const pending = harness.handlers.get('agent/pre-step')({
    signal: controller.signal,
    messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'fixture' } }] }],
  }, () => Promise.resolve({ kind: 'pass' }))
  ready.resolve({ ok: true })
  queueMicrotask(() => controller.abort(cause))
  await assert.rejects(pending, error => error === cause)
})

test('only a captured independent Host selection with routing and vision tools off skips the primary wait', async () => {
  const foreign = { provider: 'fixture-native', model: 'fixture-picture' }
  const plan = async (selection, flags, registration, modern = true, alreadyCancelled = false) => {
    const settings = { ...flags, localOllama: { enabled: true, model: 'fixture' } }
    const harness = makeGuardHarness(settings)
    let registryLookups = 0
    harness.ctx.llm.registration = id => {
      registryLookups++
      assert.equal(id, foreign.provider)
      if (!registration) throw new Error('model route unavailable')
      return registration
    }
    const calls = []
    const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, {
      manager: {
        ensure(_provider, options) { calls.push(options.reason); return Promise.resolve({ ok: true }) },
        background(_provider, options) { calls.push(options.reason) },
        dispose() {},
      },
    })
    guarded.on('agent/pre-step', (_payload, next) => {
      calls.push('continued')
      return next()
    })
    calls.length = 0 // independent composition warmup
    const agent = modern ? { model: { current() { assert.fail('use the frozen payload selection') } } } : {}
    const controller = new AbortController()
    if (alreadyCancelled) controller.abort()
    const pending = harness.handlers.get('agent/pre-step')({
      agent, modelSelection: selection, signal: controller.signal,
      messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'fixture' } }] }],
    }, () => ({ kind: 'pass' }))
    if (alreadyCancelled) await assert.rejects(pending, { name: 'AbortError' })
    else assert.deepEqual(await pending, { kind: 'pass' })
    return { calls, registryLookups }
  }
  const off = { routing: false, tool: false }
  const registered = { provider: { id: foreign.provider }, adapter: { async *stream() {} } }
  assert.deepEqual(await plan(foreign, off, registered), {
    calls: ['image-pre-step-fallback', 'continued'], registryLookups: 1,
  })
  assert.deepEqual(await plan(foreign, off, registered, true, true), { calls: [], registryLookups: 0 })
  for (const [selection, flags, registration, modern, registryLookups] of [
    [{ provider: 'vision-http', model: 'local-ollama/fixture' }, off, registered, true, 0],
    [undefined, off, registered, true, 0],
    [foreign, off, registered, false, 0],
    [foreign, off, undefined, true, 1],
    [foreign, off, { ...registered, provider: { id: 'different' } }, true, 1],
    [foreign, off, { ...registered, adapter: { ...registered.adapter, [VISION_ROUTER_ADAPTER_OWNER]: {} } }, true, 1],
    [foreign, { routing: true, tool: false }, registered, true, 0],
    [foreign, { routing: false, tool: true }, registered, true, 0],
    [foreign, { routing: false }, registered, true, 0],
  ]) {
    assert.deepEqual(await plan(selection, flags, registration, modern), {
      calls: ['image-pre-step-primary', 'continued'], registryLookups,
    })
  }
})

test('a native visual provider stays latency-primary while Ollama warms only in background', async () => {
  const settings = {
    localOllama: { enabled: true, model: 'qwen2.5vl' },
    providers: [{ provider: 'zhipu-glm', model: 'glm-4.6v-flash' }],
  }
  const harness = makeGuardHarness(settings)
  let handlerCalled = false
  const calls = []
  const manager = {
    ensure() { throw new Error('must not block on fallback Ollama') },
    background(provider, options) { calls.push([provider.model, options.reason]) },
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.on('agent/pre-step', async () => { handlerCalled = true; return { kind: 'pass' } })
  await harness.handlers.get('agent/pre-step')({
    messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] }],
  })
  assert.equal(handlerCalled, true)
  assert.ok(calls.some((call) => call[1] === 'image-pre-step-fallback'))
})

test('text-only and offloaded-only turns never trigger Ollama warmup', async () => {
  const settings = {
    localOllama: { enabled: true, model: 'qwen2.5vl' },
    providers: [{ provider: 'vision-http', model: 'ovh/qwen' }],
  }
  const harness = makeGuardHarness(settings)
  const calls = []
  const manager = {
    ensure() { calls.push('ensure'); return Promise.resolve({ ok: true }) },
    background(_provider, options) { calls.push(options.reason) },
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.on('agent/pre-step', async () => ({ kind: 'pass' }))
  calls.length = 0 // ignore plugin-start background preload
  await harness.handlers.get('agent/pre-step')({
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  })
  assert.deepEqual(calls, [])
  await harness.handlers.get('agent/pre-step')({
    messages: [{
      role: 'user',
      content: [{
        type: 'image',
        offloaded: true,
        attachment: { attachmentId: 'sha256:old-local' },
      }],
    }],
  })
  assert.deepEqual(calls, [])
})

test('successful local Ollama adapter calls renew residency without delaying the response', async () => {
  const settings = { localOllama: { enabled: true, model: 'qwen2.5vl' } }
  const harness = makeGuardHarness(settings)
  const calls = []
  const manager = {
    ensure() { return Promise.resolve({ ok: true }) },
    background(_provider, options) { calls.push(options.reason) },
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.llm.registerAdapter(['vision-http'], {
    async *stream() {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield visionHttpCompletionFinish({ text: 'fixture', reason: { kind: 'stop' } },
        harness.core.localOllamaProvidersOf(settings)[0])
    },
  })
  calls.length = 0
  const chunks = []
  for await (const chunk of harness.adapters.get('vision-http').stream({ model: 'local-ollama/qwen2.5vl' })) {
    chunks.push(chunk)
  }
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
  assert.deepEqual(calls, ['post-success-renewal'])
})


test('the owned local Ollama completion can renew at most once, not for a copied or changed finish', () => {
  const provider = { name: 'local-ollama', model: 'fixture' }
  const completion = { text: 'visible', reason: { kind: 'stop' } }
  const frame = visionHttpCompletionFinish(completion, provider)
  const kept = []
  assert.equal(bindOllamaResidencyRenewal({ ...frame }, value => kept.push(value)), false)
  assert.equal(bindOllamaResidencyRenewal(frame, value => kept.push(value)), true)
  renewOllamaResidency(frame, 'local-ollama/different')
  assert.deepEqual(kept, [], 'the exact frame is not authority for a different selected model')
  renewOllamaResidency(frame, 'local-ollama/fixture')
  renewOllamaResidency(frame, 'local-ollama/fixture')
  assert.deepEqual(kept, [provider])

  const changed = visionHttpCompletionFinish(completion, provider)
  assert.equal(bindOllamaResidencyRenewal(changed, value => kept.push(value)), true)
  changed.reason = { kind: 'max-tokens' }
  renewOllamaResidency(changed, 'local-ollama/fixture')
  assert.deepEqual(kept, [provider])
  for (const value of [
    visionHttpCompletionFinish(completion),
    visionHttpCompletionFinish(completion, { ...provider, format: 'foreign' }),
    visionHttpCompletionFinish({ ...completion, text: '' }, provider),
  ]) {
    assert.equal(bindOllamaResidencyRenewal(value, () => assert.fail('unowned terminal')), false)
  }
})

test('Ollama does not renew an old completion for a changed Settings endpoint', async () => {
  const settings = { localOllama: { enabled: true, model: 'fixture' } }
  const harness = makeGuardHarness(settings)
  const calls = []
  const manager = {
    background(provider, options) { calls.push([provider, options]) },
    dispose() {},
  }
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  guarded.inject(['settings'], (child) => child.settings.register('vision-router', {}))
  guarded.llm.registerAdapter(['vision-http'], {
    async *stream() {
      yield visionHttpCompletionFinish({ text: 'fixture', reason: { kind: 'stop' } },
        harness.core.localOllamaProvidersOf(settings)[0])
    },
  })
  calls.length = 0
  const stream = () => harness.adapters.get('vision-http').stream({ model: 'local-ollama/fixture' })
  const iterator = stream()
  assert.equal((await iterator.next()).value.reason.kind, 'stop')
  settings.localOllama.baseURL = 'http://127.0.0.1:13000/v1'
  assert.equal((await iterator.next()).done, true)
  assert.deepEqual(calls, [], 'an old completion must not renew the new or old endpoint')

  await Array.fromAsync(stream())
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0].baseURL, settings.localOllama.baseURL)
  assert.deepEqual(calls[0][1], { reason: 'post-success-renewal', forceKeepAlive: true })
})

test('private admitted Ollama observer renews only an unchanged Settings endpoint', async () => {
  const settings = { localOllama: { enabled: true, model: 'fixture', autoWarmup: false } }
  const harness = makeGuardHarness(settings)
  const renewals = []
  let observe
  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, {
    manager: {
      background(provider, options) { renewals.push([provider.baseURL, options]) },
      dispose() {},
    },
    offerOwnedOllamaObserver(observer) { observe = observer },
  })
  guarded.inject(['settings'], (child) => child.settings.register('vision-router', {}))
  assert.equal(typeof observe, 'function')
  const options = { model: 'local-ollama/fixture' }
  const privateDrain = () => observe(async function* () {
    yield visionHttpCompletionFinish({ text: 'fixture', reason: { kind: 'stop' } },
      harness.core.localOllamaProvidersOf(settings)[0])
  }, options)
  const stale = privateDrain()
  assert.equal((await stale.next()).value.reason.kind, 'stop')
  settings.localOllama.baseURL = 'http://127.0.0.1:13000/v1'
  assert.equal((await stale.next()).done, true)
  assert.deepEqual(renewals, [], 'a private completion from the old endpoint must not renew either endpoint')

  await Array.fromAsync(privateDrain())
  assert.deepEqual(renewals, [
    [settings.localOllama.baseURL, { reason: 'post-success-renewal', forceKeepAlive: true }],
  ], 'an unchanged private completion must renew exactly once even with speculative warmup disabled')
})

test('Ollama manager disposal does not hang on a fetch that ignores AbortSignal', async () => {
  let releaseFetch
  let markStarted
  const started = new Promise((resolve) => { markStarted = resolve })
  const gate = new Promise((resolve) => { releaseFetch = resolve })
  const manager = createOllamaWarmupManager({
    fetchImpl: async () => {
      markStarted()
      await gate
      return new Response(JSON.stringify({ models: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  const pending = manager.ensure({
    name: 'local-ollama',
    baseURL: 'http://127.0.0.1:11434/v1',
    model: 'vl',
  })
  await started
  const disposal = manager.dispose()
  assert.equal(typeof disposal?.then, 'function')
  await disposal
  const result = await pending
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'probe-failed')

  // The hostile fetch may still settle later, but DVR has already detached its
  // generation and must not wait for or publish that stale result.
  releaseFetch()
  await new Promise((resolve) => setImmediate(resolve))
})

test('Ollama cold-start guard exposes its async manager disposal to Cordis', async () => {
  const settings = { localOllama: { enabled: true, model: 'qwen2.5vl' } }
  const harness = makeGuardHarness(settings)
  let cleanup
  harness.ctx.effect = (factory) => { cleanup = factory(); return cleanup }
  let releaseDispose
  let disposed = false
  const manager = {
    ensure() { return Promise.resolve({ ok: true }) },
    background() {},
    dispose() { return new Promise((resolve) => { releaseDispose = () => { disposed = true; resolve() } }) },
  }
  installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  const task = cleanup()
  assert.equal(typeof task?.then, 'function')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(disposed, false)
  releaseDispose()
  await task
  assert.equal(disposed, true)
})


test('Ollama guard rolls back to the original context when lifecycle ownership fails', async () => {
  const settings = { localOllama: { enabled: true, model: 'qwen2.5vl' } }
  const harness = makeGuardHarness(settings)
  harness.ctx.effect = () => { throw new Error('inactive fiber') }
  let disposeCalls = 0
  let backgroundCalls = 0
  const manager = {
    ensure() { return Promise.resolve({ ok: true }) },
    background() { backgroundCalls += 1 },
    dispose() { disposeCalls += 1; return Promise.resolve() },
  }
  const result = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(result, harness.ctx)
  assert.equal(disposeCalls, 1)
  assert.equal(backgroundCalls, 0)
})

test('Ollama ignores a Settings scope whose child lifecycle owner is rejected', () => {
  const settings = { localOllama: { enabled: true, model: 'qwen2.5vl' } }
  const harness = makeGuardHarness(settings)
  let watches = 0
  const scope = {
    get: () => settings,
    watch() { watches += 1; return () => {} },
  }
  harness.settingsCtx.settings.register = () => scope
  harness.settingsCtx.effect = () => { throw new Error('inactive settings fiber') }
  const reasons = []
  const manager = {
    ensure() { return Promise.resolve({ ok: true }) },
    background(_provider, options) { reasons.push(options.reason) },
    dispose() { return Promise.resolve() },
  }

  const guarded = installOllamaColdStartGuard(harness.ctx, settings, harness.core, { manager })
  const before = reasons.length
  guarded.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.register('vision-router', {}, { base: settings })
  })

  assert.equal(reasons.length, before, 'rejected Settings generation must not start settings-ready warmup')
  assert.equal(watches, 0, 'rejected Settings generation must not install a watcher')
})

test('Ollama guard routes background warmup failures to the provided logger', async () => {
  // Reserve a loopback port, then close it so the probe fails fast.
  const probe = createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))

  const settings = {
    localOllama: { enabled: true, model: 'qwen2.5vl', baseURL: `http://127.0.0.1:${port}/v1` },
  }
  const harness = makeGuardHarness(settings)
  const warnings = []
  const logger = { info() {}, warn: (...args) => warnings.push(args), error() {} }
  installOllamaColdStartGuard(harness.ctx, settings, harness.core, { logger })

  const deadline = Date.now() + 5000
  while (warnings.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.ok(
    warnings.length > 0,
    'an unreachable Ollama warmup must be observable through the provided logger',
  )
  assert.match(String(warnings[0][0]), /Ollama warmup skipped\/failed/)
})

// Production composition owns the step-authority handoff, not an ambient
// pre-step guess. Exercise exact native identity, unknown/mismatched route,
// explicit owner route, global opt-out, and a cancelled step.
test('composed image warmup uses the same frozen Session authority and exact native route once', async () => {
  const settings = { localOllama: { enabled: true, autoWarmup: true }, providers: [], routing: false, tool: true }
  const harness = makeGuardHarness(settings)
  const admissions = []
  const manager = {
    ensure(_provider, { reason }) { admissions.push(reason); return Promise.resolve({ok:true}) },
    background(_provider,{reason}) { admissions.push(reason) },
    dispose() {},
  }
  const native={provider:'independent-native',model:'native'}
  const local={provider:'vision-http',model:'local-ollama/qwen2.5vl'}
  let registration={provider:{id:native.provider},adapter:{async *stream(){}}}
  harness.ctx.llm.registration=()=>registration
  let prepare
  const guarded=installOllamaColdStartGuard(harness.ctx,settings,harness.core,{
    manager,bindSessionImageWarmup(value){prepare=value},
  })
  assert.equal(typeof prepare,'function')
  assert.deepEqual(admissions,['plugin-start'])
  guarded.inject(['settings'], ({settings:service}) => service.register('vision-router',{}))
  assert.deepEqual(admissions,['plugin-start','settings-ready'])
  admissions.length=0
  const payload={agent:{model:{current(){assert.fail('must use frozen selection')}}},modelSelection:native,
    messages:[{role:'user',content:[{type:'image',attachment:{attachmentId:'fixture'}}]}]}
  guarded.on('agent/pre-step',async()=> 'ordinary handler')
  assert.equal(await harness.handlers.get('agent/pre-step')(payload),'ordinary handler')
  assert.deepEqual(admissions,[],'no earlier duplicate pre-step wrapper')
  const on={enabled:true,route:native}
  const policy={ownership:'native-image',route:native}
  for(const authority of [undefined,{enabled:false,route:native},{enabled:false,reason:'unverified-session-policy',route:native}]){
    await prepare(payload,authority,policy)
    assert.deepEqual(admissions,[])
  }
  await prepare(payload,on,policy)
  assert.deepEqual(admissions,['image-pre-step-fallback'])
  admissions.length=0
  // Native metadata for a different route is not authority over this step.
  await prepare(payload,on,{...policy,route:{...native,model:'next-model'}})
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  await prepare(payload,{enabled:true,route:{...native,model:'next-model'}},policy)
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  registration={provider:{id:'different'},adapter:{async *stream(){}}}
  await prepare(payload,on,policy)
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  registration={provider:{id:native.provider},adapter:{async *stream(){},[VISION_ROUTER_ADAPTER_OWNER]:{}}}
  await prepare(payload,on,policy)
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  registration={provider:{id:local.provider},adapter:{async *stream(){},[VISION_ROUTER_ADAPTER_OWNER]:{}}}
  await prepare({...payload,modelSelection:local},{enabled:true,route:local},{ownership:'vision-router-owned',route:local})
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  await prepare({...payload,modelSelection:local},{enabled:false,route:local},{ownership:'vision-router-owned',route:local})
  assert.deepEqual(admissions,['image-pre-step-primary'])
  admissions.length=0
  const cancelled=new AbortController()
  cancelled.abort()
  await assert.rejects(prepare({...payload,modelSelection:local,signal:cancelled.signal},{enabled:true,route:local},{ownership:'vision-router-owned',route:local}),{name:'AbortError'})
  assert.deepEqual(admissions,[])
  settings.providers=[{provider:'other',model:'another'}]
  await prepare({...payload,modelSelection:local},{enabled:true,route:local},{ownership:'vision-router-owned',route:local})
  assert.deepEqual(admissions,['image-pre-step-fallback'])
  admissions.length=0
  settings.localOllama.autoWarmup=false
  await prepare({...payload,modelSelection:local},{enabled:true,route:local},{ownership:'vision-router-owned',route:local})
  assert.deepEqual(admissions,[])
  settings.localOllama.autoWarmup=true
  await prepare({...payload,messages:[{role:'user',content:[{type:'text',text:'plain'}]}]},on,policy)
  assert.deepEqual(admissions,[])
})
