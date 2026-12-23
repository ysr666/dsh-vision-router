// #865 B1: real DVR plugin.apply() + exact pinned DSH Commands/Agent.
// Synthetic model transport only; no credentials, external API or native addon.
import assert from 'node:assert/strict'
import { sessionComposition, mountSessionComposition, hasNativeRoot, nativeToolComposition } from './dsh-test-host-composition.mjs'
import { preserveClaimedMessagesOnBlockedStep } from '../lib/session-image-projection-mode.js'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.env.DSH_SOURCE_ROOT
assert.ok(root, 'DSH_SOURCE_ROOT required')
const host = p => import(pathToFileURL(join(resolve(root), p)).href)
const requireHost = createRequire(join(resolve(root), 'packages/llm/llm/package.json'))
const [
  { Context }, llm, sessionModule, { default: Projection },
  { default: SystemPrompt }, { default: Tools },
  { default: AgentRegistry }, { default: AgentLoop }, { default: Commands },
  { default: AttachmentLocal }, dvr,
  { default: TypertRegistry }, { default: RemoteAccess }, { default: Gateway },
] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/core/session/src/index.ts'),
  host('packages/session/session-projection/src/index.ts'),
  host('packages/core/system-prompt/src/index.ts'),
  host('packages/core/tools/src/index.ts'),
  host('packages/core/agent/src/index.ts'),
  host('packages/core/agent-loop/src/index.ts'),
  host('packages/interaction/commands/src/index.ts'),
  host('packages/attachment/attachment-local/src/index.ts'),
  // The published npm root is lib/public-entry.js, not the legacy Core
  // implementation index.js. Testing Core directly bypasses runtime
  // composition and would produce a false missing-command diagnosis.
  import(pathToFileURL(join(process.cwd(), '../dvr/lib/public-entry.js')).href),
  host('packages/typert/registry/src/index.ts'),
  host('packages/api/remote-access/src/index.ts'),
  host('packages/api/gateway/src/index.ts'),
])
class NativeImageModel extends llm.LlmAdapter {
  providerInfo(id) { return { id, name: 'Exact offline native image provider' } }
  async listModels(provider) { return [await this.resolveModel(provider, 'test-mm')] }
  async resolveModel(provider, model) {
    return { provider, id: model, name: model, inputModalities: ['text', 'image'], reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' }, toolUpdate: 'addition-only', systemPromptUpdate: 'in-history' }
  }
  async *stream(options) {
    requests.push(options)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'synthetic answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'synthetic answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const requests = []
const loadFixtureHost = (_name, path) => host(path)
const sessionServices = await sessionComposition(loadFixtureHost, sessionModule)
const ctx = new Context()
await ctx.plugin(TypertRegistry)
await ctx.plugin(RemoteAccess)
await ctx.plugin(llm.default)
await mountSessionComposition(ctx, sessionServices)
await ctx.plugin(Projection)
await ctx.plugin(AttachmentLocal, { dshHome: '/tmp/dvr-865-native-command-fixture' })
await ctx.plugin(SystemPrompt)
await ctx.plugin(Tools)
// Only the executor's schema projection is synthetic; the real Host agent
// resolves registered tools, applies restrictions and assembles the request.
if (hasNativeRoot(Tools)) await ctx.plugin(await nativeToolComposition(loadFixtureHost, Tools))
else ctx.tools.setExecutor({
  describe(definitions) {
    return { schemas: definitions.map(({ name, description, parameters, deferLoading }) => ({
      name, description, parameters: structuredClone(parameters),
      ...(deferLoading === true ? { deferLoading } : {}),
    })) }
  },
  async execute() { throw new Error('Synthetic transport never calls a tool') },
})
await ctx.plugin(AgentRegistry)
await ctx.plugin(AgentLoop, {})
await ctx.plugin(Commands)
await ctx.plugin(Gateway)
// Capture the real Host registry before adding the existing synthetic native
// provider. The readiness projection below uses only DVR's measured delta,
// not a claim that this fixture is a full no-credential Web boot.
const beforeDvrRoutes = new Set(ctx.llm.listProviders().map(row => row.id))
const adapter = ctx.llm.registerAdapter(['native-proof'], new NativeImageModel())
let handle, observer
const carrier = new AbortController()
try {
  // Use the actual Cordis plugin fiber, not the root Context. Session-owned
  // events use a scoped carrier on real Desktop; root apply could hide a
  // missed observer that would leave a previous route's tools authorized.
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      tool: true, routing: false, progressiveTools: false,
      autoWrapProviders: false, wrappedProviders: [],
      providers: [], freeFallback: false, downscale: false, cache: false,
    }))
  } })
  // Host-native Phase A: exact production apply + real Host registry.
  const actualDvrRoutes = ctx.llm.listProviders().filter(row =>
    !beforeDvrRoutes.has(row.id) && row.id !== 'native-proof')
  const httpRoute = actualDvrRoutes.find(row => row.id === 'vision-http')
  assert.ok(httpRoute, 'A baseline: disabled HTTP backend still has an actual registration')
  assert.deepEqual(await ctx.llm.listModels(httpRoute.id), [], 'internal route offers no selectable models')
  const declared = ctx.llm.listConfigurableProviders()
  assert.ok(!declared.some(row => row.provider === httpRoute.id))
  const { joinProviderDirectory, providerUsable, onboardingReadiness } =
    await host('packages/client/ui-settings-models/src/client/store.ts')
  const source = { provider: 'deepseek-official', displayName: 'Fixture DeepSeek',
    settingsNs: 'llm-deepseek', settingsPath: [] }
  const sourceLive = { id: source.provider, name: source.displayName }
  // Credential state is synthetic and deliberately missing. The Host join
  // and readiness functions are not reimplemented. The HTTP route comes
  // from the real runtime above; the existing native-proof fixture is omitted.
  const project = live => joinProviderDirectory(live, [source]).map(entry => ({
    entry, configured: entry.provider === source.provider, removable: false,
    adapterNs: entry.settingsNs,
    apiKeyEnv: entry.provider === source.provider ? 'DVR_BASELINE_MISSING_KEY' : undefined,
    credential: entry.provider === source.provider ? { configured: false, writable: true } : undefined,
  }))
  const state = rows => ({ status: 'ready', error: null, credentialError: null,
    writable: true, rows, namespaces: new Map() })
  const beforeRows = project([sourceLive])
  const afterRows = project([sourceLive, httpRoute])
  assert.equal(onboardingReadiness(state(beforeRows)).kind, 'credential-missing')
  assert.equal(providerUsable(afterRows.find(row => row.entry.provider === httpRoute.id)), true)
  assert.equal(onboardingReadiness(state(afterRows)).kind, 'provider-ready')
  console.log('Host-native A registry/readiness baseline ' + JSON.stringify({
    actualDvrRoutes: actualDvrRoutes.map(row => row.id).sort(),
    httpCatalog: [], missingKeyFixtureBefore: 'credential-missing',
    missingKeyFixtureAfter: 'provider-ready', fullWebOnboarding: false,
  }))
  // Real Host PromptContext experiment. This deliberately does not replace
  // DVR policy, tool restrictions or the executor. A separate synthetic
  // operational fact can change while the actual Vision permission is OFF.
  let probeState = 'OFF'
  const { serialize } = await host('packages/llm/llm-deepseek/src/serialize.ts')
  const { compareFinalWireRequests } = await import('./issue-865-final-wire-diff.mjs')
  const probeText = () => 'DVR SYNTHETIC CONTEXT PROBE: ' + probeState
  ctx.systemPrompt.context({
    name: 'dvr-prefix-experiment', order: 50000, required: true,
    interpolate: false, text: probeText,
  })
  handle = await ctx.agents.create({
    sessionId: 'dvr-865-real-plugin-native-commands',
    agentOptions: { provider: 'native-proof', model: 'test-mm' },
  })
  const agent = handle.agent
  assert.ok(ctx.typert.local.get('dvrNativeVision/observe'), 'public apply registered strict Remote')
  const owner = { id: 'dvr-real-plugin-owner', ctx, principal: { kind: 'owner' },
    interactions: 'answer', signal: carrier.signal, dispose: async () => carrier.abort() }
  const stream = await ctx.typertGateway.stream({ peer: owner, namespace: 'dvrNativeVision',
    method: 'observe', args: { agentId: agent.id }, signal: AbortSignal.timeout(30000) })
  observer = stream[Symbol.asyncIterator]()
  const firstView = (await observer.next()).value
  assert.equal(firstView.kind, 'native', JSON.stringify(firstView))
  assert.equal(firstView.enabled, false)
  const visible = ctx.commands.list(agent)
  assert.equal(visible.filter(def => def.name === 'vision-router').length, 1,
    'DVR plugin.apply must install exactly one model-preserving command')
  const before = agent.session.snapshotEvents()
    .filter(event => event.type === 'model/selection').length
  const invoke = async line => {
    const call = await ctx.commands.execute(agent, line, [], AbortSignal.timeout(8000))
    assert.ok(call, 'command must be admitted')
    return call.result
  }
  const registeredTools = hasNativeRoot(Tools) ? ctx.tools.getAll() : ctx.tools.definitions()
  const allOwned = registeredTools.filter(definition =>
    definition[Symbol.for('dsh-vision-router.tool-owner')] === true
  ).map(definition => definition.name)
  assert.ok(allOwned.length > 0, 'the actual plugin must register owned tools')
  const known = new Set(allOwned)
  const turn = async (text, expectedModel = 'test-mm') => {
    const offset = requests.length
    agent.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [{ type: 'text', text }],
    }))
    await agent.whenIdle()
    assert.equal(agent.session.snapshotEvents().filter(event => event.type === 'tool/call').length, 0, 'text-only fixture must not dispatch any tool')
    assert.equal(requests.length, offset + 1, 'exactly one native synthetic request; last turn: ' + JSON.stringify(agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data))
    const request = requests.at(-1)
    assert.equal(request.provider, 'native-proof')
    assert.equal(request.model, expectedModel)
    // DSH addition-only may keep a leading baseline plus developer activation
    // blocks. request/header records the complete assembled declaration set;
    // compare this alongside the actual provider-facing projection.
    const header = agent.session.requestHeader()
    assert.ok(header && (header.tools === undefined || Array.isArray(header.tools)),
      'Host committed assembled request header (empty tools are omitted)')
    const active = (header.tools ?? []).map(tool => tool.name).filter(name => known.has(name))
    return { active, leadingOwned: (request.tools ?? []).filter(tool => known.has(tool.name)).length }
  }
  const firstOff = await turn('First text turn: Vision initially off')
  assert.equal(firstOff.active.length, 0, 'OFF must not admit owned DVR definitions')
  const onView = observer.next()
  const on = await ctx.typertGateway.invoke({
    peer: owner, namespace: 'dvrNativeVision', method: 'set',
    args: { agentId: agent.id, request: { enabled: true,
      selection: { provider: 'native-proof', model: 'test-mm' } } },
    signal: AbortSignal.timeout(8000),
  })
  assert.equal(on.kind, 'success', on.text)
  assert.equal((await onView).value.enabled, true)
  assert.equal(agent.model.current().provider, 'native-proof')
  const statusOn = await invoke('/vision-router status')
  assert.equal(statusOn.kind, 'success')
  assert.match(statusOn.text, /tools: on/)
  assert.equal(agent.session.snapshotEvents().filter(e => e.type === 'model/selection').length, before)
  // Simulate the stock picker changing ONLY reasoning effort. This is the
  // one intentional selection event; the Vision APIs still add none.
  agent.model.select({ ...agent.model.current(), reasoningEffort: 'high' })
  const enabled = await turn('Second text turn: Vision now on; reasoning effort changed')
  assert.ok(enabled.active.includes('vision_describe'), 'ON must admit precision vision tools to the real Agent request')
  const offView = observer.next()
  const off = await invoke('/vision-router off')
  assert.equal(off.kind, 'success', off.text)
  assert.equal((await offView).value.enabled, false)
  await observer.return()
  observer = undefined
  const statusOff = await invoke('/vision-router status')
  assert.match(statusOff.text, /tools: off/)
  const lastOff = await turn('Third text turn: Vision off again')
  assert.equal(lastOff.active.length, 0, 'returning OFF must remove owned tools from the active header')
  assert.equal(lastOff.leadingOwned, 0, 'OFF must not leave owned declarations in the actual native request')
  const events = agent.session.snapshotEvents()
  assert.equal(events.filter(e => e.type === 'model/selection').length, before + 1)
  assert.equal(events.filter(e => e.type === 'command/run').length, 3)
  assert.equal(events.filter(e => e.type === 'command/done').length, 3)
  assert.equal(agent.model.current().provider, 'native-proof')
  assert.equal(agent.model.current().model, 'test-mm')
  assert.equal(agent.session.deriveMessages().some(message =>
    message.content?.some(block => block.type === 'text' &&
      block.text.includes('/vision-router'))), false)
  // Keep actual Vision OFF throughout this isolated transport experiment.
  // The policy markers below are synthetic and have no authorization effect.
  const connection = {
    models: [{ id: 'test-mm', systemPromptUpdate: 'in-history', toolUpdate: 'addition-only' }],
    defaults: { reasoningEffort: 'high' }, maxTokens: 1024,
  }
  const record = request => ({
    wire: serialize(request, connection, request.messages, new Map(), () => undefined),
    upstream: { provider: request.provider, model: request.model },
  })
  const ctxMarker = 'DVR SYNTHETIC CONTEXT PROBE: '
  const snapshots = wire => wire.messages.flatMap(m => m.content ?? [])
    .filter(b => b.type === 'text' && b.text.includes(ctxMarker)).map(b => b.text)
  let prior = record(requests.at(-1))
  const originalMarkers = snapshots(prior.wire)
  assert.ok(originalMarkers.some(t => t.includes(ctxMarker + 'OFF')),
    'the real Host must materialize the registered context')
  const contextTransitions = []
  for (const state of ['ON', 'ON', 'OFF', 'ON']) {
    probeState = state
    const currentTurn = await turn('Synthetic context transport only: ' + state)
    assert.equal(currentTurn.active.length, 0, 'actual OFF visibility cannot change in this experiment')
    assert.equal(currentTurn.leadingOwned, 0, 'actual OFF wire stays free of DVR declarations')
    const current = record(requests.at(-1))
    const diff = compareFinalWireRequests(prior, current)
    assert.equal(diff.localSerializedPrefixPreserved, true,
      'native runtime context must not rewrite the old serialized request: ' + JSON.stringify(diff.changedDimensions))
    assert.equal(JSON.stringify(current.wire.messages.slice(0, prior.wire.messages.length)),
      JSON.stringify(prior.wire.messages), 'old native message bytes must be preserved')
    const markers = snapshots(current.wire)
    assert.ok(markers.at(-1)?.includes(ctxMarker + state), 'latest context must be delivered')
    contextTransitions.push({ state, prefixPreserved: true, actualVisionOff: true,
      markerBlocks: markers.length })
    prior = current
  }
  console.log(JSON.stringify({ scenario: 'real Host required PromptContext wire experiment',
    contextTransitions, noAdditionalModelDispatchPerTurn: true,
    productionPermissionChanged: false }))
  // Unlike effort-only changes, a deliberate provider/model change must
  // recompute the route-derived authority, even in the real plugin fiber.
  const routeObserver = await ctx.typertGateway.stream({ peer: owner, namespace: 'dvrNativeVision',
    method: 'observe', args: { agentId: agent.id }, signal: AbortSignal.timeout(20000) })
  observer = routeObserver[Symbol.asyncIterator]()
  assert.equal((await observer.next()).value.enabled, false)
  const again = observer.next()
  assert.equal((await ctx.typertGateway.invoke({ peer: owner, namespace: 'dvrNativeVision',
    method: 'set', args: { agentId: agent.id, request: { enabled: true,
      selection: { provider: 'native-proof', model: 'test-mm' } } },
    signal: AbortSignal.timeout(8000) })).kind, 'success')
  assert.equal((await again).value.enabled, true)
  const changed = observer.next()
  agent.model.select({ provider: 'native-proof', model: 'test-mm-other', reasoningEffort: 'high' })
  const changedView = (await changed).value
  assert.equal(changedView.kind, 'native', JSON.stringify(changedView))
  assert.equal(changedView.selection.model, 'test-mm-other')
  assert.equal(changedView.enabled, false, 'new ordinary route must not inherit explicit ON from the previous selection')
  const changedTurn = await turn('Fourth text turn: new native route starts OFF', 'test-mm-other')
  assert.equal(changedTurn.active.length, 0, 'route change must revoke previous DVR tools in actual request')
  await observer.return()
  observer = undefined
  // DSH claims the next-turn inbox BEFORE agent/pre-step. If a plugin needs
  // to block unsafe image-format admission, it must requeue the original
  // prompt before throwing. Exercise the REAL Agent Inbox implementation,
  // not a fake array: the splice is persisted as agent/inbox/spliced.
  const unsafePrompt = llm.createUserMessage({
    source: { kind: 'user' }, content: [{ type: 'text', text: 'Blocked until projection recovers' }],
  })
  const beforeBlock = requests.length
  let blockedEvents = 0
  const removeBlocker = ctx.on('agent/pre-step', async (payload, next) => {
    if (payload.agent !== agent || !payload.messages.some(m => m.id === unsafePrompt.id)) {
      return next()
    }
    blockedEvents++
    assert.equal(preserveClaimedMessagesOnBlockedStep(payload.agent, payload.messages), 1)
    throw new Error('synthetic #865 unsafe image projection: blocked without losing inbox')
  })
  try {
    agent.followup(unsafePrompt)
    await agent.whenIdle()
    assert.equal(requests.length, beforeBlock, 'unsafe pre-step did not reach the LLM')
    assert.equal(blockedEvents, 1, 'the Host did not enter an immediate error-retry loop')
    assert.equal(agent.inbox.nextTurn[0]?.id, unsafePrompt.id,
      'the original claimed message must remain in the official Host inbox after error')
    assert.ok(agent.session.snapshotEvents().some(event =>
      event.type === 'agent/inbox/spliced' &&
      event.data?.inserted?.some(m => m.id === unsafePrompt.id)),
    'requeued messages must have an actual Session event, not a volatile JS array')
  } finally {
    removeBlocker?.()
  }
  console.log(JSON.stringify({
    ok: true, scenario: 'actual DVR apply + Host commands native permission',
    sessionCommandCount: 3, selectionEventsAdded: 0, explicitEffortSelectionEvents: 1,
    modelIdentityUnchanged: true, finalPolicy: 'off',
    activeOwnedToolCounts: [firstOff.active.length, enabled.active.length, lastOff.active.length],
    nativeRequests: requests.length, productionRemoteTransitions: [false, true, false],
    scopedPluginFiber: true, explicitNewRouteReset: true, newRouteOwnedToolCount: changedTurn.active.length,
    unknownProjectionPreservesClaimedInput: true, unsafeRequestBlocked: true,
  }))
} finally {
  carrier.abort()
  await observer?.return?.().catch(() => {})
  if (handle) await handle.dispose()
  adapter?.dispose?.()
  await ctx.fiber.dispose()
}
