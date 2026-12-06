// #912: exact Alpha.3 Host, DVR public plugin, native Gateway, real JSONL
// and policy storage. Only model output is synthetic; no network or secrets.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = p => import(pathToFileURL(join(root, p)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const [
  { Context }, llm, { mountAgentLoopTestDependencies }, { mountWorkingDirectoryFixture },
  { default: AgentLoop }, Jsonl, { default: TypertRegistry }, { default: RemoteAccess },
  { default: Gateway }, Commands, { default: AttachmentLocal }, { default: Storage },
  StorageJson, StorageDomain, dvr,
] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/test-support/agent-loop-testkit/src/index.ts'),
  host('packages/subagent/subagent/tests/working-directory-fixture.ts'),
  host('packages/core/agent-loop/src/index.ts'),
  host('packages/session/session-persistence-jsonl/src/index.ts'),
  host('packages/typert/registry/src/index.ts'),
  host('packages/api/remote-access/src/index.ts'),
  host('packages/api/gateway/src/index.ts'),
  host('packages/interaction/commands/src/index.ts'),
  host('packages/attachment/attachment-local/src/index.ts'),
  host('packages/storage/storage/src/index.ts'),
  host('packages/storage/storage-json/src/index.ts'),
  host('packages/storage/storage-domain/src/index.ts'),
  import('../lib/public-entry.js'),
])
const rootDir = await mkdtemp(join(tmpdir(), 'dvr-default-vision-'))
const ctx = new Context()
const requests = []
class Fixture extends llm.LlmAdapter {
  providerInfo(id) { return { id, name: id } }
  async listModels(provider) { return Promise.all(['native', 'text'].map(id => this.resolveModel(provider, id))) }
  async resolveModel(provider, id) {
    return { provider, id, name: id, inputModalities: id === 'native' ? ['text', 'image'] : ['text'],
      contextWindow: 128000, context: { contextWindow: 128000 }, maxTokens: 1024, defaultMaxTokens: 1024 }
  }
  async *stream(options) {
    requests.push(options)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'fixture answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
const signal = AbortSignal.timeout(60000)
const handles = new Set()
try {
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await mountAgentLoopTestDependencies(ctx)
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(AttachmentLocal, { dshHome: rootDir })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(rootDir, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(Jsonl, { root: join(rootDir, 'sessions'), compression: 'zstd' })
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(Commands.default)
  await ctx.plugin(Gateway)
  const provider = 'dvr-default-proof'
  ctx.llm.registerAdapter([provider], new Fixture())
  const create = async (sessionId, model = 'native') => {
    const h = await ctx.agents.create({ sessionId, agentOptions: { provider, model }, signal })
    handles.add(h)
    return h
  }
  const prior = await create('dvr-existing-empty')
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({ visionOnByDefault: true, tool: true, routing: false,
      progressiveTools: false, autoWrapProviders: false, wrappedProviders: [],
      providers: [], freeFallback: false, downscale: false, cache: false }))
  } })
  const owner = { id: 'dvr-owner', ctx, principal: { kind: 'owner' },
    interactions: 'answer', signal, dispose: async () => {} }
  const view = async agent => {
    const stream = await ctx.typertGateway.stream({ peer: owner, namespace: 'dvrNativeVision',
      method: 'observe', args: { agentId: agent.id }, signal })
    const it = stream[Symbol.asyncIterator]()
    try { return (await it.next()).value } finally { await it.return?.() }
  }
  const turn = async (agent, expected) => {
    const before = requests.length
    agent.followup(llm.createUserMessage({ source: { kind: 'user' },
      content: [{ type: 'text', text: 'default Vision test' }] }))
    await agent.whenIdle()
    assert.equal(requests.length, before + 1, JSON.stringify(agent.session.snapshotEvents().findLast(e => e.type === 'turn/end')?.data))
    const actual = requests.at(-1)
    assert.equal(actual.sessionId, agent.id)
    assert.equal((actual.tools ?? []).some(t => t.name === 'vision_describe'), expected)
  }
  assert.equal((await view(prior.agent)).enabled, false, 'existing empty session must not be enabled by plugin startup')
  let lifecycle
  const detach = ctx.on('agent/created', ({ agent, source, signal }) => {
    if (agent.id !== 'dvr-fresh-native') return
    lifecycle = { source, signalPresent: signal != null, aborted: signal?.aborted,
      firstLiveSeq: agent.session.firstLiveSeq, inheritedEventCount: agent.session.inheritedEventCount,
      header: { isSeeded: agent.session.header.isSeeded, origin: agent.session.header.origin,
        parentPresent: agent.session.header.parentSession !== undefined, delegationDepth: agent.session.header.delegationDepth },
      sameRegistryIdentity: ctx.agents.get(agent.id) === agent,
      selectionPresent: agent.model.current() !== undefined,
      requestHeaderPresent: agent.session.requestHeader() !== undefined }
  }, { global: true })
  const fresh = await create('dvr-fresh-native')
  detach?.()
  console.log(JSON.stringify({ scenario: 'actual creation boundary', lifecycle }))
  const initial = await view(fresh.agent)
  assert.equal(initial.kind, 'native', JSON.stringify(initial))
  assert.equal(initial.enabled, true, 'new native Session must be initialized before publication completes: ' + JSON.stringify({ initial, lifecycle }))
  assert.equal(initial.durable, true)
  assert.equal(fresh.agent.model.current().model, 'native')
  await turn(fresh.agent, true)
  const text = await create('dvr-fresh-text', 'text')
  assert.equal((await view(text.agent)).kind, 'legacy')
  await turn(text.agent, false)
  const off = await ctx.typertGateway.invoke({ peer: owner, namespace: 'dvrNativeVision', method: 'set',
    args: { agentId: fresh.agent.id, request: { enabled: false, selection: { provider, model: 'native' } } }, signal })
  assert.equal(off.kind, 'success', JSON.stringify(off))
  assert.equal((await view(fresh.agent)).enabled, false)
  await turn(fresh.agent, false)
  const id = fresh.agent.id
  await fresh.dispose()
  handles.delete(fresh)
  const resumed = await ctx.agents.resume({ resumeSessionId: id, agentOptions: { provider, model: 'native' }, signal })
  handles.add(resumed)
  assert.equal((await view(resumed.agent)).enabled, false, 'durable OFF must survive cold resume despite default ON')
  await turn(resumed.agent, false)
  await turn(prior.agent, false)
  console.log(JSON.stringify({ scenario: 'exact alpha3 new native Session default', existingEmptyOff: true,
    freshNativeOn: true, textRouteUnchanged: true, explicitOffSurvivesResume: true, requests: requests.length }))
} finally {
  try { for (const h of handles) await h.dispose() } finally {
    try { await ctx.fiber.dispose() } finally { await rm(rootDir, { recursive: true, force: true }) }
  }
}
