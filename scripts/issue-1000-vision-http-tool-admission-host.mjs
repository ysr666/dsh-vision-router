// #1000 Phase B tool admission and remaining replay boundaries. Run against the
// exact current Host source pin with its dependencies and built DVR runtime.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'DSH_SOURCE_ROOT required')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = file => import(pathToFileURL(join(root, file)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const pin = readCurrentHostPin()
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
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrPkg.version })
  }
  if (url.origin !== fixtureOrigin || method !== 'POST' ||
      !['/native/v1/messages', '/vision/v1/chat/completions'].includes(url.pathname)) {
    blocked.push({ origin: url.origin, path: url.pathname, method })
    throw new Error('fixture forbids all real network requests')
  }
  const body = JSON.parse(init?.body ?? await input.text())
  const entry = { path: url.pathname, body }
  requests.push(entry)
  return respond(entry)
}

try {
  const [
    { Context }, llm, deepseek, toolsContract, { default: Sessions }, { default: Projection },
    { default: SystemPrompt }, { default: Tools }, NativeToolExecutor,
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
    host('packages/core/tool-executor-native/src/index.ts'),
    host('packages/core/agent/src/index.ts'),
    host('packages/core/agent-loop/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    import('../lib/public-entry.js'),
    import('../lib/vision-execution-order.js'),
  ])

  const createAgent = async (ctx, sessionId, agentOptions) => {
    const handle = await ctx.agents.create({ sessionId, agentOptions })
    handles.push(handle)
    return handle.agent
  }

  const start = async (name, routing, options, providerConfig) => {
    const ctx = new Context()
    contexts.push(ctx)
    for (const plugin of [TypertRegistry, RemoteAccess, llm.default, Sessions, Projection, SystemPrompt, Tools,
      NativeToolExecutor, AgentRegistry, AgentLoop]) await ctx.plugin(plugin)
    await ctx.plugin(AttachmentLocal, { dshHome: join(home, name) })
    const connection = deepseek.resolveAdapterOptions({
      baseURL: fixtureOrigin + '/native/v1', defaultContextWindow: 256000, maxTokens: 1024,
      models: [
        { id: textRoute.model, inputModalities: ['text'], toolUpdate: 'in-history' },
        { id: nativeRoute.model, inputModalities: ['text', 'image'], toolUpdate: 'in-history' },
      ],
    })
    ctx.llm.registerAdapter([nativeRoute.provider], new deepseek.DeepSeekAdapter({
      options: () => connection,
      resolveAuth: () => Promise.resolve({ headers: {} }),
      resolveUserId: () => 'dvr-http-tools-fixture',
      resolveAttachments: () => ctx.attachments,
      prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
    }))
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
    return { ctx, agent: await createAgent(ctx, name, options) }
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

  // The Chain must only admit text/image-only requests to its legacy HTTP candidate.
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
  const plain = await chain.ctx.llm.prepareCall(chainRoute)
  const plainMessage = llm.createUserMessage({ content: [{ type: 'text', text: 'Plain Chain control.' }] })
  respond = () => openAI('Plain Chain control.')
  const plainChunks = await withVisionExecutionOrder([httpRoute, nativeRoute], () =>
    Array.fromAsync(plain.stream({ ...plain.config, messages: [plainMessage], tools: [] })))
  assert.equal(plainChunks.at(-1)?.reason?.kind, 'stop')
  assert.deepEqual(requests.splice(0).map(row => row.path), ['/vision/v1/chat/completions'])

  const only = await start('dvr-http-chain-only', true, chainRoute, [httpRoute])
  const onlyHandle = await only.ctx.llm.prepareCall(chainRoute)
  const retained = [
    plainMessage,
    { role: 'assistant', source: { kind: 'model', provider: chainRoute.provider, model: chainRoute.model },
      id: 'fixture-history-assistant', content: [{ type: 'tool-call', id: 'fixture-history-call',
        name: 'fixture_base', arguments: '{"token":"blue"}' }] },
    { role: 'tool', source: { kind: 'tool', callId: 'fixture-history-call' }, id: 'fixture-history-result',
      toolCallId: 'fixture-history-call', content: [{ type: 'text', text: 'portable result' }] },
    llm.createUserMessage({ content: [{ type: 'text', text: 'Continue with no active tools.' }] }),
  ]
  for (const messages of [retained]) {
    const events = await Array.fromAsync(onlyHandle.stream({ ...onlyHandle.config, messages, tools: [] }))
    assert.equal(events.at(-1)?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
    assert.match(events.at(-1).reason.failure.message, /vision-http cannot carry Host tool declarations or history/)
    assert.equal(events.some(chunk => chunk.type === 'usage'), false)
    assert.deepEqual(requests, [])
  }

  noteTool(chain.ctx, 'fixture_base')
  const chainTurn = text => withVisionExecutionOrder([httpRoute, nativeRoute], () => runTurn(chain.agent, text))
  respond = () => messagesSse(nativeText('Native preserves the declared schema.'))
  await chainTurn('Answer casually. Do not assert any tool was invoked.')
  assert.deepEqual(requests.map(x => x.path), ['/native/v1/messages'])
  assert.deepEqual(toolNames(requests[0].body.tools), ['fixture_base'])
  assert.deepEqual(toolNames(chain.agent.session.requestHeader().tools), ['fixture_base'])
  assert.deepEqual(toolNames(incoming[0].tools), ['fixture_base'])
  assert.ok(incoming[0].toolHistory && Object.isFrozen(incoming[0].toolHistory))
  assert.deepEqual(currentAttribution(assistant(chain.agent).at(-1)), chainRoute)
  requests.length = 0
  // Feed the real AgentLoop declaration history into a separate prepared
  // whole-turn control with zero current schemas and no retained tool frames.
  const capturedHistory = incoming[0].toolHistory
  assert.ok(Object.isFrozen(capturedHistory) && capturedHistory.tools.length > 0)
  let capturedAtHttpOnlyChain = false
  const stopObserving = only.ctx.on('llm/stream', (options, next) => {
    if (options.provider === chainRoute.provider && options.toolHistory === capturedHistory) {
      assert.deepEqual(options.tools, [])
      assert.deepEqual(options.messages, [plainMessage])
      capturedAtHttpOnlyChain = true
    }
    return next()
  })
  try {
    const historyOnly = await only.ctx.llm.prepareCall(chainRoute)
    const events = await Array.fromAsync(historyOnly.stream({
      ...historyOnly.config, messages: [plainMessage], tools: [], toolHistory: capturedHistory,
    }))
    assert.equal(capturedAtHttpOnlyChain, true, 'stock Host must pass genuine declaration history to the Chain')
    assert.equal(events.at(-1)?.reason?.failure?.code, 'VISION_CHAIN_EXHAUSTED')
    assert.match(events.at(-1).reason.failure.message, /vision-http cannot carry Host tool declarations or history/)
    assert.equal(events.some(chunk => chunk.type === 'usage'), false)
    assert.deepEqual(requests, [])
  } finally {
    stopObserving()
  }


  // Control: direct, exact native route using the same tools and transport.
  // Its own Agent log and subsequent message should authorize native replay.
  const direct = await createAgent(chain.ctx, 'dvr-http-direct-native-control', nativeRoute)
  respond = () => messagesSse(nativeText('Native warm-up.'))
  await runTurn(direct, 'Say hello without invoking a tool.')
  assert.deepEqual(requests.splice(0).map(x => x.path), ['/native/v1/messages'])

  // The native candidate receives the tool-bearing turn without a lossy HTTP
  // attempt. Opaque replay and declaration updates still encounter the
  // intermediate Chain's stock Host boundary.
  let executed = 0
  noteTool(chain.ctx, 'fixture_added', async ({ token }) => {
    executed++
    return 'Native fixture used ' + token
  })
  respond = ({ path, body }) => {
    assert.equal(path, '/native/v1/messages', 'tool-bearing Chain must not attempt HTTP')
    if (hasWireBlocks(body, 'tool_result')) return messagesSse(nativeText('Native fallback continuation.'))
    return messagesSse(nativeCall('fixture_added', { token: 'blue' }), 'tool_use')
  }
  const fallbackTurn = await chainTurn('Use the registered fixture tool.')
  assert.equal(executed, 1, JSON.stringify(fallbackTurn))
  assert.deepEqual(requests.map(x => x.path), [
    '/native/v1/messages', '/native/v1/messages',
  ])
  const [fallbackFirst, fallbackNext] = requests.map(x => x.body)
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
  assert.deepEqual(requests.map(x => x.path), ['/vision/v1/chat/completions'])
  assert.deepEqual(toolNames(directHttp.session.requestHeader().tools), ['fixture_added', 'fixture_base'])
  assert.equal(Object.hasOwn(requests[0].body, 'tools'), false)
  assert.deepEqual(currentAttribution(assistant(directHttp).at(-1)), httpRoute)
  assert.deepEqual(blocked, [])

  console.log(JSON.stringify({
    hostVersion: pkg.version, expectedHostPin: pin.sha, network: 'fixture-only', interceptedUpdateReads: updateReads,
    defaultToolsFirst: { chatRoute: toolsFirstRoute, upstreamChat: textRoute, auxiliaryReceivedPixels: true, auxiliaryReceivedSchemas: false, signedStopReplayPreserved: true, signedToolCallReplayOnContinuation: twinToolReplayPreserved },
    chainToolAdmission: { plainHttpPreserved: true, historyOnlyHttpBlocked: true, hostDeclaredTools: toolNames(incoming[0].tools), httpDispatchesWithTools: 0 },
    nativeFallback: {
      schemas: toolNames(fallbackFirst.tools), executedTools: 1, toolCallAndResultPreserved: true,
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
