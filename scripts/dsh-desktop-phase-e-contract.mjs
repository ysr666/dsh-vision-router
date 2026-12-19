// Phase E acceptance helpers only. Does not start a server or a renderer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export const MIXED = Object.freeze({provider:'fixture-phase-e-mixed', native:'fixture-native', text:'fixture-text'})
export function mixedModels() {
  return [{ id: MIXED.native, input:['text','image'] }, { id:MIXED.text, input:['text'] }]
}

export const UNKNOWN = Object.freeze({ provider:'fixture-phase-e-unknown', model:'fixture-no-modality' })
export function mixedProviderPatchLines(endpoint) {
  const url = new URL(endpoint)
  assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && !url.username && !url.password,
    'Phase E fixture must point only to its loopback transport')
  return [
    '      ' + MIXED.provider + ':',
    '        displayName: Phase E Mixed Fixture',
    '        api: openai-completions',
    '        apiKeyEnv: DVR_DESKTOP_E2E_API_KEY',
    '        baseURL: ' + JSON.stringify(endpoint),
    '        models:',
    ...mixedModels().flatMap(model=>[
      '          - id: ' + model.id,
      '            input: ' + JSON.stringify(model.input),
      '            contextWindow: 131072',
      '            maxTokens: 2048',
    ]),
  ]
}

export function assertMixedPhaseESelections(rows, initial) {
  assert.match(initial.sessionTag,/^[a-f0-9]{64}$/)
  assert.deepEqual(rows.map(({provider,model,action})=>[provider,model,action]),[
    [MIXED.provider,MIXED.native,'picker'],
    [MIXED.provider,MIXED.text,'picker'],
    [MIXED.provider + '-vision',MIXED.text,'vision-toggle'],
    [UNKNOWN.provider,UNKNOWN.model,'picker'],
    [MIXED.provider,MIXED.native,'picker'],
  ])
  assert.ok(rows.every((row,i) => row.sessionTag === initial.sessionTag &&
    row.count > (rows[i-1]?.count ?? initial.count)), 'each selection must commit to the same Host Session')
  assert.deepEqual(rows.map(({modalities})=>modalities),[['text','image'],['text'],['text','image'],null,['text','image']])
  assert.deepEqual(rows.map(({nativeState})=>nativeState),['native','text-only','dvr-wrapper','metadata-unavailable','native'])
  assert.deepEqual(rows.slice(1,4).map(({pressed,ariaDisabled})=>[pressed,ariaDisabled]),[
    ['false','false'],['true','false'],['false','true'],
  ])
  return { exactPickerPath:true, hiddenTwinViaVisionToggle:true, sameSession:true, unknownNotPromoted:true,
    modelRequestsAdded:0, coldReloadTested:false, imageToolReplayTested:false }
}

// The existing Desktop's pi-ai local test transport uses OpenAI content and tool history.
// Wire packets deliberately assert only real transmitted contents. Session identity is
// verified independently by the runner's actual Host Session and sidebar observations.
export function assertMixedPhaseEWire({
  seed, native, twin, expectedPng, expectedImageHandleDigest, userMarker, toolId, toolMarker,
}) {
  assert.equal(seed.model, MIXED.native)
  assert.equal(native.model, MIXED.native)
  assert.equal(twin.model, MIXED.text)
  const rows = packet => packet.messages.filter(x => x.role === 'user' && JSON.stringify(x.content).includes(userMarker))
  const images = row => Array.isArray(row?.content) ? row.content.filter(x=>x.type==='image_url') : []
  const singleUser = packet => {
    const all=rows(packet)
    assert.equal(all.length,1,'one original retained user prompt required')
    return all[0]
  }
  const nativeImageHash = packet => {
    const parts=images(singleUser(packet))
    assert.equal(parts.length,1,'native route must get exactly one original image')
    const url=parts[0].image_url?.url ?? ''
    assert.match(url,/^data:image\/png;base64,/)
    return digest(Buffer.from(url.slice(url.indexOf(',')+1),'base64'))
  }
  assert.equal(nativeImageHash(seed),digest(expectedPng))
  assert.equal(nativeImageHash(native),digest(expectedPng))
  const twinUser=singleUser(twin)
  assert.equal(twin.messages.flatMap(images).length,0,'no pixels anywhere on the text twin wire')
  const handle=/\[attached image:\s*([^\]]+)\]/i.exec(JSON.stringify(twinUser.content))?.[1]
  if (!handle) {
    // Fail as before. Summarize only structural evidence, never provider content,
    // attachment IDs, prompt/tool text, or credentials.
    const shape = twin.messages.map(row => {
      const counts = { markers:0, bracketMatch:0, exactDigest:0, typedDigest:0 }
      function visit(value) {
        if (typeof value === 'string') {
          if (value.includes(userMarker)) counts.markers++
          for (const match of value.matchAll(/\[attached image:\s*([^\]]+)\]/gi)) {
            if (digest(match[1].trim()) === expectedImageHandleDigest) counts.bracketMatch++
          }
          if (digest(value.trim()) === expectedImageHandleDigest) counts.exactDigest++
          for (const match of value.matchAll(/\bsha256:[a-f0-9]{64}\b/gi)) {
            if (digest(match[0]) === expectedImageHandleDigest) counts.typedDigest++
          }
        } else if (value && typeof value === 'object') {
          for (const child of Object.values(value)) visit(child)
        }
      }
      visit(row.content)
      const role = ['user','assistant','system','tool','developer'].includes(row.role) ? row.role : 'other'
      return {role, content:typeof row.content === 'string' ? 'string'
        : Array.isArray(row.content) ? 'array' : 'other', ...counts}
    })
    assert.fail('missing durable image handle on twin wire; redacted structure=' + JSON.stringify(shape))
  }
  assert.match(expectedImageHandleDigest,/^[a-f0-9]{64}$/)
  assert.equal(digest(handle.trim()),expectedImageHandleDigest,'text twin did not receive the original retained handle')
  const calls = packet => packet.messages.flatMap(row => row.role==='assistant' ? row.tool_calls ?? [] : []).filter(row=>row.id===toolId)
  const results = packet => packet.messages.filter(row=>row.role==='tool' && row.tool_call_id===toolId)
  for (const packet of [native,twin]) {
    assert.equal(calls(packet).length,1,'original ordinary tool call omitted/duplicated')
    const result=results(packet)
    assert.equal(result.length,1,'original ordinary tool result omitted/duplicated')
    assert.ok(JSON.stringify(result[0].content).includes(toolMarker),'original ordinary tool result changed')
  }
  assert.deepEqual(calls(native),calls(twin),'ordinary call identity or arguments changed')
  assert.deepEqual(results(native),results(twin),'ordinary result changed between model classes')
  return { originalPixelsPreserved:true, textTwinHandleOnly:true, ordinaryCorrelationPreserved:true }
}
