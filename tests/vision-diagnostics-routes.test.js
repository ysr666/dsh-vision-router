import test from 'node:test'
import assert from 'node:assert/strict'
import {
  installVisionDiagnosticsRoutes,
  VISION_MODEL_CAPABILITIES_PATH,
  VISION_TEST_CONNECTION_PATH,
} from '../lib/vision-diagnostics-routes.js'

function responseCapture() {
  const out = { status: undefined, headers: {}, body: undefined }
  return {
    out,
    setHeader(name, value) { out.headers[String(name).toLowerCase()] = value },
    writeHead(status, headers = {}) {
      out.status = status
      for (const [name, value] of Object.entries(headers)) out.headers[String(name).toLowerCase()] = value
    },
    end(body) { out.body = body },
  }
}

function jsonFetchResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(body) },
  }
}

function install(overrides = {}) {
  const routes = new Map()
  const llm = overrides.llm ?? {
    registration() { throw new Error('missing adapter') },
    async resolveModelInfo() { throw new Error('missing model') },
  }
  const webCtx = {
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      },
    },
    effect(factory) { return factory() },
  }
  const ctx = {
    llm,
    inject(dependencies, callback) {
      assert.deepEqual(dependencies, ['webServer'])
      callback(webCtx)
    },
  }

  installVisionDiagnosticsRoutes(ctx, {
    connection: {
      candidatePairs: () => [],
      localBackends: () => [],
      httpBackends: () => [],
      resolveCapability: async () => ({ attemptable: true }),
      httpRoute: 'vision-http',
      ...overrides.connection,
    },
    capabilities: {
      collect: async () => ({}),
      builtinFallback: [],
      ...overrides.capabilities,
    },
    ownership: {
      hostOwnsOfficialDeepSeek: false,
      stealthConfigured: false,
      ...overrides.ownership,
    },
    ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
  })

  return { routes, llm }
}

test('diagnostics owner registers both exact GET-only routes', async () => {
  const { routes } = install()
  assert.deepEqual([...routes.keys()].sort(), [
    VISION_MODEL_CAPABILITIES_PATH,
    VISION_TEST_CONNECTION_PATH,
  ].sort())

  for (const route of routes.values()) {
    assert.equal(route.kind, 'exact')
    const res = responseCapture()
    await route.handler({ method: 'POST' }, res)
    assert.equal(res.out.status, 405)
    assert.equal(res.out.headers.allow, 'GET')
  }
})

test('connection diagnostics probe configured local backends before Host metadata fallback', async () => {
  const fetches = []
  let metadataCalls = 0
  const { routes } = install({
    llm: {
      registration() { return {} },
      async resolveModelInfo() { metadataCalls += 1; return {} },
    },
    connection: {
      candidatePairs: () => [{ provider: 'native', model: 'cloud-model' }],
      localBackends: () => [{
        name: 'local-ollama',
        model: 'qwen-vl',
        baseURL: 'http://127.0.0.1:11434/v1',
      }],
      resolveCapability: async () => ({ attemptable: true }),
    },
    ownership: { hostOwnsOfficialDeepSeek: true, stealthConfigured: true },
    fetchImpl: async (url) => {
      fetches.push(String(url))
      return jsonFetchResponse({ data: [{ id: 'qwen-vl' }] })
    },
  })

  const res = responseCapture()
  await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
  const body = JSON.parse(res.out.body)
  assert.equal(res.out.status, 200)
  assert.deepEqual(fetches, ['http://127.0.0.1:11434/v1/models'])
  assert.equal(metadataCalls, 0)
  assert.equal(body.endpoint, 'http://127.0.0.1:11434/v1')
  assert.equal(body.models, 1)
  assert.deepEqual(body.stealth, {
    configured: true,
    active: false,
    hostOwned: true,
  })
})

test('connection diagnostics fall back to Host model metadata without network traffic', async () => {
  const metadata = []
  const { routes } = install({
    llm: {
      registration(provider) {
        if (provider === 'deepseek-official') throw new Error('official route unavailable')
        return {}
      },
      async resolveModelInfo(provider, model) {
        metadata.push([provider, model])
        return { id: model }
      },
    },
    connection: {
      candidatePairs: () => [{ provider: 'native-vision', model: 'vision-1' }],
      resolveCapability: async () => ({ attemptable: true }),
    },
    ownership: { hostOwnsOfficialDeepSeek: true, stealthConfigured: false },
    fetchImpl: async () => { throw new Error('network must not run') },
  })

  const res = responseCapture()
  await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
  const body = JSON.parse(res.out.body)
  assert.equal(res.out.status, 200)
  assert.deepEqual(metadata, [['native-vision', 'vision-1']])
  assert.match(body.detail, /native-vision\/vision-1 metadata resolved/)
  assert.deepEqual(body.stealth, {
    configured: false,
    active: false,
    reason: 'host-owned-official-unavailable',
    hostOwned: true,
  })
})

test('model capability diagnostics publish the supplied bounded product snapshot', async () => {
  const { routes } = install({
    capabilities: {
      collect: async () => ({
        native: { 'vision-1': { image: true, attemptable: true } },
      }),
      builtinFallback: [{ id: 'ovh/model', model: 'model' }],
    },
  })

  const res = responseCapture()
  await routes.get(VISION_MODEL_CAPABILITIES_PATH).handler({ method: 'GET' }, res)
  assert.equal(res.out.status, 200)
  assert.deepEqual(JSON.parse(res.out.body), {
    capabilities: {
      native: { 'vision-1': { image: true, attemptable: true } },
    },
    builtinFallback: [{ id: 'ovh/model', model: 'model' }],
    anonymousRpmPerModel: 2,
  })
})

test('model capability diagnostics contain collector failures', async () => {
  const { routes } = install({
    capabilities: {
      collect: async () => { throw new Error('catalog unavailable') },
    },
  })

  const res = responseCapture()
  await routes.get(VISION_MODEL_CAPABILITIES_PATH).handler({ method: 'GET' }, res)
  assert.equal(res.out.status, 500)
  assert.deepEqual(JSON.parse(res.out.body), {
    capabilities: {},
    error: 'catalog unavailable',
  })
})

const catalogProbeCases = [
  ['minimal', () => new Response(JSON.stringify({ data: [{ id: 'qwen-vl' }] })), 200],
  ['Ollama', () => new Response(JSON.stringify({ object: 'list', data: [{ id: 'qwen-vl', object: 'model', created: 1775001600, owned_by: 'library' }] })), 200],
  ['LM Studio', () => new Response(JSON.stringify({ object: 'list', data: [{ id: 'qwen-vl', capabilities: ['image'] }, { id: 'other' }] })), 200],
  ['missing', () => new Response(JSON.stringify({ data: [{ id: 'other' }] })), 502],
  ['empty-catalog', () => new Response(JSON.stringify({ data: [] })), 502],
  ['HTML', () => new Response('<html>synthetic-private-body</html>'), 502, true],
  ['empty-body', () => new Response(''), 502, true],
  ['bad-json', () => new Response('{'), 502, true],
  ['error-body', () => new Response(JSON.stringify({ error: { message: 'synthetic-private-body' } })), 502, true],
  ['null-data', () => new Response('{"data":null}'), 502, true],
  ['oversize', () => new Response('x'.repeat(6 * 1024 * 1024)), 502, true],
  ['bad-id', () => new Response('{"data":[{"id":3}]}'), 502, true],
  ['null-entry', () => new Response('{"data":[null,{"id":"qwen-vl"}]}'), 502, true],
  ['empty-id', () => new Response('{"data":[{"id":" "}]}'), 502, true],
  ['HTTP401', () => new Response('{"error":"synthetic-private-body"}', { status: 401 }), 502],
]
for (const [name, reply, status, invalid] of catalogProbeCases) {
  test('connection catalog ' + name, async () => {
    const { routes } = install({
      connection: { localBackends: () => [{ name: 'local-ollama', model: 'qwen-vl', baseURL: 'http://127.0.0.1:11434/v1' }] },
      fetchImpl: async () => reply(),
    })
    const res = responseCapture()
    await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
    const body = JSON.parse(res.out.body)
    assert.equal(res.out.status, status)
    assert.equal(body.ok, status === 200)
    if (invalid) assert.equal(body.code, 'MODEL_CATALOG_INVALID')
    assert.ok(!res.out.body.includes('synthetic-private-body'))
  })
}

test('connection catalog invalid primary falls through to a valid secondary', async () => {
  const requests = []
  const { routes } = install({
    connection: { localBackends: () => [
      { name: 'local-ollama', model: 'qwen-vl', baseURL: 'http://127.0.0.1:11434/v1' },
      { name: 'local-lmstudio', model: 'other', baseURL: 'http://127.0.0.1:1234/v1' },
    ] },
    fetchImpl: async (url) => {
      requests.push(String(url))
      return requests.length === 1 ? new Response('<html>bad</html>') : jsonFetchResponse({ data: [{ id: 'other' }] })
    },
  })
  const res = responseCapture()
  await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
  const body = JSON.parse(res.out.body)
  assert.equal(res.out.status, 200)
  assert.equal(body.backend, 'local-lmstudio')
  assert.equal(body.fallbackUsed, true)
  assert.equal(body.attempts[0].code, 'MODEL_CATALOG_INVALID')
  assert.equal(requests.length, 2)
})

test('connection catalog valid empty list without requested model is healthy', async () => {
  const { routes } = install({
    connection: { localBackends: () => [{ name: 'local-ollama', baseURL: 'http://127.0.0.1:11434/v1' }] },
    fetchImpl: async () => jsonFetchResponse({ data: [] }),
  })
  const res = responseCapture()
  await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
  assert.equal(res.out.status, 200)
  assert.equal(JSON.parse(res.out.body).models, 0)
})

test('connection and capability diagnostics redact credential fields, not diagnostic context', async () => {
  const secret = ['synthetic', 'opaque', 'credential'].join('-')
  const baseURL = `https://name:${secret}@example.test/v1`
  const requests = []
  const { routes } = install({
    connection: { localBackends: () => [{ name: 'local-ollama', model: 'qwen-vl', baseURL }] },
    capabilities: { collect: async () => { throw new Error(JSON.stringify({ apiKey: secret, reason: 'visible' })) } },
    fetchImpl: async (url) => {
      requests.push(String(url))
      if (requests.length > 1) throw new Error(JSON.stringify({ password: secret, reason: 'visible' }))
      return jsonFetchResponse({ data: [{ id: 'qwen-vl' }] })
    },
  })
  for (const [route, status] of [[VISION_TEST_CONNECTION_PATH, 200], [VISION_TEST_CONNECTION_PATH, 502], [VISION_MODEL_CAPABILITIES_PATH, 500]]) {
    const res = responseCapture()
    await routes.get(route).handler({ method: 'GET' }, res)
    assert.equal(res.out.status, status)
    assert.equal(res.out.body.includes(secret), false)
    assert.ok(res.out.body.includes(status === 200 ? 'example.test' : 'visible'))
  }
  assert.deepEqual(requests, [`${baseURL}/models`, `${baseURL}/models`])
})

test('local connection probe does not wait for unrelated Host capability metadata', async () => {
  let metadataCalls = 0
  let networkCalls = 0
  const { routes } = install({
    llm: { registration() { return {} } },
    connection: {
      candidatePairs: () => [{ provider: 'native', model: 'remote-model' }],
      localBackends: () => [{ name: 'local-ollama', model: 'qwen-vl', baseURL: 'http://127.0.0.1:11434/v1' }],
      resolveCapability: async () => { metadataCalls++; throw new Error('unrelated Host metadata unavailable') },
    },
    fetchImpl: async () => { networkCalls++; return jsonFetchResponse({ data: [{ id: 'qwen-vl' }] }) },
  })
  const res = responseCapture()
  await routes.get(VISION_TEST_CONNECTION_PATH).handler({ method: 'GET' }, res)
  assert.equal(res.out.status, 200)
  assert.equal(networkCalls, 1)
  assert.equal(metadataCalls, 0)
})

test('successful capability response publishes only public metadata and redacts nested advisory errors', async () => {
  const secret = ['synthetic', 'private', 'credential'].join('-')
  const entry = {image:false, attemptable:true, inferred:false, inputModalities:['text'],
    reason:`capability metadata unavailable: Authorization: Bearer ${secret}`, privateDetail:secret}
  const overridden = {image:true, attemptable:true, inferred:'override', inputModalities:['text','image'], hostInputModalities:['text']}
  const { routes } = install({capabilities:{collect:async()=>({native:{text:entry,override:overridden}})}})
  const res = responseCapture()
  await routes.get(VISION_MODEL_CAPABILITIES_PATH).handler({method:'GET'},res)
  assert.equal(res.out.status,200)
  const body=JSON.parse(res.out.body)
  assert.equal(body.capabilities.native.text.image,false)
  assert.equal(body.capabilities.native.text.attemptable,true)
  assert.deepEqual(body.capabilities.native.text.inputModalities,['text'])
  assert.match(body.capabilities.native.text.reason,/capability metadata unavailable/)
  assert.ok(!res.out.body.includes(secret))
  assert.equal(Object.hasOwn(body.capabilities.native.text,'privateDetail'),false)
  assert.deepEqual(body.capabilities.native.override,overridden)
  assert.ok(entry.reason.includes(secret),'internal capability object remains unchanged')
})
