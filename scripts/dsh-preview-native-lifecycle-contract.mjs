import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const hostDir = process.env.DSH_CONTRACT_HOST_DIR
if (typeof hostDir !== 'string' || hostDir === '') throw new Error('DSH_CONTRACT_HOST_DIR is required')

const phase = process.env.DVR_PREVIEW_LIFECYCLE_PHASE
const scriptPath = fileURLToPath(import.meta.url)

if (phase === undefined) {
  const root = await mkdtemp(path.join(tmpdir(), 'dvr-preview-native-lifecycle-'))
  try {
    for (const next of ['before', 'after']) {
      const child = spawnSync(process.execPath, [scriptPath], {
        stdio: 'inherit',
        env: {
          ...process.env,
          DVR_PREVIEW_LIFECYCLE_PHASE: next,
          DVR_PREVIEW_LIFECYCLE_ROOT: root,
        },
      })
      assert.equal(child.status, 0, `${next} preview lifecycle process exited with ${String(child.status)}`)
    }
    console.log('DSH preview native multimodal process-restart contract: OK')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
  process.exit(0)
}

if (phase !== 'before' && phase !== 'after') throw new Error(`unknown preview lifecycle phase: ${phase}`)
const root = process.env.DVR_PREVIEW_LIFECYCLE_ROOT
if (typeof root !== 'string' || root === '') throw new Error('DVR_PREVIEW_LIFECYCLE_ROOT is required')

const hostRequire = createRequire(path.join(hostDir, 'contract-host.cjs'))
const importResolved = async (specifier) => import(pathToFileURL(hostRequire.resolve(specifier)).href)

let imageOffloadEntry
try {
  imageOffloadEntry = hostRequire.resolve('@deepseek-ai/dsh-compaction-image-offload')
} catch (error) {
  if (error?.code !== 'MODULE_NOT_FOUND') throw error
}
const imageOffloadModule = imageOffloadEntry === undefined
  ? undefined
  : await import(pathToFileURL(imageOffloadEntry).href)

const llmModule = await importResolved('@deepseek-ai/dsh-llm')
const sessionModule = await importResolved('@deepseek-ai/dsh-session')
const sessionProjectionModule = await importResolved('@deepseek-ai/dsh-session-projection')
const attachmentModule = await importResolved('@deepseek-ai/dsh-attachment-local')
const systemPromptModule = await importResolved('@deepseek-ai/dsh-system-prompt')
const toolsModule = await importResolved('@deepseek-ai/dsh-tools')
let nativeExecutorModule
try {
  nativeExecutorModule = await importResolved('@deepseek-ai/dsh-tool-executor-native')
} catch (error) {
  if (error?.code !== 'MODULE_NOT_FOUND') throw error
}
const agentModule = await importResolved('@deepseek-ai/dsh-agent')
const agentLoopModule = await importResolved('@deepseek-ai/dsh-agent-loop')
const persistenceModule = await importResolved('@deepseek-ai/dsh-session-persistence-jsonl')
const plugin = await importResolved('dsh-vision-router')

const llmRequire = createRequire(hostRequire.resolve('@deepseek-ai/dsh-llm'))
const { Context } = await import(pathToFileURL(llmRequire.resolve('@deepseek-ai/cordis')).href)

const LlmRuntime = llmModule.default
const { LlmAdapter, createUserMessage } = llmModule
const splitSessionStore = typeof sessionModule.default !== 'function'
  && typeof sessionModule.apply !== 'function'
const SessionStore = splitSessionStore
  ? (await importResolved('@deepseek-ai/dsh-session-store')).default
  : sessionModule.default ?? sessionModule
const SessionDataProvider = splitSessionStore
  ? (await importResolved('@deepseek-ai/dsh-session-data-persisted')).default
  : undefined
const { SessionId } = sessionModule
const SessionProjectionRegistry = sessionProjectionModule.default
const LocalAttachmentStore = attachmentModule.default
const SystemPrompt = systemPromptModule.default
const ToolRuntime = toolsModule.default
const AgentRegistry = agentModule.default
const AgentLoop = agentLoopModule.default
// JSONL persistence is a Service/default plugin in older DSH and an ESM
// namespace plugin with apply()/Config in newer previews. Cordis accepts both.
// Prefer an explicit default when present, otherwise pass the namespace itself.
const JsonlSessionPersistence = persistenceModule.default ?? persistenceModule
assert.ok(
  typeof JsonlSessionPersistence === 'function'
    || (JsonlSessionPersistence && typeof JsonlSessionPersistence.apply === 'function'),
  'DSH JSONL persistence must expose a Cordis plugin (default or module.apply)',
)

const dshHome = path.join(root, 'dsh-home')
const sessionsRoot = path.join(dshHome, 'sessions')
const statePath = path.join(root, 'state.json')
const sessionId = SessionId('dvr-preview-native-lifecycle')
process.env.DSH_HOME = dshHome

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function imageOccurrences(messages) {
  const occurrences = []
  const walk = (content) => {
    if (!Array.isArray(content)) return
    for (const block of content) {
      if (!block || typeof block !== 'object') continue
      if (block.type === 'image' && block.attachment?.attachmentId) {
        occurrences.push({
          id: String(block.attachment.attachmentId),
          offloaded: block.offloaded === true,
        })
      }
      if (Array.isArray(block.content)) walk(block.content)
    }
  }
  for (const message of messages ?? []) walk(message?.content)
  return occurrences
}

function imageIds(messages) {
  return [...new Set(imageOccurrences(messages).map((entry) => entry.id))]
}

function retainedImageIds(messages) {
  return [...new Set(imageOccurrences(messages).filter((entry) => !entry.offloaded).map((entry) => entry.id))]
}

function offloadedImageIds(messages) {
  return [...new Set(imageOccurrences(messages).filter((entry) => entry.offloaded).map((entry) => entry.id))]
}

function surfaceImageSeq(session, attachmentId) {
  const wanted = String(attachmentId)
  for (const seq of session.surface.nodes) {
    const event = session.eventAt(seq)
    if (!event) continue
    const message = session.deriveEventMessage(event)
    if (message && retainedImageIds([message]).includes(wanted)) return seq
  }
  throw new Error(`retained image occurrence ${wanted} is not on the current surface`)
}

function responseChunks(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 4, outputTokens: 1 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

class NativePreviewAdapter extends LlmAdapter {
  constructor(label) {
    super()
    this.label = label
    this.requests = []
  }

  providerInfo(provider) { return { id: provider, name: 'DSH preview native image fixture' } }
  providerRetryPolicy() { return undefined }
  listModels(provider) {
    return Promise.resolve([{ provider, id: 'mm', name: 'mm', inputModalities: ['text', 'image'] }])
  }
  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model, inputModalities: ['text', 'image'] })
  }
  async *stream(options) {
    this.requests.push(options)
    for (const chunk of responseChunks(`${this.label}-${this.requests.length}`)) yield chunk
  }
}

async function mount(label) {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  // Follow the official AgentLoop testkit topology: the projection registry
  // and downstream prompt/tool services must activate after SessionData.
  // The persisted provider acquires its backend at create/open, not mount.
  if (SessionDataProvider) {
    await ctx.plugin(SessionDataProvider)
    assert.ok(ctx.get('sessionData'), 'Host SessionData service must be active')
  }
  await ctx.plugin(SessionProjectionRegistry)
  assert.ok(ctx.get('sessionProjections'), 'Host projection registry must be active')
  await ctx.plugin(LocalAttachmentStore, { dshHome })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  if (typeof ToolRuntime.prototype.setRoot === 'function') {
    await ctx.plugin(await importResolved('@deepseek-ai/dsh-tool-registry-native'))
  } else if (typeof ToolRuntime.prototype.setExecutor === 'function') {
    assert.ok(nativeExecutorModule, 'alpha Host requires its official native executor package')
    await ctx.plugin(nativeExecutorModule)
  }
  await ctx.plugin(AgentRegistry)
  if (imageOffloadModule !== undefined) await ctx.plugin(imageOffloadModule)
  // Persistence must outlive AgentLoop teardown so owned write handles can
  // drain before the backend closes.
  await ctx.plugin(JsonlSessionPersistence, { root: sessionsRoot })
  await ctx.plugin(AgentLoop, {})
  assert.ok(ctx.get('agentLoop'), 'current DSH AgentLoop service must activate')
  assert.equal(typeof ctx.get('tools')?.register, 'function', 'Host tools must activate before the DVR entry')

  const adapter = new NativePreviewAdapter(label)
  ctx.llm.registerAdapter(['native-mm'], adapter)
  await plugin.apply(ctx, plugin.Config({
    routing: false,
    rewriteImages: true,
    tool: true,
    progressiveTools: false,
    autoActivateOnImage: true,
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'native-mm', models: ['mm'] }],
  }))

  assert.ok(ctx.llm.listProviders().some((row) => row.id === 'native-mm-vision'))
  const twin = await ctx.llm.resolveModelInfo('native-mm-vision', 'mm')
  assert.ok(twin.inputModalities?.includes('image'))
  return { ctx, adapter }
}

// The Host owns environment admission. Local-only DVR tool definitions
// must never interpret a remote path on the serving process. Use the actual
// registered DVR entry and Host pipeline, with a synthetic remote target;
// this is not an SSH daemon integration test.
async function assertRemoteToolRefusal(ctx, agent, attachmentId) {
  if (typeof toolsModule.EnvironmentUnsupportedError !== 'function') return
  const { ToolExecutionPipeline } = await importResolved('@deepseek-ai/dsh-tools/pipeline')
  const actual = ctx.tools.get('vision_colors', agent)
  assert.ok(actual, 'Vision-enabled Agent must expose the actual DVR color tool')
  assert.equal(actual.environment, undefined, 'workspace-capable DVR tool is local-only until remote authority is qualified')
  let executed = 0
  const derived = {
    ...actual,
    origin: actual,
    resolveEnvironment: () => ({ id: 'dvr-fixture-remote', cwd: '/srv/dvr-fixture' }),
    execute(...args) { executed++; return actual.execute(...args) },
  }
  const pipeline = new ToolExecutionPipeline(ctx, { get: name => name === derived.name ? derived : undefined })
  const prepared = await pipeline.prepare({
    agent,
    callId: llmModule.ToolCallId('dvr-remote-refusal'),
    rootCallId: llmModule.ToolCallId('dvr-remote-refusal'),
    name: derived.name,
    arguments: { image: attachmentId, top: 1 },
    signal: new AbortController().signal,
  })
  assert.equal(prepared.kind, 'final-result', 'remote local-only tool must be refused before dispatch')
  assert.equal(prepared.result.isError, true)
  assert.equal(prepared.result.error?.info?.code, 'ENVIRONMENT_UNSUPPORTED')
  assert.equal(executed, 0)
  console.log('DVR_REMOTE_LOCAL_ONLY_REFUSAL_OK')
}

async function turn(agent, content) {
  agent.followup(createUserMessage({ content, source: { kind: 'user' } }))
  // Session v2 no longer exposes the old mutable session.events array. Idle is
  // the public Agent completion boundary; callers below additionally assert the
  // exact delegated request and durable reconstructed message surface.
  await agent.whenIdle()
}

if (phase === 'before') {
  const { ctx, adapter } = await mount('before')
  const [ref] = await ctx.attachments.saveImages([
    { data: new Uint8Array(PNG), mediaType: 'image/png', name: 'preview.png' },
  ])
  assert.ok(ref?.attachmentId)

  const handle = await ctx.agents.create({
    sessionId,
    agentOptions: { provider: 'native-mm-vision', model: 'mm' },
  })
  await turn(handle.agent, [
    { type: 'text', text: 'remember this image' },
    { type: 'image', attachment: ref },
  ])
  assert.equal(adapter.requests.length, 1)
  assert.equal(adapter.requests[0].provider, 'native-mm')
  assert.ok(imageIds(adapter.requests[0].messages).includes(String(ref.attachmentId)))
  await assertRemoteToolRefusal(ctx, handle.agent, String(ref.attachmentId))

  const route = handle.agent.session.requestHeader()?.config
  assert.equal(route?.provider, 'native-mm-vision')
  assert.equal(route?.model, 'mm')

  let offloaded = false
  if (imageOffloadModule !== undefined) {
    const sourceSeq = surfaceImageSeq(handle.agent.session, ref.attachmentId)
    handle.agent.session.append('image/offload', {
      targets: [{ seq: sourceSeq, imageIndexes: [0] }],
    })
    offloaded = true

    const projected = handle.agent.session.deriveMessages()
    assert.ok(offloadedImageIds(projected).includes(String(ref.attachmentId)))
    assert.equal(retainedImageIds(projected).includes(String(ref.attachmentId)), false)

    const forkId = SessionId('dvr-preview-native-lifecycle-fork')
    let forkData
    let forkProjected
    try {
      if (splitSessionStore) {
        await ctx.sessions.flush(handle.agent.session)
        forkData = await handle.agent.session.readonlyView().fork(forkId, {
          at: handle.agent.session.seq - 1,
        })
        const forked = ctx.sessions.prepare(forkData, { mode: 'create' })
        forkProjected = forked.deriveMessages()
      } else {
        const forked = ctx.sessions.fork(handle.agent.session, undefined, forkId)
        forkProjected = forked.deriveMessages()
      }
    } finally {
      if (forkData) await forkData.close()
    }
    assert.ok(
      offloadedImageIds(forkProjected).includes(String(ref.attachmentId)),
      'fork must inherit the Host-owned image/offload projection',
    )
    assert.equal(
      retainedImageIds(forkProjected).includes(String(ref.attachmentId)),
      false,
      'fork must not resurrect an offloaded image occurrence',
    )

    await turn(handle.agent, [{ type: 'text', text: 'continue after image offload' }])
    assert.equal(adapter.requests.length, 2)
    assert.equal(
      retainedImageIds(adapter.requests[1].messages).includes(String(ref.attachmentId)),
      false,
      'live post-offload request must not resend the omitted historical image',
    )
    await ctx.sessions.flush(handle.agent.session)
  }

  await handle.dispose()
  assert.ok(await ctx.sessionPersistence.stat(sessionId), 'disposed alpha session must be durably materialized')
  await writeFile(statePath, JSON.stringify({ ref, route, offloaded }, null, 2))
  await ctx.fiber.dispose()
  console.log('DSH preview native lifecycle before: OK')
} else {
  const state = JSON.parse(await readFile(statePath, 'utf8'))
  const { ctx, adapter } = await mount('after')
  const stored = await ctx.attachments.readImage(state.ref)
  assert.ok(stored.data.byteLength > 0, 'image attachment must survive the real process restart')

  const handle = await ctx.agents.resume({
    resumeSessionId: sessionId,
    agentOptions: { provider: state.route.provider, model: state.route.model },
  })
  const restored = handle.agent.session.deriveMessages()
  if (state.offloaded === true) {
    assert.ok(
      offloadedImageIds(restored).includes(String(state.ref.attachmentId)),
      'cold resume must reconstruct the Host-owned offloaded image projection',
    )
    assert.equal(
      retainedImageIds(restored).includes(String(state.ref.attachmentId)),
      false,
      'cold resume must not resurrect an offloaded image occurrence',
    )
  } else {
    assert.ok(
      imageIds(restored).includes(String(state.ref.attachmentId)),
      'Session v2 resume must reconstruct the durable historical image block',
    )
  }

  await turn(handle.agent, [{ type: 'text', text: 'continue after restart' }])
  assert.equal(adapter.requests.length, 1)
  assert.equal(adapter.requests[0].provider, 'native-mm')
  if (state.offloaded === true) {
    assert.equal(
      retainedImageIds(adapter.requests[0].messages).includes(String(state.ref.attachmentId)),
      false,
      'first post-restart request must not resend the offloaded historical image',
    )

    // Offload is occurrence-scoped, not attachment-global: reusing the same
    // durable attachment in a new user message must remain a live image.
    await turn(handle.agent, [
      { type: 'text', text: 'inspect the same attachment again as a new occurrence' },
      { type: 'image', attachment: state.ref },
    ])
    assert.equal(adapter.requests.length, 2)
    assert.ok(
      retainedImageIds(adapter.requests[1].messages).includes(String(state.ref.attachmentId)),
      'a new image occurrence must remain retained after cold resume',
    )
  } else {
    assert.ok(
      imageIds(adapter.requests[0].messages).includes(String(state.ref.attachmentId)),
      'first post-restart delegated call must still receive the historical image block',
    )
  }
  await handle.dispose()
  await ctx.fiber.dispose()
  console.log('DSH preview native lifecycle after: OK')
}
