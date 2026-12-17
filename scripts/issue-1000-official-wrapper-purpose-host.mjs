// #1000: official deepseek-vision mirror -> real native DeepSeek Messages adapter.
// Exact pinned source or installed rc.2 backend in Electron's Node-only mode.
// Synthetic adapter configuration, request body and response; fake fetch only.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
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
process.env.npm_config_registry = 'https://registry.npmjs.org'

const native = 'deepseek-official'
const wrapper = 'deepseek-vision'
const model = 'fixture-chat'
const origin = 'https://dvr-purpose.test.invalid'
const sessionId = 'fixture-purpose-session'
const requests = []
const extensionRequests = []
const denied = []
let holdFetch
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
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
  return new Response([
    { type: 'message_start', message: { usage: { input_tokens: 3 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'fixture answer' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ].map(item => 'data: ' + JSON.stringify(item) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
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
  const connection = deepseek.resolveAdapterOptions({
    baseURL: origin + '/v1', defaultContextWindow: 32768, maxTokens: 512,
    models: [{ id: model, inputModalities: ['text'] }],
  })
  const nativeAdapter = new deepseek.DeepSeekAdapter({
    options: () => connection,
    discoverModels: async (provider) => [
      { provider, id: model, name: 'Fixture chat', inputModalities: ['text'] },
    ],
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
  const report = []
  let wireBaseline
  for (const purpose of [undefined, 'compaction', 'session-title', undefined]) {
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
  for (const provider of [native, wrapper]) {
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
    report, cancellation,
  }))
} finally {
  try { await ctx?.fiber.dispose() } finally {
    globalThis.fetch = originalFetch
    await rm(home, { recursive: true, force: true })
  }
}
