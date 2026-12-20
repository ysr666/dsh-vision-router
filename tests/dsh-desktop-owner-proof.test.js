import test from 'node:test'
import assert from 'node:assert/strict'
import {
  depthCapOwnerView,
  assertSameDepthCapCommit, waitForDepthCapOwner,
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
