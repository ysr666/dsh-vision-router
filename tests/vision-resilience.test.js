// Regression suite for the vision failure chain: one broken backend (401 /
// 429 / outage) must never turn a text conversation into minutes of repeated
// vision tool calls. Covers the requested Test 1–Test 10 scenarios plus unit
// coverage for the pure resilience primitives.

import { test } from 'node:test'
import { sessionIdentityOf } from '../lib/session-affinity.js'
import { runWithVisionTurnBudget } from '../lib/turn-budget-context.js'
import assert from 'node:assert/strict'
import {
  classifyVisionFailure,
  createDeadline,
  combineSignals,
  createVisionCircuitBreaker,
  createVisionTurnMemory,
  buildVisionFailure,
  ensureSentencePunctuation,
  resultCodeForKinds,
  qwenKeyEndpointHint,
  VISION_RESULT_CODES,
  Config,
  apply,
} from '../index.js'

// ── pure primitives ────────────────────────────────────────────────────────

test('wire-invalid DSH session ids remain isolated in internal turn memory', () => {
  const memory = createVisionTurnMemory()
  const a = sessionIdentityOf({ id: 'A'.repeat(513) })
  const b = sessionIdentityOf({ id: 'B'.repeat(513) })
  const scopeA = `${a}:1`
  const scopeB = `${b}:1`
  assert.notEqual(scopeA, scopeB)
  memory.bindSession(a, scopeA)
  memory.record(scopeA, 'backend-a', 'INVALID_REQUEST')
  memory.markAllFailed(scopeA)
  memory.bindSession(b, scopeB)
  assert.equal(memory.allFailed(scopeB), false)
  assert.deepEqual(memory.attempted(scopeB), [])
})

test('classifyVisionFailure maps status, codes and prose into the shared taxonomy', () => {
  const auth = new Error('qwen-token-plan-cn/qwen3.6-flash: 401 Invalid API-key provided')
  auth.status = 401
  assert.equal(classifyVisionFailure(auth).kind, 'AUTH')
  assert.equal(classifyVisionFailure(auth).retryableProvider, false)

  const rate = new Error('429 rate limited')
  rate.providerRetryAfterMs = 3000
  const rateKind = classifyVisionFailure(rate)
  assert.equal(rateKind.kind, 'RATE_LIMIT')
  assert.equal(rateKind.retryAfterMs, 3000)
  assert.equal(rateKind.retryableProvider, false)

  assert.equal(classifyVisionFailure(new Error('The operation timed out')).kind, 'TIMEOUT')
  assert.equal(classifyVisionFailure(new Error('socket hang up')).kind, 'NETWORK')
  assert.equal(classifyVisionFailure(new Error('HTTP 502 Bad Gateway')).kind, 'SERVER')
  assert.equal(classifyVisionFailure(new Error('model does not support image input')).kind, 'INVALID_REQUEST')
  assert.equal(classifyVisionFailure(new Error('insufficient credits')).kind, 'QUOTA')
  assert.equal(classifyVisionFailure(new Error('whatever else')).kind, 'OTHER')

  // AbortError from a deadline signal is a TIMEOUT, not a mystery failure.
  const abort = new Error('aborted')
  abort.name = 'AbortError'
  assert.equal(classifyVisionFailure(abort).kind, 'TIMEOUT')

  // LlmError-style branded codes win over prose.
  const coded = new Error('some prose')
  coded.code = 'AUTH'
  assert.equal(classifyVisionFailure(coded).kind, 'AUTH')
})

test('issue #791 unbranded HTTP 5xx is SERVER, not OTHER, without false-positive token counts', () => {
  for (const value of [
    'HTTP 550 upstream gateway rejected the visual request',
    'request failed with status code 550',
    'response failed with status 520',
    'status: 599',
    'HTTP/2 551 bad model gateway',
    'HTTP/1.1 550 server failure',
    'HTTP\t550 upstream error',
    'HTTP status: 520',
    'HTTP 550 upstream gateway timed out during authentication',
    'HTTP 503 gateway rate limited by an upstream proxy',
  ]) {
    assert.equal(classifyVisionFailure(new Error(value)).kind, 'SERVER', value)
  }
  assert.equal(classifyVisionFailure(new Error('HTTP 550 upstream gateway timed out')).status, 550)
  // An attacker-controlled adapter error containing a huge whitespace run
  // must not induce catastrophic regex backtracking or accidentally classify
  // the unanchored number as an HTTP status.
  assert.equal(classifyVisionFailure(new Error('HTTP' + ' '.repeat(100_000) + '550')).kind, 'OTHER')
  assert.equal(classifyVisionFailure(new Error('HTTP 550' + ' '.repeat(100_000))).kind, 'SERVER')
  assert.equal(classifyVisionFailure(new Error('HTTP 5500')).kind, 'OTHER')
  assert.equal(classifyVisionFailure(new Error('preHTTP 550')).kind, 'OTHER')
  assert.equal(classifyVisionFailure(new Error('image contains 550 tokens')).kind, 'OTHER')
  assert.equal(classifyVisionFailure(new Error('status: 429')).kind, 'RATE_LIMIT')
  assert.equal(classifyVisionFailure(new Error('HTTP 404')).kind, 'INVALID_REQUEST')
  const authWins = new Error('HTTP 550')
  authWins.code = 'AUTH'
  assert.equal(classifyVisionFailure(authWins).kind, 'AUTH')
})

test('issue #791 untrusted status fields do not throw or spoof unrelated errors', () => {
  const weird = new Error('unrecognized adapter error')
  weird.status = Symbol('bad')
  assert.equal(classifyVisionFailure(weird).kind, 'OTHER')
  const nested = new Error('adapter request failed')
  nested.response = { status: 550 }
  assert.equal(classifyVisionFailure(nested).kind, 'SERVER')
  assert.equal(classifyVisionFailure(nested).status, 550)
  const statusCode = new Error('adapter failed')
  statusCode.statusCode = 503
  assert.equal(classifyVisionFailure(statusCode).status, 503)
  const throwing = new Error('opaque adapter error')
  Object.defineProperty(throwing, 'providerRetryAfterMs', { get() { throw new Error('secret getter') } })
  Object.defineProperty(throwing, 'status', { get() { throw new Error('status getter') } })
  assert.equal(classifyVisionFailure(throwing).kind, 'OTHER')
  assert.equal(classifyVisionFailure(throwing).retryAfterMs, undefined)
})

test('createDeadline shares one budget across sequential stages', async () => {
  const deadline = createDeadline(300)
  const first = deadline.remaining()
  assert.ok(first > 0 && first <= 300)
  assert.equal(deadline.expired(), false)
  await new Promise((resolve) => setTimeout(resolve, 350))
  assert.equal(deadline.expired(), true)
  assert.equal(deadline.remaining(), 0)
  // An expired deadline yields an immediately-aborting signal. (Race it with a
  // ref'd timer: on Node <=22 the AbortSignal.timeout timer itself is unref'd,
  // so with an otherwise-empty loop the test must keep the loop alive.)
  const signal = deadline.signal()
  await Promise.race([
    new Promise((resolve) => {
      if (signal.aborted) return resolve()
      signal.addEventListener('abort', resolve, { once: true })
    }),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ])
  assert.equal(signal.aborted, true)
})

test('combineSignals returns undefined / single / combined signals', () => {
  assert.equal(combineSignals(undefined, null), undefined)
  const single = AbortSignal.timeout(5000)
  assert.equal(combineSignals(single), single)
  const combined = combineSignals(AbortSignal.timeout(5000), AbortSignal.timeout(5000))
  assert.ok(combined !== undefined)
  assert.equal(combined.aborted, false)
})

test('circuit breaker: AUTH trips until the credential fingerprint changes', () => {
  const breaker = createVisionCircuitBreaker()
  const key = 'qwen-a/qwen3.6-flash'
  const scope = 's1:1'
  breaker.record(key, 'fp-old-key', { kind: 'AUTH' }, scope)
  // Same credential: blocked.
  assert.equal(breaker.inspect(key, 'fp-old-key', scope).blocked, true)
  // Credential changed: released (regardless of the turn scope).
  assert.equal(breaker.inspect(key, 'fp-new-key', scope).blocked, false)
  assert.equal(breaker.inspect(key, 'fp-new-key', 's1:2').blocked, false)
  // Tripped again under the new credential: blocked again everywhere.
  breaker.record(key, 'fp-new-key', { kind: 'AUTH' }, scope)
  assert.equal(breaker.inspect(key, 'fp-new-key', scope).blocked, true)
  assert.equal(breaker.inspect(key, 'fp-new-key', 's1:2').blocked, true)
})

test('circuit breaker: AUTH trip expires after the TTL for unobservable credentials', () => {
  let now = 0
  const breaker = createVisionCircuitBreaker({ now: () => now, authTripTtlMs: 600000 })
  breaker.record('p/m', 'unresolved', { kind: 'AUTH' }, 's1:1')
  assert.equal(breaker.inspect('p/m', 'unresolved', 's1:1').blocked, true)
  now = 600001
  assert.equal(breaker.inspect('p/m', 'unresolved', 's1:1').blocked, false)
})

test('circuit breaker: 429 applies a Retry-After cooldown, then releases', () => {
  let now = 0
  const breaker = createVisionCircuitBreaker({ now: () => now })
  breaker.record('p/m', 'fp', { kind: 'RATE_LIMIT', retryAfterMs: 5000 }, 's1:1')
  assert.equal(breaker.inspect('p/m', 'fp', 's1:1').blocked, true)
  assert.equal(breaker.inspect('p/m', 'fp', 's1:1').reason, 'rate-limit')
  now = 4999
  assert.equal(breaker.inspect('p/m', 'fp', 's1:1').blocked, true)
  now = 5001
  assert.equal(breaker.inspect('p/m', 'fp', 's1:1').blocked, false)
})

test('circuit breaker: turn-scoped trips only block inside their own turn', () => {
  const breaker = createVisionCircuitBreaker()
  breaker.record('p/m', 'fp', { kind: 'INVALID_REQUEST' }, 's1:1')
  assert.equal(breaker.inspect('p/m', 'fp', 's1:1').blocked, true)
  assert.equal(breaker.inspect('p/m', 'fp', 's1:2').blocked, false)
})

test('turn memory marks allFailed and answers later calls instantly', () => {
  const memory = createVisionTurnMemory()
  assert.equal(memory.allFailed('s1:1'), false)
  memory.record('s1:1', 'p/m', 'AUTH')
  memory.markAllFailed('s1:1')
  assert.equal(memory.allFailed('s1:1'), true)
  // A new turn is a fresh scope.
  assert.equal(memory.allFailed('s1:2'), false)
  assert.deepEqual(memory.attempted('s1:1'), [{ backend: 'p/m', kind: 'AUTH' }])
})

test('resultCodeForKinds picks the dominant failure code', () => {
  assert.equal(resultCodeForKinds(['AUTH']), VISION_RESULT_CODES.AUTH_FAILED)
  assert.equal(resultCodeForKinds(['RATE_LIMIT']), VISION_RESULT_CODES.RATE_LIMITED)
  assert.equal(resultCodeForKinds(['TIMEOUT']), VISION_RESULT_CODES.TIMEOUT)
  assert.equal(resultCodeForKinds(['AUTH', 'RATE_LIMIT']), VISION_RESULT_CODES.BACKEND_UNAVAILABLE)
})

test('buildVisionFailure carries retryable:false and explicit code', () => {
  const failure = buildVisionFailure({
    code: VISION_RESULT_CODES.BACKEND_UNAVAILABLE_THIS_TURN,
    reason: 'x',
    attempted: [{ backend: 'p/m', kind: 'AUTH' }],
  })
  assert.equal(failure.ok, false)
  assert.equal(failure.retryable, false)
  assert.equal(failure.code, VISION_RESULT_CODES.BACKEND_UNAVAILABLE_THIS_TURN)
  assert.ok(failure.advice.includes('Do NOT call vision_describe'))
})

test('ensureSentencePunctuation never doubles an existing adapter sentence mark', () => {
  assert.equal(ensureSentencePunctuation('adapter failed.'), 'adapter failed.')
  assert.equal(ensureSentencePunctuation('adapter failed'), 'adapter failed.')
  assert.equal(ensureSentencePunctuation('adapter failed!'), 'adapter failed!')
  assert.equal(ensureSentencePunctuation('适配器失败。'), '适配器失败。')
})

test('qwenKeyEndpointHint flags Token Plan key/endpoint mismatches without hardcoding providers', () => {
  const tokenPlanKey = qwenKeyEndpointHint('https://dashscope.aliyuncs.com/compatible-mode/v1', 'sk-sp-abc')
  assert.ok(tokenPlanKey.includes('Token Plan'), tokenPlanKey)
  const standardKey = qwenKeyEndpointHint('https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1', 'sk-abc')
  assert.ok(standardKey.includes('Token Plan'), standardKey)
  // Matching pairs and irrelevant providers produce no hint.
  assert.equal(qwenKeyEndpointHint('https://token-plan.example.com/v1', 'sk-sp-abc'), '')
  assert.equal(qwenKeyEndpointHint('https://api.openai.com/v1', 'sk-abc'), '')
  assert.equal(qwenKeyEndpointHint('https://dashscope.aliyuncs.com/compatible-mode/v1', ''), '')
})

// ── harness-shaped integration mock ─────────────────────────────────────────

const PNG = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
const IMG_ID = `sha256:${'a'.repeat(64)}`

const DEFAULT_CHANNEL_PROFILES = {
  'qwen-a': {
    api: 'openai-completions',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: 'QWEN_A_KEY',
  },
  'qwen-b': {
    api: 'openai-completions',
    baseURL: 'https://token-plan.example.cn/compatible-mode/v1',
    apiKeyEnv: 'QWEN_B_KEY',
  },
  'qwen-c': {
    api: 'openai-completions',
    baseURL: 'https://c.example/v1',
    apiKeyEnv: 'QWEN_C_KEY',
  },
}

/**
 * A harness-shaped ctx where the vision chain pairs are first-class mock
 * adapters whose stream behavior is scripted per `${provider}/${model}`:
 *   'text:<value>'        -> succeed with that text
 *   'fail:401 <message>'  -> error finish with an auth failure
 *   'fail:429 <message>'  -> error finish with a rate-limit failure
 *   'fail:503 <message>'  -> error finish with a server failure
 *   'hang'                -> wait until the signal aborts, then reject
 */
function mockVisionCtx({ key = 'sk-first', behaviors = {}, channelProfiles = DEFAULT_CHANNEL_PROFILES } = {}) {
  const adapters = new Map()
  const registrations = new Map()
  const tools = []
  const skills = []
  const on = new Map()
  const calls = new Map() // backendKey -> number of stream attempts
  let currentKey = key
  let attachmentSeq = 0
  let seamConfig = {}

  const passThrough = (provider) => ({
    providerInfo: (p) => ({ id: p, name: p }),
    providerRetryPolicy: () => undefined,
    listModels: async () => [],
    resolveModel: async (p, m) => ({
      provider: p,
      id: m,
      name: m,
      inputModalities: ['text', 'image'],
      context: { contextWindow: 128000 },
    }),
  })

  const llm = {
    registerAdapter(providers, adapter) {
      for (const provider of providers) {
        if (adapters.has(provider)) {
          const error = new Error(`an adapter for provider "${provider}" is already registered`)
          error.code = 'DUPLICATE_ADAPTER'
          throw error
        }
      }
      for (const provider of providers) {
        adapters.set(provider, adapter)
        registrations.set(provider, { adapter, retryPolicy: adapter.providerRetryPolicy(provider) })
      }
      const handle = () => {}
      handle.replace = () => {}
      return handle
    },
    registration(provider) {
      const hit = registrations.get(provider)
      if (hit === undefined) throw new Error(`no adapter registered for provider "${provider}"`)
      return hit
    },
    registerConfigurableProviders: () => ({ replace: () => {} }),
    listProviders() {
      return [...registrations.entries()].map(([provider, registration]) => {
        let info
        try {
          info = registration.adapter.providerInfo ? registration.adapter.providerInfo(provider) : undefined
        } catch {
          info = undefined
        }
        return { id: provider, name: info && info.name ? info.name : provider }
      })
    },
    async listModels(provider) {
      const hit = registrations.get(provider)
      if (hit === undefined || typeof hit.adapter.listModels !== 'function') return []
      return hit.adapter.listModels(provider)
    },
    async resolveModelInfo(provider, model) {
      return {
        provider,
        id: model,
        name: model,
        inputModalities: ['text', 'image'],
        context: { contextWindow: 128000 },
      }
    },
    async prepareCall(config, signal) {
      signal?.throwIfAborted()
      const info = await this.resolveModelInfo(config.provider, config.model)
      signal?.throwIfAborted()
      return {
        config: Object.freeze({ ...config }),
        inputModalities: info.inputModalities === undefined ? undefined : Object.freeze([...info.inputModalities]),
        stream: (options) => this.stream(options),
      }
    },
    async *stream(options) {
      // Mirror the real llm service: a registered adapter with its own stream
      // serves the route (used by the wrapper-parity test); otherwise the
      // behavior router decides the outcome.
      const registration = registrations.get(options.provider)
      if (registration && typeof registration.adapter.stream === 'function') {
        yield* registration.adapter.stream(options)
        return
      }
      const backendKey = `${options.provider}/${options.model}`
      calls.set(backendKey, (calls.get(backendKey) ?? 0) + 1)
      const behavior = behaviors[backendKey] ?? 'text:ok'
      if (behavior === 'hang') {
        await new Promise((_resolve, reject) => {
          const signal = options.signal
          // Keepalive: on Node <=22 the AbortSignal.timeout timers are unref'd,
          // so an otherwise-empty event loop would let the test runner cancel
          // the pending test before the deadline fires. One ref'd timer keeps
          // the loop alive until either the abort lands or the safety fires.
          const keepalive = setTimeout(
            () => reject(new Error('test hang safety timeout (no abort signal fired)')),
            30000,
          )
          const onAbort = () => {
            clearTimeout(keepalive)
            reject(signal.reason ?? new DOMException('The operation was aborted', 'AbortError'))
          }
          if (signal === undefined) return
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort, { once: true })
        })
        return
      }
      if (behavior === 'refusal-finish' || behavior === 'refusal-throw') {
        const failure = { code: 'CONTENT_REFUSED', message: 'Content policy declined' }
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'UNCOMMITTED_PARTIAL' }
        yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 5, totalTokens: 17 } }
        if (behavior === 'refusal-throw') throw Object.assign(new Error(failure.message), failure)
        yield { type: 'finish', reason: { kind: 'error', failure } }
        return
      }
      if (behavior.startsWith('fail:')) {
        const message = behavior.slice('fail:'.length)
        const code = /\b401\b/.test(message) ? 'AUTH' : /\b429\b/.test(message) ? 'RATE_LIMIT' : 'SERVER'
        yield {
          type: 'finish',
          reason: { kind: 'error', failure: { message, code } },
        }
        return
      }
      const text = behavior.startsWith('text:') ? behavior.slice('text:'.length) : behavior
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }

  // The configured chain providers exist as registered (text-capable)
  // channels before apply() runs — like real pi-ai routes.
  for (const provider of Object.keys(channelProfiles)) {
    llm.registerAdapter([provider], passThrough(provider))
  }

  const ctx = {
    get(name) {
      if (name === 'settings') {
        return {
          get: (ns) => (ns === 'llm-pi-ai' ? { providers: channelProfiles } : undefined),
        }
      }
      if (name === 'credentials') {
        return { resolve: async () => ({ value: currentKey }) }
      }
      if (name === 'attachments') {
        return {
          async readImage() {
            return { data: PNG, ref: { attachmentId: `att-${attachmentSeq}`, mediaType: 'image/png' } }
          },
          async saveImage() {
            attachmentSeq += 1
            return { attachmentId: `att-${attachmentSeq}`, mediaType: 'image/png' }
          },
        }
      }
      if (name === 'skills') {
        return {
          register: (skill) => {
            skills.push(skill)
            return () => {}
          },
        }
      }
      if (name === 'webServer') return { effect: () => () => {} }
      return undefined
    },
    logger: { warn() {}, info() {}, error() {} },
    effect(fn) {
      if (typeof fn === 'function') fn()
      return () => {}
    },
    on(event, handler) {
      on.set(event, handler)
    },
    inject(_deps, callback) {
      // settings seam: after apply() the resolved settings document wins —
      // mirror that by feeding the test's apply config back.
      const scope = {
        get: () => ({ ...Config({}), ...seamConfig }),
        watch: () => {},
      }
      callback({
        settings: { register: () => scope },
        effect: () => () => {},
      })
    },
    tools: {
      register(def) {
        tools.push(def)
        return () => {}
      },
    },
    llm,
  }

  return {
    ctx,
    adapters,
    registrations,
    tools,
    skills,
    on,
    calls,
    behaviors,
    setKey: (value) => {
      currentKey = value
    },
    setSeamConfig: (config) => {
      seamConfig = config
    },
  }
}

const fakeSession = (turn = 1) => ({
  id: 's1',
  events: [{ type: 'turn/start', data: { turn } }],
})

const firePreStep = async (mock, turn = 1) => {
  const handler = mock.on.get('agent/pre-step')
  assert.ok(handler, 'agent/pre-step handler must be registered')
  return handler(
    {
      agent: { session: fakeSession(turn) },
      turn,
    },
    async () => ({
      kind: 'ok',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
            { type: 'text', text: '这是谁' },
          ],
        },
      ],
    }),
  )
}

const visionConfig = (overrides = {}) =>
  Config({
    freeFallback: false,
    routing: false,
    visionTaskTimeoutMs: 20000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
    ...overrides,
  })

const applyAndMount = async (config, mockOptions = {}) => {
  const mock = mockVisionCtx(mockOptions)
  mock.setSeamConfig(config)
  apply(mock.ctx, config)
  await firePreStep(mock)
  return mock
}

const findTool = (mock, name) => mock.tools.find((def) => def.name === name)

const runDescribe = async (mock, extra = {}, turn = 1) => {
  const tool = findTool(mock, 'vision_describe')
  assert.ok(tool, 'vision_describe must be mounted')
  return tool.execute(
    { attachmentIds: [IMG_ID], question: '这是谁', ...extra },
    { agent: { session: fakeSession(turn) } },
  )
}

// ── Test 1: 401 provider trip ──────────────────────────────────────────────

test('Test 1: a 401 provider is tried exactly once and the next backend takes over', async () => {
  const mock = await applyAndMount(visionConfig(), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'fail:401 Invalid API-key provided',
      'qwen-b/qwen3.6-plus': 'text:一个年轻男性在舞台上',
    },
  })
  const result = await runDescribe(mock)
  assert.match(result, /年轻男性/)
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
})

test('invalid JSON is not cached and falls through to the next backend', async () => {
  const mock = await applyAndMount(visionConfig(), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'text:not-json',
      'qwen-b/qwen3.6-plus': 'text:{"summary":"fallback backend succeeded"}',
    },
  })
  const result = JSON.parse(await runDescribe(mock, { json: true }))
  assert.equal(result.summary, 'fallback backend succeeded')
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 2, 'initial answer + one correction retry')
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)

  // The malformed provider is turn-scoped by the breaker, while the successful
  // answer itself may be cached. A distinct question proves no stale failure
  // string can short-circuit a later request.
  const tool = findTool(mock, 'vision_describe')
  const second = JSON.parse(await tool.execute(
    { attachmentIds: [IMG_ID], question: 'different structured question', json: true },
    { agent: { session: fakeSession(1) } },
  ))
  assert.equal(second.summary, 'fallback backend succeeded')
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 2, 'breaker skips malformed backend for the turn')
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 2)
})

// ── Test 2: repeated vision_describe must not re-hit the tripped 401 ───────

test('Test 2: a second vision_describe in the same turn skips the tripped provider and fails fast', async () => {
  const mock = await applyAndMount(visionConfig(), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'fail:401 Invalid API-key provided',
      'qwen-b/qwen3.6-plus': 'fail:503 Service Unavailable',
    },
  })
  const first = JSON.parse(await runDescribe(mock))
  assert.equal(first.ok, false)
  assert.equal(first.retryable, false)
  assert.equal(first.code, VISION_RESULT_CODES.BACKEND_UNAVAILABLE)
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)

  const started = Date.now()
  const second = JSON.parse(await runDescribe(mock))
  assert.equal(second.ok, false)
  assert.equal(second.retryable, false)
  assert.equal(second.code, VISION_RESULT_CODES.BACKEND_UNAVAILABLE_THIS_TURN)
  // No network attempt at all for the second call.
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  assert.ok(Date.now() - started < 2000, 'the turn-memory fast path must not wait')
})

// ── Test 3: 429 trip ───────────────────────────────────────────────────────

test('Test 3: a 429 provider is not retried and the next backend takes over', async () => {
  const mock = await applyAndMount(
    visionConfig({ cache: false }),
    {
      behaviors: {
        'qwen-a/qwen3.6-flash': 'fail:429 rate limited',
        'qwen-b/qwen3.6-plus': 'text:另一个后端成功了',
      },
    },
  )
  const result = await runDescribe(mock)
  assert.match(result, /另一个后端/)
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  // The 429 cooldown keeps A blocked: a second describe in the same turn must
  // not call A again even though B gets another shot (cache is off).
  const again = await runDescribe(mock)
  assert.match(again, /另一个后端/)
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 2)
})

// ── Test 4: all backends failed → classified result, no infinite retry ─────

test('Test 4: 401 + 429 + timeout produce one classified result instead of a retry storm', async () => {
  const mock = await applyAndMount(
    visionConfig({
      visionTaskTimeoutMs: 1000,
      providers: [
        { provider: 'qwen-a', model: 'qwen3.6-flash' },
        { provider: 'qwen-b', model: 'qwen3.6-plus' },
        { provider: 'qwen-c', model: 'qwen3.6-max' },
      ],
    }),
    {
      behaviors: {
        'qwen-a/qwen3.6-flash': 'fail:401 Invalid API-key provided',
        'qwen-b/qwen3.6-plus': 'fail:429 rate limited',
        'qwen-c/qwen3.6-max': 'hang',
      },
    },
  )
  const started = Date.now()
  const parsed = JSON.parse(await runDescribe(mock))
  assert.equal(parsed.ok, false)
  assert.equal(parsed.retryable, false)
  // Mixed kinds collapse to the generic unavailable code; each provider was
  // attempted exactly once.
  assert.equal(parsed.code, VISION_RESULT_CODES.BACKEND_UNAVAILABLE)
  assert.deepEqual(
    parsed.attemptedProviders.map((entry) => entry.kind),
    ['AUTH', 'RATE_LIMIT', 'TIMEOUT'],
  )
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  assert.equal(mock.calls.get('qwen-c/qwen3.6-max'), 1)
  // The hanging provider was cut by the deadline, not left to run forever.
  assert.ok(Date.now() - started < 10000, `tool took ${Date.now() - started}ms`)
})


test('cold attachmentIds preflight cannot outlive the configured vision task deadline', async () => {
  const config = visionConfig({
    freeFallback: false,
    cache: false,
    visionTaskTimeoutMs: 1000,
    providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
  })
  const mock = mockVisionCtx()
  const originalGet = mock.ctx.get.bind(mock.ctx)
  let observationCalls = 0
  let observedSignal
  mock.ctx.get = (name) => {
    if (name === 'sessionQuery') {
      return {
        observeSession(_id, options) {
          observationCalls++
          observedSignal = options.signal
          // The old Host is allowed to ignore AbortSignal completely.
          return new Promise(() => {})
        },
      }
    }
    return originalGet(name)
  }
  mock.setSeamConfig(config)
  apply(mock.ctx, config)
  await firePreStep(mock)

  const tool = findTool(mock, 'vision_describe')
  let safetyTimer
  const started = Date.now()
  try {
    const result = await Promise.race([
      tool.execute(
        { attachmentIds: ['sha256:' + 'a'.repeat(64)], question: 'inspect' },
        { agent: { session: { id: 'isolated-stale-session', events: [], deriveMessages: () => [] } } },
      ),
      new Promise((_, reject) => {
        safetyTimer = setTimeout(() => reject(new Error('preflight remained stuck past 3s')), 3000)
      }),
    ])
    const failed = JSON.parse(result)
    assert.equal(failed.ok, false)
    assert.equal(failed.code, VISION_RESULT_CODES.TIMEOUT)
    assert.equal(failed.retryable, false)
    assert.equal(observationCalls, 1)
    assert.equal(observedSignal?.aborted, true)
    assert.ok(Date.now() - started < 2700, 'preflight timeout must not be delayed until the Host watchdog')
    assert.equal(mock.calls.get('qwen-a/qwen3.6-flash') ?? 0, 0, 'no backend call after preflight timeout')
  } finally {
    clearTimeout(safetyTimer)
  }
})

// ── Test 5: total task deadline ────────────────────────────────────────────

test('cancelled ambient vision budget propagates AbortError instead of poisoning backend failure memory', async () => {
  const mock = await applyAndMount(
    visionConfig({
      visionTaskTimeoutMs: 20_000,
      providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
    }),
    { behaviors: { 'qwen-a/qwen3.6-flash': 'hang' } },
  )
  const tool = findTool(mock, 'vision_describe')
  const controller = new AbortController()
  const started = Date.now()
  const pending = runWithVisionTurnBudget({ signal: controller.signal }, () =>
    tool.execute(
      { attachmentIds: [IMG_ID], question: 'cancel this visual request' },
      { agent: { session: fakeSession(1) } },
    ),
  )
  await new Promise((resolve) => setImmediate(resolve))
  controller.abort()
  // An explicit Host/user abort is not a provider TIMEOUT. Do not turn a
  // cancelled request into an all-failed memo or poison subsequent retries.
  await assert.rejects(pending, { name: 'AbortError' })
  assert.ok(Date.now() - started < 1500, 'ambient cancellation must reach the provider instead of waiting for the 20s task timeout')
})

test('explicit Host execution signal reaches the backend and cancels it without poisoning failures', async () => {
  const backend = 'qwen-a/qwen3.6-flash'
  const mock = await applyAndMount(
    visionConfig({
      visionTaskTimeoutMs: 20_000,
      providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
    }),
    { behaviors: { [backend]: 'hang' } },
  )
  const tool = findTool(mock, 'vision_describe')
  const originalStream = mock.ctx.llm.stream.bind(mock.ctx.llm)
  let notifyEntered
  const entered = new Promise((resolve) => { notifyEntered = resolve })
  let observedSignal
  mock.ctx.llm.stream = async function* (options) {
    observedSignal = options.signal
    notifyEntered()
    yield* originalStream(options)
  }

  const controller = new AbortController()
  const started = Date.now()
  const pending = tool.execute(
    { attachmentIds: [IMG_ID], question: 'cancel this provider request' },
    { agent: { session: fakeSession(1) }, signal: controller.signal },
  )
  let safetyTimer
  try {
    await Promise.race([
      entered,
      new Promise((_, reject) => {
        safetyTimer = setTimeout(() => reject(new Error('the backend never started')), 3000)
      }),
    ])
  } finally {
    clearTimeout(safetyTimer)
  }
  const reason = new DOMException('Host user cancellation', 'AbortError')
  controller.abort(reason)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(observedSignal?.aborted, true, 'Host cancellation must reach the transport')
  assert.ok(Date.now() - started < 1500, 'do not wait for the configured 20s deadline')
  // Explicit cancellation is not an outage; a healthy next turn must run.
  mock.behaviors[backend] = 'text:HEALTHY_AFTER_HOST_CANCEL'
  const next = await tool.execute(
    { attachmentIds: [IMG_ID], question: 'different question after cancellation' },
    { agent: { session: fakeSession(2) } },
  )
  assert.match(next, /HEALTHY_AFTER_HOST_CANCEL/)
})

test('Test 5: hanging backends cannot multiply the task wall-clock', async () => {
  const mock = await applyAndMount(
    visionConfig({
      visionTaskTimeoutMs: 1000,
      providers: [
        { provider: 'qwen-a', model: 'qwen3.6-flash' },
        { provider: 'qwen-b', model: 'qwen3.6-plus' },
        { provider: 'qwen-c', model: 'qwen3.6-max' },
      ],
    }),
    {
      behaviors: {
        'qwen-a/qwen3.6-flash': 'hang',
        'qwen-b/qwen3.6-plus': 'hang',
        'qwen-c/qwen3.6-max': 'hang',
      },
    },
  )
  const started = Date.now()
  const parsed = JSON.parse(await runDescribe(mock))
  const elapsed = Date.now() - started
  // Three serial 120s timeouts would be 360s; the shared 1s budget must win.
  assert.equal(parsed.ok, false)
  assert.equal(parsed.code, VISION_RESULT_CODES.TIMEOUT)
  assert.ok(elapsed < 3000, `whole task took ${elapsed}ms, expected < 3000ms`)
})

// ── Test 6: OCR total budget ───────────────────────────────────────────────

test('Test 6: OCR shares one budget between tesseract and the vision fallback', async () => {
  const mock = await applyAndMount(
    visionConfig({
      ocrTimeoutMs: 1500,
      providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
    }),
    { behaviors: { 'qwen-a/qwen3.6-flash': 'hang' } },
  )
  const ocr = findTool(mock, 'vision_ocr')
  assert.ok(ocr)
  // Force the vision path (no tesseract): the hanging backend must be cut by
  // the shared OCR deadline, not by a fresh 120s request timeout.
  const started = Date.now()
  const out = JSON.parse(
    await ocr.execute({ image: IMG_ID, engine: 'vision' }, { agent: { session: fakeSession() } }),
  )
  const elapsed = Date.now() - started
  assert.equal(out.ok, false)
  assert.equal(out.text, '')
  assert.equal(out.code, VISION_RESULT_CODES.TIMEOUT)
  assert.ok(elapsed < 4000, `OCR tool took ${elapsed}ms, expected < 4000ms`)
})

test('Test 6a: OCR accepts one attachmentIds alias without widening path access', async () => {
  const mock = await applyAndMount(visionConfig(), {
    behaviors: { 'qwen-a/qwen3.6-flash': 'text:alias-ok' },
  })
  const ocr = findTool(mock, 'vision_ocr')
  assert.ok(ocr)
  assert.equal(ocr.parameters.required, undefined)
  assert.equal(ocr.parameters.properties.attachmentIds.minItems, 1)
  assert.equal(ocr.parameters.properties.attachmentIds.maxItems, 1)

  const session = {
    id: 'ocr-alias-session',
    events: [
      {
        type: 'user/message',
        data: {
          role: 'user',
          content: [{
            type: 'image',
            attachment: {
              attachmentId: IMG_ID,
              mediaType: 'image/png',
              bytes: PNG.length,
              width: 1,
              height: 1,
              name: 'upload.png',
            },
          }],
        },
      },
      { type: 'turn/start', data: { turn: 1 } },
    ],
  }
  const exec = { agent: { session } }
  const canonical = JSON.parse(await ocr.execute({ image: IMG_ID, engine: 'vision' }, exec))
  const alias = JSON.parse(await ocr.execute({ attachmentIds: [IMG_ID], engine: 'vision' }, exec))
  assert.deepEqual(alias, canonical)
  assert.equal(alias.engine, 'vision')
  assert.equal(alias.text, 'alias-ok')

  await assert.rejects(
    () => ocr.execute({ engine: 'vision' }, exec),
    /provide one image via image or exactly one uploaded attachment id via attachmentIds/,
  )
  await assert.rejects(
    () => ocr.execute({ image: IMG_ID, attachmentIds: [IMG_ID], engine: 'vision' }, exec),
    /provide exactly one image using image or attachmentIds, not both/,
  )
  await assert.rejects(
    () => ocr.execute({ image: IMG_ID, attachmentIds: [], engine: 'vision' }, exec),
    /provide exactly one image using image or attachmentIds, not both/,
  )
  await assert.rejects(
    () => ocr.execute({ attachmentIds: [IMG_ID, IMG_ID], engine: 'vision' }, exec),
    /provide one image via image or exactly one uploaded attachment id via attachmentIds/,
  )
  await assert.rejects(
    () => ocr.execute({ attachmentIds: ['./local.png'], engine: 'vision' }, exec),
    /provide one image via image or exactly one uploaded attachment id via attachmentIds/,
  )
})

test('Test 6b: tesseract gets a capped slice and the vision fallback the remainder', () => {
  // Direct view of the budget slicing contract used by the OCR tools:
  // tesseract never exceeds 12s and both stages share ONE deadline, so the
  // two timeouts can never stack into a 60s + 120s wait.
  const roomy = createDeadline(30000)
  assert.equal(Math.min(12000, roomy.remaining()), 12000)
  const tight = createDeadline(8000)
  assert.ok(Math.min(12000, tight.remaining()) <= 8000)
  const shared = createDeadline(30000)
  const tesseractSlice = Math.min(12000, shared.remaining())
  assert.ok(tesseractSlice <= shared.remaining())
})


test('long OCR reports potential repeated overlap but preserves real repeats and all source text',async()=>{
  const {default:sharp}=await import('sharp')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const img=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="650"><rect width="600" height="650" fill="white"/><g font-size="22" font-family="sans-serif"><text x="30" y="100">Line 1</text><text x="30" y="300">SHARED 2</text><text x="30" y="350">SHARED 3</text><text x="30" y="530">Line 4</text></g></svg>')).png().toBuffer()
  for(const overlap of [120,0]) {
    const workspace=await mkdtemp(join(tmpdir(),'dvr-audit-longocr-'))
    try {
      const config=visionConfig({providers:[{provider:'qwen-a',model:'qwen3.6-flash'}],freeFallback:false})
      const mock=mockVisionCtx({behaviors:{'qwen-a/qwen3.6-flash':'text:ok'}})
      const get=mock.ctx.get
      mock.ctx.get=(name)=>name==='fs'?{resolve:async value=>value,readBytes:async()=>img}:get(name)
      mock.setSeamConfig(config)
      apply(mock.ctx,config)
      await firePreStep(mock)
      const outputs=['Line 1\nSHARED 2\nSHARED 3','SHARED 2\nSHARED 3\nLine 4']
      let i=0
      mock.ctx.llm.stream=async function*(){
        const text=outputs[i++]
        yield {type:'block-start',index:0,blockType:'text'}
        yield {type:'text-delta',index:0,text}
        yield {type:'block-end',index:0,block:{type:'text',text}}
        yield {type:'finish',reason:{kind:'stop'}}
      }
      const ocr=findTool(mock,'vision_long_screenshot_ocr')
      const res=JSON.parse(await ocr.execute({image:workspace+'/fixture.png',engine:'vision',chunkHeight:400,overlap},{agent:{session:{...fakeSession(),header:{cwd:workspace}}}}))
      assert.equal(res.chunks,2)
      assert.equal(i,2)
      assert.equal(res.text.match(/SHARED 2/g)?.length,2,'never delete repeated evidence without word locations')
      if(overlap){
        assert.equal(res.stitchingUncertain,true)
        assert.deepEqual(res.overlapWarnings?.map(x=>[x.previousChunk,x.nextChunk,x.matchingLines,x.overlapPixels]),[[1,2,2,120]])
      }else assert.equal(res.overlapWarnings,undefined,'do not suggest duplication in non-overlapping chunks')
    }finally{await rm(workspace,{recursive:true,force:true})}
  }
})

// ── Test 7: OCR tool description + injected prompts ────────────────────────

test('Test 7: injected descriptions forbid OCR-as-retry and demand stop-on-backend-failure', async () => {
  // This test explicitly expects the progressive image-turn activation
  // reminder and vision-tools Skill. Production defaults progressiveTools off
  // to preserve the tool schema/cache prefix, so this fixture must opt in.
  const config = visionConfig({ progressiveTools: true })
  const mock = mockVisionCtx()
  mock.setSeamConfig(config)
  apply(mock.ctx, config)

  // Capture the FIRST image-turn pre-step decision: it carries the auto-mount
  // reminder that tells the model how to behave on backend failures.
  const preStepHandler = mock.on.get('agent/pre-step')
  assert.ok(preStepHandler)
  const decision = await preStepHandler(
    { agent: { session: fakeSession(7) }, turn: 7 },
    async () => ({
      kind: 'ok',
      messages: [
        {
          role: 'user',
          content: [{ type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } }],
        },
      ],
    }),
  )
  const reminder = decision.messages.at(-1).content[0].text
  assert.ok(reminder.includes('不要再改问法重复调用视觉工具'), reminder)
  assert.ok(reminder.includes('vision_ocr 只用于读取图片文字'), reminder)

  const ocr = findTool(mock, 'vision_ocr')
  assert.ok(ocr, 'vision_ocr must be mounted after the image pre-step')
  assert.ok(ocr.description.includes('does NOT recognize people'), ocr.description)
  assert.ok(ocr.description.includes('vision_ocr reads letters'), ocr.description)
  assert.ok(ocr.description.includes('do not chain these tools as retries'), ocr.description)
  assert.ok(ocr.description.includes('configured OCR engine policy applies'), ocr.description)
  assert.ok(ocr.description.includes('Structured 1+x follow-up does not change the selected policy'), ocr.description)
  assert.ok(ocr.description.includes('explicit engine=tesseract or engine=vision always wins'), ocr.description)
  assert.ok(ocr.description.includes('uncertain:true'), ocr.description)
  assert.ok(ocr.description.includes('do not call more tools merely to re-prove the same text'), ocr.description)
  assert.ok(ocr.parameters.properties.engine.description.includes('configured OCR engine policy'))
  assert.ok(ocr.parameters.properties.engine.description.includes('explicit "tesseract"/"vision" always overrides'))

  const describe = findTool(mock, 'vision_describe')
  assert.ok(describe.description.includes('FAILURE SEMANTICS'), describe.description)
  assert.ok(describe.description.includes('Do NOT call vision_describe again'), describe.description)

  // The vision-tools skill (progressive mode) states the failure semantics too.
  const skill = mock.skills.find((entry) => entry.name === 'vision-tools')
  assert.ok(skill, 'vision-tools skill must be registered')
  assert.ok(skill.content.includes('失败语义'), skill.content)
  assert.ok(skill.content.includes('VISION_AUTH_FAILED'), skill.content)
})

// ── Test 8: backend unavailable carries retryable:false + explicit code ────

test('Test 8: the tool result exposes ok:false, retryable:false and a machine code', async () => {
  const mock = await applyAndMount(visionConfig(), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'fail:401 Invalid API-key provided',
      'qwen-b/qwen3.6-plus': 'fail:401 Invalid API-key provided',
    },
  })
  const parsed = JSON.parse(await runDescribe(mock))
  assert.equal(parsed.ok, false)
  assert.equal(parsed.retryable, false)
  assert.equal(parsed.code, VISION_RESULT_CODES.AUTH_FAILED)
  assert.ok(parsed.advice.includes('Do NOT call vision_describe'))
})

// ── Test 9: credential update releases the breaker ─────────────────────────

test('Test 9: a tripped 401 provider recovers once the credential changes', async () => {
  const mock = await applyAndMount(visionConfig(), {
    key: 'sk-bad',
    behaviors: {
      'qwen-a/qwen3.6-flash': 'fail:401 Invalid API-key provided',
      'qwen-b/qwen3.6-plus': 'fail:401 Invalid API-key provided',
    },
  })
  const first = JSON.parse(await runDescribe(mock))
  assert.equal(first.code, VISION_RESULT_CODES.AUTH_FAILED)

  // The user fixes the key and the backend recovers. New turn (fresh turn
  // memory) + new credential fingerprint must release the auth trip — the
  // breaker must not lock the provider out forever.
  mock.setKey('sk-good')
  mock.behaviors['qwen-a/qwen3.6-flash'] = 'text:修好后的回答'
  await firePreStep(mock, 2)
  const tool = findTool(mock, 'vision_describe')
  const second = await tool.execute(
    { attachmentIds: [IMG_ID], question: '这是谁' },
    { agent: { session: fakeSession(2) } },
  )
  assert.match(second, /修好后的回答/)
})

// ── Test 10: wrapper/twin parity ───────────────────────────────────────────

test('Test 10: a wrapped provider twin delegates with the same request config as the source', async () => {
  const delegations = []
  const mock = mockVisionCtx({
    channelProfiles: {
      'qwen-token-plan-cn': {
        api: 'openai-completions',
        baseURL: 'https://token-plan.example.cn/compatible-mode/v1',
        apiKeyEnv: 'QWEN_TOKEN_KEY',
      },
    },
  })
  // Replace the pass-through with a recording source adapter (the user's
  // configured pi-ai channel) BEFORE apply: the twin must delegate to it.
  const source = {
    providerInfo: (p) => ({ id: p, name: 'Qwen Token Plan CN' }),
    providerRetryPolicy: () => undefined,
    listModels: async () => [
      { id: 'qwen3.6-flash', name: 'Qwen3.6 Flash', inputModalities: ['text'] },
      { id: 'qwen3.6-plus', name: 'Qwen3.6 Plus', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    async *stream(options) {
      delegations.push({ ...options })
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  mock.registrations.delete('qwen-token-plan-cn')
  mock.adapters.delete('qwen-token-plan-cn')
  mock.ctx.llm.registerAdapter(['qwen-token-plan-cn'], source)

  const config = Config({
    freeFallback: false,
    routing: false,
    autoWrapProviders: true,
    wrappedProviders: [],
  })
  mock.setSeamConfig(config)
  apply(mock.ctx, config)

  // The twin must exist and mirror the source catalog with image input.
  const twin = mock.adapters.get('qwen-token-plan-cn-vision')
  assert.ok(twin, 'expected the qwen-token-plan-cn-vision twin route')
  const listed = await twin.listModels('qwen-token-plan-cn-vision')
  assert.deepEqual(listed.map((m) => m.id), ['qwen3.6-flash', 'qwen3.6-plus'])
  for (const model of listed) assert.deepEqual(model.inputModalities, ['text', 'image'])

  // A text turn through the twin delegates to the SOURCE provider byte-for-byte.
  for await (const _chunk of twin.stream({
    provider: 'qwen-token-plan-cn-vision',
    model: 'qwen3.6-flash',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
  })) {
    /* drain */
  }
  assert.equal(delegations.length, 1)
  assert.equal(delegations[0].provider, 'qwen-token-plan-cn')
  assert.equal(delegations[0].model, 'qwen3.6-flash')

  // An image turn is rewritten for the text-only source instead of leaking
  // the image block, and still goes to the source provider.
  for await (const _chunk of twin.stream({
    provider: 'qwen-token-plan-cn-vision',
    model: 'qwen3.6-flash',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', attachment: { attachmentId: IMG_ID, name: 'p.png' } },
          { type: 'text', text: '这是谁' },
        ],
      },
    ],
  })) {
    /* drain */
  }
  assert.equal(delegations.length, 2)
  assert.equal(delegations[1].provider, 'qwen-token-plan-cn')
  assert.equal(delegations[1].messages[0].content.filter((b) => b.type === 'image').length, 0)
  // The rewritten marker still carries the no-retry guidance for the agent.
  const marker = delegations[1].messages[0].content[0].text
  assert.ok(marker.includes('vision_ocr 只用于读取图中文字'), marker)
  assert.ok(marker.includes('不要改问法重复调用'), marker)
})


test('batch3: circuit breaker and turn/session indexes remain bounded', () => {
  const breaker = createVisionCircuitBreaker({ maxBackends: 16 })
  for (let i = 0; i < 10_000; i++) {
    breaker.record(`provider-${i}/model`, 'fp', { kind: 'AUTH' }, `s:${i}`)
  }
  assert.ok(breaker.size() <= 16)

  let now = 0
  const expiring = createVisionCircuitBreaker({ now: () => now, authTripTtlMs: 10 })
  expiring.record('old/model', 'fp', { kind: 'AUTH' }, 's:1')
  assert.equal(expiring.size(), 1)
  now = 11
  assert.equal(expiring.inspect('old/model', 'fp', 's:2').blocked, false)
  assert.equal(expiring.size(), 0, 'expired empty circuit entries should be removed, not tombstoned')

  const memory = createVisionTurnMemory({ maxScopes: 8, maxSessions: 8, maxAttemptsPerScope: 4 })
  for (let i = 0; i < 10_000; i++) {
    const scope = `session-${i}:1`
    memory.bindSession(`session-${i}`, scope)
    for (let attempt = 0; attempt < 10; attempt++) memory.record(scope, `p/${attempt}`, 'AUTH')
  }
  assert.deepEqual(memory.stats(), { scopes: 8, sessions: 8 })
  assert.equal(memory.attempted('session-9999:1').length, 4)
})


test('issue #791: empty primary vision answer falls back and must never cache placeholder success', async () => {
  const mock = await applyAndMount(visionConfig({
    cache: true,
    freeFallback: false,
    visionTaskTimeoutMs: 3000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'text:',
      'qwen-b/qwen3.6-plus': 'text:SECOND_VISION_MODEL_OK',
    },
  })
  const answer = await runDescribe(mock, {}, 111)
  assert.equal(answer, 'SECOND_VISION_MODEL_OK')
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  assert.equal(await runDescribe(mock, {}, 112), 'SECOND_VISION_MODEL_OK')
})

test('issue #791: empty HTTP success is classified and falls through to second HTTP model', async () => {
  const { createServer } = await import('node:http')
  const wire = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    wire.push(body.model)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      choices: [{ message: { content: body.model === 'vision-empty' ? '' : 'HTTP_FALLBACK_OK' } }],
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const baseURL = `http://127.0.0.1:${server.address().port}/v1`
  try {
    const mock = await applyAndMount(visionConfig({
      freeFallback: false,
      cache: true,
      visionTaskTimeoutMs: 5000,
      providers: [{ provider: 'vision-http', model: 'first/vision-empty' }],
      httpProviders: [
        { name: 'first', baseURL, model: 'vision-empty', apiKeyEnv: '' },
        { name: 'second', baseURL, model: 'vision-good', apiKeyEnv: '' },
      ],
    }))
    const result = await runDescribe(mock, {}, 114)
    assert.equal(result, 'HTTP_FALLBACK_OK')
    assert.deepEqual(wire, ['vision-empty', 'vision-good'])
    assert.equal(await runDescribe(mock, {}, 115), 'HTTP_FALLBACK_OK')
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})


test('issue #791: whole-turn vision chain skips empty model output and uses the next route', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 3000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'text:',
      'qwen-b/qwen3.6-plus': 'text:CHAIN_SECOND_MODEL_OK',
    },
  })
  const chain = mock.adapters.get('vision-chain')
  assert.ok(chain, 'whole-turn route must be registered')
  const chunks = []
  for await (const chunk of chain.stream({
    provider: 'vision-chain',
    model: 'qwen-a/qwen3.6-flash',
    messages: [{
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
        { type: 'text', text: 'Recognize this image' },
      ],
    }],
    signal: AbortSignal.timeout(3000),
  })) chunks.push(chunk)
  assert.equal(chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join(''), 'CHAIN_SECOND_MODEL_OK')
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  assert.equal(chunks.filter((chunk) => chunk.type === 'finish').length, 1, 'must finish once after valid fallback')
})


test('issue #791: a whole-turn visual provider ignoring AbortSignal cannot hang the conversation', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 1000,
    timeoutMs: 1000,
    providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
  }))
  // An incorrectly implemented third-party adapter may ignore the signal
  // forever. The Agent must still receive one terminal outcome.
  mock.ctx.llm.stream = async function* () { await new Promise(() => {}) }
  const chain = mock.adapters.get('vision-chain')
  assert.ok(chain)
  const outcome = await Promise.race([
    (async () => {
      const events = []
      for await (const row of chain.stream({
        provider: 'vision-chain',
        model: 'qwen-a/qwen3.6-flash',
        messages: [{
          role: 'user',
          content: [
            { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
            { type: 'text', text: 'Identify this image.' },
          ],
        }],
      })) events.push(row)
      return { state: 'settled', events }
    })(),
    // Keepalive also avoids Node 22 ending the test before the unref'd
    // AbortSignal.timeout timer can fire.
    new Promise(resolve => setTimeout(() => resolve({ state: 'still-pending' }), 5000)),
  ])
  assert.equal(outcome.state, 'settled', 'the Agent stream must settle after its configured vision budget')
  const finish = outcome.events.at(-1)
  assert.equal(finish?.type, 'finish')
  assert.equal(finish?.reason?.kind, 'error')
  assert.equal(finish?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
})


test('issue #791: whole-turn model-info preflight cannot hang before the inner budget begins', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 1000,
    providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
  }))
  let queries = 0
  mock.ctx.llm.resolveModelInfo = async () => {
    queries += 1
    return new Promise(() => {})
  }
  const chain = mock.adapters.get('vision-chain')
  const result = await Promise.race([
    (async () => {
      const events = []
      for await (const row of chain.stream({
        provider: 'vision-chain',
        model: 'qwen-a/qwen3.6-flash',
        messages: [{ role: 'user', content: [
          { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
          { type: 'text', text: 'Describe this image' },
        ] }],
      })) events.push(row)
      return { kind: 'settled', events }
    })(),
    new Promise(resolve => setTimeout(() => resolve({ kind: 'still-pending' }), 3500)),
  ])
  assert.ok(queries > 0, 'must enter the hanging preflight')
  assert.equal(result.kind, 'settled', 'the outer budget must settle even if model-info discovery never resolves')
  assert.equal(result.events.at(-1)?.reason?.kind, 'error')
  assert.equal(result.events.at(-1)?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
})

test('issue #791: cancel during hung whole-turn preflight ends as aborted, not timeout', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 5000,
    providers: [{ provider: 'qwen-a', model: 'qwen3.6-flash' }],
  }))
  mock.ctx.llm.resolveModelInfo = async () => new Promise(() => {})
  const chain = mock.adapters.get('vision-chain')
  const controller = new AbortController()
  const seen = []
  const task = (async () => {
    for await (const row of chain.stream({
      provider: 'vision-chain',
      model: 'qwen-a/qwen3.6-flash',
      signal: controller.signal,
      messages: [{ role: 'user', content: [
        { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
      ] }],
    })) seen.push(row)
    return seen.at(-1)
  })()
  setTimeout(() => controller.abort(new Error('user stopped generation')), 50)
  const last = await Promise.race([
    task,
    new Promise(resolve => setTimeout(() => resolve({ type: 'still-pending' }), 2000)),
  ])
  assert.equal(last?.type, 'finish')
  assert.equal(last?.reason?.kind, 'aborted')
})

test('issue #791 adversarial: a failed partial provider must not leak chunks into successful fallback', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 3000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }))
  mock.ctx.llm.stream = async function* ({ provider }) {
    const output = provider === 'qwen-a' ? 'BROKEN_PARTIAL_ANSWER' : 'SECOND_MODEL_VALID'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: output }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
    yield { type: 'finish', reason: provider === 'qwen-a'
      ? { kind: 'error', failure: { code: 'SERVER', message: 'backend died after partial text' } }
      : { kind: 'stop' } }
  }
  const chunks = []
  for await (const row of mock.adapters.get('vision-chain').stream({
    provider: 'vision-chain',
    model: 'qwen-a/qwen3.6-flash',
    messages: [{ role: 'user', content: [
      { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
    ] }],
  })) chunks.push(row)
  const text = chunks.filter(row => row.type === 'text-delta').map(row => row.text).join('')
  assert.equal(text, 'SECOND_MODEL_VALID', 'failed-provider visible chunks must be rolled back or withheld')
  assert.equal(chunks.filter(row => row.type === 'finish').length, 1)
})

test('issue #791 adversarial: oversized provisional vision output is bounded and falls back safely', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    visionTaskTimeoutMs: 3000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }))
  mock.ctx.llm.stream = async function* ({ provider }) {
    const output = provider === 'qwen-a' ? 'x'.repeat(9 * 1024 * 1024) : 'SAFE_FALLBACK'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: output }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const chunks = []
  for await (const row of mock.adapters.get('vision-chain').stream({
    provider: 'vision-chain',
    model: 'qwen-a/qwen3.6-flash',
    messages: [{ role: 'user', content: [
      { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
    ] }],
  })) chunks.push(row)
  assert.equal(chunks.filter(row => row.type === 'text-delta').map(row => row.text).join(''), 'SAFE_FALLBACK')
  assert.equal(chunks.filter(row => row.type === 'finish').length, 1)
})

test('issue #791 adversarial: prematurely closed stream without finish must fall back', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true, freeFallback: false, visionTaskTimeoutMs: 3000,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }))
  mock.ctx.llm.stream = async function* ({ provider }) {
    const output = provider === 'qwen-a' ? 'UNFINISHED' : 'RECOVERED'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: output }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
    if (provider === 'qwen-b') yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const chunks = []
  for await (const row of mock.adapters.get('vision-chain').stream({
    provider: 'vision-chain', model: 'qwen-a/qwen3.6-flash',
    messages: [{ role: 'user', content: [
      { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
    ] }],
  })) chunks.push(row)
  assert.equal(chunks.filter(row => row.type === 'text-delta').map(row => row.text).join(''), 'RECOVERED')
  assert.equal(chunks.filter(row => row.type === 'finish').length, 1)
})

test('issue #791: whole-turn remote visual fallback cannot lose the entire budget to the first hung model', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    timeoutMs: 3000,
    visionTaskTimeoutMs: 1200,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }), {
    behaviors: {
      'qwen-a/qwen3.6-flash': 'hang',
      'qwen-b/qwen3.6-plus': 'text:RECOVERED_REMOTE_CHAIN_IMAGE',
    },
  })
  const chain = mock.adapters.get('vision-chain')
  assert.ok(chain)
  const result = []
  for await (const chunk of chain.stream({
    provider: 'vision-chain',
    model: 'qwen-a/qwen3.6-flash',
    messages: [{
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
        { type: 'text', text: 'Identify the picture.' },
      ],
    }],
    signal: AbortSignal.timeout(2500),
  })) result.push(chunk)
  assert.equal(result.filter(x => x.type === 'text-delta').map(x => x.text).join(''),
    'RECOVERED_REMOTE_CHAIN_IMAGE')
  assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
  assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'), 1)
  assert.equal(result.filter(x => x.type === 'finish').length, 1)
})

test('whole-turn text-only remote route retains its existing long first-provider allowance', async () => {
  const mock = await applyAndMount(visionConfig({
    routing: true,
    freeFallback: false,
    timeoutMs: 3000,
    visionTaskTimeoutMs: 1200,
    providers: [
      { provider: 'qwen-a', model: 'qwen3.6-flash' },
      { provider: 'qwen-b', model: 'qwen3.6-plus' },
    ],
  }))
  let routed
  mock.ctx.llm.stream = async function* (options) {
    routed = options.provider
    await new Promise(resolve => setTimeout(resolve, 800))
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'TEXT_ROUTE_NOT_PREMATURELY_ABORTED' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'TEXT_ROUTE_NOT_PREMATURELY_ABORTED' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const chain = mock.adapters.get('vision-chain')
  const parts = []
  for await (const item of chain.stream({
    provider: 'vision-chain',
    model: 'qwen-a/qwen3.6-flash',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Say hello.' }] }],
    signal: AbortSignal.timeout(2500),
  })) parts.push(item)
  assert.equal(routed, 'qwen-a')
  assert.equal(parts.filter(x => x.type === 'text-delta').map(x => x.text).join(''), 'TEXT_ROUTE_NOT_PREMATURELY_ABORTED')
  assert.equal(parts.at(-1)?.reason?.kind, 'stop')
})


test('vision_crop rejects missing coordinates rather than silently cropping from zero',async()=>{
  const {default:sharp}=await import('sharp')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const img=await sharp({create:{width:50,height:50,channels:3,background:'white'}}).png().toBuffer()
  const workspace=await mkdtemp(join(tmpdir(),'dvr-audit-crop-'))
  try {
    const config=visionConfig()
    const mock=mockVisionCtx()
    const get=mock.ctx.get
    mock.ctx.get=(name)=>name==='fs'?{resolve:async value=>value,readBytes:async()=>img}:get(name)
    mock.setSeamConfig(config)
    apply(mock.ctx,config)
    await firePreStep(mock)
    const crop=findTool(mock,'vision_crop')
    const exec={agent:{session:{...fakeSession(),header:{cwd:workspace}}}}
    const input={image:workspace+'/fixture.png'}
    const valid=JSON.parse(await crop.execute({...input,region:' 0 , 0 , 20 , 20 '},exec))
    assert.equal(valid.width,20)
    assert.equal(valid.height,20)
    for(const region of [',0,20,20','0,,20,20',' , 2,20,20']) await assert.rejects(crop.execute({...input,region},exec),/invalid region/)
  }finally{await rm(workspace,{recursive:true,force:true})}
})

test('RC4 content refusal is nonretryable, not an outage or circuit trip', () => {
  const failure = Object.assign(new Error('HTTP 503 service unavailable'), { code: 'CONTENT_REFUSED' })
  const classified = classifyVisionFailure(failure)
  assert.equal(classified.kind, 'CONTENT_REFUSED')
  assert.equal(classified.retryableProvider, false)
  const breaker = createVisionCircuitBreaker()
  breaker.record('provider/model', 'key', classified, 'turn-1')
  assert.equal(breaker.inspect('provider/model', 'key', 'turn-1').blocked, false)
  assert.equal(breaker.inspect('provider/model', 'key', 'turn-2').blocked, false)
  assert.equal(resultCodeForKinds(['CONTENT_REFUSED']), 'VISION_CONTENT_REFUSED')
})

for (const behavior of ['refusal-finish', 'refusal-throw']) {
  test('RC4 describe preserves ' + behavior + ' without bridge or model fallback', async () => {
    const behaviors = {
      'qwen-a/qwen3.6-flash': behavior,
      'qwen-b/qwen3.6-plus': 'text:SHOULD_NOT_RUN',
    }
    const mock = await applyAndMount(visionConfig(), { behaviors })
    const refused = JSON.parse(await runDescribe(mock))
    assert.equal(refused.code, 'VISION_CONTENT_REFUSED')
    assert.equal(refused.ok, false)
    assert.equal(refused.retryable, false)
    assert.equal(refused.attemptedProviders[0].kind, 'CONTENT_REFUSED')
    assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
    assert.equal(mock.calls.get('qwen-b/qwen3.6-plus') ?? 0, 0)
    assert.doesNotMatch(JSON.stringify(refused), /UNCOMMITTED_PARTIAL/)
    // A subsequent independent request must not inherit an outage or cache.
    behaviors['qwen-a/qwen3.6-flash'] = 'text:RECOVERED'
    assert.match(await runDescribe(mock, { question: 'Different image question' }, 2), /RECOVERED/)
  })

  test('RC4 whole-turn chain preserves ' + behavior + ' and billed usage without fallback', async () => {
    const mock = await applyAndMount(visionConfig({ routing: true }), {
      behaviors: {
        'qwen-a/qwen3.6-flash': behavior,
        'qwen-b/qwen3.6-plus': 'text:SHOULD_NOT_RUN',
      },
    })
    const chain = mock.adapters.get('vision-chain')
    assert.ok(chain)
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'qwen-a/qwen3.6-flash',
      messages: [{ role: 'user', content: [
        { type: 'image', attachment: { attachmentId: IMG_ID, mediaType: 'image/png' } },
        { type: 'text', text: 'Recognize this image' },
      ] }],
      signal: AbortSignal.timeout(3000),
    })) chunks.push(chunk)
    assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'), 1)
    assert.equal(mock.calls.get('qwen-b/qwen3.6-plus') ?? 0, 0)
    assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
    assert.equal(chunks.at(-1).reason.failure.code, 'CONTENT_REFUSED')
    assert.equal(chunks.filter(chunk => chunk.type === 'usage').length, 1)
    assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').length, 0)
  })
}

test('structured describe rejects parseable wrong schemas and empty evidence, then uses healthy backend', async () => {
  for (const invalid of ['[]', '["wrong"]', '{}', '{"irrelevant":123}',
    '{"summary":" ","text":"","layout":[],"entities":[]}']) {
    const mock=await applyAndMount(visionConfig(),{behaviors:{
      'qwen-a/qwen3.6-flash':'text:'+invalid,
      'qwen-b/qwen3.6-plus':'text:{"summary":"actual visible evidence"}'
    }})
    const result=JSON.parse(await runDescribe(mock,{json:true,question:'inspect '+invalid}))
    assert.equal(result.summary,'actual visible evidence',invalid)
    assert.equal(mock.calls.get('qwen-a/qwen3.6-flash'),2,invalid)
    assert.equal(mock.calls.get('qwen-b/qwen3.6-plus'),1,invalid)
  }
})

test('long OCR does not publish a second oversized, rejected vision transcription as verified text',async()=>{
  const {default:sharp}=await import('sharp')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const img=await sharp({create:{width:100,height:100,channels:3,background:'white'}}).png().toBuffer()
  const workspace=await mkdtemp(join(tmpdir(),'dvr-audit-longocr-retry-'))
  try {
    const config=visionConfig({providers:[{provider:'qwen-a',model:'qwen3.6-flash'}],freeFallback:false})
    const mock=mockVisionCtx({behaviors:{'qwen-a/qwen3.6-flash':'text:ok'}})
    const get=mock.ctx.get
    mock.ctx.get=(name)=>name==='fs'?{resolve:async value=>value,readBytes:async()=>img}:get(name)
    mock.setSeamConfig(config)
    apply(mock.ctx,config)
    await firePreStep(mock)
    const outputs=['FABRICATED '.repeat(1200),'HALLUCINATED '.repeat(1200)]
    let i=0
    mock.ctx.llm.stream=async function*(){
      const text=outputs[i++]
      yield {type:'block-start',index:0,blockType:'text'}
      yield {type:'text-delta',index:0,text}
      yield {type:'block-end',index:0,block:{type:'text',text}}
      yield {type:'finish',reason:{kind:'stop'}}
    }
    const ocr=findTool(mock,'vision_long_screenshot_ocr')
    const res=JSON.parse(await ocr.execute({image:workspace+'/fixture.png',engine:'vision'},{agent:{session:{...fakeSession(),header:{cwd:workspace}}}}))
    assert.equal(i,2)
    assert.equal(res.text,'')
    assert.equal(res.engines.failed,1)
  }finally{await rm(workspace,{recursive:true,force:true})}
})
