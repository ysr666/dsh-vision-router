// The composer vision control resolves the built-in DeepSeek wrapper by name:
// it reads the official provider's display name from the model directory and
// expects the wrapper group to be called `${sourceName} + 自动识图`.
//
// The official row is user visible and renamed per deployment ("DeepSeek API",
// "DeepSeek 官方", ...), so the wrapper name has to follow it. When it was a
// literal, `resolveVisionModePair` returned `unavailable` on every deployment
// whose official row was not named exactly "DeepSeek" — the composer chip then
// reported "当前模型没有对应的「+ 自动识图」版本" and could not be switched on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  WRAPPER_DISPLAY_NAME_FALLBACK,
  wrapperDisplayNameFor,
} from '../lib/wrapper-display-name.js'

const SOURCE = fileURLToPath(new URL('../src/index.js', import.meta.url))

test('the wrapper name follows the official provider display name', () => {
  assert.equal(wrapperDisplayNameFor('DeepSeek'), 'DeepSeek + 自动识图')
  assert.equal(wrapperDisplayNameFor('DeepSeek API'), 'DeepSeek API + 自动识图')
  assert.equal(wrapperDisplayNameFor('DeepSeek 官方'), 'DeepSeek 官方 + 自动识图')
})

test('the wrapper name is trimmed and never double-suffixed', () => {
  assert.equal(wrapperDisplayNameFor('  DeepSeek API  '), 'DeepSeek API + 自动识图')
  assert.equal(wrapperDisplayNameFor('DeepSeek API + 自动识图'), 'DeepSeek API + 自动识图')
})

test('an unusable source name falls back to the historical label', () => {
  assert.equal(wrapperDisplayNameFor(''), WRAPPER_DISPLAY_NAME_FALLBACK)
  assert.equal(wrapperDisplayNameFor(undefined), WRAPPER_DISPLAY_NAME_FALLBACK)
  assert.equal(wrapperDisplayNameFor(42), WRAPPER_DISPLAY_NAME_FALLBACK)
})

test('the adapter reports the derived name instead of a literal', () => {
  const source = readFileSync(SOURCE, 'utf8')
  assert.match(source, /import \{ wrapperDisplayNameFor \} from '\.\/lib\/wrapper-display-name\.js'/)
  assert.match(
    source,
    /name: wrapperDisplayNameFor\(sourceName\)/,
    'providerInfo must derive the name from the delegate provider',
  )
  assert.doesNotMatch(
    source,
    /name: 'DeepSeek \+ 自动识图'/,
    'providerInfo must not hard-code the wrapper name',
  )
})
