// #1000: official deepseek-vision mirror -> real native DeepSeek Messages adapter.
// Exact pinned source or installed rc.2 backend in Electron's Node-only mode.
// Synthetic adapter configuration, request body and response; fake fetch only.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
const args = process.argv.slice(2)
const nativeControls = args.length === 1 && args[0] === '--native-controls'
assert.ok(args.length === 0 || nativeControls, 'unexpected fixture arguments')
assert.notEqual(Boolean(source), Boolean(anchor), 'set one exact Host source path or packaged anchor')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'Node-only packaged mode')
}
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const requireHost = createRequire(manifest)
const release = requireHost(manifest)
assert.equal(release.version, anchor ? '0.3.0-rc.2' : pin.version)
const sources = {
  'dsh-llm': 'packages/llm/llm/src/index.ts',
  'dsh-llm-deepseek': 'packages/llm/llm-deepseek/src/index.ts',
  'dsh-typert-registry': 'packages/typert/registry/src/index.ts',
  'dsh-api-remote-access': 'packages/api/remote-access/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
}
const loadHost = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sources[id])).href)
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const home = await mkdtemp(join(tmpdir(), 'dvr-native-purpose-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
const origin = 'https://dvr-purpose.test.invalid'
const registry = nativeControls ? origin : 'https://registry.npmjs.org'
process.env.npm_config_registry = registry

const native = 'deepseek-official'
const wrapper = 'deepseek-vision'
const model = 'fixture-chat'
const inheritedModel = 'fixture-inherited-default'
const modelCap = 97
const modelWindow = 16_384
const connectionCap = 512
const connectionWindow = 32_768
const retryPolicy = {
  mode: 'normal', maxRetries: 2, retryableCodes: ['SERVER', 'TIMEOUT'],
  backoff: { initialDelayMs: 75, maxDelayMs: 900, jitterRatio: 0 },
}
const sessionId = 'fixture-purpose-session'
const requests = []
const extensionRequests = []
const denied = []
const sockets = { connect: 0, listen: 0 }
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
if (nativeControls) {
  Socket.prototype.connect = function () {
    sockets.connect++
    throw new Error('native controls fixture is offline')
  }
  Server.prototype.listen = function () {
    sockets.listen++
    throw new Error('native controls fixture needs no listening socket')
  }
}
let holdFetch
let withCacheCounters = false
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === registry + '/dsh-vision-router/latest') {
    return Response.json({ version })
  }
  if (method !== 'POST' || url.href !== origin + '/v1/messages') {
    denied.push({ method, origin: url.origin, path: url.pathname })
    throw new Error('fixture forbids non-fixture HTTP')
  }
  const headers = new Headers(init?.headers ?? input?.headers)
  assert.equal(headers.get('authorization'), null)
  assert.equal(headers.get('x-api-key'), null)
  requests.push({
    compact: headers.get('x-deepseek-harness-compact'),
    session: headers.get('x-deepseek-harness-session-id'),
    body: JSON.parse(init?.body ?? await input.text()),
  })
  if (holdFetch !== undefined) {
    const signal = init?.signal ?? input.signal
    assert.ok(signal instanceof AbortSignal)
    holdFetch.resolve(signal)
    await new Promise((_, reject) => {
      const abort = () => reject(signal.reason)
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
    })
  }
  const usage = {
    input_tokens: 3,
    ...withCacheCounters ? { cache_read_input_tokens: 11, cache_creation_input_tokens: 5 } : {},
  }
  return new Response([
    { type: 'message_start', message: { usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'fixture answer' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ].map(item => 'data: ' + JSON.stringify(item) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
}

/** Compare normal prepared calls on the exact native source and special wrapper. */
async function verifyNativeControls(ctx, llm) {
  const stop = ['  fixture end  ', '\nnext marker']
  const explicit = { maxTokens: 31, reasoningEffort: 'high', temperature: 0, stop }
  const system = 'Fixture one-shot instruction'
  const historySystem = 'Fixture saved system instruction'
  const texts = ['A previous question.', 'A previous answer.', 'The current question.']
  const expectedPolicy = {
    mode: retryPolicy.mode, maxRetries: retryPolicy.maxRetries, retryableCodes: retryPolicy.retryableCodes,
    ...retryPolicy.backoff,
  }
  const advertised = new Map()
  for (const provider of [native, wrapper]) {
    const list = await ctx.llm.listModels(provider)
    assert.deepEqual(list.map(entry => [entry.provider, entry.id]), [[provider, model], [provider, inheritedModel]])
    for (const entry of list) assert.deepEqual(entry.inputModalities, provider === native ? ['text'] : ['text', 'image'])
    advertised.set(provider, list)
  }
  const normalize = ({ provider: _provider, inputModalities: _modalities, ...metadata }) => metadata
  assert.deepEqual(advertised.get(native).map(normalize), advertised.get(wrapper).map(normalize))

  const report = []
  for (const [name, target, controls, cap, contextWindow] of [
    ['connection-default', inheritedModel, undefined, connectionCap, connectionWindow],
    ['model-default', model, undefined, modelCap, modelWindow],
    ['explicit', model, explicit, explicit.maxTokens, modelWindow],
  ]) {
    let baselineBody, baselineInfo
    withCacheCounters = controls !== undefined
    const usage = withCacheCounters
      ? { inputTokens: 3, outputTokens: 2, cacheReadTokens: 11, cacheWriteTokens: 5, totalTokens: 21 }
      : { inputTokens: 3, outputTokens: 2, totalTokens: 5 }
    const effort = controls?.reasoningEffort ?? 'low'
    for (const provider of [native, wrapper]) {
      const modalities = provider === native ? ['text'] : ['text', 'image']
      const route = { provider, model: target }
      const info = await ctx.llm.resolveModelInfo(provider, target)
      assert.equal(info.provider, provider)
      assert.equal(info.id, target)
      assert.deepEqual(info.inputModalities, modalities)
      assert.equal(info.defaultMaxTokens, target === model ? modelCap : connectionCap)
      assert.equal(info.reasoning?.defaultEffort, 'low')
      baselineInfo ??= normalize(info)
      assert.deepEqual(normalize(info), baselineInfo)

      const signal = AbortSignal.timeout(5000)
      const prepared = await ctx.llm.prepareCall({ ...route, ...controls }, signal)
      assert.deepEqual(prepared.config, { ...route, ...controls, maxTokens: cap, reasoningEffort: effort })
      assert.deepEqual(prepared.adapterDefaults, controls === undefined ? { maxTokens: true, reasoningEffort: true } : {})
      assert.deepEqual(prepared.context, { contextWindow })
      assert.deepEqual(prepared.inputModalities, modalities)
      assert.equal(prepared.systemPromptUpdate, target === model ? 'in-history' : undefined)
      assert.equal(prepared.toolUpdate, target === model ? 'addition-only' : undefined)
      assert.deepEqual(prepared.retryPolicy, expectedPolicy)
      const user = text => llm.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] })
      const messages = [
        llm.createSystemMessage(historySystem), user(texts[0]),
        llm.createAssistantMessage({ source: route, content: [{ type: 'text', text: texts[1] }] }),
        user(texts[2]),
      ]
      const before = requests.length
      const chunks = await Array.fromAsync(prepared.stream({ ...prepared.config, messages, system, signal, sessionId }))
      assert.equal(requests.length, before + 1, 'one native request, without fallback')
      assert.equal(extensionRequests.length, requests.length)
      assert.deepEqual(extensionRequests.at(-1), { present: false, purpose: null, sessionId })
      assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
      assert.deepEqual(chunks.at(-1)?.reason, { kind: 'stop' })
      assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'fixture answer')
      assert.deepEqual(chunks.filter(chunk => chunk.type === 'usage').map(chunk => chunk.usage), [usage])
      const { body, compact, session } = requests.at(-1)
      assert.equal(session, sessionId)
      assert.equal(compact, null)
      assert.equal(body.model, target)
      assert.equal(body.stream, true)
      assert.equal(Object.hasOwn(body, 'purpose'), false)
      assert.equal(body.max_tokens, cap)
      assert.equal(body.output_config?.effort, effort)
      assert.equal(body.system, system + '\n\n' + historySystem)
      assert.deepEqual(body.messages, ['user', 'assistant', 'user'].map((role, index) => ({
        role, content: [{ type: 'text', text: texts[index] }],
      })))
      assert.equal(Object.hasOwn(body, 'temperature'), controls !== undefined)
      assert.equal(body.temperature, controls?.temperature)
      assert.equal(Object.hasOwn(body, 'stop_sequences'), controls !== undefined)
      assert.deepEqual(body.stop_sequences, controls?.stop)
      baselineBody ??= body
      assert.deepEqual(body, baselineBody, 'wrapper must preserve the exact native Messages body')
    }
    report.push({ name, model: target, cap, contextWindow, effort, retryPolicy: expectedPolicy, usage })
  }
  assert.equal(requests.length, 6)
  assert.deepEqual(sockets, { connect: 0, listen: 0 })
  return report
}

let ctx
try {
  const [{ Context }, llm, deepseek, { default: Typert }, { default: Remote },
    { default: System }, { default: Tools }, { default: Attachments }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sources).map(loadHost),
    import('../lib/public-entry.js'),
  ])
  ctx = new Context()
  for (const plugin of [Typert, Remote, llm.default]) await ctx.plugin(plugin)
  if (anchor) for (const id of ['dsh-session-store', 'dsh-session-data-persisted', 'dsh-session-projection'])
    await ctx.plugin((await loadHost(id)).default)
  await ctx.plugin(Attachments, { dshHome: home })
  for (const plugin of [System, Tools]) await ctx.plugin(plugin)
  if (anchor) for (const id of ['dsh-agent', 'dsh-agent-loop', 'dsh-commands', 'dsh-api-gateway'])
    await ctx.plugin((await loadHost(id)).default)
  const fixtureModels = nativeControls ? [
    { id: model, inputModalities: ['text'], contextWindow: modelWindow, maxTokens: modelCap,
      systemPromptUpdate: 'in-history', toolUpdate: 'addition-only' },
    { id: inheritedModel, inputModalities: ['text'] },
  ] : [{ id: model, inputModalities: ['text'] }]
  const connection = deepseek.resolveAdapterOptions({
    baseURL: origin + '/v1', defaultContextWindow: connectionWindow, maxTokens: connectionCap, models: fixtureModels,
    ...nativeControls ? { reasoningEffort: 'low', retryPolicy } : {},
  })
  const nativeAdapter = new deepseek.DeepSeekAdapter({
    options: () => connection,
    discoverModels: async (provider) => fixtureModels.map(({ id, inputModalities }) => ({
      provider, id, name: id === model ? 'Fixture chat' : 'Fixture inherited default', inputModalities,
    })),
    resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'fixture-purpose-user',
    resolveAttachments: () => ctx.attachments,
    async prepareExtensions(request) {
      extensionRequests.push({
        present: Object.hasOwn(request, 'purpose'),
        purpose: request.purpose ?? null,
        sessionId: request.sessionId,
      })
      return { fields: {}, accept: async () => {} }
    },
  })
  ctx.llm.registerAdapter([native], nativeAdapter)
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: false, tool: false, autoWrapProviders: false,
      wrapperRoute: wrapper, wrappedProviders: [], backgroundBenchmarking: 'off',
      freeFallback: false, cache: false, progressiveTools: false, downscale: false, desktopScreenshot: false,
    }))
  } })
  assert.equal(ctx.llm.registration(native).adapter, nativeAdapter, 'DVR must leave the native provider mounted as-is')
  assert.notEqual(ctx.llm.registration(wrapper).adapter, nativeAdapter, 'use actual DVR wrapper registration')
  const message = llm.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'fixture prompt' }] })
  const report = nativeControls ? await verifyNativeControls(ctx, llm) : []
  let wireBaseline
  for (const purpose of nativeControls ? [] : [undefined, 'compaction', 'session-title', undefined]) {
    for (const provider of [native, wrapper]) {
      const signal = AbortSignal.timeout(5000)
      const prepared = await ctx.llm.prepareCall({ provider, model, maxTokens: 48, reasoningEffort: 'off' }, signal)
      assert.equal(prepared.config.provider, provider)
      assert.equal(prepared.config.model, model)
      const before = requests.length
      const chunks = await Array.fromAsync(prepared.stream({
        ...prepared.config, messages: [message], sessionId, signal,
        ...purpose === undefined ? {} : { purpose },
      }))
      assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
      assert.deepEqual(chunks.at(-1)?.reason, { kind: 'stop' })
      assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'fixture answer')
      assert.equal(requests.length, before + 1)
      assert.equal(extensionRequests.length, requests.length)
      const { compact, session, body } = requests.at(-1)
      assert.deepEqual(extensionRequests.at(-1), { present: purpose !== undefined, purpose: purpose ?? null, sessionId })
      assert.equal(compact, purpose === 'compaction' ? '1' : null)
      assert.equal(session, sessionId)
      assert.equal(body.model, model)
      assert.equal(body.max_tokens, 48)
      assert.equal(Object.hasOwn(body, 'purpose'), false, 'purpose is not a top-level provider body field')
      wireBaseline ??= body
      assert.deepEqual(body, wireBaseline, 'no prompt, history or body drift across the native and special-wrapper cases')
      report.push({ route: provider === wrapper ? 'official-wrapper' : 'native', purpose: purpose ?? null, compact: compact !== null })
    }
  }
  const cancellation = []
  for (const provider of nativeControls ? [] : [native, wrapper]) {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    const prepared = await ctx.llm.prepareCall({ provider, model, maxTokens: 48 }, signal)
    const before = requests.length
    const beforeExtensions = extensionRequests.length
    holdFetch = Promise.withResolvers()
    const result = Array.fromAsync(prepared.stream({
      ...prepared.config, messages: [message], sessionId, signal, purpose: 'compaction',
    }))
    try {
      const observed = await Promise.race([
        holdFetch.promise,
        result.then(() => { assert.fail('request ended before the fixture transport was waiting') }),
      ])
      assert.equal(observed.aborted, false)
      controller.abort()
      const chunks = await result
      assert.equal(observed.aborted, true)
      assert.deepEqual(chunks.map(chunk => chunk.type), ['finish'])
      assert.equal(chunks[0].reason.kind, 'aborted')
      assert.equal(requests.length, before + 1, 'cancellation may not launch a fallback or retry')
      assert.equal(extensionRequests.length, beforeExtensions + 1)
      assert.deepEqual(extensionRequests.at(-1), { present: true, purpose: 'compaction', sessionId })
      assert.equal(requests.at(-1).compact, '1')
      cancellation.push({ route: provider === wrapper ? 'official-wrapper' : 'native', attempts: 1, finish: 'aborted' })
    } finally {
      controller.abort()
      holdFetch = undefined
    }
  }
  assert.deepEqual(denied, [])
  console.log(JSON.stringify({
    host: release.version, packagedHost: Boolean(anchor), sourcePin: anchor ? undefined : pin.sha,
    nativeRegistrationRetained: true, bodyParity: true, sessionIdPreserved: true, fixtureOnly: true,
    report, ...nativeControls ? { mode: 'native-controls', requests: requests.length, sockets } : { cancellation },
  }))
} finally {
  try { await ctx?.fiber.dispose() } finally {
    globalThis.fetch = originalFetch
    if (nativeControls) {
      Socket.prototype.connect = originalConnect
      Server.prototype.listen = originalListen
    }
    await rm(home, { recursive: true, force: true })
    if (nativeControls) {
      assert.deepEqual(denied, [])
      assert.deepEqual(sockets, { connect: 0, listen: 0 })
    }
  }
}
