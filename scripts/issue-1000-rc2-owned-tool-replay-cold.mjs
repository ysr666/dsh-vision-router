// Opt-in characterization of packaged rc.2 backend only. Run the packaged
// executable with ELECTRON_RUN_AS_NODE=1 and --expose-internals; never launch its GUI.
// All sessions, provider routes, requests and attachments are synthetic.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { DSH_PACKAGED_ANCHOR: anchor, DVR_SOURCE_ROOT: dvrRoot } = process.env
assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1')
assert.ok(process.versions.electron, 'run the packaged Electron executable in Node mode')
assert.ok(anchor && dvrRoot, 'exact packaged Host anchor and built DVR root required')
assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
const requireHost = createRequire(anchor)
const pkg = requireHost(anchor)
assert.equal(pkg.version, '0.3.0-rc.2')

const provider = 'fixture-native'
const foreignProvider = 'fixture-foreign'
const sourceModel = 'fixture-chat'
const otherModel = 'fixture-chat-other'
const sourceTwin = { provider: provider + '-vision', model: sourceModel }
const foreignTwin = { provider: foreignProvider + '-vision', model: sourceModel }
const wrongModelTwin = { provider: sourceTwin.provider, model: otherModel }
const signature = 'dvr-fixture-native-tool-signature'
const stopSignature = 'dvr-fixture-native-stop-signature'
const toolCallId = 'fixture_call_1'
const visionText = 'Fixture pixel evidence.'
const sessionId = 'dvr-cold-replay-fixture'
const routes = {
  same: [sourceTwin, '/native/v1/messages'],
  foreign: [foreignTwin, '/foreign/v1/messages'],
  'wrong-model': [wrongModelTwin, '/native/v1/messages'],
}

const stage = process.argv[2]
const expectOldSeed = process.env.DVR_COLD_FIXTURE_EXPECT_UNSTAMPED === '1'
if (stage) {
  assert.ok(stage === 'seed' || Object.hasOwn(routes, stage))
  await worker(stage)
} else {
  assert.equal(Boolean(process.env.DVR_COLD_FIXTURE_SEED_ROOT), expectOldSeed,
    'legacy control requires both the pre-fix build and the unstamped expectation flag')
  const root = await mkdtemp(join(tmpdir(), 'dvr-rc2-owned-cold-'))
  try {
    const seed = join(root, 'seed')
    await mkdir(seed)
    const reports = []
    const invoke = (name, profile, repo = dvrRoot) => {
      const child = spawnSync(process.execPath, [
        '--expose-internals', fileURLToPath(import.meta.url), name,
      ], {
        cwd: profile, timeout: 30_000, encoding: 'utf8',
        env: {
          PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: profile,
          DSH_HOME: join(profile, 'dsh'), DSH_AGENTS_HOME: join(profile, 'agents'),
          ELECTRON_RUN_AS_NODE: '1', DSH_PACKAGED_ANCHOR: anchor,
          DVR_SOURCE_ROOT: repo, DVR_COLD_FIXTURE_PROFILE: profile,
          DVR_COLD_FIXTURE_EXPECT_UNSTAMPED: expectOldSeed ? '1' : '0',
        },
      })
      assert.equal(child.error, undefined, name)
      assert.equal(child.status, 0, name + '\n' + child.stdout + child.stderr)
      reports.push(JSON.parse(child.stdout.trim()))
    }
    invoke('seed', seed, process.env.DVR_COLD_FIXTURE_SEED_ROOT ?? dvrRoot)

    const bytes = (await stat(join(seed, 'sessions', '.segments', 'sessions.sqlite'))).size
    assert.ok(bytes > 0, 'seed must have a real on-disk SQLite Session artifact')
    // SQLite binds its durable route marker to the exact database path.
    // Restore the untouched snapshot in place for each independent control.
    const pristine = join(root, 'pristine')
    const copy = { recursive: true, force: false, errorOnExist: true }
    await cp(seed, pristine, copy)
    for (const name of Object.keys(routes)) {
      await rm(seed, { recursive: true, force: true })
      await cp(pristine, seed, copy)
      invoke(name, seed)
    }
    assert.equal(new Set(reports.map(report => report.pid)).size, reports.length)
    console.log(JSON.stringify({
      hostVersion: pkg.version, electron: process.versions.electron, node: process.versions.node,
      backend: 'sqlite', backendOnly: true, separateProcesses: reports.length, persistedArtifact: true,
      expectOldSeed, reports: reports.map(({ pid, ...report }) => report), network: 'fixture-only',
    }))
  } finally {
    await rm(root, { force: true, recursive: true })
  }
}

async function worker(mode) {
  const profile = process.env.DVR_COLD_FIXTURE_PROFILE
  assert.ok(profile && profile === process.env.HOME)
  assert.equal(basename(profile), 'seed')
  assert.match(basename(dirname(profile)), /^dvr-rc2-owned-cold-/)
  assert.equal(process.env.DSH_HOME, join(profile, 'dsh'))
  const host = name => import(pathToFileURL(requireHost.resolve('@deepseek-ai/' + name)).href)
  const dvrPkg = JSON.parse(await readFile(join(dvrRoot, 'package.json'), 'utf8'))
  const origin = 'https://dvr-cold-replay.test.invalid'
  const nativePrefixes = ['/native/v1', '/foreign/v1']
  const visionPath = '/vision/v1/chat/completions'
  const requests = []
  const blocked = []
  let respond
  let handle
  let ctx
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const method = init?.method ?? input?.method ?? 'GET'
    if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest')
      return Response.json({ version: dvrPkg.version })
    if (url.origin !== origin || method !== 'POST' ||
      ![...nativePrefixes.map(prefix => prefix + '/messages'), visionPath].includes(url.pathname)) {
      blocked.push({ method, origin: url.origin, path: url.pathname })
      throw new Error('fixture forbids every non-fixture request')
    }
    const body = JSON.parse(init?.body ?? await input.text())
    requests.push({ path: url.pathname, body })
    return respond(url.pathname, body)
  }
  let report
  try {
    const [{ Context }, llm, deepseek, { default: Sessions }, { default: Projection },
      { default: SystemPrompt }, { default: Tools }, NativeRegistry, { default: AgentRegistry },
      { default: AgentLoop }, { default: Attachments }, { default: SessionData }, Persistence,
      { default: TypertRegistry }, { default: RemoteAccess }, dvr] = await Promise.all([
      host('cordis'), host('dsh-llm'), host('dsh-llm-deepseek'), host('dsh-session-store'),
      host('dsh-session-projection'), host('dsh-system-prompt'), host('dsh-tools'),
      host('dsh-tool-registry-native'), host('dsh-agent'), host('dsh-agent-loop'),
      host('dsh-attachment-local'), host('dsh-session-data-persisted'),
      host('dsh-session-persistence-sqlite'), host('dsh-typert-registry'),
      host('dsh-api-remote-access'), import(pathToFileURL(join(dvrRoot, 'lib/public-entry.js')).href),
    ])
    ctx = new Context()
    for (const plugin of [TypertRegistry, RemoteAccess, llm.default, Sessions, SessionData,
      Projection, SystemPrompt, Tools, NativeRegistry, AgentRegistry, AgentLoop]) await ctx.plugin(plugin)
    await ctx.plugin(Persistence, { root: join(profile, 'sessions'), listConcurrency: 1 })
    assert.ok(ctx.sessionPersistence, 'must mount actual packaged persistence')
    await ctx.plugin(Attachments, { dshHome: join(profile, 'dsh') })
    const nativeModels = [sourceModel, otherModel].map(id => ({
      id, inputModalities: ['text'], toolUpdate: 'in-history',
    }))
    for (const [route, prefix] of [[provider, nativePrefixes[0]], [foreignProvider, nativePrefixes[1]]]) {
      const connection = deepseek.resolveAdapterOptions({
        baseURL: origin + prefix, defaultContextWindow: 256000, maxTokens: 1024, models: nativeModels,
      })
      ctx.llm.registerAdapter([route], new deepseek.DeepSeekAdapter({
        options: () => connection, resolveAuth: async () => ({ headers: {} }),
        resolveUserId: () => 'dvr-cold-replay-fixture', resolveAttachments: () => ctx.attachments,
        prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
      }))
    }
    await ctx.plugin({
      inject: dvr.inject,
      apply(scope) {
        return dvr.apply(scope, dvr.Config({
          tool: true, progressiveTools: false, autoWrapProviders: false,
          wrappedProviders: [
            { provider, models: [sourceModel, otherModel] },
            { provider: foreignProvider, models: [sourceModel] },
          ],
          backgroundBenchmarking: 'off', freeFallback: false, downscale: false, cache: false,
          providers: [{ provider: 'vision-http', model: 'fixture-eye/eye-v1' }],
          httpProviders: [{ name: 'fixture-eye', model: 'eye-v1', baseURL: origin + '/vision/v1' }],
        }))
      },
    })
    const run = async (text, attachment) => {
      handle.agent.followup(llm.createUserMessage({
        source: { kind: 'user' }, content: [
          { type: 'text', text },
          ...attachment === undefined ? [] : [{ type: 'image', attachment }],
        ],
      }))
      await handle.agent.whenIdle()
    }

    if (mode === 'seed') {
      handle = await ctx.agents.create({ sessionId, agentOptions: sourceTwin, meta: { cwd: profile } })
      const image = await ctx.attachments.saveImage({
        data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
        mediaType: 'image/png',
      })
      respond = () => sse([
        { type: 'thinking', thinking: 'Fixture signed stop.', signature: stopSignature },
        { type: 'text', text: 'Warm-up.' },
      ])
      await run('Say hello without using tools.')
      assert.deepEqual(requests.splice(0).map(request => request.path), [routes.same[1]])
      respond = (path, body) => {
        if (path === visionPath) {
          assert.ok(blocks(body).some(block => block.type === 'image_url'))
          return Response.json({ choices: [{ message: { role: 'assistant', content: visionText }, finish_reason: 'stop' }] })
        }
        if (blocks(body).some(block => block.type === 'tool_result')) return finalReply()
        assert.ok(body.tools.some(tool => tool.name === 'vision_describe'))
        return sse([
          { type: 'thinking', thinking: 'Fixture signed tool step.', signature },
          { type: 'tool_use', id: toolCallId, name: 'vision_describe',
            input: { attachmentIds: [image.attachmentId], question: 'What does the fixture show?' } },
        ], 'tool_use')
      }
      await run('Look at the isolated fixture image.', image)
      assert.deepEqual(requests.map(request => request.path), [routes.same[1], visionPath, routes.same[1]])
      const warm = checkWire(requests.at(-1).body, expectOldSeed ? [stopSignature] : [stopSignature, signature])
      assertDurable(handle.agent, expectOldSeed)
      await ctx.sessions.flush(handle.agent.session)
      report = { mode, ...warm, stampedBeforeRestart: !expectOldSeed }
    } else {
      const [route, endpoint] = routes[mode]
      assert.ok(route && endpoint)
      handle = await ctx.agents.resume({ resumeSessionId: sessionId, agentOptions: sourceTwin })
      assert.equal(requests.length, 0, 'idle resume must not make inference requests')
      assert.deepEqual(handle.agent.model.current(), sourceTwin)
      assertDurable(handle.agent, expectOldSeed)
      if (mode !== 'same') handle.agent.model.select(route)
      assert.deepEqual(handle.agent.model.current(), route)
      respond = () => finalReply()
      await run('Continue this fixture conversation without using tools.')
      assert.deepEqual(requests.map(request => request.path), [endpoint])
      assert.equal(requests[0].body.model, route.model)
      const expectedSignatures = mode === 'same' ? (expectOldSeed ? [stopSignature] : [stopSignature, signature]) : []
      report = { mode, ...checkWire(requests[0].body, expectedSignatures), stampedAfterLoad: !expectOldSeed }
      assertDurable(handle.agent, expectOldSeed)
    }
    assert.deepEqual(blocked, [])
  } finally {
    try { await handle?.dispose() } finally {
      try { await ctx?.fiber.dispose() } finally { globalThis.fetch = originalFetch }
    }
  }
  console.log(JSON.stringify({ pid: process.pid, ...report }))
}

function blocks(body) { return body.messages.flatMap(message => message.content) }

function checkWire(body, expectedSignatures) {
  const items = blocks(body)
  const signatures = items.filter(block => block.type === 'thinking')
    .map(block => block.signature).filter(value => typeof value === 'string')
  assert.deepEqual(signatures, expectedSignatures)
  assert.deepEqual(items.filter(block => block.type === 'tool_use').map(block => block.id), [toolCallId])
  const result = items.filter(block => block.type === 'tool_result')
  assert.deepEqual(result.map(block => block.tool_use_id), [toolCallId])
  assert.ok(JSON.stringify(result[0].content).includes(visionText))
  return { signedToolReplay: signatures.includes(signature), signedStopReplay: signatures.includes(stopSignature),
    toolResultCallIdPreserved: true }
}

function assertDurable(agent, expectUnstamped) {
  const entries = agent.session.deriveMessages().filter(message => message.role === 'assistant')
  const call = entries.find(message => message.content.some(
    block => block.type === 'tool-call' && block.id === toolCallId))
  assert.ok(call, 'durable assistant tool call missing')
  assert.equal(call.source.provider, sourceTwin.provider)
  assert.equal(call.source.model, sourceTwin.model)
  const { response, blocks: replayBlocks } = call.source.replayState
  assert.equal(response.kind, 'deepseek-messages')
  assert.equal(response.version, 1)
  assert.equal(response.provider, expectUnstamped ? undefined : provider)
  assert.equal(response.model, sourceModel)
  assert.deepEqual(replayBlocks.map(block => block.type), ['reasoning', 'tool-call'])
  assert.equal(replayBlocks[0].signature, signature)
}

function sse(items, stop = 'end_turn') {
  return new Response([
    { type: 'message_start', message: { usage: { input_tokens: 15 } } },
    ...items.flatMap((content_block, index) => [
      { type: 'content_block_start', index, content_block },
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ].map(data => 'data: ' + JSON.stringify(data) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
}
function finalReply() { return sse([{ type: 'text', text: 'Fixture native continuation.' }]) }
