import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { V2_SETTINGS_IA_CLIENT } from '../lib/v2-settings-ia-integration.js'
import { CLIENT_PRESENTATION_PRELUDE } from '../lib/client-presentation-boundary.js'

const GUIDE_OPTIONS = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['aria-expanded', 'aria-hidden', 'class'],
}

function bootMutationFence() {
  const instances = []
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback
      instances.push(this)
    }
    observe(target, options) {
      this.target = target
      this.options = options
    }
    disconnect() {}
    takeRecords() { return [] }
    emit(records) { this.callback(records, this) }
  }
  const body = {}
  const window = {
    document: { body },
    MutationObserver: FakeMutationObserver,
    __ModuleLoader__: { load(spec) { return spec } },
  }
  vm.runInNewContext(CLIENT_PRESENTATION_PRELUDE, {
    window, Object, Promise, Array, String, Proxy, Reflect,
  })
  return { window, body, instances }
}

test('settings scroll class churn cannot invalidate the guide target cache every frame', () => {
  const h = bootMutationFence()
  const seen = []
  const observer = new h.window.MutationObserver(function resolveSync(records) {
    seen.push(records.map((record) => `${record.type}:${record.attributeName || ''}`))
  })
  observer.observe(h.body, GUIDE_OPTIONS)
  const native = h.instances.at(-1)

  for (let index = 0; index < 30; index += 1) {
    native.emit([{ type: 'attributes', attributeName: 'class' }])
  }
  assert.deepEqual(seen, [])

  native.emit([
    { type: 'attributes', attributeName: 'class' },
    { type: 'attributes', attributeName: 'aria-expanded' },
  ])
  native.emit([{ type: 'childList' }])
  assert.deepEqual(seen, [['attributes:aria-expanded'], ['childList:']])
})

test('mutation fence leaves unrelated observers untouched', () => {
  const h = bootMutationFence()
  const seen = []
  const observer = new h.window.MutationObserver(function unrelatedObserver(records) {
    seen.push(records.length)
  })
  observer.observe(h.body, GUIDE_OPTIONS)
  h.instances.at(-1).emit([{ type: 'attributes', attributeName: 'class' }])
  assert.deepEqual(seen, [1])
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
