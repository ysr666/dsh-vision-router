import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createBackgroundCapabilityProfiler,
  runExactVisionCheck,
} from '../lib/vision-background-benchmark.js'
import { localOllamaProvidersOf } from '../lib/core-primitives.js'
import { readFileSync } from 'node:fs'
const NATIVE_SETTINGS = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

function backendFixtures() {
  return {
    local: {
      name: 'local-test',
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'vision-local',
      apiKeyEnv: '',
      maxTokens: 512,
    },
    paid: {
      name: 'paid-cloud',
      baseURL: 'https://paid.example.invalid/v1',
      model: 'vision-paid',
      apiKeyEnv: 'PAID_KEY',
      maxTokens: 512,
    },
  }
}

function settings(overrides = {}) {
  const { paid } = backendFixtures()
  return {
    routingMode: 'auto',
    routingPreference: 'balanced',
    backgroundBenchmarking: 'all',
    providers: [{ provider: 'vision-http', model: 'paid-cloud/vision-paid', fallbacks: [] }],
    httpProviders: [paid],
    ...overrides,
  }
}

function fakeCtx(config) {
  return {
    logger: { info() {}, warn() {} },
    get(name) {
      if (name === 'settings') return { get: () => config }
      if (name === 'credentials') return { resolve: async () => ({ value: 'paid-secret' }) }
      if (name === 'attachments') return { async saveImage() { return { id: 'exact-check-image', mediaType: 'image/png' } } }
      return undefined
    },
    llm: {
      registration() { return { adapter: { constructor: { name: 'FakeAdapter' } } } },
      async resolveModelInfo() { return { inputModalities: ['text', 'image'] } },
    },
    tools: { register() { return () => {} } },
    effect() { return () => {} },
  }
}

function fakeCore() {
  const { local, paid } = backendFixtures()
  return {
    DEFAULT_HTTP_PROVIDERS: [],
    adapterAvailable: () => true,
    decideVisionBackendCapability: () => ({ image: true, attemptable: true }),
    localProvidersOf: () => [local],
    httpProvidersOf: () => [paid],
  }
}

function inertTimer() {
  return { unref() {} }
}

test('background profiling covers the same basic axis across models before deepening one model', async () => {
  const config = settings()
  const records = new Map()
  const store = {
    async get(key) { return records.get(key) },
    async put(record) { records.set(record.fingerprint, record); return record },
  }
  const seen = []
  const profiler = createBackgroundCapabilityProfiler({
    ctx: fakeCtx(config),
    config,
    core: fakeCore(),
    store,
    idleMs: 0,
    gapMs: 0,
    scanMs: 0,
    setTimer: inertTimer,
    clearTimer() {},
    runAxisBenchmark: async ({ candidate, axis }) => {
      seen.push([candidate.key, axis])
      const previous = records.get(candidate.endpointFingerprint) ?? { scores: {} }
      records.set(candidate.endpointFingerprint, {
        ...previous,
        scores: { ...previous.scores, [axis]: 0.5 },
      })
    },
  })

  for (let index = 0; index < 4; index += 1) await profiler.tick()
  profiler.stop()

  assert.deepEqual(seen.map((entry) => entry[1]), ['ocr', 'ocr', 'general', 'general'])
  assert.equal(new Set(seen.slice(0, 2).map((entry) => entry[0])).size, 2)
})

test('manual Benchmark pauses background work without manufacturing a new foreground idle window', () => {
  const config = settings()
  let now = 1_000
  let scheduled
  const profiler = createBackgroundCapabilityProfiler({
    ctx: fakeCtx(config),
    config,
    core: fakeCore(),
    store: { async get() {}, async put(record) { return record } },
    now: () => now,
    idleMs: 30_000,
    gapMs: 15_000,
    setTimer(delayCallback, delay) { scheduled = delay; return inertTimer() },
    clearTimer() {},
    runAxisBenchmark: async () => {},
  })

  now = 5_000
  profiler.manualStart()
  assert.equal(profiler.snapshot().lastForegroundAt, 1_000)
  profiler.manualEnd()
  assert.equal(profiler.snapshot().lastForegroundAt, 1_000)
  assert.equal(scheduled, 15_000)
  profiler.stop()
})

test('background profiler can be woken immediately by settings or model topology changes', () => {
  const config = settings()
  let scheduled
  const profiler = createBackgroundCapabilityProfiler({
    ctx: fakeCtx(config),
    config,
    core: fakeCore(),
    store: { async get() {}, async put(record) { return record } },
    idleMs: 30_000,
    setTimer(callback, delay) { scheduled = delay; return inertTimer() },
    clearTimer() {},
    runAxisBenchmark: async () => {},
  })
  profiler.wake()
  assert.equal(scheduled, 0)
  profiler.stop()
})

test('exact image check remains a one-request product action independent from Auto Benchmark evidence', () => {
  assert.match(NATIVE_SETTINGS, /1 次请求 · 不计入能力分数/)
  assert.match(NATIVE_SETTINGS, /capabilityRequest\('capability-runtime','POST',selection,controller.signal,50000\)/)
})

test('exact image check can probe the current live adapter model before it enters the Auto candidate pool', async () => {
  const config = { routingMode: 'ordered', providers: [] }
  const ctx = fakeCtx(config)
  let seen
  await assert.rejects(
    runExactVisionCheck({
      ctx,
      config,
      core: { ...fakeCore(), localProvidersOf: () => [], httpProvidersOf: () => [] },
      store: { async get() {} },
      provider: 'opencode-go',
      model: 'hy3',
      invokerOptions: {
        renderFixture: async () => Buffer.from('png'),
        streamExact(call) {
          seen = call
          throw new Error('reached exact adapter invocation')
        },
      },
    }),
    /reached exact adapter invocation/,
  )
  assert.equal(seen.provider, 'opencode-go')
  assert.equal(seen.model, 'hy3')
})


test('exact image check forwards the Router-owned transport to direct HTTP probes', async () => {
  const config = settings()
  const providerTransport = { fetch() {} }
  let seenTransport
  await assert.rejects(
    runExactVisionCheck({
      ctx: fakeCtx(config), config, core: fakeCore(), store: { async get() {} },
      provider: 'vision-http', model: 'paid-cloud/vision-paid',
      invokerOptions: {
        providerTransport,
        renderFixture: async () => Buffer.from('png'),
        callDirect(_provider, _messages, callOptions) {
          seenTransport = callOptions.providerTransport
          throw new Error('reached exact direct invocation')
        },
      },
    }),
    /reached exact direct invocation/,
  )
  assert.equal(seenTransport, providerTransport)
})

// Behavioral routing / manual measurement gating is now exercised against the
// native Settings component in vision-routing-settings-prelude.test.js.
test('manual Test vision still makes exactly one on-demand Ollama call with autoWarmup off', async () => {
  const config = { localOllama: { enabled: true, autoWarmup: false, model: 'vl' } }
  let challenge
  let calls = 0
  const result = await runExactVisionCheck({
    ctx: fakeCtx(config), config,
    core: { ...fakeCore(), localProvidersOf: localOllamaProvidersOf, httpProvidersOf: () => [] },
    store: { async get() {} }, provider: 'vision-http', model: 'local-ollama/vl',
    invokerOptions: {
      renderFixture(fixture) { challenge = fixture.visualProofChallenge; return Buffer.from('test image') },
      callDirect(provider, messages) {
        assert.equal(provider.name, 'local-ollama')
        assert.equal(provider.model, 'vl')
        assert.ok(messages.some((message) => message.content.some((block) => block.type === 'image_url')))
        calls++
        return challenge
      },
    },
  })
  assert.equal(result.verified, true)
  assert.equal(calls, 1)
})

test('native exact check retains a bounded timeout message', () => {
  assert.match(NATIVE_SETTINGS, /测试超时，已自动结束/)
})
