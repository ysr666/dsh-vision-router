import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {Socket, Server} from 'node:net'
import {Socket as DatagramSocket} from 'node:dgram'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readCurrentHostPin} from './dsh-current-host-pin.mjs'
// Keep safety integral to the fixture; neither the Host nor a bad endpoint
// can open a socket through the standard Node transports. This is not an OS sandbox.
const sockets=[]
for(const [prototype,methods] of [[Socket.prototype,['connect']],[Server.prototype,['listen']],[DatagramSocket.prototype,['connect','bind','send']]]) {
  for(const method of methods) prototype[method]=()=>{sockets.push(method);throw Error('tool-budget fixture forbids sockets')}
}
const root=process.env.DSH_SOURCE_ROOT
const pin=readCurrentHostPin()
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),pin.sha)
const host=p=>import(pathToFileURL(join(root,p)).href)
const req=createRequire(join(root,'packages/llm/llm/package.json'))
assert.equal(req('./package.json').version,pin.version)
const home=await mkdtemp(join(tmpdir(),'dvr-budget-slice-'))
process.env.DSH_HOME=join(home,'dsh')
process.env.DSH_AGENTS_HOME=join(home,'agents')
const origin='https://chain-budget-fixture.test.invalid'
process.env.npm_config_registry=origin
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url))).version
const wire=[], blocked=[]
const originalFetch=globalThis.fetch
globalThis.fetch=async (input,init)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url)
  const method=init?.method??input?.method??'GET'
  if(method==='GET'&&url.href===origin+'/dsh-vision-router/latest')return Response.json({version})
  if(method!=='POST'||url.href!==origin+'/native/v1/messages'){
    blocked.push([method,url.origin,url.pathname])
    throw Error('fixture attempted non-fixture network')
  }
  assert.equal(new Headers(init?.headers).has('authorization'),false)
  wire.push(JSON.parse(init?.body??await input.text()))
  return new Response([
    {type:'message_start',message:{usage:{input_tokens:12}}},
    {type:'content_block_start',index:0,content_block:{type:'text',text:'synthetic accepted answer'}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:3}},
    {type:'message_stop'},
  ].map(x=>'data: '+JSON.stringify(x)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
}
let ctx
try {
  const [{Context}, llm, deepseek, {default:Typert}, {default:Remote},{default:Tools},{default:System},{default:Attachments},
    dvr,{withVisionExecutionOrder}] = await Promise.all([
    import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href),
    host('packages/llm/llm/src/index.ts'),host('packages/llm/llm-deepseek/src/index.ts'),
    host('packages/typert/registry/src/index.ts'),host('packages/api/remote-access/src/index.ts'),
    host('packages/core/tools/src/index.ts'),host('packages/core/system-prompt/src/index.ts'),
    host('packages/attachment/attachment-local/src/index.ts'),import('../lib/public-entry.js'),import('../lib/vision-execution-order.js'),
  ])
  ctx=new Context()
  for(const plugin of [Typert,Remote,llm.default])await ctx.plugin(plugin)
  for(const path of ['packages/core/session-store/src/index.ts','packages/session/session-data-persisted/src/index.ts','packages/session/session-projection/src/index.ts'])await ctx.plugin((await host(path)).default)
  for(const plugin of [System,Tools])await ctx.plugin(plugin)
  await ctx.plugin(Attachments,{dshHome:home})

  let credentialReads=0
  ctx.provide('credentials',{resolve:async()=>{credentialReads++;throw Error('unexpected credential lookup')}})
  const small={provider:'fixture-small',model:'fixture-small'},large={provider:'fixture-large',model:'fixture-large'}
  for(const [route,contextWindow] of [[small,65536],[large,256000]]){
    const connection=deepseek.resolveAdapterOptions({baseURL:origin+'/native/v1',defaultContextWindow:contextWindow,maxTokens:1024,
      models:[{id:route.model,inputModalities:['text','image']}]})
    ctx.llm.registerAdapter([route.provider],new deepseek.DeepSeekAdapter({
      options:()=>connection,resolveAuth:async()=>({headers:{}}),resolveUserId:()=> 'fixture-budget',
      resolveAttachments:()=>ctx.attachments,
      prepareExtensions:async()=>({fields:{},accept:async()=>{}}),
    }))
    assert.equal((await ctx.llm.resolveModelInfo(route.provider,route.model)).context.contextWindow,contextWindow)
  }
  const mixed=process.env.DVR_TEST_BUDGET_MIXED==='1'
  const nativeEntries=[]
  ctx.on('llm/stream',(o,next)=>{if([small.provider,large.provider].includes(o.provider))nativeEntries.push({provider:o.provider,hasCall:o.messages.some(m=>m.content.some(b=>b.type==='tool-call')),hasResult:o.messages.some(m=>m.role==='tool')});return next()})
  ctx.provide('settings',{register:(ns,_schema,{base})=>{assert.equal(ns,'vision-router');return {get:()=>base}}})

  await ctx.plugin({inject:dvr.inject,apply(scope){return dvr.apply(scope,dvr.Config({
    routing:true,chainRoute:'vision-chain',tool:false,autoWrapProviders:false,wrappedProviders:[],backgroundBenchmarking:'off',
    freeFallback:false,cache:false,reverseRouting:false,providers:mixed?[small,large]:[small],httpProviders:[],
  }))}})
  const text=text=>({type:'text',text})
  const user=t=>llm.createUserMessage({source:{kind:'user'},content:[text(t)]})
  const pair=(long)=>[user('Use the synthetic tool'),
    llm.createAssistantMessage({source:small,content:[{type:'tool-call',id:'fixture-budget-call',name:'fixture_echo',arguments:'{}'},
      ...long?[text('x'.repeat(90000))]:[]]}),
    llm.createToolResultMessage({callId:'fixture-budget-call',content:[text('exact synthetic tool result')],isError:false}),
    user('Now answer.') ]
  const run=async(messages,routes)=>{
    const nativeStart=nativeEntries.length
    const signal=AbortSignal.timeout(5000)
    const prepared=await ctx.llm.prepareCall({provider:'vision-chain',model:small.provider+'/'+small.model},signal)
    const start=wire.length
    const events=await withVisionExecutionOrder(routes,()=>Array.fromAsync(prepared.stream({...prepared.config,messages,tools:[],signal})))
    assert.equal(events.filter(x=>x.type==='finish').length,1)
    return {events,wire:wire.slice(start),finish:events.at(-1)?.reason,native:nativeEntries.slice(nativeStart)}
  }
  const pairOk=({finish,wire},model)=>{
    assert.equal(finish.kind,'stop',JSON.stringify({finish,blocked}))
    assert.deepEqual(wire.map(x=>x.model),[model])
    const blocks=wire[0].messages.flatMap(x=>x.content)
    assert.equal(blocks.filter(c=>c.type==='tool_use').filter(c=>c.id==='fixture-budget-call').length,1)
    assert.equal(blocks.filter(c=>c.type==='tool_result').filter(c=>c.tool_use_id==='fixture-budget-call').length,1)
    assert.match(JSON.stringify(blocks.find(c=>c.type==='tool_result')),/exact synthetic tool result/)
  }
  if(mixed){
    const fallback=await run(pair(true),[small,large])
    console.log(JSON.stringify({mixed:{models:fallback.wire.map(w=>w.model),native:fallback.native}}))
    pairOk(fallback,large.model)
    assert.deepEqual(fallback.native,[{provider:large.provider,hasCall:true,hasResult:true}])
  } else {
    pairOk(await run(pair(false),[small]),small.model)
    pairOk(await run([user('p'.repeat(90000)),...pair(false)],[small]),small.model)
    const plain=await run([user('q'.repeat(90000)),user('plain tail')],[small])
    assert.equal(plain.finish.kind,'stop')
    assert.equal(plain.wire.length,1)
    assert.equal(JSON.stringify(plain.wire[0]).includes('q'.repeat(100)),false)
    const fullyRemoved=await run([...pair(false),user('z'.repeat(90000)),user('new unrelated turn')],[small])
    assert.equal(fullyRemoved.finish.kind,'stop')
    assert.equal(fullyRemoved.wire.length,1)
    assert.doesNotMatch(JSON.stringify(fullyRemoved.wire[0]),/fixture-budget-call|exact synthetic tool result/)
    console.log(JSON.stringify({completeOldPairMayBeRemoved:true,plainPrefixPreservesCompletePair:true,toolFreeTrimUnchanged:true}))
    const pressure=await run(pair(true),[small])
    console.log(JSON.stringify({pressureOnly:{finish:pressure.finish,models:pressure.wire.map(x=>x.model),
      usage:pressure.events.filter(x=>x.type==='usage').length,native:pressure.native}}))
    assert.equal(pressure.wire.length,0)
    assert.deepEqual(pressure.native,[])
    assert.equal(pressure.finish.kind,'error')
    assert.equal(pressure.finish.failure.code,'VISION_CHAIN_EXHAUSTED')
    assert.match(pressure.finish.failure.message,/context window budget would split a complete Host tool exchange/)
    assert.deepEqual(pressure.events.filter(x=>x.type==='usage'||x.type==='text-delta'),[])
  }
  assert.deepEqual(blocked,[])
  assert.deepEqual(sockets,[])
  assert.equal(credentialReads,0)
  console.log(JSON.stringify({healthy:true,mixed,sourceOnly:true,hostPin:pin.sha}))
}finally{
  try {await ctx?.fiber.dispose()} finally {globalThis.fetch=originalFetch;await rm(home,{recursive:true,force:true})}
}
