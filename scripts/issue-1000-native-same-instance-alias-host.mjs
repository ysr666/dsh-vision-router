// Public Host ownership control, not heterogeneous Chain or a DVR twin.
// Two owner-created routes use one real native Messages adapter and one
// fixed in-process connection. No sockets, personal profile, or GUI.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'choose pinned source or an exact packaged backend')
assert.ok(!anchor || process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1',
  'only packaged Node mode')
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const req = createRequire(manifest)
const { version: hostVersion } = req(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const host = (name, path) => import(pathToFileURL(anchor
  ? req.resolve('@deepseek-ai/' + name)
  : join(resolve(source), path)).href)
const home = await mkdtemp(join(tmpdir(), 'dvr-one-native-owner-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://fixture.invalid'
const { version: dvrVersion } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const model = 'fixture-chat'
const original = { provider: 'fixture-owner-first', model }
const alias = { provider: 'fixture-owner-second', model }
const routes = [original.provider, alias.provider]
const origin = 'https://fixture.invalid'
const endpoint = origin + '/single-native/v1/messages'
const echoTool = 'fixture_echo'
const callId = 'fixture_echo_ordinary_call'
const toolMark = 'fixture-native-tool-mark'
const stopMark = 'fixture-native-stop-mark'
const resultText = 'echo: blue'
const finalText = 'Echo complete.'
const aliasText = 'The previous echo is complete.'
const attempts = { connect: 0, listen: 0, otherFetch: 0 }
const requests = []
let updateReads = 0
let runs = 0
let ctx, handle
const originalFetch = globalThis.fetch
const savedConnect = Socket.prototype.connect
const savedListen = Server.prototype.listen
Socket.prototype.connect = function () {
  attempts.connect++
  throw new Error('native alias fixture never connects over a socket')
}
Server.prototype.listen = function () {
  attempts.listen++
  throw new Error('native alias fixture never starts a socket server')
}
const messagesSse = (blocks, reason = 'end_turn') => new Response([
  { type: 'message_start', message: { usage: { input_tokens: 8 } } },
  ...blocks.flatMap((content_block, index) => [
    { type: 'content_block_start', index, content_block },
    { type: 'content_block_stop', index },
  ]),
  { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 4 } },
  { type: 'message_stop' },
].map(value => 'data: ' + JSON.stringify(value) + '\n\n').join(''),
{ headers: { 'content-type': 'text/event-stream' } })
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  if (method === 'GET' && url === origin + '/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrVersion })
  }
  if (method !== 'POST' || url !== endpoint) {
    attempts.otherFetch++
    throw new Error('native alias fixture requires only the single in-process Messages wire')
  }
  const body = JSON.parse(init?.body ?? await input.text())
  requests.push(body)
  if (requests.length === 1) return messagesSse([
    { type: 'thinking', thinking: 'One ordinary echo.', signature: toolMark },
    { type: 'tool_use', id: callId, name: echoTool, input: { phrase: 'blue' } },
  ], 'tool_use')
  if (requests.length === 2) return messagesSse([
    { type: 'thinking', thinking: 'The echo has finished.', signature: stopMark },
    { type: 'text', text: finalText },
  ])
  assert.equal(requests.length, 3, 'only the two original steps and next explicit alias step')
  return messagesSse([{ type: 'text', text: aliasText }])
}
try {
  const [{ Context }, llm, deepseek, { default: Sessions }, { default: Projection },
    { default: System }, Tools, NativeTools, { default: Agents }, { default: AgentLoop },
    { default: Attachments }, { default: Typert }, { default: Remote }, dvr] = await Promise.all([
    import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href),
    host('dsh-llm', 'packages/llm/llm/src/index.ts'),
    host('dsh-llm-deepseek', 'packages/llm/llm-deepseek/src/index.ts'),
    host('dsh-session-store', 'packages/core/session-store/src/index.ts'),
    host('dsh-session-projection', 'packages/session/session-projection/src/index.ts'),
    host('dsh-system-prompt', 'packages/core/system-prompt/src/index.ts'),
    host('dsh-tools', 'packages/core/tools/src/index.ts'),
    host('dsh-tool-registry-native', 'packages/core/tool-registry-native/src/index.ts'),
    host('dsh-agent', 'packages/core/agent/src/index.ts'),
    host('dsh-agent-loop', 'packages/core/agent-loop/src/index.ts'),
    host('dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts'),
    host('dsh-typert-registry', 'packages/typert/registry/src/index.ts'),
    host('dsh-api-remote-access', 'packages/api/remote-access/src/index.ts'),
    import('../lib/public-entry.js'),
  ])
  ctx = new Context()
  for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
  await ctx.plugin((await host('dsh-session-data-persisted', 'packages/session/session-data-persisted/src/index.ts')).default)
  for (const plugin of [Projection, System, Tools.default, NativeTools, Agents, AgentLoop]) await ctx.plugin(plugin)
  await ctx.plugin(Attachments, { dshHome: process.env.DSH_HOME })
  const connection = Object.freeze(deepseek.resolveAdapterOptions({
    baseURL: origin + '/single-native/v1', defaultContextWindow: 32768, maxTokens: 512,
    models: [{ id: model, inputModalities: ['text'], toolUpdate: 'in-history' }],
  }))
  const adapter = new deepseek.DeepSeekAdapter({
    options: () => connection,
    discoverModels: async provider => [{ provider, id: model, name: 'Same native owner', inputModalities: ['text'] }],
    resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'single-owner-fixture',
    resolveAttachments: () => ctx.attachments,
    prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
  })
  // Exactly the documented one-owner, multi-route public registration.
  ctx.llm.registerAdapter(routes, adapter)
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: false, tool: false, autoWrapProviders: false, wrappedProviders: [],
      backgroundBenchmarking: 'off', freeFallback: false, providers: [], httpProviders: [],
    }))
  } })
  assert.ok(!ctx.llm.listProviders().some(row => row.id === 'vision-chain'))
  for (const route of [original, alias]) {
    assert.deepEqual((await ctx.llm.listModels(route.provider)).map(({ provider, id }) =>
      ({ provider, model: id })), [route])
    const { provider, model: modelId } = await ctx.llm.resolveCallConfig(route)
    assert.deepEqual({ provider, model: modelId }, route)
  }
  ctx.tools.register(Tools.defineTool({
    name: echoTool, description: 'Echo a harmless test phrase.',
    parameters: { phrase: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async ({ phrase }) => {
      runs++
      assert.equal(phrase, 'blue')
      return 'echo: ' + phrase
    },
  }))
  const captured = []
  ctx.on('llm/stream', (options, next) => {
    assert.ok(routes.includes(options.provider), 'no other execution lane runs')
    captured.push({ provider: options.provider, model: options.model, sessionId: options.sessionId })
    return next()
  })
  handle = await ctx.agents.create({
    sessionId: 'single-native-owner-fixture', agentOptions: original, meta: { cwd: home },
  })
  const { agent } = handle
  const send = async text => {
    agent.followup(llm.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] }))
    await agent.whenIdle()
  }
  const assistant = () => agent.session.deriveMessages().filter(item => item.role === 'assistant')
  const routeOf = value => ({ provider: value?.provider, model: value?.model })
  await send('Use the ordinary echo tool on the word blue, then finish.')
  assert.equal(runs, 1)
  assert.equal(requests.length, 2)
  assert.ok(requests[0].tools.some(tool => tool.name === echoTool))
  assert.deepEqual(routeOf(agent.session.requestHeader().config), original)
  const before = structuredClone(assistant())
  assert.equal(before.length, 2)
  assert.deepEqual(before.map(message => routeOf(message.source)), [original, original])

  // Normal user choice before the next ordinary input; no Remote default save.
  agent.model.select(alias)
  assert.deepEqual(routeOf(agent.model.current()), alias)
  assert.deepEqual(routeOf(agent.session.requestHeader().config), original)
  assert.equal(requests.length, 2, 'selection itself dispatches nothing')
  await send('Acknowledge the completed echo without running another tool.')
  assert.equal(runs, 1)
  assert.equal(requests.length, 3)
  assert.deepEqual(captured.map(routeOf), [original, original, alias])
  assert.equal(new Set(captured.map(item => item.sessionId)).size, 1)
  assert.ok(captured.every(item => item.sessionId === agent.session.id))
  assert.deepEqual(routeOf(agent.session.requestHeader().config), alias)
  const after = assistant()
  assert.equal(after.length, 3)
  assert.ok(isDeepStrictEqual(after.slice(0, 2), before), 'previous native records were not rewritten')
  assert.deepEqual(routeOf(after[2].source), alias)
  assert.deepEqual(after[2].content, [{ type: 'text', text: aliasText }])

  const blocks = request => request.messages.flatMap(message => message.content)
  const matchMarks = (request, marks) => assert.ok(isDeepStrictEqual(
    blocks(request).filter(block => block.type === 'thinking').map(block => block.signature), marks),
  'native parser output survived the subsequent actual wire projection')
  matchMarks(requests[1], [toolMark])
  matchMarks(requests[2], [toolMark, stopMark])
  for (const request of requests.slice(1)) {
    assert.equal(request.model, model)
    const toolUse = blocks(request).filter(block => block.type === 'tool_use')
    const toolResult = blocks(request).filter(block => block.type === 'tool_result')
    assert.deepEqual(toolUse.map(block => block.id), [callId])
    assert.deepEqual(toolResult.map(block => block.tool_use_id), [callId])
    assert.ok(JSON.stringify(toolResult[0].content).includes(resultText))
  }
  assert.deepEqual(attempts, { connect: 0, listen: 0, otherFetch: 0 })
  console.log(JSON.stringify({
    hostVersion, ...(anchor ? {} : { pin: pin.sha }), packagedHost: Boolean(anchor),
    sameOwnerOneInstance: true, sameModelAndConnection: true, configuredLegacyRouting: false,
    admittedRoutes: [original, original, alias], actualMessagesRequests: requests.length,
    scopedToolRuns: runs, sameCallResultRetained: true, toolAndStopNativeMarkersReplayed: true,
    previousAttributionUnchanged: true, newAttribution: routeOf(after[2].source),
    disclosure: 'synthetic ordinary warm continuation only', attempts, inProcessUpdateReads: updateReads,
  }))
} finally {
  try {
    if (handle) await handle.dispose()
    if (ctx) await ctx.fiber.dispose()
  } finally {
    globalThis.fetch = originalFetch
    Socket.prototype.connect = savedConnect
    Server.prototype.listen = savedListen
    await rm(home, { recursive: true, force: true })
  }
}
