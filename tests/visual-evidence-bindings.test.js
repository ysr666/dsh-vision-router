import test from 'node:test'
import assert from 'node:assert/strict'
import {installStructuredFlowHardening} from '../lib/structured-flow-hardening.js'
import {evidenceToolDefinition,selectEvidenceSource,createEvidenceBindings,reportGroundingReceipt} from '../lib/visual-evidence-bindings.js'
const id='sha256:'+'a'.repeat(64), other='sha256:'+'b'.repeat(64)
const image=(attachmentId=id)=>({role:'user',content:[{type:'image',attachment:{attachmentId,width:10,height:10,bytes:48,mediaType:'image/png'}}]})
function setup(config={}){
  let current=[image()], turns, calls=0
  const session={id:'a',deriveMessages:()=>current}
  const exec={agent:{session}}
  const tools={}
  const ctx=installStructuredFlowHardening({tools:{register(def){tools[def.name]=def;return()=>{}}},on(name,cb){if(name==='agent/pre-step')turns=cb}},config)
  ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
  const turn=async(turn=1,s=session)=>turns({agent:{session:s},turn},async()=>({kind:'continue'}))
  ctx.tools.register(evidenceToolDefinition)
  ctx.tools.register({name:'vision_ground',execute:async()=>{calls++;reportGroundingReceipt(id,1,1);return JSON.stringify({x1:2,y1:3,x2:5,y2:7,width:10,height:10,annotatedPath:'/tmp/secret.png'})}})
  ctx.tools.register({name:'vision_detect',execute:async()=>{calls++;reportGroundingReceipt(id,1,1);return JSON.stringify({width:10,height:10,elements:[{number:1,label:'button',box:{x1:2,y1:3,x2:5,y2:7}}]})}})
  const read=async(args,e=exec)=>JSON.parse(await tools.vision_evidence.execute(args,e))
  return {session,exec,tools,turn,read,setCurrent(v){current=v},get calls(){return calls}}
}
test('real structured-flow wrapper stores typed observation, inventory and crop arguments without extra model call',async()=>{
 const f=setup();await f.turn()
 const result=JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec))
 const list=await f.read({operation:'list'});assert.equal(list.records.length,1)
 assert.equal(list.records[0].ref,result.evidenceRef)
 assert.equal(JSON.stringify(list).includes('/tmp/secret.png'),false)
 const r=await f.read({operation:'read',ref:result.evidenceRef,number:1})
 assert.deepEqual(r.cropArgs,{image:id,region:'2,3,5,7'})
 assert.deepEqual(r.item.box,[2,3,5,7]);assert.deepEqual(r.observation,{type:'model-estimate',provider:null,target:'button'});assert.equal(f.calls,1)
})
test('no authorization from path, nested tool-result, assistant, absent source or ambiguous short handles',async()=>{
 const f=setup();await f.turn()
 for(const args of [{image:'/tmp/secret'},{image:other}]){
 assert.equal(JSON.parse(await f.tools.vision_ground.execute(args,f.exec)).evidenceRef,undefined)}
 f.setCurrent([{role:'assistant',content:image().content},{role:'user',content:[{type:'tool-result',content:image().content}]}])
 assert.equal(JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec)).evidenceRef,undefined)
 f.setCurrent([image(),image('sha256:'+'a'.repeat(63)+'b')])
 assert.equal(JSON.parse(await f.tools.vision_ground.execute({image:id.slice(0,20),target:'button'},f.exec)).evidenceRef,undefined)
 assert.deepEqual((await f.read({operation:'list'})).records,[])
})
test('short handle resolves unique current direct projection; existing output untouched apart from reference',async()=>{
 const f=setup();await f.turn()
 const r=JSON.parse(await f.tools.vision_detect.execute({image:id.slice(0,20)},f.exec))
 assert.equal(r.elements[0].label,'button')
 const e=await f.read({operation:'read',ref:r.evidenceRef})
 assert.equal(e.source.attachmentId,id);assert.equal(e.items[0].label,'button')
})
test('cross session, next turn, same id but different Session object; revoked refs fail closed',async()=>{
 const f=setup();await f.turn()
 let r=JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec))
 const foreign={id:'a',deriveMessages:()=>[image()]};await f.turn(1,foreign)
 assert.equal((await f.read({operation:'read',ref:r.evidenceRef},{agent:{session:foreign}})).code,'VISION_EVIDENCE_EXPIRED')
 f.setCurrent([]);assert.equal((await f.read({operation:'list'})).records.length,0)
 assert.equal((await f.read({operation:'read',ref:r.evidenceRef})).code,'VISION_EVIDENCE_EXPIRED')
 f.setCurrent([image()]);r=JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec));await f.turn(2)
 assert.equal((await f.read({operation:'read',ref:r.evidenceRef})).code,'VISION_EVIDENCE_EXPIRED')
})
test('no pre-step or cancelled request means no new refs or read',async()=>{
 const f=setup()
 assert.equal(JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec)).evidenceRef,undefined)
 await f.turn()
 const ac=new AbortController();ac.abort()
 assert.equal(JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},{...f.exec,signal:ac.signal})).evidenceRef,undefined)
 assert.equal((await f.read({operation:'list'},{...f.exec,signal:ac.signal})).code,'VISION_EVIDENCE_UNAVAILABLE')
})
test('valid empty negative preserved; malformed and mismatched observations do not become bindings',()=>{
 const s={deriveMessages:()=>[image()]},a=selectEvidenceSource(s,id),b=createEvidenceBindings()
 const neg=JSON.stringify({width:10,height:10,elements:[]}),r=JSON.parse(b.capture('vision_detect',neg,a,s,{target:'bottle'},{id,reported:0,mapped:0}))
 assert.ok(r.evidenceRef);const evidence=JSON.parse(b.execute({operation:'read',ref:r.evidenceRef},s))
 assert.equal(evidence.items.length,0)
 assert.deepEqual(evidence.observation,{type:'model-estimate',provider:null,target:'bottle',status:'no-matches-reported',reported:0,mapped:0})
 for(const v of [{ok:false,width:10,height:10,elements:[]},{width:9,height:10,elements:[]},{width:10,height:10,elements:[null]},{width:10,height:10,elements:[{number:1,label:'x',box:{x1:2,y1:3,x2:20,y2:7}}]}]){
  const raw=JSON.stringify(v);assert.equal(b.capture('vision_detect',raw,a,s,{target:'bottle'},{id,reported:0,mapped:0}),raw)}
})
test('bound to 24 records with eviction; compact inventory never repeats observation data',()=>{
 const s={deriveMessages:()=>[image()]},a=selectEvidenceSource(s,id),b=createEvidenceBindings(),raw=JSON.stringify({width:10,height:10,x1:2,y1:3,x2:5,y2:7})
 const first=JSON.parse(b.capture('vision_ground',raw,a,s,{target:'button'},{id,reported:1,mapped:1})).evidenceRef
 for(let i=0;i<24;i++)b.capture('vision_ground',raw,a,s,{target:'button'},{id,reported:1,mapped:1})
 const list=JSON.parse(b.execute({operation:'list'},s));assert.equal(list.records.length,24);assert.ok(list.records.every(x=>!x.items))
 assert.equal(JSON.parse(b.execute({operation:'read',ref:first},s)).code,'VISION_EVIDENCE_EXPIRED')
})
test('re-reading evidence does not increment or bypass existing depth cap',async()=>{
 const f=setup({visionDepthMaxCalls:1});await f.turn()
 const r=JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec))
 assert.equal((await f.read({operation:'read',ref:r.evidenceRef})).ok,true)
 assert.equal(JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec)).code,'VISION_DEPTH_LIMIT')
 assert.equal(f.calls,1)
})
test('a successful old-turn tool call cannot publish a ref after new pre-step',async()=>{
  let handler,resume,defs={}
  const session={id:'a',deriveMessages:()=>[image()]}
  const ctx=installStructuredFlowHardening({tools:{register(d){defs[d.name]=d}},on(_name,h){handler=h}},{})
  ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
  const step=turn=>handler({turn,agent:{session}},()=>({kind:'continue'}))
  ctx.tools.register({name:'vision_ground',execute:()=>{reportGroundingReceipt(id,1,1);return new Promise(r=>{resume=r})}})
  await step(1)
  const result=defs.vision_ground.execute({image:id,target:'button'},{agent:{session}})
  await new Promise(r=>setImmediate(r));await step(2)
  resume(JSON.stringify({width:10,height:10,x1:2,y1:3,x2:5,y2:7}))
  assert.equal(JSON.parse(await result).evidenceRef,undefined)
})
test('optional VISTA pixel result binds sample and can return one-pixel crop coordinates',()=>{
  const s={deriveMessages:()=>[image()]},a=selectEvidenceSource(s,id),b=createEvidenceBindings()
  const v={attachmentId:id,width:10,height:10,coordinateFrame:'decoded-unrotated-stored-raster-pixels',colorSpace:'sRGB RGBA 8-bit (decoded; not compressed-file samples)',samples:[{x:2,y:3,rgba:[4,5,6,255]}]}
  const r=JSON.parse(b.capture('vision_read_pixels',JSON.stringify(v),a,s))
  const e=JSON.parse(b.execute({operation:'read',ref:r.evidenceRef,number:1},s))
  assert.deepEqual(e.item.rgba,[4,5,6,255]);assert.equal(e.cropArgs.region,'2,3,3,4')
})
test('parallel visual calls reserve explicit depth slots; failure/cancellation release reservation',async()=>{
 let step,defs={},calls=0,resolve,reject
 const session={id:'s',deriveMessages:()=>[image()]},exec={agent:{session}}
 const ctx=installStructuredFlowHardening({tools:{register(d){defs[d.name]=d}},on(_n,h){step=h}},{visionDepthMaxCalls:1})
 ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
 await step({turn:1,agent:{session}},()=>({kind:'continue'}))
 ctx.tools.register(evidenceToolDefinition)
 ctx.tools.register({name:'vision_ground',execute:()=>{calls++;reportGroundingReceipt(id,1,1);return new Promise((a,b)=>{resolve=a;reject=b})}})
 const args={image:id,target:'button'},good=JSON.stringify({width:10,height:10,x1:2,y1:3,x2:5,y2:7})
 const start=async(e=exec)=>{const p=defs.vision_ground.execute(args,e);p.catch(()=>{});await new Promise(r=>setImmediate(r));return {p}}
 let {p}=await start()
 assert.equal(JSON.parse(await defs.vision_ground.execute(args,exec)).code,'VISION_DEPTH_LIMIT_IN_FLIGHT')
 assert.equal(calls,1);reject(Error('provider failed'));await assert.rejects(p,/provider failed/)
 const ac=new AbortController();({p}=await start({...exec,signal:ac.signal}));ac.abort();resolve(good)
 assert.equal(JSON.parse(await p).code,'VISION_TOOL_CANCELLED')
 ;({p}=await start());resolve(good);const result=JSON.parse(await p);assert.ok(result.evidenceRef)
 assert.equal(JSON.parse(await defs.vision_ground.execute(args,exec)).code,'VISION_DEPTH_LIMIT')
 assert.equal(calls,3)
 const inv=JSON.parse(await defs.vision_evidence.execute({operation:'list'},exec));assert.equal(inv.records.length,1)
})

test('wrong or absent actual read receipt never binds; all-dropped detection is partial, not negative',()=>{
 const s={deriveMessages:()=>[image()]},a=selectEvidenceSource(s,id),b=createEvidenceBindings()
 const raw=JSON.stringify({width:10,height:10,elements:[]})
 assert.equal(b.capture('vision_detect',raw,a,s,{target:'bottle'}),raw)
 assert.equal(b.capture('vision_detect',raw,a,s,{target:'bottle'},{id:other,reported:0,mapped:0}),raw)
 const ref=JSON.parse(b.capture('vision_detect',raw,a,s,{target:'bottle'},{id,reported:2,mapped:0})).evidenceRef
 const r=JSON.parse(b.execute({operation:'read',ref},s))
 assert.equal(r.observation.status,'partial-mapping')
 assert.equal(r.observation.reported,2);assert.equal(r.observation.mapped,0)
})
test('inventory respects wrapped bootstrap gate and bounded metadata read attempts',async()=>{
 let step,defs={},gate=true
 const session={id:'s',deriveMessages:()=>[image()]},exec={agent:{session}}
 const ctx=installStructuredFlowHardening({tools:{register(d){defs[d.name]=d}},on(_n,h){step=h}},{})
 ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
 await step({turn:1,agent:{session}},()=>({kind:'continue'}))
 ctx.tools.register({...evidenceToolDefinition,execute:async()=>gate?JSON.stringify({ok:false,code:'STRUCTURED_BOOTSTRAP_REQUIRED'}):evidenceToolDefinition.execute()})
 assert.equal(JSON.parse(await defs.vision_evidence.execute({operation:'list'},exec)).code,'STRUCTURED_BOOTSTRAP_REQUIRED')
 gate=false
 for(let i=0;i<64;i++)assert.equal(JSON.parse(await defs.vision_evidence.execute({operation:'list'},exec)).ok,true)
 assert.equal(JSON.parse(await defs.vision_evidence.execute({operation:'list'},exec)).code,'VISION_EVIDENCE_READ_LIMIT')
})
test('metadata inventory cannot run after explicit vision turn deadline',async()=>{
 const f=setup({visionTurnBudgetMs:10000});await f.turn()
 const r=JSON.parse(await f.tools.vision_ground.execute({image:id,target:'button'},f.exec))
 assert.ok(r.evidenceRef)
 const now=Date.now
 try{const past=now();Date.now=()=>past+10001
  assert.equal((await f.read({operation:'list'})).code,'VISION_TURN_BUDGET_EXCEEDED')
 }finally{Date.now=now}
})
