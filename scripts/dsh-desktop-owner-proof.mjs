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

// Self-contained for real Desktop page.evaluate/waitForFunction.
export function strategySaveTransition(phase) {
  const root = document.querySelector('[data-vr-settings-ia="1"]')
  if (!root?.querySelector('[data-vr-settings-card="strategy"]')) return false
  const dirty = root.getAttribute('data-vr-dirty')
  const footer = root.querySelector('[data-vr-save-page="strategy"]')
  if (phase === 'before') {
    const save = footer?.querySelector('.vr-ia-save')
    return dirty === '1' && Boolean(save && !save.disabled)
  }
  // A footer survives saving and failure even when pending becomes false.
  return phase === 'after' && dirty === '0' && !footer
}
