// One ordinary native conversation: retained image, scoped local echo,
// and later same-owner text. Real Host/public adapter with in-process replies only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const args = process.argv.slice(2)
const addToolAfterSettlement = args.length === 1 && args[0] === '--registry-addition'
assert.ok(args.length === 0 || addToolAfterSettlement, 'unexpected native visual fixture arguments')
const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'choose pinned source or exact packaged backend')
assert.ok(!anchor || process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1',
  'packaged Node-only mode, not Desktop launch')
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const requireHost = createRequire(manifest)
const { version: hostVersion } = requireHost(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const load = (name, path) => import(pathToFileURL(anchor
  ? requireHost.resolve('@deepseek-ai/' + name)
  : join(resolve(source), path)).href)
const home = await mkdtemp(join(tmpdir(), 'dvr-retained-native-echo-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://fixture.invalid'
const { version: dvrVersion } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

const route = { provider: 'fixture-native-visual-owner', model: 'fixture-native-visual' }
const origin = 'https://fixture.invalid'
const base = origin + '/single-visual/v1'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const fileId = 'file_fixture_retained_image'
const echo = 'fixture_echo'
const callId = 'fixture_retained_image_echo'
const echoed = 'echo: blue'
const firstAnswer = 'Echo complete.'
const followupAnswer = 'The earlier image and completed echo remain in this conversation.'
const toolMark = 'fixture-native-tool-marker'
const stopMark = 'fixture-native-stop-marker'
const addedTool = 'fixture_uppercase'
const addedCall = 'fixture_retained_image_uppercase'
const addedMark = 'fixture-native-uppercase-marker'
const addedAnswer = 'Uppercase complete.'
const requests = [], dispatch = [], history = [], uploadProof = []
const net = { connect: 0, listen: 0, otherFetch: 0 }
let updates = 0, tools = 0, addedRuns = 0
let expectedImage, ctx, handle
const originalFetch = globalThis.fetch
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
Socket.prototype.connect = function () {
  net.connect++
  throw new Error('this fixture does not connect over a socket')
}
Server.prototype.listen = function () {
  net.listen++
  throw new Error('this fixture does not open a server')
}

const sse = (blocks, reason = 'end_turn') => new Response([
  { type: 'message_start', message: { usage: { input_tokens: 15 } } },
  ...blocks.flatMap((content_block, index) => [
    { type: 'content_block_start', index, content_block }, { type: 'content_block_stop', index },
  ]),
  { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 4 } },
  { type: 'message_stop' },
].map(row => 'data: ' + JSON.stringify(row) + '\n\n').join(''),
{ headers: { 'content-type': 'text/event-stream' } })
const textBlock = text => ({ type: 'text', text })
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : undefined
  const method = init?.method ?? request?.method ?? 'GET'
  const url = String(request?.url ?? input)
  if (method === 'GET' && url === origin + '/dsh-vision-router/latest') {
    updates++
    return Response.json({ version: dvrVersion })
  }
  if (method === 'POST' && url === base + '/files') {
    const form = init?.body ?? await request.formData()
    assert.ok(form instanceof FormData)
    const image = form.get('file')
    assert.ok(image instanceof Blob)
    const bytes = Buffer.from(await image.arrayBuffer())
    assert.ok(expectedImage, 'normalization expectation must already be computed')
    assert.deepEqual([hash(bytes), bytes.length, image.type], expectedImage,
      'actual synthetic Files bytes match the retained Host normalized ref')
    uploadProof.push('normalized-retained-image')
    dispatch.push('files')
    return Response.json({
      id: fileId, type: 'file', mime_type: image.type, size_bytes: bytes.length,
      created_at: new Date().toISOString(), filename: image.name,
    })
  }
  if (method === 'POST' && url === base + '/messages') {
    requests.push(JSON.parse(init?.body ?? await request.text()))
    dispatch.push('messages')
    if (requests.length === 1) return sse([
      { type: 'thinking', thinking: 'One ordinary echo.', signature: toolMark },
      { type: 'tool_use', id: callId, name: echo, input: { phrase: 'blue' } },
    ], 'tool_use')
    if (requests.length === 2) return sse([
      { type: 'thinking', thinking: 'The ordinary echo finished.', signature: stopMark },
      textBlock(firstAnswer),
    ])
    if (requests.length === 3) {
      if (!addToolAfterSettlement) return sse([textBlock(followupAnswer)])
      return sse([
        { type: 'thinking', thinking: 'One newly offered uppercase tool.', signature: addedMark },
        { type: 'tool_use', id: addedCall, name: addedTool, input: { phrase: 'mint' } },
      ], 'tool_use')
    }
    assert.ok(addToolAfterSettlement && requests.length === 4, 'only the specified native request sequence')
    return sse([textBlock(addedAnswer)])
  }
  net.otherFetch++
  throw new Error('only fixture-local Files, Messages and update stub are allowed')
}

try {
  const [{ Context }, llm, deepseek, { default: SessionStore }, { default: Projection },
    { default: System }, Tools, NativeTools, { default: Agents }, { default: AgentLoop },
    { default: Attachments }, { default: Typert }, { default: Remote }, dvr] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    load('dsh-llm', 'packages/llm/llm/src/index.ts'),
    load('dsh-llm-deepseek', 'packages/llm/llm-deepseek/src/index.ts'),
    load('dsh-session-store', 'packages/core/session-store/src/index.ts'),
    load('dsh-session-projection', 'packages/session/session-projection/src/index.ts'),
    load('dsh-system-prompt', 'packages/core/system-prompt/src/index.ts'),
    load('dsh-tools', 'packages/core/tools/src/index.ts'),
    load('dsh-tool-registry-native', 'packages/core/tool-registry-native/src/index.ts'),
    load('dsh-agent', 'packages/core/agent/src/index.ts'),
    load('dsh-agent-loop', 'packages/core/agent-loop/src/index.ts'),
    load('dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts'),
    load('dsh-typert-registry', 'packages/typert/registry/src/index.ts'),
    load('dsh-api-remote-access', 'packages/api/remote-access/src/index.ts'),
    import('../lib/public-entry.js'),
  ])
  ctx = new Context()
  for (const plugin of [Typert, Remote, llm.default, SessionStore]) await ctx.plugin(plugin)
  await ctx.plugin((await load('dsh-session-data-persisted', 'packages/session/session-data-persisted/src/index.ts')).default)
  for (const plugin of [Projection, System, Tools.default, NativeTools, Agents, AgentLoop]) await ctx.plugin(plugin)
  await ctx.plugin(Attachments, { dshHome: process.env.DSH_HOME })
  const modalities = ['text', 'image']
  const connection = Object.freeze(deepseek.resolveAdapterOptions({
    baseURL: base, defaultContextWindow: 32768, maxTokens: 512,
    models: [{ id: route.model, inputModalities: modalities, toolUpdate: 'in-history' }],
  }))
  const adapter = new deepseek.DeepSeekAdapter({
    options: () => connection,
    discoverModels: async provider => [{ provider, id: route.model, name: 'Native visual fixture', inputModalities: modalities }],
    resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'native-visual-echo-fixture',
    resolveAttachments: () => ctx.attachments,
    prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
  })
  ctx.llm.registerAdapter([route.provider], adapter)
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({
      routing: false, tool: false, autoWrapProviders: false, wrappedProviders: [],
      backgroundBenchmarking: 'off', freeFallback: false, providers: [], httpProviders: [],
    }))
  } })
  assert.ok(!ctx.llm.listProviders().some(row => row.id === 'vision-chain'))
  const resolved = await ctx.llm.resolveModelInfo(route.provider, route.model)
  assert.deepEqual(resolved.inputModalities, modalities)
  assert.equal(resolved.toolUpdate, 'in-history')

  ctx.tools.register(Tools.defineTool({
    name: echo, description: 'Echo one plain, harmless fixture word.',
    parameters: { phrase: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [textBlock(value)] },
    execute: async ({ phrase }) => {
      tools++
      assert.equal(phrase, 'blue')
      return 'echo: ' + phrase
    },
  }))

  const image = await ctx.attachments.saveImage({ data: png, mediaType: 'image/png' })
  const target = adapter.imageRequestTarget(route.provider, route.model, image)
  const normalized = await ctx.attachments.readImageRequest(image, target)
  expectedImage = [hash(normalized.data), normalized.data.length, normalized.mediaType]
  assert.equal(normalized.attachment.attachmentId, image.attachmentId)
  const imageIds = messages => messages.flatMap(message => message.content)
    .filter(block => block.type === 'image' && block.offloaded !== true)
    .map(block => block.attachment.attachmentId)
  const routeOf = value => ({ provider: value?.provider, model: value?.model })
  ctx.on('llm/stream', (options, next) => {
    assert.deepEqual(routeOf(options), route, 'ordinary prepared owner must stay exact')
    assert.deepEqual(imageIds(options.messages), [image.attachmentId], 'the one fixture image stays retained')
    history.push({ route: routeOf(options), sessionId: options.sessionId })
    return next()
  })
  handle = await ctx.agents.create({
    sessionId: 'retained-native-echo-fixture', agentOptions: route, meta: { cwd: home },
  })
  const { agent } = handle
  const send = async (text, ref) => {
    agent.followup(llm.createUserMessage({
      source: { kind: 'user' }, content: [
        textBlock(text), ...ref === undefined ? [] : [{ type: 'image', attachment: ref }],
      ],
    }))
    await agent.whenIdle()
  }
  const log = () => agent.session.deriveMessages()
  const assistants = () => log().filter(message => message.role === 'assistant')
  await send('Keep this tiny fixture image in our conversation and echo the word blue once.', image)
  assert.equal(requests.length, 2)
  assert.equal(tools, 1)
  assert.ok(requests[0].tools.some(tool => tool.name === echo))
  assert.deepEqual(routeOf(agent.session.requestHeader().config), route)
  assert.deepEqual(imageIds(log()), [image.attachmentId])
  const previous = structuredClone(assistants())
  assert.equal(previous.length, 2)
  assert.deepEqual(previous[1].content.filter(block => block.type === 'text'), [textBlock(firstAnswer)])
  if (addToolAfterSettlement) {
    // Change only the ordinary tool registry after the first turn is idle.
    // Host owns the next ToolSet capture, update log and projection.
    ctx.tools.register(Tools.defineTool({
      name: addedTool, description: 'Capitalize one harmless fixture word.',
      parameters: { phrase: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [textBlock(value)] },
      execute: async ({ phrase }) => {
        addedRuns++
        assert.equal(phrase, 'mint')
        return phrase.toUpperCase()
      },
    }))
    await agent.whenIdle()
    assert.equal(requests.length, 2, 'registry addition dispatches nothing by itself')
    assert.equal(addedRuns, 0)
    await send('Keep our earlier image and use the newly available uppercase tool once on the word mint.')
  } else {
    await send('Acknowledge the earlier image and echo; do not call another tool.')
  }
  const messagesCount = addToolAfterSettlement ? 4 : 3
  assert.equal(tools, 1)
  assert.equal(addedRuns, addToolAfterSettlement ? 1 : 0)
  assert.deepEqual(dispatch, ['files', ...Array(messagesCount).fill('messages')])
  assert.deepEqual(uploadProof, ['normalized-retained-image'])
  assert.equal(history.length, messagesCount)
  assert.ok(history.every(entry => entry.sessionId === agent.session.id))
  assert.deepEqual(routeOf(agent.session.requestHeader().config), route)
  assert.deepEqual(imageIds(log()), [image.attachmentId])
  const after = assistants()
  assert.equal(after.length, messagesCount)
  assert.ok(isDeepStrictEqual(after.slice(0, 2), previous), 'committed first-turn history is untouched')
  assert.ok(after.every(message => isDeepStrictEqual(routeOf(message.source), route)))
  assert.deepEqual(after.at(-1).content, [textBlock(addToolAfterSettlement ? addedAnswer : followupAnswer)])

  const blocks = body => body.messages.flatMap(message => message.content)
  for (const body of requests) {
    assert.equal(body.model, route.model)
    assert.deepEqual(blocks(body).filter(block => block.type === 'image').map(block => block.source),
      [{ type: 'file', file_id: fileId }], 'the same provider-side reference is carried on each synthetic request')
  }
  const signatures = body => blocks(body).filter(block => block.type === 'thinking').map(block => block.signature)
  assert.ok(isDeepStrictEqual(signatures(requests[1]), [toolMark]))
  assert.ok(isDeepStrictEqual(signatures(requests[2]), [toolMark, stopMark]))
  if (addToolAfterSettlement) assert.ok(isDeepStrictEqual(signatures(requests[3]), [toolMark, stopMark, addedMark]))
  for (const [index, body] of requests.entries()) {
    if (index === 0) continue
    const calls = blocks(body).filter(block => block.type === 'tool_use')
    const results = blocks(body).filter(block => block.type === 'tool_result')
    const expected = index === 3 ? [callId, addedCall] : [callId]
    assert.deepEqual(calls.map(block => block.id), expected)
    assert.deepEqual(results.map(block => block.tool_use_id), expected)
    assert.ok(JSON.stringify(results[0].content).includes(echoed))
    if (index === 3) assert.ok(JSON.stringify(results[1].content).includes('MINT'))
  }

  let registryAddition
  if (addToolAfterSettlement) {
    const updates = agent.session.toolHistory().updates.filter(update =>
      update.additions.some(definition => definition.name === addedTool))
    assert.equal(updates.length, 1, 'one Host-folded schema addition')
    assert.ok(log().some(message => message.id === updates[0].messageId && message.role === 'developer'),
      'update belongs to an actual developer-history record')
    for (const body of requests.slice(2)) {
      assert.equal(body.tools.find(definition => definition.name === addedTool)?.defer_loading, true)
      const additions = blocks(body).filter(block => block.type === 'tool_addition' && block.tool.name === addedTool)
      assert.equal(additions.length, 1, 'deferred addition is projected on actual native wire')
    }
    assert.ok(requests.slice(0, 2).every(body => !(body.tools ?? []).some(tool => tool.name === addedTool)))
    registryAddition = { hostLoggedUpdates: 1, deferredOnBothWires: true, newToolRuns: addedRuns,
      sameRetainedRefAndEarlierToolPair: true }
  }
  assert.deepEqual(net, { connect: 0, listen: 0, otherFetch: 0 })
  console.log(JSON.stringify({
    hostVersion, ...(anchor ? {} : { sourcePin: pin.sha }), packagedHost: Boolean(anchor), nativeRoute: route,
    legacyWholeTurn: false, dvrVisualTool: false, nativeMessagesRequests: history.length, oneInputImage: true,
    bytesMatchHostNormalization: true, syntheticFilesRequests: uploadProof.length,
    sameRetainedReferenceAcrossAllRequests: true, echoedLocally: tools,
    callResultAndNativeReplayIntact: true, sameSessionAndOwner: true, priorSourcePreserved: true,
    ...(registryAddition ? { registryAddition } : {}),
    syntheticOnly: true, net, inProcessUpdateReads: updates,
  }))
} finally {
  try {
    if (handle) await handle.dispose()
    if (ctx) await ctx.fiber.dispose()
  } finally {
    globalThis.fetch = originalFetch
    Socket.prototype.connect = originalConnect
    Server.prototype.listen = originalListen
    await rm(home, { recursive: true, force: true })
  }
}
