import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { V2_SETTINGS_IA_CLIENT } from '../lib/v2-settings-ia-integration.js'
import { CLIENT_PRESENTATION_PRELUDE } from '../lib/client-presentation-boundary.js'

test('active guide filters scroll class churn in its own observer, not globally', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const start = source.indexOf('    function guideMutationRelevant(')
  const end = source.indexOf('    function ensureGuideRuntime(', start)
  assert.ok(start >= 0 && end > start)
  const relevant = vm.runInNewContext(source.slice(start, end) + ';guideMutationRelevant', {})
  const target = {}, other = {}, owned = { matches: () => true }
  for (let i = 0; i < 30; i++) {
    assert.equal(relevant({type:'attributes', attributeName:'class', target:other}, target), false)
    assert.equal(relevant({type:'attributes', attributeName:'disabled', target:other}, target), false)
  }
  assert.equal(relevant({type:'attributes', attributeName:'aria-expanded', target:other}, target), true)
  assert.equal(relevant({type:'attributes', attributeName:'aria-pressed', target}, target), true)
  assert.equal(relevant({type:'childList', target:other, addedNodes:[{}]}, target), true)
  assert.equal(relevant({type:'childList', target:other, addedNodes:[owned]}, target), false)
  assert.match(source, /records\.some\(record => guideMutationRelevant\(record, visionGuideResolved\.target\)\)/)
})

test('chat presentation leaves the global MutationObserver constructor untouched', () => {
  class FakeMutationObserver {}
  const window = { document:{body:{}}, MutationObserver:FakeMutationObserver,
    __ModuleLoader__:{load(spec){return spec}} }
  vm.runInNewContext(CLIENT_PRESENTATION_PRELUDE, {window,Object,Promise,Array,String,Proxy,Reflect})
  assert.equal(window.MutationObserver, FakeMutationObserver)
})

test('routing IA ignores unrelated Host mutations but discovers inserted DVR settings', () => {
  let callback
  let timers = 0
  const document = { documentElement: {}, addEventListener(){}, querySelector(){ return null } }
  const context = {
    document,
    MutationObserver: class { constructor(fn){ callback=fn } observe(){} },
    setTimeout(fn){ timers++; context.pending=fn; return timers },
  }
  vm.runInNewContext(V2_SETTINGS_IA_CLIENT, context)
  context.pending()
  const outside={nodeType:1,closest(){return null},matches(){return false},querySelector(){return null}}
  const inside={...outside,closest(){return inside},matches(){return true}}
  for(let i=0;i<100;i++){
    callback([{type:'attributes',target:outside,attributeName:'disabled'}])
    callback([{type:'childList',target:outside,addedNodes:[outside],removedNodes:[]}])
  }
  assert.equal(timers,1,'unrelated changes must not schedule a routing scan')
  callback([{type:'childList',target:outside,addedNodes:[inside],removedNodes:[]}])
  assert.equal(timers,2,'DVR insertion must trigger reconciliation')
  context.pending()
  callback([{type:'attributes',target:inside,attributeName:'data-vr-dirty'}])
  assert.equal(timers,3,'DVR dirty state still triggers reconciliation')
})
