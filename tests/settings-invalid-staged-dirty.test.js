import assert from 'node:assert/strict'
import test from 'node:test'

import { readFileSync } from 'node:fs'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

test('invalid special-row drafts still participate in the root and per-card dirty contract', () => {
  assert.match(SETTINGS_CHUNK, /invalidChainDraft=chainDraft!==undefined&&!validChain\(chainRows\(\)\)/)
  assert.match(SETTINGS_CHUNK, /invalidGuidanceDraft=guidanceDraft!==undefined&&!validGuidance\(guidanceRows\(\)\)/)
  assert.match(SETTINGS_CHUNK, /invalidWrapperDraft=wrapperDraft!==undefined&&!validWrapperRows\(wrapperRows\(\)\)/)
  assert.match(SETTINGS_CHUNK, /cardDirty=dirty\|\|invalidChainDraft\|\|invalidGuidanceDraft\|\|invalidWrapperDraft/)
  assert.match(SETTINGS_CHUNK, /if\(id===['"]strategy['"]&&invalidGuidanceDraft\)return true/)
  assert.match(SETTINGS_CHUNK, /if\(id===['"]advanced['"]&&invalidWrapperDraft\)return true/)
  assert.match(SETTINGS_CHUNK, /['"]data-vr-dirty['"]:cardDirty\?['"]1['"]:['"]0['"]/)
})
