import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { installStructuredFlowHardening } from '../lib/structured-flow-hardening.js'

function boot(config = {}) {
  const handlers = new Map()
  const defs = new Map()
  const ctx = {
    on(event, handler) {
      handlers.set(event, handler)
      return () => handlers.delete(event)
    },
    tools: {
      register(def) {
        defs.set(def.name, def)
        return () => defs.delete(def.name)
      },
    },
  }
  const wrapped = installStructuredFlowHardening(ctx, config)
  wrapped.on('agent/pre-step', async (_payload, next) => next())
  return { wrapped, handlers, defs }
}

async function preStep(harness, session, turn = 1, messages = []) {
  const handler = harness.handlers.get('agent/pre-step')
  assert.ok(handler)
  return handler(
    { turn, agent: { session }, messages },
    async () => ({ kind: 'ok', messages }),
  )
}

test('long text-only turns never consume the structured vision budget', async () => {
  const originalNow = Date.now
  let now = 1_000_000
  Date.now = () => now
  try {
    const harness = boot({ visionTurnBudgetMs: 10_000 })
    const session = {}

    await preStep(harness, session, 1)
    now += 60_000
    const decision = await preStep(harness, session, 1)

    assert.equal(
      decision.messages.some((message) => String(message.id).includes('structured-guard-stop')),
      false,
      'ordinary model thinking must not start or exhaust a vision-only budget',
    )
  } finally {
    Date.now = originalNow
  }
})

test('default structured vision turn budget is unlimited for long-running agent turns', async () => {
  const originalNow = Date.now
  let now = 1_500_000
  Date.now = () => now
  try {
    const harness = boot()
    const session = {}
    harness.wrapped.tools.register({
      name: 'vision_describe',
      async execute() { return 'visible evidence' },
    })

    await preStep(harness, session, 1)
    const first = await harness.defs.get('vision_describe').execute({}, { agent: { session } })
    assert.equal(first, 'visible evidence')

    now += 3 * 60 * 60 * 1000
    const afterThreeHours = await preStep(harness, session, 1)
    assert.equal(
      afterThreeHours.messages.some((message) => String(message.id).includes('structured-guard-stop')),
      false,
      'the default policy must not impose an aggregate wall-clock cap on a long agent turn',
    )

    const second = await harness.defs.get('vision_describe').execute({}, { agent: { session } })
    assert.equal(second, 'visible evidence')
  } finally {
    Date.now = originalNow
  }
})

test('an explicit structured vision budget starts on the first actual visual tool call', async () => {
  const originalNow = Date.now
  let now = 2_000_000
  Date.now = () => now
  try {
    const harness = boot({ visionTurnBudgetMs: 10_000 })
    const session = {}
    harness.wrapped.tools.register({
      name: 'vision_describe',
      async execute() { return 'visible evidence' },
    })

    await preStep(harness, session, 1)
    now += 60_000
    const beforeVision = await preStep(harness, session, 1)
    assert.equal(
      beforeVision.messages.some((message) => String(message.id).includes('structured-guard-stop')),
      false,
    )

    const result = await harness.defs.get('vision_describe').execute({}, { agent: { session } })
    assert.equal(result, 'visible evidence')

    now += 10_001
    const afterVision = await preStep(harness, session, 1)
    const stop = afterVision.messages.find((message) => String(message.id).includes('structured-guard-stop'))
    assert.ok(stop)
    assert.match(stop.content[0].text, /视觉总时间预算已耗尽/)
  } finally {
    Date.now = originalNow
  }
})

test('property #295/#307: whole-turn deadline is opt-in, starts on visual work, and resets on a new turn', async () => {
  const originalNow = Date.now
  let now = 1000000
  Date.now = () => now
  try {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom(undefined, 0, 10000, 120000, 600000),
      fc.integer({ min: 0, max: 3600000 }),
      fc.constantFrom(-1, 0, 1, 3600000),
      async (limit, textDelay, offset) => {
        now = 1000000
        const harness = boot(limit === undefined ? {} : { visionTurnBudgetMs: limit })
        const session = {}
        let executions = 0
        harness.wrapped.tools.register({ name: 'vision_describe', async execute() { executions++; return 'visible evidence' } })
        const stop = decision => decision.messages.some(message => String(message.id).includes('structured-guard-stop'))
        await preStep(harness, session, 1)
        now += textDelay
        assert.equal(stop(await preStep(harness, session, 1)), false)
        assert.equal(await harness.defs.get('vision_describe').execute({}, { agent: { session } }), 'visible evidence')
        const elapsed = Math.max(0, (limit ?? 0) + offset)
        now += elapsed
        const expected = limit > 0 && elapsed >= limit
        assert.equal(stop(await preStep(harness, session, 1)), expected)
        assert.equal(stop(await preStep(harness, session, 2)), false)
        assert.equal(await harness.defs.get('vision_describe').execute({}, { agent: { session } }), 'visible evidence')
        assert.equal(executions, 2)
      }), { numRuns: 150, seed: 2951 })
  } finally { Date.now = originalNow }
})
