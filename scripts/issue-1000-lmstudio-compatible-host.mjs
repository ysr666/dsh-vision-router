// #1000: the configured LM Studio compatible formats on the real public Host
// route. Positive synthetic requests only; all inference and updates are mocked.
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
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
}
const host = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sourcePackages[id])).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-lmstudio-compat-'))
const registry = 'https://lmstudio-compat.test.invalid'
const baseURL = 'http://127.0.0.1:9/studio/v1/'
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = registry

const model = 'fixture-publisher/fixture-vision'
const route = { provider: 'vision-http', model: 'local-lmstudio/' + model }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const once = 'Fixture one-shot system'
const history = 'Fixture recorded system'
const conversation = ['Fixture earlier question', 'Fixture earlier answer', 'Fixture current picture']
const stop = ['  first stop  ', '\nsecond stop']
const backendCap = 512
const reportedInput = 23
const attempts = { connect: 0, listen: 0, otherFetch: 0 }
const requests = []
let active
const originalFetch = globalThis.fetch
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
Socket.prototype.connect = function () {
  attempts.connect++
  throw new Error('LM Studio fixture must not create a socket connection')
}
Server.prototype.listen = function () {
  attempts.listen++
  throw new Error('LM Studio fixture must not open a listening socket')
}
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === registry + '/dsh-vision-router/latest') return Response.json({ version })
  if (method !== 'POST' || url.href !== active?.endpoint) {
    attempts.otherFetch++
    throw new Error('LM Studio fixture permits only its selected in-process endpoint')
  }
  const headers = new Headers(init?.headers ?? input?.headers)
  assert.equal(headers.has('authorization') || headers.has('x-api-key'), false, 'configured local compatibility is keyless')
  requests.push({ path: url.pathname, body: JSON.parse(init?.body ?? await input.text()) })
  const text = active.capped ? 'fixture partial answer' : 'fixture complete answer'
  const output = active.capped ? backendCap : 5
  return active.protocol === 'openai'
    ? Response.json({
        choices: [{ message: { role: 'assistant', content: text }, finish_reason: active.capped ? 'length' : 'stop' }],
        usage: { prompt_tokens: reportedInput, completion_tokens: output, total_tokens: reportedInput + output },
      })
    : Response.json({
        content: [{ type: 'text', text }], stop_reason: active.capped ? 'max_tokens' : 'end_turn',
        usage: { input_tokens: reportedInput, output_tokens: output },
      })
}

const text = value => ({ type: 'text', text: value })
const blocks = message => Array.isArray(message.content) ? message.content : [text(message.content)]
const visibleText = message => blocks(message).filter(block => block.type === 'text').map(block => block.text)

try {
  const [{ Context }, llm, { default: Typert }, { default: Remote }, { default: System }, { default: Tools },
    { default: Attachments }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...Object.keys(sourcePackages).map(host),
    import('../lib/public-entry.js'),
  ])
  const report = []
  for (const explicitFormat of [undefined, 'anthropic']) {
    const protocol = explicitFormat ?? 'openai'
    const ending = protocol === 'openai' ? 'chat/completions' : 'messages'
    const endpoint = baseURL + ending
    const ctx = new Context()
    let imageReads = 0
    let credentials = 0
    class CountedAttachments extends Attachments {
      async readImage(...args) { imageReads++; return super.readImage(...args) }
    }
    try {
      for (const plugin of [Typert, Remote, llm.default]) await ctx.plugin(plugin)
      if (anchor) for (const id of ['dsh-session-store', 'dsh-session-data-persisted', 'dsh-session-projection'])
        await ctx.plugin((await host(id)).default)
      await ctx.plugin(CountedAttachments, { dshHome: join(home, protocol) })
      for (const plugin of [System, Tools]) await ctx.plugin(plugin)
      if (anchor) for (const id of ['dsh-agent', 'dsh-agent-loop', 'dsh-commands', 'dsh-api-gateway'])
        await ctx.plugin((await host(id)).default)
      ctx.provide('credentials', { resolve: async () => { credentials++; throw new Error('no credential in this fixture') } })
      await ctx.plugin({ inject: dvr.inject, apply(scope) {
        return dvr.apply(scope, dvr.Config({
          routing: false, tool: false, autoWrapProviders: false, wrappedProviders: [],
          providers: [], httpProviders: [], backgroundBenchmarking: 'off',
          localOnlyVision: true, freeFallback: false, cache: false, downscale: false,
          progressiveTools: false, desktopScreenshot: false,
          localLmStudio: {
            enabled: true, baseURL, model, maxTokens: backendCap, temperature: 0.375, top_p: 0.8,
            ...explicitFormat === undefined ? {} : { format: explicitFormat },
          },
        }))
      } })
      assert.equal(ctx.llm.listProviders().some(provider => provider.id === route.provider), true)
      assert.equal(ctx.llm.listProviders().some(provider => provider.id === 'vision-chain'), false)
      assert.deepEqual(await ctx.llm.listModels(route.provider), [], 'this direct compatibility id is not a picker entry')
      const attachment = await ctx.attachments.saveImage({ data: Buffer.from(png, 'base64'), mediaType: 'image/png' })
      const user = (...content) => llm.createUserMessage({ source: { kind: 'user' }, content })
      const messages = [
        llm.createSystemMessage(history), user(text(conversation[0])),
        llm.createAssistantMessage({ source: route, content: [text(conversation[1])] }),
        user(text(conversation[2]), { type: 'image', attachment }),
      ]
      const results = []
      for (const capped of [false, true]) {
        const controls = capped ? { maxTokens: 1024 } : { maxTokens: 17, temperature: 0, stop }
        const signal = AbortSignal.timeout(5000)
        const prepared = await ctx.llm.prepareCall({ ...route, ...controls }, signal)
        assert.deepEqual(prepared.config, { ...route, ...controls })
        const before = { imageReads, requests: requests.length }
        active = { protocol, endpoint, capped }
        const chunks = await Array.fromAsync(prepared.stream({
          ...prepared.config, messages, system: once, signal, sessionId: 'fixture-lmstudio-' + protocol,
        }))
        active = undefined
        assert.equal(imageReads, before.imageReads + 1, 'one actual original attachment read')
        assert.equal(requests.length, before.requests + 1, 'exactly one request, not a fallback or retry')
        const output = capped ? backendCap : 5
        const usage = [{ inputTokens: reportedInput, outputTokens: output,
          ...protocol === 'openai' ? { totalTokens: reportedInput + output } : {} }]
        assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
        assert.equal(chunks.at(-1)?.reason?.kind, capped ? 'max-tokens' : 'stop')
        assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
          capped ? 'fixture partial answer' : 'fixture complete answer')
        assert.deepEqual(chunks.filter(chunk => chunk.type === 'usage').map(chunk => chunk.usage), usage)
        const { path, body } = requests.at(-1)
        assert.equal(path, '/studio/v1/' + ending)
        assert.equal(body.model, model, 'the wire removes the DVR route alias, not the model namespace')
        assert.equal(body.max_tokens, capped ? backendCap : 17)
        assert.equal(body.temperature, capped ? 0.375 : 0)
        assert.equal(body.top_p, 0.8)
        let turns, pictures
        if (protocol === 'openai') {
          assert.equal(Object.hasOwn(body, 'stop_sequences') || Object.hasOwn(body, 'reasoning_effort'), false)
          assert.equal(Object.hasOwn(body, 'stop'), !capped)
          assert.deepEqual(body.stop, capped ? undefined : stop)
          assert.deepEqual(body.messages.slice(0, 2).map(message => [message.role, visibleText(message)]),
            [['system', [once]], ['system', [history]]])
          turns = body.messages.slice(2)
          pictures = turns.flatMap(blocks).filter(block => block.type === 'image_url')
          assert.deepEqual(pictures.map(block => block.image_url.url), ['data:image/png;base64,' + png])
        } else {
          assert.equal(Object.hasOwn(body, 'stop') || Object.hasOwn(body, 'thinking') || Object.hasOwn(body, 'output_config'), false)
          assert.equal(Object.hasOwn(body, 'stop_sequences'), !capped)
          assert.deepEqual(body.stop_sequences, capped ? undefined : stop)
          assert.equal(body.system, once + '\n' + history)
          turns = body.messages
          pictures = turns.flatMap(blocks).filter(block => block.type === 'image')
          assert.deepEqual(pictures.map(block => block.source), [{ type: 'base64', media_type: 'image/png', data: png }])
        }
        assert.deepEqual(turns.map(message => [message.role, visibleText(message)]),
          [['user', [conversation[0]]], ['assistant', [conversation[1]]], ['user', [conversation[2]]]])
        results.push({ maxTokens: body.max_tokens, temperature: body.temperature, finish: chunks.at(-1).reason.kind, usage })
      }
      assert.equal(credentials, 0)
      report.push({ protocol, configuration: explicitFormat ?? 'omitted', path: '/studio/v1/' + ending,
        route, model, imageReads, credentialReads: credentials, requests: results.length, results })
    } finally {
      active = undefined
      await ctx.fiber.dispose()
    }
  }
  assert.equal(requests.length, 4)
  assert.deepEqual(attempts, { connect: 0, listen: 0, otherFetch: 0 })
  console.log(JSON.stringify({
    host: hostVersion, sourcePin: anchor ? undefined : pin.sha, packagedHost: Boolean(anchor),
    attempts, fixtureOnly: true, report,
  }))
} finally {
  globalThis.fetch = originalFetch
  Socket.prototype.connect = originalConnect
  Server.prototype.listen = originalListen
  await rm(home, { recursive: true, force: true })
}
