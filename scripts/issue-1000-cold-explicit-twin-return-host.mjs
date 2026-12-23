// Source-Host characterization; all routes, data and responses are synthetic.
// Run from the reviewed Host workspace with its normal tsx loader.
import assert from 'node:assert/strict'
import { sessionComposition, mountSessionComposition, nativeToolComposition } from './dsh-test-host-composition.mjs'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'exact reviewed Host source required')
const source = resolve(process.env.DSH_SOURCE_ROOT)
const pin = readCurrentHostPin()
const hostCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim()
assert.equal(hostCommit, pin.sha, 'must execute the immutable current Host checkout')
const manifest = join(source, 'packages/llm/llm/package.json')
const requireHost = createRequire(manifest)
assert.equal(requireHost(manifest).version, pin.version)
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const stages = ['seed', 'source-absent', 'source-returned']
const stage = process.argv[2]
const nativeRoute = { provider: 'fixture-c3-native', model: 'fixture-c3-model' }
const twinRoute = { ...nativeRoute, provider: nativeRoute.provider + '-vision' }
const alternate = 'fixture-c3-alternate'
const origin = 'https://dvr-c3-cold.test.invalid'
const marker = 'DVR_C3_SEED_REPLY'

if (stage === undefined) {
  const root = await mkdtemp(join(tmpdir(), 'dvr-c3-cold-'))
  try {
    const profile = await realpath(root)
    const temp = join(profile, 'tmp')
    await mkdir(temp)
    const reports = []
    for (const name of stages) {
      // Same durable profile across all stages, separate stock Host processes.
      const child = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), name], {
        cwd: profile, timeout: 30_000, encoding: 'utf8', maxBuffer: 128 * 1024,
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: profile, TMPDIR: temp,
          DSH_SOURCE_ROOT: source, DSH_HOME: join(profile, 'dsh'), DSH_AGENTS_HOME: join(profile, 'agents'),
          TSX_TSCONFIG_PATH: process.env.TSX_TSCONFIG_PATH ?? join(source, 'tsconfig.json') },
      })
      assert.equal(child.error, undefined, name)
      assert.equal(child.status, 0, name + '\n' + child.stdout + child.stderr)
      const report = JSON.parse(child.stdout.trim())
      assert.equal(report.stage, name, "cold subprocess must report its exact stage")
      reports.push(report)
      const persistence = join(profile, 'sessions')
      const sessionFiles = (await readdir(persistence, { recursive: true })).filter(file => file.endsWith('.jsonl'))
      assert.equal(sessionFiles.length, 1, 'one real persisted fixture Session')
      assert.ok((await stat(join(persistence, sessionFiles[0]))).size > 0)
    }
    assert.equal(new Set(reports.map(report => report.pid)).size, 3)
    assert.deepEqual(reports.map(report => report.requests), [1, 0, 1])
    assert.ok(reports.every(report => report.route.provider === twinRoute.provider && report.route.model === twinRoute.model))
    console.log(JSON.stringify({ sourcePin: pin.sha, hostVersion: pin.version, backend: 'jsonl',
      distinctProcesses: true, samePersistedProfile: true, fixtureOnly: true,
      stages: reports.map(({ pid, ...report }) => report) }))
  } finally { await rm(root, { recursive: true, force: true }) }
} else {
  assert.ok(stages.includes(stage))
  const profile = process.cwd()
  assert.equal(profile, process.env.HOME)
  assert.match(basename(profile), /^dvr-c3-cold-/)
  assert.equal(process.env.DSH_HOME, join(profile, 'dsh'))
  const host = file => import(pathToFileURL(join(source, file, 'src/index.ts')).href)
  const requests = [], blocked = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const method = init?.method ?? input?.method ?? 'GET'
    if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') return Response.json({ version })
    if (method !== 'POST' || url.origin !== origin || !['/original/v1/messages', '/alternate/v1/messages'].includes(url.pathname)) {
      blocked.push({ method, path: url.pathname })
      throw new Error('unexpected transport; fixture forbids external network')
    }
    const body = JSON.parse(init?.body ?? await input.text())
    requests.push({ path: url.pathname, model: body.model, sawHistory: JSON.stringify(body.messages).includes(marker) })
    const text = stage === 'seed' ? marker : 'DVR_C3_RESTORED_REPLY'
    return new Response([
      { type: 'message_start', message: { usage: { input_tokens: 10 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ].map(data => 'data: ' + JSON.stringify(data) + '\n\n').join(''),
    { headers: { 'content-type': 'text/event-stream' } })
  }
  let ctx, handle
  try {
    const [{ Context }, llm, deepseek, { default: Typert }, { default: Remote },
      sessionModule, Persistence, { default: Projection }, { default: System },
      { default: Tools }, { default: Agent },
      { default: AgentLoop }, { default: Attachments }, dvr] = await Promise.all([
      import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
      host('packages/llm/llm'), host('packages/llm/llm-deepseek'),
      host('packages/typert/registry'), host('packages/api/remote-access'),
      host('packages/core/session'), host('packages/session/session-persistence-jsonl'),
      host('packages/session/session-projection'), host('packages/core/system-prompt'),
      host('packages/core/tools'), host('packages/core/agent'),
      host('packages/core/agent-loop'), host('packages/attachment/attachment-local'), import('../lib/public-entry.js'),
    ])
    const loadFixtureHost = (_name, path) => import(pathToFileURL(join(source, path)).href)
    const sessionServices = await sessionComposition(loadFixtureHost, sessionModule)
    const NativeTools = await nativeToolComposition(loadFixtureHost, Tools)
    ctx = new Context()
    for (const plug of [Typert, Remote, llm.default]) await ctx.plugin(plug)
    await mountSessionComposition(ctx, sessionServices)
    await ctx.plugin(Persistence, { root: join(profile, 'sessions'), listConcurrency: 1, compression: 'none' })
    assert.ok(ctx.sessionPersistence, 'must use real Host Session persistence')
    for (const plug of [Projection, System, Tools, NativeTools, Agent, AgentLoop]) await ctx.plugin(plug)
    await ctx.plugin(Attachments, { dshHome: process.env.DSH_HOME })
    const register = (provider, prefix) => {
      const connection = deepseek.resolveAdapterOptions({ baseURL: origin + prefix,
        defaultContextWindow: 4096, maxTokens: 256,
        models: [{ id: nativeRoute.model, inputModalities: ['text'] }] })
      ctx.llm.registerAdapter([provider], new deepseek.DeepSeekAdapter({
        options: () => connection, resolveAuth: async () => ({ headers: {} }),
        resolveUserId: () => 'dvr-c3-synthetic-fixture', resolveAttachments: () => ctx.attachments,
        prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
      }))
    }
    register(alternate, '/alternate/v1')
    if (stage !== 'source-absent') register(nativeRoute.provider, '/original/v1')
    await ctx.plugin({ inject: dvr.inject, apply(scope) {
      return dvr.apply(scope, dvr.Config({ routing: false, tool: false, autoWrapProviders: false,
        wrappedProviders: [{ provider: nativeRoute.provider, models: [nativeRoute.model] }],
        backgroundBenchmarking: 'off', freeFallback: false, cache: false, downscale: false }))
    } })
    const twin = ctx.llm.registration(twinRoute.provider).adapter
    if (stage === 'source-absent') {
      assert.throws(() => ctx.llm.registration(nativeRoute.provider))
      assert.deepEqual(await twin.listModels(twinRoute.provider), [], 'dormant must not invent picker metadata')
      await assert.rejects(() => twin.resolveModel(twinRoute.provider, twinRoute.model), { code: 'NO_ADAPTER' })
    } else {
      const model = await twin.resolveModel(twinRoute.provider, twinRoute.model)
      assert.equal(model.id, twinRoute.model)
      assert.equal(model.provider, twinRoute.provider)
    }

    const sessionId = 'dvr-c3-cold-fixture'
    handle = stage === 'seed' ? await ctx.agents.create({
      sessionId, agentOptions: twinRoute, meta: { cwd: profile },
    }) : await ctx.agents.resume({ resumeSessionId: sessionId })
    await handle.agent.whenIdle()
    const session = handle.agent.session
    const routeOf = value => ({ provider: value?.provider, model: value?.model })
    const markerEntry = () => session.deriveMessages().find(item => item.role === 'assistant' &&
      item.content.some(block => block.type === 'text' && block.text === marker))
    assert.deepEqual(routeOf(handle.agent.model.current()), twinRoute)
    assert.equal(requests.length, 0, 'idle restore cannot send inference')
    if (stage !== 'seed') {
      assert.deepEqual(routeOf(session.requestHeader().config), twinRoute)
      assert.deepEqual(routeOf(markerEntry()?.source), twinRoute)
    }
    const beforeEvents = session.snapshotEvents().length
    handle.agent.followup(llm.createUserMessage({ source: { kind: 'user' },
      content: [{ type: 'text', text: 'C3 fixture ' + stage }] }))
    await handle.agent.whenIdle()
    const appended = session.snapshotEvents().slice(beforeEvents)
    const end = appended.findLast(event => event.type === 'turn/end')?.data?.reason
    assert.equal(end?.kind, stage === 'source-absent' ? 'error' : 'completed', JSON.stringify(end))
    assert.deepEqual(routeOf(handle.agent.model.current()), twinRoute)
    assert.deepEqual(routeOf(session.requestHeader().config), twinRoute)
    assert.deepEqual(routeOf(markerEntry()?.source), twinRoute)
    assert.deepEqual(blocked, [])
    if (stage === 'source-absent') {
      assert.deepEqual(requests, [], 'no fallback request is allowed while original source is absent')
      assert.equal(appended.filter(event => event.type === 'assistant/message').length, 0)
      assert.match(end.error?.message ?? '', /fixture-c3-native|NO_ADAPTER|adapter/i)
    } else {
      assert.deepEqual(requests, [{ path: '/original/v1/messages', model: nativeRoute.model,
        sawHistory: stage === 'source-returned' }])
      assert.equal(appended.filter(event => event.type === 'assistant/message').length, 1)
    }
    await ctx.sessions.flush(session)
    console.log(JSON.stringify({ pid: process.pid, stage, route: twinRoute,
      requests: requests.length, result: end.kind, originalOwnerHistoryRetained: true }))
  } finally {
    try { await handle?.dispose() } finally {
      try { await ctx?.fiber.dispose() } finally { globalThis.fetch = originalFetch }
    }
  }
}
