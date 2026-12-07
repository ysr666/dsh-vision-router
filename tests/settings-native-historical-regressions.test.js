import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { harness, baseSettings, button, card, findAll, textOf, settle, saveButton } from './helpers/native-settings-harness.js'

test('property #200: active Settings shows partial failures without dropping successful models',()=>{
  fc.assert(fc.property(fc.array(fc.record({id:fc.string({minLength:1,maxLength:20}),name:fc.string({minLength:1,maxLength:20}),message:fc.string({minLength:1,maxLength:20})}),{minLength:1,maxLength:5}),failures=>{
    const catalog={status:'ready',groups:[{id:'healthy',models:[{id:'vision',name:'Vision'}]}],failures}
    for(const page of ['general','diagnostics']){
      const ui=harness({page,catalog,value:{providers:[{provider:'healthy',model:'vision',fallbacks:[]}]},lang:'en-US'})
      const tree=ui.tree(),notice=findAll(card(tree,page),node=>node.props?.['data-vr-catalog-partial']==='1')
      assert.equal(notice.length,1)
      for(const row of failures)assert.ok(textOf(notice[0]).includes(row.message))
      if(page==='general')assert.ok(textOf(tree).includes('vision'))
    }
  }),{numRuns:100,seed:9703})
})

test('property: active Settings never treats malformed update-check responses as successful',async()=>{
  await fc.assert(fc.asyncProperty(fc.oneof(fc.constant(null),fc.constant(undefined),fc.string(),fc.integer(),fc.record({ok:fc.oneof(fc.integer(),fc.string(),fc.constant(null))})),async body=>{
    const ui=harness({page:'diagnostics',lang:'en-US',fetchImpl:async()=>({ok:true,status:200,json:async()=>body})})
    button(ui.tree(),'Check for updates').props.onClick()
    await settle()
    const updates=ui.stateWrites.filter(w=>w.next?.status==='done'&&w.next?.result)
    assert.equal(updates.length,1)
    assert.equal(updates[0].next.result.ok,false)
    assert.match(updates[0].next.result.error,/invalid response/)
  }),{numRuns:100,seed:9704})
})

test('property: native partial-save only removes fields confirmed in Host readback',async()=>{
  await fc.assert(fc.asyncProperty(fc.boolean(),fc.boolean(),async (landCache,landScale)=>{
    const drafts={cache:false,downscale:false}
    const landedFields=[...(landCache?['cache']:[]),...(landScale?['downscale']:[])]
    const failures=['cache','downscale'].filter(key=>!landedFields.includes(key)).map(field=>({field,operation:'set',reason:'readback-mismatch',detail:'not persisted'}))
    const ui=harness({page:'advanced',value:baseSettings({cache:true,downscale:true}),drafts,lang:'en-US',helpers:{async commitSettingsPlan(_scope,items){assert.deepEqual(Array.from(items,x=>x.key).sort(),['cache','downscale']);return {landed:!failures.length,failed:!!failures.length,landedFields,failures}}}})
    saveButton(ui.tree(),'advanced').props.onClick()
    await settle()
    const update=ui.stateWrites.find(x=>x.slot===1&&typeof x.next==='function')
    assert.ok(update)
    const remaining=update.next(drafts)
    assert.deepEqual(Object.keys(remaining).sort(),failures.map(x=>x.field).sort())
  }),{numRuns:100,seed:9711})
})

test('property: free fallback capacity is based only on the reported catalog and RPM',()=>{
  fc.assert(fc.property(fc.integer({min:1,max:8}),fc.integer({min:1,max:10}),(count,rpm)=>{
    const ui=harness({page:'diagnostics',lang:'en-US',caps:{status:'ready',capabilities:{},builtinFallback:Array.from({length:count},(_,i)=>({id:'model-'+i})),anonymousRpmPerModel:rpm}})
    assert.ok(textOf(ui.tree()).includes(count+' × '+rpm+' = '+(count*rpm)+' RPM'))
  }),{numRuns:100,seed:9712})
  const absent=harness({page:'diagnostics',lang:'en-US'}).tree()
  assert.doesNotMatch(textOf(absent),/Free model nominal rate limit/)
})

test('property: Host-owned DeepSeek advisory appears only for the authoritative completed diagnostic',()=>{
  fc.assert(fc.property(fc.constantFrom('idle','running','done'),fc.constantFrom('host-owned-official-unavailable','other',undefined),(status,reason)=>{
    const ui=harness({page:'diagnostics',lang:'en-US',extraStates:{9:{status,result:{ok:true,stealth:{reason}}}}})
    const notices=findAll(card(ui.tree(),'diagnostics'),node=>node.props?.['data-vr-host-owned-deepseek']==='1')
    assert.equal(notices.length,status==='done'&&reason==='host-owned-official-unavailable'?1:0)
    if(notices.length)assert.match(textOf(notices[0]),/will not recreate it/)
  }),{numRuns:100,seed:9713})
})
