import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { MIXED, UNKNOWN, mixedModels, mixedProviderPatchLines, assertMixedPhaseESelections, assertMixedPhaseEWire } from '../scripts/dsh-desktop-phase-e-contract.mjs'
const expectedPng=Buffer.from('offline fixture bytes')
const userMarker='original-user', toolId='original-tool', toolMarker='original-result'
const text={type:'text',text:userMarker}
const image={type:'image_url',image_url:{url:'data:image/png;base64,'+expectedPng.toString('base64')}}
const handle={type:'text',text:'[attached image: sha256:fixture]'}
const tool=[{role:'assistant',tool_calls:[{id:toolId,name:'echo'}]},{role:'tool',tool_call_id:toolId,content:toolMarker}]
const pkt=(model,block,sentTools)=>({model,messages:[{role:'user',content:[text,block]},...(sentTools?tool:[])]})
const wire=()=>({expectedPng,expectedImageHandleDigest:createHash('sha256').update('sha256:fixture').digest('hex'),userMarker,toolId,toolMarker,seed:pkt(MIXED.native,image,false),native:pkt(MIXED.native,image,true),twin:pkt(MIXED.text,handle,true)})
test('Phase E fixture declares both models in the same synthetic provider',()=>{
  assert.equal(MIXED.provider,'fixture-phase-e-mixed')
  assert.deepEqual(mixedModels().map(m=>m.input),[['text','image'],['text']])
})
test('raw Phase E wire without a session field proves bytes, handle-only, and exact tool correlation',()=>{
  assert.ok(['seed','native','twin'].every(key=>!Object.hasOwn(wire()[key],'sessionId')))
  assert.deepEqual(assertMixedPhaseEWire(wire()),{originalPixelsPreserved:true,textTwinHandleOnly:true,ordinaryCorrelationPreserved:true})
  const leak=wire(); leak.twin.messages=[...leak.twin.messages,{role:'user',content:[image]}]; assert.throws(()=>assertMixedPhaseEWire(leak),/no pixels/)
  const wrongHandle=wire(); wrongHandle.twin=pkt(MIXED.text,{type:'text',text:'[attached image: different]'},true); assert.throws(()=>assertMixedPhaseEWire(wrongHandle),/original retained handle/)
  const lost=wire(); lost.twin.messages=lost.twin.messages.slice(0,-1); assert.throws(()=>assertMixedPhaseEWire(lost),/result omitted/)
  const wrong=wire(); wrong.expectedPng=Buffer.from('different'); assert.throws(()=>assertMixedPhaseEWire(wrong))
})

test('the source-built Desktop fixture has two forms for one loopback provider only', () => {
  const lines = mixedProviderPatchLines('http://127.0.0.1:17097/v1')
  assert.equal(lines.filter(line => line === '      '+MIXED.provider+':').length,1)
  assert.equal(lines.filter(line=>line.includes('- id:')).length,2)
  assert.throws(()=>mixedProviderPatchLines('https://fixture.invalid/v1'), /loopback/)
  assert.throws(()=>mixedProviderPatchLines('http://user@127.0.0.1/v1'), /loopback/)
})
test('mixed and unknown picker cannot pass by model label, wrong Session, guessed metadata or a stale row', () => {
  const tag='a'.repeat(64), initial={sessionTag:tag,count:4}
  function rows() {
    return [
      [MIXED.provider,MIXED.native,['text','image'],'native'],
      [MIXED.provider+'-vision',MIXED.text,['text','image'],'dvr-wrapper'],
      [UNKNOWN.provider,UNKNOWN.model,null,'metadata-unavailable'],
      [MIXED.provider,MIXED.native,['text','image'],'native'],
    ].map(([provider,model,modalities,nativeState],i)=>({provider,model,modalities,nativeState,
      pressed:'false',ariaDisabled:i===2?'true':'false',sessionTag:tag,count:5+i}))
  }
  assert.equal(assertMixedPhaseESelections(rows(),initial).sameSession,true)
  assert.equal(assertMixedPhaseESelections(rows(),initial).coldReloadTested,false)
  const wrong=rows();wrong[1].provider=MIXED.provider;assert.throws(()=>assertMixedPhaseESelections(wrong,initial))
  const switched=rows();switched[1].sessionTag='b'.repeat(64);assert.throws(()=>assertMixedPhaseESelections(switched,initial),/same Host Session/)
  const stale=rows();stale[1].count=5;assert.throws(()=>assertMixedPhaseESelections(stale,initial),/same Host Session/)
  const guessed=rows();guessed[2].modalities=['text'];assert.throws(()=>assertMixedPhaseESelections(guessed,initial))
  const actionable=rows();actionable[2].ariaDisabled='false';assert.throws(()=>assertMixedPhaseESelections(actionable,initial))
  const enabled=rows();enabled[2].pressed='true';assert.throws(()=>assertMixedPhaseESelections(enabled,initial))
})
