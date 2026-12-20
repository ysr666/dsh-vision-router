import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../entry.js'
import { Config } from '../index.js'

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
function runtimeFixtureConfig(value = {}) {
  return Config({ progressiveTools: true, ...value })
}

function bootHarness(config0 = {}) {
  const registrations = new Map()
  const toolDefs = new Map()
  let resolvedSettings = runtimeFixtureConfig({ ...config0 })
  let settingsWatcher
  const commands = new Map()
  let attachmentCounter = 0
  const attachments = {
    saveImage: async (input) => ({
      attachmentId: `mock-att-${++attachmentCounter}`,
      mediaType: input && input.mediaType ? input.mediaType : 'image/png',
      bytes: input && input.data ? input.data.length : 0,
      name: input && input.name ? input.name : undefined,
    }),
    readImage: async () => ({ data: PNG_BYTES, ref: { mediaType: 'image/png' } }),
  }
  const ctx = {
    get(name) {
      if (name === 'settings') return { get: () => undefined }
      if (name === 'credentials') return { resolve() { throw new Error('fixture must be keyless') } }
      if (name === 'attachments') return attachments
      return undefined
    },
    logger: { warn() {}, info() {}, error() {} },
    effect(fn) {
      if (typeof fn === 'function') fn()
      return () => {}
    },
    on() {},
    inject(deps, callback) {
      if (deps.includes('commands')) {
        return callback({ commands: { register(def) { commands.set(def.name, def) } } })
      }
      if (!deps.includes('settings')) return
      const scope = {
        get: () => resolvedSettings,
        watch: (watcher) => {
          settingsWatcher = watcher
          return () => {
            if (settingsWatcher === watcher) settingsWatcher = undefined
          }
        },
      }
      callback({ settings: { register: () => scope }, effect: () => () => {} })
    },
    tools: {
      register(def) {
        toolDefs.set(def.name, def)
        return () => {}
      },
    },
    llm: {
      registerAdapter(providers, adapter) {
        for (const provider of providers) {
          registrations.set(provider, { adapter, retryPolicy: adapter.providerRetryPolicy(provider) })
        }
        const handle = () => {}
        handle.replace = () => {}
        return handle
      },
      registration(provider) {
        const hit = registrations.get(provider)
        if (hit === undefined) throw new Error(`no adapter registered for provider "${provider}"`)
        return hit
      },
      registerConfigurableProviders: () => ({ replace: () => {} }),
      listProviders: () => [...registrations.keys()].map((id) => ({ id, name: id })),
      listModels: async () => [],
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  return {
    ctx,
    toolDefs,
    commands,
    setSettings(next) {
      resolvedSettings = runtimeFixtureConfig({ ...next })
      if (typeof settingsWatcher === 'function') settingsWatcher(resolvedSettings)
    },
  }
}

// Real DVR Core + accounting and a synthetic in-process Host Settings owner.
// No stock ConfigEditor/Loader/HMR, HTTP sockets, browser, or model service.
const endpoint = 'http://127.0.0.1:19081/v1'
const config = {
  freeFallback: false, cache: false, localOnlyVision: true, routing: false, downscale: false,
  localLmStudio: { enabled: true, baseURL: endpoint, model: 'fixture-vl' },
  providers: [], fallbacks: [], httpProviders: [], visionTaskTimeoutMs: 3000, timeoutMs: 3000,
}
const attachmentId = 'sha256:' + 'a'.repeat(64)
const request = 'adapter-request-0'
const correction = 'adapter-json-correction-0'

for (const [mode, revokeAt, count] of [
  ['stable owner', undefined, 2],
  ['owner changed between responses', correction, 1],
  ['owner changed before first dispatch', request, 0],
]) test('structured describe: ' + mode, { timeout: 5000 }, async () => {
  const h = bootHarness(config)
  const posts = []
  const stages = []
  let switched = false
  let publicDispatches = 0
  const attachment = { attachmentId, mediaType: 'image/png', bytes: PNG_BYTES.length }
  const session = { id: 'c2-fixture', header: { cwd: '/tmp' },
    events: [{ type: 'user/message', data: { content: [{ type: 'image', attachment }] } }] }
  const agent = { id: session.id, session, config: { provider: 'vision-http', model: 'local-lmstudio/fixture-vl' } }
  const audit = () => {
    const report = h.commands.get('vision-cache').handler({ agent })
    assert.equal(report.kind, 'success')
    return report.text
  }
  h.ctx.llm.stream = async function* () { publicDispatches++; throw new Error('unexpected public dispatch') }
  h.ctx.logger.info = (_format, tool, _trace, stage, status) => {
    if (tool !== 'vision_describe' || (stage !== request && stage !== correction)) return
    stages.push([stage, status, posts.length])
    if (status === 'begin' && stage === revokeAt) {
      switched = true
      h.setSettings({ ...config, localLmStudio: { ...config.localLmStudio, baseURL: 'http://127.0.0.1:19082/v1' } })
    }
  }
  const transport = { async fetch(url, init) {
    const data = JSON.parse(init.body)
    posts.push({ url: String(url), method: init.method, model: data.model,
      image: data.messages.some(message => Array.isArray(message.content) &&
        message.content.some(block => block.type === 'image_url' && block.image_url?.url ===
          'data:image/png;base64,' + PNG_BYTES.toString('base64'))) })
    return Response.json({
      choices: [{ message: { content: posts.length === 1 ? 'not json' : '{"summary":"fixture"}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 11, completion_tokens: 7, prompt_cache_hit_tokens: 3 },
    })
  } }
  const proxyKeys = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'NODE_USE_ENV_PROXY']
  const inheritedProxyEnv = new Map(proxyKeys.filter(name => Object.hasOwn(process.env, name)).map(name =>
    [name, process.env[name]]))
  const originalFetch = globalThis.fetch
  let escapedFetches = 0
  try {
    // Only this test process presents the no-proxy eligibility branch. The
    // transport below never opens a socket and the inherited values are restored.
    for (const name of proxyKeys) delete process.env[name]
    globalThis.fetch = async () => { escapedFetches++; throw new Error('unexpected global fetch') }
    await apply(h.ctx, runtimeFixtureConfig(config), {
      providerTransport: transport, internalPhaseCStructuredDescribe: true,
    })
    await h.toolDefs.get('vision_activate').execute({}, {})
    const result = JSON.parse(await h.toolDefs.get('vision_describe').execute(
      { attachmentIds: [attachmentId], question: 'Describe the fixture.', json: true }, { agent }))
    assert.equal(switched, revokeAt !== undefined)
    assert.equal(publicDispatches, 0)
    assert.equal(escapedFetches, 0)
    assert.deepEqual(posts, Array.from({ length: count }, () => ({
      url: endpoint + '/chat/completions', method: 'POST', model: 'fixture-vl', image: true,
    })))
    assert.match(audit(), new RegExp('seen=' + count + ', finished=' + count +
      ', failed=0, incomplete=0, with-usage=' + count + ', truncated=false'))
    if (count > 0) assert.ok(audit().includes([8 * count, 3 * count, '?', 7 * count, 18 * count].join('/')))
    else assert.match(audit(), /Observed vision subcall tokens: unknown/)
    if (revokeAt === undefined) {
      assert.equal(result.summary, 'fixture')
      assert.deepEqual(stages, [[request, 'begin', 0], [request, 'ok', 1],
        [correction, 'begin', 1], [correction, 'ok', 2]])
    } else {
      assert.equal(result.code, 'VISION_BACKEND_UNAVAILABLE')
      assert.match(result.reason, /private local Vision tool authority changed/)
      assert.deepEqual(stages, count === 1
        ? [[request, 'begin', 0], [request, 'ok', 1], [correction, 'begin', 1]]
        : [[request, 'begin', 0]])
    }
  } finally {
    globalThis.fetch = originalFetch
    for (const name of proxyKeys) delete process.env[name]
    for (const [name, value] of inheritedProxyEnv) process.env[name] = value
  }
})
