// #1000: actual automatic Host compaction through the public DVR
// composition. All sessions and provider responses are isolated fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'set one exact Host source path or packaged anchor')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'Node-only packaged mode')
}
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const requireHost = createRequire(manifest)
const release = requireHost(manifest)
assert.equal(release.version, anchor ? '0.3.0-rc.2' : pin.version)
const sources = {
  'dsh-llm': 'packages/llm/llm/src/index.ts',
  'dsh-llm-deepseek': 'packages/llm/llm-deepseek/src/index.ts',
  'dsh-typert-registry': 'packages/typert/registry/src/index.ts',
  'dsh-api-remote-access': 'packages/api/remote-access/src/index.ts',
  'dsh-session-store': 'packages/core/session/src/index.ts',
  'dsh-session-projection': 'packages/session/session-projection/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-tool-registry-native': 'packages/core/tool-executor-native/src/index.ts',
  'dsh-agent': 'packages/core/agent/src/index.ts',
  'dsh-agent-loop': 'packages/core/agent-loop/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
  'dsh-token-meter': 'packages/llm/token-meter/src/index.ts',
  'dsh-compaction-basic': 'packages/compaction/compaction-basic/src/index.ts',
  'dsh-session-persistence-jsonl': 'packages/session/session-persistence-jsonl/src/index.ts',
}
const loadHost = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sources[id])).href)
const coldStage = process.env.DVR_COLD_COMPACTION_STAGE
const coldProfile = process.env.DVR_COLD_COMPACTION_PROFILE
const args = process.argv.slice(2)
const switchAfterCompaction = args.length === 1 && args[0] === '--model-switch'
assert.ok(args.length === 0 || switchAfterCompaction, 'unexpected fixture arguments')
if (coldStage !== undefined) {
  assert.equal(switchAfterCompaction, false, 'model-switch and cold workers are separate fixtures')
  assert.ok(coldStage === 'seed' || coldStage === 'resume')
  assert.equal(coldProfile, process.cwd())
  assert.equal(coldProfile, process.env.HOME)
  assert.match(basename(coldProfile), /^dvr-compaction-cold-/)
}
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const home = await mkdtemp(join(tmpdir(), 'dvr-auto-compaction-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'

const native = 'deepseek-official'
const wrapper = 'deepseek-vision'
const chatModel = 'fixture-chat'
const summaryModel = 'fixture-summarizer'
const switchedModel = 'fixture-switched'
const switchedWindow = 1024
const switchedMax = 128
const switchedPrompt = 'Fixture follow-up after explicit model selection'
const chatMax = 256
const summaryMax = 48
const baseSummaryMax = 64
const contextWindow = 3072
const thresholdRatio = 0.5
const threshold = Math.floor(contextWindow * thresholdRatio)
const origin = 'https://dvr-auto-compaction.test.invalid'
const oldMarker = 'Earlier fixture note.'
const nextMarker = 'Fixture next request'
const checkpointText = 'Earlier fixture context summarized.'
const coldPrompt = 'Fixture follow-up after restart'
const blocked = []
const seen = new Map()

const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    return Response.json({ version })
  }
  if (method !== 'POST' || url.href !== origin + '/v1/messages') {
    blocked.push({ method, origin: url.origin, path: url.pathname })
    throw new Error('fixture forbids non-fixture HTTP')
  }
  const headers = new Headers(init?.headers ?? input?.headers)
  const sessionId = headers.get('x-deepseek-harness-session-id')
  const state = seen.get(sessionId)
  assert.ok(state, 'exact synthetic Session must reach the native wire')
  assert.equal(headers.get('authorization'), null)
  assert.equal(headers.get('x-api-key'), null)
  const body = JSON.parse(init?.body ?? await input.text())
  assert.equal(Object.hasOwn(body, 'purpose'), false)
  const ledger = state.session.snapshotEvents()
  const startAtDispatch = ledger.findLast(event => event.type === 'compaction/start')
  const endAtDispatch = ledger.findLast(event => event.type === 'compaction/end')
  // Categorize independently of transport metadata and host-version-specific
  // instruction wording: the real Session transaction brackets its own call.
  const isSummary = startAtDispatch !== undefined &&
    (endAtDispatch === undefined || startAtDispatch.seq > endAtDispatch.seq)
  const compactHeader = headers.get('x-deepseek-harness-compact')
  assert.equal(compactHeader, isSummary ? '1' : null)
  state.wire.push({
    kind: isSummary ? 'summary' : 'chat', body, compactHeader, startAtDispatch, endAtDispatch,
    headerAtDispatch: ledger.findLast(event => event.type === 'request/header'),
  })
  const text = isSummary ? checkpointText : 'Fixture chat response'
  return new Response([
    { type: 'message_start', message: { usage: { input_tokens: 3 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ].map(item => 'data: ' + JSON.stringify(item) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
}

const routeOf = ({ provider, model }) => ({ provider, model })

function durableCheckpoint(session, summaryRoute) {
  const events = session.snapshotEvents()
  const [start, summary, end] = ['start', 'summary', 'end'].map(kind => {
    const hits = events.filter(event => event.type === 'compaction/' + kind)
    assert.equal(hits.length, 1, 'resume must preserve one compaction transaction')
    return hits[0]
  })
  assert.equal(start.data.compactionId, summary.data.compactionId)
  assert.equal(start.data.compactionId, end.data.compactionId)
  assert.equal(end.data.error, undefined)
  assert.deepEqual(routeOf(summary.data), summaryRoute)
  assert.equal(summary.data.maxTokens, summaryMax)
  const checkpoint = events.find(event => event.type === 'user/message' &&
    event.data.source.kind === 'compact-checkpoint' &&
    event.data.source.compactionId === summary.data.compactionId)
  assert.ok(checkpoint && summary.seq < checkpoint.seq && checkpoint.seq < end.seq)
  assert.ok(events.some(event => event.type === 'user/message' &&
    event.data.content.some(block => block.type === 'text' && block.text.includes(oldMarker))),
    'the append-only log must still retain the original user input')
  const visible = JSON.stringify(session.deriveMessages())
  assert.ok(visible.includes(checkpointText))
  assert.ok(!visible.includes(oldMarker), 'restoring the log must not surface shadowed input')
  return createHash('sha256').update(JSON.stringify([
    start.data.compactionId, start.seq, summary.seq, checkpoint.seq, end.seq,
    summary.data.provider, summary.data.model, summary.data.maxTokens, summary.data.summary,
  ])).digest('hex')
}

/** Exercise a next-step model change on the Session which created the checkpoint. */
async function verifyModelSwitch({ ctx, agent, state, chatRoute, summaryRoute, say }) {
  const { session } = agent
  const previous = { ...chatRoute, reasoningEffort: 'high' }
  const selected = { provider: native, model: switchedModel, reasoningEffort: 'low' }
  const projection = () => ctx.sessionProjections.snapshot(session, ['modelSelection']).values.modelSelection
  const choices = () => session.snapshotEvents().filter(event => event.type === 'model/selection')
  const assistants = () => session.snapshotEvents().filter(event => event.type === 'assistant/message')
  const originalAssistants = structuredClone(assistants())
  assert.deepEqual(originalAssistants.map(event => routeOf(event.data.message.source)), [chatRoute, chatRoute])
  assert.deepEqual(agent.model.current(), previous)
  assert.deepEqual(projection(), { lastUsed: previous, next: previous })
  assert.deepEqual(choices(), [])
  const checkpointFingerprint = durableCheckpoint(session, summaryRoute)
  const oldHeader = structuredClone(session.requestHeader())
  const oldHeaderSeq = state.wire.at(-1).headerAtDispatch.seq

  // Use the documented Session-only owner API after checking the exact
  // advertised model and controls. The Web command additionally saves a
  // deployment default and is not involved.
  const listed = await ctx.llm.listModels(selected.provider)
  assert.equal(listed.filter(model => model.provider === selected.provider && model.id === selected.model).length, 1)
  const resolved = await ctx.llm.resolveCallConfig(selected)
  assert.deepEqual(resolved, { ...selected, maxTokens: switchedMax })
  const info = await ctx.llm.resolveModelInfo(selected.provider, selected.model)
  assert.equal(info.context?.contextWindow, switchedWindow)
  const pressure = ctx.tokenMeter.measure(session, { ...oldHeader, config: resolved }).totalTokens
  const destinationThreshold = Math.floor(Math.min(switchedWindow * thresholdRatio, switchedWindow - switchedMax))
  assert.ok(pressure < destinationThreshold, 'the existing checkpoint fits the target policy')

  agent.model.select(selected)
  agent.model.select(selected) // identical recorded selection is a no-op
  await agent.whenIdle()
  assert.equal(state.wire.length, 3, 'selection by itself cannot invoke a model')
  assert.equal(state.purposes.length, 3)
  assert.deepEqual(session.requestHeader(), oldHeader, 'pending selection cannot rewrite the committed request')
  assert.deepEqual(agent.model.current(), selected)
  assert.deepEqual(projection(), { lastUsed: previous, next: selected })
  assert.deepEqual(choices().map(event => event.data), [selected])
  const [choice] = choices()
  assert.ok(oldHeaderSeq < choice.seq)

  await say(switchedPrompt)
  assert.equal(state.wire.length, 4, 'one ordinary request: no auxiliary compaction, fallback, or retry')
  assert.deepEqual(state.purposes.slice(3), [{ model: switchedModel, present: false, purpose: null }])
  const [wire] = state.wire.slice(3)
  assert.equal(wire.kind, 'chat')
  assert.equal(wire.compactHeader, null)
  const accepted = wire.headerAtDispatch
  assert.equal(accepted.data.reason, 'change')
  assert.deepEqual(accepted.data.header.config, resolved)
  assert.deepEqual(session.requestHeader(), accepted.data.header)
  assert.equal(wire.body.model, selected.model)
  assert.equal(wire.body.max_tokens, switchedMax)
  assert.equal(wire.body.output_config?.effort, selected.reasoningEffort)
  assert.deepEqual(projection(), { lastUsed: selected, next: selected })
  assert.deepEqual(agent.model.current(), selected)
  assert.deepEqual(routeOf(agent.options), chatRoute, 'initial launcher options were not mutated')
  assert.deepEqual(choices().map(event => event.data), [selected])

  const notices = session.snapshotEvents().filter(event => event.type === 'user/message' &&
    event.data.source.kind === 'model-selection')
  assert.equal(notices.length, 1, 'scoped Host notice follows the single accepted route change')
  const [notice] = notices
  assert.ok(choice.seq < notice.seq && notice.seq < accepted.seq)
  const noticeText = notice.data.content.find(block => block.type === 'text')?.text
  assert.ok(noticeText?.includes(previous.provider + '/' + previous.model))
  assert.ok(noticeText.includes(selected.provider + '/' + selected.model))
  const conversation = JSON.stringify(wire.body.messages)
  for (const text of [checkpointText, nextMarker, switchedPrompt, noticeText]) {
    assert.ok(conversation.includes(JSON.stringify(text).slice(1, -1)))
  }
  assert.ok(!conversation.includes(oldMarker), 'switch cannot resend the shadowed original')
  assert.ok(wire.body.messages.every(message => message.content.every(block => block.type === 'text')),
    'this acceptance is deliberately text-only, with no tool replay')
  assert.equal(durableCheckpoint(session, summaryRoute), checkpointFingerprint)
  const acceptedAssistants = assistants()
  assert.deepEqual(acceptedAssistants.slice(0, -1), originalAssistants)
  const result = acceptedAssistants.at(-1)
  assert.ok(accepted.seq < result.seq)
  assert.deepEqual(routeOf(result.data.message.source), routeOf(selected))
  return {
    before: previous, after: selected, destinationPressure: pressure, destinationThreshold,
    selectionInference: 0, subsequentInference: 1, pendingThenCommitted: true, checkpointUnchanged: true,
    olderAttributionUntouched: true, nativeChatPurpose: 'absent', chatCap: switchedMax, scopedNotice: true,
  }
}

try {
  const [{ Context }, llm, deepseek, { default: Typert }, { default: Remote },
    { default: Sessions }, { default: Projection }, { default: System }, { default: Tools },
    NativeRegistry, { default: Agent, installModelSelection }, { default: AgentLoop }, { default: Attachments },
    { default: TokenMeter }, { default: BasicCompaction }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sources).filter(id => id !== 'dsh-session-persistence-jsonl').map(loadHost),
    import('../lib/public-entry.js'),
  ])
  const report = []
  for (const mode of coldStage === undefined && !switchAfterCompaction
    ? ['logged-route', 'explicit-override'] : ['logged-route']) {
    const ctx = new Context()
    const sessionId = 'fixture-' + mode
    let handle
    try {
      for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
      if (anchor) await ctx.plugin((await loadHost('dsh-session-data-persisted')).default)
      if (coldStage !== undefined) {
        const persistence = await loadHost(anchor ? 'dsh-session-persistence-sqlite' : 'dsh-session-persistence-jsonl')
        await ctx.plugin(persistence, {
          root: join(coldProfile, 'sessions'), listConcurrency: 1,
          ...anchor ? {} : { compression: 'none' },
        })
        assert.ok(ctx.sessionPersistence)
      }
      for (const plugin of [Projection, TokenMeter, System, Tools, NativeRegistry, Agent, AgentLoop]) await ctx.plugin(plugin)
      await ctx.plugin(Attachments, { dshHome: join(home, mode) })
      if (anchor) for (const id of ['dsh-commands', 'dsh-api-gateway'])
        await ctx.plugin((await loadHost(id)).default)

      const models = [chatModel, summaryModel].map(id => ({ id, inputModalities: ['text'] }))
      if (switchAfterCompaction) models.push({
        id: switchedModel, inputModalities: ['text'], contextWindow: switchedWindow, maxTokens: switchedMax,
      })
      const connection = deepseek.resolveAdapterOptions({
        baseURL: origin + '/v1', defaultContextWindow: contextWindow, maxTokens: chatMax, models,
      })
      const nativeAdapter = new deepseek.DeepSeekAdapter({
        options: () => connection,
        discoverModels: async (provider) => models.map(({ id }) => ({ provider, id, name: id, inputModalities: ['text'] })),
        resolveAuth: async () => ({ headers: {} }),
        resolveUserId: () => 'fixture-compaction-user',
        resolveAttachments: () => ctx.attachments,
        async prepareExtensions(request) {
          const state = seen.get(request.sessionId)
          assert.ok(state, 'exact synthetic Session must reach the native extension')
          state.purposes.push({
            model: request.body.model,
            present: Object.hasOwn(request, 'purpose'),
            purpose: request.purpose ?? null,
          })
          return { fields: {}, accept: async () => {} }
        },
      })
      ctx.llm.registerAdapter([native], nativeAdapter)
      await ctx.plugin({ inject: dvr.inject, apply(scope) {
        return dvr.apply(scope, dvr.Config({
          wrapperRoute: wrapper, routing: false, tool: false, autoWrapProviders: false,
          wrappedProviders: [], backgroundBenchmarking: 'off', freeFallback: false,
          cache: false, progressiveTools: false, downscale: false, desktopScreenshot: false,
        }))
      } })
      assert.equal(ctx.llm.registration(native).adapter, nativeAdapter)
      assert.notEqual(ctx.llm.registration(wrapper).adapter, nativeAdapter)

      const chatRoute = { provider: wrapper, model: chatModel }
      const summaryRoute = mode === 'logged-route' ? chatRoute : { provider: native, model: summaryModel }
      await ctx.plugin(BasicCompaction, {
        auto: true, thresholdRatio, headroomTokens: 0, retainTokens: 0,
        maxTokens: baseSummaryMax, compactionRetries: 0, maxOverflowRetries: 0,
        modelPolicies: [{
          ...chatRoute, maxTokens: summaryMax,
          ...mode === 'explicit-override' ? {
            summarizationProvider: summaryRoute.provider, summarizationModel: summaryRoute.model,
          } : {},
        }],
      })
      handle = coldStage === 'resume'
        ? await ctx.agents.resume({ resumeSessionId: sessionId })
        : await ctx.agents.create({
            sessionId, agentOptions: { ...chatRoute, reasoningEffort: 'high' },
            ...coldStage === 'seed' ? { meta: { cwd: coldProfile } } : {},
            ...switchAfterCompaction ? { setup: agentCtx => { installModelSelection(agentCtx) } } : {},
          })
      const session = handle.agent.session
      const state = { session, wire: [], purposes: [] }
      seen.set(sessionId, state)
      const say = async text => {
        handle.agent.followup(llm.createUserMessage({
          source: { kind: 'user' }, content: [{ type: 'text', text }],
        }))
        await handle.agent.whenIdle()
        assert.equal(session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data?.reason?.kind, 'completed')
      }
      if (coldStage === 'resume') {
        await handle.agent.whenIdle()
        assert.deepEqual(state.wire, [], 'opening the saved Session must not invoke inference')
        assert.deepEqual(routeOf(handle.agent.model.current()), chatRoute)
        assert.deepEqual(routeOf(session.requestHeader().config), chatRoute)
        const checkpointFingerprint = durableCheckpoint(session, summaryRoute)
        const restoredPressure = ctx.tokenMeter.measure(session).totalTokens
        assert.ok(restoredPressure < threshold, 'a fresh meter must rebuild the compacted surface')
        await say(coldPrompt)
        assert.deepEqual(state.wire.map(request => request.kind), ['chat'])
        assert.deepEqual(state.purposes, [{ model: chatModel, present: false, purpose: null }])
        const [wire] = state.wire
        assert.equal(wire.compactHeader, null)
        assert.equal(wire.body.model, chatModel)
        assert.equal(wire.body.max_tokens, chatMax)
        assert.equal(wire.body.output_config?.effort, 'high')
        const conversation = JSON.stringify(wire.body.messages)
        assert.ok(conversation.includes(checkpointText))
        assert.ok(conversation.includes(nextMarker))
        assert.ok(conversation.includes(coldPrompt))
        assert.ok(!conversation.includes(oldMarker))
        assert.equal(durableCheckpoint(session, summaryRoute), checkpointFingerprint)
        const assistant = session.snapshotEvents().findLast(event => event.type === 'assistant/message')
        assert.deepEqual(routeOf(assistant.data.message.source), chatRoute)
        await ctx.sessions.flush(session)
        report.push({
          mode, chatRoute, checkpointFingerprint, restoredPressure, idleInference: 0,
          resumedInference: 1, nativeChatPurpose: 'absent', retainedCheckpoint: true, resentShadowedInput: false,
        })
        continue
      }
      await say(oldMarker.repeat(345))
      const initialLedger = session.snapshotEvents()
      const first = initialLedger.find(event => event.type === 'user/message' && event.data.source.kind === 'user')
      assert.ok(first)
      assert.equal(initialLedger.some(event => event.type === 'compaction/start'), false)
      assert.deepEqual(state.wire.map(request => request.kind), ['chat'])
      const beforePressure = ctx.tokenMeter.measure(session).totalTokens
      assert.ok(beforePressure >= threshold, 'real Host meter must qualify automatic pressure')
      assert.ok(beforePressure + chatMax < contextWindow, 'ordinary conversation has not exhausted the actual context window')

      await say(nextMarker)
      const afterPressure = ctx.tokenMeter.measure(session).totalTokens
      assert.ok(afterPressure < threshold, 'the compacted conversation must fit under its pressure policy')
      const ledger = session.snapshotEvents()
      const starts = ledger.filter(event => event.type === 'compaction/start')
      const summaries = ledger.filter(event => event.type === 'compaction/summary')
      const ends = ledger.filter(event => event.type === 'compaction/end')
      assert.ok(starts.length === 1 && summaries.length === 1 && ends.length === 1,
        JSON.stringify({ starts: starts.length, summaries: summaries.length, ends: ends.map(({ data }) => data.error ?? null) }))
      const [start] = starts
      const [summary] = summaries
      const [end] = ends
      assert.equal(start.data.compactionId, summary.data.compactionId)
      assert.equal(start.data.compactionId, end.data.compactionId)
      assert.equal(typeof start.data.turn, 'number')
      assert.equal(end.data.turn, start.data.turn)
      assert.equal(end.data.error, undefined)
      assert.ok(start.seq < summary.seq && summary.seq < end.seq)
      assert.equal(summary.data.llmStreamCall, true)
      assert.deepEqual(routeOf(summary.data), summaryRoute)
      assert.equal(summary.data.maxTokens, summaryMax)
      assert.ok(summary.data.shadowedSeqs.includes(first.seq), 'Host must shadow earlier durable input')
      assert.deepEqual(summary.data.summary, [{ type: 'text', text: checkpointText }])
      assert.equal(ledger.filter(event => event.type === 'assistant/message').length, 2, 'summary is not a chat message')
      assert.deepEqual(routeOf(session.requestHeader().config), chatRoute, 'auxiliary target must not replace Agent selection')

      assert.deepEqual(state.wire.map(request => request.kind), ['chat', 'summary', 'chat'])
      const [firstChat, summaryWire, nextChat] = state.wire
      assert.equal(summaryWire.startAtDispatch?.seq, start.seq)
      assert.equal(summaryWire.endAtDispatch, undefined)
      assert.equal(nextChat.endAtDispatch?.seq, end.seq)
      assert.deepEqual(routeOf(summaryWire.headerAtDispatch.data.header.config), chatRoute)
      assert.equal(summaryWire.body.model, summaryRoute.model)
      assert.equal(summaryWire.body.max_tokens, summaryMax)
      assert.equal(summaryWire.compactHeader, '1')
      assert.ok(JSON.stringify(summaryWire.body.messages).includes(oldMarker))
      assert.ok(JSON.stringify(nextChat.body.messages).includes(checkpointText))
      assert.ok(JSON.stringify(nextChat.body.messages).includes(nextMarker))
      assert.ok(!JSON.stringify(nextChat.body.messages).includes(oldMarker), 'rebuilt chat may not resend shadowed input')
      for (const { body, compactHeader } of [firstChat, nextChat]) {
        assert.equal(body.model, chatModel)
        assert.equal(body.max_tokens, chatMax)
        assert.equal(body.output_config?.effort, 'high')
        assert.equal(compactHeader, null)
      }
      assert.deepEqual(state.purposes, [
        { model: chatModel, present: false, purpose: null },
        { model: summaryRoute.model, present: true, purpose: 'compaction' },
        { model: chatModel, present: false, purpose: null },
      ])
      const saved = coldStage === 'seed'
        ? { checkpointFingerprint: durableCheckpoint(session, summaryRoute) } : {}
      if (coldStage === 'seed') await ctx.sessions.flush(session)
      const ownerModelSwitch = switchAfterCompaction
        ? await verifyModelSwitch({ ctx, agent: handle.agent, state, chatRoute, summaryRoute, say })
        : undefined
      report.push({
        mode, chatRoute, summaryRoute, beforePressure, threshold, afterPressure, ...saved,
        wireOrder: state.wire.map(request => request.kind), summaryCap: summaryMax, chatCap: chatMax,
        nativeSummaryPurpose: 'compaction', compactHeader: true, nativeChatPurpose: 'absent',
        autoLifecycleAndReplacement: true, conversationRouteRetained: true,
        ...ownerModelSwitch === undefined ? {} : { ownerModelSwitch },
      })
    } finally {
      try { await handle?.dispose() } finally { await ctx.fiber.dispose() }
    }
  }
  assert.deepEqual(blocked, [])
  console.log(JSON.stringify({
    host: release.version, packagedHost: Boolean(anchor), sourcePin: anchor ? undefined : pin.sha,
    producer: 'compaction-basic/automatic-pressure', sessionIdPreserved: true, fixtureOnly: true,
    ...coldStage === undefined ? {} : { coldStage, pid: process.pid }, report,
  }))
} finally {
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
