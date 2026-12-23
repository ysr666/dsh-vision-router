// Read-only stock Host/DVR characterization; fixture PNG and fixture adapters only.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'set the exact pinned Host source root')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const pin = readCurrentHostPin()
const manifest = join(root, 'packages/llm/llm/package.json')
const hostRequire = createRequire(manifest)
assert.equal(hostRequire(manifest).version, pin.version)
const host = file => import(pathToFileURL(join(root, file)).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-chain-modality-fixture-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://fixture.invalid'
const initialFetch = globalThis.fetch
const attemptedForeignFetches = []
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && ['https://fixture.invalid/dsh-vision-router/latest',
    'https://registry.npmjs.org/dsh-vision-router/latest'].includes(url.href)) return Response.json({ version })
  attemptedForeignFetches.push([method, url.origin, url.pathname])
  throw new Error('Fixture forbids external network')
}
let ctx
try {
  const [{ Context }, llm, { default: TypertRegistry }, { default: RemoteAccess },
    { default: SystemPrompt }, { default: Tools }, { default: AttachmentLocal }, dvr,
    { withVisionExecutionOrder }] = await Promise.all([
    import(pathToFileURL(hostRequire.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    host('packages/core/system-prompt/src/index.ts'),
    host('packages/core/tools/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    import('../lib/public-entry.js'),
    import('../lib/vision-execution-order.js'),
  ])
  const text = { provider: 'fixture-declared-text', model: 'fixture-text' }
  const unknown = { provider: 'fixture-undeclared', model: 'fixture-unknown' }
  const native = { provider: 'fixture-native-image', model: 'fixture-image' }
  const empty = { provider: 'fixture-empty-modalities', model: 'fixture-empty' }
  const small = { provider: 'fixture-small-image', model: 'fixture-small' }
  const candidates = [text, unknown, native, empty, small]
  const ledger = []
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  let stored
  let unavailable
  class FixtureAdapter extends llm.LlmAdapter {
    constructor(pair, modalities) { super(); this.pair = pair; this.modalities = modalities }
    providerInfo(id) { return { id, name: id } }
    async resolveModel(provider, id) {
      assert.deepEqual({ provider, model: id }, this.pair)
      return { provider, id, name: id, ...(this.modalities === undefined ? {} : { inputModalities: this.modalities }),
        ...(id === small.model ? { context: { contextWindow: 65536 } }
          : id === native.model ? { context: { contextWindow: 256000 } } : {}) }
    }
    async listModels(provider) { return [await this.resolveModel(provider, this.pair.model)] }
    async *stream(options) {
      const blocks = options.messages.flatMap(m => m.content)
      const imageBlocks = blocks.filter(b => b.type === 'image' && b.offloaded !== true)
      let retainedBytesMatch = false
      if (imageBlocks.length) {
        const bytes = await ctx.attachments.readImage(imageBlocks[0].attachment)
        retainedBytesMatch = Buffer.from(bytes.data).equals(stored)
      }
      ledger.push({
        route: { provider: options.provider, model: options.model },
        imageCount: imageBlocks.length, retainedBytesMatch,
        textOnlyPlaceholder: blocks.some(b => b.type === 'text' &&
          b.text.startsWith('[image omitted because this model accepts text only; attachment sha256:')),
      })
      if (unavailable === this.pair) {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'synthetic unavailable' } } }
        return
      }
      const answer = this.pair.model
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: answer }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: answer } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx = new Context()
  for (const plugin of [TypertRegistry, RemoteAccess, llm.default]) await ctx.plugin(plugin)
  for (const path of ['packages/core/session-store/src/index.ts','packages/session/session-data-persisted/src/index.ts','packages/session/session-projection/src/index.ts']) await ctx.plugin((await host(path)).default)
  for (const plugin of [SystemPrompt, Tools]) await ctx.plugin(plugin)
  await ctx.plugin(AttachmentLocal, { dshHome: process.env.DSH_HOME })
  ctx.llm.registerAdapter([text.provider], new FixtureAdapter(text, ['text']))
  ctx.llm.registerAdapter([unknown.provider], new FixtureAdapter(unknown, undefined))
  ctx.llm.registerAdapter([native.provider], new FixtureAdapter(native, ['text', 'image']))
  ctx.llm.registerAdapter([empty.provider], new FixtureAdapter(empty, []))
  ctx.llm.registerAdapter([small.provider], new FixtureAdapter(small, ['text', 'image']))
  await ctx.plugin({ inject: dvr.inject, apply(scope) {
    return dvr.apply(scope, dvr.Config({ routing: true, tool: false, autoWrapProviders: false,
      wrappedProviders: [], freeFallback: false, backgroundBenchmarking: 'off',
      providers: candidates, httpProviders: [], downscale: false }))
  } })
  assert.deepEqual((await ctx.llm.resolveModelInfo(text.provider, text.model)).inputModalities, ['text'])
  assert.equal((await ctx.llm.resolveModelInfo(unknown.provider, unknown.model)).inputModalities, undefined)
  assert.deepEqual((await ctx.llm.resolveModelInfo(native.provider, native.model)).inputModalities, ['text','image'])
  const attachment = await ctx.attachments.saveImage({ data: png, mediaType: 'image/png' })
  stored = Buffer.from((await ctx.attachments.readImage(attachment)).data)
  const prompt = { type: 'text', text: 'Fixture prompt.' }
  const image = { type: 'image', attachment }
  const run = async (order, content, prior = [], tail = []) => {
    const signal = AbortSignal.timeout(5000)
    const selected = order[0]
    const route = { provider: 'vision-chain', model: selected.provider + '/' + selected.model }
    const handle = await ctx.llm.prepareCall(route, signal)
    const start = ledger.length
    const chunks = await withVisionExecutionOrder(order, () => Array.fromAsync(handle.stream({
      ...handle.config, messages: [...prior, llm.createUserMessage({ content }), ...tail], signal,
    })))
    return {
      lanes: ledger.slice(start), terminal: chunks.at(-1)?.reason?.kind,
      answer: chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''),
    }
  }
  const ordinary = await run([text, native, unknown], [prompt])
  const offloaded = await run([text, native, unknown], [{ ...image, offloaded: true }, prompt])
  const retainedText = await run([text, native, unknown], [image, prompt])
  const retainedUnknown = await run([unknown, native, text], [image, prompt])
  assert.deepEqual((await ctx.llm.resolveModelInfo(empty.provider, empty.model)).inputModalities, [])
  const retainedEmpty = await run([empty, native, text, unknown], [image, prompt])
  assert.equal(retainedEmpty.terminal, 'stop')
  assert.equal(retainedEmpty.answer, native.model)
  assert.deepEqual(retainedEmpty.lanes.map(row => [row.route, row.imageCount, row.retainedBytesMatch]), [[native, 1, true]])

  assert.equal((await ctx.llm.resolveModelInfo(small.provider, small.model)).context.contextWindow, 65536)
  assert.equal((await ctx.llm.resolveModelInfo(native.provider, native.model)).context.contextWindow, 256000)
  const retainedUnderPressure = await run([small, native, text, unknown, empty],
    [image, { type: 'text', text: 'x'.repeat(90000) }], [], [
      llm.createAssistantMessage({ source: { kind: 'model', ...native },
        content: [{ type: 'text', text: 'Continuation context after current image.' }] }),
    ])
  assert.equal(retainedUnderPressure.terminal, 'stop')
  assert.equal(retainedUnderPressure.answer, native.model)
  assert.deepEqual(retainedUnderPressure.lanes.map(row => [row.route, row.imageCount, row.retainedBytesMatch]),
    [[native, 1, true]], 'small candidate must not dispatch after its suffix fitter removes the active image')
  unavailable = text
  const retainedFallback = await run([text, native, unknown], [image, prompt])
  for (const result of [ordinary, offloaded, retainedText, retainedUnknown, retainedFallback]) assert.equal(result.terminal, 'stop')
  for (const result of [ordinary, offloaded]) {
    assert.deepEqual(result.lanes.map(row => [row.route, row.imageCount]), [[text, 0]])
    assert.equal(result.answer, text.model)
  }
  assert.deepEqual(retainedUnknown.lanes.map(row => [row.route, row.imageCount, row.retainedBytesMatch]), [[unknown, 1, true]])
  assert.deepEqual(retainedFallback.lanes.map(row => [row.route, row.imageCount, row.retainedBytesMatch]),
    [[native, 1, true]])
  assert.equal(retainedFallback.answer, native.model)
  {
    unavailable = undefined
    const historyOnly = await run([text, native, unknown], [prompt], [
      llm.createUserMessage({ content: [image, { type: 'text', text: 'An earlier turn.' }] }),
    ])
    assert.equal(historyOnly.terminal, 'stop')
    assert.equal(historyOnly.answer, text.model, 'historical image alone must not change latest text-turn ownership')
    assert.equal(historyOnly.lanes.length, 1)
    assert.deepEqual(historyOnly.lanes[0].route, text)
    assert.equal(retainedText.answer, native.model, 'active pixels must not finish on a digest-only route')
    assert.deepEqual(retainedText.lanes.map(row => [row.route, row.imageCount, row.retainedBytesMatch]),
      [[native, 1, true]], 'skip known incompatible native candidate before dispatch')
  }

  const assistantCall=llm.createAssistantMessage({source:native,content:[
    {type:"tool-call",id:"fixture-current-image",name:"fixture_render",arguments:"{}"},
  ]})
  const imageResult=block=>llm.createToolResultMessage({callId:"fixture-current-image",isError:false,content:[block]})
  const currentToolImage=await run([text,native,unknown],[prompt],[],[assistantCall,imageResult(image)])
  const currentToolOffloaded=await run([text,native,unknown],[prompt],[],[assistantCall,imageResult({...image,offloaded:true})])
  const historicalToolImage=await run([text,native,unknown],[prompt],[llm.createUserMessage({content:[prompt]}),assistantCall,imageResult(image)])
  console.log(JSON.stringify({currentToolImage,currentToolOffloaded,historicalToolImage}))
  const pressuredResult = llm.createToolResultMessage({ callId: "fixture-current-image", isError: false,
    content: [image, { type: "text", text: "p".repeat(90000) }] })
  const pressuredToolImage = await run([small,native,text],[prompt],[],[
    assistantCall, pressuredResult, llm.createAssistantMessage({ source:native, content:[{type:"text",text:"Continuation."}] }),
  ])
  assert.equal(pressuredToolImage.terminal,"stop")
  assert.deepEqual(pressuredToolImage.lanes.map(row=>[row.route,row.imageCount,row.retainedBytesMatch]),[[native,1,true]])
  assert.equal(currentToolImage.terminal,"stop")
  assert.deepEqual(currentToolImage.lanes.map(row=>[row.route,row.imageCount,row.retainedBytesMatch]),[[native,1,true]])
  assert.deepEqual(currentToolOffloaded.lanes.map(row=>[row.route,row.imageCount]),[[text,0]])
  assert.deepEqual(historicalToolImage.lanes.map(row=>[row.route,row.imageCount]),[[text,0]])
  assert.deepEqual(attemptedForeignFetches, [])
  console.log(JSON.stringify({ pin: pin.sha, syntheticOnly: true, ordinary, offloaded, retainedText, retainedUnknown, retainedFallback, retainedEmpty, retainedUnderPressure }))
} finally {
  try { await ctx?.fiber.dispose() } finally {
    globalThis.fetch = initialFetch
    await rm(home, { recursive: true, force: true })
  }
}
