import test from 'node:test'
import assert from 'node:assert/strict'

import { installLocalMutationRouteBoundary } from '../lib/web-capability-boundary.js'

function responseRecorder() {
  const state = { status: undefined, headers: undefined, body: '' }
  return {
    state,
    response: {
      writeHead(status, headers) {
        state.status = status
        state.headers = headers
        return this
      },
      setHeader() {},
      removeHeader() {},
      end(body = '') {
        state.body += body == null ? '' : String(body)
        return this
      },
    },
  }
}

function realRequest({ method = 'GET', remoteAddress = '192.168.1.20', host = 'dsh.local:3000' } = {}) {
  return {
    method,
    headers: { host },
    socket: { remoteAddress },
  }
}

function registerThroughBoundary({ connection, path, method = 'GET', onInvoke, jsonBody }) {
  let registered
  let calls = 0
  const disposers = []
  const webServer = {
    register(route) {
      registered = route
      return () => { registered = undefined }
    },
  }
  const root = {
    get(name) {
      if (name === 'connection') return connection
      if (name === 'webServer') return webServer
      return undefined
    },
    effect(setup) {
      const dispose = setup()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    inject(dependencies, callback) {
      const child = {
        webServer,
        get: root.get.bind(root),
        effect: root.effect.bind(root),
      }
      return callback(child)
    },
  }
  const wrapped = installLocalMutationRouteBoundary(root)
  wrapped.inject(['webServer'], (ctx) => ctx.webServer.register({
    kind: 'exact',
    path,
    handler(req, res, ...args) {
      calls += 1
      assert.equal(req.method, method)
      onInvoke?.(this, args)
      res.writeHead(200, { 'content-type': jsonBody ? 'application/json' : 'text/plain' })
      res.end(jsonBody ? JSON.stringify(jsonBody) : 'ok')
    },
  }))
  return {
    route: () => registered,
    calls: () => calls,
    dispose() {
      for (const disposer of disposers.splice(0).reverse()) disposer()
    },
  }
}

test('alpha.1 Host browser authentication gates every DVR named route before its handler', () => {
  let authCalls = 0
  const mounted = registerThroughBoundary({
    connection: {
      requestRejection() {
        authCalls += 1
        return 401
      },
    },
    path: '/_dsh/vision-router/product-state',
  })
  try {
    const { response, state } = responseRecorder()
    mounted.route().handler(realRequest(), response)
    assert.equal(authCalls, 1)
    assert.equal(mounted.calls(), 0)
    assert.equal(state.status, 401)
    assert.match(state.body, /authentication required/)
  } finally {
    mounted.dispose()
  }
})

test('Host requestRejection 403 is preserved and a thrown Host auth check fails closed', () => {
  for (const behavior of ['reject', 'throw']) {
    const mounted = registerThroughBoundary({
      connection: {
        requestRejection() {
          if (behavior === 'throw') throw new Error('auth unavailable')
          return 403
        },
      },
      path: '/_dsh/vision-router/model-capabilities',
    })
    try {
      const { response, state } = responseRecorder()
      mounted.route().handler(realRequest(), response)
      assert.equal(mounted.calls(), 0)
      assert.equal(state.status, 403)
    } finally {
      mounted.dispose()
    }
  }
})

test('authenticated alpha.1 requests continue into the existing local-machine policy', () => {
  const mounted = registerThroughBoundary({
    connection: { requestRejection: () => undefined },
    path: '/_dsh/vision-router/self-update',
    method: 'POST',
  })
  try {
    const { response, state } = responseRecorder()
    mounted.route().handler(realRequest({ method: 'POST' }), response)
    assert.equal(mounted.calls(), 0)
    assert.equal(state.status, 403)
    assert.match(state.body, /local DSH UI/)
  } finally {
    mounted.dispose()
  }
})

test('pre-alpha Hosts preserve declared remote reads while undeclared DVR routes fail closed', () => {
  const mounted = registerThroughBoundary({
    connection: {},
    path: '/_dsh/vision-router/model-capabilities',
  })
  try {
    const { response, state } = responseRecorder()
    mounted.route().handler(realRequest(), response)
    assert.equal(mounted.calls(), 1)
    assert.equal(state.status, 200)
    assert.equal(state.body, 'ok')
  } finally {
    mounted.dispose()
  }

  const undeclared = registerThroughBoundary({ connection: {}, path: '/_dsh/vision-router/product-state' })
  try {
    const { response, state } = responseRecorder()
    undeclared.route().handler(realRequest(), response)
    assert.equal(undeclared.calls(), 0)
    assert.equal(state.status, 403)
  } finally {
    undeclared.dispose()
  }
})

test('Host browser auth is scoped to DVR routes and does not claim another plugin route', () => {
  let authCalls = 0
  const mounted = registerThroughBoundary({
    connection: {
      requestRejection() {
        authCalls += 1
        return 401
      },
    },
    path: '/another-plugin/status',
  })
  try {
    const { response, state } = responseRecorder()
    mounted.route().handler(realRequest(), response)
    assert.equal(authCalls, 0)
    assert.equal(mounted.calls(), 1)
    assert.equal(state.status, 200)
  } finally {
    mounted.dispose()
  }
})

test('synthetic direct handler calls remain usable for Host composition tests', () => {
  let authCalls = 0
  const mounted = registerThroughBoundary({
    connection: {
      requestRejection() {
        authCalls += 1
        return 401
      },
    },
    path: '/_dsh/vision-router/product-state',
  })
  try {
    const { response, state } = responseRecorder()
    mounted.route().handler({ method: 'GET', headers: { host: 'localhost' } }, response)
    assert.equal(authCalls, 0)
    assert.equal(mounted.calls(), 1)
    assert.equal(state.status, 200)
  } finally {
    mounted.dispose()
  }
})


test('Host-admitted identity and additive handler arguments survive the DVR boundary', () => {
  const owner = Object.freeze({ principal: Object.freeze({ kind: 'owner' }) })
  const reader = Object.freeze({ principal: Object.freeze({ kind: 'reader' }) })
  const extra = Object.freeze({ future: true })
  const calls = []
  const mounted = registerThroughBoundary({
    connection: {},
    path: '/_dsh/vision-router/self-update',
    method: 'POST',
    onInvoke(receiver, args) { calls.push({ receiver, args }) },
  })
  const req = realRequest({ method: 'POST', remoteAddress: '127.0.0.1', host: 'localhost:3000' })
  try {
    const route = mounted.route()
    const accepted = responseRecorder()
    route.handler(req, accepted.response, owner, extra)
    assert.equal(accepted.state.status, 200)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].receiver, route)
    assert.equal(calls[0].args[0], owner)
    assert.equal(calls[0].args[1], extra)

    const rejected = responseRecorder()
    route.handler(req, rejected.response, reader)
    assert.equal(rejected.state.status, 403)
    assert.equal(calls.length, 1, 'local transport alone does not grant owner authority')
  } finally { mounted.dispose() }
})

test('remote response redaction preserves the admitted Peer without leaking local metadata', () => {
  const peer = Object.freeze({ principal: Object.freeze({ kind: 'reader' }) })
  const mounted = registerThroughBoundary({
    connection: {},
    path: '/_dsh/vision-router/logs',
    jsonBody: { directory: '/private/path', file: '/private/path/log', value: 42 },
    onInvoke(_receiver, args) { assert.equal(args[0], peer) },
  })
  try {
    const { response, state } = responseRecorder()
    // The redaction boundary uses the real response writer; this recorder
    // supports the minimal streaming interface expected by that boundary.
    response.write = () => true
    mounted.route().handler(realRequest(), response, peer)
    assert.equal(state.status, 200)
    assert.equal(mounted.calls(), 1)
    assert.deepEqual(JSON.parse(state.body), { value: 42, local: false, canOpen: false })
  } finally { mounted.dispose() }
})
