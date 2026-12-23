// #1000: actual Host first-prompt title producer through the public DVR
// composition. All sessions and provider responses are isolated fixtures.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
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
  'dsh-session-title': 'packages/session/session-title/src/index.ts',
  'dsh-session-title-first-prompt-llm': 'packages/session/session-title-first-prompt-llm/src/index.ts',
}
const loadHost = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sources[id])).href)
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const home = await mkdtemp(join(tmpdir(), 'dvr-session-title-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'

const native = 'deepseek-official'
const wrapper = 'deepseek-vision'
const chatModel = 'fixture-chat'
const titleModel = 'fixture-title'
const providerId = 'session-title-first-prompt-llm'
const chatMax = 384
const titleMax = 48
const origin = 'https://dvr-session-title.test.invalid'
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
  assert.equal(headers.get('x-deepseek-harness-compact'), null)
  const body = JSON.parse(init?.body ?? await input.text())
  assert.equal(Object.hasOwn(body, 'purpose'), false)
  const isTitle = typeof body.system === 'string' && body.system.startsWith('Create a concise title')
  const ledger = state.session.snapshotEvents()
  state.wire.push({
    kind: isTitle ? 'title' : 'chat', body,
    headerAtDispatch: ledger.findLast(event => event.type === 'request/header'),
    titleRequestAtDispatch: ledger.findLast(event => event.type === 'session/title-llm-request'),
  })
  const text = isTitle ? 'Fixture title result' : 'Fixture chat response'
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
const waitFor = async (observe, label) => {
  const end = Date.now() + 5000
  while (Date.now() < end) {
    const value = observe()
    if (value) return value
    await delay(15)
  }
  assert.fail('fixture timed out waiting for ' + label)
}

try {
  const [{ Context }, llm, deepseek, { default: Typert }, { default: Remote },
    { default: Sessions }, { default: Projection }, { default: System }, { default: Tools },
    NativeRegistry, { default: Agent }, { default: AgentLoop }, { default: Attachments },
    { default: TitleService }, FirstPromptLlm, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sources).map(loadHost),
    import('../lib/public-entry.js'),
  ])
  const report = []
  for (const mode of ['logged-route', 'explicit-override']) {
    const ctx = new Context()
    const sessionId = 'fixture-' + mode
    let handle
    try {
      for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
      await ctx.plugin((await loadHost('dsh-session-data-persisted')).default)
      for (const plugin of [Projection, System, Tools, NativeRegistry, Agent, AgentLoop]) await ctx.plugin(plugin)
      await ctx.plugin(Attachments, { dshHome: join(home, mode) })
      if (anchor) for (const id of ['dsh-commands', 'dsh-api-gateway'])
        await ctx.plugin((await loadHost(id)).default)

      const modelIds = [chatModel, titleModel]
      const connection = deepseek.resolveAdapterOptions({
        baseURL: origin + '/v1', defaultContextWindow: 32768, maxTokens: chatMax,
        models: modelIds.map(id => ({ id, inputModalities: ['text'] })),
      })
      const nativeAdapter = new deepseek.DeepSeekAdapter({
        options: () => connection,
        discoverModels: async (provider) => modelIds.map(id => ({ provider, id, name: id, inputModalities: ['text'] })),
        resolveAuth: async () => ({ headers: {} }),
        resolveUserId: () => 'fixture-title-user',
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
      const titleRoute = mode === 'logged-route' ? chatRoute : { provider: native, model: titleModel }
      await ctx.plugin(TitleService, { fallbackMaxWords: 5, fallbackMaxBytes: 40, maxTitleBytes: 80 })
      await ctx.plugin(FirstPromptLlm, {
        targetWords: 5, targetCjkCharacters: 10, maxInputBytes: 4096, maxOutputTokens: titleMax, timeoutMs: 5000,
        ...mode === 'explicit-override' ? titleRoute : {},
      })
      handle = await ctx.agents.create({ sessionId, agentOptions: { ...chatRoute, reasoningEffort: 'high' } })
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
      await say('Fixture first human prompt')
      const title = await waitFor(() => {
        const result = ctx.sessionTitle.get(session)
        return result?.source.kind === 'provider' ? result : undefined
      }, 'automatic Host title acceptance')
      await say('Fixture next human prompt')
      const ledger = session.snapshotEvents()
      const first = ledger.find(event => event.type === 'user/message' && event.data.source.kind === 'user')
      const titleRequests = ledger.filter(event => event.type === 'session/title-llm-request')
      assert.equal(title.title, 'Fixture title result')
      assert.deepEqual(title.messageSeqs, [first.seq])
      assert.deepEqual(title.source, { kind: 'provider', provider: providerId, model: titleRoute })
      assert.equal(titleRequests.length, 1, 'the second ordinary prompt must not start a second first-prompt title')
      assert.equal(ledger.filter(event => event.type === 'assistant/message').length, 2, 'the title is not a chat message')
      assert.deepEqual(routeOf(session.requestHeader().config), chatRoute, 'auxiliary override must not change the Agent route')
      const titleRequest = titleRequests[0]
      assert.equal(titleRequest.data.titleProvider, providerId)
      assert.deepEqual(titleRequest.data.messageSeqs, [first.seq])
      assert.deepEqual(titleRequest.data.route, titleRoute)
      assert.equal(titleRequest.data.maxTokens, titleMax)
      assert.equal(titleRequest.data.reasoningEffort, 'off')
      const [titleWire] = state.wire.filter(request => request.kind === 'title')
      const chatWire = state.wire.filter(request => request.kind === 'chat')
      assert.equal(state.wire.length, 3)
      assert.equal(chatWire.length, 2)
      assert.equal(titleWire.titleRequestAtDispatch?.seq, titleRequest.seq)
      assert.ok(titleWire.headerAtDispatch.seq < titleRequest.seq, 'the logged main route must precede title dispatch')
      assert.deepEqual(routeOf(titleWire.headerAtDispatch.data.header.config), chatRoute)
      assert.equal(titleWire.body.model, titleRoute.model)
      assert.equal(titleWire.body.max_tokens, titleMax)
      assert.deepEqual(titleWire.body.thinking, { type: 'disabled' })
      assert.equal(titleWire.body.system, titleRequest.data.system)
      assert.deepEqual(titleWire.body.messages.map(({ role, content }) => [role, content]),
        titleRequest.data.messages.map(({ role, content }) => [role, content]))
      assert.deepEqual(titleWire.body.tools ?? [], [])
      for (const { body } of chatWire) {
        assert.equal(body.model, chatModel)
        assert.equal(body.max_tokens, chatMax)
        assert.equal(body.output_config?.effort, 'high')
      }
      assert.deepEqual(state.purposes.filter(row => row.present),
        [{ model: titleRoute.model, present: true, purpose: 'session-title' }])
      assert.deepEqual(state.purposes.filter(row => !row.present),
        [{ model: chatModel, present: false, purpose: null }, { model: chatModel, present: false, purpose: null }])
      report.push({
        mode, chatRoute, titleRoute, chatCalls: chatWire.length, titleCalls: 1, titleBeforeDispatchLogged: true,
        titleCap: titleMax, titleEffort: 'off', chatCap: chatMax, chatEffort: 'high',
        nativeTitlePurpose: 'session-title', nativeChatPurpose: 'absent', conversationRouteRetained: true,
      })
    } finally {
      try { await handle?.dispose() } finally { await ctx.fiber.dispose() }
    }
  }
  assert.deepEqual(blocked, [])
  console.log(JSON.stringify({
    host: release.version, packagedHost: Boolean(anchor), sourcePin: anchor ? undefined : pin.sha,
    realTitleProducer: providerId, fixtureOnly: true, report,
  }))
} finally {
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
