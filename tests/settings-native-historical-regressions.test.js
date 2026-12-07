import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { harness, button, card, findAll, textOf, settle } from './helpers/native-settings-harness.js'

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
