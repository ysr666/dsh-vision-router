// Actual pinned Host pi-ai registry and two local HTTP endpoints. No external
// model, provider credentials or persistent profile are used.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createLiveModelDiscoveryManager, providerTransportFor, configuredProviderTransports } from '../lib/live-model-discovery.js'
import { providerProfilePair } from '../lib/provider-profile-authority.js'
import { resolveChannelBridgeTransport, isOpenAIHttpBridgeTransport, callOpenAICompatible } from '../lib/core-primitives.js'
import { contextWithVisionBackendRuntimePolicy } from '../lib/vision-backend-runtime-policy.js'
import { resolveChannelProviderCredential } from '../lib/provider-credential-resolution.js'

const root = resolve(process.env.DSH_SOURCE_ROOT)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const host = p => import(pathToFileURL(join(root, p)).href)
const [{ Context }, Llm, PiAi, ProviderRow] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/llm/llm-pi-ai/src/index.ts'),
  host('packages/llm/llm-pi-ai/src/provider-row.ts'),
])
const calls = []
const keys = new Map([['DVR_TEST_FIRST', randomUUID()], ['DVR_TEST_SECOND', randomUUID()]])
const servers = []
const fixture = await mkdtemp(join(tmpdir(), 'dvr-alpha3-provider-'))
const ctx = new Context()
let manager
async function endpoint(label) {
  const server = createServer(async (req, res) => {
    const hit = { label, path: req.url, auth: req.headers.authorization }
    if (req.method === 'POST') {
      const body = []
      for await (const chunk of req) body.push(chunk)
      hit.body = JSON.parse(Buffer.concat(body).toString('utf8'))
    }
    calls.push(hit)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(req.method === 'POST'
      ? { choices: [{ message: { content: label }, finish_reason: 'stop' }] }
      : { data: [{ id: label }] }))
  })
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port + '/v1'
}
const profile = (baseURL, ref) => ({
  api: 'openai-completions', baseURL, models: [{ id: 'm', input: ['text'] }],
  ...(ref ? { apiKeyEnv: ref } : {}),
})
const route = 'dvr-proof'
let registered
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh1sAAAAASUVORK5CYII=', 'base64')
const dispatch = async () => {
  // Keep the actual Host LLM, provider registration and credentials. Only
  // the tool invocation/attachment reader is fixture-driven.
  const boundary = contextWithVisionBackendRuntimePolicy({
    llm: ctx.llm,
    tools: { register(def) { registered = def; return () => {} } },
    get: name => name === 'attachments'
      ? { readImage: async () => ({ data: png, mediaType: 'image/png' }) }
      : ctx.get(name),
  }, {
    core: { resolveChannelBridgeTransport, isOpenAIHttpBridgeTransport, callOpenAICompatible },
    config: { providers: [{ provider: route, model: 'm' }], freeFallback: false },
  })
  boundary.tools.register({
    name: 'vision_describe',
    async execute() {
      const chunks = []
      for await (const chunk of boundary.llm.stream({
        provider: route, model: 'm', maxTokens: 64, signal: AbortSignal.timeout(5000),
        messages: [{ role: 'user', content: [
          { type: 'image', attachment: { attachmentId: 'fixture-image', mediaType: 'image/png' } },
          { type: 'text', text: 'describe image' },
        ] }],
      })) chunks.push(chunk)
      return chunks
    },
  })
  return registered.execute()
}
async function probe(expectedBase, ref, expectedModel) {
  const transport = providerTransportFor(ctx, route)
  assert.equal(transport?.baseURL, expectedBase)
  assert.equal(transport?.apiKeyEnv, ref)
  const { rawProfile, resolvedProfile } = providerProfilePair(ctx, route)
  assert.equal(resolvedProfile.provider, route)
  const bridge = resolveChannelBridgeTransport(rawProfile, resolvedProfile, 'm')
  assert.equal(bridge.baseURL, expectedBase)
  assert.equal(bridge.api, 'openai-completions')
  assert.equal(bridge.apiKeyEnv, ref)
  assert.equal(await resolveChannelProviderCredential(ctx, { transport: bridge, resolvedProfile }), keys.get(ref))
  manager.queueConfigured()
  for (let i = 0; i < 500; i++) {
    const snapshot = await manager.snapshot()
    if (!snapshot.refreshing) break
    await new Promise(r => setTimeout(r, 10))
  }
  assert.equal(manager.hasModel(route, expectedModel), true)
  assert.deepEqual(calls.at(-1), { label: expectedModel, path: '/v1/models', auth: ref ? 'Bearer ' + keys.get(ref) : undefined })
  const result = await dispatch()
  assert.ok(result.some(chunk => chunk.type === 'text-delta' && chunk.text === expectedModel))
  const post = calls.at(-1)
  assert.equal(post.label, expectedModel)
  assert.equal(post.path, '/v1/chat/completions')
  assert.equal(post.auth, ref ? 'Bearer ' + keys.get(ref) : undefined)
  assert.equal(post.body.model, 'm')
  assert.ok(post.body.messages[0].content.some(part => part.type === 'image_url' && part.image_url.url === 'data:image/png;base64,' + png.toString('base64')))
}
try {
  const first = await endpoint('first-model')
  const second = await endpoint('second-model')
  await ctx.plugin(Llm.default)
  ctx.provide('credentials', { resolve: async ref => keys.has(ref) ? { value: keys.get(ref) } : undefined })
  await ctx.plugin(PiAi, { providers: { [route]: profile(first, 'DVR_TEST_FIRST') } })
  manager = createLiveModelDiscoveryManager(ctx, { cacheFile: join(fixture, 'live-models.json') })
  await manager.ready()
  await probe(first, 'DVR_TEST_FIRST', 'first-model')
  const override = await ctx.plugin(ProviderRow, { provider: route, ...profile(second, 'DVR_TEST_SECOND') })
  assert.equal(manager.hasModel(route, 'first-model'), false)
  await probe(second, 'DVR_TEST_SECOND', 'second-model')
  assert.equal(manager.hasModel(route, 'first-model'), false)
  await override.dispose()
  await probe(first, 'DVR_TEST_FIRST', 'first-model')
  const anonymous = await ctx.plugin(ProviderRow, { provider: route, ...profile(second) })
  await probe(second, undefined, 'second-model')
  await anonymous.dispose()
  const standalone = await ctx.plugin(ProviderRow, { provider: 'dvr-standalone', ...profile(second, 'DVR_TEST_SECOND') })
  assert.equal(providerTransportFor(ctx, 'dvr-standalone').baseURL, second)
  assert.ok(configuredProviderTransports(ctx).some(x => x.provider === 'dvr-standalone'))
  await standalone.dispose()
  assert.equal(providerTransportFor(ctx, 'dvr-standalone'), undefined)
  const missing = await ctx.plugin(ProviderRow, { provider: route, ...profile(second, 'DVR_TEST_MISSING') })
  const count = calls.length
  manager.queueConfigured()
  for (let i = 0; i < 500; i++) {
    if (!(await manager.snapshot()).refreshing) break
    await new Promise(r => setTimeout(r, 10))
  }
  await assert.rejects(dispatch(), /channel credential could not be resolved/)
  assert.equal(calls.length, count, 'unresolved named credential must not send HTTP')
  assert.equal(manager.hasModel(route, 'second-model'), false)
  await missing.dispose()
  console.log(JSON.stringify({ scenario: 'real pi-ai provider rows + DVR discovery/bridge authority', requests: calls.length, override: true, withdrawal: true, standalone: true, missingCredentialDenied: true, actualImageBridgeDispatch: true }))
} finally {
  await manager?.dispose()
  await ctx.fiber.dispose()
  await Promise.all(servers.map(server => new Promise(r => { server.close(r); server.closeAllConnections?.() })))
  await rm(fixture, { recursive: true, force: true })
}
