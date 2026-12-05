import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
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

test('the native Settings component has no document-wide reconciliation observer', () => {
  const source = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /MutationObserver|document\.querySelector\(|document\.addEventListener\(['"]scroll/)
})
