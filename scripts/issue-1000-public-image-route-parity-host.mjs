// #1000: retained/offloaded occurrences on real prepared Host calls, synthetic transport only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'
import { lmStudioNativeOutcomeCases } from '../tests/fixtures/vision-http-lmstudio-native-outcomes.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'set exactly one Host source checkout or packaged anchor')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'packaged Node-only mode')
}
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const req = createRequire(manifest)
const { version: hostVersion } = req(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const sourcePackages = {
  'dsh-llm': 'packages/llm/llm/src/index.ts',
  'dsh-llm-deepseek': 'packages/llm/llm-deepseek/src/index.ts',
  'dsh-typert-registry': 'packages/typert/registry/src/index.ts',
  'dsh-api-remote-access': 'packages/api/remote-access/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
}
const host = id => import(pathToFileURL(anchor ? req.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sourcePackages[id])).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-public-image-parity-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'

const provider = 'fixture-native-images'
const twin = provider + '-vision'
const model = 'fixture-vision'
const lm = { provider: 'vision-http', model: 'local-lmstudio/' + model }
const original = { provider, model }
const alias = { provider: twin, model }
const origin = 'http://127.0.0.1:9' // intercepted in memory; no server or socket
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const studioReply = lmStudioNativeOutcomeCases[0]
const usage = { inputTokens: 3, outputTokens: 2, totalTokens: 5 }
const reads = []
const requests = []
const blocked = []
const originalFetch = globalThis.fetch
let fault
const hash = value => createHash('sha256').update(value).digest('hex')
const isPlaceholder = value => /image omitted to fit request image limits/.test(value ?? '')
const nativeResponse = () => new Response([
  { type: 'message_start', message: { usage: { input_tokens: 3 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'native fixture answer' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
  { type: 'message_stop' },
].map(row => 'data: ' + JSON.stringify(row) + '\n\n').join(''),
{ headers: { 'content-type': 'text/event-stream' } })
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    return Response.json({ version })
  }
  const path = url.pathname
  if (method !== 'POST' || url.origin !== origin ||
      !['/studio/api/v1/chat', '/native/v1/files', '/native/v1/messages'].includes(path)) {
    blocked.push({ method, path })
    throw new Error('fixture forbids all non-fixture HTTP')
  }
  const headers = new Headers(init?.headers ?? input?.headers)
  assert.equal(headers.has('authorization') || headers.has('x-api-key'), false)
  if (path === '/native/v1/files') {
    // An unsupported Files endpoint is a documented native inline fallback;
    // retain the Messages adapter's real normalization, serialization and usage.
    requests.push({ path })
    return Response.json({ error: { message: 'Fixture Files API is unavailable' } }, { status: 501 })
  }
  requests.push({ path, body: JSON.parse(init?.body ?? await input.text()) })
  if (path === '/native/v1/messages') return nativeResponse()
  return new Response(studioReply.body, { headers: { 'content-type': 'application/json' } })
}

let ctx
try {
  const [{ Context }, llm, deepseek, { default: Typert }, { default: Remote },
    { default: System }, { default: Tools }, { default: Attachments }, dvr] = await Promise.all([
    import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sourcePackages).map(host), import('../lib/public-entry.js'),
  ])
  class MeasuredAttachments extends Attachments {
    async readImage(ref, ...args) {
      const row = { kind: 'original', id: ref.attachmentId }
      reads.push(row)
      if (fault === ref.attachmentId) throw new Error('synthetic local attachment read failure')
      const stored = await super.readImage(ref, ...args)
      row.hash = hash(stored.data)
      return stored
    }
    async readImageRequest(ref, ...args) {
      const row = { kind: 'normalized', id: ref.attachmentId }
      reads.push(row)
      const version = await super.readImageRequest(ref, ...args)
      row.hash = hash(version.data)
      row.mediaType = version.mediaType
      return version
    }
  }
  ctx = new Context()
  for (const plugin of [Typert, Remote, llm.default]) await ctx.plugin(plugin)
  if (anchor) for (const id of ['dsh-session-store', 'dsh-session-data-persisted', 'dsh-session-projection']) {
    await ctx.plugin((await host(id)).default)
  }
  await ctx.plugin(MeasuredAttachments, { dshHome: home })
  for (const plugin of [System, Tools]) await ctx.plugin(plugin)
  if (anchor) for (const id of ['dsh-agent', 'dsh-agent-loop', 'dsh-commands', 'dsh-api-gateway']) {
    await ctx.plugin((await host(id)).default)
  }
  let credentialReads = 0
  ctx.provide('credentials', { resolve: async () => { credentialReads++; throw new Error('fixture has no named credentials') } })
  const connection = deepseek.resolveAdapterOptions({
    baseURL: origin + '/native/v1', defaultContextWindow: 32768, maxTokens: 64,
    models: [{ id: model, inputModalities: ['text', 'image'] }],
  })
  const sourceAdapter = new deepseek.DeepSeekAdapter({
    options: () => connection,
    discoverModels: async (provider) => [{ provider, id: model, name: 'Image fixture', inputModalities: ['text', 'image'] }],
    resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'fixture-image-route-parity',
    resolveAttachments: () => ctx.attachments,
    prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
  })
  ctx.llm.registerAdapter([provider], sourceAdapter)
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: false, tool: false, autoWrapProviders: false, progressiveTools: false,
      freeFallback: false, cache: false, downscale: false, desktopScreenshot: false, backgroundBenchmarking: 'off',
      providers: [], httpProviders: [], wrappedProviders: [{ provider, models: [model] }],
      localLmStudio: { enabled: true, baseURL: origin + '/studio/v1', model, format: 'lmstudio',
        maxTokens: 512, temperature: 0.375, top_p: 0.8 },
    }))
  } })
  assert.equal(ctx.llm.registration(provider).adapter, sourceAdapter)
  assert.notEqual(ctx.llm.registration(twin).adapter, sourceAdapter, 'use the real generated DVR alias, not a source re-registration')
  assert.deepEqual((await ctx.llm.listModels(twin)).map(row => [row.provider, row.id]), [[twin, model]])
  assert.deepEqual(await ctx.llm.listModels(lm.provider), [], 'the direct route is not a picker catalog')

  const attachment = await ctx.attachments.saveImage({ data: png, mediaType: 'image/png' })
  const image = { type: 'image', attachment }
  const old = { ...image, offloaded: true }
  const text = value => ({ type: 'text', text: value })
  const user = (...content) => llm.createUserMessage({ source: { kind: 'user' }, content })
  const cases = [
    ['retained', [user(text('before')), user(image, text('after'))]],
    ['offloaded', [user(text('before')), user(old, text('after'))]],
    ['mixed same ref', [user(text('before')), user(old, image, text('after'))]],
    ['failed retained read', [user(old, image, text('after'))]],
    ['recovery', [user(image, text('after'))]],
  ]
  const stop = ['  first stop  ', '\nsecond stop']
  const ask = async (route, messages, controls = {}) => {
    const start = { reads: reads.length, requests: requests.length }
    const snapshot = structuredClone(messages)
    const signal = AbortSignal.timeout(5000)
    const prepared = await ctx.llm.prepareCall({ ...route, maxTokens: 17, temperature: 0, ...controls }, signal)
    assert.equal(prepared.config.provider, route.provider)
    assert.equal(prepared.config.model, route.model)
    assert.deepEqual(prepared.inputModalities, ['text', 'image'])
    const chunks = await Array.fromAsync(prepared.stream({
      ...prepared.config, messages, signal, system: 'fixture system', sessionId: 'image-route-fixture',
    }))
    assert.deepEqual(messages, snapshot, 'never rewrite input messages')
    assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
    assert.equal(chunks.at(-1)?.type, 'finish')
    return {
      reads: reads.slice(start.reads), wire: requests.slice(start.requests), reason: chunks.at(-1).reason,
      usage: chunks.filter(chunk => chunk.type === 'usage').map(chunk => chunk.usage),
      answer: chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
    }
  }

  const nativeBodies = new Map()
  const nativeErrors = new Map()
  const report = []
  for (const [routeLabel, route] of [['lmstudio-native', lm], ['native-source', original], ['generated-twin', alias]]) {
    const local = route === lm
    for (const [name, input] of cases) {
      fault = name === 'failed retained read' ? attachment.attachmentId : undefined
      const result = await ask(route, input, local ? {} : { stop })
      assert.ok(result.reads.every(row => row.id === attachment.attachmentId), routeLabel)
      const pixels = name !== 'offloaded'
      const reported = { route: routeLabel, name, reads: result.reads.map(row => row.kind),
        wire: result.wire.map(request => request.path), finish: result.reason.kind,
        code: result.reason.failure?.code }
      if (fault !== undefined) {
        assert.equal(result.reason.kind, 'error', routeLabel)
        assert.deepEqual(result.wire, [], routeLabel)
        assert.deepEqual(result.usage, [], routeLabel)
        assert.equal(result.answer, '', routeLabel)
        assert.equal(result.reads.filter(row => row.kind === 'original').length, 1, routeLabel)
        if (local) assert.equal(result.reason.failure?.code, 'VISION_IMAGE_DELIVERY_UNAVAILABLE')
        else if (route === original) nativeErrors.set(name, result.reason.failure?.code)
        else assert.equal(result.reason.failure?.code, nativeErrors.get(name), 'retain native source failure semantics')
        report.push(reported)
        continue
      }
      assert.equal(result.reason.kind, 'stop', routeLabel)
      assert.equal(result.answer, local ? studioReply.expected.text : 'native fixture answer', routeLabel)
      assert.deepEqual(result.usage, local ? [] : [usage], routeLabel)
      const endpoint = local ? '/studio/api/v1/chat' : '/native/v1/messages'
      assert.deepEqual(reported.wire, !local && pixels ? ['/native/v1/files', endpoint] : [endpoint], routeLabel)
      const body = result.wire.at(-1)?.body
      assert.equal(body.model, model)
      assert.equal(body.temperature, 0)
      const parts = local ? body.input : body.messages.flatMap(message => message.content)
      let picture
      if (local) {
        assert.equal(body.max_output_tokens, 17)
        assert.equal(body.store, false)
        assert.equal(body.previous_response_id, undefined)
        assert.equal(body.system_prompt, 'fixture system')
        assert.equal(body.top_p, 0.8)
        picture = parts.find(part => part.type === 'image')
        if (picture) {
          assert.match(picture.data_url, /^data:image\/png;base64,/)
          assert.equal(hash(Buffer.from(picture.data_url.split(',')[1], 'base64')), result.reads[0]?.hash)
        }
        assert.deepEqual(result.reads.map(row => row.kind), pixels ? ['original'] : [])
      } else {
        assert.equal(body.max_tokens, 17)
        assert.equal(body.system, 'fixture system')
        assert.deepEqual(body.stop_sequences, stop)
        assert.equal(result.reads.filter(row => row.kind === 'normalized').length, pixels ? 1 : 0)
        picture = parts.find(part => part.type === 'image')
        if (picture) {
          const normalized = result.reads.find(row => row.kind === 'normalized')
          assert.equal(picture.source.type, 'base64')
          assert.equal(hash(Buffer.from(picture.source.data, 'base64')), normalized?.hash)
          assert.equal(picture.source.media_type, normalized?.mediaType)
        }
        if (route === original) nativeBodies.set(name, body)
        else assert.deepEqual(body, nativeBodies.get(name), 'generated twin preserves exact registered native request')
      }
      const placeholderCount = parts.filter(part => part.type === 'text' && isPlaceholder(part.content ?? part.text)).length
      assert.equal(placeholderCount, name === 'offloaded' || name === 'mixed same ref' ? 1 : 0, routeLabel)
      assert.equal(parts.filter(part => part.type === 'image').length, Number(pixels), routeLabel)
      if (!pixels) assert.deepEqual(result.reads, [], 'offloaded-only must do zero image reads')
      if (name === 'mixed same ref') {
        assert.ok(parts.findIndex(part => isPlaceholder(part.content ?? part.text)) < parts.indexOf(picture), routeLabel)
      }
      assert.equal(parts.at(-1).content ?? parts.at(-1).text, 'after', routeLabel)
      report.push({ ...reported, images: Number(pixels), placeholders: placeholderCount, measuredUsage: result.usage.length === 1 })
    }
  }
  const history = [user(text('before')), llm.createAssistantMessage({
    source: { provider, model }, content: [text('fixture earlier answer')],
  }), user(image, text('after'))]
  const rejectedStop = await ask(lm, cases[0][1], { stop })
  const rejectedHistory = await ask(lm, history)
  for (const [result, expected] of [[rejectedStop, 'UNSUPPORTED_OPTION'], [rejectedHistory, 'UNSUPPORTED_CONTENT']]) {
    assert.equal(result.reason.kind, 'error')
    assert.equal(result.reason.failure?.code, expected)
    assert.deepEqual(result.reads, [])
    assert.deepEqual(result.wire, [])
  }
  const nativeHistory = await ask(original, history, { stop })
  const aliasHistory = await ask(alias, history, { stop })
  assert.equal(nativeHistory.reason.kind, 'stop')
  assert.equal(aliasHistory.reason.kind, 'stop')
  assert.deepEqual(nativeHistory.usage, [usage])
  assert.deepEqual(aliasHistory.usage, [usage])
  const historyBody = nativeHistory.wire.at(-1)?.body
  assert.deepEqual(historyBody.messages.map(message => message.role), ['user', 'assistant', 'user'])
  assert.deepEqual(aliasHistory.wire.at(-1)?.body, historyBody)
  assert.equal(credentialReads, 0)
  assert.deepEqual(blocked, [])
  console.log(JSON.stringify({
    hostVersion, sourcePin: anchor ? undefined : pin.sha, packagedHost: Boolean(anchor), node: process.versions.node,
    publicDvrEntry: true, preparedHost: true, actualGeneratedTwin: true, syntheticTransportOnly: true,
    nativeHistoryRolesPreserved: true, lmStudioNativeRejectedStop: rejectedStop.reason.failure.code,
    lmStudioNativeRejectedRoleHistory: rejectedHistory.reason.failure.code, report,
  }))
} finally {
  try { await ctx?.fiber.dispose() } finally {
    globalThis.fetch = originalFetch
    await rm(home, { recursive: true, force: true })
  }
}
