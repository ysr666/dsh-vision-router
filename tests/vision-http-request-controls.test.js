import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  InvalidCorrectedVisionRequest,
  resolveCorrectedVisionRequestControls,
  streamNativeChainCall,
} from '../lib/vision-http-request-controls.js'

test('corrected vision controls preserve legacy and explicit whole-turn projections', () => {
  assert.deepEqual(resolveCorrectedVisionRequestControls([], {}), {
    wholeTurn: false, oneShotSystem: undefined, maxTokens: 4096, sampling: { controls: {} },
  })
  assert.equal(resolveCorrectedVisionRequestControls([], { maxTokens: 17 }).maxTokens, 17)
  assert.equal(resolveCorrectedVisionRequestControls([], { wholeTurnControls: {} }).maxTokens, 65536)
  assert.deepEqual(resolveCorrectedVisionRequestControls([], {
    maxTokens: 91,
    wholeTurnControls: { maxTokens: 17, system: 'first', temperature: 0, stop: ['finish'] },
  }), {
    wholeTurn: true, oneShotSystem: 'first', maxTokens: 17,
    sampling: { controls: { temperature: 0, stop: ['finish'] } },
  })
})

test('corrected vision refusal preserves error type, precedence and diagnostic', () => {
  const toolsError = {
    code: 'UNSUPPORTED_OPTION',
    message: 'corrected route cannot carry Host tool declarations or history',
  }
  const retained = [{ role: 'tool', content: [{ type: 'tool-result' }] }]
  assert.throws(() => resolveCorrectedVisionRequestControls([], {
    tools: [{}], wholeTurnControls: { maxTokens: 0 },
  }), toolsError)
  assert.throws(() => resolveCorrectedVisionRequestControls(retained, {
    wholeTurnControls: { maxTokens: 0 },
  }), toolsError)
  assert.equal(resolveCorrectedVisionRequestControls(retained, {}).wholeTurn, false)
  for (const [wholeTurnControls, diagnostic] of [
    [{ maxTokens: 0, system: 7 }, 'maxTokens must be a positive safe integer'],
    [{ system: 7, stop: 7 }, 'system must be a string'],
    [{ temperature: Infinity, stop: 7 }, 'temperature must be a finite number'],
    [{ stop: 7 }, 'stop must be a list of strings'],
  ]) {
    assert.throws(() => resolveCorrectedVisionRequestControls([], { wholeTurnControls }),
      (error) => error instanceof InvalidCorrectedVisionRequest &&
        error.message === 'corrected route: ' + diagnostic)
  }
})

test('uncapped native Chain preserves explicit stop at the public prepare boundary', async () => {
  const base = { provider: 'fixture', model: 'model', messages: [] }
  for (const cap of [undefined, 0]) {
    const backend = {
      async *stream(options) {
        assert.equal(options.stop, undefined)
        assert.equal(Object.hasOwn(options, 'maxTokens'), false)
        yield 'ordinary'
      },
      async prepareCall(config) {
        assert.deepEqual(config, { provider: 'fixture', model: 'model', temperature: 0, stop: ['A', ' B'] })
        return { config: { ...config, maxTokens: 73 }, async *stream(options) {
          assert.deepEqual(options.stop, ['A', ' B'])
          assert.equal(options.temperature, 0)
          assert.equal(options.maxTokens, 73)
          yield 'prepared'
        } }
      },
    }
    assert.deepEqual(await Array.fromAsync(streamNativeChainCall(backend, cap, base)), ['ordinary'])
    const explicit = { ...base, temperature: 0, stop: ['A', ' B'] }
    assert.deepEqual(await Array.fromAsync(streamNativeChainCall(backend, cap, explicit)), ['prepared'])
    backend.prepareCall = async () => { throw Object.assign(new Error('stop unsupported'), { code: 'UNSUPPORTED_OPTION' }) }
    await assert.rejects(Array.fromAsync(streamNativeChainCall(backend, cap, explicit)), { code: 'UNSUPPORTED_OPTION' })
  }
})
