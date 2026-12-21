import test from 'node:test'
import assert from 'node:assert/strict'
import { installVisionToolRuntimeBoundary } from '../lib/vision-tool-runtime-boundary.js'
import { isChainTextPublicationRequest, isPlainTextChainRequest, trackChainTextPublication } from '../lib/vision-chain-stream.js'

const CANCEL_PROBE_MS = 2500

function registeredVisionChain(iteratorFactory) {
  let registered
  const context = installVisionToolRuntimeBoundary({
    llm: {
      registerAdapter(_routes, adapter) {
        registered = adapter
        return () => {}
      },
    },
  })
  context.llm.registerAdapter(['vision-chain'], {
    providerInfo: () => ({ name: 'Vision Chain' }),
    stream: () => ({
      [Symbol.asyncIterator]: iteratorFactory,
    }),
  })
  return registered
}

async function settlesWithin(promise, maxMs = CANCEL_PROBE_MS) {
  let timeout
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('wrapped stream did not settle under bounded cancellation')), maxMs)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

test('delegated vision stream abort interrupts a noncooperative pending iterator.next', async () => {
  const controller = new AbortController()
  let nextCalls = 0
  let returnCalls = 0
  const adapter = registeredVisionChain(() => ({
    next() {
      nextCalls += 1
      return nextCalls === 1
        ? Promise.resolve({ done: false, value: { type: 'text', text: 'first' } })
        : new Promise(() => {})
    },
    return() {
      returnCalls += 1
      return Promise.resolve({ done: true })
    },
  }))

  const iterator = adapter.stream({ signal: controller.signal })[Symbol.asyncIterator]()
  assert.equal((await iterator.next()).value.text, 'first')
  const pending = iterator.next()
  controller.abort()
  await assert.rejects(settlesWithin(pending), { name: 'AbortError' })
  assert.equal(nextCalls, 2)
  assert.equal(returnCalls, 1, 'abort still attempts owned iterator cleanup')
})

test('delegated vision stream cannot wait forever for a noncooperative iterator.return', async () => {
  let cleanupCalls = 0
  const adapter = registeredVisionChain(() => ({
    next: () => Promise.resolve({ done: false, value: 'first' }),
    return() {
      cleanupCalls += 1
      return new Promise(() => {})
    },
  }))
  const iterator = adapter.stream({})[Symbol.asyncIterator]()
  assert.equal((await iterator.next()).value, 'first')
  const result = await settlesWithin(iterator.return('stop'))
  assert.equal(result.done, true)
  assert.equal(cleanupCalls, 1)
})

test('delegated vision stream still awaits healthy iterator cleanup and propagates actual cleanup errors', async () => {
  let finished = false
  const good = registeredVisionChain(() => ({
    next: async () => ({ done: false, value: 1 }),
    return: async () => {
      await new Promise(resolve => setTimeout(resolve, 15))
      finished = true
      return { done: true }
    },
  }))
  const first = good.stream({})[Symbol.asyncIterator]()
  await first.next()
  assert.equal((await first.return()).done, true)
  assert.equal(finished, true)

  const bad = registeredVisionChain(() => ({
    next: async () => ({ done: false, value: 1 }),
    return: async () => { throw new Error('actual cleanup failure') },
  }))
  const second = bad.stream({})[Symbol.asyncIterator]()
  await second.next()
  await assert.rejects(second.return(), /actual cleanup failure/)
})

test('Vision Router-owned transparent adapter also honors caller abort during stalled next', async () => {
  const controller = new AbortController()
  let registered
  let closed = 0
  const view = installVisionToolRuntimeBoundary({
    llm: {
      registerAdapter(_routes, adapter) {
        registered = adapter
        return () => {}
      },
    },
  })
  view.llm.registerAdapter('owned-vision-route', {
    [Symbol.for('dsh-vision-router.adapter-owner')]: Object.freeze({}),
    stream: () => ({
      [Symbol.asyncIterator]: () => {
        let count = 0
        return {
          next() {
            count += 1
            return count === 1
              ? Promise.resolve({ done: false, value: { type: 'text', text: 'first' } })
              : new Promise(() => {})
          },
          return() {
            closed += 1
            return Promise.resolve({ done: true })
          },
        }
      },
    }),
  })
  const iter = registered.stream({ signal: controller.signal })[Symbol.asyncIterator]()
  await iter.next()
  const pending = iter.next()
  controller.abort()
  await assert.rejects(settlesWithin(pending), { name: 'AbortError' })
  assert.equal(closed, 1)
})

test('abort with both stalled next and stalled cleanup finishes with a bounded AbortError', async () => {
  const controller = new AbortController()
  let nextCount = 0
  let closeCount = 0
  const adapter = registeredVisionChain(() => ({
    next() {
      nextCount += 1
      return nextCount === 1
        ? Promise.resolve({ done: false, value: 'first' })
        : new Promise(() => {})
    },
    return() {
      closeCount += 1
      return new Promise(() => {})
    },
  }))
  const iter = adapter.stream({ signal: controller.signal })[Symbol.asyncIterator]()
  await iter.next()
  const pending = iter.next()
  controller.abort()
  await assert.rejects(settlesWithin(pending), { name: 'AbortError' })
  assert.equal(closeCount, 1)
})

test('direct vision-http adapter abort also interrupts an unresponsive stream next', async () => {
  const controller = new AbortController()
  let registered
  let cleanupCalls = 0
  let calls = 0
  const view = installVisionToolRuntimeBoundary({
    llm: { registerAdapter(_routes, adapter) { registered = adapter; return () => {} } },
  })
  view.llm.registerAdapter('vision-http', {
    stream() {
      return {
        [Symbol.asyncIterator]: () => ({
          next() {
            calls += 1
            return calls === 1
              ? Promise.resolve({ done: false, value: { type: 'text', text: 'first' } })
              : new Promise(() => {})
          },
          return() { cleanupCalls += 1; return Promise.resolve({ done: true }) },
        }),
      }
    },
  })
  const iter = registered.stream({ model: 'vision-http/local/image', signal: controller.signal })[Symbol.asyncIterator]()
  assert.equal((await iter.next()).value.text, 'first')
  const pending = iter.next()
  controller.abort()
  await assert.rejects(settlesWithin(pending), { name: 'AbortError' })
  assert.equal(cleanupCalls, 1)
})

test('cancellation keeps AbortError when an adapter throws during cleanup', async () => {
  const controller = new AbortController()
  let count = 0
  const adapter = registeredVisionChain(() => ({
    next() {
      count += 1
      return count === 1
        ? Promise.resolve({ done: false, value: 'first' })
        : new Promise(() => {})
    },
    return: async () => {
      throw new Error('adapter cleanup closed after abort')
    },
  }))
  const iter = adapter.stream({ signal: controller.signal })[Symbol.asyncIterator]()
  await iter.next()
  const pending = iter.next()
  controller.abort()
  await assert.rejects(settlesWithin(pending), { name: 'AbortError' })
})


test('Chain text publication guard is limited to ordinary text with no tool, image, or opaque request history', () => {
  const text = { type: 'text', text: 'routine request' }
  const user = content => ({ role: 'user', content })
  const plain = { messages: [user([text])] }
  assert.equal(isPlainTextChainRequest(plain), true)
  assert.equal(isPlainTextChainRequest({ ...plain, tools: [], toolHistory: { tools: [], updates: [] } }), true)
  for (const fields of [
    { purpose: 'session-title' },
    { tools: [{ name: 'fixture' }] },
    { toolHistory: { tools: [], updates: [{ messageId: 'fixture' }] } },
    { toolHistory: { tools: [{ name: 'fixture' }], updates: [] } },
    { messages: [user([text, { type: 'image' }])] },
    { messages: [user([text, { type: 'image', offloaded: true }])] },
    { messages: [{ role: 'tool', content: [text] }, user([text])] },
    { messages: [{ role: 'assistant', content: [text], source: { replayState: {} } }, user([text])] },
  ]) assert.equal(isPlainTextChainRequest({ ...plain, ...fields }), false)
})

test('Chain publication guard additionally recognizes only a native offloaded user image occurrence', () => {
  const text = { type: 'text', text: 'routine fixture request' }
  const attachment = { attachmentId: 'fixture-image', mediaType: 'image/png', bytes: 60, width: 1, height: 1 }
  const offloaded = { type: 'image', attachment, offloaded: true }
  const user = (...blocks) => ({ role: 'user', source: { kind: 'user' }, content: blocks })
  const request = { messages: [
    { role: 'system', source: { kind: 'system-prompt' }, content: [text] },
    user(text, offloaded),
  ], tools: [], toolHistory: { tools: [], updates: [] } }
  assert.equal(isPlainTextChainRequest(request), false, 'the existing pure text matcher stays unchanged')
  assert.equal(isChainTextPublicationRequest(request), true)
  assert.equal(isChainTextPublicationRequest({ messages: [user(text)] }), true)
  for (const fields of [
    { purpose: 'session-title' },
    { system: [text] },
    { tools: [{ name: 'fixture_echo' }] },
    { toolHistory: { tools: [], updates: [{ messageId: 'fixture' }] } },
    { toolHistory: { tools: [{ name: 'fixture_echo' }], updates: [] } },
    { messages: [...request.messages, user({ type: 'image', attachment })] },
    { messages: [user({ type: 'image', attachment }), ...request.messages] },
    { messages: [user(text, { type: 'image', attachment, offloaded: false })] },
    { messages: [user(text, { type: 'image', offloaded: true })] },
    { messages: [{ role: 'user', content: [text, offloaded] }] },
    { messages: [{ role: 'user', source: { kind: 'extension-context' }, content: [text, offloaded] }] },
    { messages: [{ role: 'assistant', source: { kind: 'model' }, content: [offloaded] }, user(text)] },
    { messages: [...request.messages, { role: 'tool', content: [text] }] },
    { messages: [...request.messages, { role: 'developer', content: [{ type: 'tool-addition', toolName: 'fixture_echo' }] }] },
    { messages: [...request.messages, { role: 'assistant', source: { kind: 'model', replayState: {} }, content: [text] }] },
    { messages: [...request.messages, user({ type: 'file', attachment: { attachmentId: 'fixture-document' } })] },
    { messages: [...request.messages, user({ type: 'other-data' })] },
  ]) assert.equal(isChainTextPublicationRequest({ ...request, ...fields }), false)
})

test('Chain fails the visible text attempt once without changing its provisional or tool-bearing streams', () => {
  const unfinished = trackChainTextPublication()
  unfinished.observe({ type: 'reasoning-delta', index: 0, text: 'not a visible answer' })
  unfinished.observe({ type: 'text-delta', index: 1, text: '  ' })
  assert.equal(unfinished.finishFailure('error', 'SERVER', 'fixture ended'), undefined)

  const expected = {
    type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'fixture ended' } },
  }
  const visible = trackChainTextPublication()
  visible.observe({ type: 'text-delta', index: 0, text: 'visible fixture text' })
  assert.deepEqual(visible.finishFailure('error', 'SERVER', 'fixture ended'), expected)
  visible.observe({ type: 'block-start', index: 1, blockType: 'tool-call' })
  assert.equal(visible.finishFailure('error', 'SERVER', 'fixture ended'), undefined)

  const wholeBlock = trackChainTextPublication()
  wholeBlock.observe({ type: 'block-end', index: 0, block: { type: 'text', text: 'visible fixture block' } })
  assert.deepEqual(wholeBlock.finishFailure('error', 'SERVER', 'fixture ended'), expected)
})
