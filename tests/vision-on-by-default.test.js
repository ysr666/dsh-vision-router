import assert from 'node:assert/strict'
import test from 'node:test'
import { initializeNewNativeVisionPolicy } from '../lib/session-vision-mode-boundary.js'
import { userSessionVisionPolicy } from '../lib/session-vision-policy.js'
import { resolveSessionVisionModeAuthority } from '../lib/session-vision-mode-authority.js'

function fixture({ modalities = ['text', 'image'], policy, unverified = false } = {}) {
  const id = 'fresh'
  const session = { id, header: { id, isSeeded: false }, firstLiveSeq: 0,
    inheritedEventCount: 0, requestHeader: () => undefined }
  let model = 'm'
  const agent = { id, session, model: { current: () => ({ provider: 'native', model }) } }
  const adapter = { stream() {} }
  let metadata = async (_provider, id) => ({ provider: 'native', id, inputModalities: modalities })
  const ctx = { agents: { get: () => agent }, llm: {
    registration: () => ({ adapter }), resolveModelInfo: (...args) => metadata(...args),
  } }
  const store = { durable: true, get: () => policy, isUnverified: () => unverified,
    async set(_id, p) { policy = p; return p }, async delete() { policy = undefined },
    async initializeDurablyIfAbsent(_id, p, guard) {
      if (!guard() || policy !== undefined || !this.durable) return undefined
      policy = p; return p
    } }
  const event = { agent, source: 'startup', signal: new AbortController().signal }
  const options = { requested: true, stillAllowed: () => true }
  return { ctx, store, event, options, session,
    changeModel: () => { model = 'other' }, metadata: fn => { metadata = fn },
    run: (overrides = {}) => initializeNewNativeVisionPolicy(ctx, store, event, { ...options, ...overrides }) }
}

test('verified fresh native top-level session records durable user-configured initial intent once', async () => {
  const f = fixture()
  assert.equal(await f.run(), true)
  assert.equal(f.store.get('fresh').enabled, true)
  assert.equal(await f.run(), false)
})

test('setting off, disabled tool and explicit OFF never create a grant', async () => {
  const f = fixture()
  assert.equal(await f.run({ requested: false }), false)
  assert.equal(await f.run({ stillAllowed: () => false }), false)
  await f.store.set('fresh', userSessionVisionPolicy(false))
  assert.equal(await f.run(), false)
  assert.equal(f.store.get('fresh').enabled, false)
})

test('resume, seeded, child, side, old and unknown lifecycle shapes remain unchanged', async () => {
  for (const mutate of [
    f => { f.event.source = 'resume' },
    f => { delete f.event.signal },
    f => { f.session.firstLiveSeq = 5 },
    f => { delete f.session.firstLiveSeq },
    f => { f.session.header.isSeeded = true },
    f => { f.session.header.origin = 'subagent' },
    f => { f.session.header.origin = 'side' },
    f => { f.session.header.parentSession = 'parent' },
    f => { f.session.inheritedEventCount = 1 },
    f => { f.session.requestHeader = () => ({}) },
  ]) {
    const f = fixture()
    mutate(f)
    assert.equal(await f.run(), false)
    assert.equal(f.store.get('fresh'), undefined)
  }
})

test('legacy text, unknown capability and unavailable or unreadable persistence do not grant', async () => {
  for (const f of [fixture({ modalities: ['text'] }), fixture({ modalities: null }), fixture({ unverified: true })]) {
    assert.equal(await f.run(), false)
    assert.equal(f.store.get('fresh'), undefined)
  }
  const f = fixture()
  f.store.durable = false
  assert.equal(await f.run(), false)
})

test('route changes and concurrent OFF during metadata await win', async () => {
  for (const mutate of [f => f.changeModel(), f => f.store.set('fresh', userSessionVisionPolicy(false))]) {
    const f = fixture()
    f.metadata(async (provider, id) => { await mutate(f); return { provider, id, inputModalities: ['image'] } })
    assert.equal(await f.run(), false)
    assert.notEqual(f.store.get('fresh')?.enabled, true)
  }
})

test('default is not a runtime authority fallback for existing sessions', () => {
  const f = fixture()
  const result = resolveSessionVisionModeAuthority(f.ctx, f.event.agent,
    { visionOnByDefault: true }, { route: { provider: 'native', model: 'm' } })
  assert.equal(result.enabled, false)
})

test('write durability loss revokes only the initial grant', async () => {
  const f = fixture()
  f.store.initializeDurablyIfAbsent = async () => { f.store.durable = false; return undefined }
  assert.equal(await f.run(), false)
  assert.equal(f.store.get('fresh'), undefined)
})
