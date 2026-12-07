import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { SETTINGS_CHUNK } from './helpers/native-benchmark-projection.js'

function count(source, needle) {
  return source.split(needle).length - 1
}

const FORBIDDEN_BROWSER_OWNERS = [
  'RUNTIME_ENDPOINT',
  'fetchBackgroundStatus',
  'function backgroundRun(',
  'function backgroundDeferred(',
  'function backgroundExcluded(',
  'function measuredTextOnly(',
  'function backgroundEligible(',
  'function backgroundNeedsWork(',
  'legacyRenderControl',
  'legacyBackgroundPending',
  'vision-router-presentation-switch-v2',
]

test('C2-D final browser client consumes Host presentation directly with no second semantic owner', () => {
  for (const needle of FORBIDDEN_BROWSER_OWNERS) {
    assert.equal(SETTINGS_CHUNK.includes(needle), false, needle)
  }

  assert.equal(count(SETTINGS_CHUNK, 'function presentationBackground(candidate){'), 1)
  assert.equal(count(SETTINGS_CHUNK, 'function renderBenchmarkView(selection, control, body){'), 1)
  assert.equal(count(SETTINGS_CHUNK, 'function backgroundPending(body){'), 1)
  assert.match(SETTINGS_CHUNK, /candidate&&candidate\.presentation/)
  assert.match(SETTINGS_CHUNK, /presentation&&presentation\.background/)
  assert.doesNotMatch(SETTINGS_CHUNK, /body\.background\.(?:excluded|deferred)/)

  for (const state of [
    'running',
    'measured-text-only',
    'deferred',
    'stopped',
    'measured-waiting',
    'measured',
    'paused',
    'awaiting-verification',
    'waiting',
    'declared-text-only',
    'unavailable',
    'policy-excluded',
  ]) {
    assert.equal(SETTINGS_CHUNK.includes(`background.state==='${state}'`), true, state)
  }
})

test('C2-D manual benchmark protocol remains on the existing benchmark route', () => {
  assert.match(SETTINGS_CHUNK,/capabilityRequest\('capability-benchmark','GET'/)
  assert.match(SETTINGS_CHUNK,/capabilityRequest\('capability-benchmark','POST'/)
  assert.match(SETTINGS_CHUNK,/capabilityRequest\('capability-benchmark','DELETE'/)
  assert.match(SETTINGS_CHUNK,/job\.state==='running'/)
  assert.match(SETTINGS_CHUNK,/job\.state==='queued'/)
  assert.match(SETTINGS_CHUNK,/job&&job\.state==='failed'/)
})
test('C2-D modal and polling read Host candidate presentation state', () => {
  assert.match(SETTINGS_CHUNK,/textOnly=background&&background\.state==='measured-text-only'/)
  assert.match(SETTINGS_CHUNK,/var background=presentationBackground\(body\.candidates\[i\]\);/)
  assert.match(SETTINGS_CHUNK,/background\.deferred&&background\.deferred\.retryable===true/)
})
test('C2-D retired decorator cannot be injected from the development build', async () => {
  await assert.rejects(readFile(new URL('../lib/vision-capability-benchmark-client.js', import.meta.url)),e=>e?.code==='ENOENT')
  assert.doesNotMatch(SETTINGS_CHUNK,/data-vision-router-capability-benchmark/)
})

test('production Settings owns benchmark actions and retired panel/switch shims are gone', async () => {
  const native = await readFile(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
  assert.match(native, /capabilityRequest\('capability-benchmark','GET'/)
  assert.match(native, /capabilityRequest\('capability-benchmark','POST'/)
  assert.match(native, /capabilityRequest\('capability-benchmark','DELETE'/)
  for (const path of ['benchmark-panel.js', 'benchmark-client-switch.js']) {
    await assert.rejects(readFile(new URL('../lib/web/' + path, import.meta.url)), error => error?.code === 'ENOENT')
  }
})
