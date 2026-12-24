// #1004: exact stock Host AgentLoop, DVR public entry and Session policy.
// Every Ollama/provider response is synthetic. Never connect to any endpoint.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate as drain } from 'node:timers/promises'
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = p => import(pathToFileURL(join(root, p)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const packageVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const requests = [], transport = [], denied = []
let holdNativeOnWarmup = false
let releaseNativeOnWarmup
const localModel = 'fixture-local-visual'
const provider = 'fixture-independent-native'
const baseURL = 'http://127.0.0.1:11434/v1'
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? input?.method ?? 'GET'
  if (url.href === 'https://registry.npmjs.org/dsh-vision-router/latest' && method === 'GET') return Response.json({version:packageVersion})
  if (url.origin !== new URL(baseURL).origin) {
    denied.push(url.origin)
    throw new Error('fixture only permits synthetic local transport')
  }
  if (url.pathname === '/api/ps' && method === 'GET') {
    transport.push('probe')
    // Simulate workload switching: each new probe sees a cold instance.
    return Response.json({models:[]})
  }
  if (url.pathname === '/api/generate' && method === 'POST') {
    const body = JSON.parse(init.body)
    assert.deepEqual(body, {model:localModel,prompt:'',stream:false,keep_alive:'30m'})
    transport.push('warmup')
    if(holdNativeOnWarmup) return new Promise(resolve=>{releaseNativeOnWarmup=()=>resolve(Response.json({done:true,response:''}))})
    return Response.json({done:true,response:''})
  }
  if (url.pathname === '/v1/models' && method === 'GET') return Response.json({data:[{id:localModel}]})
  if (url.pathname === '/v1/chat/completions' && method === 'POST') {
    const body=JSON.parse(init.body)
    assert.equal(body.model,localModel)
    transport.push('inference')
    return Response.json({choices:[{message:{role:'assistant',content:'synthetic local vision answer'},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2,total_tokens:7}})
  }
  throw new Error('unplanned synthetic local request: '+method+' '+url.pathname)
}
const [
  { Context }, llm, { mountAgentLoopTestDependencies }, { mountWorkingDirectoryFixture },
  { default: AgentLoop }, Jsonl, { default: TypertRegistry }, { default: RemoteAccess },
  { default: Gateway }, Commands, { default: AttachmentLocal }, { default: Storage },
  StorageJson, StorageDomain, dvr,
] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/test-support/agent-loop-testkit/src/index.ts'),
  host('packages/subagent/subagent/tests/working-directory-fixture.ts'),
  host('packages/core/agent-loop/src/index.ts'),
  host('packages/session/session-persistence-jsonl/src/index.ts'),
  host('packages/typert/registry/src/index.ts'),
  host('packages/api/remote-access/src/index.ts'),
  host('packages/api/gateway/src/index.ts'),
  host('packages/interaction/commands/src/index.ts'),
  host('packages/attachment/attachment-local/src/index.ts'),
  host('packages/storage/storage/src/index.ts'),
  host('packages/storage/storage-json/src/index.ts'),
  host('packages/storage/storage-domain/src/index.ts'),
  import('../lib/public-entry.js'),
])
const rootDir=await mkdtemp(join(tmpdir(),'dvr-1004-session-mode-'))
const ctx=new Context()
const signal=AbortSignal.timeout(45000)
const handles=new Set()
class Fixture extends llm.LlmAdapter {
  providerInfo(id){return {id,name:id}}
  async listModels(id){return [await this.resolveModel(id,'native')]}
  async resolveModel(p,id){return {provider:p,id,name:id,inputModalities:['text','image'],contextWindow:128000,maxTokens:1024}}
  async *stream(opts){
    requests.push(opts)
    yield {type:'block-start',index:0,blockType:'text'}
    yield {type:'text-delta',index:0,text:'synthetic independent native answer'}
    yield {type:'block-end',index:0,block:{type:'text',text:'synthetic independent native answer'}}
    yield {type:'finish',reason:{kind:'stop'}}
  }
}
const settleWarmup = async () => { for(let i=0;i<12;i++) await drain() }
const warmCounts = start => transport.slice(start).filter(x=>x==='probe'||x==='warmup')
try {
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await mountAgentLoopTestDependencies(ctx)
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(AttachmentLocal,{dshHome:rootDir})
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson,{root:join(rootDir,'storage')})
  await ctx.plugin(StorageDomain,{backend:'json'})
  await ctx.plugin(Jsonl,{root:join(rootDir,'sessions'),compression:'zstd'})
  await ctx.plugin(AgentLoop,{})
  await ctx.plugin(Commands.default)
  await ctx.plugin(Gateway)
  ctx.llm.registerAdapter([provider],new Fixture())
  await ctx.plugin({inject:dvr.inject,apply(scope){return dvr.apply(scope,dvr.Config({
    tool:true,routing:false,instantDescribe:false,structuredVisionBootstrap:false,autoActivateOnImage:false,
    visionOnByDefault:false,progressiveTools:false,autoWrapProviders:false,wrappedProviders:[],
    providers:[],freeFallback:false,downscale:false,cache:false,
    localOllama:{enabled:true,autoWarmup:true,baseURL,model:localModel,format:'openai'},
  }))}})
  await settleWarmup()
  assert.ok(transport.includes('warmup'),'global startup preload must remain supported')
  const owner={id:'dvr-1004-owner',ctx,principal:{kind:'owner'},interactions:'answer',signal,dispose:async()=>{}}
  async function create(sessionId,route={provider,model:'native'}){
    const h=await ctx.agents.create({sessionId,agentOptions:route,signal})
    handles.add(h)
    return h.agent
  }
  async function observe(agent){
    const stream=await ctx.typertGateway.stream({peer:owner,namespace:'dvrNativeVision',method:'observe',args:{agentId:agent.id},signal})
    const it=stream[Symbol.asyncIterator]()
    try{return (await it.next()).value}finally{await it.return?.()}
  }
  async function setNativeMode(agent,enabled){
    const value=await ctx.typertGateway.invoke({peer:owner,namespace:'dvrNativeVision',method:'set',args:{agentId:agent.id,request:{enabled,selection:{provider,model:'native'}}},signal})
    assert.equal(value.kind,'success',JSON.stringify(value))
    assert.equal((await observe(agent)).enabled,enabled)
  }
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')
  const attachment=await ctx.attachments.saveImage({data:new Uint8Array(png),mediaType:'image/png',name:'synthetic.png'})
  async function turn(agent,label,{image=true,enabled,expectedWarmup=[]}={}){
    const i=transport.length, n=requests.length
    agent.followup(llm.createUserMessage({source:{kind:'user'},content:[
      {type:'text',text:label},
      ...(image?[{type:'image',attachment}]:[]),
    ]}))
    let timeout
    try{
      await Promise.race([agent.whenIdle(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error(label+' must complete without waiting for speculative background load')),5000)})])
    }finally{clearTimeout(timeout)}
    await settleWarmup()
    const end=agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data
    assert.equal(end?.reason?.kind,'completed',JSON.stringify(end))
    const actual=requests[n]
    assert.equal(actual?.sessionId,agent.id)
    assert.equal(actual?.provider,provider)
    assert.equal(actual?.model,'native')
    assert.equal((actual.tools??[]).some(t=>t.name==='vision_describe'),enabled)
    if(image)assert.ok(actual.messages.some(m=>m.content?.some?.(b=>b.type==='image')),'native retained image unchanged')
    const warm=warmCounts(i)
    console.log(JSON.stringify({label,enabled,image,warmupOperations:warm,hostRequest:true,nativeImagePreserved:image}))
    assert.deepEqual(warm,expectedWarmup,label+' warmup policy differs from the scoped contract')
  }
  const off=await create('dvr-1004-off')
  await setNativeMode(off,false)
  await turn(off,'native OFF image',{enabled:false})
  await turn(off,'native OFF text',{image:false,enabled:false})
  const on=await create('dvr-1004-on')
  await setNativeMode(on,true)
  holdNativeOnWarmup=true
  try {
    await turn(on,'independent native ON image',{enabled:true,expectedWarmup:['probe','warmup']})
    assert.equal(typeof releaseNativeOnWarmup,'function','native request completed while optional background preload remained held')
  }finally{
    holdNativeOnWarmup=false
    releaseNativeOnWarmup?.()
    await settleWarmup()
  }
  await setNativeMode(on,false)
  await turn(on,'independent native OFF after explicit withdrawal',{enabled:false})
  // An intentionally selected DVR-owned local route is not an independent
  // native chat route: the actual on-demand local inference remains available.
  const local=await create('dvr-1004-owned-local',{provider:'vision-http',model:'local-ollama/'+localModel})
  const beforeLocal=transport.length
  local.followup(llm.createUserMessage({source:{kind:'user'},content:[{type:'text',text:'owned local image'},{type:'image',attachment}]}))
  await local.whenIdle()
  await settleWarmup()
  assert.equal(local.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data?.reason?.kind,'completed')
  assert.ok(transport.slice(beforeLocal).includes('inference'),'actual local inference remains available')
  console.log(JSON.stringify({label:'explicit local provider image',operations:transport.slice(beforeLocal)}))
  assert.deepEqual(denied,[])
}finally{
  holdNativeOnWarmup=false
  releaseNativeOnWarmup?.()
  for(const h of handles)await h.dispose()
  try{await ctx.fiber.dispose()}finally{globalThis.fetch=originalFetch;await rm(rootDir,{recursive:true,force:true})}
}
