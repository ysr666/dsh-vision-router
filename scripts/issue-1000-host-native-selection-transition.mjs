// #1000: real pinned Host selection/admission, AgentLoop and JSONL + DVR.
// Run on synthetic HTML-free, network-free fixtures. No production mutation.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'DSH_SOURCE_ROOT required')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = file => import(pathToFileURL(join(root, file)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const pin = readCurrentHostPin()
const pkg = JSON.parse(await readFile(join(root, 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(pkg.version, pin.version, 'fixture requires the exact Host pin')
const dvrVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const home = await mkdtemp(join(tmpdir(), 'dvr-native-selection-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'
const blocked = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if ((init?.method ?? input?.method ?? 'GET') === 'GET' &&
      url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    return Response.json({ version: dvrVersion })
  }
  blocked.push({ origin: url.origin, path: url.pathname })
  throw new Error('fixture forbids every real network request')
}

const native = { provider: 'fixture-native', model: 'fixture-multimodal' }
const selection = { ...native, reasoningEffort: 'explicit-opt-in' }
const other = { provider: native.provider, model: 'fixture-other' }
const legacy = { provider: 'vision-chain', model: native.provider + '/' + native.model }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
let requests = []
const sourceOf = message => ({ provider: message.source.provider, model: message.source.model })
const eventsOf = agent => agent.session.snapshotEvents()
const choiceEvents = agent => eventsOf(agent).filter(event => event.type === 'model/selection')
const firstAssistant = agent => agent.session.deriveMessages().find(message => message.role === 'assistant')

try {
  const [
    { Context }, llm, { default: Sessions }, { default: Projection }, { default: SystemPrompt },
    { default: Tools }, NativeToolExecutor, { default: AgentRegistry }, { default: AgentLoop },
    { default: Attachments }, Jsonl, { default: TypertRegistry }, { default: RemoteAccess },
    { ApiSessionAgentController }, { SessionCommandController },
    { default: Storage }, StorageJson, StorageDomain, dvr,
  ] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),
    host('packages/core/session-store/src/index.ts'),
    host('packages/session/session-projection/src/index.ts'),
    host('packages/core/system-prompt/src/index.ts'),
    host('packages/core/tools/src/index.ts'),
    host('packages/core/tool-registry-native/src/index.ts'),
    host('packages/core/agent/src/index.ts'),
    host('packages/core/agent-loop/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    host('packages/session/session-persistence-jsonl/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    host('packages/api/session-controller/src/agent.ts'),
    host('packages/api/session-controller/src/commands.ts'),
    host('packages/storage/storage/src/index.ts'),
    host('packages/storage/storage-json/src/index.ts'),
    host('packages/storage/storage-domain/src/index.ts'),
    import('../lib/public-entry.js'),
  ])

  class FixtureNative extends llm.LlmAdapter {
    providerInfo(id) { return { id, name: id } }
    listModels(provider) { return Promise.all([native, other].map(row => this.resolveModel(provider, row.model))) }
    async resolveModel(provider, id) {
      assert.equal(provider, native.provider)
      assert.ok([native.model, other.model].includes(id))
      return {
        provider, id, name: id, inputModalities: ['text', 'image'],
        context: { contextWindow: 256000 }, toolUpdate: 'in-history',
        reasoning: { defaultEffort: 'backend-default', efforts: [
          { id: 'backend-default', name: 'Default' }, { id: selection.reasoningEffort, name: 'Explicit mode' },
        ] },
      }
    }
    async *stream(options) {
      requests.push(options)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'Native fixture reply.' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Native fixture reply.' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  const withHost = async (path, routing, run) => {
    const ctx = new Context()
    const defaultSave = Promise.withResolvers()
    const defaultWrites = []
    let handle
    try {
      for (const plugin of [TypertRegistry, RemoteAccess, llm.default, Sessions, (await host('packages/session/session-data-persisted/src/index.ts')).default,
        Projection, SystemPrompt, Tools, NativeToolExecutor, AgentRegistry]) await ctx.plugin(plugin)
      await ctx.plugin(Attachments, { dshHome: path })
      await ctx.plugin(Storage)
      await ctx.plugin(StorageJson, { root: join(path, 'storage') })
      await ctx.plugin(StorageDomain, { backend: 'json' })
      await ctx.plugin(Jsonl, { root: join(path, 'sessions'), compression: 'zstd' })
      await ctx.plugin(AgentLoop, {})
      ctx.provide('agentDefaultModel', {
        currentSelection: () => legacy,
        saveSelection: async (choice) => { defaultWrites.push(choice); await defaultSave.promise },
      })
      // This image prompt uses encoded PNG input, not file receipts.
      ctx.provide('fileUploads', {
        resolve() { throw new Error('fixture has no upload receipts') },
        bindPrompt(_agent, receipts) {
          assert.deepEqual(receipts, [])
          return { commit() {}, [Symbol.dispose]() {} }
        },
      })
      ctx.llm.registerAdapter([native.provider], new FixtureNative())
      await ctx.plugin({
        inject: dvr.inject,
        apply(scope) {
          return dvr.apply(scope, dvr.Config({
            routing, reverseRouting: false, tool: false, autoWrapProviders: false, wrappedProviders: [],
            backgroundBenchmarking: 'off', downscale: false, cache: false, freeFallback: false,
            providers: [native],
          }))
        },
      })
      // Exact Session command implementation behind the Remote wrapper, not
      // a duplicate implementation or claim of browser/UI coverage.
      const agentOwner = new ApiSessionAgentController(ctx)
      const commands = new SessionCommandController(ctx, agentOwner, path)
      await commands.initialize()
      const loadAgent = async options => {
        handle = await (options.resumeSessionId ? ctx.agents.resume(options) : ctx.agents.create(options))
        return handle.agent
      }
      return await run({ ctx, commands, loadAgent, defaultWrites })
    } finally {
      defaultSave.resolve()
      try { await handle?.dispose() } finally { await ctx.fiber.dispose() }
    }
  }

  const send = async (commands, agent, requestId, content) => {
    assert.deepEqual(await commands.prompt({
      sessionId: agent.id, requestId, mode: 'queue', content,
    }, { kind: 'user', rpcId: requestId }), { accepted: true })
    await agent.whenIdle()
    return eventsOf(agent).findLast(event => event.type === 'turn/end')?.data.reason
  }

  const probe = async (routing) => {
    const label = routing ? 'legacy-opt-in' : 'tools-first-default'
    const path = join(home, label)
    const id = 'selection-' + label
    // Seed just a selection, no model call: restored pending state, rather
    // than a request header or mutable default, must supply the chosen route.
    await withHost(path, routing, async ({ ctx, commands, loadAgent, defaultWrites }) => {
      const agent = await loadAgent({ sessionId: id, agentOptions: legacy, meta: { cwd: home } })
      agent.model.select(legacy)
      await assert.rejects(commands.selectModel({ sessionId: id, ...native,
        reasoningEffort: 'invalid-for-this-model' }), { code: 'session/model-unavailable' })
      assert.deepEqual(choiceEvents(agent).map(event => event.data), [legacy])
      assert.deepEqual(defaultWrites, [])
      const outcome = await commands.selectModel({ sessionId: id, ...selection })
      assert.deepEqual(outcome.selected, selection)
      assert.deepEqual(agent.model.current(), selection)
      assert.deepEqual(choiceEvents(agent).map(event => event.data), [legacy, selection])
      assert.deepEqual(defaultWrites, [selection], 'stock Remote makes this request before returning')
      assert.equal(agent.session.requestHeader(), undefined)
      assert.equal(requests.length, 0)
      await ctx.sessions.flush(agent.session)
    })
    assert.ok((await readdir(join(path, 'sessions'), { recursive: true }))
      .some(file => /\.jsonl(?:\.zstd)?$/.test(file)), 'real JSONL Session artifact')

    return withHost(path, routing, async ({ commands, loadAgent, defaultWrites }) => {
      const agent = await loadAgent({ resumeSessionId: id, agentOptions: legacy })
      assert.deepEqual(agent.model.current(), selection)
      assert.deepEqual(choiceEvents(agent).map(event => event.data), [legacy, selection])
      assert.deepEqual(defaultWrites, [], 'resume must not save a default')
      const captured = []
      const detach = agent.ctx.on('agent/pre-step', (input, next) => {
        captured.push(input.modelSelection)
        return next()
      })
      const first = await send(commands, agent, 'fixture-image-' + label, [
        { type: 'text', text: 'Inspect this synthetic image.' },
        { type: 'image', mediaType: 'image/png', data: png },
      ])
      assert.equal(first?.kind, 'completed', JSON.stringify(first))
      const expected = routing ? legacy : selection
      assert.deepEqual(captured, [expected])
      assert.deepEqual(choiceEvents(agent).map(event => event.data),
        routing ? [legacy, selection, legacy] : [legacy, selection])
      const config = agent.session.requestHeader().config
      assert.equal(config.provider, expected.provider)
      assert.equal(config.model, expected.model)
      assert.equal(config.reasoningEffort, expected.reasoningEffort)
      assert.deepEqual(sourceOf(firstAssistant(agent)), routing ? legacy : native)
      assert.equal(requests.length, 1)
      assert.equal(requests[0].provider, native.provider)
      assert.equal(requests[0].reasoningEffort, routing ? 'backend-default' : selection.reasoningEffort)
      assert.ok(requests[0].messages.some(message => message.content.some(block => block.type === 'image')),
        'real Host admission retains the uploaded image for this native adapter')
      requests = []
      detach()

      const report = {
        mode: label, restoredPendingNativeChoice: true, captured: expected,
        actualNativeEffort: routing ? 'backend-default' : selection.reasoningEffort,
        assistantAttribution: routing ? legacy : native,
      }
      if (routing) return report

      // Synchronous selection at agent/pre-step is already too late for this
      // step, even though an explicit choice can still persist for the next.
      const late = agent.ctx.on('agent/pre-step', (input, next) => {
        assert.deepEqual(input.modelSelection, selection)
        agent.model.select(other)
        return next()
      })
      assert.equal((await send(commands, agent, 'fixture-late-choice', [
        { type: 'text', text: 'This step already has a fixed provider and model.' },
      ]))?.kind, 'completed')
      assert.equal(requests.pop().model, native.model)
      assert.equal(agent.session.requestHeader().config.model, native.model)
      assert.deepEqual(agent.model.current(), other)
      late()
      assert.equal((await send(commands, agent, 'fixture-next-choice', [
        { type: 'text', text: 'Use the next choice now.' },
      ]))?.kind, 'completed')
      assert.equal(requests.pop().model, other.model)
      assert.equal(agent.session.requestHeader().config.model, other.model)

      // The obsolete agent/request mutation cannot switch an already-fixed
      // step. The actual Host refuses it before adapter inference.
      const illegal = agent.ctx.on('agent/request', async (_input, next) => ({
        ...await next(), model: native.model,
      }))
      const rejected = await send(commands, agent, 'fixture-invalid-request-switch', [
        { type: 'text', text: 'This late request-level switch must be denied.' },
      ])
      assert.equal(rejected?.kind, 'error')
      assert.match(rejected.error.message, /after step preparation fixed/)
      assert.equal(requests.length, 0)
      assert.equal(agent.session.requestHeader().config.model, other.model)
      illegal()
      return { ...report, latePreStepSelectionAppliesOnlyNext: true, requestSwitchFailsBeforeInference: true }
    })
  }

  const reports = [await probe(false), await probe(true)]
  assert.deepEqual(blocked, [])
  console.log(JSON.stringify({ hostVersion: pkg.version, expectedHostPin: pin.sha,
    defaultSaveNotAwaited: true, realJsonl: true, sameProcessReopen: true, network: 'fixture-only', reports }))
} finally {
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
