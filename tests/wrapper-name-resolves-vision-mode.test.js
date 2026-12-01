// End-to-end of the decision chain that gates the composer vision control:
// the wrapper's registered display name → the model directory → the resolver
// that produces on/off/unavailable for the toggle.
//
// Both sides are real modules: the naming helper added by this change and the
// shipped resolver in client-presentation-boundary.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { wrapperDisplayNameFor } from '../lib/wrapper-display-name.js'
import { resolveVisionModePair } from '../lib/client-presentation-boundary.js'

const MODEL = 'deepseek-flash'
const CONFIG = { wrapperRoute: 'deepseek-vision', autoWrapProviders: true }

function directory(sourceName, wrapperName) {
  return [
    { id: 'deepseek-official', name: sourceName, models: [{ id: MODEL }] },
    { id: 'deepseek-vision', name: wrapperName, models: [{ id: MODEL }] },
  ]
}

const resolve = (sourceName, wrapperName, provider) =>
  resolveVisionModePair(directory(sourceName, wrapperName), { provider, model: MODEL }, CONFIG).mode

test('a renamed official row keeps the wrapper resolvable', () => {
  for (const sourceName of ['DeepSeek API', 'DeepSeek 官方', 'DeepSeek']) {
    const wrapperName = wrapperDisplayNameFor(sourceName)
    assert.equal(resolve(sourceName, wrapperName, 'deepseek-vision'), 'on', sourceName)
    assert.equal(resolve(sourceName, wrapperName, 'deepseek-official'), 'off', sourceName)
  }
})

test('without authority the legacy name fallback remains conservative', () => {
  const literal = 'DeepSeek + 自动识图'
  assert.equal(resolve('DeepSeek', literal, 'deepseek-vision'), 'on')
  // This is the reported regression: any other official display name loses the
  // control entirely because the directory name can never match the literal.
  assert.equal(resolve('DeepSeek API', literal, 'deepseek-vision'), 'unavailable')
  assert.equal(resolve('DeepSeek API', literal, 'deepseek-official'), 'unavailable')
})

test('an unusable source name still yields a resolvable wrapper', () => {
  for (const sourceName of ['', '  ', '  DeepSeek API  ', 'DeepSeek API + 自动识图', undefined]) {
    const wrapperName = wrapperDisplayNameFor(sourceName)
    assert.equal(resolve(sourceName, wrapperName, 'deepseek-vision'), 'on', String(sourceName))
    assert.equal(resolve(sourceName, wrapperName, 'deepseek-official'), 'off', String(sourceName))
  }
})

test('authoritative identity ignores presentation names and rejects foreign, ambiguous and withdrawn routes', () => {
  const ownedRoute = 'custom-wrapper'
  const catalog = directory('DeepSeek API', 'arbitrary wrapper label')
  catalog[1].id = ownedRoute
  catalog.push({ id: 'foreign-vision', name: 'DeepSeek API + 自动识图', models: [{ id: MODEL }] })
  let routes = new Map([[ownedRoute, 'deepseek-official']])
  const ownership = { sourceFor: id => routes.get(id) }
  const resolveOwned = (provider, groups = catalog, model = MODEL) =>
    resolveVisionModePair(groups, { provider, model, reasoningEffort: 'high' }, CONFIG, ownership)
  assert.deepEqual(resolveOwned('deepseek-official'), { mode: 'off', target: { provider: ownedRoute, model: MODEL, reasoningEffort: 'high' } })
  assert.equal(resolveOwned(ownedRoute).target.provider, 'deepseek-official')
  assert.equal(resolveOwned('foreign-vision').mode, 'unavailable')
  assert.equal(resolveOwned('deepseek-official', catalog, 'not-present').mode, 'unavailable')
  assert.equal(resolveOwned('deepseek-official', [...catalog, { ...catalog[1] }]).mode, 'unavailable')
  routes.set('foreign-vision', 'deepseek-official')
  assert.equal(resolveOwned('deepseek-official').mode, 'unavailable')
  routes = new Map()
  assert.equal(resolveOwned('deepseek-official').mode, 'unavailable')
  assert.equal(resolveOwned(ownedRoute).mode, 'unavailable')
})
