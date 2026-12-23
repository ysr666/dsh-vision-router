// #1000 / #374: actual pinned Host + DVR public entry, fixture-only call authority.
// No personal profile, credentials, external endpoint, or production changes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { Socket, Server } from 'node:net'
import { Socket as DatagramSocket } from 'node:dgram'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

assert.ok(process.env.DSH_SOURCE_ROOT, 'DSH_SOURCE_ROOT required: checkout the pinned Host and install its dependencies first')
const root = resolve(process.env.DSH_SOURCE_ROOT)
const pin = readCurrentHostPin()
const pkg = JSON.parse(await readFile(join(root, 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(pkg.version, pin.version, 'this characterization targets the current Host pin')
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),pin.sha)
const deny = () => { throw new Error('offline stop fixture forbids real sockets') }
Socket.prototype.connect = deny
Server.prototype.listen = deny
DatagramSocket.prototype.connect = deny
DatagramSocket.prototype.bind = deny
DatagramSocket.prototype.send = deny

const home = await mkdtemp(join(tmpdir(), 'dvr-chain-reasoning-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
const host = p => import(pathToFileURL(join(root, p)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const originalFetch = globalThis.fetch
const dvrPkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
// Capture the corrected Messages wire and optional startup update check;
// nothing calls real fetch. Native adapters below emit only synthetic output.
process.env.npm_config_registry = 'https://registry.npmjs.org'
const blockedFetches = []
const correctedWire = []
const piWire=[]
const nativeWire=[]
const piRoute={provider:"fixture-pi-anthropic",model:"fixture-pi-model"}
// Noncredential sentinel scoped to this process; it never leaves the fixture.
const fixtureAuthValue = randomUUID()
const correctedURL = 'https://opencode.ai/zen/go/v1/messages'
let updateReads = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (method === 'GET' && url.href === 'https://registry.npmjs.org/dsh-vision-router/latest') {
    updateReads++
    return Response.json({ version: dvrPkg.version })
  }
  if(method==="POST" && ["https://fixture-pi.test.invalid","https://fixture-native.test.invalid"].includes(url.origin) && url.pathname==="/v1/messages"){
    ;(url.hostname==="fixture-pi.test.invalid" ? piWire : nativeWire).push(JSON.parse(init?.body??await input.text()))
    const rows=[
      {type:"message_start",message:{id:"fixture",type:"message",role:"assistant",model:piRoute.model,content:[],usage:{input_tokens:12,output_tokens:0}}},
      {type:"content_block_start",index:0,content_block:{type:"text",text:""}},
      {type:"content_block_delta",index:0,delta:{type:"text_delta",text:"Pi fixture answer"}},
      {type:"content_block_stop",index:0},
      {type:"message_delta",delta:{stop_reason:"end_turn"},usage:{input_tokens:12,output_tokens:3}},
      {type:"message_stop"},
    ]
    return new Response(rows.map(r=>"event: "+r.type+"\ndata: "+JSON.stringify(r)+"\n\n").join(""),{headers:{"content-type":"text/event-stream"}})
  }
  if (method === 'POST' && url.href === correctedURL) {
    assert.ok(new Headers(init?.headers).get('x-api-key') === fixtureAuthValue, 'use only fixture-generated authorization')
    correctedWire.push({ body: JSON.parse(init.body), sessionId: init.headers['x-opencode-session'] })
    return Response.json({
      content: [{ type: 'text', text: 'corrected fixture answer' }], stop_reason: 'end_turn',
    })
  }
  blockedFetches.push({ method, url: url.origin + url.pathname })
  throw new Error('The Chain authority fixture forbids all other HTTP transport')
}

let ctx
try {
  const [
    { Context }, llm, { default: TypertRegistry }, { default: RemoteAccess },
    { default: SystemPrompt }, { default: Tools }, { default: AttachmentLocal }, dvr,
  ] = await Promise.all([
    import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),
    host('packages/api/remote-access/src/index.ts'),
    host('packages/core/system-prompt/src/index.ts'),
    host('packages/core/tools/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),
    import('../lib/public-entry.js'),
  ])

  const primary = { provider: 'fixture-primary', model: 'fixture/primary' }
  const fallback = { provider: 'fixture-fallback', model: 'fixture/fallback' }
  const corrected = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const requests = []
  const nestedCalls = []
  const selectedControls = (value) => Object.fromEntries(
    ['reasoningEffort', 'maxTokens', 'temperature', 'stop']
      .filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]),
  )
  const unavailable = new Set()
  class FixtureAdapter extends llm.LlmAdapter {
    constructor(pair, defaultEffort, defaultMaxTokens) {
      super()
      this.pair = pair
      this.defaultEffort = defaultEffort
      this.defaultMaxTokens = defaultMaxTokens
    }
    providerInfo(id) { return { id, name: id } }
    async listModels(provider) { return [await this.resolveModel(provider, this.pair.model)] }
    async resolveModel(provider, id) {
      assert.equal(provider, this.pair.provider)
      assert.equal(id, this.pair.model)
      return {
        provider, id, name: id, inputModalities: ['text', 'image'],
        defaultMaxTokens: this.defaultMaxTokens,
        reasoning: {
          defaultEffort: this.defaultEffort,
          efforts: [
            { id: this.defaultEffort, name: 'Fixture adapter default' },
            { id: 'shared-label', name: this.pair.provider + ' privately-owned effort' },
          ],
        },
      }
    }
    async *stream(options) {
      requests.push({
        provider: options.provider, model: options.model, ...selectedControls(options),
        receivesDefaultMarker: Object.hasOwn(options, 'adapterDefaults'),
      })
      if (unavailable.has(this.pair)) {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'synthetic primary failure' } } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'fixture answer' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture answer' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  class CorrectedCatalogFixture extends llm.LlmAdapter {
    config = { profiles: () => new Map([[corrected.provider, { piProvider: {
      getModels: () => [{ id: corrected.model, api: 'openai-completions', baseUrl: 'https://opencode.ai/zen/go/v1' }],
      auth: { apiKey: { resolve: async () => ({ auth: { apiKey: fixtureAuthValue } }) } },
    } }]]) }
    providerInfo(id) { return { id, name: 'Synthetic incorrect catalog entry' } }
    async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } }
    async listModels(provider) { return [await this.resolveModel(provider, corrected.model)] }
    async *stream() { assert.fail('the known-corrected provider must not dispatch through the native adapter') }
  }

  ctx = new Context()
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(llm.default)
  for (const path of [
    'packages/core/session-store/src/index.ts',
    'packages/session/session-data-persisted/src/index.ts',
    'packages/session/session-projection/src/index.ts',
  ]) await ctx.plugin((await host(path)).default)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  ctx.provide("credentials",{resolve:async ref=>{assert.equal(ref,"DVR_FIXTURE_PI");return {value:fixtureAuthValue}}})
  await ctx.plugin((await host("packages/llm/llm-pi-ai/src/index.ts")),{providers:{[piRoute.provider]:{api:"anthropic-messages",baseURL:"https://fixture-pi.test.invalid",apiKeyEnv:"DVR_FIXTURE_PI",models:[{id:piRoute.model,input:["text"],compat:{supportsTemperature:false}},{id:"fixture-pi-supported",input:["text"],compat:{supportsTemperature:true}}]}}})
  const dsk = await host('packages/llm/llm-deepseek/src/index.ts')
  const nativePair = {provider:'fixture-actual-native',model:'deepseek-flash'}
  const connection=dsk.resolveAdapterOptions({baseURL:'https://fixture-native.test.invalid/v1',defaultContextWindow:256000,maxTokens:73,models:[{id:nativePair.model,inputModalities:['text']}]})
  ctx.llm.registerAdapter([nativePair.provider],new dsk.DeepSeekAdapter({options:()=>connection,
    resolveAuth:async()=>({headers:{}}),resolveUserId:()=> 'fixture',resolveAttachments:()=>undefined,
    prepareExtensions:async()=>({fields:{},accept:async()=>{}})}))
  await ctx.plugin(AttachmentLocal, { dshHome: process.env.DSH_HOME })
  ctx.llm.registerAdapter([primary.provider], new FixtureAdapter(primary, 'primary-default', 73))
  ctx.llm.registerAdapter([fallback.provider], new FixtureAdapter(fallback, 'fallback-default', 91))
  ctx.llm.registerAdapter([corrected.provider], new CorrectedCatalogFixture())
  ctx.on('llm/stream', (options, next) => {
    if (options.provider !== 'vision-chain') {
      nestedCalls.push({ provider: options.provider, controls: selectedControls(options), system: options.system })
    }
    return next()
  })
  const mode=process.env.DVR_STOP_FIXTURE_MODE
  assert.ok(['default','native','pi-fallback','all-pi','explicit-empty'].includes(mode))
  const supportedRoute={provider:piRoute.provider,model:"fixture-pi-supported"}
  const order=mode==='native'||mode==='explicit-empty'?[nativePair]:mode==='pi-fallback'?[piRoute,nativePair]:mode==='all-pi'?[piRoute,supportedRoute]:[piRoute]
  await ctx.plugin({
    inject: dvr.inject,
    apply(scope) {
      return dvr.apply(scope, dvr.Config({
        routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
        backgroundBenchmarking: 'off', freeFallback: false, providers: order,
      }))
    },
  })
  const messages = [llm.createUserMessage({ content: [{ type: 'text', text: 'Fixture only.' }] })]
  const dispatch = async (prepared, input = {}) => Array.fromAsync(prepared.stream({
    ...prepared.config, messages, sessionId: 'fixture-chain-authority', ...input,
    signal: AbortSignal.timeout(5000),
  }))


  const route={provider:"vision-chain",model:order[0].provider+"/"+order[0].model}
  const {withVisionExecutionOrder}=await import('../lib/vision-execution-order.js')
  const receipts=[]
  for (const cap of [undefined,0]) {
      const controls={...(cap===undefined?{}:{maxTokens:cap}),
        ...(mode==='default'?{}:{temperature:0,stop:mode==='explicit-empty'?[]:['A',' B']})}
      const piStart=piWire.length,nativeStart=nativeWire.length,otherStart=requests.length
      const chunks=await withVisionExecutionOrder(order,async()=>dispatch(await ctx.llm.prepareCall({...route,...controls})))
      const pi=piWire.slice(piStart),native=nativeWire.slice(nativeStart),fallback=requests.slice(otherStart)
      const terminal=chunks.filter(x=>x.type==='finish').map(x=>[x.reason.kind,x.reason.failure?.code])
      assert.deepEqual(fallback,[])
      if(mode==='default'){assert.equal(pi.length,1);assert.equal(native.length,0);assert.equal(pi[0].max_tokens,128000);assert.equal(terminal[0][0],'stop')}
      else if(mode==='all-pi'){assert.equal(pi.length,0);assert.equal(native.length,0);assert.deepEqual(terminal,[['error','VISION_CHAIN_EXHAUSTED']])}
      else {
        assert.equal(pi.length,0);assert.equal(native.length,1);assert.equal(native[0].model,nativePair.model)
        assert.equal(native[0].max_tokens,73);assert.equal(native[0].temperature,0)
        assert.deepEqual(native[0].stop_sequences,controls.stop)
        assert.deepEqual(terminal,[['stop',undefined]])
      }
      receipts.push({cap:cap??null,mode,piPosts:pi.length,nativePosts:native.length,expectedNative:native.map(x=>[x.model,x.max_tokens,x.temperature,x.stop_sequences]),terminal})
  }
  let explicitPiCode
  if(mode==='all-pi'){
    try{
      const p=await ctx.llm.prepareCall({...piRoute,stop:['A',' B']})
      const chunks=await dispatch(p)
      explicitPiCode=chunks.at(-1)?.reason?.failure?.code
    }catch(error){explicitPiCode=error.code}
    assert.equal(explicitPiCode,'UNSUPPORTED_OPTION')
    assert.deepEqual(piWire,[])
  }
  assert.deepEqual(correctedWire,[])
  assert.deepEqual(blockedFetches,[])
  console.log(JSON.stringify({receipts,explicitPiCode,foreignFetches:blockedFetches.length}))

} finally {
  try {await ctx?.fiber.dispose()} finally {globalThis.fetch=originalFetch;await rm(home,{recursive:true,force:true})}
}
