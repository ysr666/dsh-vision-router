import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import {
  depthCapOwnerView,
  assertSameDepthCapCommit, waitForDepthCapOwner,
  installDepthCapSaveObserver, assertDepthCapSaveAck,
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

test('minimum desktop save is proven by the one intent ACK before exact owner readback', async () => {
  const unrelated = { revision: 3, cap: 0 }
  const intended = { revision: 4, cap: 4 }
  const before = { revision: 2, cap: 0 }
  const posts = []
  const initialFetch = (_path, _init) => posts.at(-1)
  const target = '/_dsh/vision-router/local-settings'
  const location = { href: 'dsh-app://app/settings' }
  const renderer = { fetch: initialFetch, URL, location }
  const install = runInNewContext('(' + installDepthCapSaveObserver.toString() + ')', renderer)
  install(target)
  const observer = renderer.__dvrDepthCapSaveObserver
  const issue = (ops, ack, url = target) => {
    const pending = Promise.resolve(ack)
    posts.push(pending)
    const returned = renderer.fetch(url, { method: 'POST',
      body: JSON.stringify({ expectedRevision: unrelated.revision, ops, unrelatedFixtureField: 'ignore fixture body' }) })
    assert.equal(returned, pending, 'fetch observer preserves original Promise')
  }
  const set = { op: 'set', path: ['visionDepthMaxCalls'], value: 4 }
  const ok = () => ({ status: 200, clone: () => ({ json: async () => ({
    ok: true, value: { revision: 4, writable: true,
      value: { visionDepthMaxCalls: 4, extraFixtureField: 'do not keep this' } },
  }) }) })
  issue([set], ok(), 'dsh-app://other' + target)
  issue([set], ok())
  await new Promise(resolve => setImmediate(resolve))
  const { attempts, rows } = observer
  assert.equal(attempts, 1)
  assert.doesNotMatch(JSON.stringify(rows), /fixture body|do not keep/)
  const committed = assertDepthCapSaveAck({ attempts, rows }, before, 4)
  assert.deepEqual(committed, intended)
  const readbacks = [view(unrelated.revision, unrelated.cap), view(intended.revision, intended.cap)]
  assert.deepEqual(await waitForDepthCapOwner(() => readbacks.shift(), committed, () => {}), intended)
  assert.throws(() => assertDepthCapSaveAck({ attempts: 2, rows }, before, 4), /one Desktop/)
  assert.throws(() => assertDepthCapSaveAck({ attempts, rows: [{ ...rows[0], expectedRevision: 1 }] },
    before, 4), /older Settings revision/)
  assert.throws(() => assertDepthCapSaveAck({ attempts, rows: [{ ...rows[0], requestedCap: 0 }] },
    before, 4), /requested the wrong cap/)
  assert.throws(() => assertDepthCapSaveAck({ attempts, rows: [{ ...rows[0], ack: { status: 409 } }] },
    before, 4), /not acknowledged/)
  assert.throws(() => assertDepthCapSaveAck({ attempts, rows: [{ ...rows[0], ack: { ...rows[0].ack, cap: 0 } }] },
    before, 4), /returned the wrong cap/)
  observer.dispose()
  assert.equal(renderer.fetch, initialFetch)
  install(target)
  const duplicateObserver = renderer.__dvrDepthCapSaveObserver
  issue([{ op: 'set', path: ['unrelated'], value: 9 }], ok())
  issue([set], ok())
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(duplicateObserver.attempts, 2, 'an additional same-endpoint POST cannot be hidden')
  assert.throws(() => assertDepthCapSaveAck(duplicateObserver, before, 4), /one Desktop/)
  duplicateObserver.dispose()
})
