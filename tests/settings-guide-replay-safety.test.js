import assert from 'node:assert/strict'
import test from 'node:test'

import { readFileSync } from 'node:fs'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

test('guide replay cannot discard staged edits and leaves Settings before starting chat guidance', () => {
  assert.match(
    SETTINGS_CHUNK,
    /if\(cardDirty\|\|typeof helpers\.startVisionSettingsGuide!==['"]function['"]\)return/,
  )
  assert.match(
    SETTINGS_CHUNK,
    /disabled:cardDirty\|\|typeof helpers\.startVisionSettingsGuide!==['"]function['"]/,
  )
  assert.match(
    SETTINGS_CHUNK,
    /new KeyboardEvent\(['"]keydown['"],\{key:['"]Escape['"],bubbles:true,cancelable:true\}\)/,
  )
  const closeAt = SETTINGS_CHUNK.indexOf("key:'Escape'")
  const frameAt = SETTINGS_CHUNK.indexOf('window.requestAnimationFrame(start)')
  const startAt = SETTINGS_CHUNK.indexOf('helpers.startVisionSettingsGuide();')
  assert.ok(closeAt >= 0)
  assert.ok(startAt > closeAt)
  assert.ok(frameAt > closeAt)
  assert.doesNotMatch(SETTINGS_CHUNK, /data-vr-guide-bridge/)
})
