import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createVisionPixelTools} from '../lib/vision-pixel-readout.js'
import {evidenceToolDefinition} from '../lib/visual-evidence-bindings.js'
import {installStructuredFlowHardening} from '../lib/structured-flow-hardening.js'
import sharp from 'sharp'
test('real VISTA v2 decoded RGBA + structured validator + OpenVL evidence retrieval compose',async()=>{
 const bytes=await sharp(Buffer.from([11,22,33,255]),{raw:{width:1,height:1,channels:4}}).png().toBuffer()
 const id='sha256:'+createHash('sha256').update(bytes).digest('hex'),ref={attachmentId:id,width:1,height:1,bytes:bytes.length,mediaType:'image/png'}
 let current=[{role:'user',content:[{type:'image',attachment:ref}]}], calls=0,step,defs={}
 const session={id:'test',deriveMessages:()=>current},exec={agent:{session}}
 const ctx=installStructuredFlowHardening({tools:{register(d){defs[d.name]=d}},on(n,h){step=h}},{visionDepthMaxCalls:1})
 ctx.on('agent/pre-step',async()=>({kind:'continue',messages:[]}))
 await step({turn:1,agent:{session}},()=>({kind:'continue'}))
 ctx.tools.register(evidenceToolDefinition)
 ctx.tools.register(createVisionPixelTools({readImageBytes:async()=>{calls++;return{bytes}},loadSharp:async()=>sharp,acquire:async()=>()=>{},estimate:()=>12,signalFor:()=>undefined})[0])
 const args={attachmentId:id,region:[0,0,1,1],rows:1,columns:1}
 const result=JSON.parse(await defs.vision_read_pixels.execute(args,exec))
 assert.ok(result.evidenceRef);assert.deepEqual(result.samples[0].rgba,[11,22,33,255])
 const evidence=JSON.parse(await defs.vision_evidence.execute({operation:'read',ref:result.evidenceRef,number:1},exec))
 assert.deepEqual(evidence.item.rgba,[11,22,33,255]);assert.equal(calls,1)
 assert.equal(JSON.parse(await defs.vision_read_pixels.execute(args,exec)).code,'VISION_DEPTH_LIMIT')
 current=[];assert.equal(JSON.parse(await defs.vision_evidence.execute({operation:'read',ref:result.evidenceRef},exec)).code,'VISION_EVIDENCE_EXPIRED')
})
