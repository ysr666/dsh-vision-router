import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import fc from 'fast-check'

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

function noncooperativeCatalog(chunk = SETTINGS_CHUNK) {
  const flights = [], notifications = []
  let captured
  vm.runInNewContext(chunk, {
    window: { __ModuleLoader__: { load(spec) { captured = spec } } },
    AbortController,
    setTimeout() { return 1 }, clearTimeout() {},
    fetch(_url, options) {
      let finish
      const promise = new Promise(resolve => { finish = resolve })
      flights.push({ signal: options.signal, finish(version) {
        finish({ ok: true, async json() { return {
          ok: true, version, refreshing: false,
          providers: [{ provider: 'p', discoveredAt: version, stale: false, models: [{ id: 'm' + version }] }],
        } } })
      } })
      return promise
    },
  })
  const owner = captured.factory().createLiveCatalogOwner({})
  const connection = { api: { llm: {
    models() { return { groups: [{ id: 'p', models: [] }], failures: [] } },
    providers() { return { providers: [{ provider: 'p', active: true }] } },
  } } }
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
  const read = async () => {
    const result = await owner.read(connection)
    await settle()
    return Array.from(result.groups[0].models, m => m.id)
  }
  return {
    flights, notifications, owner, read, settle,
    subscribe(epoch) { return owner.subscribe(() => notifications.push(epoch)) },
  }
}

test('catalog demand generations isolate noncooperative old responses and cleanup', async () => {
  // Check both completion orders, plus late resolutions after final unmount.
  for (const order of [[0, 1], [1, 0]]) {
    const h = noncooperativeCatalog()
    const stopOld = h.subscribe(0)
    await h.read()
    assert.equal(h.flights.length, 1)
    stopOld()
    assert.equal(h.flights[0].signal.aborted, true)
    const stopNew = h.subscribe(1)
    await h.read()
    assert.equal(h.flights.length, 2, 'new demand must not wait for an aborted noncooperative fetch')
    stopOld() // stale unsubscribe must not retire the new demand
    assert.equal(h.flights[1].signal.aborted, false)
    for (const i of order) {
      h.flights[i].finish(i + 1)
      await h.settle()
    }
    assert.deepEqual(h.notifications, [1])
    assert.deepEqual(await h.read(), ['m2'])
    assert.equal(h.flights.length, 3)
    stopNew()
    h.flights[2].finish(3)
    await h.settle()
    assert.deepEqual(h.notifications, [1])
    assert.deepEqual(await h.read(), ['m2'])
    h.owner.dispose()
  }
})

test('synchronous discovery failure cannot strand an in-flight promise', async () => {
  let captured, calls = 0
  vm.runInNewContext(SETTINGS_CHUNK, {
    window: { __ModuleLoader__: { load(spec) { captured = spec } } },
    AbortController, setTimeout() { return 1 }, clearTimeout() {},
    fetch() {
      calls++
      if (calls === 1) throw Error('synchronous transport failure')
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, version: 1, refreshing: false, providers: [] }) })
    },
  })
  const owner = captured.factory().createLiveCatalogOwner({})
  const connection = { api: { llm: { models() { return { groups: [], failures: [] } } } } }
  const stop = owner.subscribe(() => {})
  try {
    await owner.read(connection)
    for (let i = 0; i < 8; i++) await Promise.resolve()
    await owner.read(connection)
    for (let i = 0; i < 8; i++) await Promise.resolve()
    assert.equal(calls, 2)
  } finally { stop(); owner.dispose() }
})

test('property: pinned Host catalog authority never falls through after withdrawal/refusal, and valid RPC envelopes retain models',async()=>{
  await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom('remote-ok','rpc-ok','raw-ok','missing','refused','malformed','throws'),{minLength:1,maxLength:15}),async(actions)=>{
    let current={catalog(){return {ok:true,value:{groups:[]}}}},sessionCalls=0,alternateCalls=0,legacyCalls=0
    const ctx={
      get(name){if(name==='remote.models')return current;if(name==='remote.session')return {modelCatalog(){sessionCalls++;return {groups:[]}}}},
      remote:{models:{catalog(){alternateCalls++;return {groups:[]}}}}
    }
    const owner=createCatalogOwner(ctx)
    const connection={api:{llm:{models(){legacyCalls++;return {groups:[]}}}}}
    try{
      for(let i=0;i<actions.length;i++){
        const action=actions[i],groups=[{id:'p'+i,models:[{id:'m'+i}]}],value={groups,failures:[]}
        if(action==='missing')current=undefined
        else current={catalog(){
          if(action==='remote-ok')return {ok:true,value}
          if(action==='rpc-ok')return {rpcId:'x',result:{ok:true,value}}
          if(action==='raw-ok')return value
          if(action==='refused')return {ok:false,error:{message:'denied'}}
          if(action==='malformed')return {ok:true,value:{wrong:true}}
          throw Error('transport failure')
        }}
        if(action.endsWith('-ok')){
          const result=await owner.read(connection),body=result.result?.value??result
          assert.equal(body.groups[0].id,'p'+i)
          assert.equal(body.groups[0].models[0].id,'m'+i)
        }else await assert.rejects(owner.read(connection),/no longer available|denied|Invalid Host model catalog|transport failure/)
      }
      assert.equal(sessionCalls,0);assert.equal(alternateCalls,0);assert.equal(legacyCalls,0)
    }finally{owner.dispose()}
  }),{numRuns:100,seed:9545})
})


test('same callback can resubscribe without stale cleanup retiring its new demand', async () => {
  const h = noncooperativeCatalog()
  const listener = () => h.notifications.push('live')
  const stopOld = h.owner.subscribe(listener)
  await h.read()
  stopOld()
  const stopNew = h.owner.subscribe(listener)
  try {
    await h.read()
    assert.equal(h.flights.length, 2)
    stopOld()
    stopOld()
    assert.equal(h.flights[1].signal.aborted, false)
    h.flights[0].finish(1)
    h.flights[1].finish(2)
    await h.settle()
    assert.deepEqual(h.notifications, ['live'])
  } finally { stopNew(); h.owner.dispose() }
})
