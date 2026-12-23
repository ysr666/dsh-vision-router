// Ordinary prepared text stream lifecycle. Both model adapters run entirely in
// process. No attachment content, tool calls, account, settings changes or external services.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'

const { DSH_SOURCE_ROOT: source, DSH_PACKAGED_ANCHOR: anchor } = process.env
assert.notEqual(Boolean(source), Boolean(anchor), 'set one Host source checkout or packaged anchor')
assert.ok(!anchor || process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1',
  'shipped evidence runs Node-only')
const pin = readCurrentHostPin()
const manifest = anchor ?? join(resolve(source), 'packages/llm/llm/package.json')
const req = createRequire(manifest)
const { version: hostVersion } = req(manifest)
assert.equal(hostVersion, anchor ? '0.3.0-rc.2' : pin.version)
const loadHost = (name, path) => import(pathToFileURL(anchor
  ? req.resolve('@deepseek-ai/' + name)
  : join(resolve(source), path)).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const home = await mkdtemp(join(tmpdir(), 'dvr-chain-text-terminal-'))
process.env.DSH_HOME = join(home, 'dsh')
process.env.DSH_AGENTS_HOME = join(home, 'agents')
process.env.npm_config_registry = 'https://fixture.invalid'
const abortReason = new DOMException('fixture caller stopped', 'AbortError')
const primary = { provider: 'fixture-first', model: 'fixture-text' }
const fallback = { provider: 'fixture-second', model: 'fixture-backup-text' }
const route = { provider: 'vision-chain', model: 'fixture-first/fixture-text' }
const prompt = 'A normal synthetic text request.'
const primaryText = 'First draft.'
const fallbackText = 'Backup draft.'
const primaryUsage = { inputTokens: 4, outputTokens: 2, totalTokens: 6 }
const fallbackUsage = { inputTokens: 5, outputTokens: 2, totalTokens: 7 }
const internalFailure = { kind: 'error', failure: { code: 'SERVER', message: 'synthetic job failed' } }
const attempts = { otherFetch: 0, socketConnect: 0, socketListen: 0, syntheticUpdate: 0 }
const originalFetch = globalThis.fetch
const originalConnect = Socket.prototype.connect
const originalListen = Server.prototype.listen
Socket.prototype.connect = function () {
  attempts.socketConnect++
  throw new Error('fixture does not open a socket')
}
Server.prototype.listen = function () {
  attempts.socketListen++
  throw new Error('fixture does not serve a socket')
}
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  if (method === 'GET' && url === 'https://fixture.invalid/dsh-vision-router/latest') {
    attempts.syntheticUpdate++
    return Response.json({ version })
  }
  attempts.otherFetch++
  throw new Error('fixture does not call any transports')
}

try {
  const [{ Context }, llm, { default: Typert }, { default: Remote }, { default: System }, { default: Tools }, { default: Attachments }, dvr] =
    await Promise.all([
      import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href),
      loadHost('dsh-llm', 'packages/llm/llm/src/index.ts'),
      loadHost('dsh-typert-registry', 'packages/typert/registry/src/index.ts'),
      loadHost('dsh-api-remote-access', 'packages/api/remote-access/src/index.ts'),
      loadHost('dsh-system-prompt', 'packages/core/system-prompt/src/index.ts'),
      loadHost('dsh-tools', 'packages/core/tools/src/index.ts'),
      loadHost('dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts'),
      import('../lib/public-entry.js'),
    ])
  const finish = reason => ({ type: 'finish', reason })
  const usage = tokens => ({ type: 'usage', usage: tokens })
  async function exercise(scenario) {
    const ctx = new Context()
    const requests = []
    const dispatched = []
    let primaryReachedTerminal = false
    let sawPrimaryWhileOpen = false
    let cleanupCount = 0
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    try {
      await ctx.plugin(Typert)
      await ctx.plugin(Remote)
      await ctx.plugin(llm.default)
      // Both current source and shipped rc.2 resolve System/Tools through the
      // standard Session services. No Agent or Web is started.
      for (const [name, path] of [
        ['dsh-session-store', 'packages/core/session-store/src/index.ts'],
        ['dsh-session-data-persisted', 'packages/session/session-data-persisted/src/index.ts'],
        ['dsh-session-projection', 'packages/session/session-projection/src/index.ts'],
      ]) await ctx.plugin((await loadHost(name, path)).default)
      await ctx.plugin(Attachments, { dshHome: process.env.DSH_HOME })
      await ctx.plugin(System)
      await ctx.plugin(Tools)
      class FixedAdapter extends llm.LlmAdapter {
        constructor(pair) {
          super()
          this.pair = pair
        }
        providerInfo(id) { return { id, name: id } }
        async resolveModel(provider, model) {
          assert.deepEqual({ provider, model }, this.pair)
          return { provider, id: model, name: model, inputModalities: ['text', 'image'] }
        }
        async *stream(options) {
          const isPrimary = this.pair === primary
          assert.equal(options.provider, this.pair.provider)
          assert.equal(options.model, this.pair.model)
          assert.deepEqual(options.messages.flatMap(message => message.content), [{ type: 'text', text: prompt }])
          assert.equal(options.tools?.length ?? 0, 0)
          assert.equal(options.toolHistory, undefined)
          dispatched.push({ provider: options.provider, model: options.model })
          requests.push(this.pair.provider)
          try {
            if (isPrimary && scenario === 'error-before-output') {
              primaryReachedTerminal = true
              yield finish(internalFailure)
              return
            }
            const text = isPrimary ? primaryText : fallbackText
            yield { type: 'block-start', index: 0, blockType: 'text' }
            yield { type: 'text-delta', index: 0, text }
            if (options.signal?.aborted) {
              if (isPrimary) primaryReachedTerminal = true
              yield finish({ kind: 'aborted' })
              return
            }
            yield { type: 'block-end', index: 0, block: { type: 'text', text } }
            yield usage(isPrimary ? primaryUsage : fallbackUsage)
            if (isPrimary) primaryReachedTerminal = true
            if (isPrimary && scenario === 'throw-after-output') throw new Error('synthetic upstream disconnected')
            yield finish(isPrimary && scenario === 'error-after-output' ? internalFailure : { kind: 'stop' })
          } finally {
            cleanupCount++
          }
        }
      }
      for (const pair of [primary, fallback]) {
        ctx.llm.registerAdapter([pair.provider], new FixedAdapter(pair))
      }
      await ctx.plugin({ inject: dvr.inject, apply(scope) {
        return dvr.apply(scope, dvr.Config({
          routing: true, tool: false, autoWrapProviders: false, wrappedProviders: [],
          backgroundBenchmarking: 'off', freeFallback: false, providers: [primary, fallback],
        }))
      } })
      const messages = [llm.createUserMessage({ content: [{ type: 'text', text: prompt }] })]
      const prepared = await ctx.llm.prepareCall(route, signal)
      assert.deepEqual(prepared.config, route)
      const recorder = new llm.BlockAssembler()
      const chunks = []
      for await (const event of prepared.stream({ ...prepared.config, messages, signal })) {
        recorder.push(event)
        chunks.push(event)
        if (event.type === 'text-delta' && event.text === primaryText) {
          sawPrimaryWhileOpen = !primaryReachedTerminal
          if (scenario === 'abort-after-output') controller.abort(abortReason)
        }
      }
      const finishes = chunks.filter(chunk => chunk.type === 'finish')
      assert.equal(finishes.length, 1, 'public stream has exactly one terminal')
      assert.equal(chunks.at(-1), finishes[0])
      const rawText = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text)
      const rawUsage = chunks.filter(chunk => chunk.type === 'usage').map(chunk => chunk.usage)
      const assembledText = recorder.blocks().map(block => block.text)
      return {
        scenario, requests, dispatched, sawPrimaryWhileOpen, primaryReachedTerminal, cleanupCount, rawText, assembledText,
        rawUsage, assembledUsage: recorder.usage,
        terminal: finishes[0].reason.kind, code: finishes[0].reason.failure?.code,
      }
    } finally {
      await ctx.fiber.dispose()
    }
  }

  const cases = []
  for (const name of ['ordinary-success', 'error-before-output', 'error-after-output', 'throw-after-output', 'abort-after-output']) {
    cases.push(await exercise(name))
  }
  const [success, early, late, disconnected, abort] = cases
  assert.deepEqual(success.dispatched, [primary])
  assert.deepEqual(early.dispatched, [primary, fallback])
  for (const row of [late, disconnected, abort]) assert.deepEqual(row.dispatched, [primary])
  assert.deepEqual(success.requests, [primary.provider])
  assert.deepEqual(success.rawText, [primaryText])
  assert.deepEqual(success.assembledText, [primaryText])
  assert.deepEqual(success.rawUsage, [primaryUsage])
  assert.equal(success.terminal, 'stop')
  assert.deepEqual(early.requests, [primary.provider, fallback.provider])
  assert.deepEqual(early.rawText, [fallbackText])
  assert.deepEqual(early.assembledText, [fallbackText])
  assert.deepEqual(early.rawUsage, [fallbackUsage])
  assert.equal(early.terminal, 'stop', 'normal pre-output fallback remains allowed')
  assert.equal(late.sawPrimaryWhileOpen, true, 'error injection follows visible primary output')
  assert.equal(late.primaryReachedTerminal, true, 'clean internal fixture terminal is delivered upstream')
  assert.equal(abort.sawPrimaryWhileOpen, true, 'caller cancellation follows visible primary output')
  assert.deepEqual(abort.requests, [primary.provider], 'aborting must not dispatch the fallback')
  assert.deepEqual(abort.rawText, [primaryText], 'no output after caller cancellation')
  assert.deepEqual(abort.rawUsage, [])
  assert.equal(abort.terminal, 'aborted', 'client cancellation should not look like provider failure')
  assert.equal(attempts.otherFetch, 0)
  assert.equal(attempts.socketConnect, 0)
  assert.equal(attempts.socketListen, 0)
  console.log(JSON.stringify({ hostVersion, pinnedHost: anchor ? undefined : pin.sha, packagedHost: Boolean(anchor),
    syntheticOnly: true, attempts, cases }))
  for (const row of [late, disconnected]) {
    assert.equal(row.sawPrimaryWhileOpen, true)
    assert.deepEqual(row.requests, [primary.provider], 'late errors must not replace published primary output')
    assert.deepEqual(row.rawText, [primaryText])
    assert.deepEqual(row.assembledText, [primaryText])
    assert.deepEqual(row.rawUsage, [primaryUsage], 'the published prefix retains its own usage only')
    assert.deepEqual(row.assembledUsage, primaryUsage)
    assert.equal(row.terminal, 'error')
  }
  assert.equal(late.code, internalFailure.failure.code, 'retain the same attempt failure code')
} finally {
  globalThis.fetch = originalFetch
  Socket.prototype.connect = originalConnect
  Server.prototype.listen = originalListen
  await rm(home, { recursive: true, force: true })
}
