import test from 'node:test'
import assert from 'node:assert/strict'
import { createDesktopTwinTrace } from '../scripts/dsh-desktop-twin-trace.mjs'
import {
  depthCapOwnerView,
  assertSameDepthCapCommit, waitForDepthCapOwner, strategySaveTransition,
} from '../scripts/dsh-desktop-owner-proof.mjs'

const view = (revision, cap) => ({
  status: 200, body: { ok: true, value: { revision, writable: true,
    value: { visionDepthMaxCalls: cap, privateFixtureField: 'do not include in diagnostics' } } },
})
test('persisted desktop cap proof requires both exact changes and an advanced owner revision', async () => {
  const initial = { revision: 3, cap: 0 }
  assert.deepEqual(depthCapOwnerView(view(3, 0)), initial)
  const seen = []
  const replies = [view(3, 0), view(4, 4)]
  const saved = await waitForDepthCapOwner(() => replies.shift(),
    { afterRevision: initial.revision, previousCap: initial.cap, cap: 4 }, row => seen.push(row))
  const restored = await waitForDepthCapOwner(() => view(5, 0),
    { afterRevision: saved.revision, previousCap: saved.cap, cap: 0 }, () => {})
  assert.deepEqual(saved, { revision: 4, cap: 4 })
  assert.deepEqual(restored, { revision: 5, cap: 0 })
  assert.deepEqual(seen, [initial, saved])
  assert.equal(replies.length, 0)
  const intended = { afterRevision: 3, previousCap: 0, cap: 4 }
  await assert.rejects(waitForDepthCapOwner(() => view(3, 4), intended, () => {}), /without advancing/)
  await assert.rejects(waitForDepthCapOwner(() => view(4, 0), intended, () => {}), /intended cap/)
  await assert.rejects(waitForDepthCapOwner(() => view(3, 0), intended, () => {}, 10), /before the deadline/)
  assert.throws(() => depthCapOwnerView({ status: 409 }), /did not acknowledge/)
})

test('only an unavailable or older owner view can precede readback; a coherent mismatch never retries', async () => {
  const committed = { revision: 5, cap: 0 }
  const sequence = [
    { status: 404, body: { error: { code: 'settings-unavailable' } } },
    view(4, 4), view(5, 0),
  ]
  const observations = []
  const read = () => sequence.shift()
  assert.deepEqual(await waitForDepthCapOwner(read, committed, row => observations.push(row)), committed)
  assert.deepEqual(observations, [{ unavailable: true }, { revision: 4, cap: 4 }, committed])
  assert.equal(sequence.length, 0)
  let reads = 0
  await assert.rejects(waitForDepthCapOwner(() => { reads++; return view(5, 4) }, committed, () => {}),
    /not on the committed cap/)
  assert.equal(reads, 1)
  assert.throws(() => assertSameDepthCapCommit({ revision: 6, cap: 0 }, committed), /committed Settings revision/)
})

test('strategy save starts dirty and settles only with the active clean card and no error or saving footer', () => {
  const previous = globalThis.document
  const state = { active: true, dirty: '0', footer: false, save: undefined }
  const root = {
    getAttribute: () => state.dirty,
    querySelector: selector => selector.includes('settings-card') ? state.active :
      state.footer ? { querySelector: () => state.save } : null,
  }
  globalThis.document = { querySelector: () => root }
  try {
    assert.equal(strategySaveTransition('before'), false, 'clean no-op cannot start the proof')
    Object.assign(state, { dirty: '1', footer: true, save: { disabled: false } })
    assert.equal(strategySaveTransition('before'), true)
    assert.equal(strategySaveTransition('after'), false, 'unsubmitted dirty edit')
    Object.assign(state, { dirty: '0', save: undefined })
    assert.equal(strategySaveTransition('after'), false, 'saving with pending false still has the footer')
    assert.equal(strategySaveTransition('after'), false, 'failure with pending false still has the footer')
    Object.assign(state, { footer: false, active: false })
    assert.equal(strategySaveTransition('after'), false, 'unmounted card is not an acknowledgement')
    Object.assign(state, { active: true })
    assert.equal(strategySaveTransition('after'), true, 'accepted readback removes the footer')
  } finally {
    globalThis.document = previous
  }
})

test('minimum macOS lifecycle diagnostics separate owner handoff and same-owner topology without unfiltered trace', () => {
  let now = 0
  const trace = createDesktopTwinTrace(() => ++now)
  const forwarded = []
  const forward = line => forwarded.push(line)
  const owner = (stage, data) => 'vision-router: DSH 0.1.7 settings trace ' + stage + ' ' + JSON.stringify(data) + '\n'
  const topology = (seq, twin, dvrHttp) => 'DVR_DESKTOP_TWIN_TOPOLOGY ' + JSON.stringify({
    kind: 'topology-change', source: true, twin, dvrHttp, seq, secret: 'fixture not exported',
  }) + '\n'
  const log = text => trace.feed('stderr', text, forward)
  const first = owner('generation-mount', { generation: 4, raw: 'fixture not exported' })
  log(first.slice(0, 13))
  trace.feed('stdout', 'dsh web: http://127.0.0.1:9/?token=fixture\n', forward)
  log(first.slice(13))
  log(owner('handler-enter', { requestId: 9, method: 'GET', generation: 4 }))
  log(owner('response', { requestId: 9, status: 200, revision: 2 }))
  log(topology(9, true, true))
  log(topology(10, false, true))
  log(topology(11, true, true))
  log(owner('handler-enter', { requestId: 10, method: 'POST', generation: 4 }))
  log(owner('body-read-done', { requestId: 10, expectedRevision: 2, ops: 1, payload: 'fixture not exported' }))
  log(owner('mutate-start', { requestId: 10, generation: 4 }))
  log(owner('generation-dispose', { generation: 4 }))
  log(topology(12, false, false))
  log(owner('generation-mount', { generation: 5 }))
  log(topology(13, true, true))
  log(owner('mutate-done', { requestId: 10, generation: 5 }))
  log(owner('response', { requestId: 10, status: 200, revision: 3 }))
  log(owner('handler-enter', { requestId: 11, method: 'POST', generation: 5 }))
  log(owner('response-error', { requestId: 11, status: 409, code: 'SETTINGS_CONFLICT',
    message: 'fixture not exported' }))
  assert.deepEqual(trace.rows.filter(row => row.category === 'registry').map(row =>
    [row.fixtureSeq, row.source, row.twin, row.dvrHttp]), [
    [9, true, true, true], [10, true, false, true], [11, true, true, true],
    [12, true, false, false], [13, true, true, true],
  ])
  assert.deepEqual(trace.rows.filter(row => row.stage?.startsWith('generation-')).map(row =>
    [row.stage, row.generation]), [['generation-mount', 4], ['generation-dispose', 4], ['generation-mount', 5]])
  assert.deepEqual(trace.rows.filter(row => row.stage === 'response').map(row => [row.requestId, row.status, row.revision]),
    [[10, 200, 3]], 'anonymous GET response is not the correlated settings mutation')
  assert.deepEqual(trace.rows.filter(row => row.stage === 'response-error').map(row => [row.requestId, row.status, row.conflict]),
    [[11, 409, true]], 'stale generation error remains a distinct API outcome')
  assert.doesNotMatch(JSON.stringify(trace.rows), /not exported|token=|http:\/\//)
  assert.deepEqual(forwarded, ['dsh web: http://127.0.0.1:9/?[redacted]'])
  log('x'.repeat(33_000) + '\n')
  for (let i = 0; i < 180; i++) log(topology(100 + i, true, true))
  assert.equal(trace.rows.length, 128, 'topology and settings receipts are bounded')
  assert.deepEqual(forwarded, ['dsh web: http://127.0.0.1:9/?[redacted]'])
})
