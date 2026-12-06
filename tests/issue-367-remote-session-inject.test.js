import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'

import { CLIENT_HOST_COMPAT_PRELUDE } from '../lib/client-host-compat-prelude.js'

function loaderHarness() {
  let registered
  const loader = {
    load(spec) {
      registered = spec
      return spec
    },
  }
  const context = {
    window: { __ModuleLoader__: loader },
    Object,
    Promise,
    Array,
    String,
    Reflect,
    Proxy,
    console,
  }
  vm.runInNewContext(CLIENT_HOST_COMPAT_PRELUDE, context)
  return {
    register(spec) {
      loader.load(spec)
      return registered
    },
  }
}

test('issue #367: alpha Host remote.session is resolved through ctx.get without touching the traceable remote proxy', async () => {
  const catalog = {
    groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-v4' }] }],
    failures: [],
  }
  const hostSession = {
    async modelCatalog() {
      return { ok: true, value: catalog }
    },
  }
  const events = []
  let forbiddenSessionReads = 0
  const remoteTarget = {
    $on(event) {
      events.push(event)
      return () => {}
    },
  }
  const remote = new Proxy(remoteTarget, {
    get(target, property, receiver) {
      if (property === 'session') {
        forbiddenSessionReads += 1
        throw new Error('cannot get property "remote.session" without inject')
      }
      return Reflect.get(target, property, receiver)
    },
  })
  const connection = { isLoopback: false, rpc: { call() {} } }
  const ctx = {
    remote,
    locale: { register() { return () => {} } },
    get(name) {
      if (name === 'remote.session') return hostSession
      if (name === 'connection') return connection
      return undefined
    },
  }

  let result
  const harness = loaderHarness()
  const registered = harness.register({
    id: 'dsh-vision-router',
    factory() {
      return {
        async apply(compatCtx) {
          result = await compatCtx.get('connection').api.llm.models({})
          compatCtx.remote.$on('credentials/updated', () => {})
        },
      }
    },
  })

  await registered.factory(() => ({})).apply(ctx)

  assert.equal(forbiddenSessionReads, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { result: { ok: true, value: catalog } })
  assert.deepEqual(events, ['credentials/reference-updated'])
})

test('issue #367: optional remote.session probe still fails closed on older Hosts', async () => {
  const events = []
  let forbiddenSessionReads = 0
  const remoteTarget = {
    $on(event) {
      events.push(event)
      return () => {}
    },
  }
  const remote = new Proxy(remoteTarget, {
    get(target, property, receiver) {
      if (property === 'session') {
        forbiddenSessionReads += 1
        throw new Error('cannot get property "remote.session" without inject')
      }
      return Reflect.get(target, property, receiver)
    },
  })
  const legacyCatalog = { result: { ok: true, value: { groups: [], failures: [] } } }
  const connection = {
    api: { llm: { async models() { return legacyCatalog } } },
  }
  const ctx = {
    remote,
    locale: { register() { return () => {} } },
    get(name) {
      if (name === 'connection') return connection
      return undefined
    },
  }

  let seenRemote
  let seenConnection
  let result
  const harness = loaderHarness()
  const registered = harness.register({
    id: 'dsh-vision-router',
    factory() {
      return {
        async apply(compatCtx) {
          seenRemote = compatCtx.remote
          seenConnection = compatCtx.get('connection')
          result = await seenConnection.api.llm.models({})
          seenRemote.$on('credentials/updated', () => {})
        },
      }
    },
  })

  await registered.factory(() => ({})).apply(ctx)

  assert.equal(forbiddenSessionReads, 1, 'fallback probe may touch an old Host once, but must swallow the trace error')
  assert.equal(seenRemote, remote)
  assert.equal(seenConnection, connection)
  assert.equal(result, legacyCatalog)
  assert.deepEqual(events, ['credentials/updated'])
})


test('alpha.4: the models catalog namespace is preferred without probing session', async () => {
  const catalog = { groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-v4' }] }], failures: [] }
  const events = []
  const calls = []
  const models = {
    async catalog() {
      assert.equal(this, models)
      calls.push('models/catalog')
      return { ok: true, value: catalog }
    },
  }
  const remote = new Proxy({ $on(event) { events.push(event); return () => {} } }, {
    get(target, property, receiver) {
      if (property === 'models' || property === 'session') {
        calls.push('forbidden:' + property)
        throw new Error('missing inject')
      }
      return Reflect.get(target, property, receiver)
    },
  })
  const ctx = {
    remote,
    get(name) {
      if (name === 'remote.models') return models
      if (name === 'remote.session') calls.push('forbidden:ctx.session')
      if (name === 'connection') return {}
    },
  }
  const harness = loaderHarness()
  const registered = harness.register({
    id: 'dsh-vision-router',
    factory() {
      return {
        async apply(compatCtx) {
          const result = await compatCtx.get('connection').api.llm.models({})
          assert.equal(result.result.ok, true)
          assert.equal(result.result.value, catalog)
          compatCtx.remote.$on('credentials/updated', () => {})
        },
      }
    },
  })
  await registered.factory(() => ({})).apply(ctx)
  assert.deepEqual(calls, ['models/catalog'])
  assert.deepEqual(events, ['credentials/reference-updated'])
})

test('alpha.4: catalog refusal is propagated without legacy retry', async () => {
  let legacyCalls = 0
  const refusal = { ok: false, error: { code: 'forbidden' } }
  const ctx = {
    remote: {
      models: { async catalog() { return refusal } },
      session: { async modelCatalog() { legacyCalls += 1; return {} } },
    },
    get(name) { if (name === 'connection') return {} },
  }
  const harness = loaderHarness()
  const registered = harness.register({
    id: 'dsh-vision-router',
    factory() {
      return { async apply(compatCtx) {
        const result = await compatCtx.get('connection').api.llm.models({})
        assert.equal(result.result, refusal)
      } }
    },
  })
  await registered.factory(() => ({})).apply(ctx)
  assert.equal(legacyCalls, 0)
})


test('catalog reads follow the live service receiver and never retry a withdrawn authority', async () => {
  const calls = []
  function service(id) {
    return {
      id,
      async catalog() {
        assert.equal(this.id, id)
        calls.push(id)
        return { ok: true, value: { groups: [{ id }] } }
      },
    }
  }
  let current = service('first')
  const ctx = {
    remote: {
      models: service('stale-proxy'),
      session: { async modelCatalog() { calls.push('legacy'); return {} } },
    },
    get(name) {
      if (name === 'remote.models') return current
      if (name === 'connection') return {}
    },
  }
  const harness = loaderHarness()
  const registered = harness.register({
    id: 'dsh-vision-router',
    factory() {
      return { async apply(compatCtx) {
        const read = compatCtx.get('connection').api.llm.models
        assert.equal((await read({})).result.value.groups[0].id, 'first')
        current = service('replacement')
        assert.equal((await read({})).result.value.groups[0].id, 'replacement')
        current = undefined
        await assert.rejects(read({}), /no longer available/)
      } }
    },
  })
  await registered.factory(() => ({})).apply(ctx)
  assert.deepEqual(calls, ['first', 'replacement'])
})
