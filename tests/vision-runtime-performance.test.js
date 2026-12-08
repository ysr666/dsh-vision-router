import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { installVisionRoutingRuntime } from '../lib/vision-routing-runtime.js'
import {
  contextWithVisionRuntimePerformance as contextWithVisionRuntimePerformanceRaw,
  createVisionRuntimePerformanceStore,
  runtimePerformanceIdentityFor,
  withVisionRuntimePerformanceScope,
} from '../lib/vision-runtime-performance.js'

function contextWithVisionRuntimePerformance(ctx, store, options = {}) {
  return contextWithVisionRuntimePerformanceRaw(ctx, store, {
    observationAllowed: () => true,
    ...options,
  })
}

function finishStream({ delay, now, kind = 'stop' } = {}) {
  return async function* () {
    if (delay) now.advance(delay)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'finish', reason: { kind } }
  }
}

function clock(start = 1_000) {
  let value = start
  const now = () => value
  now.advance = (ms) => { value += ms }
  return now
}

async function drain(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

test('runtime observer fails closed when no observation authority callback is supplied', async () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 1 })
  const ctx = contextWithVisionRuntimePerformanceRaw({
    llm: { stream: finishStream({ delay: 250, now }) },
  }, store, { now })
  await withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
    drain(ctx.llm.stream({ provider: 'p', model: 'm' })))
  assert.equal(store.size(), 0)
})

test('one successful runtime sample is visible as warming evidence but not yet routing-eligible', async () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 2, maxAgeMs: 60_000 })
  const ctx = contextWithVisionRuntimePerformance({
    llm: { stream: finishStream({ delay: 400, now }) },
  }, store, { now })

  await withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
    drain(ctx.llm.stream({ provider: 'p', model: 'm' })))

  const record = store.get('p/m')
  assert.equal(record.observedLatencyMsByAxis.ocr, 400)
  assert.equal(record.sampleCountByAxis.ocr, 1)
  assert.equal(record.runtimeLatencyMsByAxis.ocr, undefined)
})

test('two recent successful samples expose the median as routing runtime performance', async () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 2, maxSamples: 8, maxAgeMs: 60_000 })
  const delays = [800, 200]
  const ctx = contextWithVisionRuntimePerformance({
    llm: {
      stream() {
        return finishStream({ delay: delays.shift(), now })()
      },
    },
  }, store, { now })

  for (let i = 0; i < 2; i += 1) {
    await withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
      drain(ctx.llm.stream({ provider: 'p', model: 'm' })))
  }

  const record = store.get('p/m')
  assert.equal(record.sampleCountByAxis.ocr, 2)
  assert.equal(record.observedLatencyMsByAxis.ocr, 500)
  assert.equal(record.runtimeLatencyMsByAxis.ocr, 500)
})

test('runtime performance expires dynamically while capability age remains a separate concern', () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 2, maxAgeMs: 3_600_000 })
  store.record('p/m', 'ocr', 500)
  now.advance(1_000)
  store.record('p/m', 'ocr', 700)
  assert.equal(store.get('p/m').runtimeLatencyMsByAxis.ocr, 600)
  now.advance(3_600_001)
  assert.equal(store.get('p/m'), undefined)
})

test('failed and aborted streams never become performance samples', async () => {
  for (const kind of ['error', 'aborted']) {
    const now = clock()
    const store = createVisionRuntimePerformanceStore({ now, minSamples: 1 })
    const ctx = contextWithVisionRuntimePerformance({
      llm: { stream: finishStream({ delay: 250, now, kind }) },
    }, store, { now })
    await withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
      drain(ctx.llm.stream({ provider: 'p', model: kind })))
    assert.equal(store.get(`p/${kind}`), undefined)
  }
})

test('calls outside a direct visual-axis tool scope do not contaminate runtime performance', async () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 1 })
  const ctx = contextWithVisionRuntimePerformance({
    llm: { stream: finishStream({ delay: 300, now }) },
  }, store, { now })

  await drain(ctx.llm.stream({ provider: 'p', model: 'benchmark-like-call' }))
  await withVisionRuntimePerformanceScope('vision_detect', {}, () =>
    drain(ctx.llm.stream({ provider: 'p', model: 'unsupported-axis' })))

  assert.equal(store.size(), 0)
})

test('runtime samples are isolated by backend and direct axis', async () => {
  const now = clock()
  const store = createVisionRuntimePerformanceStore({ now, minSamples: 1 })
  const ctx = contextWithVisionRuntimePerformance({
    llm: {
      stream(options) {
        const delay = options.model === 'fast' ? 100 : 900
        return finishStream({ delay, now })()
      },
    },
  }, store, { now })

  await withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
    drain(ctx.llm.stream({ provider: 'p', model: 'fast' })))
  await withVisionRuntimePerformanceScope('vision_long_screenshot_ocr', {}, () =>
    drain(ctx.llm.stream({ provider: 'p', model: 'slow' })))

  assert.equal(store.get('p/fast').runtimeLatencyMsByAxis.ocr, 100)
  assert.equal(store.get('p/fast').runtimeLatencyMsByAxis.document, undefined)
  assert.equal(store.get('p/slow').runtimeLatencyMsByAxis.document, 900)
})

test('changing deployment identity immediately discards same-name runtime speed evidence', () => {
  const identityContext = { identity: 'endpoint-A' }
  const store = createVisionRuntimePerformanceStore({
    minSamples: 2,
    context: identityContext,
    identityResolver: (_backendKey, ctx) => ctx.identity,
  })
  store.record('p/m', 'ocr', 100)
  store.record('p/m', 'ocr', 200)
  assert.equal(store.get('p/m').runtimeLatencyMsByAxis.ocr, 150)

  identityContext.identity = 'endpoint-B'
  assert.equal(store.get('p/m'), undefined)
  store.record('p/m', 'ocr', 900)
  const warming = store.get('p/m')
  assert.equal(warming.sampleCountByAxis.ocr, 1)
  assert.equal(warming.runtimeLatencyMsByAxis.ocr, undefined)
})

test('runtime observation follows live Auto authority', async () => {
  const now = clock()
  const runtimeStore = createVisionRuntimePerformanceStore({ now, minSamples: 1 })
  const registered = new Map()
  let routingMode = 'ordered'
  const base = {
    logger: { debug() {}, info() {}, warn() {} },
    get(name) {
      if (name === 'settings') {
        return {
          get() {
            return {
              routingMode,
              providers: [{ provider: 'p', model: 'm', fallbacks: [] }],
            }
          },
        }
      }
      return undefined
    },
    llm: {
      stream: finishStream({ delay: 350, now }),
      registration() { return { adapter: { constructor: { name: 'FakeAdapter' } } } },
      async resolveModelInfo() { return { inputModalities: ['text', 'image'] } },
    },
    tools: {
      register(def) {
        registered.set(def.name, def)
        return () => registered.delete(def.name)
      },
    },
  }
  const capabilityStore = { async get() { return undefined } }
  const core = {
    DEFAULT_HTTP_PROVIDERS: [],
    adapterAvailable: () => true,
    decideVisionBackendCapability: () => ({ image: true, attemptable: true }),
    localProvidersOf: () => [],
    httpProvidersOf: () => [],
  }
  const routed = installVisionRoutingRuntime(base, {}, core, {
    store: capabilityStore,
    runtimePerformanceStore: runtimeStore,
  })
  const observed = contextWithVisionRuntimePerformanceRaw(routed, runtimeStore, {
    now,
    observationAllowed: () => routingMode === 'auto',
  })

  observed.tools.register({
    name: 'vision_ocr',
    async execute() {
      await drain(observed.llm.stream({ provider: 'p', model: 'm' }))
      return 'ok'
    },
  })

  assert.equal(await registered.get('vision_ocr').execute({}, { agent: { session: {} } }), 'ok')
  assert.equal(runtimeStore.get('p/m'), undefined)

  routingMode = 'auto'
  assert.equal(await registered.get('vision_ocr').execute({}, { agent: { session: {} } }), 'ok')
  assert.equal(runtimeStore.get('p/m').runtimeLatencyMsByAxis.ocr, 350)
  assert.equal(runtimeStore.get('p/m').sampleCountByAxis.ocr, 1)

  routingMode = 'ordered'
  assert.equal(await registered.get('vision_ocr').execute({}, { agent: { session: {} } }), 'ok')
  assert.equal(runtimeStore.get('p/m').sampleCountByAxis.ocr, 1)
})

test('property: default performance identity tracks registered deployment kind without custom resolver', () => {
  fc.assert(fc.property(fc.array(fc.constantFrom('AdapterA', 'AdapterB', 'AdapterC'), { minLength: 2, maxLength: 30 }), kinds => {
    let adapterKind
    const ctx = {
      get() { return undefined },
      llm: { registration() { return { adapter: { constructor: { name: adapterKind } } } } },
    }
    const store = createVisionRuntimePerformanceStore({ context: ctx, now: () => 1000, minSamples: 1, maxSamples: 8 })
    const expected = new Map()
    const identities = new Map()
    for (let i = 0; i < kinds.length; i++) {
      adapterKind = kinds[i]
      const identity = runtimePerformanceIdentityFor(ctx, 'p/m')
      assert.equal(typeof identity, 'string')
      if (identities.has(adapterKind)) assert.equal(identity, identities.get(adapterKind))
      else {
        assert.ok(![...identities.values()].includes(identity))
        identities.set(adapterKind, identity)
      }
      const prior = expected.get(adapterKind) ?? []
      const before = store.get('p/m')
      assert.equal(before?.sampleCountByAxis.ocr ?? 0, prior.length)
      const next = [...prior, i + 1].slice(-8)
      assert.equal(store.record('p/m', 'ocr', i + 1), true)
      expected.set(adapterKind, next)
      const actual = store.get('p/m')
      assert.equal(actual.sampleCountByAxis.ocr, next.length)
      const middle = Math.floor(next.length / 2)
      const median = next.length % 2 ? next[middle] : (next[middle - 1] + next[middle]) / 2
      assert.equal(actual.runtimeLatencyMsByAxis.ocr, median)
    }
  }), { numRuns: 100, seed: 370 })
})

test('property: valid long provider/model identities never alias or clear another deployment', () => {
  fc.assert(fc.property(fc.constantFrom('a', 'x', 'z'), fc.integer({ min: 1, max: 512 }),
    fc.integer({ min: 1, max: 100000 }), (ch, providerLength, latency) => {
      const provider = ch.repeat(providerLength)
      const modelPrefix = ch.repeat(511)
      const a = provider + '/' + modelPrefix + 'a'
      const b = provider + '/' + modelPrefix + 'b'
      const store = createVisionRuntimePerformanceStore({ now: () => 1000, minSamples: 1 })
      assert.equal(store.record(a, 'ocr', latency), true)
      assert.equal(store.get(b), undefined)
      assert.equal(store.record(b, 'ocr', latency + 1), true)
      assert.equal(store.get(a).runtimeLatencyMsByAxis.ocr, latency)
      assert.equal(store.get(b).runtimeLatencyMsByAxis.ocr, latency + 1)
      store.clear(a)
      assert.equal(store.get(a), undefined)
      assert.equal(store.get(b).runtimeLatencyMsByAxis.ocr, latency + 1)
    }), { numRuns: 100, seed: 371 })
})

test('bounded model: runtime observation publication requires stable identity, live authority and no failure', async () => {
  // Exhaust the finite product of dispatch and publication conditions against
  // the real wrapper/store, not a duplicate implementation of the guard.
  const keys = ['same', 'different', 'unresolved']
  const outcomes = ['stop', 'error', 'aborted', 'throw-after-stop', 'no-finish']
  for (const allowedAtStart of [false, true]) {
    for (const allowedAtEnd of [false, true]) {
      for (const identityChange of keys) {
        for (const cancelled of [false, true]) {
          for (const outcome of outcomes) {
            const context = { identity: 'A' }
            let allowed = allowedAtStart
            const now = clock()
            const controller = new AbortController()
            const store = createVisionRuntimePerformanceStore({
              now, minSamples: 1, identityResolver: () => context.identity,
            })
            const base = { llm: { async *stream() {
              now.advance(25)
              allowed = allowedAtEnd
              if (identityChange === 'different') context.identity = 'B'
              if (identityChange === 'unresolved') context.identity = undefined
              if (cancelled) controller.abort()
              if (outcome === 'no-finish') return
              yield { type: 'finish', reason: { kind: outcome === 'throw-after-stop' ? 'stop' : outcome } }
              if (outcome === 'throw-after-stop') throw Error('late stream error')
            } } }
            const wrapped = contextWithVisionRuntimePerformanceRaw(base, store, {
              now, observationAllowed: () => allowed,
            })
            const execute = () => withVisionRuntimePerformanceScope('vision_ocr', {}, () =>
              drain(wrapped.llm.stream({ provider: 'p', model: 'm', signal: controller.signal })))
            if (outcome === 'throw-after-stop') await assert.rejects(execute(), /late stream error/)
            else await execute()
            const expected = allowedAtStart && allowedAtEnd && identityChange === 'same' &&
              !cancelled && outcome === 'stop'
            assert.equal(store.get('p/m')?.runtimeLatencyMsByAxis.ocr, expected ? 25 : undefined,
              JSON.stringify({ allowedAtStart, allowedAtEnd, identityChange, cancelled, outcome }))
            context.identity = 'A'
            assert.equal(store.get('p/m')?.sampleCountByAxis.ocr ?? 0, expected ? 1 : 0)
          }
        }
      }
    }
  }
})

test('property: dispatch identity cannot publish into a different backend partition', () => {
  fc.assert(fc.property(fc.constantFrom('A', 'B', 'C'), fc.constantFrom('A', 'B', 'C', undefined),
    fc.integer({ min: 0, max: 100000 }), (initial, final, latency) => {
      const context = { identity: initial }
      const store = createVisionRuntimePerformanceStore({
        context, identityResolver: (_key, ctx) => ctx.identity, minSamples: 1,
      })
      const witness = store.captureBackendIdentity('p/m')
      assert.equal(typeof witness, 'string')
      context.identity = final
      assert.equal(store.record('p/m', 'ocr', latency, 1000, witness), initial === final)
      assert.equal(store.get('p/m', 1000)?.runtimeLatencyMsByAxis.ocr, initial === final ? latency : undefined)
      context.identity = initial
      assert.equal(store.get('p/m', 1000)?.runtimeLatencyMsByAxis.ocr, initial === final ? latency : undefined)
    }), { numRuns: 200, seed: 9371 })
})
