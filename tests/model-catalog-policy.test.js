import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'

import { readFileSync } from 'node:fs'
import fc from 'fast-check'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

function rpc(value) {
  return { rpcId: 'test', result: { ok: true, value } }
}

function group(id, models) {
  return {
    id,
    name: id,
    models: models.map((model) => ({ id: model, name: model })),
  }
}

function active(provider) {
  return {
    provider,
    displayName: provider,
    settingsNs: 'llm-pi-ai',
    settingsPath: ['providers', provider],
    active: true,
  }
}

async function runCatalog({ baseGroups, providerRows, liveProviders, providerDirectoryFails = false }) {
  let captured
  const loader = { load(spec) { captured = spec } }
  const sandbox = {
    window: { __ModuleLoader__: loader, prompt() { return '' } },
    fetch: async () => ({
      ok: true,
      async json() { return { ok: true, version: 1, refreshing: false, providers: liveProviders } },
    }),
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  }
  vm.runInNewContext(SETTINGS_CHUNK, sandbox)
  const owner = captured.factory().createLiveCatalogOwner({})
  const connection = { api: { llm: {
    async models() { return rpc({ groups: structuredClone(baseGroups), failures: [] }) },
    async providers() {
      if (providerDirectoryFails) throw new Error('provider directory offline')
      return rpc({ providers: structuredClone(providerRows) })
    },
  } } }
  let notify
  const updated = new Promise(resolve => { notify = resolve })
  const stop = owner.subscribe(notify)
  try {
    await owner.read(connection)
    await updated
    return await owner.read(connection)
  } finally {
    stop()
    owner.dispose()
  }
}

function valueOf(body) {
  return body.result.value
}

function ids(body, provider) {
  const found = valueOf(body).groups.find((entry) => entry.id === provider)
  return found ? Array.from(found.models, model => model.id) : []
}

test('fresh endpoint /models extends an active provider even when DSH already enumerates it', async () => {
  const body = await runCatalog({
    baseGroups: [group('zai', ['glm-a', 'glm-b', 'glm-c'])],
    providerRows: [active('zai')],
    liveProviders: [{
      provider: 'zai',
      discoveredAt: Date.now(),
      stale: false,
      live: true,
      models: [
        { id: 'glm-a' },
        { id: 'glm-b' },
        { id: 'glm-c' },
        { id: 'glm-live-1' },
        { id: 'glm-live-2' },
      ],
    }],
  })

  assert.deepEqual(ids(body, 'zai'), ['glm-a', 'glm-b', 'glm-c', 'glm-live-1', 'glm-live-2'])
  const zai = valueOf(body).groups.find((entry) => entry.id === 'zai')
  assert.equal(zai.models.find((model) => model.id === 'glm-live-1')?.visionRouterLiveDiscovered, true)
})

test('stale endpoint cache cannot expand an already enumerated DSH model catalog', async () => {
  const body = await runCatalog({
    baseGroups: [group('zai', ['glm-a'])],
    providerRows: [active('zai')],
    liveProviders: [{
      provider: 'zai',
      discoveredAt: Date.now() - 60_000,
      stale: true,
      live: false,
      models: [{ id: 'glm-a' }, { id: 'glm-old-cache-only' }],
    }],
  })

  assert.deepEqual(ids(body, 'zai'), ['glm-a'])
})

test('endpoint /models fills an active provider when DSH has no enumerated models', async () => {
  const body = await runCatalog({
    baseGroups: [group('zai', [])],
    providerRows: [active('zai')],
    liveProviders: [{
      provider: 'zai',
      discoveredAt: Date.now(),
      stale: false,
      live: true,
      models: [{ id: 'glm-live-a' }, { id: 'glm-live-b' }],
    }],
  })

  assert.deepEqual(ids(body, 'zai'), ['glm-live-a', 'glm-live-b'])
  const zai = valueOf(body).groups.find((entry) => entry.id === 'zai')
  assert.equal(zai.models.every((model) => model.visionRouterLiveDiscovered === true), true)
})

test('a stale live-cache provider cannot recreate a provider removed from DSH settings', async () => {
  const body = await runCatalog({
    baseGroups: [group('deepseek-official', ['deepseek-v4-pro'])],
    providerRows: [active('deepseek-official')],
    liveProviders: [{
      provider: 'removed-provider',
      discoveredAt: Date.now() - 60_000,
      stale: true,
      live: false,
      models: [{ id: 'ghost-model' }],
    }],
  })

  assert.equal(valueOf(body).groups.some((entry) => entry.id === 'removed-provider'), false)
})

test('live fallback stays fail-soft when provider directory is unavailable but llm.models still has the provider', async () => {
  const body = await runCatalog({
    baseGroups: [group('zai', [])],
    providerRows: [],
    providerDirectoryFails: true,
    liveProviders: [{
      provider: 'zai',
      discoveredAt: Date.now(),
      stale: true,
      live: false,
      models: [{ id: 'glm-stale-but-configured' }],
    }],
  })

  assert.deepEqual(ids(body, 'zai'), ['glm-stale-but-configured'])
})

test('property: owned catalog only adds fresh authorized model IDs or fills empty known groups', { timeout: 20000 }, async () => {
  const modelIds = fc.uniqueArray(fc.constantFrom('m0', 'm1', 'm2', 'm3', 'm4'), { maxLength: 5 })
  const row = fc.record({
    basePresent: fc.boolean(), active: fc.boolean(), stale: fc.boolean(),
    baseModels: modelIds, liveModels: modelIds,
  })
  await fc.assert(fc.asyncProperty(fc.array(row, { minLength: 1, maxLength: 5 }), fc.boolean(), async (rows, offline) => {
    const baseGroups = [], providerRows = [], liveProviders = []
    rows.forEach((r, i) => {
      const p = 'p' + i
      if (r.basePresent) baseGroups.push(group(p, r.baseModels))
      if (r.active) providerRows.push(active(p))
      liveProviders.push({ provider: p, stale: r.stale, discoveredAt: 1,
        models: r.liveModels.map(id => ({ id })) })
    })
    const body = await runCatalog({ baseGroups, providerRows, liveProviders, providerDirectoryFails: offline })
    const result = valueOf(body).groups
    const expectedProviders = rows.flatMap((r, i) => r.basePresent || (!offline && r.active) ? ['p' + i] : [])
    assert.deepEqual(Array.from(result, g => g.id).sort(), expectedProviders.sort())
    rows.forEach((r, i) => {
      const p = 'p' + i
      const baseline = r.basePresent ? r.baseModels : []
      const authorized = offline ? r.basePresent : r.active
      const canAugment = authorized && (!r.stale || baseline.length === 0)
      const expected = [...new Set([...baseline, ...(canAugment ? r.liveModels : [])])]
      if (!offline && r.active && expected.length === 0) expected.push('__vision_router_manual_model__')
      assert.deepEqual(ids(body, p), expected)
    })
  }), { numRuns: 150, seed: 9421 })
})
