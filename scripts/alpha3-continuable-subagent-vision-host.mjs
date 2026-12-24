// Real 0.2.3-alpha.3 local continuable subagent, Gateway and DVR public
// entry. Synthetic adapter only; no external model calls or credentials.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = resolve(process.env.DSH_SOURCE_ROOT)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const host = p => import(pathToFileURL(join(root, p)).href)
const [
  { Context }, llm, { mountAgentLoopTestDependencies }, { mountWorkingDirectoryFixture },
  { default: AgentLoop }, { default: Subagents }, Spawn, Jsonl, { TestSessionQuery },
  { default: TypertRegistry }, { default: RemoteAccess }, { default: Gateway }, Commands,
  { default: AttachmentLocal }, { default: Storage }, StorageJson, StorageDomain, dvr,
] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/test-support/agent-loop-testkit/src/index.ts'),
  host('packages/subagent/subagent/tests/working-directory-fixture.ts'),
  host('packages/core/agent-loop/src/index.ts'),
  host('packages/subagent/subagent/src/index.ts'),
  host('packages/subagent/subagent-spawn-in-process/src/index.ts'),
  host('packages/session/session-persistence-jsonl/src/index.ts'),
  host('packages/subagent/subagent/tests/test-session-query.ts'),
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
const rootDir = await mkdtemp(join(tmpdir(), 'dvr-alpha3-subagent-'))
const ctx = new Context()
const gates = []
const requests = []
const wait = async (fn, label) => {
  for (let i = 0; i < 800; i++) {
    const value = fn()
    if (value) return value
    await new Promise(r => setTimeout(r, 10))
  }
  throw Error('timed out: ' + label)
}
class Source extends llm.LlmAdapter {
  providerInfo(id) { return { id, name: id } }
  async listModels(provider) { return Promise.all(['initial', 'selected'].map(model => this.resolveModel(provider, model))) }
  async resolveModel(provider, model) { return { provider, id: model, name: model, inputModalities: ['text', 'image'], maxTokens: 1024 } }
  async *stream(options) {
    const gate = Promise.withResolvers()
    gates.push(gate)
    requests.push(options)
    await gate.promise
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'local fixture complete' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'local fixture complete' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
let observer
const signal = AbortSignal.timeout(30000)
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
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(TestSessionQuery)
  await ctx.plugin(Subagents, {})
  await ctx.plugin(Spawn, { providerName: 'spawn' })
  await ctx.plugin(Commands.default)
  await ctx.plugin(Gateway)
  ctx.llm.registerAdapter(['dvr-child-proof'], new Source())
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      tool: true, routing: false, progressiveTools: false,
      autoWrapProviders: false, wrappedProviders: [], providers: [],
      freeFallback: false, downscale: false, cache: false,
    }))
  } })
  const parent = (await ctx.agents.create({ sessionId: 'dvr-alpha3-parent', agentOptions: { provider: 'dvr-child-proof', model: 'initial' } })).agent
  ctx.on('agent/pre-step', async ({ agent }, next) => agent === parent ? { kind: 'reject' } : next(), { global: true })
  const namespace = 'dvrNativeVision'
  const owner = { id: 'dvr-owner', ctx, principal: { kind: 'owner' }, interactions: 'answer', signal, dispose: async () => {} }
  const guest = { ...owner, id: 'dvr-guest', principal: { kind: 'dvr-alpha3-guest' } }
  const bindings = []
  ctx.remoteAccess.registerPolicy(guest.principal.kind, { bindings: () => bindings })
  const set = (peer, agentId, enabled, model = 'initial') => ctx.typertGateway.invoke({
    peer, namespace, method: 'set', signal,
    args: { agentId, request: { enabled, selection: { provider: 'dvr-child-proof', model } } },
  })
  const observe = async (agentId) => {
    const stream = await ctx.typertGateway.stream({ peer: owner, namespace, method: 'observe', args: { agentId }, signal })
    return stream[Symbol.asyncIterator]()
  }
  assert.equal((await set(owner, parent.id, false)).kind, 'success')
  const activation = await ctx.subagents.startActivation({
    provider: 'spawn', label: 'child proof', parent, signal, delivery: 'parent',
    prompt: [{ type: 'text', text: 'child initial request' }],
  })
  const child = await wait(() => ctx.agents.get(activation.childId), 'resident child')
  await wait(() => requests.length === 1, 'first child request')
  assert.equal(ctx.subagents.rootOf(child), parent)
  assert.equal(child.session.header.origin, 'subagent')
  assert.equal((requests[0].tools ?? []).some(t => t.name === 'vision_describe'), false)
  observer = await observe(child.id)
  assert.equal((await observer.next()).value.enabled, false)
  await assert.rejects(set(guest, child.id, true), error => error?.code === 'remote-access/denied')
  bindings.push({ role: { name: 'parent-only', resource: 'session', actions: [namespace + '/set'] }, resource: { kind: 'session', id: parent.id } })
  await assert.rejects(set(guest, child.id, true), error => error?.code === 'remote-access/denied')
  assert.equal((await set(owner, child.id, true)).kind, 'success')
  assert.equal((await observer.next()).value.enabled, true)
  const parentView = await observe(parent.id)
  try { assert.equal((await parentView.next()).value.enabled, false) } finally { await parentView.return?.() }
  const selected = await ctx.subagents.selectModelByUser({ childSessionId: child.id, provider: 'dvr-child-proof', model: 'selected' }, signal)
  assert.equal(selected.selected.model, 'selected')
  assert.equal(child.model.current().model, 'selected')
  assert.equal(parent.model.current().model, 'initial')
  assert.equal(requests[0].model, 'initial', 'already prepared step retains original model')
  assert.equal((await set(owner, child.id, false, 'initial')).kind, 'error')
  assert.equal((await set(owner, child.id, true, 'selected')).kind, 'success')
  await ctx.subagents.prompt({
    requestId: 'dvr-alpha3-followup', childSessionId: child.id, delivery: 'queue',
    content: [{ type: 'text', text: 'use selected model with Vision enabled' }],
  }, signal)
  gates[0].resolve()
  await wait(() => requests.length === 2, 'queued child request')
  assert.equal(requests[1].model, 'selected')
  assert.equal((requests[1].tools ?? []).some(t => t.name === 'vision_describe'), true)
  await observer.return?.()
  observer = undefined
  assert.equal((await set(owner, child.id, false, 'selected')).kind, 'success')
  await ctx.subagents.prompt({
    requestId: 'dvr-alpha3-followup-off', childSessionId: child.id, delivery: 'queue',
    content: [{ type: 'text', text: 'Vision disabled now' }],
  }, signal)
  gates[1].resolve()
  await wait(() => requests.length === 3, 'OFF child request')
  assert.equal(requests[2].model, 'selected')
  assert.equal((requests[2].tools ?? []).some(t => t.name === 'vision_describe'), false)
  gates[2].resolve()
  await wait(() => !ctx.agents.get(child.id), 'child settlement')
  await assert.rejects(set(owner, child.id, true, 'selected'))
  const coldSet = (peer, enabled, model = 'selected') => ctx.typertGateway.invoke({
    peer, namespace: 'dvrChildVision', method: 'set', signal,
    args: { childId: child.id, request: { enabled, selection: { provider: 'dvr-child-proof', model } } },
  })
  const coldStream = await ctx.typertGateway.stream({
    peer: owner, namespace: 'dvrChildVision', method: 'observe', signal, args: { childId: child.id },
  })
  const coldObserver = coldStream[Symbol.asyncIterator]()
  try {
    const before = requests.length
    const initial = await coldObserver.next()
    assert.equal(initial.value.kind, 'native', JSON.stringify(initial.value))
    assert.equal(initial.value.enabled, false)
    assert.equal((await coldSet(owner, true, 'initial')).kind, 'error')
    await assert.rejects(coldSet(guest, true), error => error?.code === 'remote-access/denied')
    assert.equal((await coldSet(owner, true)).kind, 'success')
    assert.equal((await coldObserver.next()).value.enabled, true)
    assert.equal(ctx.agents.get(child.id), undefined)
    assert.equal(requests.length, before)
  } finally { await coldObserver.return?.() }
  await ctx.subagents.prompt({ requestId: 'dvr-alpha3-cold-policy-followup', childSessionId: child.id,
    delivery: 'queue', content: [{ type: 'text', text: 'resume with stored cold Vision policy' }] }, signal)
  await wait(() => requests.length === 4, 'cold child resume')
  assert.equal(requests[3].model, 'selected')
  assert.equal((requests[3].tools ?? []).some(t => t.name === 'vision_describe'), true)
  gates[3].resolve()
  await wait(() => !ctx.agents.get(child.id), 'resumed child settlement')
  console.log(JSON.stringify({ scenario: 'actual local child, Gateway permission and request isolation', requests: requests.length, childModel: 'selected', parentModel: 'initial', childVisionSequence: [false, true, false], parentOnlyGrantDenied: true, retiredAgentEndpointDenied: true, coldPolicyStoredWithoutActivation: true, resumedWithColdPolicy: true }))
  // This is a distinct case: the parent is ON, and the child receives no
  // child-local selection before its first model request. Do not mistake the
  // prior explicit OFF/ON/OFF controls for automatic inheritance.
  const canProveOwnership = typeof ctx.agents.currentInitiator === 'function'
    && typeof ctx.agents.isOwnedBy === 'function'
  assert.equal((await set(owner, parent.id, true)).kind, 'success')
  const parentOn = await observe(parent.id)
  try { assert.equal((await parentOn.next()).value.enabled, true) }
  finally { await parentOn.return?.() }
  const first = requests.length
  const delegated = await ctx.subagents.startActivation({
    provider: 'spawn', label: 'parent ON, no child choice', parent, signal, delivery: 'parent',
    prompt: [{ type: 'text', text: 'fresh managed child without an override' }],
  })
  const fresh = await wait(() => ctx.agents.get(delegated.childId), 'fresh child residency')
  await wait(() => requests.length === first + 1, 'fresh child initial request')
  assert.equal(ctx.subagents.rootOf(fresh), parent)
  assert.equal(fresh.session.header.parentSession, parent.id)
  assert.equal(fresh.session.header.origin, 'subagent')
  const freshView = await observe(fresh.id)
  let childEnabled
  try { childEnabled = (await freshView.next()).value.enabled }
  finally { await freshView.return?.() }
  const firstRequestHasVision = (requests[first].tools ?? []).some(tool => tool.name === 'vision_describe')
  assert.equal(childEnabled, canProveOwnership, 'fresh child must not acquire unproven inherited Vision')
  assert.equal(firstRequestHasVision, canProveOwnership, 'first request matches proven inheritance capability')
  gates[first].resolve()
  await wait(() => !ctx.agents.get(fresh.id), 'fresh child settlement')
  console.log(JSON.stringify({
    scenario: 'parent ON, fresh managed child, no child override',
    ownershipContract: canProveOwnership ? 'available' : 'unavailable',
    automaticInheritance: canProveOwnership ? 'verified' : 'not-supported',
    parentEnabled: true, childEnabled, firstRequestHasVision,
  }))
} finally {
  for (const gate of gates) gate.resolve()
  await observer?.return?.()
  try { await ctx.fiber.dispose() } finally { await rm(rootDir, { recursive: true, force: true }) }
}
