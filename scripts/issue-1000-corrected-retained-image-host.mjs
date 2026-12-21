// #1000 Phase B: corrected whole-turn retained-image admission on pinned source or packaged rc.2.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: sourceRoot, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(sourceRoot), Boolean(anchor), 'set exactly one of DSH_SOURCE_ROOT or DSH_PACKAGED_ANCHOR')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1',
    'packaged mode requires Electron run-as-node, not a desktop launch')
}
const pin = readCurrentHostPin()
const requireHost = createRequire(anchor ?? join(resolve(sourceRoot), 'packages/llm/llm/package.json'))
const release = anchor ? requireHost(anchor)
  : JSON.parse(await readFile(join(resolve(sourceRoot), 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(release.version, anchor ? '0.3.0-rc.2' : pin.version)
const home = await mkdtemp(join(tmpdir(), 'dvr-corrected-image-host-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'
const hostSource = {
  'dsh-llm': 'packages/llm/llm/src/index.ts',
  'dsh-typert-registry': 'packages/typert/registry/src/index.ts',
  'dsh-api-remote-access': 'packages/api/remote-access/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
}
const host = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(sourceRoot), hostSource[id])).href)
const originalFetch = globalThis.fetch
const fixtureAuthorization = randomUUID()
const currentDvrVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
let blockedFetches = 0
const wire = []
let storedPng
let nextReads = []
let abortDuringRead
const fallbackPixels = []
let attachmentReads = 0
let namedCredentialCalls = 0
const nativeCalls = []
globalThis.fetch = async (input, init) => {
  const address = typeof input === 'string' || input instanceof URL ? String(input) : input.url
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && address === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    return Response.json({ version: currentDvrVersion })
  }
  if (method === 'POST' && address === 'https://opencode.ai/zen/go/v1/messages') {
    assert.ok(init.headers['x-api-key'] === fixtureAuthorization, 'wrong fixture authorization')
    assert.equal(init.headers['x-opencode-session'], 'fixture-corrected-image')
    const body = JSON.parse(init.body)
    const blocks = body.messages.flatMap(m => m.content)
    const images = blocks.filter(b => b.type === 'image')
    wire.push({ maxTokens: body.max_tokens, imageCount: images.length,
      exactStoredPng: images.length > 0 && images.every(b =>
        b.source.type === 'base64' && b.source.media_type === 'image/png' && b.source.data === storedPng),
      usedOffloadPlaceholder: blocks.some(b => b.type === 'text' && /image omitted to fit request image limits/.test(b.text)),
    })
    return Response.json({ content: [{ type: 'text', text: 'corrected fixture answer' }], stop_reason: 'end_turn' })
  }
  blockedFetches++
  throw new Error('This fixture forbids all non-fixture HTTP')
}

let ctx
try {
  const [
    { Context }, llm, { default: TypertRegistry }, { default: RemoteAccess },
    { default: SystemPrompt }, { default: Tools }, { default: AttachmentLocal }, dvr,
  ] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    host('dsh-llm'),
    host('dsh-typert-registry'),
    host('dsh-api-remote-access'),
    host('dsh-system-prompt'),
    host('dsh-tools'),
    host('dsh-attachment-local'),
    import('../lib/public-entry.js'),
  ])

  class CountedAttachments extends AttachmentLocal {
    async readImage(...args) {
      attachmentReads++
      const behavior = nextReads.shift()
      if (behavior === 'throw') throw new Error('synthetic HTTP 403 from local read')
      if (behavior === 'empty') return { data: new Uint8Array(0) }
      if (behavior === 'wrong-type') return { data: 'fixture returned non-binary data' }
      if (behavior === 'abort') abortDuringRead.abort()
      return super.readImage(...args)
    }
  }
  const pair = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const fallback = { provider: 'fixture-fallback', model: 'fixture' }
  const materialized = {
    provider: pair.provider,
    apiKeyEnv: 'DVR_CORRECTED_IMAGE_AUTH_FIXTURE',
    api: 'openai-completions',
    piProvider: {
      getModels: () => [{ id: pair.model, api: 'openai-completions', baseUrl: 'https://opencode.ai/zen/go/v1' }],
      auth: { apiKey: { resolve: async () => assert.fail('named credential must retain authority') } },
    },
  }
  class FixtureAdapter extends llm.LlmAdapter {
    config = { profiles: () => new Map([[pair.provider, materialized]]) }
    providerInfo(id) { return { id, name: id } }
    async resolveModel(provider, id) {
      return { provider, id, name: id, inputModalities: ['text', 'image'], defaultMaxTokens: 81 }
    }
    async listModels(provider) { return [await this.resolveModel(provider, provider === pair.provider ? pair.model : fallback.model)] }
    async *stream(options) {
      nativeCalls.push({ provider: options.provider, maxTokens: options.maxTokens })
      const retained = options.messages.flatMap(m => m.content)
        .filter(block => block.type === 'image' && block.offloaded !== true)
      for (const image of retained) {
        const stored = await ctx.get('attachments').readImage(image.attachment, options.signal)
        assert.ok(stored.data.byteLength > 0)
      }
      fallbackPixels.push(retained.length)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'native fixture answer' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'native fixture answer' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  ctx = new Context()
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(llm.default)
  if (anchor) {
    // Packaged rc.2's plugin composition requires these Session/Agent owners
    // to mount before invoking the published DVR entry.
    for (const id of ['dsh-session-store', 'dsh-session-data-persisted', 'dsh-session-projection']) {
      await ctx.plugin((await host(id)).default)
    }
  }
  await ctx.plugin(CountedAttachments, { dshHome: process.env.DSH_HOME })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  if (anchor) {
    for (const id of ['dsh-agent', 'dsh-agent-loop', 'dsh-commands', 'dsh-api-gateway']) {
      await ctx.plugin((await host(id)).default)
    }
  }
  ctx.provide('credentials', { resolve: async (ref) => {
    assert.equal(ref, materialized.apiKeyEnv)
    namedCredentialCalls++
    return { value: fixtureAuthorization }
  } })
  ctx.llm.registerAdapter([pair.provider], new FixtureAdapter())
  ctx.llm.registerAdapter([fallback.provider], new FixtureAdapter())
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
      freeFallback: false, downscale: false, cache: false, progressiveTools: false,
      backgroundBenchmarking: 'off', providers: [pair, fallback],
    }))
  } })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const attachment = await ctx.get('attachments').saveImage({ data: png, mediaType: 'image/png' })
  storedPng = Buffer.from((await ctx.get('attachments').readImage(attachment)).data).toString('base64')
  const messages = [{ role: 'user', content: [
    { type: 'image', attachment }, { type: 'text', text: 'fixture image' },
  ] }]
  const route = { provider: 'vision-chain', model: pair.provider + '/' + pair.model }
  const run = async (name, requestMessages = messages, signal = AbortSignal.timeout(5000)) => {
    const before = { wire: wire.length, attachments: attachmentReads, credentials: namedCredentialCalls, native: nativeCalls.length }
    const prepared = await ctx.llm.prepareCall({ ...route, maxTokens: 17 }, signal)
    assert.equal(prepared.config.maxTokens, 17)
    const chunks = await Array.fromAsync(prepared.stream({
      ...prepared.config, messages: requestMessages, signal, sessionId: 'fixture-corrected-image',
    }))
    return {
      name, wire: wire.slice(before.wire),
      attachmentReads: attachmentReads - before.attachments,
      credentialReads: namedCredentialCalls - before.credentials,
      nativeCalls: nativeCalls.slice(before.native),
      terminal: chunks.at(-1).reason.kind, terminalCode: chunks.at(-1).reason.failure?.code,
      chunks: chunks.map(c => c.type),
      answer: chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''),
      fallbackImages: fallbackPixels.slice(before.native),
    }
  }

  const valid = await run('healthy retained image')
  const bad = []
  for (const mode of ['throw', 'empty', 'wrong-type']) {
    nextReads = [mode]
    bad.push(await run(mode + ' once; native receives original pixels'))
  }
  nextReads = ['healthy', 'empty']
  const partial = await run('one of two retained occurrences failed', [{ role: 'user', content: [
    { type: 'image', attachment }, { type: 'image', attachment }, { type: 'text', text: 'fixture pair' },
  ] }])
  const recovered = await run('healthy retained image after read failures')
  nextReads = ['throw']
  const offloaded = await run('offloaded occurrence is placeholder only', [
    { role: 'user', content: [{ type: 'image', attachment, offloaded: true }, { type: 'text', text: 'offloaded fixture' }] },
  ])
  assert.deepEqual(nextReads, ['throw'], 'offloaded content must not read the payload')
  nextReads = ['healthy', 'throw']
  const mixed = await run('offloaded and retained occurrence of the same image', [{ role: 'user', content: [
    { type: 'image', attachment, offloaded: true }, { type: 'image', attachment }, { type: 'text', text: 'mixed fixture' },
  ] }])
  assert.deepEqual(nextReads, ['throw'], 'only the retained occurrence reads bytes')
  abortDuringRead = new AbortController()
  nextReads = ['abort']
  const aborted = await run('cancelled while reading retained attachment', messages, abortDuringRead.signal)
  console.log(JSON.stringify({ hostVersion: release.version, hostSourcePin: anchor ? undefined : pin.sha,
    packagedHost: Boolean(anchor), publishedEntry: true, preparedHostCalls: true, remoteRequests: false,
    valid, bad, partial, recovered, offloaded, mixed, aborted, blockedFetches }))
  const correctedGood = [{ maxTokens: 17, imageCount: 1, exactStoredPng: true, usedOffloadPlaceholder: false }]
  assert.deepEqual(valid.wire, correctedGood)
  assert.equal(valid.answer, 'corrected fixture answer')
  for (const rejected of bad) {
    assert.deepEqual(rejected.wire, [], rejected.name)
    assert.deepEqual(rejected.fallbackImages, [1], rejected.name)
    assert.equal(rejected.attachmentReads, 2, rejected.name)
    assert.equal(rejected.answer, 'native fixture answer', rejected.name)
    assert.equal(rejected.terminal, 'stop', rejected.name)
  }
  assert.deepEqual(partial.wire, [])
  assert.deepEqual(partial.fallbackImages, [2])
  assert.equal(partial.attachmentReads, 4)
  assert.equal(partial.answer, 'native fixture answer')
  assert.deepEqual(recovered.wire, correctedGood)
  assert.equal(recovered.answer, 'corrected fixture answer', 'local failure did not trip provider')
  assert.deepEqual(offloaded.wire, [{ maxTokens: 17, imageCount: 0, exactStoredPng: false, usedOffloadPlaceholder: true }])
  assert.equal(offloaded.answer, 'corrected fixture answer')
  assert.equal(offloaded.attachmentReads, 0)
  assert.deepEqual(mixed.wire, [{ ...correctedGood[0], usedOffloadPlaceholder: true }])
  assert.equal(mixed.answer, 'corrected fixture answer')
  assert.equal(mixed.attachmentReads, 1)
  assert.deepEqual(mixed.nativeCalls, [])
  assert.deepEqual(aborted.wire, [])
  assert.deepEqual(aborted.nativeCalls, [])
  assert.equal(aborted.terminal, 'aborted')
  assert.equal(blockedFetches, 0)
} finally {
  await ctx?.fiber.dispose()
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
