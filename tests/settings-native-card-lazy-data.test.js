import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'

import { readFileSync } from 'node:fs'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

function reactWithEffects(cardsOpen) {
  let stateIndex = 0
  const effects = []
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useMemo(factory) { return factory() },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    useState(initial) {
      const value = stateIndex++ === 0 ? cardsOpen : initial
      return [value, () => {}]
    },
    useEffect(effect) { effects.push(effect) },
    useRef(initial) { return { current: initial } },
  }
  return { React, effects }
}

function settingsValue() {
  return {
    providers: [{ provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B', fallbacks: [] }],
    freeFallback: true,
    tool: true,
    structuredVisionBootstrap: false,
    guidanceOverrides: [],
    wrappedProviders: [],
    localOllama: {},
    localLmStudio: {},
  }
}

function renderWith(cardsOpen) {
  const { React, effects } = reactWithEffects(cardsOpen)
  let captured
  let component
  let modelCalls = 0
  let capabilityCalls = 0
  const loader = { load(spec) { captured = spec; return spec } }
  const sandbox = {
    window: { __ModuleLoader__: loader, location: { hostname: '127.0.0.1' } },
    document: { documentElement: { lang: 'zh-CN' } },
    navigator: {},
    AbortController,
    fetch(url) {
      if (url === '/_dsh/vision-router/model-capabilities') capabilityCalls += 1
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, candidates: [], jobs: [], capabilities: {}, builtinFallback: [] }) })
    },
    Object,
    Promise,
    Array,
    String,
    Number,
    Map,
    Set,
    WeakMap,
    Reflect,
    Proxy,
    Symbol,
    Math,
    JSON,
    Error,
    TypeError,
    console,
    setTimeout() { return 1 },
    clearTimeout() {},
  }
  vm.runInNewContext(SETTINGS_CHUNK, sandbox)
  component = captured.factory().createSettingsComponent(React, {})
  const scope = {
    subscribe() { return () => {} },
    getSnapshot() { return { status: 'ready', writable: true, value: settingsValue(), user: {} } },
    async set() {},
    async load() {},
  }
  component({
    scope,
    getConnection() {
      return {
        api: {
          llm: {
            models() {
              modelCalls += 1
              return Promise.resolve({ groups: [], failures: [] })
            },
          },
        },
      }
    },
  })
  for (const effect of effects) effect()
  return { modelCalls, capabilityCalls }
}

test('closed Settings cards perform no model-catalog or capability preload', () => {
  assert.deepEqual(renderWith({}), { modelCalls: 0, capabilityCalls: 0 })
})

test('Strategy and Local remain data-cold when expanded', () => {
  assert.deepEqual(renderWith({ strategy: true }), { modelCalls: 0, capabilityCalls: 0 })
  assert.deepEqual(renderWith({ local: true }), { modelCalls: 0, capabilityCalls: 0 })
})

test('General, Advanced, and Diagnostics load model data only after disclosure', () => {
  assert.deepEqual(renderWith({ general: true }), { modelCalls: 1, capabilityCalls: 1 })
  assert.deepEqual(renderWith({ advanced: true }), { modelCalls: 1, capabilityCalls: 1 })
  assert.deepEqual(renderWith({ diagnostics: true }), { modelCalls: 1, capabilityCalls: 1 })
})

function createCatalogOwner(ctx) {
  let captured
  vm.runInNewContext(SETTINGS_CHUNK, { window: { __ModuleLoader__: { load(spec) { captured = spec } } }, setTimeout, clearTimeout })
  return captured.factory().createLiveCatalogOwner(ctx)
}

test('owned Settings uses live Host models Remote without fallback after refusal or withdrawal', async () => {
  let current, fallbackCalls = 0, sessionCalls = 0
  const subscriptions = []
  const ctx = {
    get(name) {
      if (name === 'remote.models') return current
      if (name === 'remote.session') return { modelCatalog() { sessionCalls++; return { ok: true, value: { groups: [], failures: [] } } } }
    },
    remote: { $on(event) { subscriptions.push(event); return () => {} } },
  }
  const make = id => ({ id, catalog() { assert.equal(this.id, id); return { ok: true, value: { groups: [{ id, models: [] }], failures: [] } } } })
  current = make('first')
  const owner = createCatalogOwner(ctx)
  const legacy = { api: { llm: { models() { fallbackCalls++; return { groups: [], failures: [] } } } } }
  try {
    assert.equal((await owner.read()).result.value.groups[0].id, 'first')
    current = make('replacement')
    assert.equal((await owner.read(legacy)).result.value.groups[0].id, 'replacement')
    const stop = owner.subscribeInvalidations(() => {})
    assert.ok(subscriptions.includes('credentials/reference-updated'))
    stop()
    current = { catalog() { return { ok: false, error: { message: 'denied' } } } }
    await assert.rejects(owner.read(legacy), /denied/)
    current = undefined
    await assert.rejects(owner.read(legacy), /no longer available/)
    assert.equal(fallbackCalls, 0)
    assert.equal(sessionCalls, 0)
  } finally { owner.dispose() }
})

test('owned Settings retains the historical Session catalog and legacy facade', async () => {
  const session = { modelCatalog() { assert.equal(this, session); return { ok: true, value: { groups: [], failures: [] } } } }
  const prior = createCatalogOwner({ get(name) { if (name === 'remote.session') return session } })
  try { assert.equal((await prior.read()).result.ok, true) } finally { prior.dispose() }
  const legacy = createCatalogOwner({})
  const llm = { models() { assert.equal(this, llm); return { groups: [], failures: [] } } }
  try { assert.equal((await legacy.read({ api: { llm } })).groups.length, 0) } finally { legacy.dispose() }
})
