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
  'dsh-session-store': 'packages/core/session-store/src/index.ts',
  'dsh-session-data-persisted': 'packages/session/session-data-persisted/src/index.ts',
  'dsh-session-projection': 'packages/session/session-projection/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-tool-registry-native': 'packages/core/tool-registry-native/src/index.ts',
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
const switchPressure = args.length === 1 && args[0] === '--switch-pressure'
const modelSwitch = switchAfterCompaction || switchPressure
const overflowRecovery = args.length === 1 && args[0] === '--overflow-recovery'
assert.ok(args.length === 0 || modelSwitch || overflowRecovery, 'unexpected fixture arguments')
if (coldStage !== undefined) {
  assert.equal(modelSwitch || overflowRecovery, false, 'cold workers do not accept a warm fixture flag')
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
const overflowPrompt = 'Fixture follow-up that should be retained'
const overflowCode = 'CONTEXT_WINDOW_EXCEEDED'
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
  const contextLimit = overflowRecovery && !isSummary && state.wire.length === 1
  state.wire.push({
    kind: isSummary ? 'summary' : contextLimit ? 'context-limit' : 'chat',
    body, compactHeader, startAtDispatch, endAtDispatch,
    headerAtDispatch: ledger.findLast(event => event.type === 'request/header'),
  })
  if (contextLimit) return Response.json({
    error: {
      type: 'invalid_request_error',
      code: 'context_length_exceeded',
      message: 'This model maximum context length is 3072 tokens; your input exceeds that limit.',
    },
  }, { status: 400 })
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
    assert.equal(hits.length, 1, 'expected one compaction transaction')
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

async function resolveSwitchTarget(ctx, session, oldHeader) {
  const selected = { provider: native, model: switchedModel, reasoningEffort: 'low' }
  // Validate the advertised exact model and its controls before using the
  // Session-only selector. The Web command would also attempt a default save.
  const listed = await ctx.llm.listModels(selected.provider)
  assert.equal(listed.filter(model => model.provider === selected.provider && model.id === selected.model).length, 1)
  const resolved = await ctx.llm.resolveCallConfig(selected)
  assert.deepEqual(resolved, { ...selected, maxTokens: switchedMax })
  const info = await ctx.llm.resolveModelInfo(selected.provider, selected.model)
  assert.equal(info.context?.contextWindow, switchedWindow)
  const pressure = ctx.tokenMeter.measure(session, { ...oldHeader, config: resolved }).totalTokens
  const destinationThreshold = Math.floor(Math.min(switchedWindow * thresholdRatio, switchedWindow - switchedMax))
  return { selected, resolved, pressure, destinationThreshold }
}

/** Exercise a next-step model change on the Session which created the checkpoint. */
async function verifyModelSwitch({ ctx, agent, state, chatRoute, summaryRoute, say }) {
  const { session } = agent
  const previous = { ...chatRoute, reasoningEffort: 'high' }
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

  const { selected, resolved, pressure, destinationThreshold } = await resolveSwitchTarget(ctx, session, oldHeader)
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

/** The same ordinary next turn qualifies only against the destination's smaller window. */
async function verifySwitchPressure({ ctx, agent, state, chatRoute, first, beforePressure, say }) {
  const { session } = agent
  const oldHeader = structuredClone(session.requestHeader())
  const originalAssistant = structuredClone(session.snapshotEvents().find(event => event.type === 'assistant/message'))
  assert.deepEqual(routeOf(originalAssistant.data.message.source), chatRoute)
  assert.deepEqual(routeOf(oldHeader.config), chatRoute)
  assert.ok(beforePressure < threshold, 'ordinary pressure on the previous route must not qualify')
  const { selected, resolved, pressure, destinationThreshold } = await resolveSwitchTarget(ctx, session, oldHeader)
  assert.ok(pressure >= destinationThreshold, 'the Host meter must qualify destination pressure')
  assert.ok(pressure + switchedMax < switchedWindow, 'even the destination is not at hard context overflow')

  agent.model.select(selected)
  await agent.whenIdle()
  assert.equal(state.wire.length, 1, 'recording a model choice does not execute it')
  assert.deepEqual(session.requestHeader(), oldHeader)
  assert.deepEqual(agent.model.current(), selected)

  await say(switchedPrompt)
  const events = session.snapshotEvents()
  const single = (predicate, label) => {
    const found = events.filter(predicate)
    assert.equal(found.length, 1, label)
    return found[0]
  }
  const choice = single(event => event.type === 'model/selection', 'only the owner records a route choice')
  assert.deepEqual(choice.data, selected)
  const start = single(event => event.type === 'compaction/start', 'one compaction')
  const summary = single(event => event.type === 'compaction/summary', 'one summary')
  const end = single(event => event.type === 'compaction/end', 'one completed transaction')
  const admitted = single(event => event.type === 'user/message' &&
    event.data.content.some(block => block.type === 'text' && block.text === switchedPrompt), 'new prompt admitted once')
  const notice = single(event => event.type === 'user/message' &&
    event.data.source.kind === 'model-selection', 'one genuine scoped Host switch notice')
  const checkpointFingerprint = durableCheckpoint(session, chatRoute)
  assert.equal(start.data.turn, events.findLast(event => event.type === 'turn/start').data.turn)
  assert.equal(summary.data.llmStreamCall, true)
  assert.ok(summary.data.shadowedSeqs.includes(first.seq))

  assert.deepEqual(state.wire.map(request => request.kind), ['chat', 'summary', 'chat'])
  const [initial, auxiliary, next] = state.wire
  assert.ok(initial.headerAtDispatch.seq < choice.seq && choice.seq < start.seq)
  assert.equal(auxiliary.startAtDispatch.seq, start.seq)
  assert.equal(auxiliary.endAtDispatch, undefined)
  assert.equal(auxiliary.headerAtDispatch.seq, initial.headerAtDispatch.seq,
    'the previous request is still committed when its wrapper summarizes')
  assert.deepEqual(auxiliary.headerAtDispatch.data.header, oldHeader)
  assert.equal(auxiliary.body.model, chatRoute.model)
  assert.equal(auxiliary.body.max_tokens, summaryMax)
  assert.equal(auxiliary.compactHeader, '1')
  assert.equal(next.endAtDispatch.seq, end.seq)
  assert.ok(end.seq < admitted.seq && admitted.seq < next.headerAtDispatch.seq)
  assert.ok(end.seq < notice.seq && notice.seq < next.headerAtDispatch.seq)
  assert.equal(next.headerAtDispatch.data.reason, 'change')
  assert.deepEqual(next.headerAtDispatch.data.header.config, resolved)
  assert.deepEqual(session.requestHeader(), next.headerAtDispatch.data.header)
  assert.equal(next.body.model, selected.model)
  assert.equal(next.body.max_tokens, switchedMax)
  assert.equal(next.body.output_config?.effort, selected.reasoningEffort)
  assert.equal(next.compactHeader, null)
  assert.deepEqual(state.purposes, [
    { model: chatModel, present: false, purpose: null },
    { model: chatModel, present: true, purpose: 'compaction' },
    { model: switchedModel, present: false, purpose: null },
  ])

  const summaryInput = JSON.stringify(auxiliary.body.messages)
  assert.ok(summaryInput.includes(oldMarker) && !summaryInput.includes(switchedPrompt))
  const nextInput = JSON.stringify(next.body.messages)
  const noticeText = notice.data.content.find(block => block.type === 'text')?.text
  assert.ok(typeof noticeText === 'string' && noticeText.includes(selected.provider + '/' + selected.model))
  for (const text of [checkpointText, switchedPrompt, noticeText]) {
    assert.ok(nextInput.includes(JSON.stringify(text).slice(1, -1)))
  }
  assert.ok(!nextInput.includes(oldMarker), 'the destination cannot resend the shadowed original')
  const assistants = events.filter(event => event.type === 'assistant/message')
  assert.equal(assistants.length, 2, 'the summary is not a conversation response')
  assert.deepEqual(assistants[0], originalAssistant)
  assert.deepEqual(routeOf(assistants[1].data.message.source), routeOf(selected))
  const afterPressure = ctx.tokenMeter.measure(session).totalTokens
  assert.ok(afterPressure < destinationThreshold)
  assert.deepEqual(ctx.sessionProjections.snapshot(session, ['modelSelection']).values.modelSelection,
    { lastUsed: selected, next: selected })
  return {
    mode: 'switch-pressure', chatRoute, destination: selected, summaryRoute: chatRoute,
    sourcePressure: beforePressure, sourceThreshold: threshold, destinationPressure: pressure, destinationThreshold,
    afterPressure, checkpointFingerprint, wireOrder: ['chat', 'summary', 'chat'],
    summaryCap: summaryMax, chatCap: switchedMax, summaryPurpose: 'compaction', chatPurpose: 'absent',
    previousRouteDuringSummary: true, checkpointBeforeDestinationAdmission: true,
  }
}

/** Observe native error normalization and Host-owned same-step recovery, without a route switch. */
async function verifyOverflowRecovery({ ctx, agent, state, chatRoute, first, beforePressure, budget, say }) {
  const { session } = agent
  const oldHeader = structuredClone(session.requestHeader())
  assert.ok(beforePressure < threshold, 'the ordinary pressure listener does not qualify')
  const prior = structuredClone(session.snapshotEvents().find(event => event.type === 'assistant/message'))
  const terminal = await say(overflowPrompt, budget === 0 ? 'error' : 'completed')
  const events = session.snapshotEvents()
  const user = events.filter(event => event.type === 'user/message' && event.data.source.kind === 'user')
  assert.deepEqual(user.map(event => event.data.content[0]?.text), [first.data.content[0].text, overflowPrompt])
  assert.equal(events.filter(event => event.type === 'model/selection').length, 0)
  const attempts = events.filter(event => event.type === 'assistant/attempt')
  assert.equal(attempts.length, 1, 'only the rejected attempt may settle without a message')
  const [attempt] = attempts
  assert.equal(attempt.data.stream.length, 1, 'no output or usage was published before the context error')
  const [failure] = attempt.data.stream
  assert.equal(failure.type, 'chunk')
  assert.equal(failure.chunk.type, 'finish')
  const reason = failure.chunk.reason
  assert.equal(reason.kind, 'error')
  assert.equal(reason.failure.code, overflowCode)
  assert.equal(reason.failure.status, 400)
  const [{ seq: stepStart }, { seq: stepEnd }] = ['start', 'end'].map(kind => {
    const matching = events.filter(event => event.type === 'step/' + kind && event.data.turn === attempt.data.turn)
    assert.equal(matching.length, 1, 'recovery must not open a second turn step')
    assert.equal(matching[0].data.step, attempt.data.step)
    return matching[0]
  })
  assert.ok(stepStart < user[1].seq && user[1].seq < attempt.seq && attempt.seq < stepEnd)
  const assistants = events.filter(event => event.type === 'assistant/message')
  assert.deepEqual(assistants[0], prior)
  const originalWire = state.wire[1]
  const original = JSON.stringify(originalWire.body.messages)
  assert.ok(original.includes(oldMarker) && original.includes(overflowPrompt) && !original.includes(checkpointText))
  assert.equal(originalWire.startAtDispatch, undefined)
  assert.equal(originalWire.compactHeader, null)
  assert.deepEqual(originalWire.headerAtDispatch.data.header, oldHeader)
  assert.deepEqual(session.requestHeader(), oldHeader, 'the committed wrapper route and controls stay the same')
  const wireOrder = state.wire.map(request => request.kind)
  const ordinary = { model: chatModel, present: false, purpose: null }
  const report = {
    mode: budget === 0 ? 'recovery-disabled' : 'one-recovery', budget, chatRoute, beforePressure, threshold,
    wireOrder, failure: reason.failure.code, finalTurn: terminal.kind, newUserMessages: 1, steps: 1,
  }
  if (budget === 0) {
    assert.deepEqual(wireOrder, ['chat', 'context-limit'])
    assert.deepEqual(state.purposes, [ordinary, ordinary])
    assert.equal(terminal.error.code, overflowCode)
    assert.equal(events.some(event => event.type === 'compaction/start'), false)
    assert.equal(assistants.length, 1, 'an unrecovered error cannot count as output')
    return { ...report, compactions: 0, rebuiltRequests: 0 }
  }

  const checkpointFingerprint = durableCheckpoint(session, chatRoute)
  const summary = events.find(event => event.type === 'compaction/summary')
  assert.ok(summary.data.llmStreamCall && summary.data.shadowedSeqs.includes(first.seq))
  assert.ok(!summary.data.shadowedSeqs.includes(user[1].seq), 'retain the live user turn')
  assert.deepEqual(wireOrder, ['chat', 'context-limit', 'summary', 'chat'])
  assert.deepEqual(state.purposes, [ordinary, ordinary, { ...ordinary, present: true, purpose: 'compaction' }, ordinary])
  const [, , auxiliary, retry] = state.wire
  assert.ok(attempt.seq < auxiliary.startAtDispatch.seq)
  assert.equal(auxiliary.startAtDispatch.data.turn, attempt.data.turn)
  assert.equal(auxiliary.headerAtDispatch.seq, originalWire.headerAtDispatch.seq)
  assert.equal(auxiliary.compactHeader, '1')
  assert.equal(auxiliary.body.max_tokens, summaryMax)
  assert.equal(retry.compactHeader, null)
  assert.equal(retry.headerAtDispatch.data.reason, 'series')
  assert.ok(summary.seq < retry.endAtDispatch.seq && retry.endAtDispatch.seq < retry.headerAtDispatch.seq)
  assert.ok(retry.headerAtDispatch.seq < assistants[1].seq && assistants[1].seq < stepEnd)
  const rebuilt = JSON.stringify(retry.body.messages)
  assert.ok(rebuilt.includes(checkpointText) && rebuilt.includes(overflowPrompt) && !rebuilt.includes(oldMarker))
  for (const wire of [originalWire, retry]) {
    assert.equal(wire.body.model, chatModel)
    assert.equal(wire.body.max_tokens, chatMax)
    assert.equal(wire.body.output_config?.effort, 'high')
  }
  assert.equal(assistants.length, 2)
  assert.deepEqual(routeOf(assistants[1].data.message.source), chatRoute)
  assert.equal(assistants[1].data.turn, attempt.data.turn)
  const afterPressure = ctx.tokenMeter.measure(session).totalTokens
  assert.ok(afterPressure < beforePressure)
  return { ...report, afterPressure, checkpointFingerprint, compactions: 1, rebuiltRequests: 1 }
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
  let beforeErrorControl
  const modes = overflowRecovery ? ['recovery-disabled', 'one-recovery']
    : coldStage === undefined && !modelSwitch ? ['logged-route', 'explicit-override'] : ['logged-route']
  for (const mode of modes) {
    const ctx = new Context()
    const sessionId = 'fixture-' + mode
    let handle
    try {
      for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
      await ctx.plugin((await loadHost('dsh-session-data-persisted')).default)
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
      if (modelSwitch) models.push({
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
      const summaryRoute = mode === 'explicit-override' ? { provider: native, model: summaryModel } : chatRoute
      const maxOverflowRetries = mode === 'one-recovery' ? 1 : 0
      await ctx.plugin(BasicCompaction, {
        auto: true, thresholdRatio, headroomTokens: 0, retainTokens: 0,
        maxTokens: baseSummaryMax, compactionRetries: 0, maxOverflowRetries,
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
            ...modelSwitch ? { setup: agentCtx => { installModelSelection(agentCtx) } } : {},
          })
      const session = handle.agent.session
      const state = { session, wire: [], purposes: [] }
      seen.set(sessionId, state)
      const say = async (text, expected = 'completed') => {
        handle.agent.followup(llm.createUserMessage({
          source: { kind: 'user' }, content: [{ type: 'text', text }],
        }))
        await handle.agent.whenIdle()
        const reason = session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data?.reason
        assert.equal(reason?.kind, expected, JSON.stringify(reason))
        return reason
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
      await say(oldMarker.repeat(switchPressure || overflowRecovery ? 125 : 345))
      const initialLedger = session.snapshotEvents()
      const first = initialLedger.find(event => event.type === 'user/message' && event.data.source.kind === 'user')
      assert.ok(first)
      assert.equal(initialLedger.some(event => event.type === 'compaction/start'), false)
      assert.deepEqual(state.wire.map(request => request.kind), ['chat'])
      const beforePressure = ctx.tokenMeter.measure(session).totalTokens
      if (overflowRecovery) {
        report.push(await verifyOverflowRecovery({
          ctx, agent: handle.agent, state, chatRoute, first, beforePressure, budget: maxOverflowRetries, say,
        }))
        const beforeError = state.wire.slice(0, 2).map(request => request.body)
        if (maxOverflowRetries === 0) beforeErrorControl = beforeError
        else assert.deepEqual(beforeError, beforeErrorControl, 'retry policy must not change the initial wire')
        continue
      }
      if (switchPressure) {
        report.push(await verifySwitchPressure({ ctx, agent: handle.agent, state, chatRoute, first, beforePressure, say }))
        continue
      }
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
    producer: overflowRecovery ? 'compaction-basic/context-overflow'
      : switchPressure ? 'compaction-basic/model-switch-pressure' : 'compaction-basic/automatic-pressure',
    sessionIdPreserved: true, fixtureOnly: true,
    ...overflowRecovery ? { identicalBeforeErrorWire: true } : {},
    ...coldStage === undefined ? {} : { coldStage, pid: process.pid }, report,
  }))
} finally {
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
