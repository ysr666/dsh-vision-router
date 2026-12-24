import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
import {currentVisualRef,readVisualPixels,createVisionPixelTools,isVisualPixelEvidence,createPixelAttachmentReadAdmission} from '../lib/vision-pixel-readout.js'
import {wrapVisionAttachmentHandleDefinition} from '../lib/vision-attachment-handle-runtime.js'
import {normalizeStructuredBootstrapResult,structuredBootstrapQuestion} from '../lib/structured-bootstrap.js'
import {loadSharp} from '../lib/sharp-runtime.js'
import {ImageResourceGovernor} from '../lib/image-resource-governor.js'
const sharp=await loadSharp()
const idOf=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex')
const rgba=[255,0,0,255,0,255,0,255,0,0,255,255,128,64,32,128]
async function image(){return sharp(Buffer.from(rgba),{raw:{width:2,height:2,channels:4}}).png().toBuffer()}
async function fixture(bytes=undefined,mediaType='image/png'){
  bytes??=await image()
  const m=await sharp(bytes).metadata()
  const ref={attachmentId:idOf(bytes),width:m.width,height:m.height,bytes:bytes.length,mediaType}
  const userMessage={role:'user',content:[{type:'image',attachment:ref}]}
  let current=[userMessage],reads=0,leases=0,releases=0,readLeases=0,readReleases=0
  const session={id:'a',deriveMessages:()=>current,events:[{type:'user/message',data:userMessage}]}
  const stateStore={lookupAttachment:()=>ref} // intentionally warm old ref still exists; forbidden as authority.
  const args={attachmentId:ref.attachmentId,region:[0,0,2,2],rows:2,columns:2}
  const platform={
    readAdmission:{acquire:async(amount)=>{assert.equal(amount,bytes.length);readLeases++;return()=>{readLeases--;readReleases++}}},
    readImageBytes:async(exec,id,refs,explicit)=>{assert.ok(readLeases>0);assert.equal(leases,0);assert.equal(explicit,true);assert.equal(id,ref.attachmentId);assert.equal(refs.get(id),ref);reads++;return{bytes}},
    loadSharp:async()=>{assert.equal(readLeases,0);assert.ok(leases>0);return sharp},estimate:(op,w,h)=>{assert.equal(op,'raw');assert.equal(w,ref.width);assert.equal(h,ref.height);return w*h*12},
    acquire:async(amount)=>{assert.ok(amount>=bytes.length);assert.ok(readLeases>0);leases++;return()=>{leases--;releases++}},signalFor:()=>undefined
  }
  return{bytes,ref,session,userMessage,args,platform,stateStore,setCurrent:x=>current=x,get counts(){return {reads,leases,releases,readLeases,readReleases}},def:()=>createVisionPixelTools(platform)[0]}
}
test('actual decoded stored pixels and alpha; one tool only; no transport call; encoded read lease handed to raster lease',async()=>{
  const f=await fixture()
  const defs=createVisionPixelTools(f.platform)
  assert.deepEqual(defs.map(x=>x.name),['vision_read_pixels'])
  const value=JSON.parse(await defs[0].execute(f.args,{agent:{session:f.session}}))
  assert.deepEqual(value.samples.map(p=>p.rgba),[rgba.slice(0,4),rgba.slice(4,8),rgba.slice(8,12),rgba.slice(12,16)])
  assert.equal(value.coordinateFrame,'decoded-unrotated-stored-raster-pixels')
  assert.equal(isVisualPixelEvidence(value,f.args),true)
  assert.deepEqual(defs[0].output.render({},'x'),[{type:'text',text:'x'}])
  assert.deepEqual(f.counts,{reads:1,leases:0,releases:1,readLeases:0,readReleases:1})
})
test('cold Session resume: direct projected ref accepted; unrelated log not inspected',async()=>{
  const f=await fixture()
  const resumed={id:'a',deriveMessages:()=>[f.userMessage],get events(){throw Error('raw log must not be read')}}
  await f.def().execute(f.args,{agent:{session:resumed}})
  assert.equal(f.counts.reads,1)
})
test('warm revoke/delete denies despite retained raw event and cached ref',async()=>{
  const f=await fixture()
  await f.def().execute(f.args,{agent:{session:f.session}})
  f.setCurrent([])
  assert.ok(f.stateStore.lookupAttachment())
  assert.equal(f.session.events.length,1)
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/not present/)
  assert.equal(f.counts.reads,1)
})
test('cold removal, invalid/throwing deriveMessages, and cross-session fork fail closed',async()=>{
  const f=await fixture()
  for(const s of [{id:'a',deriveMessages:()=>[],events:f.session.events},{id:'fork',deriveMessages:()=>[],events:f.session.events},{id:'a'},{id:'a',deriveMessages:()=>{throw Error('private /path secret=abc')}}])
    await assert.rejects(f.def().execute(f.args,{agent:{session:s}}),/projection/)
  assert.equal(f.counts.reads,0)
  const allowedFork={id:'fork',deriveMessages:()=>[f.userMessage]}
  await f.def().execute(f.args,{agent:{session:allowedFork}})
  assert.equal(f.counts.reads,1)
})
test('revoke during either lease acquisition or image read prevents publication and releases all actual leases',async()=>{
  const f=await fixture()
  const acquireRead=f.platform.readAdmission.acquire, acquire=f.platform.acquire, read=f.platform.readImageBytes
  f.platform.readAdmission.acquire=async(...args)=>{const release=await acquireRead(...args);f.setCurrent([]);return release}
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/not present/)
  assert.deepEqual(f.counts,{reads:0,leases:0,releases:0,readLeases:0,readReleases:1})
  f.setCurrent([f.userMessage]);f.platform.readAdmission.acquire=acquireRead
  f.platform.readImageBytes=async(...args)=>{const result=await read(...args);f.setCurrent([]);return result}
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/not present/)
  assert.deepEqual(f.counts,{reads:1,leases:0,releases:0,readLeases:0,readReleases:2})
  f.setCurrent([f.userMessage]);f.platform.readImageBytes=read
  f.platform.acquire=async(...args)=>{const release=await acquire(...args);f.setCurrent([]);return release}
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/not present/)
  assert.deepEqual(f.counts,{reads:2,leases:0,releases:1,readLeases:0,readReleases:3})
})
test('storage missing/corrupt error sanitized; no path/credential leakage',async()=>{
  const f=await fixture()
  f.platform.readImageBytes=async()=>{throw Error('/secret/token?apikey=abc')}
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),e=>e.message==='vision_read_pixels: attachment cannot be read or verified')
  assert.equal(f.counts.releases,0);assert.equal(f.counts.readReleases,1)
})
test('nested tool output and assistant images, local path, malformed ref, metadata conflict denied',async()=>{
  const f=await fixture()
  for(const m of [{role:'user',content:[{type:'tool-result',content:f.userMessage.content}]},{role:'assistant',content:f.userMessage.content}]) {
    f.setCurrent([m]); await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/not present/)
  }
  f.setCurrent([f.userMessage])
  await assert.rejects(f.def().execute({...f.args,attachmentId:'/tmp/private'},{agent:{session:f.session}}),/canonicalized/)
  f.setCurrent([f.userMessage,{role:'user',content:[{type:'image',attachment:{...f.ref,width:3}}]}])
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/conflicting/)
  assert.equal(f.counts.reads,0)
})
test('scope and bounds rejected before lease/read',async()=>{
  const f=await fixture()
  for(const bad of [{region:[0,0,3,2]},{region:[-1,0,1,2]},{region:[0,0,0,2]},{region:[0,0,1,1],rows:2},{rows:9},{columns:0},{region:[0,0,NaN,2]}])
    await assert.rejects(f.def().execute({...f.args,...bad},{agent:{session:f.session}}))
  assert.equal(f.counts.reads,0);assert.equal(f.counts.releases,0);assert.equal(f.counts.readReleases,0)
})
test('actual Host short-handle wrapper canonicalizes only authorized visible current refs',async()=>{
  const f=await fixture(), short=f.ref.attachmentId.slice(0,21)
  let recorded
  const idx={recordAttachments:(_s,refs)=>{recorded=refs[0]},lookupAttachment:(_s,id)=>recorded?.attachmentId===id?recorded:undefined}
  const wrapped=wrapVisionAttachmentHandleDefinition(f.def(),{sessionVisionIndex:idx})
  const v=JSON.parse(await wrapped.execute({...f.args,attachmentId:short},{agent:{session:f.session}}))
  assert.equal(v.attachmentId,f.ref.attachmentId)
  assert.equal(isVisualPixelEvidence(v,{...f.args,attachmentId:short}),true)
  f.setCurrent([])
  await assert.rejects(async()=>wrapped.execute({...f.args,attachmentId:short},{agent:{session:f.session}}),/unknown attachment handle|not present/)
})
test('abort before read, during read; lease releases and private reasons do not leak via storage',async()=>{
  const f=await fixture()
  const ac=new AbortController();f.platform.signalFor=()=>ac.signal
  ac.abort();await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),{name:'AbortError'})
  assert.equal(f.counts.releases,0)
  const bc=new AbortController();f.platform.signalFor=()=>bc.signal
  f.platform.readImageBytes=async()=>{bc.abort();throw Error('late storage error')}
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),{name:'AbortError'})
  assert.deepEqual(f.counts,{reads:0,leases:0,releases:0,readLeases:0,readReleases:1})
})
test('decode error after Host read sanitized and lease released',async()=>{
  const f=await fixture()
  f.platform.loadSharp=async()=>()=>({metadata:async()=>{throw Error('/sensitive/path')}})
  await assert.rejects(f.def().execute(f.args,{agent:{session:f.session}}),/raster cannot be safely decoded/)
  assert.equal(f.counts.releases,1)
})
test('exact stored-raster grid uses unrotated EXIF coordinates',async()=>{
  const data=Buffer.from([255,0,0,0,255,0,0,0,255,100,100,100,120,130,140,12,34,56])
  const bytes=await sharp(data,{raw:{width:2,height:3,channels:3}}).jpeg({quality:100}).withMetadata({orientation:6}).toBuffer()
  const f=await fixture(bytes,'image/jpeg')
  const value=JSON.parse(await f.def().execute({...f.args,region:[0,0,2,3],rows:3,columns:2},{agent:{session:f.session}}))
  assert.equal(value.width,2);assert.equal(value.height,3)
  const raw=await sharp(bytes).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  assert.deepEqual(value.samples.flatMap(p=>p.rgba),[...raw])
})
test('gray raster expands to RGB; transparency and hidden color semantics match decoded sRGB',async()=>{
  const bytes=await sharp(Buffer.from([0,128,255,64]),{raw:{width:2,height:2,channels:1}}).toColourspace('b-w').png().toBuffer()
  const f=await fixture(bytes)
  const v=JSON.parse(await f.def().execute(f.args,{agent:{session:f.session}}))
  assert.deepEqual(v.samples.map(p=>p.rgba),[[0,0,0,255],[128,128,128,255],[255,255,255,255],[64,64,64,255]])
  const transparent=await sharp(Buffer.from([23,45,67,0,1,2,3,255,0,0,0,255,0,0,0,255]),{raw:{width:2,height:2,channels:4}}).png().toBuffer()
  const g=await fixture(transparent)
  const r=JSON.parse(await g.def().execute(g.args,{agent:{session:g.session}}))
  const raw=await sharp(transparent).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  assert.deepEqual(r.samples.flatMap(p=>p.rgba),[...raw])
})
test('ICC stores decoded sRGB rather than raw profile-specific samples',async()=>{
  const bytes=await sharp(Buffer.from(rgba),{raw:{width:2,height:2,channels:4}}).withIccProfile('p3').png().toBuffer()
  const f=await fixture(bytes)
  const v=JSON.parse(await f.def().execute(f.args,{agent:{session:f.session}}))
  assert.equal(v.colorSpace,'sRGB RGBA 8-bit (decoded; not compressed-file samples)')
  const raw=await sharp(bytes).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  assert.deepEqual(v.samples.flatMap(p=>p.rgba),[...raw])
})
// Construct a real 1x1 16-bit grayscale PNG, independent of Sharp output defaults.
function crc32(bytes){let c=~0;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (~c)>>>0}
function chunk(name,data){const n=Buffer.from(name),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([n,data])));return Buffer.concat([len,n,data,crc])}
test('16-bit PNG rejects rather than misclaiming exact source precision',async()=>{
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1,0);ihdr.writeUInt32BE(1,4);ihdr[8]=16
  const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.from([0,0x12,0x34]))),chunk('IEND',Buffer.alloc(0))])
  const f=await fixture(bytes)
  assert.equal((await sharp(bytes).metadata()).depth,'ushort')
  await assert.rejects(f.def().execute({...f.args,region:[0,0,1,1],rows:1,columns:1},{agent:{session:f.session}}),/cannot be safely decoded/)
  assert.equal(f.counts.releases,1)
})
test('structured evidence rejects wrong coordinates/color-space, partial or forged grid, incorrect ID',async()=>{
  const f=await fixture()
  const value=JSON.parse(await f.def().execute(f.args,{agent:{session:f.session}}))
  const bad=[{coordinateFrame:'rotated model preview'},{colorSpace:'BGR'},{samples:[]},{samples:value.samples.map((p,i)=>i===2?{...p,rgba:[0,1,2,256]}:p)},{attachmentId:'sha256:'+('a'.repeat(64))},{samples:[...value.samples].reverse()}]
  for(const b of bad) assert.equal(isVisualPixelEvidence({...value,...b},f.args),false)
  assert.equal(isVisualPixelEvidence(value,f.args),true)
})
test('structured bootstrap recommendation normalization and registration static checks',async()=>{
  const b=normalizeStructuredBootstrapResult({visual_kind:'general',recommended_followups:[{tool:'vision_read_pixels',target:'visible pixels',reason:'exact color'}]})
  assert.ok(b.recommended_followups.some(v=>v.tool==='vision_read_pixels'))
  assert.match(structuredBootstrapQuestion(),/vision_read_pixels/)
  for(const p of ['../src/index.js','../src/lib/runtime-i18n-boundary.js','../src/lib/runtime-i18n.js','../src/lib/structured-flow-hardening.js','../src/lib/vision-attachment-handle-runtime.ts']){
    const text=await readFile(new URL(p,import.meta.url),'utf8')
    assert.match(text,/vision_read_pixels/)
    assert.doesNotMatch(text,/name:\s*['"]vision_history['"]/)
  }
})
test('real structured-flow wrapper counts pixel evidence exactly once and enforces configured cap',async()=>{
  const {installStructuredFlowHardening,producedUsableToolEvidence}=await import('../lib/structured-flow-hardening.js')
  const f=await fixture()
  let def
  const ctx=installStructuredFlowHardening({tools:{register(x){def=x;return()=>{}}}},{visionDepthMaxCalls:1})
  ctx.tools.register(f.def())
  const result=await def.execute(f.args,{agent:{session:f.session}})
  assert.equal(producedUsableToolEvidence('vision_read_pixels',result,f.args),true)
  assert.equal(producedUsableToolEvidence('vision_history',result,f.args),false)
  const denied=JSON.parse(await def.execute(f.args,{agent:{session:f.session}}))
  assert.equal(denied.code,'VISION_DEPTH_LIMIT')
  assert.equal(f.counts.reads,1)
})
test('actual turn-budget signal cancels pending authorized read and eventually releases lease',async()=>{
  const {installStructuredFlowHardening}=await import('../lib/structured-flow-hardening.js')
  const {currentVisionTurnBudgetSignal}=await import('../lib/turn-budget-context.js')
  const f=await fixture()
  let def
  f.platform.signalFor=()=>currentVisionTurnBudgetSignal()
  f.platform.readImageBytes=async()=>{
    const signal=currentVisionTurnBudgetSignal()
    return new Promise((resolve,reject)=>{ signal.addEventListener('abort',()=>reject(signal.reason),{once:true}) })
  }
  const ctx=installStructuredFlowHardening({tools:{register(x){def=x;return()=>{}}}},{visionTurnBudgetMs:10000})
  ctx.tools.register(f.def())
  // Keep real timers alive while structured flow's own timer is unref'ed.
  const keepAlive=setTimeout(()=>{},11000)
  try{
    const denied=JSON.parse(await def.execute(f.args,{agent:{session:f.session}}))
    assert.equal(denied.code,'VISION_TURN_BUDGET_EXCEEDED')
    await new Promise(r=>setImmediate(r))
    assert.equal(f.counts.releases,0);assert.equal(f.counts.readReleases,1)
  }finally{clearTimeout(keepAlive)}
})
test('pixel evidence rejects sparse arrays in direct object validation',async()=>{
  const f=await fixture();const v=JSON.parse(await f.def().execute(f.args,{agent:{session:f.session}}))
  assert.equal(isVisualPixelEvidence({...v,samples:new Array(4)},f.args),false)
  assert.equal(isVisualPixelEvidence({...v,samples:v.samples.map((p,i)=>i===0?{...p,rgba:new Array(4)}:p)},f.args),false)
})

test('pixel-only wrapper reserves concurrent depth slots, rejects after success, releases on cancelled read',async()=>{
  const {installStructuredFlowHardening}=await import('../lib/structured-flow-hardening.js')
  const f=await fixture();let tool,step,resolve,entered
  const actualRead=f.platform.readImageBytes
  const exec={agent:{session:f.session}}
  f.platform.readImageBytes=async(...args)=>{await new Promise(r=>{resolve=r;entered()});return actualRead(...args)}
  f.platform.signalFor=e=>e?.signal
  const ctx=installStructuredFlowHardening({tools:{register(d){tool=d}},on(_n,h){step=h}},{visionDepthMaxCalls:1})
  ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
  await step({turn:1,agent:{session:f.session}},()=>({kind:'continue'}))
  ctx.tools.register(f.def())
  const start=async(e=exec)=>{let p;await new Promise(r=>{entered=r;p=tool.execute(f.args,e);p.catch(()=>{})});return {p}}
  const ac=new AbortController()
  let {p}=await start({...exec,signal:ac.signal})
  assert.equal(JSON.parse(await tool.execute(f.args,exec)).code,'VISION_DEPTH_LIMIT_IN_FLIGHT')
  ac.abort(Error('cancelled'));resolve()
  await assert.rejects(p,/cancelled|abort/i)
  assert.equal(f.counts.leases,0)
  ;({p}=await start());resolve()
  const v=JSON.parse(await p);assert.equal(v.evidenceRef,undefined)
  assert.equal(v.samples.length,4)
  assert.equal(JSON.parse(await tool.execute(f.args,exec)).code,'VISION_DEPTH_LIMIT')
  assert.equal(f.counts.leases,0)
})


test('encoded admission atomically admits at most two reads and never queues or exceeds its byte budget',async()=>{
  const admission=createPixelAttachmentReadAdmission(), limit=20*1024*1024
  const one=admission.acquire(limit),two=admission.acquire(limit)
  assert.equal(admission.acquire(1),undefined)
  assert.deepEqual(admission.stats(),{maxBytes:2*limit,maxConcurrent:2,activeBytes:2*limit,activeCount:2,queued:0,exclusive:false})
  assert.throws(()=>admission.acquire(limit+1),/encoded byte reservation/)
  const ac=new AbortController();ac.abort()
  assert.throws(()=>admission.acquire(1,{signal:ac.signal}),{name:'AbortError'})
  const first=await one, second=await two
  first();first()
  const third=await admission.acquire(1)
  assert.equal(admission.stats().activeBytes,limit+1)
  second();third()
  assert.equal(admission.stats().activeCount,0)
  assert.equal(admission.stats().activeBytes,0)
})

test('two unsettled cancelled reads do not acquire a raster permit; busy rejects before reading and settles recover',async()=>{
  const source=await fixture(), admission=createPixelAttachmentReadAdmission()
  const raster=new ImageResourceGovernor({maxConcurrent:2,maxBytes:256*1024*1024})
  const held=[],normal={reads:0,decodes:0}
  const make=slow=>createVisionPixelTools({
    readAdmission:admission, signalFor:exec=>exec.signal,
    readImageBytes:async()=>slow?new Promise(resolve=>held.push(()=>resolve({bytes:source.bytes}))):(normal.reads++,{bytes:source.bytes}),
    loadSharp:async()=>{normal.decodes++;return sharp},
    estimate:()=>2*2*12,acquire:(...args)=>raster.acquire(...args),
  })[0]
  const slow=[new AbortController(),new AbortController()]
  const work=slow.map((c,i)=>make(true).execute(source.args,{agent:{session:{...source.session,id:'slow'+i}},signal:c.signal}))
  const observed=work.map(p=>p.catch(e=>e))
  await new Promise(r=>setImmediate(r)); assert.equal(held.length,2)
  slow.forEach(c=>c.abort())
  assert.equal(admission.stats().activeCount,2)
  assert.equal(raster.stats().activeCount,0)
  const exec={agent:{session:source.session}}
  const tool=make(false)
  assert.equal(JSON.parse(await tool.execute(source.args,exec)).code,'VISION_IMAGE_READ_BUSY')
  assert.equal(normal.reads,0);assert.equal(admission.stats().queued,0)
  held.forEach(resolve=>resolve())
  assert.deepEqual((await Promise.all(observed)).map(e=>e.name),['AbortError','AbortError'])
  assert.equal(admission.stats().activeCount,0);assert.equal(normal.decodes,0)
  const result=JSON.parse(await tool.execute(source.args,exec))
  assert.equal(isVisualPixelEvidence(result,source.args),true)
  assert.deepEqual(normal,{reads:1,decodes:1})
  assert.equal(admission.stats().activeCount,0);assert.equal(raster.stats().activeCount,0)
})

test('read reservation remains through raster wait; abort releases waiting read without decoding',async()=>{
  const source=await fixture(), admission=createPixelAttachmentReadAdmission()
  const raster=new ImageResourceGovernor({maxConcurrent:1,maxBytes:1024*1024})
  const stop=await raster.acquire(64), ac=new AbortController()
  let decodes=0
  const tool=createVisionPixelTools({
    readAdmission:admission,signalFor:e=>e.signal,readImageBytes:async()=>({bytes:source.bytes}),
    loadSharp:async()=>{decodes++;return sharp},estimate:()=>48,acquire:(...args)=>raster.acquire(...args),
  })[0]
  const pending=tool.execute(source.args,{agent:{session:source.session},signal:ac.signal})
  const check=assert.rejects(pending,{name:'AbortError'})
  await new Promise(r=>setImmediate(r))
  assert.equal(admission.stats().activeCount,1);assert.equal(admission.stats().activeBytes,source.bytes.length)
  assert.equal(raster.stats().queued,1)
  ac.abort();await check
  assert.equal(admission.stats().activeCount,0);assert.equal(raster.stats().queued,0)
  assert.equal(raster.stats().activeCount,1);assert.equal(decodes,0)
  stop();assert.equal(raster.stats().activeCount,0)
})

test('late native decode completion after abort keeps raster permit until the result settles',async()=>{
  const source=await fixture(),admission=createPixelAttachmentReadAdmission()
  const raster=new ImageResourceGovernor({maxConcurrent:2,maxBytes:256*1024*1024})
  const ac=new AbortController()
  let releaseDecode,notify;const entered=new Promise(r=>notify=r)
  // Use actual Sharp output, but park native result completion deterministically.
  const delayedSharp=(...args)=>{
    const pipeline=sharp(...args),original=pipeline.toBuffer.bind(pipeline)
    pipeline.toBuffer=async(...opts)=>{
      const result=await original(...opts)
      await new Promise(r=>{releaseDecode=r;notify()})
      return result
    }
    return pipeline
  }
  const tool=createVisionPixelTools({
    readAdmission:admission,signalFor:e=>e.signal,readImageBytes:async()=>({bytes:source.bytes}),
    loadSharp:async()=>delayedSharp,estimate:()=>48,acquire:(...args)=>raster.acquire(...args),
  })[0]
  const pending=tool.execute(source.args,{agent:{session:source.session},signal:ac.signal})
  const rejected=assert.rejects(pending,{name:'AbortError'})
  await entered
  assert.equal(admission.stats().activeCount,0);assert.equal(raster.stats().activeCount,1)
  ac.abort();await new Promise(r=>setImmediate(r))
  assert.equal(raster.stats().activeCount,1)
  releaseDecode();await rejected
  assert.equal(raster.stats().activeCount,0)
})
