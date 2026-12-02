import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

import {
  configuredProviderTransports,
  createLiveModelDiscoveryManager,
  installLiveModelDiscovery,
  LIVE_MODEL_CACHE_VERSION,
  liveModelCachePath,
  normalizeOpenAIModelListing,
  providerTransportFor,
  routeFingerprint,
} from '../lib/live-model-discovery.js'
import {
  injectLiveModelClientPrelude,
  LIVE_MODEL_CLIENT_PRELUDE,
} from '../lib/live-model-client-prelude.js'

async function waitForProvider(manager, provider, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const snapshot = await manager.snapshot()
    const hit = snapshot.providers.find((entry) => entry.provider === provider)
    if (hit) return hit
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`timed out waiting for live provider ${provider}`)
}

async function waitForSettled(manager, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const snapshot = await manager.snapshot()
    if (!snapshot.refreshing) return snapshot
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timed out waiting for discovery to settle')
}

function fakeDiscoveryContext({ baseURL = 'https://open.bigmodel.example/api/paas/v4' } = {}) {
  const settings = {
    get(namespace) {
      if (namespace === 'llm-pi-ai') {
        return {
          providers: {
            zai: {
              baseURL,
              api: 'openai-completions',
              apiKeyEnv: 'ZAI_API_KEY',
            },
          },
        }
      }
      if (namespace === 'vision-router') {
        return { providers: [{ provider: 'zai', model: 'glm-4v-flash', fallbacks: [] }] }
      }
      return undefined
    },
  }
  const credentials = {
    async resolve(ref) {
      assert.equal(ref, 'ZAI_API_KEY')
      return { value: 'super-secret-live-discovery-key' }
    },
  }
  return {
    llm: { registration() { return undefined } },
    get(name) {
      if (name === 'settings') return settings
      if (name === 'credentials') return credentials
      return undefined
    },
  }
}


function memoryCacheFs(initial = {}) {
  const files = new Map(Object.entries(initial))
  return {
    files,
    ops: {
      async readFile(file) {
        if (!files.has(file)) {
          const error = new Error('missing')
          error.code = 'ENOENT'
          throw error
        }
        return files.get(file)
      },
      async mkdir() {},
      async writeFile(file, body) { files.set(file, body) },
      async rename(from, to) {
        files.set(to, files.get(from))
        files.delete(from)
      },
    },
  }
}

function mutableDiscoveryContext(initialProviders = {}) {
  const state = { providers: initialProviders, settingsAvailable: true }
  const settings = {
    get(namespace) {
      if (namespace === 'llm-pi-ai') return { providers: state.providers }
      if (namespace === 'vision-router') return { providers: [] }
      return undefined
    },
  }
  return {
    state,
    ctx: {
      llm: { registration() { return undefined } },
      get(name) {
        if (name === 'settings') return state.settingsAvailable ? settings : undefined
        return undefined
      },
    },
  }
}

test('OpenAI-compatible listing normalization proves existence only and de-duplicates ids', () => {
  assert.deepEqual(
    normalizeOpenAIModelListing({
      data: [
        { id: 'glm-4v-flash', name: 'GLM-4V-Flash' },
        { id: 'glm-4v-flash', name: 'duplicate' },
        { id: 'glm-4.6v-flash', display_name: 'GLM-4.6V-Flash' },
        { id: '' },
        null,
      ],
    }),
    [
      { id: 'glm-4v-flash', name: 'GLM-4V-Flash' },
      { id: 'glm-4.6v-flash', name: 'GLM-4.6V-Flash' },
    ],
  )
  assert.throws(
    () => normalizeOpenAIModelListing({ models: [] }),
    (error) => error && error.code === 'LIVE_MODEL_LISTING_INVALID',
  )
})

test('route fingerprint is credential-independent and covers only provider transport identity', () => {
  const base = {
    provider: 'zai',
    baseURL: 'https://example.test/v1',
    api: 'openai-completions',
  }
  assert.equal(routeFingerprint(base), routeFingerprint({ ...base }))
  assert.equal(
    routeFingerprint({ ...base, apiKey: ['secret', 'alpha'].join('-'), apiKeyEnv: 'ALPHA_KEY' }),
    routeFingerprint({ ...base, apiKey: ['secret', 'beta'].join('-'), apiKeyEnv: 'BETA_KEY' }),
  )
  assert.notEqual(routeFingerprint(base), routeFingerprint({ ...base, provider: 'other' }))
  assert.notEqual(routeFingerprint(base), routeFingerprint({ ...base, api: 'openai-responses' }))
  assert.notEqual(routeFingerprint(base), routeFingerprint({ ...base, baseURL: 'https://other.test/v1' }))
})

test('Host discovery uses configured transport/credential and disk cache is display-only until revalidated', async () => {
  const dshHome = await mkdtemp(path.join(os.tmpdir(), 'vision-router-live-models-'))
  const calls = []
  try {
    const ctx = fakeDiscoveryContext()
    const manager = createLiveModelDiscoveryManager(ctx, {
      dshHome,
      timeoutMs: 1000,
      fetchImpl: async (url, options) => {
        calls.push({ url: String(url), authorization: options?.headers?.authorization })
        return new Response(JSON.stringify({
          data: [
            { id: 'glm-4v-flash', name: 'GLM-4V-Flash' },
            { id: 'glm-4.6v-flash' },
          ],
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })

    await manager.ready()
    manager.queueConfigured()
    const live = await waitForProvider(manager, 'zai')
    assert.equal(live.stale, false)
    assert.deepEqual(live.models, [
      { id: 'glm-4v-flash', name: 'GLM-4V-Flash' },
      { id: 'glm-4.6v-flash' },
    ])
    assert.equal(manager.hasModel('zai', 'glm-4v-flash'), true)
    assert.equal(manager.hasModel('zai', 'missing-model'), false)
    assert.deepEqual(calls, [{
      url: 'https://open.bigmodel.example/api/paas/v4/models',
      authorization: 'Bearer super-secret-live-discovery-key',
    }])
    await manager.dispose()

    const cacheText = await readFile(liveModelCachePath(dshHome), 'utf8')
    assert.equal(cacheText.includes('super-secret-live-discovery-key'), false)
    assert.equal(JSON.parse(cacheText).version, LIVE_MODEL_CACHE_VERSION)
    assert.match(cacheText, /glm-4v-flash/)

    const cachedManager = createLiveModelDiscoveryManager(ctx, {
      dshHome,
      timeoutMs: 500,
      fetchImpl: async () => { throw new Error('offline') },
    })
    await cachedManager.ready()
    const cached = await cachedManager.snapshot()
    assert.equal(cached.providers[0].provider, 'zai')
    assert.equal(cached.providers[0].stale, true)
    assert.equal(cached.providers[0].models.some((model) => model.id === 'glm-4v-flash'), true)
    assert.equal(cachedManager.hasModel('zai', 'glm-4v-flash'), false)

    cachedManager.queueConfigured()
    await waitForSettled(cachedManager)
    assert.equal(cachedManager.hasModel('zai', 'glm-4v-flash'), false)
    await cachedManager.dispose()
  } finally {
    await rm(dshHome, { recursive: true, force: true })
  }
})


test('remote live-model snapshot cannot schedule Host provider I/O while local refresh still can', async () => {
  const cacheFile = '/virtual/live-models-remote-boundary.json'
  const mem = memoryCacheFs()
  const calls = []
  let route
  let lifecycleCleanup
  const settings = {
    get(namespace) {
      if (namespace === 'llm-pi-ai') {
        return { providers: { zai: { baseURL: 'https://zai.example/v1', api: 'openai-completions' } } }
      }
      if (namespace === 'vision-router') return { providers: [] }
      return undefined
    },
  }
  const webServer = {
    register(candidate) {
      route = candidate
      return () => { route = undefined }
    },
  }
  const ctx = {
    llm: { registration() { return undefined } },
    get(name) {
      if (name === 'settings') return settings
      return undefined
    },
    on() { return () => {} },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer'])
      callback({ webServer, effect(factory) { return factory() } })
    },
    effect(factory) {
      lifecycleCleanup = factory()
      return lifecycleCleanup
    },
  }
  const manager = installLiveModelDiscovery(ctx, {
    cacheFile,
    fsOps: mem.ops,
    fetchImpl: async (url) => {
      calls.push(String(url))
      return new Response(JSON.stringify({ data: [{ id: 'glm-live' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  const invoke = async ({ remoteAddress, host }) => {
    const state = { status: 0, body: '' }
    await route.handler({
      method: 'GET',
      url: '/_dsh/vision-router/live-models?refresh=1',
      headers: { host },
      socket: { remoteAddress },
    }, {
      writeHead(status) { state.status = status },
      setHeader() {},
      end(body = '') { state.body += String(body ?? '') },
    })
    return state
  }
  try {
    await manager.ready()
    const remote = await invoke({ remoteAddress: '192.168.1.20', host: 'router.example.com' })
    assert.equal(remote.status, 200)
    assert.equal(calls.length, 0, 'remote refresh=1 must remain a passive snapshot read')

    const local = await invoke({ remoteAddress: '127.0.0.1', host: 'localhost:3000' })
    assert.equal(local.status, 200)
    await waitForSettled(manager)
    assert.deepEqual(calls, ['https://zai.example/v1/models'])
  } finally {
    lifecycleCleanup?.()
    await manager.dispose()
  }
})

test('credential rotation invalidates live evidence through current and legacy Host events without hashing the key', async () => {
  const dshHome = await mkdtemp(path.join(os.tmpdir(), 'vision-router-credential-events-'))
  let apiKey = ['rotation', 'alpha'].join('-')
  let lifecycleCleanup
  const listeners = new Map()
  const calls = []
  const blocked = []
  const settings = {
    get(namespace) {
      if (namespace === 'llm-pi-ai') {
        return {
          providers: {
            zai: {
              baseURL: 'https://example.test/v1',
              api: 'openai-completions',
              apiKeyEnv: 'ZAI_API_KEY',
            },
          },
        }
      }
      if (namespace === 'vision-router') {
        return { providers: [{ provider: 'zai', model: 'glm-live', fallbacks: [] }] }
      }
      return undefined
    },
  }
  const ctx = {
    llm: { registration() { return undefined } },
    get(name) {
      if (name === 'settings') return settings
      if (name === 'credentials') {
        return { async resolve() { return { value: apiKey, source: 'memory' } } }
      }
      return undefined
    },
    on(event, handler) {
      listeners.set(event, handler)
      return () => listeners.delete(event)
    },
    inject() {},
    effect(factory) {
      lifecycleCleanup = factory()
      return lifecycleCleanup
    },
  }
  const manager = installLiveModelDiscovery(ctx, {
    dshHome,
    fetchImpl: async (_url, options) => {
      const call = { authorization: options?.headers?.authorization }
      calls.push(call)
      if (calls.length > 1) {
        await new Promise((resolve) => blocked.push(resolve))
      }
      return new Response(JSON.stringify({ data: [{ id: 'glm-live' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  const waitFor = async (predicate, timeoutMs = 1500) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (predicate()) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('timed out waiting for credential invalidation')
  }

  try {
    await manager.ready()
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.equal(manager.hasModel('zai', 'glm-live'), true)
    assert.deepEqual(calls, [{ authorization: 'Bearer rotation-alpha' }])
    assert.equal(listeners.has('credentials/reference-updated'), true)
    assert.equal(listeners.has('credentials/updated'), true)

    const versionBefore = (await manager.snapshot()).version
    apiKey = ['rotation', 'beta'].join('-')
    listeners.get('credentials/reference-updated')('ZAI_API_KEY')
    assert.equal(manager.hasModel('zai', 'glm-live'), false, 'current Host event must revoke evidence synchronously')
    listeners.get('credentials/updated')('ZAI_API_KEY')
    await Promise.resolve()
    await waitFor(() => calls.length === 2 && blocked.length === 1)
    assert.equal((await manager.snapshot()).version, versionBefore + 1)
    assert.equal(manager.hasModel('zai', 'glm-live'), false)
    assert.equal(calls[1].authorization, 'Bearer rotation-beta')
    blocked.shift()()
    await waitForSettled(manager)
    assert.equal(manager.hasModel('zai', 'glm-live'), true)
    assert.equal(calls.length, 2, 'current+legacy aliases in one turn must coalesce to one refresh')

    apiKey = ['rotation', 'gamma'].join('-')
    listeners.get('credentials/updated')('ZAI_API_KEY')
    await Promise.resolve()
    await waitFor(() => calls.length === 3 && blocked.length === 1)
    assert.equal(manager.hasModel('zai', 'glm-live'), false)
    assert.equal(calls[2].authorization, 'Bearer rotation-gamma')
    blocked.shift()()
    await waitForSettled(manager)
    assert.equal(manager.hasModel('zai', 'glm-live'), true)
  } finally {
    lifecycleCleanup?.()
    await manager.dispose()
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('cache from a different route fingerprint is hidden and never authorizes the new route', async () => {
  const dshHome = await mkdtemp(path.join(os.tmpdir(), 'vision-router-route-fingerprint-'))
  try {
    const first = createLiveModelDiscoveryManager(
      fakeDiscoveryContext({ baseURL: 'https://first.example/v1' }),
      {
        dshHome,
        fetchImpl: async () => new Response(
          JSON.stringify({ data: [{ id: 'only-first-route' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      },
    )
    await first.ready()
    first.queueConfigured()
    await waitForProvider(first, 'zai')
    assert.equal(first.hasModel('zai', 'only-first-route'), true)
    await first.dispose()

    const second = createLiveModelDiscoveryManager(
      fakeDiscoveryContext({ baseURL: 'https://second.example/v1' }),
      {
        dshHome,
        fetchImpl: async () => { throw new Error('second route offline') },
      },
    )
    await second.ready()
    assert.equal((await second.snapshot()).providers[0].stale, true)
    assert.equal(second.hasModel('zai', 'only-first-route'), false)

    second.queueConfigured()
    const settled = await waitForSettled(second)
    assert.equal(settled.providers.some((entry) => entry.provider === 'zai'), false)
    assert.equal(second.hasModel('zai', 'only-first-route'), false)
    await second.dispose()
  } finally {
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('client prelude wraps only Vision Router and appends live-only models without inventing image metadata', async () => {
  let captured
  const loader = {
    load(spec) {
      captured = spec
    },
  }
  const liveSnapshot = {
    ok: true,
    version: 1,
    refreshing: false,
    providers: [{
      provider: 'zai',
      discoveredAt: Date.now(),
      stale: false,
      models: [
        { id: 'glm-base', name: 'duplicate base' },
        { id: 'glm-4v-flash', name: 'GLM-4V-Flash' },
      ],
    }],
  }
  const sandbox = {
    window: {},
    fetch: async () => new Response(JSON.stringify(liveSnapshot), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  }
  vm.runInNewContext(LIVE_MODEL_CLIENT_PRELUDE, sandbox)
  assert.equal(sandbox.window.__ModuleLoader__, undefined)
  sandbox.window.__ModuleLoader__ = loader
  assert.equal(typeof sandbox.window.__ModuleLoader__.load, 'function')

  sandbox.window.__ModuleLoader__.load({
    id: 'dsh-vision-router',
    factory() {
      return {
        async apply(ctx) {
          await new Promise((resolve) => setTimeout(resolve, 0))
          return ctx.get('connection').api.llm.models({})
        },
      }
    },
  })
  const exported = captured.factory(() => {})
  const baseCatalog = {
    result: {
      ok: true,
      value: {
        groups: [{
          id: 'zai',
          name: 'Z.AI',
          models: [{ id: 'glm-base', name: 'GLM Base' }],
        }],
        failures: [],
      },
    },
  }
  const ctx = {
    remote: { $on() { return () => {} } },
    get(name) {
      if (name !== 'connection') return undefined
      return {
        api: {
          llm: {
            async models() { return baseCatalog },
          },
        },
      }
    },
    effect(factory) {
      this.dispose = factory()
    },
  }
  const merged = await exported.apply(ctx)
  const models = merged.result.value.groups[0].models
  assert.deepEqual(models.map((model) => model.id), ['glm-base', 'glm-4v-flash'])
  const liveOnly = models[1]
  assert.equal(liveOnly.visionRouterLiveDiscovered, true)
  assert.equal(Object.prototype.hasOwnProperty.call(liveOnly, 'inputModalities'), false)
  if (typeof ctx.dispose === 'function') ctx.dispose()
})

test('index prelude injection is idempotent and runs after head boot scripts but before body shell', () => {
  const html = '<html><head><script src="/shell.js"></script></head><body></body></html>'
  const once = injectLiveModelClientPrelude(html)
  const twice = injectLiveModelClientPrelude(once)
  assert.equal(once, twice)
  assert.match(once, /data-vision-router-live-models/)
  assert.ok(once.indexOf('data-vision-router-live-models') > once.indexOf('/shell.js'))
  assert.ok(once.indexOf('data-vision-router-live-models') < once.indexOf('</head>'))
})

test('authoritative provider config prunes removed cached providers and rewrites the cache', async () => {
  const cacheFile = '/virtual/live-models.json'
  const cachedProviders = [
    { provider: 'keep', fingerprint: 'keep-route', discoveredAt: 9_000, models: [{ id: 'keep-model' }] },
    { provider: 'removed', fingerprint: 'removed-route', discoveredAt: 9_000, models: [{ id: 'removed-model' }] },
  ]
  const mem = memoryCacheFs({
    [cacheFile]: JSON.stringify({ version: LIVE_MODEL_CACHE_VERSION, providers: cachedProviders }),
  })
  const { ctx } = mutableDiscoveryContext({
    keep: { baseURL: 'https://keep.example/v1', api: 'openai-completions' },
  })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => { throw new Error('not needed') },
  })

  await manager.ready()
  const snapshot = await manager.snapshot({ schedule: false })
  assert.deepEqual(snapshot.providers.map((entry) => entry.provider), ['keep'])
  assert.equal(manager.hasModel('removed', 'removed-model'), false)
  await manager.dispose()
  const disk = JSON.parse(mem.files.get(cacheFile))
  assert.deepEqual(disk.providers.map((entry) => entry.provider), ['keep'])
})

test('temporarily unavailable settings never turn an empty read into provider cache deletion', async () => {
  const cacheFile = '/virtual/live-models-unavailable.json'
  const mem = memoryCacheFs({
    [cacheFile]: JSON.stringify({
      version: LIVE_MODEL_CACHE_VERSION,
      providers: [{ provider: 'cached', fingerprint: 'cached-route', discoveredAt: 9_000, models: [{ id: 'cached-model' }] }],
    }),
  })
  const { ctx, state } = mutableDiscoveryContext({})
  state.settingsAvailable = false
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => { throw new Error('not needed') },
  })

  await manager.ready()
  assert.deepEqual((await manager.snapshot({ schedule: false })).providers.map((entry) => entry.provider), ['cached'])
  manager.queueConfigured()
  assert.deepEqual((await manager.snapshot({ schedule: false })).providers.map((entry) => entry.provider), ['cached'])
  await manager.dispose()
})

test('removed provider cannot be resurrected by a late inflight discovery completion', async () => {
  const cacheFile = '/virtual/live-models-inflight.json'
  const mem = memoryCacheFs()
  const { ctx, state } = mutableDiscoveryContext({
    zai: { baseURL: 'https://zai.example/v1', api: 'openai-completions' },
  })
  let release
  let started
  const startedPromise = new Promise((resolve) => { started = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => {
      started()
      await new Promise((resolve) => { release = resolve })
      return new Response(JSON.stringify({ data: [{ id: 'late-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await startedPromise
  state.providers = {}
  manager.queueConfigured()
  release()
  const settled = await waitForSettled(manager)
  assert.equal(settled.providers.some((entry) => entry.provider === 'zai'), false)
  assert.equal(manager.hasModel('zai', 'late-model'), false)
  await manager.dispose()
})

test('removing a provider clears queued/backoff lifecycle state so a later re-add probes immediately', async () => {
  const cacheFile = '/virtual/live-models-readd.json'
  const mem = memoryCacheFs()
  const { ctx, state } = mutableDiscoveryContext({
    zai: { baseURL: 'https://zai.example/v1', api: 'openai-completions' },
  })
  let calls = 0
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return new Response('offline', { status: 503 })
      return new Response(JSON.stringify({ data: [{ id: 'readded-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await waitForSettled(manager)
  assert.equal(calls, 1)

  state.providers = {}
  manager.queueConfigured()
  state.providers = {
    zai: { baseURL: 'https://zai.example/v1', api: 'openai-completions' },
  }
  manager.queueConfigured()
  const live = await waitForProvider(manager, 'zai')
  assert.equal(live.models.some((model) => model.id === 'readded-model'), true)
  assert.equal(calls, 2, 're-added provider must not inherit the removed provider backoff window')
  await manager.dispose()
})

test('same-name provider transport changes fence old inflight results even without an invalidation event', async () => {
  const cacheFile = '/virtual/live-models-route-change.json'
  const mem = memoryCacheFs()
  const { ctx, state } = mutableDiscoveryContext({
    zai: { baseURL: 'https://old.example/v1', api: 'openai-completions' },
  })
  const calls = []
  let releaseOld
  let oldStarted
  const oldStartedPromise = new Promise((resolve) => { oldStarted = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async (url) => {
      calls.push(String(url))
      if (calls.length === 1) {
        oldStarted()
        await new Promise((resolve) => { releaseOld = resolve })
        return new Response(JSON.stringify({ data: [{ id: 'old-route-model' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: [{ id: 'new-route-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await oldStartedPromise
  state.providers = {
    zai: { baseURL: 'https://new.example/v1', api: 'openai-completions' },
  }
  manager.queueConfigured()
  releaseOld()
  const live = await waitForProvider(manager, 'zai')
  assert.deepEqual(calls, [
    'https://old.example/v1/models',
    'https://new.example/v1/models',
  ])
  assert.deepEqual(live.models.map((model) => model.id), ['new-route-model'])
  assert.equal(manager.hasModel('zai', 'old-route-model'), false)
  await manager.dispose()
})

test('provider removal drops queued discovery before a concurrency slot can start it', async () => {
  const cacheFile = '/virtual/live-models-queued-removal.json'
  const mem = memoryCacheFs()
  const { ctx, state } = mutableDiscoveryContext({
    first: { baseURL: 'https://first.example/v1', api: 'openai-completions' },
    removed: { baseURL: 'https://removed.example/v1', api: 'openai-completions' },
  })
  const calls = []
  let releaseFirst
  let firstStarted
  const firstStartedPromise = new Promise((resolve) => { firstStarted = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    concurrency: 1,
    now: () => 10_000,
    fetchImpl: async (url) => {
      calls.push(String(url))
      firstStarted()
      await new Promise((resolve) => { releaseFirst = resolve })
      return new Response(JSON.stringify({ data: [{ id: 'first-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await firstStartedPromise
  state.providers = {
    first: { baseURL: 'https://first.example/v1', api: 'openai-completions' },
  }
  manager.queueConfigured()
  releaseFirst()
  await waitForSettled(manager)
  assert.deepEqual(calls, ['https://first.example/v1/models'])
  assert.equal((await manager.snapshot()).providers.some((entry) => entry.provider === 'removed'), false)
  await manager.dispose()
})

test('remove then re-add of the same provider creates a new lifecycle generation', async () => {
  const cacheFile = '/virtual/live-models-reincarnation.json'
  const mem = memoryCacheFs()
  const config = { baseURL: 'https://same.example/v1', api: 'openai-completions' }
  const { ctx, state } = mutableDiscoveryContext({ zai: config })
  let calls = 0
  let releaseOld
  let oldStarted
  const oldStartedPromise = new Promise((resolve) => { oldStarted = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) {
        oldStarted()
        await new Promise((resolve) => { releaseOld = resolve })
        return new Response(JSON.stringify({ data: [{ id: 'old-lifecycle-model' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: [{ id: 'new-lifecycle-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await oldStartedPromise
  state.providers = {}
  manager.queueConfigured()
  state.providers = { zai: config }
  manager.queueConfigured()
  releaseOld()
  const live = await waitForProvider(manager, 'zai')
  assert.equal(calls, 2)
  assert.deepEqual(live.models.map((model) => model.id), ['new-lifecycle-model'])
  assert.equal(manager.hasModel('zai', 'old-lifecycle-model'), false)
  await manager.dispose()
})

test('dispose fences a late fetch that ignores AbortSignal and never persists its result', async () => {
  const cacheFile = '/virtual/live-models-dispose.json'
  const mem = memoryCacheFs()
  const { ctx } = mutableDiscoveryContext({
    zai: { baseURL: 'https://zai.example/v1', api: 'openai-completions' },
  })
  let release
  let started
  const startedPromise = new Promise((resolve) => { started = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => {
      started()
      await new Promise((resolve) => { release = resolve })
      return new Response(JSON.stringify({ data: [{ id: 'too-late' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })

  await manager.ready()
  manager.queueConfigured()
  await startedPromise
  const disposing = manager.dispose()
  release()
  await disposing
  assert.equal((await manager.snapshot({ schedule: false })).providers.some((entry) => entry.provider === 'zai'), false)
  assert.equal([...mem.files.values()].some((body) => String(body).includes('too-late')), false)
})


test('live model discovery lifecycle cleanup awaits an in-flight provider refresh', async () => {
  const mem = memoryCacheFs()
  const base = fakeDiscoveryContext()
  let lifecycleCleanup
  let releaseFetch
  let markStarted
  const started = new Promise((resolve) => { markStarted = resolve })
  const gate = new Promise((resolve) => { releaseFetch = resolve })
  const ctx = {
    ...base,
    on() { return () => {} },
    inject() {},
    effect(factory) {
      lifecycleCleanup = factory()
      return lifecycleCleanup
    },
  }
  const manager = installLiveModelDiscovery(ctx, {
    cacheFile: '/virtual/live-models.json',
    fsOps: mem.ops,
    fetchImpl: async () => {
      markStarted()
      await gate
      return new Response(JSON.stringify({ data: [{ id: 'glm-live' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  await manager.ready()
  manager.queueConfigured()
  await started
  const cleanup = lifecycleCleanup()
  assert.equal(typeof cleanup?.then, 'function', 'Cordis async disposer must return the manager shutdown promise')
  let settled = false
  cleanup.then(() => { settled = true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(settled, false, 'cleanup must wait for the aborted/in-flight refresh to settle')
  releaseFetch()
  await cleanup
})

test('live model discovery tears down admitted resources when webServer injection fails', async () => {
  const mem = memoryCacheFs()
  let cleanup
  let listenerDisposals = 0
  const ctx = {
    ...fakeDiscoveryContext(),
    on() {
      return () => { listenerDisposals += 1 }
    },
    effect(factory) {
      cleanup = factory()
      return cleanup
    },
    inject() {
      throw new Error('inactive fiber')
    },
  }

  assert.throws(
    () => installLiveModelDiscovery(ctx, {
      cacheFile: '/virtual/inject-failure.json',
      fsOps: mem.ops,
    }),
    /inactive fiber/,
  )
  while (listenerDisposals < 4) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(listenerDisposals, 4)
  assert.equal(typeof cleanup, 'function')
  await cleanup()
})

test('client live-model context cache does not retain a wrapper rejected by lifecycle ownership', () => {
  let captured
  const loader = { load(spec) { captured = spec } }
  const sandbox = {
    window: { __ModuleLoader__: loader },
    fetch: async () => new Response('{}', { status: 500 }),
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  }
  vm.runInNewContext(LIVE_MODEL_CLIENT_PRELUDE, sandbox)
  sandbox.window.__ModuleLoader__.load({
    id: 'dsh-vision-router',
    factory() {
      return { apply(ctx) { return ctx } }
    },
  })
  const exported = captured.factory(() => {})
  const ctx = {
    get() { return undefined },
    effect() { throw new Error('inactive fiber') },
  }
  const first = exported.apply(ctx)
  ctx.effect = (factory) => { ctx.dispose = factory() }
  const second = exported.apply(ctx)

  assert.notEqual(second, first, 'the second generation must receive a fresh live-client wrapper')
  ctx.dispose?.()
})

test('client live-model cache is one-shot when the Host has no lifecycle surface', () => {
  let captured
  const loader = { load(spec) { captured = spec } }
  const sandbox = {
    window: { __ModuleLoader__: loader },
    fetch: async () => new Response('{}', { status: 500 }),
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  }
  vm.runInNewContext(LIVE_MODEL_CLIENT_PRELUDE, sandbox)
  sandbox.window.__ModuleLoader__.load({
    id: 'dsh-vision-router',
    factory() { return { apply(ctx) { return ctx } } },
  })
  const exported = captured.factory(() => {})
  const ctx = { get() { return undefined } }
  assert.notEqual(exported.apply(ctx), exported.apply(ctx))
})

// ── Host profile-configuration source (real DSH keeps providers there) ──────

function configEditorContext(rows, { settingsProviders } = {}) {
  return {
    llm: { registration() { return undefined } },
    get(name) {
      if (name === 'settings') {
        return settingsProviders === undefined
          ? undefined
          : { get: (namespace) => (namespace === 'llm-pi-ai' ? { providers: settingsProviders } : undefined) }
      }
      if (name === 'configEditor') {
        return typeof rows === 'function' ? { configuration: rows } : { configuration: () => rows }
      }
      return undefined
    },
  }
}

test('provider profiles fall back to the Host config editor when the settings section carries none', () => {
  const ctx = configEditorContext([
    {
      entry: { options: { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai' } },
      inherited: { providers: { mock: { baseURL: 'http://127.0.0.1:19500/v1', api: 'openai-completions' } } },
      override: { providers: { second: { baseURL: 'https://second.example/v1', api: 'openai-completions' } } },
    },
  ])
  const providers = configuredProviderTransports(ctx).map((transport) => transport.provider).sort()
  assert.deepEqual(providers, ['mock', 'second'])
  assert.equal(providerTransportFor(ctx, 'mock').baseURL, 'http://127.0.0.1:19500/v1')
  assert.equal(providerTransportFor(ctx, 'second').baseURL, 'https://second.example/v1')
})

test('an override in the config editor wins over the inherited profile value', () => {
  const ctx = configEditorContext([
    {
      entry: { options: { id: 'llm-pi-ai' } },
      inherited: { providers: { mock: { baseURL: 'http://inherited.example/v1' } } },
      override: { providers: { mock: { baseURL: 'http://override.example/v1' } } },
    },
  ])
  assert.equal(providerTransportFor(ctx, 'mock').baseURL, 'http://override.example/v1')
})

test('the settings section stays authoritative when it lists providers', () => {
  const ctx = configEditorContext(
    [{ entry: { options: { id: 'llm-pi-ai' } }, inherited: {}, override: { providers: { fromEditor: { baseURL: 'https://editor.example/v1' } } } }],
    { settingsProviders: { fromSettings: { baseURL: 'https://settings.example/v1' } } },
  )
  assert.deepEqual(configuredProviderTransports(ctx).map((transport) => transport.provider), ['fromSettings'])
})

test('an existing config-editor row with no providers is authoritative and prunes the cache', async () => {
  const cacheFile = '/virtual/live-models-prune-editor.json'
  const mem = memoryCacheFs({
    [cacheFile]: JSON.stringify({
      version: LIVE_MODEL_CACHE_VERSION,
      providers: [{ provider: 'gone', fingerprint: 'gone-route', discoveredAt: 9_000, models: [{ id: 'gone-model' }] }],
    }),
  })
  const ctx = configEditorContext([
    { entry: { options: { id: 'llm-pi-ai' } }, inherited: {}, override: {} },
  ])
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => { throw new Error('not needed') },
  })
  await manager.ready()
  assert.deepEqual((await manager.snapshot({ schedule: false })).providers, [])
  await manager.dispose()
  assert.deepEqual(JSON.parse(mem.files.get(cacheFile)).providers, [])
})

test('a missing config-editor row is not authoritative and never deletes evidence', async () => {
  const cacheFile = '/virtual/live-models-missing-row.json'
  const mem = memoryCacheFs({
    [cacheFile]: JSON.stringify({
      version: LIVE_MODEL_CACHE_VERSION,
      providers: [{ provider: 'keep', fingerprint: 'keep-route', discoveredAt: 9_000, models: [{ id: 'keep-model' }] }],
    }),
  })
  const ctx = configEditorContext([
    { entry: { options: { id: 'something-else' } }, inherited: {}, override: {} },
  ])
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile,
    fsOps: mem.ops,
    now: () => 10_000,
    fetchImpl: async () => { throw new Error('not needed') },
  })
  await manager.ready()
  assert.deepEqual((await manager.snapshot({ schedule: false })).providers.map((entry) => entry.provider), ['keep'])
  await manager.dispose()
})

test('a throwing config editor never breaks the discovery path', () => {
  const ctx = configEditorContext(() => { throw new Error('editor unavailable') })
  assert.deepEqual(configuredProviderTransports(ctx), [])
})


test('profile transport enumeration reads the editor once and independent reads stay fresh (#893)', () => {
  let reads = 0
  let baseURL = 'https://first.example/v1'
  const ctx = configEditorContext(() => {
    reads += 1
    return [{
      entry: { options: { id: 'llm-pi-ai' } },
      inherited: { providers: {
        first: { baseURL },
        second: { baseURL: 'https://second.example/v1' },
        third: { baseURL: 'https://third.example/v1' },
      } },
    }]
  })
  assert.equal(configuredProviderTransports(ctx).length, 3)
  assert.equal(reads, 1)
  baseURL = 'https://updated.example/v1'
  assert.equal(providerTransportFor(ctx, 'first').baseURL, baseURL)
  assert.equal(reads, 2, 'no TTL or cross-call stale transport')
})

test('discovery shares one synchronous profile read, but deferred dispatch reads again (#893)', async () => {
  let reads = 0
  let thirdURL = 'https://third.example/v1'
  const ctx = configEditorContext(() => {
    reads += 1
    return [{
      entry: { options: { id: 'llm-pi-ai' } },
      inherited: { providers: {
        first: { baseURL: 'https://first.example/v1' },
        second: { baseURL: 'https://second.example/v1' },
        third: { baseURL: thirdURL },
      } },
    }]
  })
  const mem = memoryCacheFs()
  const calls = []
  let release
  const firstGate = new Promise(resolve => { release = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-batch-893.json',
    fsOps: mem.ops,
    concurrency: 2,
    fetchImpl: async url => {
      calls.push(String(url))
      await firstGate
      return new Response(JSON.stringify({ data: [{ id: 'model' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    assert.equal(reads, 1)
    manager.queueConfigured()
    assert.equal(reads, 2, 'reconciliation and immediately dispatched plans share one read')
    // The third plan cannot start until a concurrency slot opens.
    // Changing the configuration before that async boundary must not reuse
    // the initial snapshot, even if no Host invalidation event is forwarded.
    const beforeDeferred = reads
    thirdURL = 'https://updated.example/v1'
    release()
    await waitForSettled(manager)
    assert.equal(reads, beforeDeferred + 1, 'a deferred dispatch reads fresh profiles')
    assert.equal(calls.length, 3)
    assert.ok(calls.includes('https://updated.example/v1/models'))
    assert.ok(!calls.includes('https://third.example/v1/models'))
  } finally {
    release()
    await manager.dispose()
  }
})


test('Host event bursts revoke evidence synchronously but share one deferred configuration refresh (#893)', async () => {
  let reads = 0
  let baseURL = 'https://old.example/v1'
  let key = 'old-key'
  const ctx = configEditorContext(() => {
    reads++
    return [{ entry: { options: { id: 'llm-pi-ai' } }, inherited: { providers: {
      zai: { baseURL, apiKeyEnv: 'TEST_KEY' },
    } } }]
  })
  const get = ctx.get
  ctx.get = name => name === 'credentials' ? { async resolve() { return { value: key } } } : get(name)
  const listeners = new Map()
  let cleanup
  ctx.on = (event, handler) => { listeners.set(event, handler); return () => listeners.delete(event) }
  ctx.effect = factory => { cleanup = factory(); return cleanup }
  ctx.inject = () => {}
  const mem = memoryCacheFs()
  const calls = []
  const manager = installLiveModelDiscovery(ctx, {
    cacheFile: '/virtual/live-models-burst.json',
    fsOps: mem.ops,
    fetchImpl: async (url, options) => {
      calls.push([String(url), options.headers.authorization])
      return new Response(JSON.stringify({ data: [{ id: 'model' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.equal(manager.hasModel('zai', 'model'), true)
    const before = reads
    baseURL = 'https://intermediate.example/v1'
    listeners.get('llm/adapters-updated')()
    assert.equal(manager.hasModel('zai', 'model'), false)
    for (let i = 0; i < 50; i++) {
      listeners.get('llm/adapters-updated')()
      listeners.get('settings/document-updated')()
      manager.queueConfigured()
    }
    await Promise.resolve()
    baseURL = 'https://new.example/v1'
    key = 'new-key'
    listeners.get('credentials/reference-updated')('TEST_KEY')
    listeners.get('credentials/updated')('TEST_KEY')
    assert.equal(reads, before, 'event burst does not rescan configuration synchronously')
    assert.equal((await manager.snapshot()).refreshing, true)
    assert.equal(manager.hasModel('zai', 'model'), false)
    await waitForSettled(manager)
    assert.equal(reads, before + 1)
    assert.deepEqual(calls, [['https://old.example/v1/models', 'Bearer old-key'], ['https://new.example/v1/models', 'Bearer new-key']])
    assert.equal(manager.hasModel('zai', 'model'), true)
    listeners.get('llm/adapters-updated')()
    const beforeDispose = reads
    await cleanup()
    await new Promise(resolve => setTimeout(resolve, 40))
    assert.equal(reads, beforeDispose, 'disposed generation must not refresh')
  } finally {
    await cleanup?.()
    await manager.dispose()
  }
})

test('deferred invalidation never admits an old in-flight completion (#893)', async () => {
  let baseURL = 'https://old.example/v1'
  const ctx = configEditorContext(() => [{ entry: { options: { id: 'llm-pi-ai' } },
    inherited: { providers: { zai: { baseURL } } } }])
  const mem = memoryCacheFs()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const calls = []
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-burst-inflight.json', fsOps: mem.ops,
    fetchImpl: async url => {
      calls.push(String(url))
      if (calls.length === 1) await gate
      return new Response(JSON.stringify({ data: [{ id: calls.length === 1 ? 'old' : 'new' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    manager.queueConfigured()
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(calls.length, 1)
    baseURL = 'https://new.example/v1'
    manager.invalidate({ defer: true })
    release()
    await waitForSettled(manager)
    assert.deepEqual(calls, ['https://old.example/v1/models', 'https://new.example/v1/models'])
    assert.equal(manager.hasModel('zai', 'old'), false)
    assert.equal(manager.hasModel('zai', 'new'), true)
  } finally {
    release()
    await manager.dispose()
  }
})


test('automatic startup discovery probes only configured vision routes until full directory demand (#893)', async () => {
  const calls = []
  let visionConfig = { provider: 'vision-http', providers: [{ provider: 'vision-http', model: 'vision' }] }
  const ctx = configEditorContext([
    { entry: { options: { id: 'llm-pi-ai' } }, inherited: { providers: {
      text: { baseURL: 'https://text.example/v1' },
      vision: { baseURL: 'https://vision.example/v1' },
      extra: { baseURL: 'https://extra.example/v1' },
    } } },
  ])
  const get = ctx.get
  ctx.get = name => name === 'settings' ? { get: ns => ns === 'vision-router' ? visionConfig : undefined } : get(name)
  const mem = memoryCacheFs()
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-demand.json', fsOps: mem.ops,
    fetchImpl: async url => {
      calls.push(String(url))
      return new Response(JSON.stringify({ data: [{ id: 'model' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    manager.queueConfigured({ automatic: true })
    await waitForSettled(manager)
    assert.deepEqual(calls, [], 'vision-http does not require probing unrelated pi providers')
    visionConfig = { provider: 'vision', model: 'model' }
    manager.invalidate({ defer: true, automatic: true })
    await waitForSettled(manager)
    assert.deepEqual(calls, ['https://vision.example/v1/models'], 'legacy configured backend is prioritized')
    assert.equal(manager.hasModel('vision', 'model'), true)
    await manager.snapshot({ schedule: true })
    await waitForSettled(manager)
    assert.deepEqual(new Set(calls), new Set(['https://vision.example/v1/models', 'https://text.example/v1/models', 'https://extra.example/v1/models']))
    assert.equal(calls.length, 3, 'explicit directory demand does not re-probe a fresh route')
    manager.invalidate({ defer: true, automatic: true })
    assert.equal(manager.hasModel('vision', 'model'), false)
    await waitForSettled(manager)
    assert.equal(calls.length, 6, 'after directory demand, existing refresh behavior is preserved')
  } finally {
    await manager.dispose()
  }
})

test('explicit directory demand arriving during automatic invalidation is not lost (#893)', async () => {
  const ctx = configEditorContext([{ entry: { options: { id: 'llm-pi-ai' } }, inherited: {
    providers: { text: { baseURL: 'https://text.example/v1' } },
  } }])
  const mem = memoryCacheFs()
  const calls = []
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-demand-pending.json', fsOps: mem.ops,
    fetchImpl: async url => {
      calls.push(String(url))
      return new Response(JSON.stringify({ data: [{ id: 'model' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    manager.invalidate({ defer: true, automatic: true })
    await manager.snapshot({ schedule: true })
    await waitForSettled(manager)
    assert.deepEqual(calls, ['https://text.example/v1/models'])
    assert.equal(manager.hasModel('text', 'model'), true)
  } finally {
    await manager.dispose()
  }
})


test('client full settings demand survives passive in-flight, transient 404, and client generation replacement (#893)', async () => {
  let captured
  const requests = []
  const timers = new Map()
  let nextTimer = 0
  let releasePassive
  const passiveGate = new Promise(resolve => { releasePassive = resolve })
  let first = true
  let failFull = true
  const loader = { load(spec) { captured = spec } }
  const sandbox = {
    window: { __ModuleLoader__: loader },
    fetch: async url => {
      requests.push(String(url))
      if (first) {
        first = false
        await passiveGate
        return new Response(JSON.stringify({ ok: true, version: 1, refreshing: false, fullDiscoveryRequested: false, refreshAllowed: true, providers: [] }))
      }
      if (failFull) { failFull = false; return new Response('{}', { status: 404 }) }
      return new Response(JSON.stringify({ ok: true, version: 2, refreshing: false, fullDiscoveryRequested: true, refreshAllowed: true, providers: [] }))
    },
    Response, AbortController,
    setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
    console,
  }
  vm.runInNewContext(LIVE_MODEL_CLIENT_PRELUDE, sandbox)
  loader.load({ id: 'dsh-vision-router', factory() { return { apply(ctx) { return ctx } } } })
  const exported = captured.factory(() => {})
  function makeContext() {
    return {
      get(name) { return name === 'connection' ? { api: { llm: { async models() { return { groups: [], failures: [] } } } } } : undefined },
      remote: { $on() { return () => {} } },
      effect(factory) { this.cleanup = factory() },
    }
  }
  const tick = () => new Promise(resolve => setImmediate(resolve))
  const firstCtx = makeContext()
  const wrapped = exported.apply(firstCtx)
  assert.deepEqual(requests.map(url => url.slice(-1)), ['0'])
  await wrapped.get('connection').api.llm.models({})
  releasePassive()
  await tick()
  assert.deepEqual(requests.map(url => url.slice(-1)), ['0', '1'], 'passive read cannot consume full demand')
  const retry = [...timers.entries()].find(([, timer]) => timer.delay === 400)
  assert.ok(retry, 'transient route failure schedules an owned retry')
  timers.delete(retry[0])
  retry[1].fn()
  await tick()
  assert.deepEqual(requests.map(url => url.slice(-1)), ['0', '1', '1'])
  firstCtx.cleanup()
  const secondCtx = makeContext()
  exported.apply(secondCtx)
  await tick()
  assert.deepEqual(requests.map(url => url.slice(-1)), ['0', '1', '1', '1'], 'same page remembers only the full-catalog intent')
  secondCtx.cleanup()
  assert.equal(timers.size, 0, 'generation disposal owns all retries')
})

function registeredDiscoveryContext(initial, legacy = {}) {
  const state = { profiles: new Map(initial) }
  const keys = new Map([['FIRST_REF', randomUUID()], ['SECOND_REF', randomUUID()]])
  const ctx = {
    llm: {
      listProviders: () => [...state.profiles.keys()].map(id => ({ id, name: id })),
      registration: id => state.profiles.has(id) ? {
        adapter: { config: { profiles: () => state.profiles } },
      } : undefined,
    },
    get(name) {
      if (name === 'settings') return { get: ns => ns === 'llm-pi-ai' ? { providers: legacy } : undefined }
      if (name === 'credentials') return { resolve: async ref => ({ value: keys.get(ref) }) }
      return undefined
    },
  }
  return { state, ctx, keys }
}

test('registered standalone and overriding provider rows own discovery transport and auth', async () => {
  const requests = []
  const listen = async label => {
    const server = createServer((req, res) => {
      requests.push({ label, url: req.url, auth: req.headers.authorization })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: label }] }))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return { server, baseURL: 'http://127.0.0.1:' + server.address().port + '/v1' }
  }
  const first = await listen('first-model')
  const second = await listen('second-model')
  const provider = 'standalone'
  const { ctx, state, keys } = registeredDiscoveryContext([
    [provider, { provider, baseURL: second.baseURL, api: 'openai-completions', apiKeyEnv: 'SECOND_REF' }],
  ], { [provider]: { baseURL: first.baseURL, api: 'openai-completions', apiKeyEnv: 'FIRST_REF' } })
  const mem = memoryCacheFs()
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-effective.json',
    fsOps: mem.ops,
    fetchImpl: globalThis.fetch.bind(globalThis),
  })
  try {
    await manager.ready()
    assert.equal(providerTransportFor(ctx, provider).baseURL, second.baseURL)
    assert.deepEqual(configuredProviderTransports(ctx).map(x => x.provider), [provider])
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.deepEqual(requests, [{ label: 'second-model', url: '/v1/models', auth: 'Bearer ' + keys.get('SECOND_REF') }])
    assert.equal(manager.hasModel(provider, 'second-model'), true)
    state.profiles = new Map([[provider, { provider, baseURL: second.baseURL, api: 'openai-completions', apiKeyEnv: 'FIRST_REF' }]])
    assert.equal(manager.hasModel(provider, 'second-model'), false, 'ref changes revoke live evidence even before notification')
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.equal(requests.length, 2)
    assert.equal(requests[1].auth, 'Bearer ' + keys.get('FIRST_REF'))
    assert.equal(manager.hasModel(provider, 'second-model'), true)
    state.profiles = new Map([[provider, { provider, baseURL: first.baseURL, api: 'openai-completions' }]])
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.deepEqual(requests[2], { label: 'first-model', url: '/v1/models', auth: undefined })
    assert.equal(manager.hasModel(provider, 'second-model'), false)
    assert.equal(manager.hasModel(provider, 'first-model'), true)
  } finally {
    await manager.dispose()
    await Promise.all([first.server, second.server].map(server => new Promise(resolve => {
      server.close(resolve)
      server.closeAllConnections?.()
    })))
  }
})

test('independent registered provider is discoverable without a legacy settings row', async () => {
  const provider = 'independent'
  const { ctx } = registeredDiscoveryContext([[provider, {
    provider, baseURL: 'https://independent.example/v1', api: 'openai-completions',
  }]])
  assert.equal(providerTransportFor(ctx, provider).baseURL, 'https://independent.example/v1')
  assert.deepEqual(configuredProviderTransports(ctx).map(x => x.provider), [provider])
})

test('late discovery completion from a superseded registered route cannot certify evidence before an event', async () => {
  const provider = 'standalone'
  const { ctx, state } = registeredDiscoveryContext([[provider, {
    provider, baseURL: 'https://old.example/v1', api: 'openai-completions',
  }]])
  let started
  const startedPromise = new Promise(resolve => { started = resolve })
  let release
  const gate = new Promise(resolve => { release = resolve })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-effective-race.json',
    fsOps: memoryCacheFs().ops,
    fetchImpl: async url => {
      const old = String(url).includes('old.example')
      if (old) {
        started()
        await gate
      }
      return new Response(JSON.stringify({ data: [{ id: old ? 'old-model' : 'new-model' }] }), { status: 200 })
    },
  })
  try {
    await manager.ready()
    manager.queueConfigured()
    await startedPromise
    state.profiles = new Map([[provider, { provider, baseURL: 'https://new.example/v1', api: 'openai-completions' }]])
    release()
    const old = await waitForSettled(manager)
    assert.equal(old.providers.some(entry => entry.provider === provider), false)
    assert.equal(manager.hasModel(provider, 'old-model'), false)
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.equal(manager.hasModel(provider, 'new-model'), true)
    assert.equal(manager.hasModel(provider, 'old-model'), false)
  } finally {
    release()
    await manager.dispose()
  }
})

test('withdrawn registered provider is not revived by a stale settings row', async () => {
  const provider = 'withdrawn'
  const raw = { baseURL: 'https://stale.example/v1', api: 'openai-completions', apiKeyEnv: 'FIRST_REF' }
  const { ctx, state } = registeredDiscoveryContext([[provider, { provider, ...raw }]], { [provider]: raw })
  const manager = createLiveModelDiscoveryManager(ctx, {
    cacheFile: '/virtual/live-models-withdrawn.json',
    fsOps: memoryCacheFs().ops,
    fetchImpl: async () => new Response(JSON.stringify({ data: [{ id: 'model' }] }), { status: 200 }),
  })
  try {
    await manager.ready()
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.equal(manager.hasModel(provider, 'model'), true)
    state.profiles = new Map()
    assert.equal(providerTransportFor(ctx, provider), undefined)
    assert.equal(manager.hasModel(provider, 'model'), false)
    manager.queueConfigured()
    await waitForSettled(manager)
    assert.deepEqual(configuredProviderTransports(ctx), [])
    assert.deepEqual((await manager.snapshot()).providers, [])
  } finally {
    await manager.dispose()
  }
})
