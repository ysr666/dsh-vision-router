import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createChunkAssembler } from '../lib/vision-chunk-assembler.js'
import {
  CAPABILITY_BENCHMARK_MODE_REQUESTS,
  attachPersistedGroundingDiagnostics,
  classifyCapabilityBenchmarkFailure,
  collectStreamText,
  createCapabilityBenchmarkManager as createCapabilityBenchmarkManagerRaw,
  createExactCapabilityInvoker,
  exactHostImageDeliveryPlan,
} from '../lib/vision-capability-benchmark-service.js'
import { capabilityBenchmarkFingerprint, listCapabilityBenchmarkFixtures } from '../lib/vision-capability-benchmark.js'
import { capabilityBenchmarkAdapterPolicy } from '../lib/vision-capability-fingerprint.js'
import { exactImageCheckFixture } from '../lib/vision-capability-benchmark-hardening.js'
import { grantManualMeasurementFromUserAction } from '../lib/vision-routing-authority.js'
import { currentVisionSessionAffinityId } from '../lib/session-affinity-runtime.js'
import { currentLegacyGlobalProxyScope } from '../lib/legacy-global-proxy-boundary.js'

function createCapabilityBenchmarkManager(...args) {
  const manager = createCapabilityBenchmarkManagerRaw(...args)
  const authority = grantManualMeasurementFromUserAction('local-ui')
  const enqueue = manager.enqueue.bind(manager)
  const run = manager.run.bind(manager)
  manager.enqueue = (key, mode, force) => enqueue(key, mode, force, authority)
  manager.run = (key, intents, signal) => run(key, intents, signal, authority)
  return manager
}

function fakeCtx(settingsValue = {}, image = true) {
  return {
    get(name) {
      if (name === 'settings') return { get: () => settingsValue }
      if (name === 'attachments') {
        return {
          async saveImage() {
            return { id: 'benchmark-image', mediaType: 'image/png' }
          },
        }
      }
      return undefined
    },
    llm: {
      listProviders: () => [],
      registration() { return { adapter: { constructor: { name: 'FakeAdapter' } } } },
      async resolveModelInfo() { return { inputModalities: image ? ['text', 'image'] : ['text'] } },
    },
  }
}

function fakeCore(image = true) {
  const local = {
    name: 'local-ollama',
    baseURL: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5vl',
    apiKeyEnv: '',
    maxTokens: 2048,
  }
  const http = {
    name: 'ovh-free',
    baseURL: 'https://example.test/v1',
    model: 'qwen3-vl',
    apiKeyEnv: '',
    maxTokens: 2048,
  }
  return {
    adapterAvailable: () => true,
    decideVisionBackendCapability: () => ({ image, attemptable: true }),
    localProvidersOf: () => [local],
    httpProvidersOf: () => [http],
    local,
    http,
  }
}

function runtimeBridgeCore(image = true) {
  return {
    ...fakeCore(image),
    VISION_FAILURE_KINDS: {
      INVALID_REQUEST: 'invalid-request',
      NETWORK: 'network',
      OTHER: 'other',
      AUTH: 'auth',
    },
    isOpenAIHttpBridgeTransport(value) {
      return value?.api === 'openai-completions' && /^https?:/.test(String(value?.baseURL ?? ''))
    },
    classifyVisionFailure(error) {
      if (/invalid/i.test(String(error?.message ?? error))) return { kind: 'invalid-request' }
      if (/network/i.test(String(error?.message ?? error))) return { kind: 'network' }
      if (/auth/i.test(String(error?.message ?? error))) return { kind: 'auth' }
      return { kind: 'other' }
    },
  }
}

function asyncTextStream(text) {
  return (async function* () {
    yield { text }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })()
}

function memoryStore(initial = []) {
  const map = new Map(initial.map((record) => [record.fingerprint, record]))
  return {
    writes: 0,
    removals: 0,
    async get(key) { return map.get(key) },
    async put(record) { this.writes += 1; map.set(record.fingerprint, record); return record },
    async remove(key) { this.removals += 1; return map.delete(key) },
  }
}

function successfulResult(backend, fixtureCount = CAPABILITY_BENCHMARK_MODE_REQUESTS.quick) {
  return {
    record: {
      fingerprint: capabilityBenchmarkFingerprint(backend),
      provider: backend.provider,
      model: backend.model,
      measuredAt: Date.now(),
      source: 'self-benchmark',
      scores: { ocr: 0.8, general: 0.7 },
      medianLatencyMs: { ocr: 120, general: 110 },
      latencyMs: 110,
      fixtureCount,
      failureCount: 0,
    },
    results: [],
  }
}

test('benchmark text collection rejects ordinary incomplete adapter streams at EOF', async () => {
  for (const pieces of [[], ['partial description']]) {
    const diagnostic = { reasoningSeen: false, textSeen: false, finish: 'missing' }
    async function* stream() {
      for (const text of pieces) yield { type: 'text-delta', text }
    }
    await assert.rejects(collectStreamText(stream(), diagnostic), /ended without terminal finish/)
    assert.equal(diagnostic.finish, 'missing')
  }
})

test('benchmark text collection keeps compatible stop and max-tokens results', async () => {
  for (const kind of ['stop', 'max-tokens']) {
    const diagnostic = { reasoningSeen: false, textSeen: false, finish: 'missing' }
    async function* stream() {
      yield { text: 'ordinary ' }
      yield { type: 'text-delta', text: 'description' }
      yield { type: 'finish', reason: { kind } }
    }
    assert.equal(await collectStreamText(stream(), diagnostic), 'ordinary description')
    assert.equal(diagnostic.finish, kind)
  }
})

test('benchmark text collection preserves an ordinary decoder error after partial output', async () => {
  const diagnostic = { reasoningSeen: false, textSeen: false, finish: 'missing' }
  async function* stream() {
    yield { type: 'text-delta', text: 'partial description' }
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'local decode failed' } } }
  }
  await assert.rejects(collectStreamText(stream(), diagnostic), /local decode failed/)
  assert.equal(diagnostic.finish, 'error')
})

// BEGIN normal visible answer stream regressions
{
  const start = (index, blockType = 'text') => ({ type: 'block-start', index, blockType })
  const delta = (index, text) => ({ type: 'text-delta', index, text })
  const end = (index, text, type = 'text') => ({ type: 'block-end', index, block: { type, text } })
  const finish = (kind = 'stop') => ({ type: 'finish', reason: { kind } })
  async function* from(chunks) { yield* chunks }
  function diagnostics() { return { reasoningSeen: false, textSeen: false, finish: 'missing' } }

  for (const [name, events, expected] of [
    ['final snapshot completes the visible prefix', [start(0), delta(0, 'hel'), end(0, 'hello'), finish()], 'hello'],
    ['final snapshot is the only visible text', [start(0), end(0, 'hello'), finish()], 'hello'],
    ['final snapshot does not duplicate complete deltas', [start(0), delta(0, 'hello'), end(0, 'hello'), finish()], 'hello'],
    ['parallel visible blocks follow their opening order', [start(0), start(1), delta(1, 'B'), delta(0, 'A'), end(1, 'Beta'), end(0, 'Alpha'), finish()], 'AlphaBeta'],
    ['non-visible block does not enter the answer', [start(0, 'reasoning'), end(0, 'intermediate note', 'reasoning'), start(1), end(1, 'Answer'), finish('max-tokens')], 'Answer'],
  ]) {
    test('benchmark and normal answer agree: ' + name, async () => {
      const a = createChunkAssembler()
      for (const event of events) a.push(event)
      assert.equal(a.finish(), expected)
      const diagnostic = diagnostics()
      assert.equal(await collectStreamText(from(events), diagnostic), expected)
      assert.equal(diagnostic.textSeen, true)
      assert.equal(diagnostic.finish, events.at(-1).reason.kind)
    })
  }

  test('legacy unindexed text before and after a canonical block retains its position and whitespace', async () => {
    const events = [{ text: ' before ' }, start(0), delta(0, 'mi'), end(0, 'middle'), { type: 'text-delta', text: ' after ' }, finish()]
    assert.equal(await collectStreamText(from(events), diagnostics()), ' before middle after ')
  })

  test('legacy delta-only form remains readable', async () => {
    assert.equal(await collectStreamText(from([{ text: 'one ' }, delta(1, 'two'), finish('max-tokens')]), diagnostics()), 'one two')
  })

  test('visible snapshot alone does not establish successful completion', async () => {
    for (const tail of [[], [finish('aborted')], [finish('error')]]) {
      await assert.rejects(collectStreamText(from([start(0), end(0, 'partial'), ...tail]), diagnostics()))
    }
  })
}
// END normal visible answer stream regressions

test('Quick and Full request counts stay bounded', () => {
  assert.deepEqual(CAPABILITY_BENCHMARK_MODE_REQUESTS, { quick: 3, full: 6 })
})

test('removed diagnostic modes cannot create a hidden one-axis benchmark', async () => {
  let seenIntents
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend, intents }) => {
      seenIntents = intents
      return successfulResult(backend)
    },
  })
  const queued = await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'grounding')
  assert.equal(queued.job.mode, 'quick')
  assert.equal(queued.job.total, CAPABILITY_BENCHMARK_MODE_REQUESTS.quick)
  await manager.waitForIdle()
  assert.deepEqual(seenIntents, ['ocr', 'general'])
})

test('manual benchmark manager rejects programmatic measurement without explicit authority', async () => {
  let calls = 0
  const manager = createCapabilityBenchmarkManagerRaw(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => { calls += 1; return successfulResult(backend) },
  })
  await assert.rejects(
    manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick'),
    (error) => error?.code === 'CAPABILITY_BENCHMARK_AUTHORITY_REQUIRED',
  )
  await assert.rejects(
    manager.run('vision-http/local-ollama/qwen2.5vl', ['ocr']),
    (error) => error?.code === 'CAPABILITY_BENCHMARK_AUTHORITY_REQUIRED',
  )
  assert.equal(calls, 0)
})

test('exact invoker sends one selected vision-http provider directly and never enters fallback', async () => {
  const core = fakeCore()
  const providerTransport = { fetch() { throw new Error('not called by injected callDirect') } }
  const candidate = {
    key: 'http:ovh-free/qwen3-vl',
    provider: 'vision-http',
    model: 'ovh-free/qwen3-vl',
    endpoint: core.http.baseURL,
  }
  const calls = []
  const invoke = createExactCapabilityInvoker(fakeCtx(), core, candidate, {}, {
    renderFixture: async () => Buffer.from('png'),
    callDirect: async (provider, messages, callOptions) => {
      calls.push({ provider, messages, callOptions })
      return 'exact answer'
    },
    streamExact: async () => { throw new Error('vision-http must not enter DSH adapter path') },
    randomUUID: () => '00000000-0000-4000-8000-000000000410',
    providerTransport,
  })
  const backend = {
    provider: candidate.provider,
    model: candidate.model,
    endpoint: candidate.endpoint,
    config: { api: 'openai-completions' },
  }
  backend.fingerprint = capabilityBenchmarkFingerprint(backend)
  const result = await invoke({
    backend,
    fixture: { id: 'f', svg: '<svg/>', prompt: 'read it' },
    exactBackend: true,
    allowFallback: false,
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].messages[0].content[0].type, 'image_url')
  assert.equal(calls[0].callOptions.sessionId, undefined)
  assert.equal(calls[0].callOptions.affinityId, 'vision-benchmark-00000000-0000-4000-8000-000000000410')
  assert.equal(calls[0].callOptions.providerTransport, providerTransport)
  assert.equal(result.output, 'exact answer')
  assert.equal(result.transport, 'http-direct')
})

test('endpoint-scoped DSH provider uses its exact registered adapter before considering HTTP bridge', async () => {
  const adapterCalls = []
  let adapterAffinity
  let adapterProxyScope
  let directCalls = 0
  const invoke = createExactCapabilityInvoker(fakeCtx(), fakeCore(), {
    key: 'zhipu-glm/glm-4.6v',
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    endpointConfig: { api: 'openai-completions' },
    endpointCredentialRef: 'ZHIPU_API_KEY',
    evidenceScope: 'endpoint',
  }, {}, {
    renderFixture: async () => Buffer.from('png'),
    streamExact: (call) => {
      adapterCalls.push(call)
      adapterAffinity = currentVisionSessionAffinityId()
      return (async function* () {
        adapterProxyScope = currentLegacyGlobalProxyScope()
        yield { type: 'reasoning-delta', index: 0, text: 'I should locate the SAVE button before answering.' }
        yield { type: 'text-delta', index: 1, text: '[672,672,' }
        yield { type: 'text-delta', index: 1, text: '901,813]' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
    callDirect: async () => {
      directCalls += 1
      throw new Error('HTTP bridge must not run after successful adapter call')
    },
    randomUUID: () => '11111111-1111-4111-8111-111111111410',
  })
  const backend = {
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    config: { api: 'openai-completions' },
  }
  backend.fingerprint = capabilityBenchmarkFingerprint(backend)
  const result = await invoke({
    backend,
    fixture: { id: 'grounding', intent: 'grounding', prompt: 'locate SAVE' },
    exactBackend: true,
    allowFallback: false,
  })
  assert.equal(adapterCalls.length, 1)
  assert.equal(adapterCalls[0].provider, 'zhipu-glm')
  assert.equal(adapterCalls[0].model, 'glm-4.6v')
  assert.equal(Object.hasOwn(adapterCalls[0], 'maxTokens'), false, 'all registered Host routes own their budget')
  assert.equal(adapterCalls[0].reasoningEffort, undefined, 'other models keep their own reasoning defaults')
  assert.equal(adapterCalls[0].sessionId, undefined)
  assert.equal(adapterAffinity, 'vision-benchmark-11111111-1111-4111-8111-111111111410')
  assert.equal(adapterProxyScope?.provider, 'zhipu-glm')
  assert.equal(adapterProxyScope?.model, 'glm-4.6v')
  assert.equal(adapterCalls[0].messages[0].content[0].type, 'image')
  assert.equal(directCalls, 0)
  assert.equal(result.output, '[672,672,901,813]')
  assert.equal(result.transport, 'adapter')
})

test('DSH provider uses exact HTTP bridge only after a v1-compatible adapter failure', async () => {
  const directCalls = []
  const core = runtimeBridgeCore()
  const invoke = createExactCapabilityInvoker(fakeCtx(), core, {
    key: 'zhipu-glm/glm-4.6v',
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    endpointConfig: { api: 'openai-completions' },
    endpointCredentialRef: 'ZHIPU_API_KEY',
    evidenceScope: 'endpoint',
  }, {}, {
    renderFixture: async () => Buffer.from('png'),
    streamExact: async () => { throw Object.assign(new Error('pi-ai model "glm-4.6v" does not support image input'), { code: 'UNSUPPORTED_CONTENT' }) },
    callDirect: async (provider) => {
      directCalls.push(provider)
      return '[672,672,901,813]'
    },
  })
  const backend = {
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    config: { api: 'openai-completions' },
  }
  backend.fingerprint = capabilityBenchmarkFingerprint(backend)
  const result = await invoke({
    backend,
    fixture: { id: 'grounding', intent: 'grounding', prompt: 'locate SAVE' },
    exactBackend: true,
    allowFallback: false,
  })
  assert.equal(directCalls.length, 1)
  assert.equal(directCalls[0].name, 'zhipu-glm')
  assert.equal(directCalls[0].model, 'glm-4.6v')
  assert.equal(directCalls[0].apiKeyEnv, 'ZHIPU_API_KEY')
  assert.equal(result.transport, 'adapter-bridge')
})

test('exact adapter bridge rejects provider errors, ambiguous failures and any prior output', async () => {
  const localAdmission = () => ({
    message: 'pi-ai model "glm-4.6v" does not support image input',
    code: 'UNSUPPORTED_CONTENT',
  })
  const cases = [
    { label: 'provider model error', failure: { code: 'MODEL_DOES_NOT_SUPPORT_IMAGES', status: 400, message: 'invalid image request' } },
    { label: 'provider unsupported content', failure: { code: 'UNSUPPORTED_CONTENT', status: 400, message: 'invalid image content' } },
    { label: 'ambiguous image rejection', failure: { code: 'UNSUPPORTED_CONTENT', message: 'invalid image request from adapter' } },
    { label: 'local-looking HTTP response', failure: { ...localAdmission(), status: 400 } },
    { label: 'network failure', failure: { code: 'NETWORK', message: 'network error while sending image' } },
    { label: 'partial text then local-looking finish error', failure: localAdmission(), partial: 'finish' },
    { label: 'partial text then local-looking thrown error', failure: localAdmission(), partial: 'throw' },
  ]
  for (const scenario of cases) {
    let adapterCalls = 0
    let directCalls = 0
    const candidate = {
      key: 'zhipu-glm/glm-4.6v',
      provider: 'zhipu-glm',
      model: 'glm-4.6v',
      endpoint: 'https://example.invalid/v1',
      endpointConfig: { api: 'openai-completions' },
      evidenceScope: 'endpoint',
    }
    const invoke = createExactCapabilityInvoker(fakeCtx(), runtimeBridgeCore(), candidate, {}, {
      renderFixture: async () => Buffer.from('png'),
      streamExact: () => {
        adapterCalls += 1
        const failure = Object.assign(new Error(scenario.failure.message), scenario.failure)
        return (async function* () {
          if (scenario.partial) yield { text: 'already emitted by adapter' }
          if (scenario.partial === 'finish') {
            yield { type: 'finish', reason: { kind: 'error', failure: scenario.failure } }
          } else {
            throw failure
          }
        })()
      },
      callDirect: async () => {
        directCalls += 1
        throw new Error('duplicate HTTP request must not run')
      },
    })
    const backend = { provider: candidate.provider, model: candidate.model, fingerprint: 'no-replay' }
    await assert.rejects(
      invoke({ backend, fixture: { id: 'no-replay', prompt: 'read image' }, exactBackend: true, allowFallback: false }),
      (error) => error?.code === scenario.failure.code,
      scenario.label,
    )
    assert.equal(adapterCalls, 1, scenario.label)
    assert.equal(directCalls, 0, scenario.label)
  }
})

test('Host image projection selects verified HTTP bridge before adapter but refuses Responses API', async () => {
  const core = runtimeBridgeCore()
  const candidate = {
    provider: 'zhipu-glm', model: 'glm-4.6v',
    endpoint: 'https://example.invalid/v1',
    endpointConfig: { api: 'openai-completions' }, evidenceScope: 'endpoint',
  }
  assert.deepEqual(exactHostImageDeliveryPlan({ inputModalities: ['text'] }, candidate, core), {
    delivery: 'text-projected', path: 'http-direct',
  })
  assert.deepEqual(exactHostImageDeliveryPlan({ inputModalities: ['text'] }, {
    ...candidate, endpointConfig: { api: 'openai-responses' },
  }, core), { delivery: 'text-projected', path: 'refuse' })
  assert.equal(exactHostImageDeliveryPlan({ inputModalities: ['text', 'image'] }, candidate, core).path, 'adapter')

  let adapters = 0, directs = 0
  const projectedCtx = fakeCtx({}, true)
  projectedCtx.llm.prepareCall = async () => ({ inputModalities: ['text'] })
  const invoke = createExactCapabilityInvoker(projectedCtx, core, { ...candidate, key: 'zhipu-glm/glm-4.6v' }, {}, {
    renderFixture: async () => Buffer.from('png'),
    streamExact: () => { adapters += 1; return asyncTextStream('must not run') },
    callDirect: async () => { directs += 1; return '[672,672,901,813]' },
  })
  const backend = { provider: candidate.provider, model: candidate.model, endpoint: candidate.endpoint, config: candidate.endpointConfig, fingerprint: 'proof-test' }
  const result = await invoke({ backend, fixture: { id: 'f', prompt: 'read pixels' }, exactBackend: true, allowFallback: false })
  assert.equal(result.transport, 'http-direct')
  assert.equal(adapters, 0)
  assert.equal(directs, 1)

  const refused = createExactCapabilityInvoker(fakeCtx({}, false), core, {
    ...candidate, key: 'zhipu-glm/glm-4.6v', endpointConfig: { api: 'openai-responses' },
  }, {}, {
    renderFixture: async () => Buffer.from('png'),
    streamExact: () => { adapters += 1; return asyncTextStream('must not run') },
    callDirect: async () => { directs += 1; return 'must not run' },
  })
  await assert.rejects(refused({ backend, fixture: { id: 'f', prompt: 'read pixels' }, exactBackend: true, allowFallback: false }),
    (error) => error?.code === 'VISION_IMAGE_DELIVERY_UNAVAILABLE' && error?.benchmarkClass === 'host-configuration')
  assert.equal(adapters, 0)
  assert.equal(directs, 1)
})

test('non-bridgeable adapter failure never falls through to HTTP', async () => {
  let directCalls = 0
  const core = runtimeBridgeCore()
  const invoke = createExactCapabilityInvoker(fakeCtx(), core, {
    key: 'zhipu-glm/glm-4.6v',
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    endpointConfig: { api: 'openai-completions' },
    endpointCredentialRef: 'ZHIPU_API_KEY',
    evidenceScope: 'endpoint',
  }, {}, {
    renderFixture: async () => Buffer.from('png'),
    streamExact: async () => { throw new Error('auth failure') },
    callDirect: async () => { directCalls += 1; return 'must not run' },
  })
  const backend = {
    provider: 'zhipu-glm',
    model: 'glm-4.6v',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    config: { api: 'openai-completions' },
  }
  backend.fingerprint = capabilityBenchmarkFingerprint(backend)
  await assert.rejects(
    invoke({ backend, fixture: { id: 'f', prompt: 'x' }, exactBackend: true, allowFallback: false }),
    /auth failure/,
  )
  assert.equal(directCalls, 0)
})

test('fatal transport error fails fast after the first fixture and never persists a partial profile', async () => {
  const store = memoryStore()
  let calls = 0
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store,
    renderFixture: async () => Buffer.from('png'),
    callDirect: async () => {
      calls += 1
      const error = new Error('HTTP 401 unauthorized')
      error.status = 401
      throw error
    },
  })
  await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick')
  await manager.waitForIdle()
  assert.equal(calls, 1)
  assert.equal(store.writes, 0)
  assert.equal(store.removals, 0)
  const snapshot = await manager.snapshot()
  const job = snapshot.jobs.find((entry) => entry.key === 'vision-http/local-ollama/qwen2.5vl')
  assert.equal(job.state, 'failed')
  assert.equal(job.errorClass, 'auth')
})

test('FIFO queue runs one benchmark at a time and exposes queue position/progress', async () => {
  const store = memoryStore()
  const order = []
  let releaseFirst
  const firstGate = new Promise((resolve) => { releaseFirst = resolve })
  let calls = 0
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store,
    runBenchmark: async ({ backend }) => {
      order.push(backend.model)
      calls += 1
      if (calls === 1) await firstGate
      return successfulResult(backend, CAPABILITY_BENCHMARK_MODE_REQUESTS.quick)
    },
  })
  const first = await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick')
  const second = await manager.enqueue('http:ovh-free/qwen3-vl', 'quick')
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  const mid = await manager.snapshot()
  assert.equal(mid.jobs.find((job) => job.key === 'vision-http/local-ollama/qwen2.5vl').state, 'running')
  const queued = mid.jobs.find((job) => job.key === 'http:ovh-free/qwen3-vl')
  assert.equal(queued.state, 'queued')
  assert.equal(queued.position, 1)
  releaseFirst()
  await manager.waitForIdle()
  assert.deepEqual(order, ['local-ollama/qwen2.5vl', 'ovh-free/qwen3-vl'])
  const done = await manager.snapshot()
  assert.equal(done.jobs.filter((job) => job.state === 'completed').length, 2)
})

test('completed full job exposes bounded grounding diagnostics without raw model text', async () => {
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => ({
      record: {
        ...successfulResult(backend, CAPABILITY_BENCHMARK_MODE_REQUESTS.full).record,
        scores: { structured: 1, ocr: 0.5, document: 1, grounding: 0, general: 0.75 },
        fixtureCount: CAPABILITY_BENCHMARK_MODE_REQUESTS.full,
      },
      results: [{
        fixture: 'grounding-target-v1',
        intent: 'grounding',
        score: 0,
        details: {
          iou: 0,
          parseSource: 'bracket-array',
          parsed: [10, 20, 30, 40],
          normalized: { x1: 7.68, y1: 10.24, x2: 23.04, y2: 20.48 },
          coordinateSpace: 'normalized-1000',
          responseShape: 'array',
          formatValid: true,
          candidateSpaces: ['normalized-1000', 'pixels'],
        },
      }],
    }),
  })
  await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'full')
  await manager.waitForIdle()
  const snapshot = await manager.snapshot()
  const job = snapshot.jobs.find((entry) => entry.key === 'vision-http/local-ollama/qwen2.5vl')
  assert.equal(job.state, 'completed')
  assert.deepEqual(job.groundingDiagnostic, {
    score: 0,
    iou: 0,
    formatValid: true,
    parseSource: 'bracket-array',
    coordinateSpace: 'normalized-1000',
    responseShape: 'array',
    normalized: { x1: 7.68, y1: 10.24, x2: 23.04, y2: 20.48 },
    parsed: [10, 20, 30, 40],
    candidateSpaces: ['normalized-1000', 'pixels'],
  })
  assert.equal(JSON.stringify(job.groundingDiagnostic).includes('raw model'), false)
})

test('duplicate click does not enqueue the same backend twice', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => { await gate; return successfulResult(backend) },
  })
  const first = await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick')
  const duplicate = await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'full')
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.job.id, first.job.id)
  release()
  await manager.waitForIdle()
})

test('queued job can be cancelled without touching the running job', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let calls = 0
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => { calls += 1; await gate; return successfulResult(backend) },
  })
  await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick')
  const queued = await manager.enqueue('http:ovh-free/qwen3-vl', 'quick')
  const cancelled = await manager.cancel(queued.job.id)
  assert.equal(cancelled.cancelled, true)
  release()
  await manager.waitForIdle()
  assert.equal(calls, 1)
  const snapshot = await manager.snapshot()
  assert.equal(snapshot.jobs.find((job) => job.id === queued.job.id).state, 'cancelled')
})

test('known text-only route requires explicit force verification', async () => {
  const config = { providers: [{ provider: 'text-adapter', model: 'text-model', fallbacks: [] }] }
  const manager = createCapabilityBenchmarkManager(fakeCtx(config, false), config, {
    ...fakeCore(false),
    localProvidersOf: () => [],
    httpProvidersOf: () => [],
  }, {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => successfulResult(backend),
  })
  await assert.rejects(
    manager.enqueue('text-adapter/text-model', 'quick'),
    (error) => error?.code === 'CAPABILITY_BENCHMARK_FORCE_REQUIRED',
  )
  const forced = await manager.enqueue('text-adapter/text-model', 'quick', true)
  assert.equal(forced.ok, true)
  await manager.waitForIdle()
})

test('failed retest preserves the previous valid profile instead of overwriting/removing it', async () => {
  const core = fakeCore()
  const fingerprint = capabilityBenchmarkFingerprint({
    provider: 'vision-http',
    model: 'local-ollama/qwen2.5vl',
    endpoint: core.local.baseURL,
    config: { api: 'openai-completions' },
  })
  const old = {
    fingerprint,
    provider: 'vision-http',
    model: 'local-ollama/qwen2.5vl',
    measuredAt: Date.now() - 1000,
    scores: { general: 0.9 },
    latencyMs: 100,
    fixtureCount: CAPABILITY_BENCHMARK_MODE_REQUESTS.quick,
    failureCount: 0,
  }
  const store = memoryStore([old])
  const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, core, {
    store,
    runBenchmark: async ({ backend }) => ({
      record: { ...successfulResult(backend).record, failureCount: 1 },
      results: [{ fixture: 'x', intent: 'general', score: 0, details: { error: 'HTTP 429 rate limit' } }],
    }),
  })
  await manager.enqueue('vision-http/local-ollama/qwen2.5vl', 'quick')
  await manager.waitForIdle()
  assert.equal(store.writes, 0)
  assert.equal(store.removals, 0)
  assert.equal(await store.get(fingerprint), old)
  const snapshot = await manager.snapshot()
  const job = snapshot.jobs.find((entry) => entry.key === 'vision-http/local-ollama/qwen2.5vl')
  assert.equal(job.state, 'failed')
  assert.equal(job.errorClass, 'rate-limit')
  assert.ok(snapshot.candidates.find((entry) => entry.key === 'vision-http/local-ollama/qwen2.5vl').measured)
})

test('failure classifier separates auth, rate limit, timeout, image support, protocol and network', () => {
  assert.equal(classifyCapabilityBenchmarkFailure('HTTP 401 unauthorized'), 'auth')
  assert.equal(classifyCapabilityBenchmarkFailure('429 rate limit exceeded'), 'rate-limit')
  assert.equal(classifyCapabilityBenchmarkFailure('request timed out'), 'timeout')
  assert.equal(classifyCapabilityBenchmarkFailure('model does not support image input'), 'unsupported-image')
  assert.equal(classifyCapabilityBenchmarkFailure('unsupported protocol openai-responses'), 'protocol')
  assert.equal(classifyCapabilityBenchmarkFailure('fetch failed ECONNRESET'), 'network')
})

test('manual confirmation rejects stale endpoint or changed cost before queue admission', async () => {
  let calls = 0
  const manager = createCapabilityBenchmarkManagerRaw(fakeCtx({ providers: [] }), { providers: [] }, fakeCore(), {
    store: memoryStore(),
    runBenchmark: async ({ backend }) => { calls++; return successfulResult(backend) },
  })
  const key = 'vision-http/local-ollama/qwen2.5vl'
  const { candidates } = await manager.snapshot()
  const candidate = candidates.find(row => row.key === key)
  assert.ok(candidate?.fingerprint)
  const authority = grantManualMeasurementFromUserAction('local-ui')
  for (const confirmation of [
    { fingerprint: candidate.fingerprint + '-stale', cloudCostWarning: candidate.cloudCostWarning },
    { fingerprint: candidate.fingerprint, cloudCostWarning: !candidate.cloudCostWarning },
    null,
  ]) {
    await assert.rejects(manager.enqueue(key, 'full', false, authority, confirmation),
      error => error?.code === 'CAPABILITY_BENCHMARK_CONFIRMATION_STALE')
  }
  assert.equal(calls, 0)
  const queued = await manager.enqueue(key, 'quick', false, authority, { fingerprint: candidate.fingerprint, cloudCostWarning: candidate.cloudCostWarning })
  assert.equal(queued.ok, true)
  await manager.waitForIdle()
  assert.equal(calls, 1)
})


test('quick image check accepts the exact visible code from one adapter call and strips proof', async () => {
  let code, calls = 0, renders = 0
  const backend = { provider: 'demo', model: 'vision', fingerprint: 'test-fingerprint' }
  const invoke = createExactCapabilityInvoker(fakeCtx(), fakeCore(), { key: 'demo/vision', ...backend }, {}, {
    renderFixture: async (fixture) => {
      renders += 1
      code = fixture.visualProofChallenge
      assert.ok(fixture.svg.includes(code))
      assert.ok(!fixture.prompt.includes(code))
      return Buffer.from('png')
    },
    streamExact: (call) => {
      calls += 1
      assert.equal(call.provider, 'demo')
      assert.equal(call.model, 'vision')
      assert.equal(call.messages[0].content[0].type, 'image')
      return (async function* () {
        yield { type: 'reasoning-delta', text: 'Need to inspect the picture.' }
        yield { type: 'text-delta', text: code.slice(0, 6) }
        yield { type: 'text-delta', text: code.slice(6) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
    callDirect: () => { throw Error('must not call a different transport') },
  })
  const fixture = exactImageCheckFixture()
  await invoke.preflight([fixture])
  const result = await invoke({ backend, fixture, exactBackend: true, allowFallback: false })
  assert.equal(calls, 1)
  assert.equal(renders, 1)
  assert.equal(result.transport, 'adapter')
  assert.equal(result.output, '')
})

test('manual full benchmark does not publish a stale deployment result or rejection', async () => {
  for (const rejectImage of [false, true]) {
    const core = fakeCore()
    const store = memoryStore()
    const recorded = []
    const manager = createCapabilityBenchmarkManager(fakeCtx({ providers: [] }), { providers: [] }, core, {
      store,
      backgroundProfiler: {
        recordImageSupported(...args) { recorded.push(args) },
        recordImageUnsupported(...args) { recorded.push(args) },
      },
      runBenchmark: async ({ backend }) => {
        core.local.baseURL = 'http://127.0.0.1:22434/v1'
        if (rejectImage) throw Object.assign(new Error('image input is not supported'), { benchmarkClass: 'unsupported-image' })
        return successfulResult(backend)
      },
    })
    await assert.rejects(manager.run('vision-http/local-ollama/qwen2.5vl', ['ocr']),
      error => error?.code === 'CAPABILITY_BENCHMARK_BACKEND_STALE')
    assert.equal(store.writes, 0)
    assert.deepEqual(recorded, [])
  }
})

test('property: persisted grounding profiles retain their own deployment identity and never rewrite jobs', () => {
  const key = fc.constantFrom('p/a', 'p/b', 'p/c', 'q/a', 'q/b')
  const fingerprint = fc.constantFrom('deployment-a','deployment-b','deployment-c')
  const diagnostic = fc.record({score:fc.integer({min:0,max:100}),iou:fc.integer({min:0,max:100})})
  const job = fc.record({key,fingerprint,state:fc.constantFrom('running','queued','completed','failed','cancelled'),groundingDiagnostic:fc.option(diagnostic,{nil:undefined})})
  const candidate = fc.record({key,fingerprint,measured:fc.option(fc.record({groundingDiagnostic:fc.option(diagnostic,{nil:undefined}),measuredAt:fc.integer({min:1,max:100000}),fixtureCount:fc.integer({min:1,max:6})}),{nil:undefined})})
  fc.assert(fc.property(fc.array(job,{maxLength:30}),fc.array(candidate,{maxLength:40}),(jobs,generatedCandidates)=>{
    const candidates=structuredClone(generatedCandidates)
    const original=structuredClone(jobs.map((j,i)=>({...j,id:'job'+i})))
    const expected=structuredClone(original)
    for(const c of candidates){
      const d=c.measured?.groundingDiagnostic
      if(!d||expected.some(j=>j.key===c.key&&j.fingerprint===c.fingerprint&&j.groundingDiagnostic))continue
      const n=c.measured.fixtureCount,at=c.measured.measuredAt
      expected.push({id:'profile-'+c.fingerprint,key:c.key,fingerprint:c.fingerprint,mode:'full',state:'completed',position:0,completed:n,total:n,enqueuedAt:at,startedAt:at,finishedAt:at,elapsedMs:0,groundingDiagnostic:d,profileDiagnostic:true})
    }
    const actual=structuredClone(original),before=structuredClone(candidates)
    attachPersistedGroundingDiagnostics(actual,candidates)
    assert.deepEqual(actual,expected)
    assert.deepEqual(candidates,before)
    assert.deepEqual(actual.slice(0,original.length),original)
    const added=actual.slice(original.length)
    assert.equal(new Set(added.map(j=>JSON.stringify([j.key,j.fingerprint]))).size,added.length)
    const once=structuredClone(actual)
    attachPersistedGroundingDiagnostics(actual,candidates)
    assert.deepEqual(actual,once)
  }),{numRuns:350,seed:9551})
})

test('a replacement deployment profile cannot rewrite an old failed or cancelled job', () => {
  const jobs=[{id:'old',key:'p/m',fingerprint:'A',state:'failed',error:'old deployment'},
    {id:'same-deployment-failure',key:'p/m',fingerprint:'B',state:'cancelled'}]
  const original=structuredClone(jobs)
  attachPersistedGroundingDiagnostics(jobs,[{key:'p/m',fingerprint:'B',measured:{groundingDiagnostic:{score:0.9},fixtureCount:6,measuredAt:100}}])
  assert.deepEqual(jobs.slice(0,2),original)
  assert.equal(jobs.length,3)
  assert.equal(jobs[2].fingerprint,'B')
  assert.equal(jobs[2].profileDiagnostic,true)
  assert.equal(jobs[2].groundingDiagnostic.score,0.9)
})

test('property: concurrent queue admission is bounded, unique and lease-balanced', async () => {
  await fc.assert(fc.asyncProperty(fc.array(fc.integer({min:0,max:39}),{minLength:1,maxLength:70}),async requests=>{
    const core=fakeCore(),config={providers:[]}
    const providers=Array.from({length:40},(_,i)=>({...core.local,model:'model-'+i}))
    core.localProvidersOf=()=>providers
    let release
    const gate=new Promise(resolve=>{release=resolve})
    let starts=0,ends=0
    const manager=createCapabilityBenchmarkManager(fakeCtx(config),config,core,{
      store:memoryStore(),renderFixture:async()=>Buffer.from('png'),
      backgroundProfiler:{manualStart(){starts++},manualEnd(){ends++}},
      runBenchmark:async({backend})=>{await gate;return successfulResult(backend)}
    })
    try{
      const keys=requests.map(i=>'vision-http/local-ollama/model-'+i)
      const settled=await Promise.allSettled(keys.map(key=>manager.enqueue(key,'quick')))
      const snapshot=await manager.snapshot()
      const active=snapshot.jobs.filter(j=>j.state==='queued'||j.state==='running')
      assert.equal(active.length,Math.min(new Set(keys).size,snapshot.maxActiveJobs))
      assert.equal(new Set(active.map(j=>j.key)).size,active.length)
      assert.equal(active.filter(j=>j.state==='running').length,1)
      assert.equal(starts,active.length)
      for(const [i,r] of settled.entries()){
        if(r.status==='fulfilled')assert.equal(r.value.job.key,keys[i])
        else assert.equal(r.reason.code,'CAPABILITY_BENCHMARK_QUEUE_FULL')
      }
      for(const job of active.filter(j=>j.state==='queued'))await manager.cancel(job.id)
    }finally{release();await manager.waitForIdle()}
    assert.equal(starts,ends)
  }),{numRuns:30,seed:9581})
})

test('parallel admission never exceeds capacity for a burst of 40 distinct backends',async()=>{
  const core=fakeCore(),config={providers:[]}
  core.localProvidersOf=()=>Array.from({length:40},(_,i)=>({...core.local,model:'model-'+i}))
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const manager=createCapabilityBenchmarkManager(fakeCtx(config),config,core,{
    store:memoryStore(),renderFixture:async()=>Buffer.from('png'),
    runBenchmark:async({backend})=>{await gate;return successfulResult(backend)}
  })
  try{
    const results=await Promise.allSettled(Array.from({length:40},(_,i)=>manager.enqueue('vision-http/local-ollama/model-'+i)))
    assert.equal(results.filter(r=>r.status==='fulfilled').length,32)
    assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='CAPABILITY_BENCHMARK_QUEUE_FULL').length,8)
    const snapshot=await manager.snapshot()
    for(const job of snapshot.jobs.filter(j=>j.state==='queued'))await manager.cancel(job.id)
  }finally{release();await manager.waitForIdle()}
})

test('duplicate admission revalidates confirmation and credential identity',async()=>{
  const core=fakeCore(),config={providers:[]},authority=grantManualMeasurementFromUserAction('local-ui')
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const manager=createCapabilityBenchmarkManagerRaw(fakeCtx(config),config,core,{
    store:memoryStore(),renderFixture:async()=>Buffer.from('png'),
    runBenchmark:async({backend})=>{await gate;return successfulResult(backend)}
  })
  const key='vision-http/local-ollama/qwen2.5vl'
  try{
    const candidate=(await manager.snapshot()).candidates.find(c=>c.key===key)
    const confirmation={fingerprint:candidate.fingerprint,cloudCostWarning:candidate.cloudCostWarning}
    const first=await manager.enqueue(key,'quick',false,authority,confirmation)
    const same=await manager.enqueue(key,'quick',false,authority,confirmation)
    assert.equal(same.job.id,first.job.id)
    await assert.rejects(manager.enqueue(key,'quick',false,authority,{...confirmation,fingerprint:'stale'}),e=>e.code==='CAPABILITY_BENCHMARK_CONFIRMATION_STALE')
    core.local.apiKeyEnv='CHANGED_CREDENTIAL_REF'
    await assert.rejects(manager.enqueue(key,'quick',false,authority,confirmation),e=>e.code==='CAPABILITY_BENCHMARK_CONFIRMATION_STALE')
  }finally{release();await manager.waitForIdle()}
})

test('persisted diagnostic cannot be attached to a previous deployment of the same model',()=>{
  const historical={id:'old',key:'p/m',fingerprint:'A',state:'failed'}
  const jobs=[historical]
  const diagnostic={score:0.8,iou:0.8}
  attachPersistedGroundingDiagnostics(jobs,[{key:'p/m',fingerprint:'B',measured:{groundingDiagnostic:diagnostic,measuredAt:100,fixtureCount:1}}])
  assert.equal(historical.groundingDiagnostic,undefined)
  assert.equal(jobs.length,2)
  assert.equal(jobs[1].fingerprint,'B')
  assert.deepEqual(jobs[1].groundingDiagnostic,diagnostic)
})


test('exact account Flash benchmark explicitly disables thinking; actual image proof stays mandatory', async () => {
  const backend = { provider: 'deepseek-account', model: 'deepseek-flash' }
  backend.fingerprint = capabilityBenchmarkFingerprint(backend)
  const fixture = listCapabilityBenchmarkFixtures().find(row => row.id === 'structured-dashboard-v2')
  assert.ok(fixture)
  let challenge, calls = 0
  const invoke = createExactCapabilityInvoker(fakeCtx(), fakeCore(), { key: 'deepseek-account/deepseek-flash', ...backend }, {}, {
    renderFixture: async row => { challenge = row.visualProofChallenge; assert.ok(row.svg.includes(challenge)); return Buffer.from('png') },
    streamExact: call => {
      calls++
      assert.equal(call.provider, backend.provider)
      assert.equal(call.model, backend.model)
      assert.equal(call.reasoningEffort, 'off')
      assert.equal(Object.hasOwn(call, 'maxTokens'), false, 'Host must own the output budget')
      assert.equal(call.sessionId, undefined)
      return (async function* () {
        if (calls === 2) {
          yield { type: 'reasoning-delta', text: 'private reasoning must never be treated as image evidence ' + challenge }
          yield { type: 'finish', reason: { kind: 'max-tokens' } }
          return
        }
        yield { type: 'text-delta', text: JSON.stringify({ _vr_code: challenge, visual_kind: 'dashboard', overview: 'status' }) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
    callDirect: () => { throw Error('must not retry through another provider') },
  })
  const request = { backend, fixture, exactBackend: true, allowFallback: false }
  assert.deepEqual(JSON.parse((await invoke(request)).output), { visual_kind: 'dashboard', overview: 'status' })
  await assert.rejects(invoke(request), error => {
    assert.equal(error.code, 'CAPABILITY_BENCHMARK_VISUAL_PROOF_FAILED')
    assert.match(error.message, /responseEmpty=1/)
    assert.match(error.message, /reasoningSeen=1 textSeen=0 finish=max-tokens/)
    assert.ok(!error.message.includes(challenge))
    return true
  })
  assert.equal(calls, 2)
  assert.deepEqual(capabilityBenchmarkAdapterPolicy('deepseek-official', 'deepseek-flash'), { outputBudget: 'host-default' })
  assert.deepEqual(capabilityBenchmarkAdapterPolicy('deepseek-account', 'deepseek-pro'), { outputBudget: 'host-default' })
  assert.equal(capabilityBenchmarkAdapterPolicy('vision-http', 'local-ollama/model'), undefined)
})
