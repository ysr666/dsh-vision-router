import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createVisionDescribeSingleFlight } from '../lib/vision-describe-singleflight.js'

const deferred = () => {
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
test('#865 simultaneous same-Session/same-signal/same-content requests call provider only once', async () => {
  const run = createVisionDescribeSingleFlight()
  const session = {}, agent = {}
  const signal = new AbortController().signal
  const gate = deferred()
  let calls = 0
  const task = () => { calls++; return gate.promise }
  const a = run(session, agent, signal, 'hash-for-authorized-local-image', task)
  const b = run(session, agent, signal, 'hash-for-authorized-local-image', task)
  assert.equal(a, b)
  await Promise.resolve()
  assert.equal(calls, 1)
  gate.resolve('evidence')
  assert.deepEqual(await Promise.all([a,b]), ['evidence','evidence'])
  await Promise.resolve()
  assert.equal(await run(session, agent, signal, 'hash-for-authorized-local-image', () => {
    calls++; return 'fresh'
  }), 'fresh')
  assert.equal(calls, 2, 'in-flight result is not an unbounded hidden cache')
})
test('#865 Session and cancellation domains never coalesce', async () => {
  const run = createVisionDescribeSingleFlight()
  const sessionA = {}, sessionB = {}, agent = {}
  const s1 = new AbortController().signal, s2 = new AbortController().signal
  const gate = deferred()
  let calls = 0
  const factory = () => { calls++; return gate.promise }
  const a = run(sessionA, agent, s1, 'k', factory)
  const b = run(sessionB, agent, s1, 'k', factory)
  const c = run(sessionA, agent, s2, 'k', factory)
  const d = run(sessionA, agent, s1, 'distinct-key', factory)
  await Promise.resolve()
  assert.equal(calls, 4)
  gate.resolve('done')
  assert.deepEqual(await Promise.all([a,b,c,d]), ['done','done','done','done'])
})
test('#865 unknown authorization, missing signal and cancelled signal never share', async () => {
  const run = createVisionDescribeSingleFlight()
  const session = {}, agent = {}, signal = new AbortController().signal
  let calls = 0
  const factory = () => ++calls
  await Promise.all([
    run(session, agent, signal, undefined, factory),
    run(session, agent, undefined, 'hash', factory),
    run(undefined, agent, signal, 'hash', factory),
  ])
  assert.equal(calls, 3)
  const controller = new AbortController()
  controller.abort()
  await Promise.all([
    run(session, agent, controller.signal, 'hash', factory),
    run(session, agent, controller.signal, 'hash', factory),
  ])
  assert.equal(calls, 5, 'cancelled execution stays independent and Host abort gate still applies')
})
test('#865 failed producer is never replayed as a permanent cached result', async () => {
  const run = createVisionDescribeSingleFlight()
  const session = {}, agent = {}, signal = new AbortController().signal
  const gate = deferred()
  let calls = 0
  const failing = () => { calls++; return gate.promise }
  const a = run(session, agent, signal, 'k', failing)
  const b = run(session, agent, signal, 'k', failing)
  await Promise.resolve()
  gate.reject(new Error('backend unavailable'))
  const results = await Promise.allSettled([a,b])
  assert.equal(calls,1)
  assert.deepEqual(results.map(x=>x.status),['rejected','rejected'])
  await Promise.resolve()
  assert.equal(await run(session, agent, signal, 'k', () => ++calls),2)
})

test('#865 same Session/signal/content but different Agent authority must not coalesce', async () => {
  const run = createVisionDescribeSingleFlight()
  const session = {}, agentA = {}, agentB = {}
  const signal = new AbortController().signal
  const gate = deferred()
  let calls = 0
  const task = () => { calls++; return gate.promise }
  const a = run(session, agentA, signal, 'same-content', task)
  const b = run(session, agentB, signal, 'same-content', task)
  await Promise.resolve()
  assert.equal(calls, 2, 'Agent-scoped permission boundary is not bypassed')
  gate.resolve('safe')
  assert.deepEqual(await Promise.all([a,b]), ['safe','safe'])
})
test('#865 absent Agent never authorizes single-flight sharing', async () => {
  const run = createVisionDescribeSingleFlight()
  const session = {}, signal = new AbortController().signal
  const gate = deferred()
  let calls = 0
  const task = () => { calls++; return gate.promise }
  const first = run(session, undefined, signal, 'key', task)
  const second = run(session, undefined, signal, 'key', task)
  await Promise.resolve()
  assert.equal(calls,2)
  gate.resolve(true)
  await Promise.all([first,second])
})

test('property #865: single-flight is the exact Session × Agent × cancellation × content partition', async () => {
  const request = fc.record({
    session: fc.integer({ min: 0, max: 2 }),
    agent: fc.integer({ min: 0, max: 2 }),
    signal: fc.integer({ min: 0, max: 2 }),
    key: fc.integer({ min: 0, max: 2 }),
  })
  await fc.assert(fc.asyncProperty(fc.array(request, { minLength: 1, maxLength: 80 }), async requests => {
    const run = createVisionDescribeSingleFlight()
    const sessions = [{}, {}, {}]
    const agents = [{}, {}, {}]
    const signals = Array.from({ length: 3 }, () => new AbortController().signal)
    const signature = item => JSON.stringify([item.session, item.agent, item.signal, item.key])
    const expected = new Set(requests.map(signature))
    for (let wave = 0; wave < 2; wave++) {
      const gate = deferred()
      const producers = new Map()
      const promises = new Map()
      const pending = requests.map(item => {
        const id = signature(item)
        const result = run(sessions[item.session], agents[item.agent], signals[item.signal], String(item.key), async () => {
          producers.set(id, (producers.get(id) ?? 0) + 1)
          await gate.promise
          if (item.key === 1) throw Error(id)
          return id
        })
        if (promises.has(id)) assert.equal(result, promises.get(id))
        else promises.set(id, result)
        return result
      })
      assert.equal(new Set(promises.values()).size, expected.size)
      gate.resolve()
      const results = await Promise.allSettled(pending)
      assert.deepEqual(new Set(producers.keys()), expected)
      for (const count of producers.values()) assert.equal(count, 1)
      for (let i = 0; i < requests.length; i++) {
        if (requests[i].key === 1) {
          assert.equal(results[i].status, 'rejected')
          assert.equal(results[i].reason.message, signature(requests[i]))
        } else assert.deepEqual(results[i], { status: 'fulfilled', value: signature(requests[i]) })
      }
    }
  }), { numRuns: 150, seed: 8653 })
})
