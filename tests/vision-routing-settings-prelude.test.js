import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import fc from 'fast-check'
import { readFileSync, existsSync } from 'node:fs'

const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

function render(saved, drafts={}, saveState={status:'idle'}) {
  let captured, index=0
  const updates=[],commits=[]
  const states=[{general:true},drafts,undefined,undefined,undefined,saveState,
    {status:'ready',groups:[{id:'demo',models:[{id:'vision'}]}],failures:[]},
    {ollama:false,lmstudio:false,developer:false},
    {status:'ready',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2}]
  const React={
    Fragment:Symbol('Fragment'),
    createElement(type,props,...children){return {type,props:props??{},children}},
    useMemo(fn){return fn()},useSyncExternalStore(_sub,get){return get()},
    useState(initial){const i=index++;return [i in states?states[i]:initial,next=>updates.push([i,next])]},
    useEffect(){},useRef(initial){return {current:initial}}
  }
  vm.runInNewContext(SETTINGS_CHUNK,{
    window:{__ModuleLoader__:{load(spec){captured=spec}},location:{hostname:'127.0.0.1'}},
    document:{documentElement:{lang:'zh-CN'}},navigator:{},
    Object,Array,String,Number,Map,Set,WeakMap,Reflect,Proxy,Symbol,Math,JSON,Error,TypeError,Promise,
    console,setTimeout(){return 1},clearTimeout(){}
  })
  const component=captured.factory().createSettingsComponent(React,{
    async commitSettingsPlan(_scope,items){
      commits.push(items.map(item=>({key:item.key,run:item.run})))
      return {landed:true,failed:false,landedFields:items.map(item=>item.key),failures:[]}
    }
  })
  const value={providers:[{provider:'demo',model:'vision',fallbacks:[]}],freeFallback:true,localOllama:{},localLmStudio:{},guidanceOverrides:[],wrappedProviders:[],...saved}
  const scope={subscribe(){return ()=>{}},getSnapshot(){return {status:'ready',writable:true,value,user:{},base:{}}},async set(){throw Error('bypassed transaction')},async load(){}}
  const tree=component({scope})
  return {tree,updates,commits,value}
}
function collect(tree,predicate,out=[]){
  if(Array.isArray(tree)){for(const child of tree)collect(child,predicate,out);return out}
  if(!tree||typeof tree!=='object')return out
  if(predicate(tree))out.push(tree)
  for(const child of tree.children??[])collect(child,predicate,out)
  return out
}
function one(tree,predicate){
  const matches=collect(tree,predicate)
  assert.equal(matches.length,1)
  return matches[0]
}
function panelOf(tree){return one(tree,n=>n.props?.['data-vr-routing-settings-panel']==='1')}
const modes=fc.constantFrom(undefined,'auto','ordered')
const backgrounds=fc.constantFrom(undefined,'off','local-free','all')
const prefs=fc.constantFrom(undefined,'balanced','quality','speed','local')

test('property: native routing separates unsaved choices, saved background authority and manual measurement',()=>{
  fc.assert(fc.property(modes,backgrounds,prefs,modes,backgrounds,prefs,(savedMode,savedBackground,savedPreference,draftMode,draftBackground,draftPreference)=>{
    const saved={routingMode:savedMode,backgroundBenchmarking:savedBackground,routingPreference:savedPreference}
    const drafts={}
    if(draftMode!==undefined)drafts.routingMode=draftMode
    if(draftBackground!==undefined)drafts.backgroundBenchmarking=draftBackground
    if(draftPreference!==undefined)drafts.routingPreference=draftPreference
    const h=render(saved,drafts),panel=panelOf(h.tree)
    const mode=draftMode??savedMode??'auto',background=draftBackground??savedBackground??'off',preference=draftPreference??savedPreference??'balanced'
    const buttons=collect(panel,n=>n.props?.className==='vr-routing-choice')
    assert.deepEqual(buttons.map(n=>n.props['data-value']),['balanced','quality','speed','local','off','local-free','all'])
    for(const button of buttons){
      assert.equal(button.props.disabled,mode!=='auto')
      assert.equal(button.props['aria-pressed'],[background,preference].includes(button.props['data-value']))
    }
    const active=(savedMode===undefined||savedMode==='auto')&&savedBackground!==undefined&&savedBackground!=='off'
    const runtime=collect(panel,n=>typeof n.type==='function'&&n.type.name==='RoutingRuntime')
    assert.equal(runtime.length,active?1:0)
    if(active){
      const status=runtime[0].type({store:{subscribe(){return()=>{}},getSnapshot(){return {body:{background:{running:{key:'demo/vision',axis:'ocr'}}}}}}})
      assert.match(status.children.join(' '),/demo\/vision/)
      assert.equal(status.props.role,'status')
    }
    // Manual measurement remains available even in explicit ordered mode.
    const cells=one(h.tree,n=>typeof n.type==='function'&&n.type.name==='BenchmarkCells')
    const measured=cells.type({...cells.props,store:{subscribe(){return()=>{}},getSnapshot(){return {body:{candidates:[],jobs:[]}}}}})
    const manual=one(measured,n=>n.props?.['data-vr-capability-primary']==='1')
    assert.equal(manual.props.disabled,false)
    assert.equal(h.commits.length,0)
  }),{numRuns:150,seed:9561})
})

test('property: native routing choices stage exactly one field; save preserves the independent authorization',async()=>{
  await fc.assert(fc.asyncProperty(fc.constantFrom('balanced','quality','speed','local','off','local-free','all'),fc.boolean(),async(choice,ordered)=>{
    const saved={routingMode:ordered?'ordered':'auto',routingPreference:'balanced',backgroundBenchmarking:'off'}
    const h=render(saved,{routingMode:'auto'})
    const panel=panelOf(h.tree)
    const button=one(panel,n=>n.props?.['data-value']===choice)
    assert.equal(button.props.disabled,false)
    button.props.onClick()
    const update=h.updates.find(([i])=>i===1)
    assert.ok(update)
    const key=['off','local-free','all'].includes(choice)?'backgroundBenchmarking':'routingPreference'
    const draft=update[1]({routingMode:'auto',freeFallback:false})
    assert.deepEqual(JSON.parse(JSON.stringify(draft)),{routingMode:'auto',freeFallback:false,[key]:choice})
    assert.equal(h.commits.length,0)
    assert.equal(h.value.backgroundBenchmarking,'off')
    const changed=render(saved,draft)
    const save=one(changed.tree,n=>n.props?.className==='vr-btn vr-btn-save vr-ia-save')
    assert.equal(save.props.disabled,false)
    await save.props.onClick()
    const plan=changed.commits[0]
    assert.ok(plan)
    const actual=Object.fromEntries(Array.from(plan,x=>[x.key,x.run.value]))
    const expected={freeFallback:false}
    if(ordered)expected.routingMode='auto'
    if(choice!==saved[key])expected[key]=choice
    assert.deepEqual(actual,expected)
  }),{numRuns:100,seed:9562})
})

test('retired routing prelude has no source file; native Settings is the sole owner',()=>{
  assert.equal(existsSync(new URL('../src/lib/vision-routing-settings-prelude.js',import.meta.url)),false)
  assert.doesNotMatch(SETTINGS_CHUNK,/routing-preview|data-vision-router-routing-settings/)
})
