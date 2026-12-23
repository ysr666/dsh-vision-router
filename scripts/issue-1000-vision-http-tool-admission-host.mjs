// #1000 Phase B characterization, not an admission change. Run against the
// exact current Host source pin with its dependencies and built DVR runtime.
import assert from 'node:assert/strict'
import { sessionComposition, mountSessionComposition, nativeToolComposition } from './dsh-test-host-composition.mjs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'DSH_SOURCE_ROOT required')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = file => import(pathToFileURL(join(root, file)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const pin = readCurrentHostPin()
const observedHostCommit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
assert.equal(observedHostCommit, pin.sha, 'checkout the immutable exact Host source pin')
const pkg = JSON.parse(await readFile(join(root, 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(pkg.version, pin.version, 'use the Host pin, not latest master')
const dvrPkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-http-tools-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://registry.npmjs.org'

const fixtureOrigin = 'https://dvr-http-tools.test.invalid'
const httpRoute = { provider: 'vision-http', model: 'fixture-eye/eye-v1' }
const nativeRoute = { provider: 'fixture-native', model: 'fixture-mm' }
const noToolUpdate = { provider: nativeRoute.provider, model: 'fixture-no-update' }
const textRoute = { provider: nativeRoute.provider, model: 'fixture-chat' }
const toolsFirstRoute = { provider: textRoute.provider + '-vision', model: textRoute.model }
const chainRoute = { provider: 'vision-chain', model: httpRoute.provider + '/' + httpRoute.model }
const signature = 'dvr-fixture-native-tool-signature'
const stopSignature = 'dvr-fixture-native-stop-signature'
const nativeCall = (name, input) => [
  { type: 'thinking', thinking: 'Fixture private reasoning.', signature },
  { type: 'tool_use', id: 'fixture_call_1', name, input },
]
const nativeText = text => [{ type: 'text', text }]
const messagesSse = (blocks, stop = 'end_turn') => new Response([
  { type: 'message_start', message: { usage: { input_tokens: 15 } } },
  ...blocks.flatMap((content_block, index) => [
    { type: 'content_block_start', index, content_block },
    { type: 'content_block_stop', index },
  ]),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 4 } },
  { type: 'message_stop' },
].map(data => 'data: ' + JSON.stringify(data) + '\n\n').join(''), {
  headers: { 'content-type': 'text/event-stream' },
})
const openAI = (text, finish_reason = 'stop') => Response.json({
  choices: [{ message: { role: 'assistant', content: text }, finish_reason }],
})
const wireBlocks = body => body.messages.flatMap(message => message.content)
const toolNames = tools => (tools ?? []).map(tool => tool.name).sort()
const assistant = agent => agent.session.deriveMessages().filter(message => message.role === 'assistant')
const currentAttribution = message => ({ provider: message.source.provider, model: message.source.model })
const thinkingSignatures = body => wireBlocks(body)
  .filter(block => block.type === 'thinking').map(block => block.signature)
const hasWireBlocks = (body, type) => wireBlocks(body).some(block => block.type === type)
const requests = []
const blocked = []
const contexts = []
const handles = []
let updateReads = 0
let respond
let parityFiles
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrPkg.version })
  }
  if (parityFiles && url.href === fixtureOrigin + '/native/v1/files' && method === 'POST') {
    const active = parityFiles
    active.order.push('files')
    const record = { matched: false }
    active.uploads.push(record)
    const form = init?.body
    assert.ok(form instanceof FormData, 'the fixed Host Files API uses multipart FormData')
    assert.deepEqual([...form.keys()].sort(), ['expires_after[anchor]', 'expires_after[seconds]', 'file'])
    assert.equal(form.get('expires_after[anchor]'), 'created_at')
    assert.equal(form.get('expires_after[seconds]'), String(active.expiry))
    const blob = form.get('file')
    assert.ok(blob instanceof Blob)
    assert.equal(blob.type, active.mediaType)
    assert.equal(blob.size, active.byteLength)
    assert.equal(Buffer.from(await blob.arrayBuffer()).toString('base64'), active.expectedBytes)
    assert.equal(blob.name, active.expectedFilename)
    const id = active.idPrefix + active.uploads.length
    record.matched = true
    record.id = id
    return Response.json({ type: 'file', id, mime_type: blob.type, size_bytes: blob.size,
      filename: blob.name, created_at: new Date().toISOString() })
  }
  if (url.origin !== fixtureOrigin || method !== 'POST' ||
      !['/native/v1/messages', '/vision/v1/chat/completions'].includes(url.pathname)) {
    blocked.push({ origin: url.origin, path: url.pathname, method })
    throw new Error('fixture forbids all real network requests')
  }
  const body = JSON.parse(init?.body ?? await input.text())
  if (parityFiles && url.pathname === '/native/v1/messages') parityFiles.order.push('messages')
  const entry = { path: url.pathname, body }
  requests.push(entry)
  return respond(entry)
}

try {
  const [
    { Context }, llm, deepseek, toolsContract, sessionModule, { default: Projection },
    { default: SystemPrompt }, { default: Tools },
    { default: AgentRegistry }, { default: AgentLoop }, { default: AttachmentLocal },
    { default: TypertRegistry }, { default: RemoteAccess }, dvr, { withVisionExecutionOrder },
  ] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),
    host('packages/llm/llm-deepseek/src/index.ts'),
    host('packages/core/tools/src/schema.ts'),
    host('packages/core/session/src/index.ts'),
    host('packages/session/session-projection/src/index.ts'),
    host('packages/core/system-prompt/src/index.ts'),
    host('packages/core/tools/src/index.ts'),
    host('packages/core/agent/src/index.ts'),
    host('packages/core/agent-loop/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    import('../lib/public-entry.js'),
    import('../lib/vision-execution-order.js'),
  ])

  const loadFixtureHost = (_name, path) => host(path)
  const sessionServices = await sessionComposition(loadFixtureHost, sessionModule)
  const NativeToolExecutor = await nativeToolComposition(loadFixtureHost, Tools)
  const createAgent = async (ctx, sessionId, agentOptions) => {
    const handle = await ctx.agents.create({ sessionId, agentOptions })
    handles.push(handle)
    return handle.agent
  }

  const start = async (name, routing, options, providerConfig, files, contextWindow = 256000) => {
    const ctx = new Context()
    contexts.push(ctx)
    for (const plugin of [TypertRegistry, RemoteAccess, llm.default]) await ctx.plugin(plugin)
    await mountSessionComposition(ctx, sessionServices)
    for (const plugin of [Projection, SystemPrompt, Tools, NativeToolExecutor, AgentRegistry, AgentLoop]) await ctx.plugin(plugin)
    await ctx.plugin(AttachmentLocal, { dshHome: join(home, name) })
    const connection = deepseek.resolveAdapterOptions({
      baseURL: fixtureOrigin + '/native/v1', defaultContextWindow: contextWindow, maxTokens: 1024,
      models: [
        { id: textRoute.model, inputModalities: ['text'], toolUpdate: 'in-history' },
        { id: nativeRoute.model, inputModalities: ['text', 'image'], toolUpdate: 'in-history' },
        { id: noToolUpdate.model, inputModalities: ['text', 'image'] },
      ],
    })
    const adapter = new deepseek.DeepSeekAdapter({
      options: () => connection,
      resolveAuth: () => Promise.resolve({ headers: {} }),
      resolveUserId: () => 'dvr-http-tools-fixture',
      resolveAttachments: () => ctx.attachments,
      ...(files === undefined ? {} : { resolveFiles: () => files }),
      prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
    })
    ctx.llm.registerAdapter([nativeRoute.provider], adapter)
    await ctx.plugin({
      inject: dvr.inject,
      apply(scope) {
        return dvr.apply(scope, dvr.Config({
          ...routing ? { routing: true, reverseRouting: false } : {},
          tool: !routing, progressiveTools: false, autoWrapProviders: false,
          wrappedProviders: routing ? [] : [{ provider: textRoute.provider, models: [textRoute.model] }],
          backgroundBenchmarking: 'off', freeFallback: false, downscale: false, cache: false,
          providers: providerConfig ?? (routing ? [httpRoute, nativeRoute] : [httpRoute]),
          httpProviders: [{ name: 'fixture-eye', model: 'eye-v1', baseURL: fixtureOrigin + '/vision/v1' }],
        }))
      },
    })
    return { ctx, adapter, agent: await createAgent(ctx, name, options) }
  }

  const runTurn = async (agent, text, attachment) => {
    agent.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [
        { type: 'text', text },
        ...attachment === undefined ? [] : [{ type: 'image', attachment }],
      ],
    }))
    await agent.whenIdle()
    return agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data
  }
  const noteTool = (ctx, name, execute = async () => 'fixture result') => ctx.tools.register(toolsContract.defineTool({
    name, description: 'A local synthetic test tool.',
    parameters: { token: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute,
  }))

  // Default tools-first remains a native complete chat turn around separate
  // auxiliary visual transport. Real Agent, AttachmentLocal and tool executor.
  const toolsFirst = await start('dvr-http-default-tools', false, toolsFirstRoute)
  assert.ok(!toolsFirst.ctx.llm.listProviders().some(provider => provider.id === chainRoute.provider))
  const image = await toolsFirst.ctx.attachments.saveImage({
    data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    mediaType: 'image/png',
  })
  respond = () => messagesSse([
    { type: 'thinking', thinking: 'Fixture signed stop.', signature: stopSignature },
    ...nativeText('Warm-up.'),
  ])
  await runTurn(toolsFirst.agent, 'Say hello without using tools.')
  assert.deepEqual(requests.splice(0).map(x => x.path), ['/native/v1/messages'])
  respond = ({ path, body }) => {
    if (path === '/vision/v1/chat/completions') return openAI('Fixture pixel evidence.')
    if (hasWireBlocks(body, 'tool_result')) return messagesSse(nativeText('Native chat continuation.'))
    return messagesSse(nativeCall('vision_describe', {
      attachmentIds: [image.attachmentId], question: 'What does the fixture show?',
    }), 'tool_use')
  }
  const defaultTurn = await runTurn(toolsFirst.agent, 'Look at this offline fixture image.', image)

  assert.deepEqual(requests.map(x => x.path), ['/native/v1/messages', '/vision/v1/chat/completions', '/native/v1/messages'],
    'default visualize must use native chat and a separate visual request: ' + JSON.stringify(defaultTurn))
  const [firstChat, eye, nextChat] = requests.splice(0).map(x => x.body)
  assert.ok(toolNames(firstChat.tools).includes('vision_describe'))
  assert.equal(hasWireBlocks(firstChat, 'image'), false)
  assert.equal(hasWireBlocks(eye, 'image_url'), true)
  assert.equal(Object.hasOwn(eye, 'tools'), false)
  assert.equal(Object.hasOwn(eye, 'toolHistory'), false)
  assert.equal(hasWireBlocks(nextChat, 'tool_use'), true)
  assert.ok(wireBlocks(nextChat).some(block => block.type === 'tool_result' &&
    block.tool_use_id === 'fixture_call_1' && JSON.stringify(block.content).includes('Fixture pixel evidence.')))
  assert.deepEqual(thinkingSignatures(firstChat), [stopSignature])
  // Record the separate tool-calls replay regression without tying this
  // admission fixture to whether the owned-twin repair has already landed.
  const twinToolReplayPreserved = thinkingSignatures(nextChat)[1] === signature
  assert.deepEqual(thinkingSignatures(nextChat), [
    stopSignature, twinToolReplayPreserved ? signature : undefined,
  ])
  const defaultMessages = assistant(toolsFirst.agent)
  assert.deepEqual(defaultMessages.map(currentAttribution), [toolsFirstRoute, toolsFirstRoute, toolsFirstRoute])
  assert.equal(defaultMessages[0].source.replayState.response.provider, textRoute.provider)
  assert.equal(defaultMessages[1].source.replayState.response.provider,
    twinToolReplayPreserved ? textRoute.provider : undefined)
  assert.equal(defaultMessages[1].source.replayState.blocks[0].signature, signature)
  assert.equal(toolsFirst.agent.session.toolHistory().tools.some(tool => tool.name === 'vision_describe'), true)

  // Ambient Host tools do not imply that this turn needs a tool. Keep the
  // explicitly selected HTTP candidate usable for an ordinary turn.
  const chain = await start('dvr-http-chain-tools', true, chainRoute)
  assert.ok((await chain.ctx.llm.listModels(chainRoute.provider))
    .some(model => model.id === nativeRoute.provider + '/' + nativeRoute.model))
  const incoming = []
  chain.agent.ctx.on('llm/stream', (options, next) => {
    if (options.provider === chainRoute.provider) {
      assert.ok(llm.isAgentLoopRequest(options), 'capture original Host AgentLoop envelope')
      incoming.push(options)
    }
    return next()
  })
  noteTool(chain.ctx, 'fixture_base')
  const chainTurn = text => withVisionExecutionOrder([httpRoute, nativeRoute], () => runTurn(chain.agent, text))
  respond = () => openAI('Whole-turn HTTP answer despite losing schema.')
  await chainTurn('Answer casually. Do not assert any tool was invoked.')
  assert.deepEqual(requests.map(x => x.path), ['/vision/v1/chat/completions'])
  assert.ok(!Object.hasOwn(requests[0].body, 'tools'))
  assert.deepEqual(toolNames(chain.agent.session.requestHeader().tools), ['fixture_base'])
  assert.deepEqual(toolNames(incoming[0].tools), ['fixture_base'])
  assert.ok(incoming[0].toolHistory && Object.isFrozen(incoming[0].toolHistory))
  assert.equal(assistant(chain.agent).at(-1).source.replayState, undefined)
  assert.deepEqual(currentAttribution(assistant(chain.agent).at(-1)), chainRoute)
  requests.length = 0

  // Control: direct, exact native route using the same tools and transport.
  // Its own Agent log and subsequent message should authorize native replay.
  const direct = await createAgent(chain.ctx, 'dvr-http-direct-native-control', nativeRoute)
  respond = () => messagesSse(nativeText('Native warm-up.'))
  await runTurn(direct, 'Say hello without invoking a tool.')
  assert.deepEqual(requests.splice(0).map(x => x.path), ['/native/v1/messages'])

  // A synthetic unsupported HTTP response on the first turn reaches the real
  // native candidate. After genuine Host tool execution, the continuation
  // must go directly to native so that the portable exchange is preserved.
  let executed = 0
  noteTool(chain.ctx, 'fixture_added', async ({ token }) => {
    executed++
    return 'Native fixture used ' + token
  })
  respond = ({ path, body }) => {
    if (path === '/vision/v1/chat/completions') return openAI(null, 'tool_calls')
    if (hasWireBlocks(body, 'tool_result')) return messagesSse(nativeText('Native fallback continuation.'))
    return messagesSse(nativeCall('fixture_added', { token: 'blue' }), 'tool_use')
  }
  const fallbackTurn = await chainTurn('Use the registered fixture tool.')
  assert.equal(executed, 1, JSON.stringify(fallbackTurn))
  assert.deepEqual(requests.map(x => x.path), [
    '/vision/v1/chat/completions', '/native/v1/messages', '/native/v1/messages',
  ])
  const [, fallbackFirst, fallbackNext] = requests.map(x => x.body)
  assert.deepEqual(toolNames(fallbackFirst.tools), ['fixture_added', 'fixture_base'])
  assert.deepEqual(fallbackFirst.tools.find(tool => tool.name === 'fixture_added').input_schema, {
    type: 'object', properties: { token: { type: 'string' } }, required: ['token'],
  })
  const rawUpdate = incoming[1].toolHistory.updates.at(-1)
  assert.equal(rawUpdate.additions[0].name, 'fixture_added')
  assert.ok(incoming[1].messages.some(message => message.id === rawUpdate.messageId && message.role === 'developer'))
  assert.equal(hasWireBlocks(fallbackFirst, 'tool_addition'), false)
  assert.equal(fallbackFirst.tools.find(tool => tool.name === 'fixture_added').defer_loading, undefined)
  assert.ok(wireBlocks(fallbackNext).some(block => block.type === 'tool_use' && block.id === 'fixture_call_1'))
  assert.ok(wireBlocks(fallbackNext).some(block => block.type === 'tool_result' &&
    block.tool_use_id === 'fixture_call_1' && JSON.stringify(block.content).includes('Native fixture used blue')))
  const retained = incoming.find(options => options.messages.some(message => message.role === 'tool' &&
    message.toolCallId === 'fixture_call_1'))
  assert.ok(retained, 'capture the genuine Host continuation containing the tool result')
  assert.ok(retained.messages.some(message => message.role === 'assistant' &&
    message.content.some(block => block.type === 'tool-call' && block.id === 'fixture_call_1')))
  const saved = assistant(chain.agent).find(message => message.content.some(block => block.type === 'tool-call'))
  assert.deepEqual(currentAttribution(saved), chainRoute)
  assert.deepEqual(saved.source.replayState.response, {
    kind: 'deepseek-messages', version: 1, model: nativeRoute.model,
  })
  assert.equal(saved.source.replayState.blocks[0].signature, signature)
  assert.deepEqual(thinkingSignatures(fallbackNext), [undefined],
    'cross-adapter Host filtering loses Chain-labelled native replay before continuation')
  assert.equal(chain.agent.session.deriveMessages().find(message => message.id === saved.id).source.replayState.blocks[0].signature, signature,
    'projection must not change the original source record')
  requests.length = 0
  // Opt-in inherited Phase B correctness witness; do not gate the baseline fixture yet.
  if (process.env.DVR_B_TOOL_BUDGET_PROBE === '1') {
    const budget = await start('dvr-chain-tool-budget', true, chainRoute, [httpRoute, nativeRoute], undefined, 65536)
    const info = await budget.ctx.llm.resolveModelInfo(nativeRoute.provider, nativeRoute.model)
    assert.equal(info.context.contextWindow, 65536)
    const callId = 'fixture_call_1'
    const matching = retained.messages.filter(message => message.role === 'assistant' &&
      message.content.some(block => block.type === 'tool-call' && block.id === callId))
    assert.equal(matching.length, 1)
    const sameResult = message => message.role === 'tool' && message.toolCallId === callId
    assert.ok(retained.messages.findIndex(sameResult) > retained.messages.indexOf(matching[0]))
    const pressureMessages = retained.messages.map(message => message === matching[0] ? {
      ...message, content: [...message.content, { type: 'text', text: 'x'.repeat(90000) }],
    } : message)
    const runBudget = async (scope, messages, routes) => {
      const prepared = await scope.ctx.llm.prepareCall(chainRoute)
      const previousRespond = respond
      try {
        respond = () => messagesSse(nativeText('Native tool pair fixture.'))
        const events = await withVisionExecutionOrder(routes, () => Array.fromAsync(prepared.stream({
          ...prepared.config, messages, tools: [],
        })))
        assert.equal(events.at(-1)?.type, 'finish')
        const wire = requests.splice(0)
        return { events, wire }
      } finally {
        respond = previousRespond
      }
    }
    const assertPair = ({ events, wire }, model = nativeRoute.model) => {
      assert.deepEqual(wire.map(row => [row.path, row.body.model]), [['/native/v1/messages', model]])
      assert.equal(events.at(-1).reason.kind, 'stop')
      const blocks = wireBlocks(wire[0].body)
      assert.deepEqual(blocks.filter(block => block.type === 'tool_use').map(block => block.id), [callId])
      assert.deepEqual(blocks.filter(block => block.type === 'tool_result').map(block => block.tool_use_id), [callId])
      assert.ok(blocks.findIndex(block => block.type === 'tool_use' && block.id === callId) <
        blocks.findIndex(block => block.type === 'tool_result' && block.tool_use_id === callId))
    }
    const smallOrder = [httpRoute, nativeRoute]
    assertPair(await runBudget(budget, retained.messages, smallOrder))
    const oldExchangeRemoved = await runBudget(budget, [
      ...retained.messages,
      llm.createUserMessage({ source: { kind: 'user' }, content: nativeText('z'.repeat(90000)) }),
      llm.createUserMessage({ source: { kind: 'user' }, content: nativeText('New unrelated fixture turn.') }),
    ], [nativeRoute])
    assert.deepEqual(oldExchangeRemoved.wire.map(row => [row.path, row.body.model]),
      [['/native/v1/messages', nativeRoute.model]])
    assert.equal(oldExchangeRemoved.events.at(-1).reason.kind, 'stop')
    assert.ok(wireBlocks(oldExchangeRemoved.wire[0].body).every(block =>
      block.type !== 'tool_use' && block.type !== 'tool_result'), 'the complete old exchange is safely dropped')

    const pressure = await runBudget(budget, pressureMessages, smallOrder)
    if (pressure.wire.length) assertPair(pressure)
    else {
      assert.equal(pressure.events.at(-1).reason.kind, 'error')
      assert.equal(pressure.events.at(-1).reason.failure?.code, 'VISION_CHAIN_EXHAUSTED')
      assert.match(pressure.events.at(-1).reason.failure.message, /(?:budget|context window).*tool|tool.*(?:budget|context window)/i)
      assert.equal(pressure.events.some(chunk => chunk.type === 'usage' || chunk.type === 'text-delta'), false)
    }
    const largeRoute = { provider: 'fixture-native-large', model: 'fixture-mm-large' }
    const largeOrder = [httpRoute, nativeRoute, largeRoute]
    const withLarge = await start('dvr-chain-tool-budget-large-fallback', true, chainRoute,
      largeOrder, undefined, 65536)
    const largeConnection = deepseek.resolveAdapterOptions({
      baseURL: fixtureOrigin + '/native/v1', defaultContextWindow: 256000, maxTokens: 1024,
      models: [{ id: largeRoute.model, inputModalities: ['text', 'image'], toolUpdate: 'in-history' }],
    })
    withLarge.ctx.llm.registerAdapter([largeRoute.provider], new deepseek.DeepSeekAdapter({
      options: () => largeConnection,
      resolveAuth: async () => ({ headers: {} }),
      resolveUserId: () => 'dvr-http-tools-fixture',
      resolveAttachments: () => withLarge.ctx.attachments,
      prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
    }))
    const largeInfo = await withLarge.ctx.llm.resolveModelInfo(largeRoute.provider, largeRoute.model)
    assert.equal(largeInfo.context.contextWindow, 256000)
    assertPair(await runBudget(withLarge, retained.messages, largeOrder), nativeRoute.model)
    assertPair(await runBudget(withLarge, pressureMessages, largeOrder), largeRoute.model)
    assert.deepEqual(blocked, [])
  }
  const only = await start('dvr-http-chain-only', true, chainRoute, [httpRoute])
  const withoutCorrespondingCall = retained.messages.filter(message => !(message.role === 'assistant' &&
    message.content.some(block => block.type === 'tool-call' && block.id === 'fixture_call_1')))
  assert.ok(withoutCorrespondingCall.some(message => message.role === 'tool' && message.toolCallId === 'fixture_call_1'))
  const observedFrames = []
  const stopObserving = only.ctx.on('llm/stream', (options, next) => {
    if (options.provider === chainRoute.provider) {
      assert.deepEqual(options.tools, [])
      observedFrames.push({
        pairedCall: options.messages.some(message => message.role === 'assistant' &&
          message.content.some(block => block.type === 'tool-call' && block.id === 'fixture_call_1')),
        result: options.messages.some(message => message.role === 'tool' &&
          message.toolCallId === 'fixture_call_1'),
      })
    }
    return next()
  })
  try {
    for (const messages of [retained.messages, withoutCorrespondingCall]) {
      const handle = await only.ctx.llm.prepareCall(chainRoute)
      const events = await Array.fromAsync(handle.stream({ ...handle.config, messages, tools: [] }))
      assert.equal(events.at(-1)?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
      assert.match(events.at(-1).reason.failure.message, /vision-http cannot carry Host tool calls or results/)
      assert.equal(events.some(chunk => chunk.type === 'usage'), false)
      assert.deepEqual(requests, [])
    }
    assert.deepEqual(observedFrames, [
      { pairedCall: true, result: true },
      { pairedCall: false, result: true },
    ])
  } finally {
    stopObserving()
  }

  await runTurn(direct, 'Use the registered fixture tool directly.')
  assert.equal(executed, 2)
  assert.deepEqual(requests.map(x => x.path), ['/native/v1/messages', '/native/v1/messages'])
  const [directFirst, directNext] = requests.splice(0).map(x => x.body)
  assert.deepEqual(toolNames(directFirst.tools), toolNames(fallbackFirst.tools))
  assert.equal(directFirst.tools.find(tool => tool.name === 'fixture_added').defer_loading, true)
  assert.ok(wireBlocks(directFirst).some(block => block.type === 'tool_addition' && block.tool.name === 'fixture_added'))
  assert.deepEqual(thinkingSignatures(directNext), [signature])
  assert.ok(wireBlocks(directNext).some(block => block.type === 'tool_result' &&
    block.tool_use_id === 'fixture_call_1' && JSON.stringify(block.content).includes('Native fixture used blue')))
  assert.deepEqual(currentAttribution(assistant(direct).find(message => message.content.some(block => block.type === 'tool-call'))),
    nativeRoute)
  // Persisted/direct HTTP selection is distinct from the Chain. The native
  // candidate is configured and available but this request does not opt into it.
  const directHttp = await createAgent(chain.ctx, 'dvr-http-direct-selection', httpRoute)
  respond = () => openAI('Explicit HTTP route fixture.')
  await runTurn(directHttp, 'An ordinary chat request on a persisted HTTP route.')
  const directHttpRequests = requests.splice(0)
  assert.deepEqual(directHttpRequests.map(x => x.path), ['/vision/v1/chat/completions'])
  assert.deepEqual(toolNames(directHttp.session.requestHeader().tools), ['fixture_added', 'fixture_base'])
  assert.equal(Object.hasOwn(directHttpRequests[0].body, 'tools'), false)
  assert.deepEqual(currentAttribution(assistant(directHttp).at(-1)), httpRoute)
  assert.deepEqual(blocked, [])

  if (process.env.DVR_B_SINGLE_NATIVE_TOOL_UPDATE_PROBE === '1') {
    const priorRespond = respond
    try {
      for (const [declared, mixed] of [[false, false], [true, false], [true, 'http'], [true, 'native'], [true, 'all-unsupported'], [true, 'prepared-generation'], [true, 'pressure']]) {
        const route = { provider: chainRoute.provider, model: nativeRoute.provider + '/' + nativeRoute.model }
        const { ctx, agent, adapter } = await start('dvr-native-tool-update-' + declared + '-' + mixed, true, { ...route, maxTokens: 17 }, mixed === 'all-unsupported' ? [httpRoute, noToolUpdate] : mixed ? [httpRoute, noToolUpdate, nativeRoute] : [nativeRoute], undefined, mixed === 'pressure' ? 65536 : 256000)
        const chainFixture = ctx.llm.registration(chainRoute.provider).adapter
        if (declared) {
          const resolveModel = chainFixture.resolveModel
          chainFixture.resolveModel = async function (...args) {
            return { ...await resolveModel.apply(this, args), toolUpdate: 'in-history' }
          }
        }
        assert.equal((await ctx.llm.resolveModelInfo(route.provider, route.model)).toolUpdate,
          declared ? 'in-history' : undefined)
        noteTool(ctx, 'fixture_base')
        let rawReady = false
        let preparedGenerationSeen = 0
        const candidates = mixed === 'all-unsupported' ? [httpRoute, noToolUpdate] :
          mixed === 'native' ? [noToolUpdate, nativeRoute] :
            mixed === 'http' ? [httpRoute, nativeRoute] : [nativeRoute]
        assert.equal((await ctx.llm.resolveModelInfo(noToolUpdate.provider, noToolUpdate.model)).toolUpdate, undefined)
        const run = text => withVisionExecutionOrder(rawReady ? candidates : mixed === 'all-unsupported' ? [noToolUpdate] : [nativeRoute], () => runTurn(agent, text))
        respond = () => messagesSse(nativeText('Fixture initial declaration baseline.'))
        await run('Start the fixture session.')
        assert.deepEqual(requests.splice(0).map(row => row.path), ['/native/v1/messages'])
        const ownerBefore = assistant(agent).at(-1)
        assert.ok(ownerBefore)
        const durableSourceBefore = structuredClone(ownerBefore.source)
        assert.deepEqual(currentAttribution({ source: durableSourceBefore }), route)
        const headerOwner = () => {
          const { provider, model } = agent.session.requestHeader().config
          return { provider, model }
        }
        const headerBefore = headerOwner()
        assert.deepEqual(headerBefore, route)
        let executed = 0
        noteTool(ctx, 'fixture_dynamic', async ({ token }) => {
          executed++
          return 'Fixture used ' + token
        })
        const raw = []
        let captured
        if (mixed === 'prepared-generation') {
          assert.equal((await ctx.llm.resolveModelInfo(nativeRoute.provider, nativeRoute.model)).toolUpdate, 'in-history')
          const originalPrepare = adapter.prepareCall
          adapter.prepareCall = async function (...args) {
            const picked = await originalPrepare.apply(this, args)
            if (!rawReady) return picked
            preparedGenerationSeen++
            return { ...picked, model: { ...picked.model, toolUpdate: undefined } }
          }
        }

        const stop = ctx.on('llm/stream', (options, next) => {
          if (options.provider === route.provider && llm.isAgentLoopRequest(options)) {
            const matching = (options.toolHistory?.updates ?? []).filter(update =>
              update.additions.some(tool => tool.name === 'fixture_dynamic'))
            assert.equal(matching.length, 1)
            const id = matching[0].messageId
            assert.ok(options.messages.some(message => message.role === 'developer' && message.id === id))
            raw.push(id)
            captured = options
          }
          return next()
        })
        try {
          respond = ({ path, body }) => {
            assert.equal(path, '/native/v1/messages')
            assert.equal(body.model, nativeRoute.model)
            if (hasWireBlocks(body, 'tool_result')) return messagesSse(nativeText('Fixture dynamic continuation.'))
            return messagesSse(nativeCall('fixture_dynamic', { token: 'blue' }), 'tool_use')
          }
          rawReady = true
          const turn = await run('Use the newly added fixture tool.')
          if (mixed === 'all-unsupported' || mixed === 'prepared-generation') {
            if (mixed === 'prepared-generation') assert.ok(preparedGenerationSeen > 0)
            assert.equal(executed, 0)
            assert.equal(raw.length, 1)
            assert.deepEqual(requests, [])
            assert.match(JSON.stringify(turn), /cannot preserve the active Host tool update in history/)
            assert.deepEqual(headerOwner(), headerBefore)
            assert.deepEqual(blocked, [])
            console.log(JSON.stringify({ singleNativeToolUpdate: { declared, mixed, nativeCalls: 0, refused: true } }))
            continue
          }
          assert.equal(executed, 1)
          assert.equal(raw.length, 2, 'both raw Agent requests retain the authoritative update')
          assert.equal(raw[1], raw[0], 'continuation retains the same persisted update ID')
          const durableUpdates = agent.session.snapshotEvents().filter(event =>
            event.type === 'developer/message' && event.data.message.id === raw[0])
          assert.equal(durableUpdates.length, 1, 'one durable update is shared by both calls')
          assert.deepEqual(headerOwner(), headerBefore)
          assert.deepEqual(assistant(agent).find(message => message.id === ownerBefore.id)?.source, durableSourceBefore)
          assert.ok(assistant(agent).every(message => {
            const owner = currentAttribution(message)
            return owner.provider === route.provider && owner.model === route.model
          }), 'the experiment never transfers durable assistant ownership')
          const wire = requests.splice(0)
          assert.deepEqual(wire.map(row => row.path), ['/native/v1/messages', '/native/v1/messages'])
          assert.deepEqual(wire.map(row => row.body.max_tokens), [17, 17])
          const firstPrefix = wire[0].body.messages.slice(0, 2)
          assert.ok(JSON.stringify(firstPrefix).includes('Start the fixture session.'))
          assert.ok(JSON.stringify(firstPrefix).includes('Fixture initial declaration baseline.'))
          assert.deepEqual(wire[1].body.messages.slice(0, 2), firstPrefix)

          assert.deepEqual(wire.map(row => wireBlocks(row.body).filter(block =>
            block.type === 'tool_addition' && block.tool.name === 'fixture_dynamic').length), declared ? [1, 1] : [0, 0])
          assert.ok(wireBlocks(wire[1].body).some(block => block.type === 'tool_result' &&
            block.tool_use_id === 'fixture_call_1' && JSON.stringify(block.content).includes('Fixture used blue')))
          assert.deepEqual(thinkingSignatures(wire[1].body), [undefined],
            'Chain declaration capability does not transfer native replay ownership')
          if (mixed === 'pressure') {
            const updatePos = captured.messages.findIndex(message => message.role === 'developer' && message.id === raw[0])
            assert.ok(updatePos >= 0)
            const messages = captured.messages.slice()
            messages.splice(updatePos + 1, 0, llm.createUserMessage({ content: [{ type: 'text', text: 'x'.repeat(160000) }] }))
            assert.ok(messages.slice(updatePos + 2).some(msg => msg.role === 'assistant' && msg.content.some(block =>
              block.type === 'tool-call' && block.id === 'fixture_call_1')))
            assert.ok(messages.slice(updatePos + 2).some(msg => msg.role === 'tool' && msg.toolCallId === 'fixture_call_1'))
            const { trimMessagesToBudget } = await import('../lib/core-primitives.js')
            const trimmed = trimMessagesToBudget(messages, 32768)
            assert.ok(!trimmed.some(msg => msg.id === raw[0]))
            assert.ok(trimmed.some(msg => msg.role === 'assistant' && msg.content.some(block =>
              block.type === 'tool-call' && block.id === 'fixture_call_1')))
            assert.ok(trimmed.some(msg => msg.role === 'tool' && msg.toolCallId === 'fixture_call_1'))
            const handle = await ctx.llm.prepareCall({ ...route, maxTokens: 17 })
            const result = await withVisionExecutionOrder([nativeRoute], () => Array.fromAsync(handle.stream({
              ...captured, ...handle.config, messages,
            })))
            assert.deepEqual(requests, [])
            assert.equal(result.some(chunk => chunk.type === 'usage' || chunk.type === 'text-delta'), false)
            assert.match(result.at(-1).reason.failure.message, /context window budget cannot preserve the active Host tool update/)
            console.log(JSON.stringify({ pressureUpdateRejectedBeforeWire: true }))
          }
          assert.deepEqual(blocked, [])
          console.log(JSON.stringify({ singleNativeToolUpdate: { declared, mixed, sameDurableUpdate: raw[0] === raw[1],
            owner: headerBefore, nativeCalls: wire.length,
            wireUpdates: wire.map(row => wireBlocks(row.body).filter(block => block.type === 'tool_addition').length) } }))
        } finally {
          stop()
        }
      }
    } finally {
      respond = priorRespond
    }
  }

  // Test-only parity prototype: intercept exactly the nested native candidate
  // with its real Agent inputs. No production branch or candidate-admission rule changes.
  async function nativePrepareParity(mode) {
    const target = { provider: chainRoute.provider, model: nativeRoute.provider + '/' + nativeRoute.model }
    const files = new deepseek.DeepSeekFileStore({
      index: new deepseek.DeepSeekUploadIndex(join(home, 'native-parity-files-' + mode + '.json')),
    })
    const { ctx, adapter, agent } = await start('dvr-native-prepare-parity-' + mode, true,
      { ...target, maxTokens: 17 }, [nativeRoute], files)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    const attachment = await ctx.attachments.saveImage({ data: png, mediaType: 'image/png' })
    const imageTarget = adapter.imageRequestTarget(nativeRoute.provider, nativeRoute.model, attachment)
    const version = await ctx.attachments.readImageRequest(attachment, imageTarget)
    const attachmentPrefix = String(version.attachment.attachmentId).slice('sha256:'.length, 'sha256:'.length + 16)
    const variantPrefix = String(version.variantId).slice('sha256:'.length, 'sha256:'.length + 8)
    const extension = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp', 'image/gif': 'gif' }[version.mediaType]
    assert.ok(extension)
    const fileFixture = {
      mediaType: version.mediaType, byteLength: version.data.byteLength,
      expectedBytes: Buffer.from(version.data).toString('base64'),
      expectedFilename: 'dsh-' + attachmentPrefix + '-' + variantPrefix + '.' + extension,
      expiry: deepseek.DEFAULT_FILE_EXPIRY_SECONDS,
      idPrefix: 'fixture-parity-' + mode + '-', uploads: [], order: [],
    }
    requests.splice(0)
    let executions = 0
    noteTool(ctx, 'fixture_parity', async ({ token }) => { executions++; return 'parity fixture: ' + token })
    const controls = value => Object.fromEntries(['maxTokens', 'temperature', 'stop', 'reasoningEffort']
      .filter(field => Object.hasOwn(value, field)).map(field => [field, value[field]]))
    const frames = []
    const outer = []
    const preparedReceipt = []
    const emitted = []
    const reentries = []
    let nestedInput
    const stopObserver = ctx.on('llm/stream', (options, next) => {
      if (options.provider === target.provider) {
        outer.push({ ...currentAttribution({ source: options }), maxTokens: options.maxTokens,
          agentLoop: llm.isAgentLoopRequest(options) })
      }
      if (options.provider !== nativeRoute.provider || options.model !== nativeRoute.model) return next()
      if (nestedInput !== undefined) {
        reentries.push({
          sameRequest: options === nestedInput,
          sameSignal: options.signal === nestedInput.signal,
          agentLoop: llm.isAgentLoopRequest(options),
          frozen: Object.isFrozen(options),
        })
        return next()
      }
      const saw = {
        ...currentAttribution({ source: options }),
        controls: controls(options),
        tools: toolNames(options.tools),
        historyPresent: options.toolHistory !== undefined,
        historyTools: toolNames(options.toolHistory?.tools),
        updates: (options.toolHistory?.updates ?? []).map(update => toolNames(update.additions)),
        hasToolResult: options.messages.some(message => message.role === 'tool'),
        hasImage: options.messages.some(message => message.content.some(block => block.type === 'image' && block.offloaded !== true)),
        signalPresent: options.signal instanceof AbortSignal,
        agentLoop: llm.isAgentLoopRequest(options),
        frozen: Object.isFrozen(options),
        purpose: options.purpose,
      }
      frames.push(saw)
      return (async function* () {
        let stream
        if (mode === 'current') stream = next()
        else {
          assert.equal(nestedInput, undefined)
          nestedInput = options
          try {
            if (mode === 'reentered') {
              // Run the extra waterfall with exactly the original input.
              // This controls for observer/middleware interference separately
              // from capturing the candidate with prepareCall.
              stream = ctx.llm.stream(options)
            } else {
              assert.equal(mode, 'prepared')
              const candidate = await ctx.llm.prepareCall({ ...nativeRoute, ...controls(options) }, options.signal)
              preparedReceipt.push({ config: candidate.config, defaults: candidate.adapterDefaults,
                inputModalities: candidate.inputModalities })
              stream = candidate.stream({ ...options, ...candidate.config })
            }
          } catch (error) {
            nestedInput = undefined
            throw error
          }
        }
        const trace = []
        try {
          for await (const chunk of stream) {
            if (chunk.type === 'usage') trace.push({ type: 'usage', usage: chunk.usage })
            if (chunk.type === 'finish') trace.push({ type: 'finish', kind: chunk.reason.kind, code: chunk.reason.failure?.code })
            yield chunk
          }
        } finally {
          nestedInput = undefined
          emitted.push(trace)
        }
      })()
    })
    respond = ({ path, body }) => {
      assert.equal(path, '/native/v1/messages', 'parity probe never uses other transport')
      if (hasWireBlocks(body, 'tool_result')) return messagesSse(nativeText('Native parity continuation.'))
      return messagesSse(nativeCall('fixture_parity', { token: 'blue' }), 'tool_use')
    }
    try {
      assert.equal(parityFiles, undefined, 'each mode owns a separate in-memory Files fixture')
      parityFiles = fileFixture
      await withVisionExecutionOrder([nativeRoute], () => runTurn(agent, 'Use fixture parity tool for this image.', attachment))
      assert.equal(executions, 1)
      assert.equal(outer.length, 2)
      assert.ok(outer.every(row => row.agentLoop && row.maxTokens === 17 &&
        row.provider === target.provider && row.model === target.model))
      assert.equal(frames.length, 2)
      assert.equal(frames[0].hasToolResult, false)
      assert.equal(frames[1].hasToolResult, true)
      assert.ok(frames.every(row => row.hasImage && row.signalPresent && row.tools.includes('fixture_parity')))
      assert.deepEqual(requests.map(row => row.path), ['/native/v1/messages', '/native/v1/messages'])
      const wire = requests.splice(0).map(({ body }) => ({
        model: body.model,
        maxTokens: body.max_tokens,
        temperature: body.temperature,
        stop: body.stop_sequences,
        thinking: body.thinking,
        toolNames: toolNames(body.tools),
        toolCalls: wireBlocks(body).filter(block => block.type === 'tool_use').map(block => block.id),
        toolResults: wireBlocks(body).filter(block => block.type === 'tool_result').map(block => block.tool_use_id),
        fileSource: wireBlocks(body).filter(block => block.type === 'image').map(block => ({
          type: block.source?.type,
          owned: fileFixture.uploads.some(row => row.matched && row.id === block.source?.file_id),
          firstUpload: block.source?.file_id === fileFixture.uploads[0]?.id,
        })),
        signatures: thinkingSignatures(body),
      }))
      const filesEvidence = { mode, order: fileFixture.order, uploads: fileFixture.uploads.map(row => row.matched),
        wire: wire.map(row => row.fileSource), foreignAttempts: blocked.length }
      console.log(JSON.stringify({ nativeParityFiles: filesEvidence }))
      assert.deepEqual(wire[1].toolCalls, ['fixture_call_1'])
      assert.deepEqual(wire[1].toolResults, ['fixture_call_1'])
      assert.equal(emitted.length, 2)
      assert.deepEqual(emitted.map(trace => trace.filter(entry => entry.type === 'finish').map(entry => entry.kind)),
        [['tool-calls'], ['stop']])
      assert.ok(emitted.every(row => row.some(entry => entry.type === 'usage' &&
        (entry.usage?.inputTokens > 0 || entry.usage?.outputTokens > 0 || entry.usage?.totalTokens > 0))))
      const attribution = assistant(agent).map(currentAttribution)
      assert.deepEqual(attribution, [target, target])
      return { outer, frames, emitted, wire, attribution, preparedReceipt, reentries,
        fileStage: { order: fileFixture.order, uploads: fileFixture.uploads.map(row => row.matched) } }
    } finally {
      parityFiles = undefined
      stopObserver()
    }
  }
  const parity = {
    current: await nativePrepareParity('current'),
    reentered: await nativePrepareParity('reentered'),
    prepared: await nativePrepareParity('prepared'),
  }
  assert.deepEqual(blocked, [], 'all parity variants must stay fixture-only')
  for (const [mode, receipt] of Object.entries(parity)) {
    assert.deepEqual(receipt.fileStage.uploads, [true], mode + ': one byte-exact fixture Files upload')
    assert.deepEqual(receipt.fileStage.order, ['files', 'messages', 'messages'], mode + ': reuse without extra Files upload')
    assert.deepEqual(receipt.wire.map(row => row.fileSource), [
      [{ type: 'file', owned: true, firstUpload: true }],
      [{ type: 'file', owned: true, firstUpload: true }],
    ], mode + ': both Messages requests reference that mode’s acknowledged upload')
  }
  function nativeShape({ preparedReceipt, reentries, ...value }) { return value }
  console.log(JSON.stringify({ nativeCandidatePrepareParity: parity, actualStockHostCommit: observedHostCommit }))
  if (process.env.DVR_B_CHAIN_CAP_PROBE === '1') {
    const capTarget = { provider: chainRoute.provider, model: nativeRoute.provider + '/' + nativeRoute.model }
    const { ctx } = await start('dvr-chain-explicit-cap-probe', true, capTarget, [nativeRoute])
    const adapter = ctx.llm.registration(chainRoute.provider).adapter
    const originalStream = adapter.stream
    const seen = []
    let currentStage
    const capOf = options => ({ present: Object.hasOwn(options, 'maxTokens'), value: options.maxTokens ?? null })
    const stop = ctx.on('llm/stream', (options, next) => {
      if (options.provider === nativeRoute.provider) seen.push({ stage: currentStage, boundary: 'native-entry', ...capOf(options) })
      return next()
    })
    adapter.stream = function (options) {
      seen.push({ stage: currentStage, boundary: 'chain-adapter', ...capOf(options) })
      return originalStream.call(this, options)
    }
    const priorRespond = respond
    const capReceipts = []
    try {
      respond = ({ path }) => {
        assert.equal(path, '/native/v1/messages')
        return messagesSse(nativeText('Fixture cap control.'))
      }
      assert.deepEqual(requests, [])
      for (const cap of [undefined, 17, 4096]) {
        currentStage = cap ?? 'omitted'
        const signal = new AbortController().signal
        const prepared = await ctx.llm.prepareCall({
          ...capTarget, ...(cap === undefined ? {} : { maxTokens: cap }),
          ...(cap === 17 ? { temperature: 0, stop: ['  literal end  ', 'second end'] } : {}),
        }, signal)
        assert.equal(prepared.config.maxTokens, cap)
        const preparedCap = capOf(prepared.config)
        assert.equal(prepared.adapterDefaults.maxTokens, undefined)
        const events = await withVisionExecutionOrder([nativeRoute], () => Array.fromAsync(prepared.stream({
          ...prepared.config, signal, messages: [llm.createUserMessage({
            source: { kind: 'user' }, content: [{ type: 'text', text: 'Fixture cap ' + currentStage }],
          })],
        })))
        assert.equal(events.at(-1)?.reason?.kind, 'stop')
        const requestsForStage = requests.splice(0)
        assert.equal(requestsForStage.length, 1)
        assert.equal(requestsForStage[0].body.model, nativeRoute.model)
        assert.equal(requestsForStage[0].body.temperature, cap === 17 ? 0 : undefined)
        assert.deepEqual(requestsForStage[0].body.stop_sequences, cap === 17 ? ['  literal end  ', 'second end'] : undefined)
        capReceipts.push({ stage: currentStage, prepared: preparedCap, wireMaxTokens: requestsForStage[0].body.max_tokens })
      }
      assert.deepEqual(seen.map(({ stage, boundary }) => [stage, boundary]), [
        ['omitted', 'chain-adapter'], ['omitted', 'native-entry'],
        [17, 'chain-adapter'], [17, 'native-entry'],
        [4096, 'chain-adapter'], [4096, 'native-entry'],
      ])
      assert.equal(capReceipts[0].wireMaxTokens, 1024, 'omitted cap keeps native defaults')
      assert.equal(capReceipts[1].wireMaxTokens, 17, 'explicit Chain cap must reach native Messages')
      assert.equal(seen.find(row => row.stage === 17 && row.boundary === 'native-entry')?.value, 17)
      assert.deepEqual(parity.current.wire.map(row => row.maxTokens), [17, 17], 'Agent Chain cap reaches every native step')
      assert.deepEqual(blocked, [])
      console.log(JSON.stringify({ directChainCapTrace: { seen, wire: capReceipts },
        agentChainCapTrace: { outer: parity.current.outer.map(capOf),
          nested: parity.current.frames.map(frame => capOf(frame.controls)),
          wire: parity.current.wire.map(row => row.maxTokens) } }))
    } finally {
      if (adapter.stream !== originalStream) adapter.stream = originalStream
      stop()
      respond = priorRespond
    }
  }
  assert.equal(parity.current.reentries.length, 0)
  assert.equal(parity.reentered.reentries.length, 2)
  assert.equal(parity.prepared.reentries.length, 2)
  assert.ok(parity.reentered.reentries.every(row => row.sameRequest && row.sameSignal))
  assert.ok(parity.prepared.reentries.every(row => !row.sameRequest && row.sameSignal))
  assert.deepEqual(parity.prepared.reentries.map(({ agentLoop, frozen }) => ({ agentLoop, frozen })),
    parity.reentered.reentries.map(({ agentLoop, frozen }) => ({ agentLoop, frozen })),
    'prepared prototype changed nested Agent identity or freeze state relative to reentry control')
  assert.equal(parity.prepared.preparedReceipt.length, 2)
  assert.ok(parity.prepared.preparedReceipt.every(row => row.inputModalities.includes('image')))
  assert.deepEqual(nativeShape(parity.reentered), nativeShape(parity.current),
    'the extra waterfall alone changes this fixture; do not attribute those differences to preparation')
  assert.deepEqual(nativeShape(parity.prepared), nativeShape(parity.reentered),
    'candidate preparation changes actual native dispatch with the waterfall count controlled')

  console.log(JSON.stringify({
    hostVersion: pkg.version, expectedHostPin: pin.sha, network: 'fixture-only', interceptedUpdateReads: updateReads,
    defaultToolsFirst: { chatRoute: toolsFirstRoute, upstreamChat: textRoute, auxiliaryReceivedPixels: true, auxiliaryReceivedSchemas: false, signedStopReplayPreserved: true, signedToolCallReplayOnContinuation: twinToolReplayPreserved },
    healthyHttpChainCandidate: { hostDeclaredTools: toolNames(incoming[0].tools), wireDeclaredTools: false, nativeCandidateInvoked: false },
    httpFailureNativeFallback: {
      schemas: toolNames(fallbackFirst.tools), executedTools: 1, toolCallAndResultPreserved: true,
      httpDispatchedAfterToolResult: false, httpOnlyRefusedRetainedAndOrphanResult: true,
      rawUpdates: incoming[1].toolHistory.updates.length, nativeWireUpdates: 0,
      storedSource: currentAttribution(saved), storedReplayModel: saved.source.replayState.response.model,
      nativeSignatureOnContinuation: false, durableReplayUnmodified: true,
    },
    directNativeControl: { route: nativeRoute, executedTools: 1, wireUpdates: 1, nativeSignatureOnContinuation: true },
    directHttpSelection: { route: httpRoute, wireDeclaredTools: false, nativeCandidateInvoked: false },
  }))
} finally {
  try {
    for (const handle of handles.reverse()) await handle.dispose()
  } finally {
    try {
      for (const ctx of contexts.reverse()) await ctx.fiber.dispose()
    } finally {
      globalThis.fetch = originalFetch
      await rm(home, { recursive: true, force: true })
    }
  }
}
