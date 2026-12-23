import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {installStructuredFlowHardening} from '../lib/structured-flow-hardening.js'
import {contextWithGroundingCoordinateFrame} from '../lib/grounding-coordinate-runtime.js'
import {evidenceToolDefinition} from '../lib/visual-evidence-bindings.js'
const idA='sha256:'+'a'.repeat(64),idB='sha256:'+'a'.repeat(63)+'b',short=idA.slice(0,20)
test('actual canonicalizer + letterbox mapper: A→B→A does not attribute B observation to A; normal A binds and all-dropped boxes are partial',async()=>{
 const workspace=await mkdtemp(path.join(tmpdir(),'dvr-evidence-actual-'))
 try{
  const width=10,height=20,bytes=await sharp({create:{width,height,channels:3,background:'#ff0000'}}).png().toBuffer()
  const ref=id=>({attachmentId:id,width,height,bytes:bytes.length,mediaType:'image/png'})
  const message=id=>({role:'user',content:[{type:'image',attachment:ref(id)}]})
  let current=[message(idA)],step,defs={},read=[],lastRead
  const session={id:'s',header:{cwd:workspace},deriveMessages:()=>current}
  const exec={agent:{session}}
  const base={tools:{register(d){defs[d.name]=d;return()=>{}}},on(_n,h){step=h},get(name){
    if(name==='attachments')return {readImage:async r=>{read.push(r.attachmentId);lastRead=r.attachmentId;current=[message(idA)];return{ref:r,data:bytes}}}
    if(name==='fs')return {resolve:async v=>path.resolve(workspace,v),readBytes:readFile}
    return undefined
  }}
  const structured=installStructuredFlowHardening(base,{})
  structured.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
  await step({turn:1,agent:{session}},()=>({kind:'continue'}))
  const recorded=new Map()
  const mapper=contextWithGroundingCoordinateFrame(structured,{core:{isAttachmentIdInput:v=>/^sha256:[a-f0-9]{64}$/i.test(v)},config:{},sessionVisionIndex:{
    recordAttachments(_s,refs){for(const r of refs)recorded.set(r.attachmentId,r)},
    lookupAttachment(_s,id){return recorded.get(id)}
  }})
  mapper.tools.register(evidenceToolDefinition)
  mapper.tools.register({name:'vision_ground',execute:async args=>{
    assert.equal((await sharp(await readFile(args.image)).metadata()).width,1000)
    return JSON.stringify({x1:300,y1:100,x2:600,y2:500})
  }})
  mapper.tools.register({name:'vision_detect',execute:async()=>JSON.stringify({elements:[{number:1,label:'padding',box:{x1:0,y1:100,x2:100,y2:200}}]})})
  const args={image:short,target:'button',annotate:false}
  const promise=defs.vision_ground.execute(args,exec);current=[message(idB)]
  const mismatch=JSON.parse(await promise)
  assert.equal(lastRead,idB);assert.equal(mismatch.evidenceRef,undefined)
  assert.equal(JSON.parse(await defs.vision_evidence.execute({operation:'list'},exec)).records.length,0)
  const result=JSON.parse(await defs.vision_ground.execute(args,exec))
  assert.equal(lastRead,idA);assert.ok(result.evidenceRef)
  const obs=JSON.parse(await defs.vision_evidence.execute({operation:'read',ref:result.evidenceRef},exec))
  assert.equal(obs.source.attachmentId,idA);assert.deepEqual(obs.items[0].box,[1,2,7,10])
  const detect=JSON.parse(await defs.vision_detect.execute({image:short,target:'bottle',annotate:false},exec))
  assert.equal(detect.elements.length,0);assert.ok(detect.evidenceRef)
  const negative=JSON.parse(await defs.vision_evidence.execute({operation:'read',ref:detect.evidenceRef},exec))
  assert.equal(negative.observation.status,'partial-mapping');assert.equal(negative.observation.target,'bottle')
  assert.deepEqual([negative.observation.reported,negative.observation.mapped],[1,0])
  assert.deepEqual(read,[idB,idA,idA])
 }finally{await rm(workspace,{recursive:true,force:true})}
})
