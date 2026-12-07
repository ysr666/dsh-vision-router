import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import {existsSync} from 'node:fs'
import {nativeBenchmarkProjection,candidate,snapshot,SETTINGS_CHUNK} from './helpers/native-benchmark-projection.js'
import {harness,one,findAll,textOf} from './helpers/native-settings-harness.js'

const ui=nativeBenchmarkProjection()
const axes=['structured','ocr','document','grounding','general']
const selection={provider:'p',model:'m'}
const stateCopy={
  'running':/Benchmarking/,
  'measured-text-only':/Measured text-only.*profiling stopped/,
  'deferred':/Background benchmark deferred.*will retry later/,
  'stopped':/Background benchmark stopped.*no automatic retry/,
  'measured-waiting':/waiting for background profiling/,
  'measured':/Tested/,
  'paused':/profiling paused/,
  'awaiting-verification':/waiting for real background verification/,
  'waiting':/Waiting for background benchmark/,
  'declared-text-only':/advisory only/,
  'unavailable':/Benchmark unavailable/,
  'policy-excluded':/current background mode will not test/,
}

test('retired decorator is absent from tracked and built source; native chunk owns the benchmark',()=>{
  for(const root of ['../src/lib/','../lib/'])assert.equal(existsSync(new URL(root+'vision-capability-benchmark-client.js',import.meta.url)),false)
  assert.match(SETTINGS_CHUNK,/function BenchmarkCells/)
  assert.match(SETTINGS_CHUNK,/function BenchmarkDialog/)
  assert.doesNotMatch(SETTINGS_CHUNK,/data-vision-router-capability-benchmark|function legacyRenderControl/)
})

test('property: Host presentation alone determines background status, polling and bounded progress',()=>{
  fc.assert(fc.property(fc.constantFrom(...Object.keys(stateCopy)),fc.boolean(),fc.integer({min:0,max:10}),fc.integer({min:1,max:6}),(state,retryable,completed,total)=>{
    const c=candidate({state,running:{completed,total,elapsedMs:1500,axis:'ocr'},deferred:{retryable,errorClass:'rate-limit'}})
    // Contradictory legacy runtime fields must not create a second owner.
    const body={...snapshot(c),background:{running:{key:'other'},excluded:[c.key]}}
    const before=JSON.stringify(body)
    const v=ui.benchmarkView(body,selection)
    assert.match(v.status,stateCopy[state])
    const pending=['waiting','paused','awaiting-verification','measured-waiting'].includes(state)||state==='deferred'&&retryable
    assert.equal(ui.pollDelay(body),state==='running'?1000:pending?3000:0)
    assert.equal(v.total,state==='running'?total:0)
    assert.equal(v.completed,state==='running'?Math.min(completed,total):0)
    assert.equal(JSON.stringify(body),before)
  }),{numRuns:300,seed:9631})
})

test('property: only matching deployment jobs can drive active manual controls',()=>{
  fc.assert(fc.property(fc.constantFrom('running','queued','failed','completed','cancelled'),fc.boolean(),fc.integer({min:0,max:10}),(state,same,completed)=>{
    const c=candidate({state:'policy-excluded'})
    const job={id:'job',key:c.key,fingerprint:same?c.fingerprint:'old',state,completed,total:6,position:2,errorClass:'visual-proof'}
    const v=ui.benchmarkView(snapshot(c,[job]),selection)
    assert.equal(v.action,same&&['running','queued'].includes(state)?'cancel':'menu')
    assert.equal(v.total,same&&state==='running'?6:0)
    if(same&&state==='running')assert.equal(v.completed,Math.min(completed,6))
    if(!same)assert.match(v.status,/Not benchmarked/)
  }),{numRuns:160,seed:9632})
})

test('property: every confirmation identity, authority and cost field is required',()=>{
  fc.assert(fc.property(fc.constantFrom('key','provider','model','fingerprint','cloudCostWarning','imageCapability','benchmarkable'),fc.boolean(),(field,changed)=>{
    const c=candidate({state:'waiting'}),next={...c}
    if(changed)next[field]=typeof c[field]==='boolean'?!c[field]:c[field]+'-changed'
    assert.equal(ui.matchesConfirmedCandidate(next,c),!changed)
  }),{numRuns:100,seed:9633})
})

test('property: declared measured axes dominate numeric legacy placeholders',()=>{
  fc.assert(fc.property(fc.subarray(axes),fc.integer({min:1,max:100000}),fc.integer({min:1,max:100000}),(covered,base,override)=>{
    const measured={measuredAxes:covered,scores:Object.fromEntries(axes.map(axis=>[axis,0])),measuredAt:base,measuredAtByAxis:{ocr:override}}
    assert.deepEqual(Array.from(ui.coverageOf(measured)),axes.filter(axis=>covered.includes(axis)))
    const kind=covered.length===5?'Full':covered.includes('ocr')&&covered.includes('general')?'Basic':'Partial'
    assert.match(ui.coverageKindText(measured),new RegExp('^'+kind))
    assert.equal(ui.axisMeasuredAt(measured,'ocr'),override)
    assert.equal(ui.axisMeasuredAt(measured,'general'),base)
  }),{numRuns:150,seed:9634})
})

test('legacy coverage and score-only profiles remain readable',()=>{
  assert.deepEqual(Array.from(ui.coverageOf({coverage:['general','ocr'],scores:{document:0}})),['ocr','general'])
  assert.deepEqual(Array.from(ui.coverageOf({scores:{general:0,ocr:0.9,document:NaN}})),['ocr','general'])
  assert.match(ui.coverageKindText({measuredAxes:['general','ocr']}),/^Basic/)
})

test('native benchmark modal has distinct exact check and one confirmed full test; remote cannot execute either',()=>{
  for(const local of [true,false]){
    const view=harness({local,extraStates:{18:{selection}},value:{providers:[{...selection,fallbacks:[]}]},lang:'en'})
    const tree=view.tree()
    const modal=one(tree,n=>n.props?.benchmarkModal)
    const c=candidate({state:'declared-text-only'},{imageCapability:'text-only'})
    const dialog=modal.type({...modal.props,store:{...modal.props.store,getSnapshot:()=>({body:snapshot(c)})}})
    const exact=one(dialog,n=>n.props?.['data-vr-exact-check-button']==='1')
    const full=one(dialog,n=>n.props?.['data-modal-action']==='full')
    assert.equal(exact.props.disabled,!local)
    assert.equal(full.props.disabled,!local)
    assert.match(textOf(dialog),/Generated test images; cloud requests may incur fees/)
    assert.match(textOf(dialog),/About 6 requests/)
    assert.match(textOf(dialog),/1 request/)
    assert.match(textOf(dialog),/advisory only/)
    assert.equal(view.calls.length,0)
  }
})

test('native profile table uses measured axes only and explains latency provenance',()=>{
  const view=harness({extraStates:{18:{selection}},value:{providers:[{...selection,fallbacks:[]}]},lang:'en'})
  const modal=one(view.tree(),n=>n.props?.benchmarkModal)
  const c=candidate({state:'measured'},{measured:{measuredAxes:['general','ocr'],scores:{general:.9,ocr:.8,grounding:0},groundingDiagnostic:{parse:'ok'}}})
  const dialog=modal.type({...modal.props,store:{...modal.props.store,getSnapshot:()=>({body:snapshot(c)})}})
  assert.equal(findAll(dialog,n=>n.type==='tbody').length,1)
  const body=one(dialog,n=>n.type==='tbody')
  assert.equal(findAll(body,n=>n.type==='tr').length,5)
  assert.equal(findAll(body,n=>n.type==='td'&&textOf(n)==='Not tested').length,3)
  assert.match(textOf(dialog),/historical benchmark latency is not used for speed or balanced routing/)
  assert.match(textOf(dialog),/Grounding developer details/)
  assert.doesNotMatch(textOf(dialog),/Diagnose grounding|Repair grounding/)
  assert.equal(view.calls.length,0)
})

test('native background running and manual queued/running are distinguishable',()=>{
  let c=candidate({state:'running',running:{completed:1,total:6,elapsedMs:2000,axis:'ocr'}})
  let v=ui.benchmarkView(snapshot(c),selection)
  assert.match(v.status,/1\/6.*background/)
  assert.equal(v.disabled,true)
  for(const state of ['queued','running']){
    const job={id:'job',key:c.key,fingerprint:c.fingerprint,state,position:2,completed:3,total:6,currentIntent:'ocr',elapsedMs:2000}
    v=ui.benchmarkView(snapshot(c,[job]),selection)
    assert.equal(v.jobId,'job')
    assert.equal(v.action,'cancel')
    assert.match(v.status,state==='queued'?/Queued/:/3\/6/)
  }
})

test('outside pool still allows an explicit exact check but does not invent a profile',()=>{
  const v=ui.benchmarkView({candidates:[],jobs:[]},selection)
  assert.match(v.status,/No capability data/)
  assert.match(v.detail,/Test vision can still verify/)
  assert.equal(v.visible,false)
  assert.equal(ui.pollDelay({candidates:[],jobs:[]}),0)
})
