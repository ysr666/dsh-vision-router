// #1000: real Host prepareCall + DVR public entry, synthetic Ollama on an ephemeral loopback port.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'set exactly one Host source path or packaged anchor')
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
  'dsh-typert-registry': 'packages/typert/registry/src/index.ts',
  'dsh-api-remote-access': 'packages/api/remote-access/src/index.ts',
  'dsh-system-prompt': 'packages/core/system-prompt/src/index.ts',
  'dsh-tools': 'packages/core/tools/src/index.ts',
  'dsh-attachment-local': 'packages/attachment/attachment-local/src/index.ts',
}
const loadHost = id => import(pathToFileURL(anchor ? requireHost.resolve('@deepseek-ai/' + id)
  : join(resolve(source), sources[id])).href)
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const home = await mkdtemp(join(tmpdir(), 'dvr-ollama-host-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'
const model = 'fixture-vision:fixture'
const route = { provider: 'vision-http', model: 'local-ollama/' + model }
const chain = { provider: 'vision-chain', model: route.provider + '/' + route.model }
const foreignModel = 'fixture-non-ollama'
const foreign = { provider: 'vision-http', model: 'local-ollama/' + foreignModel }
// Deliberately use the same model string as the actual configured Ollama
// row. A Host adapter with a different provider can forward its exact frame.
const forwarding = { provider: 'fixture-native-forwarder', model: route.model }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const modes = ['openai', 'anthropic']
const runtime = new Map(modes.map(format => [format, { loaded: false, requests: [] }]))
const denied = []
const badRequests = []
const realFetch = globalThis.fetch
const server = createServer(async (req, res) => {
  try {
    const [, format, endpoint] = /^\/(openai|anthropic)(\/.*)$/.exec(req.url) ?? []
    const state = runtime.get(format)
    assert.ok(state)
    assert.equal(req.headers.authorization, undefined)
    assert.equal(req.headers['x-api-key'], undefined)
    const parts = []
    let bytes = 0
    for await (const part of req) {
      bytes += part.length
      assert.ok(bytes <= 65536, 'synthetic request must remain bounded')
      parts.push(part)
    }
    const body = bytes === 0 ? undefined : JSON.parse(Buffer.concat(parts).toString('utf8'))
    const send = value => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (endpoint === '/api/ps') {
      assert.equal(req.method, 'GET')
      assert.equal(body, undefined)
      state.requests.push({ operation: 'probe' })
      send({ models: state.loaded ? [{ name: model, model }] : [] })
      return
    }
    if (endpoint === '/api/generate') {
      assert.equal(req.method, 'POST')
      assert.deepEqual(body, { model, prompt: '', stream: false, keep_alive: '30m' })
      const warm = state.loaded
      state.requests.push({ operation: warm ? 'renew' : 'preload' })
      state.loaded = true
      if (warm && state.holdRenewal) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.flushHeaders()
        state.releaseRenewal = () => res.end(JSON.stringify({ done: true, response: '' }))
      } else send({ done: true, response: '' })
      return
    }
    assert.equal(req.method, 'POST')
    if (endpoint === '/foreign/v1/chat/completions') {
      assert.equal(body.model, foreignModel)
      state.requests.push({ operation: 'foreign' })
      send({ choices: [{ message: { content: 'foreign visible answer' }, finish_reason: 'stop' }] })
      return
    }
    assert.equal(endpoint, format === 'openai' ? '/v1/chat/completions' : '/v1/messages')
    assert.equal(body.model, model)
    assert.ok(state.loaded, 'observe startup preload before the explicitly scheduled compatibility call')
    state.requests.push({ operation: 'compatibility', endpoint, body })
    const input = JSON.stringify(body)
    const truncated = input.includes('fixture partial answer')
    const text = input.includes('fixture empty answer') ? '' : truncated ? 'visible partial' : 'visible answer'
    if (input.includes('fixture failed answer')) {
      res.writeHead(503, { 'content-type': 'application/json' })
      res.end('{"error":"fixture provider failure"}')
      return
    }
    if (format === 'anthropic') {
      assert.equal(req.headers['anthropic-version'], '2023-06-01')
      send({ content: [{ type: 'text', text }], stop_reason: truncated ? 'max_tokens' : 'end_turn',
        usage: { input_tokens: 23, output_tokens: 5 } })
    } else {
      send({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: text === '' ? undefined : truncated ? 'length' : 'stop' }],
        usage: { prompt_tokens: 23, completion_tokens: 5, total_tokens: 28 } })
    }
  } catch (error) {
    badRequests.push(error.message)
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end('{}')
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest')
    return Promise.resolve(Response.json({ version }))
  if (url.origin === origin) return realFetch(input, init)
  denied.push(url.origin)
  throw new Error('fixture forbids non-loopback HTTP')
}

const waitFor = async (test, label, ms = 5000) => {
  const deadline = Date.now() + ms
  while (!test() && Date.now() < deadline) await delay(20)
  assert.ok(test(), label)
}
const systemOnce = 'fixture one-shot system'
const systemHistory = 'fixture system history'
const stop = ['fixture ending one', 'fixture ending two']
const text = value => ({ type: 'text', text: value })
const toolSchema = { name: 'fixture_action', description: 'Never executed', parameters: { type: 'object', properties: {} } }

try {
  const [{ Context }, llm, { default: Typert }, { default: Remote }, { default: System }, { default: Tools },
    { default: AttachmentLocal }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    ...['dsh-llm', 'dsh-typert-registry', 'dsh-api-remote-access', 'dsh-system-prompt', 'dsh-tools',
      'dsh-attachment-local'].map(loadHost),
    import('../lib/public-entry.js'),
  ])
  const report = []
  for (const format of modes) {
    const state = runtime.get(format)
    const ctx = new Context()
    let reads = 0
    let credentialReads = 0
    class CountedAttachments extends AttachmentLocal {
      async readImage(...args) { reads++; return super.readImage(...args) }
    }
    try {
      for (const plugin of [Typert, Remote, llm.default]) await ctx.plugin(plugin)
      if (anchor) for (const id of ['dsh-session-store', 'dsh-session-data-persisted', 'dsh-session-projection'])
        await ctx.plugin((await loadHost(id)).default)
      await ctx.plugin(CountedAttachments, { dshHome: join(home, format) })
      for (const plugin of [System, Tools]) await ctx.plugin(plugin)
      let forwardedStops = 0
      ctx.llm.registerAdapter([forwarding.provider], new class extends llm.LlmAdapter {
        providerInfo(id) { return { id, name: 'Synthetic forwarding adapter' } }
        async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } }
        async *stream(options) {
          if (!JSON.stringify(options.messages).includes('fixture foreign forwarding')) {
            yield { type: 'finish', reason: { kind: 'error', failure: { code: 'UNSUPPORTED_OPTION', message: 'fixture not forwarding' } } }
            return
          }
          for await (const chunk of ctx.llm.stream({ ...options, ...route })) {
            if (chunk.type === 'finish' && chunk.reason.kind === 'stop') forwardedStops++
            yield chunk
            if (chunk.type === 'finish') return
          }
        }
      })
      if (anchor) for (const id of ['dsh-agent', 'dsh-agent-loop', 'dsh-commands', 'dsh-api-gateway'])
        await ctx.plugin((await loadHost(id)).default)
      ctx.provide('credentials', { resolve: async () => { credentialReads++; throw new Error('fixture has no credentials') } })
      await ctx.plugin({ inject: dvr.inject, apply(scope) {
        return dvr.apply(scope, dvr.Config({
          localOllama: { enabled: true, baseURL: origin + '/' + format + '/v1/', model, format,
            maxTokens: 512, temperature: 0.375, top_p: 0.8 },
          tool: false, routing: true, reverseRouting: false, autoWrapProviders: false,
          providers: [forwarding, foreign],
          httpProviders: [{ name: 'local-ollama', model: foreignModel, baseURL: origin + '/' + format + '/foreign/v1' }],
          wrappedProviders: [], backgroundBenchmarking: 'off', freeFallback: false,
          cache: false, progressiveTools: false, downscale: false, desktopScreenshot: false,
        }))
      } })
      await waitFor(() => state.requests.some(row => row.operation === 'preload'), format + ' startup preload')
      assert.deepEqual(state.requests.map(row => row.operation), ['probe', 'preload'])
      assert.ok(ctx.llm.listProviders().some(row => row.id === route.provider))
      assert.deepEqual(await ctx.llm.listModels(route.provider), [], 'direct compatibility identity is not a picker catalog')
      await assert.rejects(ctx.llm.prepareCall({ ...route, reasoningEffort: 'low' }),
        { code: 'UNSUPPORTED_REASONING_EFFORT' })

      const attachment = await ctx.attachments.saveImage({ data: Buffer.from(png, 'base64'), mediaType: 'image/png' })
      const image = { type: 'image', attachment }
      const user = (...content) => llm.createUserMessage({ source: { kind: 'user' }, content })
      const prepareStream = async (target, messages, config, extra, signal) => {
        const prepared = await ctx.llm.prepareCall({ ...target, ...config }, signal)
        assert.equal(prepared.config.provider, target.provider)
        assert.equal(prepared.config.model, target.model)
        return prepared.stream({ ...prepared.config, messages, signal, sessionId: 'fixture-ollama', ...extra })
      }
      const run = async (messages, config = {}, extra = {}, target = route) => {
        const before = { reads, requests: state.requests.length }
        const chunks = await Array.fromAsync(await prepareStream(target, messages, config, extra, AbortSignal.timeout(5000)))
        assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
        return {
          reads: reads - before.reads, reason: chunks.at(-1).reason,
          text: chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
          usage: chunks.filter(chunk => chunk.type === 'usage').map(chunk => chunk.usage),
          wire: state.requests.slice(before.requests).filter(row => row.operation === 'compatibility'),
        }
      }
      const success = await run([llm.createSystemMessage(systemHistory), user(text('fixture image'), image)],
        { maxTokens: 17, temperature: 0, stop }, { system: systemOnce, tools: [toolSchema] })
      assert.equal(success.reads, 1)
      assert.equal(success.reason.kind, 'stop')
      assert.equal(success.text, 'visible answer')
      assert.deepEqual(success.usage, [{ inputTokens: 23, outputTokens: 5, ...format === 'openai' ? { totalTokens: 28 } : {} }])
      assert.equal(success.wire.length, 1)
      const { endpoint, body } = success.wire[0]
      assert.equal(body.max_tokens, 17)
      assert.equal(body.temperature, 0)
      assert.equal(body.top_p, 0.8)
      assert.equal(Object.hasOwn(body, 'tools'), false, 'available declarations alone do not execute tools here')
      const contents = responseBody => responseBody.messages.flatMap(message =>
        Array.isArray(message.content) ? message.content : [text(message.content)])
      if (format === 'openai') {
        assert.deepEqual(body.stop, stop)
        assert.equal(body.reasoning_effort, 'none', 'local configured/default wire effort is distinct from Host selectable effort')
        assert.deepEqual(body.messages.slice(0, 2).map(message => message.role), ['system', 'system'])
        assert.deepEqual(contents(body).slice(0, 2).map(block => block.text), [systemOnce, systemHistory])
        assert.deepEqual(contents(body).filter(block => block.type === 'image_url')
          .map(block => block.image_url.url), ['data:image/png;base64,' + png])
      } else {
        assert.deepEqual(body.stop_sequences, stop)
        assert.equal(body.system, systemOnce + '\n' + systemHistory)
        assert.equal(Object.hasOwn(body, 'thinking') || Object.hasOwn(body, 'output_config'), false)
        assert.deepEqual(contents(body).filter(block => block.type === 'image').map(block => block.source),
          [{ type: 'base64', media_type: 'image/png', data: png }])
      }
      await waitFor(() => state.requests.some(row => row.operation === 'renew'), format + ' background residency renewal')
      assert.deepEqual(state.requests.map(row => row.operation), ['probe', 'preload', 'compatibility', 'probe', 'renew'])

      const offloaded = await run([user(text('fixture partial answer'), { ...image, offloaded: true })],
        { maxTokens: 8192, stop: [] })
      assert.equal(offloaded.reads, 0)
      assert.equal(offloaded.reason.kind, 'max-tokens')
      assert.equal(offloaded.text, 'visible partial')
      assert.deepEqual(offloaded.usage, success.usage)
      assert.equal(offloaded.wire.length, 1)
      const offloadBody = offloaded.wire[0].body
      assert.equal(offloadBody.max_tokens, 512)
      assert.equal(offloadBody.temperature, 0.375)
      assert.equal(Object.hasOwn(offloadBody, 'stop') || Object.hasOwn(offloadBody, 'stop_sequences'), false)
      assert.ok(contents(offloadBody).some(block => block.type === 'text' && /image omitted to fit request image limits/.test(block.text)))
      assert.equal(contents(offloadBody).some(block => ['image', 'image_url'].includes(block.type)), false)

      const callId = 'fixture_history_call'
      const beforeRejected = state.requests.length
      const rejected = await run([
        user(text('fixture previous turn')),
        llm.createAssistantMessage({ source: route, content: [{ type: 'tool-call', id: callId, name: toolSchema.name, arguments: '{}' }] }),
        llm.createToolResultMessage({ callId, content: [text('fixture historical result')], isError: false }),
        user(text('fixture following image'), image),
      ], {}, { tools: [toolSchema] })
      assert.equal(rejected.reason.kind, 'error', JSON.stringify({
        format, observedTerminal: rejected.reason.kind, attachmentReads: rejected.reads,
        compatibilityRequests: rejected.wire.length,
      }))
      assert.equal(rejected.reason.failure.code, 'UNSUPPORTED_CONTENT')
      assert.equal(rejected.reads, 0)
      assert.deepEqual(rejected.wire, [])
      assert.deepEqual(rejected.usage, [])
      assert.equal(credentialReads, 0)
      assert.equal(state.requests.length, beforeRejected, 'rejected history must neither dispatch nor trigger renewal')

      const operations = (start) => state.requests.slice(start).map(row => row.operation)
      const directOperations = operations(0)
      const startChain = state.requests.length
      state.holdRenewal = true
      try {
        const result = await Promise.race([
          run([user(text('fixture chain answer'), image)], {}, {}, chain),
          delay(1500).then(() => undefined),
        ])
        assert.equal(result?.reason.kind, 'stop', 'Chain response must not await the background renewal body')
        assert.equal(result.text, 'visible answer')
        assert.deepEqual(result.usage, success.usage)
        await waitFor(() => state.releaseRenewal, format + ' accepted Chain stop should renew residency', 1000)
        assert.deepEqual(operations(startChain), ['compatibility', 'probe', 'renew'])
      } finally {
        state.releaseRenewal?.()
        state.holdRenewal = false
      }
      // Avoid coalescing an accidental second renewal with this held flight.
      await delay(50)

      const withoutRenewal = async (test, expectedOperations) => {
        const before = state.requests.length
        await test()
        // Also catch a detached probe queued after the consumer has stopped.
        await delay(50)
        assert.deepEqual(operations(before), expectedOperations)
      }
      await withoutRenewal(async () => {
        const result = await run([user(text('fixture partial answer'), image)], {}, {}, chain)
        assert.equal(result.reason.kind, 'max-tokens')
        assert.equal(result.text, 'visible partial')
      }, ['compatibility'])
      for (const close of ['abandon', 'cancel', 'cancel-after-stop']) {
        await withoutRenewal(async () => {
          const caller = new AbortController()
          const stream = await prepareStream(chain, [user(text('fixture staged stop'), image)], {}, {},
            AbortSignal.any([caller.signal, AbortSignal.timeout(5000)]))
          const iterator = stream[Symbol.asyncIterator]()
          try {
            assert.equal((await iterator.next()).value.type, 'block-start')
            assert.equal((await iterator.next()).value.text, 'visible answer')
            if (close === 'cancel-after-stop') {
              let item
              do { item = await iterator.next() } while (!item.done && item.value.type !== 'finish')
              assert.equal(item.value?.reason.kind, 'stop')
            }
            if (close !== 'abandon') caller.abort()
          } finally {
            // A provider response can be complete but its consumer may still
            // abandon staged output or cancel before acknowledging the stop.
            await iterator.return()
          }
        }, ['compatibility'])
      }
      await withoutRenewal(async () => {
        const result = await run([user(text('fixture empty answer'), image)], {}, {}, chain)
        assert.equal(result.reason.kind, 'stop')
        assert.equal(result.text, 'foreign visible answer')
      }, ['compatibility', 'foreign'])
      await withoutRenewal(async () => {
        const result = await run([user(text('fixture direct foreign'), image)], {}, {}, foreign)
        assert.equal(result.reason.kind, 'stop')
        assert.equal(result.text, 'foreign visible answer')
      }, ['foreign'])
      await withoutRenewal(async () => {
        const result = await run([user(text('fixture foreign forwarding'), image)], {}, {}, chain)
        assert.equal(result.reason.kind, 'stop')
        assert.equal(result.text, 'visible answer')
        assert.deepEqual(result.usage, success.usage)
        assert.equal(forwardedStops, 1, 'the foreign route forwarded the actual local stop, not a copied or new frame')
      }, ['compatibility'])
      await withoutRenewal(async () => {
        const result = await run([user(text('fixture failed answer'), image)], {}, {}, chain)
        assert.equal(result.reason.kind, 'stop')
        assert.equal(result.text, 'foreign visible answer')
      }, ['compatibility', 'foreign'])

      report.push({ format, endpoint, keyless: true, requestedCap: 17, configuredCap: 512,
        zeroTemperatureAndStop: true, retainedThenOffloadedReads: [success.reads, offloaded.reads],
        terminalKinds: [success.reason.kind, offloaded.reason.kind, rejected.reason.failure.code],
        reportedUsage: success.usage[0], warmupAndCompatOrder: directOperations,
        rejectedHistoryBeforeReadOrDispatch: true,
        chainRenewal: { nonBlocking: true, renewals: 1,
          noRenewal: ['max-tokens', 'abandon', 'cancel', 'cancel-after-stop', 'empty', 'failed', 'foreign', 'foreign-forwarded-stop'] } })
    } finally {
      await ctx.fiber.dispose()
    }
  }
  assert.deepEqual(denied, [])
  assert.deepEqual(badRequests, [])
  console.log(JSON.stringify({ host: release.version, packagedHost: Boolean(anchor),
    expectedSourcePin: anchor ? undefined : pin.sha, publicEntry: true, fixtureOnly: true, report }))
} finally {
  globalThis.fetch = realFetch
  server.closeAllConnections()
  await new Promise(resolveClose => server.close(resolveClose))
  await rm(home, { recursive: true, force: true })
}
