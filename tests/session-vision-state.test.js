import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createSessionVisionStateStore } from '../lib/session-vision-state.js'

test('stable session id survives Session object replacement without cross-session leakage', () => {
  const store = createSessionVisionStateStore({ maxSessions: 8 })
  const firstObject = { id: 'session-a' }
  store.recordAttachments(firstObject, [{ attachmentId: 'img-a', name: 'a.png' }])
  const memory = store.memoryForSession(firstObject)
  memory.set('img-a', 'a private description')

  const resumedObject = { id: 'session-a' }
  assert.equal(store.memoryForSession(resumedObject).get('img-a'), 'a private description')
  assert.equal(store.lookupAttachment(resumedObject, 'img-a').name, 'a.png')

  const other = { id: 'session-b' }
  assert.equal(store.memoryForSession(other).get('img-a'), undefined)
  assert.equal(store.lookupAttachment(other, 'img-a'), undefined)
})

test('global compatibility facade resolves only an unambiguous stable attachment owner', () => {
  const store = createSessionVisionStateStore({ maxSessions: 8 })
  const a = { id: 'a' }
  const b = { id: 'b' }
  store.recordAttachments(a, [{ attachmentId: 'shared' }, { attachmentId: 'only-a' }])
  store.memoryForSession(a).set('shared', 'from a')
  store.memoryForSession(a).set('only-a', 'private a')

  assert.equal(store.descriptionFacade.get('only-a'), 'private a')
  store.descriptionFacade.set('only-a', 'updated through facade')
  assert.equal(store.memoryForSession(a).get('only-a'), 'updated through facade')

  store.recordAttachments(b, [{ attachmentId: 'shared' }])
  store.memoryForSession(b).set('shared', 'from b')
  assert.equal(store.descriptionFacade.get('shared'), undefined)
  store.descriptionFacade.set('shared', 'must not leak')
  assert.equal(store.memoryForSession(a).get('shared'), 'from a')
  assert.equal(store.memoryForSession(b).get('shared'), 'from b')
})

test('description memory is bounded by entry count and text weight', () => {
  const store = createSessionVisionStateStore({
    descriptionMaxEntries: 3,
    descriptionMaxChars: 12,
  })
  const session = { id: 'bounded' }
  const memory = store.memoryForSession(session)
  memory.set('1', 'aaaa')
  memory.set('2', 'bbbb')
  memory.set('3', 'cccc')
  assert.equal(memory.size, 3)

  memory.get('1') // refresh 1; 2 becomes oldest
  memory.set('4', 'dddd')
  assert.equal(memory.has('2'), false)
  assert.equal(memory.has('1'), true)
  assert.equal(memory.size, 3)
  assert.ok(store.stateStats(session).descriptionChars <= 12)

  memory.set('oversized', 'x'.repeat(100))
  assert.equal(memory.has('oversized'), false)
  assert.ok(store.stateStats(session).descriptionChars <= 12)
})

test('attachment refs and stable sessions remain bounded without a durable-log cursor', () => {
  const store = createSessionVisionStateStore({
    maxSessions: 3,
    attachmentMaxEntries: 2,
  })
  const active = { id: 'active' }
  store.recordAttachments(active, [
    { attachmentId: 'one' },
    { attachmentId: 'two' },
    { attachmentId: 'three' },
  ])
  assert.equal(store.lookupAttachment(active, 'one'), undefined)
  assert.equal(store.lookupAttachment(active, 'two').attachmentId, 'two')
  for (let i = 0; i < 10; i++) {
    const session = { id: `short-${i}` }
    store.recordAttachments(session, [{ attachmentId: `img-${i}` }])
  }
  assert.ok(store.stats().stableSessions <= 3)
})

test('ten thousand short-lived stable sessions remain bounded', () => {
  const store = createSessionVisionStateStore({
    maxSessions: 8,
    descriptionMaxEntries: 8,
    attachmentMaxEntries: 8,
  })
  for (let i = 0; i < 10_000; i++) {
    const session = { id: `s-${i}` }
    const id = `img-${i}`
    store.recordAttachments(session, [{ attachmentId: id }])
    store.memoryForSession(session).set(id, `description ${i}`)
  }
  const stats = store.stats()
  assert.ok(stats.stableSessions <= 8)
  assert.ok(stats.descriptions <= 64)
  assert.ok(stats.attachments <= 64)
})

test('idle stable sessions expire, while id-less sessions are weakly owned only', () => {
  let clock = 1_000
  const store = createSessionVisionStateStore({
    maxSessions: 8,
    idleTtlMs: 100,
    now: () => clock,
  })
  const stable = { id: 'ttl' }
  store.recordAttachments(stable, [{ attachmentId: 'ttl-image' }])
  store.memoryForSession(stable).set('ttl-image', 'temporary')
  assert.equal(store.stats().stableSessions, 1)
  clock += 101
  assert.equal(store.stats().stableSessions, 0)

  const anonymous = {}
  const anonymousMemory = store.memoryForSession(anonymous)
  anonymousMemory.set('local', 'weak state')
  assert.equal(anonymousMemory.get('local'), 'weak state')
  assert.equal(store.stats().stableSessions, 0)
  assert.equal(store.descriptionFacade.get('local'), undefined)
})

test('property: bounded stable Session ownership matches full-scan TTL/LRU model under clock jumps', () => {
  const op = fc.record({
    kind: fc.constantFrom('write', 'read', 'forget', 'clock', 'stats', 'direct-touch'),
    session: fc.integer({ min: 0, max: 9 }),
    delta: fc.integer({ min: -200, max: 200 }),
  })
  fc.assert(fc.property(fc.integer({ min: 1, max: 8 }), fc.constantFrom(0, 20, 100),
    fc.array(op, { minLength: 1, maxLength: 150 }), (capacity, ttl, ops) => {
      let time = 1000
      const store = createSessionVisionStateStore({ maxSessions: capacity, idleTtlMs: ttl, now: () => time })
      const model = new Map()
      const prune = () => {
        for (const [id, row] of model) if (ttl > 0 && row.at < time - ttl) model.delete(id)
        while (model.size > capacity) model.delete(model.keys().next().value)
      }
      const get = (id, create) => {
        prune()
        let row = model.get(id)
        if (!row && create) {
          row = { at: time, value: undefined }
          model.set(id, row)
          prune()
        }
        if (row) {
          row.at = time
          model.delete(id)
          model.set(id, row)
          prune()
        }
        return row
      }
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i], id = String(op.session), session = { id }
        if (op.kind === 'clock') time += op.delta
        if (op.kind === 'write') {
          const row = get(id, true)
          row.value = 'v' + i
          assert.equal(store.setDescription(session, 'image', row.value), true)
        }
        if (op.kind === 'read') assert.equal(store.getDescription(session, 'image'), get(id, false)?.value)
        if (op.kind === 'forget') assert.equal(store.forgetSession(session), model.delete(id))
        if (op.kind === 'direct-touch') {
          const row = get(id, false)
          const state = store.stateFor(session, false)
          assert.equal(!!state, !!row)
          if (state) { state.lastAccessAt = time + op.delta; row.at = time + op.delta }
        }
        if (op.kind === 'stats') {
          prune()
          assert.equal(store.stats().stableSessions, model.size)
          assert.deepEqual(store.stableStates().map(state => state.key), [...model.keys()])
        }
      }
      prune()
      assert.deepEqual(store.stableStates().map(state => [state.key, state.lastAccessAt]), [...model].map(([id, row]) => [id, row.at]))
    }), { numRuns: 350, seed: 9481 })
})
