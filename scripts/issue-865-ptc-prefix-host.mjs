// #865 experimental: actual PTC executor and DVR permission/Agent assembly.
// Offline model and program runtime; actual Host SDK renderer and tool registry.
// No production changes, credentials, external API, or arbitrary generated program execution.
import assert from 'node:assert/strict'
import { compareFinalWireRequests } from './issue-865-final-wire-diff.mjs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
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
  async listModels(provider) { return Promise.all(['test-mm', 'test-text'].map(model => this.resolveModel(provider, model))) }
  async resolveModel(provider, model) {
    return { provider, id: model, name: model, inputModalities: model === 'test-text' ? ['text'] : ['text', 'image'], reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' }, toolUpdate: 'addition-only', systemPromptUpdate: 'in-history' }
  }
  async *stream(options) {
    requests.push(options)
    if (pendingExecution?.issueCall) {
      pendingExecution.issueCall = false
      const id = 'dvr-ptc-probe-' + pendingExecution.serial
      const name = pendingExecution.native ? 'vision_colors' : 'run_code'
      const args = JSON.stringify(pendingExecution.native
        ? { image: pendingExecution.attachmentId, top: 1 }
        : { code: 'fixture-only', description: 'Verify admitted local vision capability' })
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: args }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: args } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'synthetic answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'synthetic answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const [{ PtcRuntime }, { serialize }, { provideWorkingDirectoryFixture }] = await Promise.all([
  host('packages/ptc-runtime/ptc-runtime/src/index.ts'),
  host('packages/llm/llm-deepseek/src/serialize.ts'),
  host('packages/test-support/agent-loop-testkit/src/working-directory-fixture.ts'),
])
class OfflinePtcRuntime extends PtcRuntime {
  language = 'typescript'
  isolation = 'fake'
  resolve(request) {
    return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 120000 }
  }
  async run(request) {
    const probe = pendingExecution
    assert.ok(probe && !probe.issueCall, 'only the explicitly scripted probe may execute')
    const functions = request.bindings[0].functions
    const callable = functions.vision_colors
    probe.runtimeEntered = true
    probe.bindingNames = Object.keys(functions)
    if (!probe.enabled) {
      assert.equal(callable, undefined, 'OFF does not admit vision_colors even if its previous SDK is in history')
      // A captured ON binding may not execute outside its completed run.
      if (previousBinding) {
        await assert.rejects(previousBinding({ image: probe.attachmentId, top: 1 }))
        probe.staleDenied = true
      }
      return { logs: [], value: 'VISION_DENIED_BY_HOST_BINDINGS' }
    }
    assert.equal(typeof callable, 'function', 'ON must admit the same real local tool')
    previousBinding = callable
    const value = await callable({ image: probe.attachmentId, top: 1 })
    assert.equal(typeof value, 'string')
    const colors = JSON.parse(value)
    assert.ok(Array.isArray(colors) && colors.length > 0, 'actual DVR color extraction must return colors')
    assert.equal(colors[0].hex, '#f02010', 'positive control must extract the expected fixture color')
    assert.equal(colors[0].share, 1)
    probe.result = colors
    return { logs: [], value: 'VISION_LOCAL_EXECUTION_SUCCEEDED' }
  }
}
const requests = []
let pendingExecution, previousBinding
const fixtureRoot = await mkdtemp(join(tmpdir(), 'dvr-865-ptc-'))
const [{ default: Storage }, StorageJson, StorageDomain, JsonlPersistence] = await Promise.all([
  host('packages/storage/storage/src/index.ts'),
  host('packages/storage/storage-json/src/index.ts'),
  host('packages/storage/storage-domain/src/index.ts'),
  host('packages/session/session-persistence-jsonl/src/index.ts'),
])
// The session package is definitions-only on split SessionData Hosts.
const Sessions = sessionModule.default ?? (await host('packages/core/session-store/src/index.ts')).default
const SessionDataProvider = typeof sessionModule.default !== 'function'
  ? (await host('packages/session/session-data-persisted/src/index.ts')).default
  : undefined
const ctx = new Context()
provideWorkingDirectoryFixture(ctx)
await ctx.plugin(TypertRegistry)
await ctx.plugin(RemoteAccess)
await ctx.plugin(llm.default)
await ctx.plugin(Sessions)
if (SessionDataProvider) {
  await ctx.plugin(SessionDataProvider)
  assert.ok(ctx.get('sessionData'), 'Host SessionData service must be active')
}
await ctx.plugin(Projection)
assert.ok(ctx.get('sessionProjections'), 'Host projection registry must be active')
await ctx.plugin(AttachmentLocal, { dshHome: fixtureRoot })
await ctx.plugin(Storage)
await ctx.plugin(StorageJson, { root: join(fixtureRoot, 'storage') })
await ctx.plugin(StorageDomain, { backend: 'json' })
await ctx.plugin(SystemPrompt)
await ctx.plugin(Tools)
await ctx.plugin(OfflinePtcRuntime)
let ptcRoot
let disposePtcRoot
if (typeof ctx.tools.setRoot === 'function') {
  const { PtcToolRegistry } = await host('packages/core/tool-registry-ptc/src/index.ts')
  ptcRoot = new PtcToolRegistry(ctx, { name: 'run_code' })
  disposePtcRoot = ptcRoot.mountRoot()
  assert.deepEqual(ctx.tools.getAll().map(tool => tool.name), ['run_code'])
} else {
  const { PtcExecutor } = await host('packages/core/tool-executor-ptc/src/index.ts')
  ctx.tools.setExecutor(new PtcExecutor(ctx))
}
await ctx.plugin(AgentRegistry)
await ctx.plugin(JsonlPersistence, { root: join(fixtureRoot, 'sessions'), compression: 'zstd' })
await ctx.plugin(AgentLoop, {})
assert.ok(ctx.get('agentLoop'), 'Host AgentLoop must activate before the DVR entry')
await ctx.plugin(Commands)
await ctx.plugin(Gateway)
const adapter = ctx.llm.registerAdapter(['native-proof'], new NativeImageModel())
const handles = []
const mountDvr = () => ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      tool: true, routing: false, progressiveTools: false,
      autoWrapProviders: false, wrappedProviders: [{ provider: 'native-proof', models: ['test-text'] }],
      providers: [], freeFallback: false, downscale: false, cache: false,
    }))
  } })
try {
  let dvrFiber = await mountDvr()
  const connection = {
    models: ['test-mm', 'test-text'].map(id => ({ id, systemPromptUpdate: 'in-history', toolUpdate: 'addition-only' })),
    defaults: { reasoningEffort: 'low' }, maxTokens: 1024,
  }
  const observations = new Map()
  const candidateId = 'dvr-865-ptc-context'
  // Preserve the Host's generated SDK verbatim, but experiment with carrying
  // its current snapshot in the tail context rather than the leading section.
  // No change to the resolver, actual tool bindings, or Session restrictions.
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const out = typeof next === 'function' ? await next() : assembly
    const agent = context.agent ?? context.scope
    if (!agent?.session || !context.signal) return out
    const sdk = out.sections.find(section => section.name === 'tools:sdk')
    if (!sdk || !sdk.text) return out
    observations.set(agent.session.id, sdk.text)
    if (agent.session.id !== candidateId) return out
    return {
      ...out,
      sections: out.sections.map(section => section === sdk ? {
        ...section,
        text: 'Use the most recent runtime tool SDK snapshot for currently admitted bindings. Earlier snapshots are historical only.',
        interpolate: false,
      } : section),
      contexts: [...out.contexts, {
        name: 'dvr-865-ptc-sdk-experiment', text: sdk.text, interpolate: false,
      }],
    }
  })
  const record = request => ({
    wire: serialize(request, connection, request.messages, new Map(), () => undefined),
    upstream: { provider: request.provider, model: request.model },
  })
  for (const id of ['dvr-865-ptc-baseline', candidateId]) {
    const handle = await ctx.agents.create({
      sessionId: id, agentOptions: { provider: 'native-proof', model: 'test-mm' },
    })
    handles.push(handle)
    const agent = handle.agent
    let previous
    const rows = []
    const selections = () => agent.session.snapshotEvents().filter(e => e.type === 'model/selection').length
    const originalSelections = selections()
    for (const [index, enabled] of [false, true, false, true].entries()) {
      if (index > 0) {
        const call = await ctx.commands.execute(agent, '/vision-router ' + (enabled ? 'on' : 'off'), [], AbortSignal.timeout(8000))
        assert.equal(call?.result?.kind, 'success', 'actual DVR command must admit transition')
      }
      const before = requests.length
      agent.followup(llm.createUserMessage({
        source: { kind: 'user' }, content: [{ type: 'text', text: 'PTC presentation turn ' + index }],
      }))
      await agent.whenIdle()
      assert.equal(requests.length, before + 1, 'one main request per turn')
      const request = requests.at(-1)
      assert.equal(request.provider, 'native-proof')
      assert.equal(request.model, 'test-mm')
      assert.equal(selections(), originalSelections, 'native toggle cannot select a model')
      const sdk = observations.get(id)
      assert.ok(sdk, 'real PTC executor must produce SDK')
      assert.equal(sdk.includes('vision_describe'), enabled, 'current SDK matches actual DVR permission')
      const header = agent.session.requestHeader()
      assert.deepEqual(header.tools.map(t => t.name), ['run_code'], 'real PTC active transport must be fixed')
      const current = record(request)
      assert.deepEqual(current.wire.tools.map(t => t.name), ['run_code'])
      const diff = previous ? compareFinalWireRequests(previous, current) : null
      if (previous && id !== candidateId) {
        assert.equal(diff.localSerializedPrefixPreserved, true,
          'qualified stock PTC native path must preserve prefix: ' + JSON.stringify(diff.changedDimensions))
        assert.equal(JSON.stringify(current.wire.messages.slice(0, previous.wire.messages.length)),
          JSON.stringify(previous.wire.messages), 'native PTC historical message bytes changed')
      }
      rows.push({ enabled, currentSdkHasVision: sdk.includes('vision_describe'),
        headerTools: current.wire.tools.map(t => t.name),
        prefixPreserved: diff?.localSerializedPrefixPreserved ?? null,
        changedDimensions: diff?.changedDimensions ?? [] })
      previous = current
    }
    // This is a characterization of two viable presentation paths, not a
    // release gate requiring a hypothesis to be true. Permission, transport
    // and dispatch invariants above are hard assertions in either case.
    console.log(JSON.stringify({ scenario: 'real PTC executor SDK prefix experiment',
      variant: id === candidateId ? 'tail-context-sdk' : 'native-sdk-section', rows,
      limitations: ['offline program runtime', 'no nested execution or provider cache proof', 'historical SDK remains in prior messages'] }))
  }
  // Text-only toggle uses the existing public model selection, not the native
  // policy command. Assert actual upstream identity and request shape even if
  // a public alias changes. Exact current Host acceptance qualified this
  // path on 3e831216; retain it as a hard regression gate.
  assert.ok(ctx.llm.listProviders().some(row => row.id === 'native-proof-vision'),
    'real public plugin must mount configured text-model twin')
  const textHandle = await ctx.agents.create({
    sessionId: 'dvr-865-ptc-text-twin',
    agentOptions: { provider: 'native-proof', model: 'test-text' },
  })
  handles.push(textHandle)
  const textAgent = textHandle.agent
  let priorText
  const textRows = []
  for (const [index, enabled] of [false, true, false, true].entries()) {
    const route = enabled ? 'native-proof-vision' : 'native-proof'
    if (index > 0) textAgent.model.select({ ...textAgent.model.current(), provider: route, model: 'test-text' })
    const before = requests.length
    textAgent.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [{ type: 'text', text: 'Text-only route toggle ' + index }],
    }))
    await textAgent.whenIdle()
    assert.equal(requests.length, before + 1, 'one actual upstream source dispatch on each text-only turn')
    const request = requests.at(-1)
    assert.equal(request.provider, 'native-proof')
    assert.equal(request.model, 'test-text')
    assert.equal(textAgent.model.current().provider, route)
    const sdk = observations.get(textAgent.session.id)
    assert.ok(sdk)
    assert.equal(sdk.includes('vision_describe'), enabled)
    const current = record(request)
    assert.deepEqual(current.wire.tools.map(t => t.name), ['run_code'])
    const diff = priorText ? compareFinalWireRequests(priorText, current) : null
    if (priorText) {
      assert.equal(diff.localSerializedPrefixPreserved, true,
        'qualified stock PTC text twin path must preserve prefix: ' + JSON.stringify(diff.changedDimensions))
      assert.equal(JSON.stringify(current.wire.messages.slice(0, priorText.wire.messages.length)),
        JSON.stringify(priorText.wire.messages), 'text twin PTC historical message bytes changed')
    }
    textRows.push({ enabled, currentSdkHasVision: sdk.includes('vision_describe'),
      prefixPreserved: diff?.localSerializedPrefixPreserved ?? null,
      changedDimensions: diff?.changedDimensions ?? [] })
    priorText = current
  }
  console.log(JSON.stringify({ scenario: 'actual text-only DVR twin + stock Host PTC wire',
    textRows, upstreamIdentityUnchanged: true, sourceCallsPerTurn: 1 }))

  // Independent actual-tool execution tier. It deliberately does not reuse
  // the prefix-recording request with image serialization; no real provider
  // is involved. Feed a generated solid-color PNG through the real attachment
  // ownership and local vision_colors tool, using the actual Host PTC
  // pipeline and a deterministic program-runtime binding driver.
  const handle = await ctx.agents.create({
    sessionId: 'dvr-865-ptc-execution', agentOptions: { provider: 'native-proof', model: 'test-mm' },
  })
  handles.push(handle)
  const agent = handle.agent
  const requireDvr = createRequire(join(process.cwd(), '../dvr/package.json'))
  const sharp = requireDvr('sharp')
  const png = await sharp({ create: { width: 8, height: 8, channels: 4,
    background: { r: 240, g: 32, b: 16, alpha: 1 } } }).png().toBuffer()
  const attachment = await ctx.attachments.saveImage({
    data: new Uint8Array(png), mediaType: 'image/png', name: 'ptc-local-colors.png',
  })
  const executionRows = []
  for (const [index, enabled] of [false, true, false, true].entries()) {
    if (index > 0) {
      const call = await ctx.commands.execute(agent, '/vision-router ' + (enabled ? 'on' : 'off'), [], AbortSignal.timeout(8000))
      assert.equal(call?.result?.kind, 'success')
    }
    const offset = requests.length
    pendingExecution = { issueCall: true, serial: index, enabled,
      attachmentId: attachment.attachmentId, runtimeEntered: false }
    agent.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [{ type: 'text', text: 'Local PTC execution probe ' + index },
        ...(index === 0 ? [{ type: 'image', attachment }] : [])],
    }))
    await agent.whenIdle()
    assert.equal(pendingExecution.runtimeEntered, true, 'Host must actually enter the PTC runtime')
    assert.equal(requests.length, offset + 2, 'one requested tool step and one final model continuation only')
    assert.equal(Boolean(pendingExecution.result), enabled)
    assert.equal(pendingExecution.bindingNames.includes('vision_colors'), enabled)
    if (index === 2) assert.equal(pendingExecution.staleDenied, true)
    executionRows.push({ enabled, actualLocalToolSucceeded: Boolean(pendingExecution.result),
      staleBindingDenied: pendingExecution.staleDenied ?? null, requests: requests.length - offset })
    pendingExecution = undefined
  }
  console.log(JSON.stringify({ scenario: 'actual DVR local color tool via Host PTC nested execution',
    executionRows, providerNetworkCalls: 0, offlineProgramDriver: true }))

  // Dedicated lifecycle Session has no image blocks: compare full native
  // DeepSeek wire across a real plugin-generation replacement, then a fresh
  // Agent object reconstructed from the production JSONL store. The policy
  // sidecar is the real Host storageDomain JSON backend, not an in-memory map.
  const lifeId = 'dvr-865-ptc-lifecycle'
  const life = await ctx.agents.create({
    sessionId: lifeId, agentOptions: { provider: 'native-proof', model: 'test-mm' },
  })
  handles.push(life)
  async function lifeTurn(target, label, enabled, prior) {
    const before = requests.length
    target.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [{ type: 'text', text: label }],
    }))
    await target.whenIdle()
    assert.equal(requests.length, before + 1, label + ': exactly one source request')
    const sdk = observations.get(target.session.id)
    assert.ok(sdk)
    assert.equal(sdk.includes('vision_describe'), enabled, label + ': current SDK follows policy')
    const current = record(requests.at(-1))
    if (prior) {
      const diff = compareFinalWireRequests(prior, current)
      assert.equal(diff.localSerializedPrefixPreserved, true, label + ': ' + JSON.stringify(diff.changedDimensions))
    }
    assert.deepEqual(current.wire.tools.map(tool => tool.name), ['run_code'])
    return current
  }
  const lifeOff = await lifeTurn(life.agent, 'Lifecycle initial OFF', false)
  const onResult = await ctx.commands.execute(life.agent, '/vision-router on', [], AbortSignal.timeout(8000))
  assert.equal(onResult?.result?.kind, 'success')
  assert.doesNotMatch(onResult.result.text, /may reset after restart/, 'must use the actual durable sidecar')
  const lifeOn = await lifeTurn(life.agent, 'Lifecycle ON', true, lifeOff)
  const forkId = 'dvr-865-ptc-lifecycle-fork'
  const forkAgentOptions = { provider: 'native-proof', model: 'test-mm' }
  // Split SessionData Hosts expose a canonical, storage-backed fork API.
  // In 0.4, agents.create() explicitly refuses imported history. Keep the
  // existing old-Host seed path, and let the new Host own the acquired writer.
  let fork
  let expectedInheritedEventCount
  if (SessionDataProvider) {
    const parent = life.agent.session
    await ctx.sessions.flush(parent)
    expectedInheritedEventCount = parent.seq
    const forkData = await parent.readonlyView().fork(forkId, { at: expectedInheritedEventCount - 1 })
    fork = await ctx.agents.createFromData(forkData, { mode: 'create', agentOptions: forkAgentOptions })
  } else {
    const seed = life.agent.session.snapshotEvents()
    fork = await ctx.agents.create({
      sessionId: forkId, seed,
      inheritedEventCount: life.agent.session.seq, meta: { isSeeded: true },
      agentOptions: forkAgentOptions,
    })
  }
  handles.push(fork)
  if (expectedInheritedEventCount !== undefined) {
    assert.equal(fork.agent.session.inheritedEventCount, expectedInheritedEventCount,
      'fork must inherit the original full canonical history')
  }
  // Forking the message log is not authorization to copy the parent sidecar.
  // Historical ON SDK text can be present; the new Session's actual SDK must
  // still be OFF until it has its own explicit authorization.
  await lifeTurn(fork.agent, 'Fork has its own OFF authority', false)
  const hasDescribe = agent => ptcRoot
    ? ptcRoot.bindings(agent).some(tool => tool.name === 'vision_describe')
    : ctx.tools.get('vision_describe', agent) !== undefined
  assert.equal(hasDescribe(life.agent), true)
  assert.equal(hasDescribe(fork.agent), false)
  await dvrFiber.dispose()
  dvrFiber = await mountDvr()
  const remounted = await lifeTurn(life.agent, 'After DVR fiber replacement', true, lifeOn)
  await ctx.sessions.flush(life.agent.session)
  await life.dispose()
  handles.splice(handles.indexOf(life), 1)
  const resumed = await ctx.agents.resume({
    resumeSessionId: lifeId, agentOptions: { provider: 'native-proof', model: 'test-mm' },
  })
  handles.push(resumed)
  assert.notEqual(resumed.agent, life.agent)
  const afterResume = await lifeTurn(resumed.agent, 'After actual JSONL Agent resume', true, remounted)
  const offResult = await ctx.commands.execute(resumed.agent, '/vision-router off', [], AbortSignal.timeout(8000))
  assert.equal(offResult?.result?.kind, 'success')
  await lifeTurn(resumed.agent, 'Resumed Session returns OFF', false, afterResume)
  console.log(JSON.stringify({ scenario: 'stock PTC prefix through DVR HMR, fork isolation and JSONL resume',
    durablePolicy: true, hmrPrefixPreserved: true, resumedPrefixPreserved: true,
    resumedOffPrefixPreserved: true, forkIndependentAuthority: true,
    sameProcessFreshAgent: true, crossProcessNotClaimed: true }))

  // The same actual plugin registration must also survive a different Host
  // presentation root. Do not reconstruct a fake registry or add DVR tools
  // directly: the Host receives the registrations already mounted by DVR.
  if (ptcRoot) {
    disposePtcRoot()
    const { NativeToolRegistry } = await host('packages/core/tool-registry-native/src/index.ts')
    const disposeNative = ctx.tools.setRoot(new NativeToolRegistry())
    try {
      const native = await ctx.agents.create({
        sessionId: 'dvr-alpha3-native-root',
        agentOptions: { provider: 'native-proof', model: 'test-mm' },
      })
      handles.push(native)
      const target = native.agent
      const rows = []
      for (const [index, enabled] of [false, true, false, true].entries()) {
        if (index > 0) {
          const result = await ctx.commands.execute(target, '/vision-router ' + (enabled ? 'on' : 'off'), [], AbortSignal.timeout(8000))
          assert.equal(result?.result?.kind, 'success')
        }
        const before = requests.length
        if (enabled) pendingExecution = { issueCall: true, native: true, serial: index, attachmentId: attachment.attachmentId }
        target.followup(llm.createUserMessage({
          source: { kind: 'user' },
          content: [{ type: 'text', text: 'Native root direct tool acceptance ' + index },
            ...(index === 0 ? [{ type: 'image', attachment }] : [])],
        }))
        await target.whenIdle()
        assert.equal(requests.length, before + (enabled ? 2 : 1))
        const names = requests[before].tools.map(tool => tool.name)
        assert.equal(names.includes('vision_colors'), enabled)
        assert.equal(names.includes('run_code'), false)
        assert.equal(!!ctx.tools.get('vision_colors', target), enabled)
        if (enabled) {
          const continuation = JSON.stringify(requests.at(-1).messages)
          assert.ok(continuation.includes('#f02010'), 'actual Native vision_colors result reaches the model')
        }
        rows.push({ enabled, nativeToolVisible: names.includes('vision_colors'), actualLocalToolSucceeded: enabled })
        pendingExecution = undefined
      }
      console.log(JSON.stringify({ scenario: 'actual Native root presentation and DVR direct tool execution', rows }))
    } finally { disposeNative() }
  }
} finally {
  for (const handle of handles.reverse()) await handle.dispose()
  adapter?.dispose?.()
  try { await ctx.fiber.dispose() } finally { await rm(fixtureRoot, { recursive: true, force: true }) }
}
