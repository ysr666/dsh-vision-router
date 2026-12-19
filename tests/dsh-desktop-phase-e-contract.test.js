import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { MIXED, UNKNOWN, mixedModels, mixedProviderPatchLines, assertMixedPhaseESelections, assertMixedPhaseEWire } from '../scripts/dsh-desktop-phase-e-contract.mjs'
import { projectVisionModeDirectoryState, mapVisionPresentationSelection } from '../src/lib/vision-model-visibility-boundary-main.js'
import { resolveVisionModePair } from '../src/lib/client-presentation-boundary-main.js'
const expectedPng=Buffer.from('offline fixture bytes')
const userMarker='original-user', toolId='original-tool', toolMarker='original-result'
const text={type:'text',text:userMarker}
const image={type:'image_url',image_url:{url:'data:image/png;base64,'+expectedPng.toString('base64')}}
const handle='sha256:'+'a'.repeat(64)
const stockTwinText=id=>userMarker+'\nImage attachment: '+id+'\nAvailable attachment IDs: ["'+id+'"]'
const tool=[{role:'assistant',tool_calls:[{id:toolId,name:'echo'}]},{role:'tool',tool_call_id:toolId,content:toolMarker}]
const pkt=(model,block,sentTools)=>({model,messages:[{role:'user',content:[text,block]},...(sentTools?tool:[])]})
const wire=()=>({expectedPng,expectedImageHandleDigest:createHash('sha256').update(handle).digest('hex'),userMarker,toolId,toolMarker,seed:pkt(MIXED.native,image,false),native:pkt(MIXED.native,image,true),twin:{model:MIXED.text,messages:[{role:'user',content:stockTwinText(handle)},...tool]}})
test('Phase E fixture declares both models in the same synthetic provider',()=>{
  assert.equal(MIXED.provider,'fixture-phase-e-mixed')
  assert.deepEqual(mixedModels().map(m=>m.input),[['text','image'],['text']])
})
test('the stock picker hides the verified twin and the public Vision control reaches it',()=>{
  const display='Phase E Mixed Fixture'
  const native={provider:MIXED.provider,model:MIXED.native}
  const plain={provider:MIXED.provider,model:MIXED.text}
  const twin={provider:MIXED.provider+'-vision',model:MIXED.text}
  const groups=[
    {id:MIXED.provider,name:display,models:mixedModels()},
    {id:twin.provider,name:display+' + 自动识图',models:[{id:MIXED.text,input:['text','image']}]},
  ]
  const config={autoWrapProviders:true}
  assert.deepEqual(projectVisionModeDirectoryState({groups,current:native},config).groups.map(g=>g.id),[MIXED.provider])
  assert.deepEqual(mapVisionPresentationSelection({groups,current:native},plain,config),plain)
  assert.deepEqual(resolveVisionModePair(groups,plain,config),{mode:'off',target:twin})
  assert.deepEqual(resolveVisionModePair(groups,twin,config),{mode:'on',target:plain})
  assert.deepEqual(projectVisionModeDirectoryState({groups,current:twin},config).current,plain)
  assert.deepEqual(mapVisionPresentationSelection({groups,current:twin},native,config),native)
})
test('raw Phase E wire without a session field proves bytes, handle-only, and exact tool correlation',()=>{
  assert.ok(['seed','native','twin'].every(key=>!Object.hasOwn(wire()[key],'sessionId')))
  assert.deepEqual(assertMixedPhaseEWire(wire()),{originalPixelsPreserved:true,textTwinHandleOnly:true,ordinaryCorrelationPreserved:true})
  const leak=wire(); leak.twin.messages=[...leak.twin.messages,{role:'user',content:[image]}]; assert.throws(()=>assertMixedPhaseEWire(leak),/no pixels/)
  for(const invalid of ['missing', 'sha256:'+'b'.repeat(64), handle.slice(7),
    'prefix'+handle, handle+'a', 'https://fixture.invalid/'+handle]) {
    const bad=wire(); bad.twin.messages[0].content=stockTwinText(invalid)
    assert.throws(()=>assertMixedPhaseEWire(bad),/original retained handle/)
  }
  const wrongRow=wire()
  wrongRow.twin.messages[0].content=userMarker
  wrongRow.twin.messages.push({role:'user',content:'other prompt '+handle})
  assert.throws(()=>assertMixedPhaseEWire(wrongRow),/original retained handle/)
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
      [MIXED.provider,MIXED.native,['text','image'],'native','picker','false','false'],
      [MIXED.provider,MIXED.text,['text'],'text-only','picker','false','false'],
      [MIXED.provider+'-vision',MIXED.text,['text','image'],'dvr-wrapper','vision-toggle','true','false'],
      [UNKNOWN.provider,UNKNOWN.model,null,'metadata-unavailable','picker','false','true'],
      [MIXED.provider,MIXED.native,['text','image'],'native','picker','false','false'],
    ].map(([provider,model,modalities,nativeState,action,pressed,ariaDisabled],i)=>({provider,model,modalities,nativeState,
      action,pressed,ariaDisabled,sessionTag:tag,count:5+i}))
  }
  assert.equal(assertMixedPhaseESelections(rows(),initial).sameSession,true)
  assert.equal(assertMixedPhaseESelections(rows(),initial).hiddenTwinViaVisionToggle,true)
  assert.equal(assertMixedPhaseESelections(rows(),initial).coldReloadTested,false)
  const wrong=rows();wrong[2].provider=MIXED.provider;assert.throws(()=>assertMixedPhaseESelections(wrong,initial))
  const internalPicker=rows();internalPicker[2].action='picker';assert.throws(()=>assertMixedPhaseESelections(internalPicker,initial))
  const failedEnable=rows();failedEnable[2].pressed='false';assert.throws(()=>assertMixedPhaseESelections(failedEnable,initial))
  const switched=rows();switched[2].sessionTag='b'.repeat(64);assert.throws(()=>assertMixedPhaseESelections(switched,initial),/same Host Session/)
  const stale=rows();stale[2].count=6;assert.throws(()=>assertMixedPhaseESelections(stale,initial),/same Host Session/)
  const guessed=rows();guessed[3].modalities=['text'];assert.throws(()=>assertMixedPhaseESelections(guessed,initial))
  const actionable=rows();actionable[3].ariaDisabled='false';assert.throws(()=>assertMixedPhaseESelections(actionable,initial))
  const enabled=rows();enabled[3].pressed='true';assert.throws(()=>assertMixedPhaseESelections(enabled,initial))
})
