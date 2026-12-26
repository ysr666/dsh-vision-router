import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBenchmarkProjection,candidate,snapshot,SETTINGS_CHUNK} from './helpers/native-benchmark-projection.js'
const ui=nativeBenchmarkProjection()
const selection={provider:'p',model:'m'}

test('Host text-only is advisory, measured rejection stops profiling',()=>{
 for(const state of ['declared-text-only','awaiting-verification','measured-text-only']){
  const c=candidate({state},{imageCapability:'text-only'})
  const v=ui.benchmarkView(snapshot(c),selection)
  assert.match(v.status,state==='declared-text-only'?/advisory only/:state==='awaiting-verification'?/waiting for real background verification/:/image input rejected/)
  assert.equal(ui.pollDelay(snapshot(c)),state==='awaiting-verification'?3000:0)
 }
})
test('retryable deferred and stopped Host states retain distinct status and cadence',()=>{
 for(const state of ['deferred','stopped']){
  const c=candidate({state,deferred:{retryable:state==='deferred',errorClass:'unavailable'}})
  const v=ui.benchmarkView(snapshot(c),selection)
  assert.match(v.status,state==='deferred'?/will retry later/:/no automatic retry/)
  assert.match(v.status,/Model unavailable/)
  assert.equal(ui.pollDelay(snapshot(c)),state==='deferred'?3000:0)
 }
})
test('queued manual benchmark does not display another run’s background progress',()=>{
 const c=candidate({state:'running',running:{completed:2,total:6}})
 const manual={id:'job',key:c.key,fingerprint:c.fingerprint,state:'queued',position:1,completed:0,total:6}
 const view=ui.benchmarkView(snapshot(c,[manual]),selection)
 assert.match(view.status,/Queued/)
 assert.equal(view.completed,0)
 assert.equal(view.total,0)
})

test('running benchmark text and progress use the same normalized counters',()=>{
 const c=candidate({state:'running',running:{completed:8,total:6}})
 const manual={id:'job',key:c.key,fingerprint:c.fingerprint,state:'running',completed:8,total:6}
 for(const body of [snapshot(c),snapshot(c,[manual])]){
  const view=ui.benchmarkView(body,selection)
  assert.equal(view.completed,6)
  assert.equal(view.total,6)
  assert.match(view.status,/Benchmarking 6\/6/)
 }
})

test('benchmark snapshot publication coalesces identical bodies and teardown aborts polling',()=>{
 assert.match(SETTINGS_CHUNK,/same\(previous\.body,body\)\?previous/)
 assert.match(SETTINGS_CHUNK,/controller\.abort\(\);clearTimeout\(timer\)/)
 assert.match(SETTINGS_CHUNK,/removeEventListener\('vision-router:capability-updated',refresh\)/)
 assert.doesNotMatch(SETTINGS_CHUNK,/function backgroundEligible\(|function backgroundExcluded\(/)
})
