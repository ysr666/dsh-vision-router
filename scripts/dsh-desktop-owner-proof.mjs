// Test helper: prove the persisted ConfigEditor-owned cap, not DOM cleanliness.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { LOCAL_SETTINGS_PATH } from '../src/lib/dsh-settings-017-compat.js'

export { LOCAL_SETTINGS_PATH }
const field = 'visionDepthMaxCalls'

export function depthCapOwnerView(reply) {
  assert.equal(reply.status, 200, 'Desktop local setting owner did not acknowledge the request')
  assert.ok(reply.body?.ok === true && reply.body.value?.writable === true,
    'Desktop local setting owner did not return a writable view')
  const revision = reply.body.value.revision
  const cap = reply.body.value.value?.[field]
  assert.ok(Number.isSafeInteger(revision) && revision >= 0, 'Desktop owner revision must be a non-negative integer')
  assert.ok(Number.isSafeInteger(cap) && cap >= 0 && cap <= 100, 'Desktop owner cap must be an integer in 0–100')
  return { revision, cap }
}

export function assertSameDepthCapCommit(observed, committed) {
  assert.equal(observed.revision, committed.revision, 'registry snapshot is not on the committed Settings revision')
  assert.equal(observed.cap, committed.cap, 'registry snapshot is not on the committed cap')
}

// Only an explicitly unavailable/older owner view can be transitional. The
// registry is not queried here, so this cannot retry a missing twin to green.
export async function waitForDepthCapOwner(read, expectation, observe, timeoutMs = 3000) {
  if (expectation && 'afterRevision' in expectation) {
    assert.ok(expectation.cap !== expectation.previousCap, 'Desktop save proof requires a cap change')
  }
  const deadline = Date.now() + timeoutMs
  do {
    const reply = await read(Math.max(1, deadline - Date.now()))
    const unavailable = reply.status === 404 && reply.body?.error?.code === 'settings-unavailable'
    if (unavailable) {
      observe({ unavailable: true })
    } else {
      const view = depthCapOwnerView(reply)
      observe(view)
      if (!expectation) return view
      if ('afterRevision' in expectation) {
        if (view.revision > expectation.afterRevision) {
          assert.equal(view.cap, expectation.cap, 'new desktop owner revision did not persist the intended cap')
          return view
        }
        if (view.revision === expectation.afterRevision) {
          assert.equal(view.cap, expectation.previousCap, 'desktop owner changed cap without advancing its revision')
        }
      } else if (view.revision >= expectation.revision) {
        assertSameDepthCapCommit(view, expectation)
        return view
      }
    }
    const remaining = deadline - Date.now()
    if (remaining > 0) await delay(Math.min(50, remaining))
  } while (Date.now() < deadline)
  throw new Error('Desktop local Settings owner did not converge before the deadline')
}

/** Install a disposable exact-POST observer in the renderer test page only. */
export function installDepthCapSaveObserver(path) {
  const key = '__dvrDepthCapSaveObserver'
  if (globalThis[key]) throw new Error('Settings Save observer is already armed')
  const locationURL = new URL(globalThis.location.href)
  const original = globalThis.fetch
  const rows = []
  let attempts = 0
  const wrapper = function (...args) {
    const result = Reflect.apply(original, this, args)
    try {
      const [input, init] = args
      const url = new URL(typeof input === 'string' ? input : input?.url ?? input, locationURL)
      if (url.protocol !== locationURL.protocol || url.host !== locationURL.host || url.pathname !== path ||
          (init?.method ?? input?.method ?? 'GET').toUpperCase() !== 'POST') return result
      attempts++
      if (rows.length >= 2) return result
      let body
      try { if (typeof init?.body === 'string') body = JSON.parse(init.body) } catch {}
      const op = Array.isArray(body?.ops) && body.ops.length === 1 ? body.ops[0] : undefined
      const row = {
        operation: op?.op === 'set' && Array.isArray(op.path) &&
          op.path.length === 1 && op.path[0] === 'visionDepthMaxCalls' ? 'set' : 'invalid',
        requestedCap: Number.isSafeInteger(op?.value) ? op.value : null,
        expectedRevision: Number.isSafeInteger(body?.expectedRevision) ? body.expectedRevision : null,
      }
      rows.push(row)
      void Promise.resolve(result).then(async response => {
        try {
          const payload = await response.clone().json()
          const value = payload?.value
          row.ack = {
            status: response.status,
            ok: payload?.ok === true,
            writable: value?.writable === true,
            revision: Number.isSafeInteger(value?.revision) ? value.revision : null,
            cap: Number.isSafeInteger(value?.value?.visionDepthMaxCalls) ? value.value.visionDepthMaxCalls : null,
            error: payload?.error?.code === 'settings-conflict' ? 'settings-conflict' : null,
          }
        } catch {
          row.ack = { status: response.status, error: 'unreadable-ack' }
        }
      }, () => { row.ack = { status: null, error: 'request-rejected' } })
    } catch {
      // The observer cannot change how fetch sends or settles the Save.
    }
    return result
  }
  globalThis[key] = {
    rows,
    get attempts() { return attempts },
    dispose() {
      if (globalThis.fetch === wrapper) globalThis.fetch = original
      delete globalThis[key]
    },
  }
  globalThis.fetch = wrapper
}

export function assertDepthCapSaveAck(evidence, before, cap) {
  assert.equal(evidence.attempts, 1, 'expected one Desktop depth-cap Save POST')
  assert.equal(evidence.rows.length, 1, 'Desktop depth-cap Save receipt is missing or duplicated')
  const [{ operation, requestedCap, expectedRevision, ack }] = evidence.rows
  assert.equal(operation, 'set', 'Desktop depth-cap Save must set the exact cap field once')
  assert.equal(requestedCap, cap, 'Desktop depth-cap Save POST requested the wrong cap')
  assert.ok(Number.isSafeInteger(expectedRevision) && expectedRevision >= before.revision,
    'Desktop depth-cap Save sent an older Settings revision')
  assert.equal(ack?.status, 200, 'Desktop depth-cap Save was not acknowledged')
  assert.ok(ack?.ok && ack.writable, 'Desktop depth-cap Save did not return a writable owner acknowledgement')
  assert.ok(Number.isSafeInteger(ack.revision) && ack.revision > expectedRevision,
    'Desktop depth-cap Save acknowledgement did not advance its request revision')
  assert.equal(ack.cap, cap, 'Desktop depth-cap Save acknowledgement returned the wrong cap')
  return { revision: ack.revision, cap: ack.cap }
}
