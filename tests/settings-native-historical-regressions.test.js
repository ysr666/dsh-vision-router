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

test('diagnostics counts enumerated models, not manual-entry placeholders',async()=>{
  const manual={id:'__vision_router_manual_model__',name:'Enter model ID',visionRouterManualEntry:true}
  const model={id:'shared',name:'Shared'}
  const mk=(id,models)=>({id,name:id,models})
  const mixed=[mk('p1',[model]),mk('p2',[manual]),mk('p3',[manual])]
  const empty=[mk('p1',[manual]),mk('p2',[manual]),mk('p3',[manual])]
  const recovered=[mk('p1',[model]),mk('p2',[{id:'shared',name:'Shared again'},{name:'Missing ID'}]),mk('p3',[{id:'third',name:'Third'}]),mk('empty',[])]
  const failures=[{id:'p2',message:'catalog temporarily unavailable'}]
  const copied=[]
  const ui=harness({page:'diagnostics',lang:'en-US',catalog:{status:'ready',groups:mixed,failures},clipboardWrite:async text=>{copied.push(text)}})
  const check=async(groups,providers,models,errors=[])=>{
    ui.states[6]={status:'ready',groups,failures:errors}
    const tree=ui.tree(),diag=card(tree,'diagnostics')
    const pairs=[['Selectable providers',providers],['Selectable models',models]]
    for(const [label,count] of pairs){
      const row=findAll(diag,node=>node.props?.className==='vr-ia-diag-row'&&textOf(node).startsWith(label+' '))
      assert.equal(row.length,1)
      assert.equal(textOf(row[0]),label+' '+count)
    }
    const report=findAll(diag,node=>node.type==='textarea'&&node.props?.['aria-label']==='Diagnostic report')
    assert.equal(report.length,1)
    const lines=report[0].props.value.split('\n')
    for(const [label,count] of pairs)assert.ok(lines.includes(label+': '+count))
    const previous=copied.length
    button(tree,'Copy diagnostics').props.onClick()
    await settle()
    assert.equal(copied.length,previous+1)
    assert.equal(copied.at(-1),report[0].props.value)
    if(errors.length)assert.equal(findAll(diag,node=>node.props?.['data-vr-catalog-partial']==='1').length,1)
  }
  await check(mixed,3,1,failures)
  await check(empty,3,0)
  await check([],0,0)
  await check(recovered,3,3)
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

test('property: self-update must have an eligible token and affirmative confirmation on the local Host',async()=>{
  await fc.assert(fc.asyncProperty(fc.boolean(),fc.boolean(),fc.constantFrom('token','', ' ',undefined,42),fc.constantFrom('yes','no','throw','missing'),async(local,supported,token,confirmation)=>{
    let confirmations=0
    const confirmImpl=confirmation==='missing'?null:()=>{confirmations++;if(confirmation==='throw')throw Error('dialog unavailable');return confirmation==='yes'}
    const checked={ok:true,updateAvailable:true,currentVersion:'3.1.4',latestVersion:'3.2.0',autoUpdate:{supported,token,profile:'web'}}
    const ui=harness({page:'diagnostics',lang:'en-US',local,confirmImpl,extraStates:{10:{status:'done',result:checked}},fetchImpl:async(url)=>({ok:true,status:200,json:async()=>url.endsWith('/self-update')?{ok:true,updated:true}:checked})})
    const tree=card(ui.tree(),'diagnostics')
    const buttons=findAll(tree,node=>node.type==='button'&&textOf(node).trim()==='Update now')
    const eligible=local&&supported&&token==='token'
    assert.equal(buttons.length,eligible?1:0)
    if(buttons.length)buttons[0].props.onClick()
    await settle()
    const writes=ui.fetchCalls.filter(([url])=>url.endsWith('/self-update'))
    const allowed=eligible&&confirmation==='yes'
    assert.equal(writes.length,allowed?1:0)
    if(allowed){assert.equal(writes[0][1].method,'POST');assert.equal(writes[0][1].headers['x-dsh-vision-router-update-token'],token)}
    if(local&&!eligible)assert.match(textOf(tree),/dsh-vision-router@3.2.0/)
    assert.equal(confirmations,eligible&&confirmation!=='missing'?1:0)
  }),{numRuns:160,seed:9721})
})

test('active maintenance controls preserve local HTTP contracts and successful readback',async()=>{
  const checked={ok:true,updateAvailable:true,currentVersion:'3.1.4',latestVersion:'3.2.0',autoUpdate:{supported:true,token:'sample-token',profile:'web'}}
  const ui=harness({page:'diagnostics',lang:'en-US',extraStates:{10:{status:'done',result:checked}},fetchImpl:async(url)=>({ok:true,status:200,json:async()=>url.includes('update-check')?checked:{ok:true}})})
  for(const label of ['Test connection','Check for updates','Update now','Open logs folder']){
    button(card(ui.tree(),'diagnostics'),label).props.onClick()
    await settle()
  }
  assert.deepEqual(ui.fetchCalls.map(([url])=>url),['/_dsh/vision-router/test-connection','/_dsh/vision-router/update-check?force=1','/_dsh/vision-router/self-update','/_dsh/vision-router/update-check?force=1','/_dsh/vision-router/logs'])
  assert.ok(ui.stateWrites.some(x=>x.slot===9&&x.next?.result?.ok===true))
  assert.ok(ui.stateWrites.some(x=>x.slot===11&&x.next?.result?.ok===true))
  assert.ok(ui.stateWrites.some(x=>x.slot===12&&x.next?.status==='logs-opened'))
  const local=harness({page:'local',lang:'en-US',drafts:{desktopScreenshot:true}})
  saveButton(local.tree(),'local').props.onClick()
  await settle()
  const permissions=local.fetchCalls.filter(([url])=>url.endsWith('/request-screenshot-permission'))
  assert.equal(permissions.length,1)
  assert.equal(permissions[0][1].method,'POST')
})

test('property #195: native manual update commands never guess an unverified profile or interpolate unsafe version text',()=>{
  const reasons=['source-cli-needs-loader','unverified-dsh-cli','profile-plugin-mismatch','profile-unresolved','profile-not-owned','profile-ambiguous',undefined]
  fc.assert(fc.property(fc.constantFrom('web','desktop','lab.1','..','.','x;echo',undefined),fc.constantFrom(...reasons),fc.constantFrom('3.2.0','3.2.0-beta.1','3.2.0;echo','latest',undefined),(profile,reason,version)=>{
    const result={ok:true,updateAvailable:true,currentVersion:'3.1.4',latestVersion:version,autoUpdate:{supported:false,profile,reason}}
    const ui=harness({page:'diagnostics',lang:'en-US',extraStates:{10:{status:'done',result}}})
    const tree=card(ui.tree(),'diagnostics')
    const commands=findAll(tree,node=>node.type==='code'&&node.props.className==='vr-ia-code').map(textOf)
    const verified=['source-cli-needs-loader','unverified-dsh-cli'].includes(reason)&&['web','desktop','lab.1'].includes(profile)
    const knownVersion=version==='3.2.0'||version==='3.2.0-beta.1'
    const expectedProfile=verified?profile:'<profile>',expectedVersion=knownVersion?version:'<version>'
    assert.deepEqual(commands,['pnpm dsh plugin --profile '+expectedProfile+' add dsh-vision-router@'+expectedVersion,'npx @deepseek-ai/dsh plugin --profile '+expectedProfile+' add dsh-vision-router@'+expectedVersion])
    if(!verified||!knownVersion)assert.match(textOf(tree),/do not run the commands as written/)
  }),{numRuns:180,seed:9752})
  const ui=harness({page:'diagnostics',lang:'en-US',extraStates:{10:{status:'done',result:{ok:true,updateAvailable:true,latestVersion:'3.2.0'}}}})
  assert.match(textOf(card(ui.tree(),'diagnostics')),/--profile <profile>/)
})

function applyDiagnosticWrites(ui, slot) {
  const writes=ui.stateWrites.filter(w=>w.slot===slot)
  for(const w of writes) ui.states[slot]=typeof w.next==='function'?w.next(ui.states[slot]):w.next
  ui.stateWrites.length=0
}
const firstDiagnosticBackend={enabled:true,baseURL:'http://127.0.0.1:11434/v1',model:'first-model',format:'openai'}
const secondDiagnosticBackend={...firstDiagnosticBackend,baseURL:'http://127.0.0.1:9999/v1',model:'different-model'}
function browserJson(body,status=200){return{ok:status>=200&&status<300,status,json:async()=>body}}

test('connection diagnostic result cannot be resurrected after active A-B-A settings',async()=>{
  const ui=harness({page:'diagnostics',lang:'en-US',persistentRefs:true,value:baseSettings({localOllama:firstDiagnosticBackend}),
    fetchImpl:async()=>browserJson({ok:true,endpoint:firstDiagnosticBackend.baseURL,models:1})})
  button(ui.tree(),'Test connection').props.onClick();await settle();applyDiagnosticWrites(ui,9)
  assert.match(textOf(ui.tree()),/Connected/)
  await ui.scope.set('localOllama',secondDiagnosticBackend)
  assert.doesNotMatch(textOf(ui.tree()),/Connected/);assert.match(textOf(ui.tree()),/Backend connection Not checked/)
  await ui.scope.set('localOllama',firstDiagnosticBackend)
  assert.doesNotMatch(textOf(ui.tree()),/Connected/);assert.match(textOf(ui.tree()),/Backend connection Not checked/)
  assert.equal(ui.fetchCalls.filter(([u])=>u.endsWith('/test-connection')).length,1,'no automatic network retest')
})

test('connection diagnostic ignores a late old response and coalesces same-render clicks',async()=>{
  let requests=0, resolveA
  const oldResult=new Promise(r=>{resolveA=r})
  const ui=harness({page:'diagnostics',lang:'en-US',persistentRefs:true,value:baseSettings({localOllama:firstDiagnosticBackend}),
    fetchImpl:async url=>url.endsWith('/test-connection')?(++requests===1?oldResult:browserJson({ok:false,error:'new unavailable'},502)):browserJson({capabilities:{},builtinFallback:[],anonymousRpmPerModel:2})})
  const click=button(ui.tree(),'Test connection').props.onClick
  click();click();await settle();applyDiagnosticWrites(ui,9)
  assert.equal(requests,1)
  const oldRequest=ui.fetchCalls.find(([u])=>u.endsWith('/test-connection'))
  ui.tree();const cleanup=await ui.runEffects()
  await ui.scope.set('localOllama',secondDiagnosticBackend)
  assert.match(textOf(ui.tree()),/Backend connection Not checked/)
  cleanup();assert.equal(oldRequest[1].signal?.aborted,true)
  button(ui.tree(),'Test connection').props.onClick();await settle();applyDiagnosticWrites(ui,9)
  assert.match(textOf(ui.tree()),/Backend connection Failed/)
  resolveA(browserJson({ok:true,endpoint:firstDiagnosticBackend.baseURL,models:1}));await settle();applyDiagnosticWrites(ui,9)
  assert.match(textOf(ui.tree()),/Backend connection Failed/);assert.doesNotMatch(textOf(ui.tree()),/Connected/)
})

test('connection diagnostic invalidates on Host/credential catalog changes without re-probing',async()=>{
  let invalidated
  const catalogOwner={subscribe(){return()=>{}},subscribeInvalidations(fn){invalidated=fn;return()=>{}},read(){return{groups:[],failures:[]}}}
  const ui=harness({page:'diagnostics',lang:'en-US',persistentRefs:true,componentProps:{catalogOwner},
    value:baseSettings({localOllama:firstDiagnosticBackend}),fetchImpl:async url=>url.endsWith('/test-connection')?browserJson({ok:true}):browserJson({capabilities:{},builtinFallback:[],anonymousRpmPerModel:2})})
  button(ui.tree(),'Test connection').props.onClick();await settle();applyDiagnosticWrites(ui,9)
  assert.match(textOf(ui.tree()),/Connected/);await ui.runEffects()
  invalidated();await settle();applyDiagnosticWrites(ui,9)
  assert.match(textOf(ui.tree()),/Backend connection Not checked/);assert.equal(ui.fetchCalls.filter(([u])=>u.endsWith('/test-connection')).length,1)
})

test('capability diagnostics never report Ready for a successful HTTP status with malformed metadata',async()=>{
  const responses=[
    {ok:true,status:200,json:async()=>{throw Error('non-JSON login response')}},
    browserJson({ok:true}),browserJson({capabilities:null,builtinFallback:[],anonymousRpmPerModel:2}),
    browserJson({capabilities:[],builtinFallback:[],anonymousRpmPerModel:2}),
    browserJson({capabilities:{},builtinFallback:[],anonymousRpmPerModel:2}),
  ]
  for(const [index,response] of responses.entries()){
    const ui=harness({page:'diagnostics',lang:'en-US',persistentRefs:true,fetchImpl:async()=>response})
    ui.tree();await ui.runEffects();applyDiagnosticWrites(ui,8)
    assert.equal(ui.states[8].status,index===responses.length-1?'ready':'error')
  }
})

test('advanced ordinary numeric controls expose their localized visible field labels',()=>{
  const cases=[
    ['en-US','Image pixel limit','Cache TTL (seconds)','Maximum cached answers'],
    ['zh-CN','图片像素上限','缓存有效期（秒）','最大缓存数量'],
  ]
  for(const [lang,pixels,ttl,entries] of cases){
    const tree=harness({page:'advanced',lang}).tree()
    for(const [label,min,max] of [[pixels,1000,100000000],[ttl,0,31536000],[entries,1,100000]]){
      const inputs=findAll(tree,node=>node.type==='input'&&node.props?.type==='number'&&node.props?.['aria-label']===label)
      assert.equal(inputs.length,1,label)
      assert.equal(inputs[0].props.min,min)
      assert.equal(inputs[0].props.max,max)
    }
  }
})
