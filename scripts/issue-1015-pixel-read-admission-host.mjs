// #1015 follow-up: actual Host AgentLoop/native tool execution, retained synthetic
// attachments and real crop publication. No model or storage-network calls.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate as drain } from 'node:timers/promises'
import { defaultImageResourceGovernor as raster } from '../lib/image-resource-governor.js'
import { loadSharp } from '../lib/sharp-runtime.js'
const root = resolve(process.env.DSH_SOURCE_ROOT)
const host = p => import(pathToFileURL(join(root, p)).href)
const requireHost = createRequire(join(root, 'packages/llm/llm/package.json'))
const packageVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const requests=[], denied=[], held=new Map(), preloaded=new Map(), reads=new Map()
const provider='fixture-independent-native'
const originalFetch=globalThis.fetch
globalThis.fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url)
  if(url.href==='https://registry.npmjs.org/dsh-vision-router/latest'&&(init?.method??input?.method??'GET')==='GET') return Response.json({version:packageVersion})
  denied.push(url.origin)
  throw Error('offline synthetic fixture denies network')
}
const [
  { Context }, llm, { mountAgentLoopTestDependencies },
  { default: AgentLoop }, Jsonl, { default: TypertRegistry }, { default: RemoteAccess },
  { default: Gateway }, Commands, { default: AttachmentLocal }, { default: Storage },
  StorageJson, StorageDomain, dvr,
] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  host('packages/llm/llm/src/index.ts'),
  host('packages/test-support/agent-loop-testkit/src/index.ts'),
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
const rootDir=await mkdtemp(join(tmpdir(),'dvr-pixel-admission-'))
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

// Fault is isolated to one real Host storage method and only two pre-authorized
// fixture-owned refs. The returned bytes were previously read by the same
// official store. All other reads/publication remain stock.
class ControlledAttachments extends AttachmentLocal {
  async readImage(ref, signal) {
    const id=ref.attachmentId
    reads.set(id,(reads.get(id)??0)+1)
    if(preloaded.has(id)) {
      return new Promise(resolve=>{
        assert.equal(held.has(id),false,'no duplicate outstanding synthetic read')
        held.set(id,()=>resolve(preloaded.get(id)))
      })
    }
    return super.readImage(ref,signal)
  }
}
function bounded(p,label,ms=4000) {
  let timer
  return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out')),ms)})]).finally(()=>clearTimeout(timer))
}
async function until(pred,label){
  const start=Date.now()
  while(!pred()){if(Date.now()-start>4000)throw Error(label+' timed out');await drain()}
}
try {
  const workspace=join(rootDir,'work')
  await mkdir(workspace)
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccess)
  await mountAgentLoopTestDependencies(ctx,{workingDirectory:true})
  await ctx.plugin(ControlledAttachments,{dshHome:rootDir})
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
  }))}})
  const owner={id:'dvr-pixel-owner',ctx,principal:{kind:'owner'},interactions:'answer',signal,dispose:async()=>{}}
  const sharp=await loadSharp()
  const refs=[], agents=[]
  for(let i=0;i<3;i++){
    const png=await sharp({create:{width:2,height:2,channels:4,background:{r:10+i,g:20,b:30,alpha:1}}}).png().toBuffer()
    const ref=await ctx.attachments.saveImage({data:new Uint8Array(png),mediaType:'image/png',name:'synthetic.png'})
    refs.push(ref)
    const h=await ctx.agents.create({sessionId:'dvr-pixel-'+i,meta:{cwd:workspace},agentOptions:{provider,model:'native'},signal})
    handles.add(h);agents.push(h.agent)
    const value=await ctx.typertGateway.invoke({peer:owner,namespace:'dvrNativeVision',method:'set',args:{agentId:h.agent.id,request:{enabled:true,selection:{provider,model:'native'}}},signal})
    assert.equal(value.kind,'success',JSON.stringify(value))
    h.agent.followup(llm.createUserMessage({source:{kind:'user'},content:[{type:'text',text:'synthetic fixture image'},{type:'image',attachment:ref}]}))
    await bounded(h.agent.whenIdle(),'native warm turn')
    assert.equal(h.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data?.reason?.kind,'completed')
    assert.ok(requests.at(-1)?.tools?.some(t=>t.name==='vision_read_pixels'),'actual native tool registry must expose pixels')
    assert.ok(requests.at(-1)?.tools?.some(t=>t.name==='vision_crop'),'actual native tool registry must expose crop')
  }
  for(const ref of refs.slice(0,2)) preloaded.set(ref.attachmentId, await ctx.attachments.readImage(ref))
  const pixelArgs=i=>({attachmentId:refs[i].attachmentId,region:[0,0,2,2],rows:2,columns:2})
  let nextCall=0
  async function tool(i,name,args,callSignal=signal) {
    const id='fixture-call-'+(++nextCall)
    const batch=await ctx.tools.execute({agent:agents[i],signal:callSignal,calls:[{type:'tool-call',name,id,arguments:JSON.stringify(args)}]})
    const out=batch.results[0]
    assert.ok(out,'stock tool result missing')
    assert.equal(out.callId,id)
    return out.result
  }
  const control=[new AbortController(),new AbortController()]
  const pending=control.map((ac,i)=>tool(i,'vision_read_pixels',pixelArgs(i),ac.signal).then(v=>({result:v}),e=>({error:e})))
  await until(()=>held.size===2,'paired actual storage reads')
  assert.equal(raster.stats().activeCount,0,'no stalled read should own shared raster permits')
  control.forEach(c=>c.abort())
  const terminal=await bounded(Promise.all(pending),'cancelled native tool callers')
  for(const t of terminal) {
    if(t.error) assert.match(t.error.name+' '+t.error.message,/abort|cancel/i)
    else assert.equal(t.result?.isError,true,'cancelled callers must return a terminal native tool error, not pixel evidence')
  }
  const healthyReads=reads.get(refs[2].attachmentId)??0
  const busy=await bounded(tool(2,'vision_read_pixels',pixelArgs(2)),'busy native pixel')
  assert.equal(busy.isError,false)
  assert.equal(JSON.parse(busy.value).code,'VISION_IMAGE_READ_BUSY')
  assert.equal(reads.get(refs[2].attachmentId)??0,healthyReads,'busy never starts a third storage operation')
  const crop=await bounded(tool(2,'vision_crop',{image:refs[2].attachmentId,region:'0,0,1,1'}),'actual native crop with two reads still pending')
  assert.equal(crop.isError,false,JSON.stringify(crop))
  const artifact=JSON.parse(crop.value)
  assert.equal(artifact.width,1);assert.equal(artifact.height,1)
  assert.ok(artifact.path.startsWith(workspace+'/'),'artifact must remain in fixture workspace')
  const cropped=await readFile(artifact.path)
  assert.deepEqual([...await sharp(cropped).ensureAlpha().raw().toBuffer()],[12,20,30,255])
  assert.equal(held.size,2);assert.equal(raster.stats().activeCount,0)
  console.log(JSON.stringify({case:'two pending cancelled reads',busyCode:'VISION_IMAGE_READ_BUSY',thirdStorageRead:false,realNativeCrop:true,cropSize:[1,1],cropExactRGBA:true,sharedRasterActive:0}))
  for(const release of held.values())release()
  held.clear();preloaded.clear()
  await until(()=>raster.stats().activeCount===0,'late storage settle')
  for(let i=0;i<10;i++)await drain()
  const recovered=await bounded(tool(2,'vision_read_pixels',pixelArgs(2)),'healthy native read after pending promises settle')
  assert.equal(recovered.isError,false,JSON.stringify(recovered))
  assert.deepEqual(JSON.parse(recovered.value).samples.map(p=>p.rgba),Array(4).fill([12,20,30,255]))
  assert.equal(raster.stats().activeCount,0)
  assert.equal(requests.length,3,'all three original synthetic turns only, no backend crop/pixel requests')
  assert.deepEqual(denied,[])
  console.log(JSON.stringify({case:'actual native read recovery',exactSamples:4,lateCancelledPixelEvidence:false,sharedRasterActive:0,syntheticModelCalls:3,forbiddenNetwork:0}))
}finally{
  for(const release of held.values())release()
  for(const h of handles)await h.dispose()
  try{await ctx.fiber.dispose()}finally{globalThis.fetch=originalFetch;await rm(rootDir,{recursive:true,force:true})}
}
