import assert from 'node:assert/strict'
import { sessionComposition, mountSessionComposition, nativeToolComposition, hasNativeRoot } from './dsh-test-host-composition.mjs'
import { createRequire } from 'node:module'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const dvrRoot = path.resolve(process.env.DVR_SOURCE_ROOT || fileURLToPath(new URL('..', import.meta.url)))
const sourceRoot = process.env.DSH_SOURCE_ROOT
const publishedHost = process.env.DSH_CONTRACT_HOST_DIR
if (!sourceRoot && !publishedHost) {
  throw new Error('DSH_SOURCE_ROOT or DSH_CONTRACT_HOST_DIR is required for exact Host validation')
}
const hostRequire = createRequire(path.join(sourceRoot
  ? path.join(sourceRoot, 'packages/llm/llm')
  : publishedHost, 'package.json'))
const load = async (name, source) => import(pathToFileURL(
  sourceRoot ? path.join(sourceRoot, source) : hostRequire.resolve(name),
).href)

const llm = await load('@deepseek-ai/dsh-llm', 'packages/llm/llm/src/index.ts')
const sessionApi = await load('@deepseek-ai/dsh-session', 'packages/core/session/src/index.ts')
const llmRequire = sourceRoot
  ? hostRequire
  : createRequire(hostRequire.resolve('@deepseek-ai/dsh-llm'))
const { Context } = await import(pathToFileURL(llmRequire.resolve('@deepseek-ai/cordis')).href)
const sessionServices = await sessionComposition(load, sessionApi)
const { SessionId } = sessionApi
const { LlmAdapter, ToolCallId, createUserMessage } = llm
const LlmRuntime = llm.default
const SessionProjection = (await load('@deepseek-ai/dsh-session-projection', 'packages/session/session-projection/src/index.ts')).default
const AttachmentLocal = (await load('@deepseek-ai/dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts')).default
const SystemPrompt = (await load('@deepseek-ai/dsh-system-prompt', 'packages/core/system-prompt/src/index.ts')).default
const Tools = (await load('@deepseek-ai/dsh-tools', 'packages/core/tools/src/index.ts')).default
const NativeToolExecutor = await nativeToolComposition(load, Tools)
const ToolStep = hasNativeRoot(Tools) ? (await load('@deepseek-ai/dsh-tools/src/step.ts', 'packages/core/tools/src/step.ts')).ToolStep : undefined
const AgentRegistry = (await load('@deepseek-ai/dsh-agent', 'packages/core/agent/src/index.ts')).default
const AgentLoop = (await load('@deepseek-ai/dsh-agent-loop', 'packages/core/agent-loop/src/index.ts')).default
const JsonlPersistence = await load('@deepseek-ai/dsh-session-persistence-jsonl', 'packages/session/session-persistence-jsonl/src/index.ts')
const plugin = await import(pathToFileURL(path.join(dvrRoot, 'index.js')).href)

const fixturePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const RESULT = 'DSH_RC1_VISION_ATTACHMENT_OK'
const id = SessionId('dvr-rc1-upload-integration')

class OfflineVision extends LlmAdapter {
  constructor(attachments) { super(); this.attachments = attachments; this.calls = 0 }
  providerInfo(provider) { return { id: provider, name: 'Local offline contract vision model' } }
  providerRetryPolicy() { return undefined }
  async listModels(provider) {
    return [{ provider, id: 'probe', name: 'probe', inputModalities: ['text', 'image'] }]
  }
  async resolveModel(provider, model) {
    return { provider, id: model, name: model, inputModalities: ['text', 'image'] }
  }
  async *stream(options) {
    assert.equal(options.provider, 'rc1-offline-mm')
    const retained = options.messages.flatMap(message =>
      (Array.isArray(message.content) ? message.content : [])
        .filter(block => block?.type === 'image' && block.attachment))
    assert.equal(retained.length, 1, 'model must receive exactly one retained image block')
    const stored = await this.attachments.readImage(retained[0].attachment, options.signal)
    assert.ok(stored.data.byteLength > 0, 'last-mile model read needs actual Host bytes')
    this.calls += 1
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: RESULT }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: RESULT } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

async function mount(home, routing = false) {
  process.env.DSH_HOME = home
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await mountSessionComposition(ctx, sessionServices)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(AttachmentLocal, { dshHome: home })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeToolExecutor)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(JsonlPersistence, { root: path.join(home, 'sessions') })
  await ctx.plugin(AgentLoop, {})
  const adapter = new OfflineVision(ctx.attachments)
  ctx.llm.registerAdapter(['rc1-offline-mm'], adapter)
  await plugin.apply(ctx, plugin.Config({
    routing, reverseRouting: routing, tool: !routing, progressiveTools: false,
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'rc1-offline-mm', models: ['probe'] }],
    providers: [{ provider: 'rc1-offline-mm', model: 'probe' }],
    freeFallback: false, downscale: false, cache: false,
    visionTaskTimeoutMs: 8000, timeoutMs: 5000,
  }))
  return { ctx, adapter }
}

async function executeDescribe(ctx, agent, attachmentId, shouldSucceed = true) {
  // Exercise the *Host-owned* NativeToolExecutor pipeline, including per-Agent
  // tool admission, argument parsing, cancellation and canonical result
  // publication. Directly invoking a registered definition would miss these
  // seams and allow an unrelated dispatch regression to escape CI.
  const signal = AbortSignal.timeout(8000)
  // The modern Host captures exact model-step declarations from its native root.
  // The earlier Host resolves and disposes its scoped tool set instead.
  const admitted = ToolStep ? ToolStep.capture(ctx.tools, agent) : await ctx.tools.resolve({
    agent,
    modelSelection: { provider: 'rc1-offline-mm-vision', model: 'probe' },
    signal,
  })
  try {
    const batch = await ctx.tools.execute({
      calls: [{
        type: 'tool-call',
        id: ToolCallId('rc1-upload-image-probe'),
        name: 'vision_describe',
        arguments: JSON.stringify({
          attachmentIds: [attachmentId],
          question: 'identify the uploaded test image',
        }),
      }],
      agent,
      ...(ToolStep ? { toolStep: admitted } : { toolSet: admitted }),
      signal,
    })
    assert.equal(batch.results.length, 1)
    const result = batch.results[0].result
    if (!shouldSucceed) {
      assert.equal(result.isError, true, 'foreign attachment ID must be rejected')
      const message = result.content?.filter(block => block.type === 'text')
        .map(block => block.text).join(' ') ?? ''
      assert.match(message, /unknown attachment id|not authorized|uploaded in this conversation/)
      return
    }
    assert.equal(result.isError, false, 'authorized upload must return a successful canonical tool result')
    assert.equal(result.value, RESULT, 'real Host attached image must reach the offline vision model')
  } finally {
    if (!ToolStep) admitted.dispose()
  }
}

async function executeTrace(ctx, agent, attachmentId, colorMode, allowed = true) {
  const signal = AbortSignal.timeout(20000)
  // The modern Host captures exact model-step declarations from its native root.
  // The earlier Host resolves and disposes its scoped tool set instead.
  const admitted = ToolStep ? ToolStep.capture(ctx.tools, agent) : await ctx.tools.resolve({
    agent,
    modelSelection: { provider: 'rc1-offline-mm-vision', model: 'probe' },
    signal,
  })
  try {
    const batch = await ctx.tools.execute({
      calls: [{
        type: 'tool-call',
        id: ToolCallId('rc1-vtracer-' + (colorMode ? 'color' : 'gray') + (allowed ? '' : '-foreign')),
        name: 'vision_trace',
        arguments: JSON.stringify({ image: attachmentId, color: colorMode, colors: 4, steps: 4 }),
      }],
      agent,
      ...(ToolStep ? { toolStep: admitted } : { toolSet: admitted }),
      signal,
    })
    assert.equal(batch.results.length, 1)
    const result = batch.results[0].result
    if (!allowed) {
      assert.equal(result.isError, true, 'foreign Session must not trace another Session image')
      return
    }
    assert.equal(result.isError, false, 'Host NativeToolExecutor must deliver successful vision_trace')
    const record = typeof result.value === 'string' ? JSON.parse(result.value) : result.value
    assert.ok(record?.path?.endsWith('.svg'), 'vision_trace must save an SVG artifact')
    const svg = await readFile(record.path, 'utf8')
    assert.match(svg, /<svg[\s>]/, 'vectorization must return an actual SVG')
    assert.ok(Buffer.byteLength(svg) > 0 && Buffer.byteLength(svg) < 16 * 1024 * 1024)
    console.log('DSH_REAL_NATIVE_VTRACER_OK', colorMode ? 'color' : 'grayscale', record.bytes)
  } finally {
    if (!ToolStep) admitted.dispose()
  }
}

// DSH 0.3's real AgentLoop now owns a nested inbox projection. Exercise
// the original whole-turn contract through its public followup driver and
// actual registered DVR plugin, independently of the Desktop renderer.
async function verifyWholeTurnRouting(home) {
  const { ctx, adapter } = await mount(home, true)
  let handle
  let textCalls = 0
  const textRoute = { provider: 'rc5-offline-text', model: 'text-probe' }
  const textReply = 'DSH_RC5_TEXT_ROUTE_RESTORED'
  class OfflineText extends LlmAdapter {
    providerInfo(provider) { return { id: provider, name: provider } }
    providerRetryPolicy() { return undefined }
    async listModels(provider) { return [await this.resolveModel(provider, textRoute.model)] }
    async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text'] } }
    async *stream(options) {
      assert.equal(options.provider, textRoute.provider)
      assert.equal(options.model, textRoute.model)
      assert.ok(options.messages.some(message => message.role === 'user'
        && message.content?.some(block => block.type === 'text' && block.text === 'Followup text only')))
      textCalls++
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: textReply }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: textReply } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  try {
    ctx.llm.registerAdapter([textRoute.provider], new OfflineText())
    handle = await ctx.agents.create({ sessionId: SessionId('dvr-rc5-routing'), agentOptions: textRoute })
    const agent = handle.agent
    const image = await ctx.attachments.saveImage({ data: new Uint8Array(fixturePng),
      mediaType: 'image/png', name: 'route.png' })
    agent.followup(createUserMessage({ source: { kind: 'user' },
      content: [{ type: 'image', attachment: image }] }))
    await agent.whenIdle()
    assert.equal(adapter.calls, 1, 'one real visual adapter call on the image turn')
    assert.equal(textCalls, 0, 'the image turn must never reach the original text adapter')
    assert.equal(agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason.kind, 'completed')
    assert.ok(agent.session.deriveMessages().some(message => message.role === 'assistant'
      && message.content?.some(block => block.type === 'text' && block.text === RESULT)))
    agent.followup(createUserMessage({ source: { kind: 'user' },
      content: [{ type: 'text', text: 'Followup text only' }] }))
    await agent.whenIdle()
    assert.equal(textCalls, 1, 'the next text turn must restore its original provider')
    assert.equal(adapter.calls, 1, 'text followup must not invoke the visual adapter')
    assert.deepEqual(agent.model.current(), textRoute)
    assert.equal(agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason.kind, 'completed')
    assert.ok(agent.session.deriveMessages().some(message => message.role === 'assistant'
      && message.content?.some(block => block.type === 'text' && block.text === textReply)))
    console.log('DSH_REAL_WHOLE_TURN_IMAGE_AND_TEXT_ROUTE_OK')
  } finally {
    try { await handle?.dispose() } finally { await ctx.fiber.dispose() }
  }
}

const root = await mkdtemp(path.join(tmpdir(), 'dvr-rc1-upload-'))
const home = path.join(root, 'dsh-home')
const previousHome = process.env.DSH_HOME
try {
  const first = await mount(home)
  const ref = await first.ctx.attachments.saveImage({
    data: new Uint8Array(fixturePng), mediaType: 'image/png', name: 'fixture.png',
  })
  const agent = await first.ctx.agents.create({
    sessionId: id, agentOptions: { provider: 'rc1-offline-mm-vision', model: 'probe' },
  })
  agent.agent.session.append('user/message', createUserMessage({
    source: { kind: 'user' },
    content: [{ type: 'text', text: 'local image' }, { type: 'image', attachment: ref }],
  }), { surfaceOp: 'append' })
  await executeDescribe(first.ctx, agent.agent, ref.attachmentId)
  assert.equal(first.adapter.calls, 1)
  await executeTrace(first.ctx, agent.agent, ref.attachmentId, true)
  await executeTrace(first.ctx, agent.agent, ref.attachmentId, false)

  const foreign = await first.ctx.agents.create({
    sessionId: SessionId('dvr-rc1-foreign-session'),
    agentOptions: { provider: 'rc1-offline-mm-vision', model: 'probe' },
  })
  await executeDescribe(first.ctx, foreign.agent, ref.attachmentId, false)
  assert.equal(first.adapter.calls, 1, 'foreign Session must not reach any visual backend')
  await executeTrace(first.ctx, foreign.agent, ref.attachmentId, true, false)
  await foreign.dispose()

  await first.ctx.sessions.flush(agent.agent.session)
  await agent.dispose()
  await first.ctx.fiber.dispose()

  const second = await mount(home)
  const resumed = await second.ctx.agents.resume({
    resumeSessionId: id,
    agentOptions: { provider: 'rc1-offline-mm-vision', model: 'probe' },
  })
  await executeDescribe(second.ctx, resumed.agent, ref.attachmentId)
  assert.equal(second.adapter.calls, 1)
  await executeTrace(second.ctx, resumed.agent, ref.attachmentId, true)
  await resumed.dispose()
  await second.ctx.fiber.dispose()
  console.log('DSH_REAL_NATIVE_VTRACER_HOT_COLD_ISOLATION_OK')
  if (ToolStep) await verifyWholeTurnRouting(path.join(root, 'whole-turn'))
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(root, { recursive: true, force: true })
}
