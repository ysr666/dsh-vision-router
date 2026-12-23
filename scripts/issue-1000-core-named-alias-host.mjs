// #1000: ordinary explicit selections of two static configured HTTP names
// which share one real wire model ID. Real Host loop, in-memory provider replies.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'choose exactly one immutable Host')
if (anchor) {
  assert.match(anchor, /app\.asar\/.*\/dsh-desktop-host\/package\.json$/)
  assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'packaged Node-only mode')
}
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const requireHost = createRequire(manifest)
const { version: hostVersion } = requireHost(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const sourcePackages = {
  'dsh-llm': 'packages/llm/llm/src/index.ts',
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
}
const host = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sourcePackages[id])).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-core-named-alias-'))
const origin = 'https://dvr-core-aliases.test.invalid'
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = origin

const model = 'fixture-publisher/fixture-vision'
const callerCap = 768
const sessionId = 'fixture-core-named-alias-session'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const setup = [
  { name: 'fixture-alpha', baseURL: origin + '/alpha/v1/', model, maxTokens: 512 },
  { name: 'fixture-beta', baseURL: origin + '/beta/v1', model, maxTokens: 1024 },
]
const endpoints = ['/alpha/v1/chat/completions', '/beta/v1/chat/completions']
const replies = ['Fixture answer from the first endpoint.', 'Fixture answer from the second endpoint.']
const prompts = ['Look at this fixture image.', 'Continue the fixture at the second endpoint.', 'Continue at the first endpoint again.']
const routeAt = index => ({ provider: 'vision-http', model: setup[index].name + '/' + model })
const routeOf = ({ provider, model }) => ({ provider, model })
const attempts = { connect: 0, listen: 0, otherFetch: 0 }
const requests = []
const originalFetch = globalThis.fetch
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
Socket.prototype.connect = function () {
  attempts.connect++
  throw new Error('fixture does not open outgoing connections')
}
Server.prototype.listen = function () {
  attempts.listen++
  throw new Error('fixture does not listen on sockets')
}
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === origin + '/dsh-vision-router/latest') return Response.json({ version })
  const index = endpoints.indexOf(url.pathname)
  if (method !== 'POST' || url.origin !== origin || index < 0 || url.search !== '') {
    attempts.otherFetch++
    throw new Error('fixture only accepts its two in-process endpoints')
  }
  const headers = new Headers(init?.headers ?? input?.headers)
  assert.equal(headers.has('authorization') || headers.has('x-api-key'), false)
  requests.push({ index, path: url.pathname, body: JSON.parse(init?.body ?? await input.text()) })
  return Response.json({
    choices: [{ message: { role: 'assistant', content: replies[index] }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 7, completion_tokens: 5, total_tokens: 12 },
  })
}
const text = value => ({ type: 'text', text: value })
const blocks = message => Array.isArray(message.content) ? message.content : [text(message.content)]
let ctx, handle
try {
  const [{ Context }, llm, { default: Typert }, { default: Remote }, { default: Sessions },
    { default: Projection }, { default: System }, { default: Tools }, NativeTools, { default: Agents },
    { default: AgentLoop }, { default: Attachments }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sourcePackages).map(host),
    import('../lib/public-entry.js'),
  ])
  ctx = new Context()
  let reads = 0
  let credentialReads = 0
  class CountedAttachments extends Attachments {
    async readImage(...args) { reads++; return super.readImage(...args) }
  }
  for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
  await ctx.plugin((await host('dsh-session-data-persisted')).default)
  for (const plugin of [Projection, System, Tools, NativeTools, Agents, AgentLoop]) await ctx.plugin(plugin)
  await ctx.plugin(CountedAttachments, { dshHome: home })
  if (anchor) for (const id of ['dsh-commands', 'dsh-api-gateway'])
    await ctx.plugin((await host(id)).default)
  ctx.provide('credentials', { resolve: async () => { credentialReads++; throw new Error('fixture is keyless') } })
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: false, tool: false, autoWrapProviders: false, wrappedProviders: [],
      providers: [], httpProviders: setup, backgroundBenchmarking: 'off', freeFallback: false,
      cache: false, progressiveTools: false, downscale: false, desktopScreenshot: false,
    }))
  } })
  assert.equal(ctx.llm.listProviders().some(provider => provider.id === 'vision-chain'), false)
  assert.deepEqual(await ctx.llm.listModels('vision-http'), [], 'configured direct ids are not picker results')
  for (const index of [0, 1]) {
    const route = routeAt(index)
    const info = await ctx.llm.resolveModelInfo(route.provider, route.model)
    assert.deepEqual({ provider: info.provider, model: info.id }, route)
    assert.deepEqual(info.inputModalities, ['text', 'image'])
  }
  const attachment = await ctx.attachments.saveImage({ data: Buffer.from(png, 'base64'), mediaType: 'image/png' })
  handle = await ctx.agents.create({ sessionId, agentOptions: { ...routeAt(0), maxTokens: callerCap } })
  const { agent } = handle
  const { session } = agent
  assert.equal(session.id, sessionId)
  const savedAssistant = () => session.snapshotEvents().filter(event => event.type === 'assistant/message')
  let previousRound = undefined
  const report = []
  for (const [turn, index] of [0, 1, 0].entries()) {
    const route = routeAt(index)
    if (turn > 0) {
      const header = structuredClone(session.requestHeader())
      const oldRequests = requests.length
      agent.model.select(route)
      await agent.whenIdle()
      assert.equal(requests.length, oldRequests, 'selecting an existing alias does not execute it')
      assert.deepEqual(session.requestHeader(), header, 'ordinary selection does not rewrite the last request')
      assert.deepEqual(agent.model.current(), route)
    }
    const before = reads
    const input = [text(prompts[turn]), ...turn === 0 ? [{ type: 'image', attachment }] : []]
    agent.followup(llm.createUserMessage({ source: { kind: 'user' }, content: input }))
    await agent.whenIdle()
    assert.equal(session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason.kind, 'completed')
    assert.equal(requests.length, turn + 1, 'one wire dispatch per normal user turn')
    assert.equal(reads, before + 1, 'each turn reads the retained fixture attachment once')
    const header = session.requestHeader().config
    assert.deepEqual(routeOf(header), route)
    assert.equal(header.maxTokens, callerCap)
    const { body, path } = requests.at(-1)
    assert.equal(path, endpoints[index])
    assert.equal(body.model, model)
    assert.equal(body.max_tokens, Math.min(callerCap, setup[index].maxTokens))
    assert.deepEqual(body.messages.flatMap(blocks).filter(block => block.type === 'image_url').map(block => block.image_url.url),
      ['data:image/png;base64,' + png])
    const priorTexts = body.messages.filter(message => message.role === 'assistant')
      .flatMap(blocks).filter(block => block.type === 'text').map(block => block.text)
    assert.deepEqual(priorTexts, [replies[0], replies[1]].slice(0, turn))
    assert.ok(body.messages.filter(message => message.role === 'user').flatMap(blocks)
      .some(block => block.type === 'text' && block.text === prompts[turn]))
    const all = savedAssistant()
    assert.equal(all.length, turn + 1)
    if (previousRound !== undefined) assert.deepEqual(all.slice(0, -1), previousRound)
    previousRound = structuredClone(all)
    const latest = all.at(-1).data
    assert.deepEqual(routeOf(latest.message.source), route)
    assert.deepEqual(latest.message.content, [text(replies[index])])
    assert.deepEqual(latest.usage, { inputTokens: 7, outputTokens: 5, totalTokens: 12 })
    report.push({ route, path, model: body.model, callerCap, wireCap: body.max_tokens, assistantHistory: priorTexts.length })
  }
  assert.deepEqual(session.snapshotEvents().filter(event => event.type === 'model/selection').map(event => event.data),
    [routeAt(1), routeAt(0)])
  assert.equal(credentialReads, 0)
  await handle.dispose()
  handle = undefined
  await ctx.fiber.dispose()
  ctx = undefined
  assert.deepEqual(attempts, { connect: 0, listen: 0, otherFetch: 0 })
  console.log(JSON.stringify({
    host: hostVersion, sourcePin: anchor ? undefined : pin.sha, packagedHost: Boolean(anchor),
    fixtureOnly: true, attempts, credentialReads, retainedImageReads: reads, report,
  }))
} finally {
  try {
    try { await handle?.dispose() } finally { await ctx?.fiber.dispose() }
  } finally {
    globalThis.fetch = originalFetch
    Socket.prototype.connect = originalConnect
    Server.prototype.listen = originalListen
    await rm(home, { recursive: true, force: true })
  }
}
