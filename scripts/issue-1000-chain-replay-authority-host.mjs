import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const host = process.env.DSH_SOURCE_ROOT
const req = createRequire(join(host, 'packages/llm/llm/package.json'))
const { Context } = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href)
const llm = await import(pathToFileURL(join(host, 'packages/llm/llm/src/index.ts')).href)
const { version } = JSON.parse(await readFile(join(host, 'packages/llm/llm/package.json'), 'utf8'))
assert.equal(version, '0.2.2-rc.5')
const originalFetch = globalThis.fetch
globalThis.fetch = () => { throw new Error('No transport network permitted') }
const ctx = new Context()
const routes = { chain: 'fixture-chain', native: 'fixture-native', alias: 'fixture-native-alias' }
const seen = []
const replay = { response: { backend: routes.native, model: 'exact-native', id: 'fixture only' } }
class Native extends llm.LlmAdapter {
  async *stream(options) {
    seen.push(['native', options.messages[0].source])
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
class Chain extends llm.LlmAdapter {
  async *stream(options) {
    seen.push(['outer', options.messages[0].source])
    yield* ctx.llm.stream({ ...options, provider: routes.native, model: 'exact-native' })
  }
}
const message = (provider, model) => llm.createAssistantMessage({
  source: { provider, model, replayState: replay }, content: [{ type: 'text', text: 'opaque test state' }],
})
const consume = (provider, model, input) => Array.fromAsync(ctx.llm.stream({ provider, model, messages: [input] }))
try {
  await ctx.plugin(llm.default)
  ctx.llm.registerAdapter([routes.chain], new Chain())
  ctx.llm.registerAdapter([routes.native, routes.alias], new Native())
  const chainHistory = message(routes.chain, 'native/composite')
  const nativeHistory = message(routes.native, 'exact-native')
  await consume(routes.chain, 'native/composite', chainHistory)
  assert.equal(seen[0][1].replayState.response.backend, routes.native)
  assert.equal(seen[1][1].replayState, undefined)
  assert.equal(seen[1][1].provider, routes.chain)
  assert.equal(chainHistory.source.replayState.response.backend, routes.native)
  seen.length = 0
  await consume(routes.chain, 'native/composite', nativeHistory)
  assert.equal(seen[0][1].replayState, undefined)
  assert.equal(seen[1][1].replayState, undefined)
  assert.equal(nativeHistory.source.replayState.response.backend, routes.native)
  seen.length = 0
  await consume(routes.alias, 'exact-native', nativeHistory)
  assert.equal(seen[0][1].replayState.response.backend, routes.native)
  assert.equal(seen[0][1].provider, routes.native)
  seen.length = 0
  const bound = await ctx.llm.prepareCall({ provider: routes.native, model: 'exact-native' })
  ctx.on('llm/stream', async function* (options, next) {
    if (options.provider !== routes.native) { yield* next(); return }
    yield { type: 'finish', reason: { kind: 'stop' }, replayState: replay }
  })
  const output = await Array.fromAsync(bound.stream({ ...bound.config, messages: [nativeHistory] }))
  assert.equal(seen.length, 0, 'prepared handle still allows a stream waterfall short-circuit')
  assert.deepEqual(output[0].replayState, replay, 'shape of a finish envelope is not dispatch evidence')
  console.log(JSON.stringify({
    hostVersion: version, originalRecordsUnmodified: true,
    chainSource: { outerSawReplay: true, nativeSawReplay: false },
    nativeSourcePassedThroughChain: { outerSawReplay: false, nativeSawReplay: false },
    directSameAdapterAliasSawReplay: true,
    preparedWaterfallRepliedWithoutNativeDispatch: true, network: false,
  }))
} finally {
  globalThis.fetch = originalFetch
  await ctx.fiber.dispose()
}
