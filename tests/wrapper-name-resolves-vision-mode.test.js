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

test('the historic literal only works while the official row is called DeepSeek', () => {
  const literal = 'DeepSeek + 自动识图'
  assert.equal(resolve('DeepSeek', literal, 'deepseek-vision'), 'on')
  // This is the reported regression: any other official display name loses the
  // control entirely because the directory name can never match the literal.
  assert.equal(resolve('DeepSeek API', literal, 'deepseek-vision'), 'unavailable')
  assert.equal(resolve('DeepSeek API', literal, 'deepseek-official'), 'unavailable')
})

test('an unusable source name still yields a resolvable wrapper', () => {
  const wrapperName = wrapperDisplayNameFor('')
  assert.equal(resolve('DeepSeek', wrapperName, 'deepseek-vision'), 'on')
  assert.equal(resolve('DeepSeek', wrapperName, 'deepseek-official'), 'off')
})
