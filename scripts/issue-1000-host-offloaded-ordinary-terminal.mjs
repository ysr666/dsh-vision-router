// Offline application UX: actual Host durable image-offload decision, then
// an independent ordinary prepared Chain receipt using only its system/user
// input. No replay transfer, custom offload event, real request or GUI.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const args = process.argv.slice(2)
const seedOnly = args.length === 1 && args[0] === '--seed-only'
const strict = args.length === 1 && args[0] === '--require-single-outcome'
assert.ok(args.length === 0 || seedOnly || strict)
const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'one exact Host source or packaged backend')
assert.ok(!anchor || process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1', 'Node-only packaged mode')
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const req = createRequire(manifest)
const { version: hostVersion } = req(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const load = (name, path) => import(pathToFileURL(anchor
  ? req.resolve('@deepseek-ai/' + name)
  : join(resolve(source), path)).href)
const home = await mkdtemp(join(tmpdir(), 'dvr-host-offload-ordinary-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://fixture.invalid'
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const origin = 'https://fixture.invalid'
const beforeBudget = { provider: 'fixture-native-budgeted', model: 'fixture-native-visual' }
const first = { provider: 'fixture-first-draft', model: 'fixture-ordinary' }
const backup = { provider: 'fixture-backup-draft', model: 'fixture-ordinary' }
const chain = { provider: 'vision-chain', model: first.provider + '/' + first.model }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const firstText = 'First ordinary draft.'
const backupText = 'Backup ordinary draft.'
const firstUsage = { inputTokens: 4, outputTokens: 2, totalTokens: 6 }
const backupUsage = { inputTokens: 5, outputTokens: 2, totalTokens: 7 }
const echo = {
  name: 'fixture_echo', description: 'Echo an ordinary string.',
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
}
const net = { connect: 0, listen: 0, otherFetch: 0 }
const nativeWire = []
const contexts = []
let updates = 0, handle
const originalFetch = globalThis.fetch
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
Socket.prototype.connect = function () {
  net.connect++
  throw new Error('offline application fixture')
}
Server.prototype.listen = function () {
  net.listen++
  throw new Error('offline application fixture')
}
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : undefined
  const url = String(request?.url ?? input)
  const method = init?.method ?? request?.method ?? 'GET'
  if (method === 'GET' && url === origin + '/dsh-vision-router/latest') {
    updates++
    return Response.json({ version })
  }
  if (method === 'POST' && url === origin + '/budget/v1/messages') {
    nativeWire.push(JSON.parse(init?.body ?? await request.text()))
    return new Response([
      { type: 'message_start', message: { usage: { input_tokens: 6 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Ordinary reply using the placeholder.' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
      { type: 'message_stop' },
    ].map(row => 'data: ' + JSON.stringify(row) + '\n\n').join(''),
    { headers: { 'content-type': 'text/event-stream' } })
  }
  net.otherFetch++
  throw new Error('only the process-local update stub and ordinary native Messages reply are allowed')
}

try {
  const [{ Context }, llm, deepseek, { default: Sessions }, { default: Projection },
    { default: System }, { default: Tools }, NativeTools, { default: Agents }, { default: AgentLoop },
    Offload, { default: Attachments }, { default: Typert }, { default: Remote }, dvr] = await Promise.all([
    import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href),
    load('dsh-llm', 'packages/llm/llm/src/index.ts'),
    load('dsh-llm-deepseek', 'packages/llm/llm-deepseek/src/index.ts'),
    load('dsh-session-store', 'packages/core/session-store/src/index.ts'),
    load('dsh-session-projection', 'packages/session/session-projection/src/index.ts'),
    load('dsh-system-prompt', 'packages/core/system-prompt/src/index.ts'),
    load('dsh-tools', 'packages/core/tools/src/index.ts'),
    load('dsh-tool-registry-native', 'packages/core/tool-registry-native/src/index.ts'),
    load('dsh-agent', 'packages/core/agent/src/index.ts'),
    load('dsh-agent-loop', 'packages/core/agent-loop/src/index.ts'),
    load('dsh-compaction-image-offload', 'packages/compaction/compaction-image-offload/src/index.ts'),
    load('dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts'),
    load('dsh-typert-registry', 'packages/typert/registry/src/index.ts'),
    load('dsh-api-remote-access', 'packages/api/remote-access/src/index.ts'),
    import('../lib/public-entry.js'),
  ])
  async function runtime(withAgent = false) {
    const ctx = new Context()
    contexts.push(ctx)
    for (const plugin of [Typert, Remote, llm.default, Sessions]) await ctx.plugin(plugin)
    await ctx.plugin((await load('dsh-session-data-persisted', 'packages/session/session-data-persisted/src/index.ts')).default)
    for (const plugin of [Projection, System, Tools]) await ctx.plugin(plugin)
    if (withAgent) for (const plugin of [NativeTools, Agents, AgentLoop, Offload]) await ctx.plugin(plugin)
    await ctx.plugin(Attachments, { dshHome: process.env.DSH_HOME })
    return ctx
  }
  const stock = await runtime(true)
  const budget = 32
  const options = Object.freeze(deepseek.resolveAdapterOptions({
    baseURL: origin + '/budget/v1', maxRequestFilesBytes: budget, imageOffloadByteQuantum: budget,
    defaultContextWindow: 32768, maxTokens: 512, models: [{ id: beforeBudget.model, inputModalities: ['text', 'image'] }],
  }))
  const native = new deepseek.DeepSeekAdapter({
    options: () => options, resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'fixture-host-offload-owner', resolveAttachments: () => stock.attachments,
    prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
  })
  stock.llm.registerAdapter([beforeBudget.provider], native)
  const image = await stock.attachments.saveImage({ data: png, mediaType: 'image/png' })
  const version = await stock.attachments.readImageRequest(image,
    native.imageRequestTarget(beforeBudget.provider, beforeBudget.model, image))
  assert.ok(version.data.length > budget, 'tiny valid image is over the configured request budget')

  const content = messages => messages.flatMap(message => message.content)
  const images = messages => content(messages).filter(block => block.type === 'image')
  const observed = []
  stock.on('llm/stream', (input, next) => {
    assert.equal(input.provider, beforeBudget.provider)
    assert.equal(input.model, beforeBudget.model)
    assert.equal(input.purpose, undefined)
    assert.ok(input.messages.every(message => ['system', 'user'].includes(message.role)
      && message.source?.kind !== 'model' && message.source?.replayState === undefined))
    assert.equal(input.tools?.length ?? 0, 0)
    assert.equal(input.toolHistory?.tools?.length ?? 0, 0)
    assert.equal(input.toolHistory?.updates?.length ?? 0, 0)
    // No change to the captured messages, declarations or system. An
    // independent public prepared call below receives only ordinary input,
    // never the original Session, mark, old adapter or scoped authority.
    observed.push(Object.freeze({
      messages: input.messages,
      ...input.system === undefined ? {} : { system: input.system },
      ...input.tools === undefined ? {} : { tools: input.tools },
      ...input.toolHistory === undefined ? {} : { toolHistory: input.toolHistory },
    }))
    return next()
  })
  handle = await stock.agents.create({ sessionId: 'stock-budgeted-fixture', agentOptions: beforeBudget, meta: { cwd: home } })
  const { agent } = handle
  agent.followup(llm.createUserMessage({
    source: { kind: 'user' }, content: [{ type: 'text', text: 'An ordinary tiny fixture image.' }, { type: 'image', attachment: image }],
  }))
  await agent.whenIdle()
  const events = agent.session.snapshotEvents()
  const offloads = events.filter(event => event.type === 'image/offload')
  assert.equal(offloads.length, 1, 'stock Host owns one durable image omission')
  const originalUser = events.find(event => event.type === 'user/message' &&
    event.data.content.some(block => block.type === 'image'))
  assert.ok(originalUser)
  assert.notEqual(originalUser.data.content.find(block => block.type === 'image').offloaded, true)
  assert.deepEqual(offloads[0].data.targets, [{ seq: originalUser.seq, imageIndexes: [0] }])
  assert.equal(observed.length, 2, 'original and Host-retried normal scope')
  const [retained, marked] = observed
  assert.deepEqual(images(retained.messages).map(block => [block.attachment.attachmentId, block.offloaded === true]), [[image.attachmentId, false]])
  assert.deepEqual(images(marked.messages).map(block => [block.attachment.attachmentId, block.offloaded === true]), [[image.attachmentId, true]])
  const markedUser = marked.messages.find(message => images([message]).length !== 0)
  assert.equal(markedUser.role, 'user')
  assert.equal(markedUser.source.kind, 'user')
  assert.equal(Object.hasOwn(images([markedUser])[0], 'offloaded'), true)
  assert.equal(nativeWire.length, 1, 'image budget is checked locally; only the normal placeholder reaches Messages')
  assert.equal(images(nativeWire[0].messages).length, 0)
  assert.ok(content(nativeWire[0].messages).some(block => block.type === 'text' && /image omitted/i.test(block.text)))
  assert.equal(agent.session.deriveMessages().filter(message => message.role === 'assistant').length, 1)
  await handle.dispose()
  handle = undefined

  const label = { hostVersion, ...(anchor ? {} : { sourcePin: pin.sha }), packagedHost: Boolean(anchor) }
  const seed = { stockOffloadEvents: 1, originalRetained: true, actualRetainedZeroOnRetry: true,
    ordinaryTextOnlyAfterProjection: true, noToolOrReplayOnCapturedInput: true }
  if (seedOnly) {
    assert.deepEqual(net, { connect: 0, listen: 0, otherFetch: 0 })
    console.log(JSON.stringify({ ...label, seed, net }))
  } else {
    async function exercise(scenario, input) {
      const ctx = await runtime()
      const calls = []
      let firstVisible = false
      const caller = new AbortController()
      const signal = AbortSignal.any([caller.signal, AbortSignal.timeout(5000)])
      class OneFixtureOwner extends llm.LlmAdapter {
        async resolveModel(provider, model) {
          assert.ok([first.provider, backup.provider].includes(provider))
          assert.equal(model, first.model)
          return { provider, id: model, name: 'One in-process synthetic adapter', inputModalities: ['text', 'image'] }
        }
        async *stream(request) {
          assert.equal(request.sessionId, undefined)
          assert.deepEqual(request.tools ?? [], scenario === 'offloaded-tools' ? [echo] : [])
          assert.ok(request.messages.every(message => ['system', 'user'].includes(message.role)
            && message.source?.kind !== 'model'))
          assert.deepEqual(images(request.messages).map(block => block.offloaded === true),
            [scenario !== 'retained-late'])
          calls.push(request.provider)
          const isFirst = request.provider === first.provider
          if (isFirst && scenario === 'offloaded-early') throw new Error('ordinary synthetic early disconnect')
          const text = isFirst ? firstText : backupText
          yield { type: 'block-start', index: 0, blockType: 'text' }
          yield { type: 'text-delta', index: 0, text }
          if (request.signal?.aborted) return
          yield { type: 'block-end', index: 0, block: { type: 'text', text } }
          yield { type: 'usage', usage: isFirst ? firstUsage : backupUsage }
          if (isFirst && scenario.endsWith('-late')) throw new Error('ordinary synthetic late disconnect')
          yield { type: 'finish', reason: { kind: 'stop' } }
        }
      }
      // Both configured fixture routes are served by one actual registered
      // adapter object. No foreign scope or model-authored data is involved.
      ctx.llm.registerAdapter([first.provider, backup.provider], new OneFixtureOwner())
      await ctx.plugin({ inject: dvr.inject, apply(scope) {
        return dvr.apply(scope, dvr.Config({
          routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
          backgroundBenchmarking: 'off', freeFallback: false, providers: [first, backup], httpProviders: [],
        }))
      } })
      const prepared = await ctx.llm.prepareCall(chain, signal)
      const assembler = new llm.BlockAssembler()
      const events = []
      for await (const chunk of prepared.stream({ ...prepared.config, ...input, signal })) {
        assembler.push(chunk)
        events.push(chunk)
        if (chunk.type === 'text-delta' && chunk.text === firstText) {
          firstVisible = true
          if (scenario === 'offloaded-abort') caller.abort(new DOMException('fixture client aborted', 'AbortError'))
        }
      }
      const terminal = events.filter(chunk => chunk.type === 'finish')
      assert.equal(terminal.length, 1)
      return {
        scenario, calls, firstVisible, rawText: events.filter(event => event.type === 'text-delta').map(event => event.text),
        rawUsage: events.filter(event => event.type === 'usage').map(event => event.usage),
        assembled: assembler.blocks().map(block => block.text), usage: assembler.usage,
        finish: terminal[0].reason.kind,
      }
    }
    const early = await exercise('offloaded-early', marked)
    const late = await exercise('offloaded-late', marked)
    const cancel = await exercise('offloaded-abort', marked)
    const held = await exercise('retained-late', retained)
    const withTools = await exercise('offloaded-tools', { ...marked, tools: [echo] })
    for (const control of [early, held]) {
      assert.deepEqual(control.calls, [first.provider, backup.provider])
      assert.deepEqual(control.rawText, [backupText])
      assert.deepEqual(control.rawUsage, [backupUsage])
      assert.equal(control.finish, 'stop')
    }
    assert.deepEqual(cancel.calls, [first.provider])
    assert.deepEqual(cancel.rawText, [firstText])
    assert.deepEqual(cancel.rawUsage, [])
    assert.equal(cancel.finish, 'aborted')
    assert.deepEqual(withTools.calls, [first.provider])
    assert.deepEqual(withTools.rawText, [firstText])
    assert.deepEqual(withTools.rawUsage, [firstUsage])
    assert.equal(withTools.finish, 'stop')
    assert.equal(late.firstVisible, true)
    assert.deepEqual(net, { connect: 0, listen: 0, otherFetch: 0 })
    console.log(JSON.stringify({ ...label, seed, cases: [early, late, cancel, held, withTools], net, inProcessUpdateReads: updates }))
    if (strict) {
      assert.deepEqual(late.calls, [first.provider], 'one candidate after visible retained-zero text')
      assert.deepEqual(late.rawText, [firstText])
      assert.deepEqual(late.rawUsage, [firstUsage])
      assert.deepEqual(late.assembled, [firstText])
      assert.deepEqual(late.usage, firstUsage)
      assert.equal(late.finish, 'error')
    }
  }
} finally {
  try {
    if (handle) await handle.dispose()
    for (const ctx of contexts.reverse()) await ctx.fiber.dispose()
  } finally {
    globalThis.fetch = originalFetch
    Socket.prototype.connect = originalConnect
    Server.prototype.listen = originalListen
    await rm(home, { recursive: true, force: true })
  }
}
