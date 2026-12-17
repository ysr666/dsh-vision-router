// #1000: actual pinned Host + DVR public entry, fixture-only reasoning evidence.
// No personal profile, credentials, external endpoint, or production changes.
import assert from 'node:assert/strict'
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
// Isolate startup's optional update check as well; this process never calls
// the real fetch. All model response chunks come from the adapters below.
process.env.npm_config_registry = 'https://registry.npmjs.org'
const blockedFetches = []
let updateReads = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrPkg.version })
  }
  blockedFetches.push({ method, url: url.origin + url.pathname })
  throw new Error('The reasoning fixture forbids HTTP transport')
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
  const requests = []
  let failPrimary = false
  class FixtureAdapter extends llm.LlmAdapter {
    constructor(pair, defaultEffort) {
      super()
      this.pair = pair
      this.defaultEffort = defaultEffort
    }
    providerInfo(id) { return { id, name: id } }
    async listModels(provider) { return [await this.resolveModel(provider, this.pair.model)] }
    async resolveModel(provider, id) {
      assert.equal(provider, this.pair.provider)
      assert.equal(id, this.pair.model)
      return {
        provider, id, name: id, inputModalities: ['text', 'image'],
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
        provider: options.provider, model: options.model, effort: options.reasoningEffort,
        receivesDefaultMarker: Object.hasOwn(options, 'adapterDefaults'),
      })
      if (this.pair === primary && failPrimary) {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'synthetic primary failure' } } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'fixture answer' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture answer' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  ctx = new Context()
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(llm.default)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(AttachmentLocal, { dshHome: process.env.DSH_HOME })
  ctx.llm.registerAdapter([primary.provider], new FixtureAdapter(primary, 'primary-default'))
  ctx.llm.registerAdapter([fallback.provider], new FixtureAdapter(fallback, 'fallback-default'))
  await ctx.plugin({
    inject: dvr.inject,
    apply(scope) {
      return dvr.apply(scope, dvr.Config({
        routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
        backgroundBenchmarking: 'off', freeFallback: false, providers: [primary, fallback],
      }))
    },
  })
  const messages = [llm.createUserMessage({ content: [{ type: 'text', text: 'Fixture only.' }] })]
  const dispatch = async prepared => Array.fromAsync(prepared.stream({ ...prepared.config, messages }))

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
    { ...primary, effort: 'primary-default', receivesDefaultMarker: false },
    { ...primary, effort: 'primary-default', receivesDefaultMarker: false },
  ])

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
  assert.equal(requests.length, 0, 'explicit Chain effort must fail before reaching any candidate')

  failPrimary = true
  const chain = await ctx.llm.prepareCall(route)
  assert.equal(chain.config.reasoningEffort, undefined)
  assert.equal(chain.adapterDefaults.reasoningEffort, undefined)
  assert.equal((await dispatch(chain)).at(-1)?.reason?.kind, 'stop')
  assert.deepEqual(requests, [
    { ...primary, effort: 'primary-default', receivesDefaultMarker: false },
    { ...fallback, effort: 'fallback-default', receivesDefaultMarker: false },
  ], 'default Chain fallback resolves each exact native adapter independently')
  assert.deepEqual(blockedFetches, [])

  console.log(JSON.stringify({
    hostVersion: pkg.version, expectedHostPin: pin.sha,
    explicitChainEffort: unsupported.code, adapterReceivesOriginMarker: false,
    selectedCatalogPair: route.model, candidateRequests: requests,
    resolvesUnlistedModelId: true, fixtureTransportOnly: true, interceptedUpdateReads: updateReads,
  }))
} finally {
  await ctx?.fiber.dispose()
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
