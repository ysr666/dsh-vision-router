// #1000 / #374: actual pinned Host + DVR public entry, fixture-only call authority.
// No personal profile, credentials, external endpoint, or production changes.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'DSH_SOURCE_ROOT required: checkout the pinned Host and install its dependencies first')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const pin = readCurrentHostPin()
const pkg = JSON.parse(await readFile(join(root, 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(pkg.version, pin.version, 'this characterization targets the current Host pin')
const home = await mkdtemp(join(tmpdir(), 'dvr-chain-reasoning-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
const host = p => import(pathToFileURL(join(root, p)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const originalFetch = globalThis.fetch
const dvrPkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
// Capture the corrected Messages wire and optional startup update check;
// nothing calls real fetch. Native adapters below emit only synthetic output.
process.env.npm_config_registry = 'https://registry.npmjs.org'
const blockedFetches = []
const correctedWire = []
// Noncredential sentinel scoped to this process; it never leaves the fixture.
const fixtureAuthValue = randomUUID()
const correctedURL = 'https://opencode.ai/zen/go/v1/messages'
let updateReads = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrPkg.version })
  }
  if (method === 'POST' && url.href === correctedURL) {
    assert.ok(new Headers(init?.headers).get('x-api-key') === fixtureAuthValue, 'use only fixture-generated authorization')
    correctedWire.push({ body: JSON.parse(init.body), sessionId: init.headers['x-opencode-session'] })
    return Response.json({
      content: [{ type: 'text', text: 'corrected fixture answer' }], stop_reason: 'end_turn',
    })
  }
  blockedFetches.push({ method, url: url.origin + url.pathname })
  throw new Error('The Chain authority fixture forbids all other HTTP transport')
}

let ctx
try {
  const [
    { Context }, llm, { default: TypertRegistry }, { default: RemoteAccess },
    { default: SystemPrompt }, { default: Tools }, { default: AttachmentLocal }, dvr,
  ] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    host('packages/core/system-prompt/src/index.ts'),
    host('packages/core/tools/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    import('../lib/public-entry.js'),
  ])

  const primary = { provider: 'fixture-primary', model: 'fixture/primary' }
  const fallback = { provider: 'fixture-fallback', model: 'fixture/fallback' }
  const corrected = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const requests = []
  const nestedCalls = []
  const selectedControls = (value) => Object.fromEntries(
    ['reasoningEffort', 'maxTokens', 'temperature', 'stop']
      .filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]),
  )
  const unavailable = new Set()
  class FixtureAdapter extends llm.LlmAdapter {
    constructor(pair, defaultEffort, defaultMaxTokens) {
      super()
      this.pair = pair
      this.defaultEffort = defaultEffort
      this.defaultMaxTokens = defaultMaxTokens
    }
    providerInfo(id) { return { id, name: id } }
    async listModels(provider) { return [await this.resolveModel(provider, this.pair.model)] }
    async resolveModel(provider, id) {
      assert.equal(provider, this.pair.provider)
      assert.equal(id, this.pair.model)
      return {
        provider, id, name: id, inputModalities: ['text', 'image'],
        defaultMaxTokens: this.defaultMaxTokens,
        reasoning: {
          defaultEffort: this.defaultEffort,
          efforts: [
            { id: this.defaultEffort, name: 'Fixture adapter default' },
            { id: 'shared-label', name: this.pair.provider + ' privately-owned effort' },
          ],
        },
      }
    }
    async *stream(options) {
      requests.push({
        provider: options.provider, model: options.model, ...selectedControls(options),
        receivesDefaultMarker: Object.hasOwn(options, 'adapterDefaults'),
      })
      if (unavailable.has(this.pair)) {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'synthetic primary failure' } } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'fixture answer' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture answer' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  class CorrectedCatalogFixture extends llm.LlmAdapter {
    config = { profiles: () => new Map([[corrected.provider, { piProvider: {
      getModels: () => [{ id: corrected.model, api: 'openai-completions', baseUrl: 'https://opencode.ai/zen/go/v1' }],
      auth: { apiKey: { resolve: async () => ({ auth: { apiKey: fixtureAuthValue } }) } },
    } }]]) }
    providerInfo(id) { return { id, name: 'Synthetic incorrect catalog entry' } }
    async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } }
    async listModels(provider) { return [await this.resolveModel(provider, corrected.model)] }
    async *stream() { assert.fail('the known-corrected provider must not dispatch through the native adapter') }
  }

  ctx = new Context()
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(llm.default)
  for (const path of [
    'packages/core/session-store/src/index.ts',
    'packages/session/session-data-persisted/src/index.ts',
    'packages/session/session-projection/src/index.ts',
  ]) await ctx.plugin((await host(path)).default)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(AttachmentLocal, { dshHome: process.env.DSH_HOME })
  ctx.llm.registerAdapter([primary.provider], new FixtureAdapter(primary, 'primary-default', 73))
  ctx.llm.registerAdapter([fallback.provider], new FixtureAdapter(fallback, 'fallback-default', 91))
  ctx.llm.registerAdapter([corrected.provider], new CorrectedCatalogFixture())
  ctx.on('llm/stream', (options, next) => {
    if (options.provider !== 'vision-chain') {
      nestedCalls.push({ provider: options.provider, controls: selectedControls(options), system: options.system })
    }
    return next()
  })
  await ctx.plugin({
    inject: dvr.inject,
    apply(scope) {
      return dvr.apply(scope, dvr.Config({
        routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
        backgroundBenchmarking: 'off', freeFallback: false, providers: [primary, fallback, corrected],
      }))
    },
  })
  const messages = [llm.createUserMessage({ content: [{ type: 'text', text: 'Fixture only.' }] })]
  const dispatch = async (prepared, input = {}) => Array.fromAsync(prepared.stream({
    ...prepared.config, messages, sessionId: 'fixture-chain-authority', ...input,
    signal: AbortSignal.timeout(5000),
  }))

  // One adapter observes the same effective effort for a Host-derived default
  // and a caller who explicitly passed the same ID. The distinction stays on
  // the Host's prepared handle, not the adapter-facing GenerateOptions.
  const defaulted = await ctx.llm.prepareCall(primary)
  const explicit = await ctx.llm.prepareCall({ ...primary, reasoningEffort: 'primary-default' })
  assert.equal(defaulted.config.reasoningEffort, 'primary-default')
  assert.deepEqual(defaulted.config, explicit.config)
  assert.equal(defaulted.adapterDefaults.reasoningEffort, true)
  assert.equal(explicit.adapterDefaults.reasoningEffort, undefined)
  assert.equal((await dispatch(defaulted)).at(-1)?.reason?.kind, 'stop')
  assert.equal((await dispatch(explicit)).at(-1)?.reason?.kind, 'stop')
  assert.deepEqual(requests.splice(0), [
    { ...primary, reasoningEffort: 'primary-default', maxTokens: 73, receivesDefaultMarker: false },
    { ...primary, reasoningEffort: 'primary-default', maxTokens: 73, receivesDefaultMarker: false },
  ])
  nestedCalls.length = 0

  const route = { provider: 'vision-chain', model: fallback.provider + '/' + fallback.model }
  const list = await ctx.llm.listModels(route.provider)
  assert.ok(list.some(row => row.id === route.model))
  assert.ok(list.every(row => row.reasoning === undefined))
  const model = await ctx.llm.resolveModelInfo(route.provider, route.model)
  assert.equal(model.reasoning, undefined)
  // The selected composite metadata is not a promise about the first or only
  // backend that actually runs; unknown IDs currently resolve too.
  const alias = await ctx.llm.resolveModelInfo(route.provider, 'unlisted-fixture-id')
  assert.equal(alias.id, 'unlisted-fixture-id')

  const inadmissible = { ...route, reasoningEffort: 'shared-label' }
  const unsupported = { code: 'UNSUPPORTED_REASONING_EFFORT' }
  await assert.rejects(ctx.llm.resolveCallConfig(inadmissible), unsupported)
  await assert.rejects(ctx.llm.prepareCall(inadmissible), unsupported)
  const rejected = await Array.fromAsync(ctx.llm.stream({ ...inadmissible, messages }))
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0]?.reason?.failure?.code, unsupported.code)
  const correctedRoute = { provider: 'vision-chain', model: corrected.provider + '/' + corrected.model }
  await assert.rejects(ctx.llm.prepareCall({ ...correctedRoute, reasoningEffort: 'shared-label' }), unsupported)
  assert.equal(requests.length + nestedCalls.length + correctedWire.length, 0,
    'explicit Chain effort must fail before reaching any candidate or corrected transport')

  unavailable.add(primary)
  const outer = { maxTokens: 17, temperature: 0, stop: ['caller-stop'] }
  const system = 'one-shot fixture instruction'
  const chain = await ctx.llm.prepareCall({ ...route, ...outer })
  assert.deepEqual(selectedControls(chain.config), outer)
  assert.deepEqual(chain.adapterDefaults, {})
  const expectedPreparedNative = [
    { provider: primary.provider, controls: outer,
      effective: { ...outer, reasoningEffort: 'primary-default' } },
    { provider: fallback.provider, controls: outer,
      effective: { ...outer, reasoningEffort: 'fallback-default' } },
  ]
  const dispatchWithNativePreparations = async (chainCall, input) => {
    const preparations = []
    const originalPrepare = ctx.llm.prepareCall
    ctx.llm.prepareCall = async function (config, ...rest) {
      const prepared = await originalPrepare.call(this, config, ...rest)
      if (config.provider === primary.provider || config.provider === fallback.provider) {
        preparations.push({ provider: config.provider, controls: selectedControls(config),
          effective: selectedControls(prepared.config) })
      }
      return prepared
    }
    try {
      const chunks = await dispatch(chainCall, input)
      assert.deepEqual(preparations, expectedPreparedNative)
      return chunks
    } finally {
      ctx.llm.prepareCall = originalPrepare
    }
  }
  assert.equal((await dispatchWithNativePreparations(chain, { system })).at(-1)?.reason?.kind, 'stop')
  nestedCalls.length = 0
  const nativeRequests = [
    { ...primary, reasoningEffort: 'primary-default', ...outer, receivesDefaultMarker: false },
    { ...fallback, reasoningEffort: 'fallback-default', ...outer, receivesDefaultMarker: false },
  ]
  assert.deepEqual(requests.splice(0), nativeRequests, 'explicit cap reaches both exact native targets')
  const defaultChain = await ctx.llm.prepareCall(route)
  assert.equal((await dispatch(defaultChain, { system })).at(-1)?.reason?.kind, 'stop')
  const expectedNested = [
    { provider: primary.provider, controls: {}, system },
    { provider: fallback.provider, controls: {}, system },
  ]
  assert.deepEqual(nestedCalls.splice(0), expectedNested,
    'omitted cap keeps the original raw native admission')
  assert.deepEqual(requests.splice(0), [
    { ...primary, reasoningEffort: 'primary-default', maxTokens: 73, receivesDefaultMarker: false },
    { ...fallback, reasoningEffort: 'fallback-default', maxTokens: 91, receivesDefaultMarker: false },
  ], 'omitted cap keeps independent exact native defaults')
  assert.equal(correctedWire.length, 0)

  unavailable.add(fallback)
  const direct = await ctx.llm.prepareCall({ ...correctedRoute, ...outer })
  const effect = await dispatchWithNativePreparations(direct, { system })
  assert.equal(effect.at(-1)?.reason?.kind, 'stop')
  assert.equal(effect.find(chunk => chunk.type === 'text-delta')?.text, 'corrected fixture answer')
  assert.ok(nestedCalls.splice(0).every(row => row.provider === primary.provider || row.provider === fallback.provider),
    'corrected direct transport must not enter the Host adapter stream')
  assert.deepEqual(requests.splice(0), nativeRequests)
  assert.equal(correctedWire.length, 1)
  const [explicitWire] = correctedWire
  assert.equal(explicitWire.sessionId, 'fixture-chain-authority')
  assert.deepEqual(explicitWire.body, {
    model: corrected.model, messages: [{ role: 'user', content: [{ type: 'text', text: 'Fixture only.' }] }],
    max_tokens: 17, stream: false, temperature: 0, stop_sequences: ['caller-stop'], system,
  })
  const omitted = await ctx.llm.prepareCall(correctedRoute)
  assert.equal((await dispatch(omitted)).at(-1)?.reason?.kind, 'stop')
  assert.equal(correctedWire.length, 2)
  const omittedBody = correctedWire[1].body
  assert.equal(omittedBody.max_tokens, 65536, 'legacy Chain direct-wire default')
  assert.ok(['temperature', 'stop_sequences', 'system', 'thinking', 'reasoning_effort']
    .every(key => !Object.hasOwn(omittedBody, key)))
  for (const [invalid, diagnostic] of [
    [{ temperature: Infinity }, /temperature must be a finite number/],
    [{ stop: [7] }, /stop must be a list of strings/],
  ]) {
    const result = await dispatch(await ctx.llm.prepareCall({ ...correctedRoute, ...outer, ...invalid }))
    assert.equal(result.length, 1)
    assert.equal(result[0]?.reason?.failure?.code, 'INVALID_REQUEST')
    assert.match(result[0].reason.failure.message, diagnostic)
    assert.equal(correctedWire.length, 2, 'invalid corrected controls never reach the Messages wire')
  }
  const priorPair = [
    { role: 'user', content: [{ type: 'text', text: 'Fixture.' }] },
    { role: 'assistant', source: { kind: 'model', provider: 'vision-chain', model: correctedRoute.model }, id: 'fixture-assistant', content: [{ type: 'tool-call', id: 'fixture-call', name: 'fixture_echo', arguments: '{"x":"demo"}' }] },
    { role: 'tool', source: { kind: 'tool', callId: 'fixture-call' }, id: 'fixture-tool', toolCallId: 'fixture-call', content: [{ type: 'text', text: 'demo' }] },
    { role: 'user', content: [{ type: 'text', text: 'Continue without tools.' }] },
  ]
  const refused = await dispatch(await ctx.llm.prepareCall({ ...correctedRoute, ...outer }), { messages: priorPair })
  assert.equal(correctedWire.length, 2, 'history never reaches corrected Messages')
  assert.equal(refused.at(-1)?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
  assert.match(refused.at(-1)?.reason?.failure?.message, /corrected route cannot carry Host tool calls or results/)
  const end = await dispatch(await ctx.llm.prepareCall({ ...correctedRoute, ...outer }))
  assert.equal(end.at(-1)?.reason?.kind, 'stop')
  assert.equal(correctedWire.length, 3, 'incompatibility must not poison provider health for ordinary path')
  console.log(JSON.stringify({ correctedToolHistoryBeforeWire: true, ordinaryFollowupUnchanged: true }))
  assert.deepEqual(blockedFetches, [])

  console.log(JSON.stringify({
    hostVersion: pkg.version, expectedHostPin: pin.sha,
    explicitChainEffort: unsupported.code, adapterReceivesOriginMarker: false,
    selectedCatalogPair: route.model, candidateRequests: nativeRequests,
    nativePreparedAdmission: expectedPreparedNative, nativeOmittedAdmission: expectedNested, correctedWire,
    resolvesUnlistedModelId: true, fixtureTransportOnly: true, interceptedUpdateReads: updateReads,
  }))
} finally {
  await ctx?.fiber.dispose()
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
