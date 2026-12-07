// 运行期端到端测试：dsh-vision 并入特性的真实运行时路径。
// 不 stub fetch——起一个本地 OpenAI 兼容假服务（node:http），驱动真实的
// callOpenAICompatible / buildInstantLocalMap / vision_screenshot 代码路径：
// 键缺失、429 熔断元数据、超时中止、ECONNREFUSED 降级、跨轮图片记忆写回、
// 桌面截屏 + identify 全链路。CI 安全：只依赖内置模块与本机端口。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  callOpenAICompatible,
  callLocalBackend,
  buildInstantLocalMap,
  imageMemorySet,
  localOllamaProvidersOf,
  createWrapperStreamBody,
  apply,
  Config,
} from '../index.js'
import {
  captureDesktopPng,
  createDesktopScreenshotTool,
} from '../lib/desktop-screenshot-tool.js'
import { runWithVisionTurnBudget } from '../lib/turn-budget-context.js'
import { installVisionToolRuntimeBoundary } from '../lib/vision-tool-runtime-boundary.js'
import sharp from 'sharp'
import { contextWithGroundingCoordinateFrame } from '../lib/grounding-coordinate-runtime.js'
import { createGroundingFrame, sourceBoxToGroundingFrame } from '../lib/grounding-coordinate-frame.js'

// 1x1 透明 PNG，真实图片字节。
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
// 2x2 红色 PNG：与 PNG_BYTES 区分，用来按内容标记"坏图"。
const RED_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWP4z8DwH4QZYAwAR8oH+Xm0fdIAAAAASUVORK5CYII=',
  'base64',
)

/** 起一个本地 OpenAI 兼容假服务；responder(req, body, nth) 决定响应。 */
async function startFakeOpenAI(responder) {
  const requests = []
  const sockets = new Set()
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    } catch {
      body = {}
    }
    requests.push({ headers: req.headers, body })
    let out
    try {
      out = await responder(req, body, requests.length)
    } catch {
      // 客户端中止后 responder 可能在已关闭的 socket 上写响应；吞掉即可。
      if (res.writableEnded) return
      out = { status: 500, body: 'responder error' }
    }
    if (res.writableEnded) return
    res.writeHead(out.status ?? 200, { 'content-type': 'application/json', ...(out.headers ?? {}) })
    res.end(out.body ?? '')
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseURL: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(resolve)
      }),
  }
}

/** 返回一个必然 ECONNREFUSED 的 baseURL（端口先绑后放）。 */
async function closedPortBaseURL() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return `http://127.0.0.1:${port}/v1`
}

const chatOk = (text) => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: text } }] }) })

// ── A. callOpenAICompatible 真实 HTTP 线协议 ──────────────────────────────

test('callLocalBackend posts the real wire body with local sampling and returns trimmed content', async () => {
  const server = await startFakeOpenAI(async () => chatOk('  识别结果  '))
  try {
    const text = await callLocalBackend(
      { name: 'local-ollama', baseURL: server.baseURL, model: 'test-vl', apiKeyEnv: '', maxTokens: 2048, temperature: 0.5, top_p: 0.8 },
      [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    )
    assert.equal(text, '识别结果')
    const sent = server.requests[0]
    // 键缺失：无 Authorization 头。
    assert.equal(sent.headers.authorization, undefined)
    assert.equal(sent.body.model, 'test-vl')
    assert.equal(sent.body.stream, false)
    assert.equal(sent.body.max_tokens, 2048)
    // temperature/top_p 由本地 dispatcher 从 provider 显式配置中透传。
    assert.equal(sent.body.temperature, 0.5)
    assert.equal(sent.body.top_p, 0.8)
  } finally {
    await server.close()
  }
})

test('callOpenAICompatible omits temperature/top_p when the provider carries none', async () => {
  const server = await startFakeOpenAI(async () => chatOk('ok'))
  try {
    await callOpenAICompatible(
      { name: 'local-ollama', baseURL: server.baseURL, model: 'test-vl', apiKeyEnv: '' },
      [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    )
    assert.equal('temperature' in server.requests[0].body, false)
    assert.equal('top_p' in server.requests[0].body, false)
  } finally {
    await server.close()
  }
})

test('callOpenAICompatible sends Bearer auth only for a keyed provider', async () => {
  const server = await startFakeOpenAI(async () => chatOk('ok'))
  try {
    await callOpenAICompatible(
      { name: 'p', baseURL: server.baseURL, model: 'm', apiKeyEnv: 'MY_KEY' },
      [{ role: 'user', content: [] }],
      { resolveCredential: async () => 'sk-test' },
    )
    assert.equal(server.requests[0].headers.authorization, 'Bearer sk-test')
  } finally {
    await server.close()
  }
})

test('callOpenAICompatible surfaces 429 immediately with Retry-After metadata', async () => {
  const server = await startFakeOpenAI(async () => ({
    status: 429,
    headers: { 'retry-after': '1' },
    body: 'slow down',
  }))
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'p', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [] }],
        ),
      (error) => {
        assert.equal(error.status, 429)
        assert.equal(error.code, 'RATE_LIMIT')
        assert.equal(error.providerRetryAfterMs, 1000)
        return true
      },
    )
    assert.equal(server.requests.length, 1)
  } finally {
    await server.close()
  }
})

test('callOpenAICompatible never performs a blind retry on repeated 429 responses', async () => {
  const server = await startFakeOpenAI(async () => ({ status: 429, headers: { 'retry-after': '1' }, body: 'quota' }))
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'p', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [] }],
        ),
      /429/,
    )
    assert.equal(server.requests.length, 1)
  } finally {
    await server.close()
  }
})

test('callOpenAICompatible surfaces 500 and malformed shapes as errors', async () => {
  const failing = await startFakeOpenAI(async () => ({ status: 500, body: 'boom detail' }))
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'p', baseURL: failing.baseURL, model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [] }],
        ),
      /500 boom detail/,
    )
  } finally {
    await failing.close()
  }
  const weird = await startFakeOpenAI(async () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: 42 } }] }) }))
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'p', baseURL: weird.baseURL, model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [] }],
        ),
      /unexpected response shape/,
    )
  } finally {
    await weird.close()
  }
})

test('callOpenAICompatible surfaces an anonymous OVH 429 immediately without retrying', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response('quota exceeded', { status: 429 })
  }
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'ovh', baseURL: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [] }],
        ),
      /429 quota exceeded/,
    )
    assert.equal(calls, 1, 'anonymous OVH 429 must fail through to the next model, not retry')
  } finally {
    globalThis.fetch = original
  }
})

test('callOpenAICompatible fails before any request when a keyed provider has no key', async () => {
  const server = await startFakeOpenAI(async () => chatOk('unreachable'))
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 'p', baseURL: server.baseURL, model: 'm', apiKeyEnv: 'VR_E2E_MISSING_KEY' },
          [{ role: 'user', content: [] }],
        ),
      /is not set/,
    )
    assert.equal(server.requests.length, 0, 'no request may leave without a key')
  } finally {
    await server.close()
  }
})

// ── B. buildInstantLocalMap 真实端到端 ─────────────────────────────────────

function messagesWithImages(ids) {
  return [
    {
      role: 'user',
      content: ids.map((id) => ({
        type: 'image',
        attachment: { attachmentId: id, mediaType: 'image/png' },
      })),
    },
  ]
}

function fakeCtx(logs = { warn: [], info: [] }, bytesById) {
  return {
    get: (name) =>
      name === 'attachments'
        ? {
            readImage: async (attachment) => ({
              data:
                bytesById && attachment && bytesById[attachment.attachmentId]
                  ? bytesById[attachment.attachmentId]
                  : PNG_BYTES,
            }),
          }
        : undefined,
    logger: {
      warn: (msg, ...args) => logs.warn.push([msg, ...args]),
      info: (msg, ...args) => logs.info.push([msg, ...args]),
    },
  }
}

test('buildInstantLocalMap drives the real HTTP path: structured prompt, prefix label, memory write-back', async () => {
  const server = await startFakeOpenAI(async (req, body) => {
    // 服务端验证真正收到的线协议内容。
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(body.model, 'test-vl')
    assert.equal(body.stream, false)
    assert.equal(body.temperature, 0.5)
    assert.equal(body.top_p, 0.8)
    const content = body.messages[0].content
    assert.equal(content[0].type, 'image_url')
    assert.ok(content[0].image_url.url.startsWith('data:image/png;base64,'))
    assert.equal(content[1].type, 'text')
    assert.ok(content[1].text.includes('【初步判断】'))
    return chatOk('这是一张测试图片')
  })
  const logs = { warn: [], info: [] }
  const memory = new Map()
  try {
    const map = await buildInstantLocalMap(
      fakeCtx(logs),
      messagesWithImages(['a1']),
      { name: 'local-ollama', baseURL: server.baseURL, model: 'test-vl', apiKeyEnv: '', maxTokens: 2048, temperature: 0.5, top_p: 0.8 },
      { style: 'structured', memory, timeoutMs: 1000 },
    )
    assert.equal(map.size, 1)
    assert.match(map.get('a1'), /^已由本地视觉识别（本地识别 \d+s）\n这是一张测试图片$/)
    // 跨轮图片记忆写回纯文本（不带前缀标签）。
    assert.equal(memory.get('a1'), '这是一张测试图片')
    assert.equal(logs.warn.length, 0)
    assert.equal(logs.info.length, 2)
    assert.ok(logs.info.some((entry) => String(entry[0]).includes('via %s recognized %d/%d')))
    assert.ok(logs.info.some((entry) => String(entry[0]).includes('uncached image(s)')))
  } finally {
    await server.close()
  }
})

test('buildInstantLocalMap dedupes by attachment id and recognizes each unique image once', async () => {
  const server = await startFakeOpenAI(async () => chatOk('ok'))
  try {
    const messages = [
      { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'dup', mediaType: 'image/png' } }] },
      { role: 'assistant', content: [{ type: 'text', text: 'x' }] },
      { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'dup', mediaType: 'image/png' } }] },
    ]
    const map = await buildInstantLocalMap(
      fakeCtx(),
      messages,
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { timeoutMs: 1000 },
    )
    assert.equal(server.requests.length, 1)
    assert.equal(map.size, 1)

    const two = await buildInstantLocalMap(
      fakeCtx(),
      messagesWithImages(['b1', 'b2']),
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { timeoutMs: 1000 },
    )
    assert.equal(server.requests.length, 3) // 1 (dedupe) + 2
    assert.equal(two.size, 2)
  } finally {
    await server.close()
  }
})

test('buildInstantLocalMap skips memory-cached images instead of re-recognizing every turn', async () => {
  const server = await startFakeOpenAI(async () => chatOk('新图识别'))
  const memory = new Map([['cached', '旧图识别文本']])
  try {
    const messages = [
      {
        role: 'user',
        content: [
          { type: 'image', attachment: { attachmentId: 'cached', mediaType: 'image/png' } },
          { type: 'image', attachment: { attachmentId: 'new', mediaType: 'image/png' } },
        ],
      },
    ]
    const map = await buildInstantLocalMap(
      fakeCtx(),
      messages,
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { memory, timeoutMs: 1000 },
    )
    assert.equal(server.requests.length, 1, 'cached image must not hit the server again')
    assert.equal(map.size, 1)
    assert.equal(map.has('cached'), false)
    assert.match(map.get('new'), /新图识别$/)
    assert.equal(memory.get('cached'), '旧图识别文本', 'cached entry must be untouched')
    assert.equal(memory.get('new'), '新图识别')

    // 全部命中缓存：一次请求都不发。
    const allCached = await buildInstantLocalMap(
      fakeCtx(),
      [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'cached', mediaType: 'image/png' } }] }],
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { memory, timeoutMs: 1000 },
    )
    assert.equal(server.requests.length, 1)
    assert.equal(allCached.size, 0)
  } finally {
    await server.close()
  }
})

test('buildInstantLocalMap isolates per-image failures and keeps recognizing the rest', async () => {
  // 并行批次下请求顺序不保证——按"内容"标记坏图而不是按第几个请求。
  const badB64 = RED_PNG_BYTES.toString('base64')
  const server = await startFakeOpenAI(async (_req, body) => {
    const url =
      body && body.messages && body.messages[0] && body.messages[0].content
        ? body.messages[0].content[0].image_url.url
        : ''
    return url.includes(badB64) ? { status: 500, body: 'boom' } : chatOk('好图识别成功')
  })
  const logs = { warn: [], info: [] }
  try {
    const map = await buildInstantLocalMap(
      fakeCtx(logs, { bad: RED_PNG_BYTES, good: PNG_BYTES }),
      messagesWithImages(['bad', 'good']),
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { timeoutMs: 1000 },
    )
    assert.equal(server.requests.length, 2, 'both images must still be attempted')
    assert.equal(map.size, 1)
    assert.equal(map.has('bad'), false)
    assert.match(map.get('good'), /好图识别成功$/)
    assert.ok(logs.warn.length >= 1, 'the failed image must be logged')
  } finally {
    await server.close()
  }
})

test('buildInstantLocalMap degrades to an empty map on ECONNREFUSED (real closed port) and logs a warning', async () => {
  const baseURL = await closedPortBaseURL()
  const logs = { warn: [], info: [] }
  const map = await buildInstantLocalMap(
    fakeCtx(logs),
    messagesWithImages(['a1']),
    { name: 'local-ollama', baseURL, model: 'm', apiKeyEnv: '' },
    { timeoutMs: 1000 },
  )
  assert.equal(map.size, 0)
  assert.equal(logs.warn.length, 1)
  assert.match(String(logs.warn[0].slice(1).join(' ')), /failed/)
})

test('buildInstantLocalMap aborts a hung server within the configured timeout', async () => {
  const server = await startFakeOpenAI(async () => {
    // 挂起 5 秒——客户端应在 300ms 预算内中止。
    await new Promise((resolve) => setTimeout(resolve, 5000))
    return chatOk('too late')
  })
  try {
    const startedAt = Date.now()
    const map = await buildInstantLocalMap(
      fakeCtx(),
      messagesWithImages(['a1']),
      { name: 'local-ollama', baseURL: server.baseURL, model: 'm', apiKeyEnv: '' },
      { timeoutMs: 300 },
    )
    const elapsed = Date.now() - startedAt
    assert.equal(map.size, 0)
    assert.ok(elapsed < 2000, `expected quick abort, took ${elapsed}ms`)
  } finally {
    await server.close()
  }
})

test('buildInstantLocalMap reserves time for LM Studio when Ollama hangs', async () => {
  const hang = await startFakeOpenAI(async (req) => {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000)
      req.on('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    return chatOk('too late')
  })
  const fast = await startFakeOpenAI(async () => chatOk('LM Studio fallback answered'))
  try {
    const startedAt = Date.now()
    const map = await buildInstantLocalMap(
      fakeCtx(),
      messagesWithImages(['a1']),
      [
        { name: 'local-ollama', baseURL: hang.baseURL, model: 'ollama-vl', apiKeyEnv: '' },
        { name: 'local-lmstudio', baseURL: fast.baseURL, model: 'lm-vl', apiKeyEnv: '' },
      ],
      { timeoutMs: 600 },
    )
    const elapsed = Date.now() - startedAt
    assert.equal(hang.requests.length, 1)
    assert.equal(fast.requests.length, 1)
    assert.equal(map.size, 1)
    assert.match(map.get('a1'), /LM Studio fallback answered$/)
    assert.ok(elapsed < 1500, `fallback should complete inside the shared budget (took ${elapsed}ms)`)
  } finally {
    await hang.close()
    await fast.close()
  }
})

test('wrapper resolves live delegate and instant-local getters on every stream', async () => {
  const local = await startFakeOpenAI(async () => chatOk('live settings caption'))
  let instantProvider
  let delegateProvider = 'text-provider-a'
  const delegated = []
  const ctx = fakeCtx()
  ctx.llm = {
    stream: async function* (options) {
      delegated.push(options)
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const adapter = createWrapperStreamBody(ctx, {
    imageMemory: new Map(),
    delegateProvider: () => delegateProvider,
    instantLocal: () => instantProvider,
    instantLocalStyle: () => 'plain',
    instantLocalTimeoutMs: () => 1000,
  })
  const run = async (id) => {
    for await (const _chunk of adapter.stream({ model: 'text-model', messages: messagesWithImages([id]) })) {
      // consume the delegated stream
    }
  }
  try {
    await run('before-enable')
    assert.equal(local.requests.length, 0)
    assert.match(delegated[0].messages[0].content[0].text, /已收到图片/)

    instantProvider = {
      name: 'local-ollama',
      baseURL: local.baseURL,
      model: 'live-model',
      apiKeyEnv: '',
    }
    delegateProvider = 'text-provider-b'
    await run('after-enable')
    assert.equal(local.requests.length, 1)
    assert.match(delegated[1].messages[0].content[0].text, /live settings caption/)
    assert.equal(delegated[0].provider, 'text-provider-a')
    assert.equal(delegated[1].provider, 'text-provider-b')
  } finally {
    await local.close()
  }
})

test('native multimodal wrapper preserves images without a discarded local caption call', async () => {
  const local = await startFakeOpenAI(async () => chatOk('must not be requested'))
  let delegated
  const ctx = fakeCtx()
  ctx.llm = {
    stream: async function* (options) {
      delegated = options
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const adapter = createWrapperStreamBody(ctx, {
    imageMemory: new Map(),
    delegateProvider: 'native-provider',
    preserveImageInput: async () => true,
    instantLocal: () => ({
      name: 'local-ollama',
      baseURL: local.baseURL,
      model: 'local-model',
      apiKeyEnv: '',
    }),
    instantLocalTimeoutMs: () => 1000,
  })
  try {
    for await (const _chunk of adapter.stream({
      model: 'native-multimodal',
      messages: messagesWithImages(['native-image']),
    })) {
      // consume the delegated stream
    }
    assert.equal(local.requests.length, 0)
    assert.equal(delegated.messages[0].content[0].type, 'image')
    assert.equal(delegated.provider, 'native-provider')
  } finally {
    await local.close()
  }
})


test('issue #865: twin reasoning effort is isolated between Sessions, including anonymous calls', async () => {
  const requests = []
  const ctx = {
    llm: {
      async *stream(options) {
        requests.push(options)
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const adapter = createWrapperStreamBody(ctx, {
    imageMemory: new Map(),
    delegateProvider: 'deepseek-account',
    preserveImageInput: true,
  })
  const run = async (sessionId, reasoningEffort) => {
    const options = {
      model: 'deepseek-flash',
      messages: [],
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    }
    for await (const _chunk of adapter.stream(options)) {}
    return requests.at(-1)
  }

  assert.equal((await run('session-A', 'high')).reasoningEffort, 'high')
  assert.equal((await run('session-B')).reasoningEffort, undefined, 'another Session must not borrow A')
  assert.equal((await run('session-B', 'off')).reasoningEffort, 'off')
  assert.equal((await run('session-A')).reasoningEffort, 'high', 'later step retains A choice')
  assert.equal((await run('session-B')).reasoningEffort, 'off', 'later step retains B choice')
  assert.equal((await run(undefined, 'max')).reasoningEffort, 'max')
  assert.equal((await run(undefined)).reasoningEffort, undefined, 'anonymous calls are not shared')
})

test('issue #865: twin reasoning effort is isolated by delegate/model and has bounded retention', async () => {
  const requests = []
  let delegate = 'provider-A'
  const adapter = createWrapperStreamBody({
    llm: {
      async *stream(options) {
        requests.push(options)
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }, {
    imageMemory: new Map(),
    delegateProvider: () => delegate,
    preserveImageInput: true,
  })
  const run = async (sessionId, model, reasoningEffort) => {
    for await (const _chunk of adapter.stream({
      sessionId,
      model,
      messages: [],
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    })) {}
    return requests.at(-1).reasoningEffort
  }

  assert.equal(await run('one', 'm1', 'high'), 'high')
  assert.equal(await run('one', 'm2'), undefined)
  delegate = 'provider-B'
  assert.equal(await run('one', 'm1'), undefined)
  delegate = 'provider-A'
  assert.equal(await run('one', 'm1'), 'high')
  // The adapter may live for days. Retaining an unbounded entry per Session
  // would become a process-level leak, so verify LRU eviction after 512 entries.
  for (let i = 0; i < 512; i++) {
    await run('other-' + i, 'm1', 'low')
  }
  assert.equal(await run('one', 'm1'), undefined, 'oldest Session state is evicted')
  assert.equal(await run('other-511', 'm1'), 'low', 'recent Session state remains')
})

test('#869: official DeepSeek wrapper uses real delegate image capability, not its advertised synthetic image support', () => {
  const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  const start = source.indexOf('const officialStream = createWrapperStreamBody(ctx, {')
  assert.ok(start >= 0, 'special DeepSeek wrapper must exist')
  const end = source.indexOf('}).stream', start)
  assert.ok(end > start, 'special wrapper call must close')
  const entry = source.slice(start, end)
  assert.match(entry, /delegateProvider:\s*wrapperDelegateRoute/)
  assert.match(entry, /preserveImageInput:\s*async\s*\(options\)\s*=>/)
  assert.match(entry, /resolveModelInfo\(wrapperDelegateRoute\(\), options\.model\)/)
  assert.match(entry, /modelInfoAcceptsImages\(info\)/)
  assert.match(entry, /catch\s*\{\s*return false\s*\}/,
    'unresolved model metadata must retain safe text-only behavior')
})

// 进程级退出金丝雀：若 buildInstantLocalMap 内部回退为不清理的
// AbortSignal.timeout(120s)，子进程会被悬挂计时器拖住 120s 无法退出，
// 本用例会在 15s 判定线内把子进程判死并失败。
test('successful instant describe strands no lingering timer (child-process exit canary)', async () => {
  const indexUrl = pathToFileURL(path.resolve(import.meta.dirname, '..', 'index.js')).href
  const script = `
    import { createServer } from 'node:http'
    import { buildInstantLocalMap } from ${JSON.stringify(indexUrl)}
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    const sockets = new Set()
    const server = createServer(async (req, res) => {
      for await (const chunk of req) {}
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
    })
    server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    const ctx = {
      get: (name) => name === 'attachments' ? { readImage: async () => ({ data: PNG }) } : undefined,
      logger: { warn() {}, info() {} },
    }
    await buildInstantLocalMap(
      ctx,
      [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x', mediaType: 'image/png' } }] }],
      { name: 'local-ollama', baseURL: 'http://127.0.0.1:' + port + '/v1', model: 'm', apiKeyEnv: '' },
    )
    for (const s of sockets) s.destroy()
    await new Promise((resolve) => server.close(resolve))
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    cwd: path.resolve(import.meta.dirname, '..'),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr += chunk))
  const deadline = setTimeout(() => {
    child.kill('SIGKILL')
  }, 15000)
  const code = await new Promise((resolve) => child.on('exit', resolve))
  clearTimeout(deadline)
  assert.equal(
    code,
    0,
    `child should exit promptly after a successful call (got ${code}); a stranded 120s timer keeps it alive. stderr: ${stderr.slice(0, 500)}`,
  )
})

// ── C. imageMemorySet 无界记忆（main 语义）─────────────────────────────────
test('imageMemorySet keeps main unbounded semantics (no FIFO eviction)', () => {
  const map = new Map()
  for (let i = 0; i < 200; i++) imageMemorySet(map, `id-${i}`, `d-${i}`)
  assert.equal(map.size, 200)
  imageMemorySet(map, 'id-200', 'd-200')
  // Beyond the old FIFO limit the map still grows — long sessions of users
  // who never enabled local vision must not start forgetting images.
  assert.equal(map.size, 201)
  assert.equal(map.has('id-0'), true)
  assert.equal(map.has('id-1'), true)
  imageMemorySet(map, 'id-1', 'updated')
  assert.equal(map.size, 201)
  assert.equal(map.get('id-1'), 'updated')
})

// ── D. vision_screenshot 真实截屏 + identify 全链路 ────────────────────────

// The historical runtime-e2e suite deliberately tests dynamic deep-tool
// activation. Production's safe default is now progressiveTools=false;
// explicitly opt this test fixture into that feature instead of silently
// depending on an outdated public/Core schema default.
function runtimeFixtureConfig(value = {}) {
  return Config({ progressiveTools: true, ...value })
}

function bootHarness(config0 = {}) {
  const registrations = new Map()
  const toolDefs = new Map()
  let resolvedSettings = runtimeFixtureConfig({ ...config0 })
  let settingsWatcher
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
  const fsService = {
    resolve: async (input) => input,
    readBytes: async (target) => readFileSync(target),
  }
  const ctx = {
    get(name) {
      if (name === 'settings') return { get: () => undefined }
      if (name === 'credentials') return { resolve: async () => ({ value: 'sk-test' }) }
      if (name === 'attachments') return attachments
      if (name === 'fs') return fsService
      return undefined
    },
    logger: { warn() {}, info() {}, error() {} },
    effect(fn) {
      if (typeof fn === 'function') fn()
      return () => {}
    },
    on() {},
    inject(_deps, callback) {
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
    registrations,
    setSettings(next) {
      resolvedSettings = runtimeFixtureConfig({ ...next })
      if (typeof settingsWatcher === 'function') settingsWatcher(resolvedSettings)
    },
  }
}

async function mountDeepTool(config0, name) {
  const { ctx, toolDefs } = bootHarness(config0)
  apply(ctx, runtimeFixtureConfig({ ...config0 }))
  const activate = toolDefs.get('vision_activate')
  assert.ok(activate, 'progressive mode should register vision_activate')
  assert.match(activate.description, /same parallel tool batch as vision_activate/)
  await activate.execute({}, {})
  const def = toolDefs.get(name)
  assert.ok(def, `${name} should mount after activation`)
  return def
}

async function mountVisionScreenshot(config0) {
  return mountDeepTool({ ...config0, desktopScreenshot: true }, 'vision_screenshot')
}

test('vision-http reads local backend settings live, including URL/model/protocol changes', async () => {
  const first = await startFakeOpenAI(async (req, body) => {
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(body.model, 'first-model')
    return chatOk('first settings value')
  })
  const second = await startFakeOpenAI(async (req, body) => {
    assert.equal(req.url, '/v1/messages')
    assert.equal(body.model, 'second-model')
    return {
      status: 200,
      body: JSON.stringify({ content: [{ type: 'text', text: 'second settings value' }] }),
    }
  })
  const harness = bootHarness({ freeFallback: false })
  try {
    apply(harness.ctx, runtimeFixtureConfig({ freeFallback: false }))
    const registration = harness.registrations.get('vision-http')
    assert.ok(registration, 'the route must exist even when no provider is enabled at apply time')
    const adapter = registration.adapter

    harness.setSettings({
      freeFallback: false,
      localOllama: {
        enabled: true,
        baseURL: first.baseURL,
        model: 'first-model',
      },
    })
    await adapter.resolveModel('vision-http', 'local-ollama/first-model')
    const firstChunks = []
    for await (const chunk of adapter.stream({
      model: 'local-ollama/first-model',
      messages: messagesWithImages(['first']),
    })) {
      firstChunks.push(chunk)
    }
    assert.ok(firstChunks.some((chunk) => chunk.type === 'text-delta' && chunk.text === 'first settings value'))
    assert.equal(first.requests.length, 1)

    harness.setSettings({
      freeFallback: false,
      localLmStudio: {
        enabled: true,
        baseURL: second.baseURL,
        model: 'second-model',
        format: 'anthropic',
      },
    })
    await assert.rejects(
      () => adapter.resolveModel('vision-http', 'local-ollama/first-model'),
      /unknown model/,
    )
    await adapter.resolveModel('vision-http', 'local-lmstudio/second-model')
    const secondChunks = []
    for await (const chunk of adapter.stream({
      model: 'local-lmstudio/second-model',
      messages: messagesWithImages(['second']),
    })) {
      secondChunks.push(chunk)
    }
    assert.ok(secondChunks.some((chunk) => chunk.type === 'text-delta' && chunk.text === 'second settings value'))
    assert.equal(first.requests.length, 1, 'disabled Ollama must not keep its stale provider snapshot')
    assert.equal(second.requests.length, 1)
  } finally {
    await first.close()
    await second.close()
  }
})

test('vision_ocr propagates tool cancellation into an in-flight direct HTTP fallback', async () => {
  const config0 = {
    freeFallback: false,
    ocrEngine: 'vision',
    timeoutMs: 120000,
    visionTaskTimeoutMs: 120000,
    httpProviders: [{
      name: 'cancel-probe',
      baseURL: 'http://127.0.0.1:9/v1',
      model: 'cancel-vl',
      apiKeyEnv: '',
    }],
  }
  const harness = bootHarness(config0)
  const requestSignals = []
  let requestCount = 0
  let releaseStarted
  const requestStarted = new Promise((resolve) => { releaseStarted = resolve })
  const providerTransport = {
    async fetch(_input, init) {
      requestCount += 1
      requestSignals.push(init.signal)
      if (requestCount === 1) {
        releaseStarted()
        return new Promise((resolve, reject) => {
          const abort = () => reject(init.signal?.reason ?? new Error('provider request aborted'))
          if (init.signal?.aborted) abort()
          else init.signal?.addEventListener('abort', abort, { once: true })
        })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'RECOVERED' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  }
  apply(harness.ctx, runtimeFixtureConfig(config0), { providerTransport })
  const activate = harness.toolDefs.get('vision_activate')
  assert.ok(activate)
  await activate.execute({}, {})
  const ocr = harness.toolDefs.get('vision_ocr')
  assert.ok(ocr)

  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-ocr-cancel-'))
  const imagePath = path.join(workdir, 'source.png')
  writeFileSync(imagePath, PNG_BYTES)
  const controller = new AbortController()
  const session = { header: { cwd: workdir } }
  try {
    const pending = ocr.execute(
      { image: imagePath, engine: 'vision' },
      { signal: controller.signal, agent: { session } },
    )
    await requestStarted
    controller.abort(new Error('ocr turn cancelled'))
    await assert.rejects(pending, /ocr turn cancelled/)
    assert.equal(requestSignals[0]?.aborted, true)

    const recovered = JSON.parse(await ocr.execute(
      { image: imagePath, engine: 'vision' },
      { signal: new AbortController().signal, agent: { session } },
    ))
    assert.equal(recovered.engine, 'vision')
    assert.equal(recovered.text, 'RECOVERED')
    assert.equal(requestCount, 2, 'cancellation must not poison breaker or all-failed turn memory')
  } finally {
    rmSync(workdir, { recursive: true, force: true })
  }
})

test('vision_screenshot merges ambient and exec cancellation before OS capture', async () => {
  const ambient = new AbortController()
  const exec = new AbortController()
  exec.abort(new Error('desktop tool cancelled'))
  let captures = 0
  let artifactWrites = 0
  const tool = createDesktopScreenshotTool({
    current: () => ({ desktopScreenshot: true }),
    timeoutMs: () => 120000,
    async captureDesktop() {
      captures += 1
      return 'test'
    },
    async saveArtifact() {
      artifactWrites += 1
      return '/workspace/screenshot.png'
    },
    stringOutput: { type: 'string' },
    instantLocalStyle: () => 'structured',
  })

  await assert.rejects(
    runWithVisionTurnBudget(
      { signal: ambient.signal, deadlineAt: Date.now() + 120000 },
      () => tool.execute({}, { signal: exec.signal }),
    ),
    /desktop tool cancelled/,
  )
  assert.equal(captures, 0, 'a pre-aborted exec signal must not be hidden by a live ambient signal')
  assert.equal(artifactWrites, 0)
})

test('vision_screenshot aborts an in-flight capture and never publishes an artifact', async () => {
  const controller = new AbortController()
  let releaseStarted
  const captureStarted = new Promise((resolve) => { releaseStarted = resolve })
  let artifactWrites = 0
  const tool = createDesktopScreenshotTool({
    current: () => ({ desktopScreenshot: true }),
    timeoutMs: () => 120000,
    async captureDesktop(_target, _timeoutMs, signal) {
      releaseStarted()
      await new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason)
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      return 'test'
    },
    async saveArtifact() {
      artifactWrites += 1
      return '/workspace/screenshot.png'
    },
    stringOutput: { type: 'string' },
    instantLocalStyle: () => 'plain',
  })

  const pending = tool.execute({}, { signal: controller.signal })
  await captureStarted
  controller.abort(new Error('capture cancelled'))
  await assert.rejects(pending, /capture cancelled/)
  assert.equal(artifactWrites, 0)
})

test('vision_screenshot cancellation during identify prevents artifact publication', async () => {
  const controller = new AbortController()
  let releaseStarted
  const identifyStarted = new Promise((resolve) => { releaseStarted = resolve })
  let artifactWrites = 0
  let requestSignal
  const tool = createDesktopScreenshotTool({
    current: () => ({
      desktopScreenshot: true,
      localOllama: {
        enabled: true,
        baseURL: 'http://127.0.0.1:11434/v1',
        model: 'test-vl',
        format: 'openai',
      },
    }),
    timeoutMs: () => 120000,
    async captureDesktop(target) {
      writeFileSync(target, PNG_BYTES)
      return 'test'
    },
    async saveArtifact() {
      artifactWrites += 1
      return '/workspace/screenshot.png'
    },
    stringOutput: { type: 'string' },
    instantLocalStyle: () => 'plain',
    providerTransport: {
      async fetch(_input, init) {
        requestSignal = init.signal
        releaseStarted()
        return new Promise((resolve, reject) => {
          const abort = () => reject(init.signal.reason)
          if (init.signal?.aborted) abort()
          else init.signal?.addEventListener('abort', abort, { once: true })
        })
      },
    },
  })

  const pending = tool.execute({ identify: true }, { signal: controller.signal })
  await identifyStarted
  controller.abort(new Error('identify cancelled'))
  await assert.rejects(pending, /identify cancelled/)
  assert.equal(requestSignal?.aborted, true)
  assert.equal(artifactWrites, 0, 'identify cancellation must happen before artifact publication')
})

test('desktop capture forwards cancellation to macOS/Linux child processes without abort fallback', async () => {
  const mac = new AbortController()
  let releaseMac
  const macStarted = new Promise((resolve) => { releaseMac = resolve })
  let macOptions
  const macPending = captureDesktopPng('/tmp/mac.png', 120000, mac.signal, {
    platform: 'darwin',
    async execFileAsync(file, args, options) {
      assert.equal(file, 'screencapture')
      assert.deepEqual(args, ['-x', '-m', '/tmp/mac.png'])
      macOptions = options
      releaseMac()
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
      })
    },
  })
  await macStarted
  mac.abort(new Error('mac capture cancelled'))
  await assert.rejects(macPending, /mac capture cancelled/)
  assert.equal(macOptions.signal, mac.signal)

  const linux = new AbortController()
  const calls = []
  await captureDesktopPng('/tmp/linux.png', 120000, linux.signal, {
    platform: 'linux',
    async execFileAsync(file, _args, options) {
      calls.push({ file, signal: options.signal })
      if (file === 'import') throw new Error('import unavailable')
      return { stdout: '', stderr: '' }
    },
  })
  assert.deepEqual(calls.map((call) => call.file), ['import', 'scrot'])
  assert.ok(calls.every((call) => call.signal === linux.signal))

  const linuxAbort = new AbortController()
  const abortCalls = []
  await assert.rejects(
    captureDesktopPng('/tmp/linux-abort.png', 120000, linuxAbort.signal, {
      platform: 'linux',
      async execFileAsync(file) {
        abortCalls.push(file)
        linuxAbort.abort(new Error('linux capture cancelled'))
        throw linuxAbort.signal.reason
      },
    }),
    /linux capture cancelled/,
  )
  assert.deepEqual(abortCalls, ['import'], 'an aborted import must not fall through to scrot')
})

test('vision_screenshot is NOT registered until the user explicitly opts in (boot-time)', async () => {
  // Default (desktopScreenshot=false): the tool is absent from the model-
  // visible set entirely — a disabled default must not change the tool
  // schema / token / prefix cache.
  const disabled = bootHarness({})
  apply(disabled.ctx, runtimeFixtureConfig({}))
  const activate = disabled.toolDefs.get('vision_activate')
  assert.ok(activate, 'progressive mode should register vision_activate')
  await activate.execute({}, {})
  assert.equal(disabled.toolDefs.has('vision_screenshot'), false)
  assert.equal(runtimeFixtureConfig({}).progressiveTools, true,
    'legacy activation fixtures explicitly opt in; production stays default-off')
  assert.equal(Config({}).progressiveTools, false, 'production Core default must remain off')

  // Opted in at boot: the tool is registered and executable.
  const enabled = bootHarness({ desktopScreenshot: true })
  apply(enabled.ctx, runtimeFixtureConfig({ desktopScreenshot: true }))
  const activate2 = enabled.toolDefs.get('vision_activate')
  await activate2.execute({}, {})
  assert.equal(enabled.toolDefs.has('vision_screenshot'), true)
})

test('vision_screenshot really captures the desktop and writes a PNG artifact (darwin)', async (t) => {
  if (process.platform !== 'darwin') return t.skip('desktop capture test is macOS-only')
  const def = await mountVisionScreenshot({})
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-shot-'))
  try {
    let raw
    try {
      raw = await def.execute({}, { agent: { session: { header: { cwd: workdir } } } })
    } catch (error) {
      // 无屏幕 / 无录屏权限的环境（CI 等）：截图本身不可用，跳过而不是误报。
      return t.skip(`screencapture unavailable: ${error && error.message ? error.message : error}`)
    }
    const result = JSON.parse(raw)
    assert.ok(typeof result.path === 'string' && result.path.endsWith('.png'))
    assert.ok(result.bytes > 0)
    const file = readFileSync(result.path)
    assert.equal(file.subarray(0, 4).toString('hex'), '89504e47', 'artifact must be a real PNG')
  } finally {
    rmSync(workdir, { recursive: true, force: true })
  }
})

test('vision_screenshot identify=true drives the real local-ollama call end to end', async (t) => {
  if (process.platform !== 'darwin') return t.skip('desktop capture test is macOS-only')
  const server = await startFakeOpenAI(async () => chatOk('屏幕上有一个终端窗口'))
  const config0 = {
    localOllama: {
      enabled: true,
      baseURL: server.baseURL,
      model: 'test-vl',
      temperature: 0.5,
      top_p: 0.8,
    },
    instantDescribe: true,
    localDescribeStyle: 'structured',
    timeoutMs: 1000,
  }
  const def = await mountVisionScreenshot(config0)
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-shot-'))
  try {
    let raw
    try {
      raw = await def.execute({ identify: true }, { agent: { session: { header: { cwd: workdir } } } })
    } catch (error) {
      return t.skip(`screencapture unavailable: ${error && error.message ? error.message : error}`)
    }
    const result = JSON.parse(raw)
    assert.equal(result.identified, '屏幕上有一个终端窗口')
    assert.equal(result.identifiedBy, 'local-ollama')
    assert.ok(result.elapsedSec >= 1)
    assert.equal(result.identifyError, undefined)
    assert.equal(server.requests.length, 1)
    const sent = server.requests[0].body
    // 真实截屏字节进 base64 data URI + 结构化提示（instantLocalStyle）。
    const content = sent.messages[0].content
    assert.ok(content[0].image_url.url.startsWith('data:image/png;base64,'))
    assert.ok(content[1].text.includes('【初步判断】'))
    assert.equal(sent.temperature, 0.5)
    assert.equal(sent.top_p, 0.8)
  } finally {
    await server.close()
    rmSync(workdir, { recursive: true, force: true })
  }
})

test('vision_screenshot identify falls through from Ollama to LM Studio', async (t) => {
  if (process.platform !== 'darwin') return t.skip('desktop capture test is macOS-only')
  const ollamaBaseURL = await closedPortBaseURL()
  const lmStudio = await startFakeOpenAI(async () => chatOk('LM Studio 看到了桌面'))
  const def = await mountVisionScreenshot({
    localOllama: { enabled: true, baseURL: ollamaBaseURL, model: 'ollama-vl' },
    localLmStudio: { enabled: true, baseURL: lmStudio.baseURL, model: 'lm-vl' },
    timeoutMs: 1200,
  })
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-shot-'))
  try {
    let raw
    try {
      raw = await def.execute({ identify: true }, { agent: { session: { header: { cwd: workdir } } } })
    } catch (error) {
      return t.skip(`screencapture unavailable: ${error && error.message ? error.message : error}`)
    }
    const result = JSON.parse(raw)
    assert.equal(result.identified, 'LM Studio 看到了桌面')
    assert.equal(result.identifiedBy, 'local-lmstudio')
    assert.equal(result.identifyError, undefined)
    assert.equal(lmStudio.requests.length, 1)
  } finally {
    await lmStudio.close()
    rmSync(workdir, { recursive: true, force: true })
  }
})

test('vision_screenshot identify degrades gracefully when Ollama is down', async (t) => {
  if (process.platform !== 'darwin') return t.skip('desktop capture test is macOS-only')
  const baseURL = await closedPortBaseURL()
  const config0 = {
    localOllama: { enabled: true, baseURL, model: 'test-vl' },
    instantDescribe: true,
    localDescribeStyle: 'plain',
    timeoutMs: 1000,
  }
  const def = await mountVisionScreenshot(config0)
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-shot-'))
  try {
    let raw
    try {
      raw = await def.execute({ identify: true }, { agent: { session: { header: { cwd: workdir } } } })
    } catch (error) {
      return t.skip(`screencapture unavailable: ${error && error.message ? error.message : error}`)
    }
    const result = JSON.parse(raw)
    // 截图本身照常产出，identify 失败只写进 identifyError，不阻断。
    assert.ok(typeof result.path === 'string' && existsSync(result.path))
    assert.equal(result.identified, undefined)
    assert.ok(typeof result.identifyError === 'string' && result.identifyError.length > 0)
  } finally {
    rmSync(workdir, { recursive: true, force: true })
  }
})

test('vision_screenshot identify reports disabled localOllama without calling out', async (t) => {
  if (process.platform !== 'darwin') return t.skip('desktop capture test is macOS-only')
  const def = await mountVisionScreenshot({})
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-shot-'))
  try {
    let raw
    try {
      raw = await def.execute({ identify: true }, { agent: { session: { header: { cwd: workdir } } } })
    } catch (error) {
      return t.skip(`screencapture unavailable: ${error && error.message ? error.message : error}`)
    }
    const result = JSON.parse(raw)
    assert.equal(
      result.identifyError,
      'no local vision backend enabled (localOllama / localLmStudio); enable one to use identify',
    )
  } finally {
    rmSync(workdir, { recursive: true, force: true })
  }
})

// ── E. 视觉链降级：挂起的 provider 不得堵死后续兜底 ────────────────────────
// localOllama 开启时排在视觉链最前；它只挂连接不响应时，ECONNREFUSED 的
// 自动跳过帮不上忙——若整条链共享一个超时信号，第一个 provider 的挂起会
// 吃掉全部预算，云端兜底根本轮不到。期望：每个 provider 独立预算，挂起
// 的跳过、后面的继续答。
test('vision chain falls through from a hung local backend to the next local backend', async () => {
  const hang = await startFakeOpenAI(async (req) => {
    // 挂起 15s；客户端中止时（req close）立刻结束 handler。
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 15000)
      req.on('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    return chatOk('never')
  })
  const fast = await startFakeOpenAI(async () => chatOk('fast provider answered'))
  const config0 = {
    routing: true,
    freeFallback: false,
    localOllama: { enabled: true, baseURL: hang.baseURL, model: 'hang-vl' },
    localLmStudio: { enabled: true, baseURL: fast.baseURL, model: 'fast-vl' },
    // Local backends get independent anti-hang budgets (fair shares of the
    // task deadline), so a hung Ollama must still leave LM Studio a real
    // attempt. Regular providers keep main's per-call timeout semantics.
    timeoutMs: 10000,
    visionTaskTimeoutMs: 1200,
  }
  const { ctx, registrations, toolDefs } = bootHarness(config0)
  // Capture the plugin's logger after boot but before apply, so per-backend
  // call diagnostics can be asserted (regression: degenerate outputs used to
  // look like successes with no way to tell which backend produced them).
  const infos = []
  const warns = []
  ctx.logger = {
    info: (...args) => { infos.push(args) },
    warn: (...args) => { warns.push(args) },
    error() {},
  }
  apply(ctx, runtimeFixtureConfig(config0))
  // Route the chain's delegation through the registered adapters like a real
  // harness would (the stock mock stream is a no-op stub).
  ctx.llm.stream = async function* (options) {
    const registration = registrations.get(options.provider)
    if (registration === undefined || typeof registration.adapter.stream !== 'function') {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: `no adapter for ${options.provider}` } } }
      return
    }
    yield* registration.adapter.stream(options)
  }
  const activate = toolDefs.get('vision_activate')
  await activate.execute({}, {})
  const def = toolDefs.get('vision_describe')
  const workdir = mkdtempSync(path.join(tmpdir(), 'vr-chain-'))
  try {
    const pngPath = path.join(workdir, 'tiny.png')
    writeFileSync(pngPath, PNG_BYTES)
    const startedAt = Date.now()
    const text = await def.execute(
      { paths: [pngPath], question: 'what do you see' },
      { agent: { session: { header: { cwd: workdir } } } },
    )
    const elapsed = Date.now() - startedAt
    assert.equal(text, 'fast provider answered')
    assert.ok(hang.requests.length >= 1, 'the hanging local backend must have been tried')
    assert.ok(fast.requests.length >= 1, 'the next local backend must still get a real attempt')
    assert.ok(elapsed < 2500, `fallthrough should stay inside the shared task budget (took ${elapsed}ms)`)

    // Per-backend diagnostics: the successful call must name its backend,
    // content length and latency; the hung backend's fallthrough must be
    // logged with the backend key so degenerate/failed hops are traceable.
    const okLine = infos.find((args) => String(args[0]).includes('vision call') && String(args[0]).includes(' ok '))
    assert.ok(okLine, 'a per-backend ok diagnostic must be logged')
    assert.match(String(okLine[1]), /fast-vl/)
    assert.equal(okLine[2], 'fast provider answered'.length)
    const fallbackWarn = warns.find((args) => String(args[0]).includes('fallback'))
    assert.ok(fallbackWarn, 'the hung backend fallthrough must be logged as a warn')
    assert.match(String(fallbackWarn[1]), /hang-vl/)
    assert.equal(fallbackWarn[2], 'TIMEOUT')
  } finally {
    await hang.close()
    await fast.close()
    rmSync(workdir, { recursive: true, force: true })
  }
})

// #818: exercise the real registered vision_ground, not just a pure parser.
// The 1000px image is actually letterboxed before the model request, then the
// accepted box is mapped to canonical source pixels without guessing its space.
async function runIssue818Grounding(replies, verify) {
  const width = 900
  const height = 520
  const home = mkdtempSync(path.join(tmpdir(), 'vr-ground-818-'))
  const image = path.join(home, 'source.png')
  const bytes = await sharp({ create: {
    width, height, channels: 3, background: { r: 248, g: 248, b: 248 },
  } }).png().toBuffer()
  writeFileSync(image, bytes)
  const config = {
    freeFallback: false, cache: false, timeoutMs: 7000, visionTaskTimeoutMs: 7000,
    httpProviders: [{ name: 'fixture-ground', baseURL: 'http://127.0.0.1:9/v1', model: 'fixture-vl', apiKeyEnv: '' }],
  }
  const harness = bootHarness(config)
  const requests = []
  const providerTransport = { async fetch(_url, init) {
    requests.push(JSON.parse(init.body))
    const answer = replies[requests.length - 1] ?? replies[replies.length - 1]
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  } }
  const framedCtx = contextWithGroundingCoordinateFrame(harness.ctx, {
    core: {
      isAttachmentIdInput: () => false,
      artifactStemOf: () => 'fixture-ground',
    },
    config,
  })
  try {
    apply(framedCtx, runtimeFixtureConfig(config), { providerTransport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const tool = harness.toolDefs.get('vision_ground')
    const args = { image, target: 'the Save changes button', annotate: false }
    const exec = { agent: { session: { header: { cwd: home } } } }
    await verify({ tool, args, exec, requests, width, height })
    const { readdirSync } = await import('node:fs')
    const leftovers = readdirSync(path.join(home, '.dsh-vision-router', 'artifacts'))
      .filter((name) => name.includes('.grounding-frame-'))
    assert.deepEqual(leftovers, [], 'internal letterbox frame is cleaned after any outcome')
  } finally { rmSync(home, { recursive: true, force: true }) }
}

test('issue #818: near-JSON ground output resolves from the real 1000px frame in one backend call', async () => {
  const frame = createGroundingFrame(900, 520)
  const sourceBox = { x1: 34, y1: 84, x2: 171, y2: 117 }
  const f = sourceBoxToGroundingFrame(sourceBox, frame)
  await runIssue818Grounding([
    `{"x1":${Math.round(f.x1)},"y1:${Math.round(f.y1)}","x2":${Math.round(f.x2)},"y2":${Math.round(f.y2)}"}`,
  ], async ({ tool, args, exec, requests }) => {
    const result = JSON.parse(await tool.execute(args, exec))
    assert.equal(requests.length, 1)
    for (const k of ['x1', 'y1', 'x2', 'y2']) {
      assert.ok(Math.abs(result[k] - sourceBox[k]) <= 2, `${k}: ${result[k]}`)
    }
    assert.equal(result.width, 900)
    assert.equal(result.height, 520)
    assert.match(JSON.stringify(requests[0]), /BLACK padding/)
    assert.match(JSON.stringify(requests[0]), /Only x=\[0,1000\] and y=\[211,789\]/)
  })
})

test('issue #818: padding-only first box triggers one corrected call, never a wrong published coordinate', async () => {
  const frame = createGroundingFrame(900, 520)
  const sourceBox = { x1: 34, y1: 84, x2: 171, y2: 117 }
  const valid = sourceBoxToGroundingFrame(sourceBox, frame)
  await runIssue818Grounding([
    '{"x1":45,"y1":0,"x2":180,"y2":36}',
    JSON.stringify(Object.fromEntries(Object.entries(valid).map(([k, v]) => [k, Math.round(v)]))),
  ], async ({ tool, args, exec, requests }) => {
    const result = JSON.parse(await tool.execute(args, exec))
    assert.equal(requests.length, 2, 'exactly one retry')
    assert.match(JSON.stringify(requests[1]), /letterbox padding/)
    assert.match(JSON.stringify(requests[1]), /Save changes button/)
    for (const k of ['x1', 'y1', 'x2', 'y2']) {
      assert.ok(Math.abs(result[k] - sourceBox[k]) <= 2, `${k}: ${result[k]}`)
    }
  })
})

test('issue #818: two off-frame boxes fail closed after exactly one correction', async () => {
  await runIssue818Grounding([
    '{"x1":45,"y1":0,"x2":180,"y2":36}',
    '{"x1":1074,"y1":900,"x2":1538,"y2":1115}',
  ], async ({ tool, args, exec, requests }) => {
    await assert.rejects(tool.execute(args, exec), /no valid bounding box after one correction/)
    assert.equal(requests.length, 2, 'no unbounded model retry')
  })
})

// ── E. 深看工具挂载的所有权与失败回滚 ─────────────────────────────────────
test('deep tool mounting owns every registration and rolls back a partial failure', async () => {
  const harness = bootHarness({ progressiveTools: true })
  const effects = []
  let registered = 0
  let failAt = Number.POSITIVE_INFINITY
  harness.ctx.tools.register = (def) => {
    registered += 1
    if (registered === failAt) throw new Error('registrar refused')
    harness.toolDefs.set(def.name, def)
    return () => {
      if (harness.toolDefs.get(def.name) === def) harness.toolDefs.delete(def.name)
    }
  }
  harness.ctx.effect = (fn) => {
    const dispose = typeof fn === 'function' ? fn() : undefined
    effects.push(dispose)
    return dispose
  }
  apply(harness.ctx, runtimeFixtureConfig({ progressiveTools: true }))

  const activate = harness.toolDefs.get('vision_activate')
  assert.ok(activate, 'progressive mode should register vision_activate')
  const baseline = harness.toolDefs.size

  failAt = registered + 3
  await assert.rejects(() => activate.execute({}, {}), /registrar refused/)
  assert.equal(harness.toolDefs.size, baseline, 'a partial mount must be rolled back')
  assert.ok(harness.toolDefs.has('vision_activate'), 'rollback must not unmount the bootstrap tool')

  failAt = Number.POSITIVE_INFINITY
  const message = await activate.execute({}, {})
  assert.match(String(message), /已挂载/)
  assert.ok(harness.toolDefs.has('vision_describe'), 'retry after rollback must mount the full set')
  assert.ok(harness.toolDefs.size > baseline)

  for (const dispose of effects.reverse()) {
    if (typeof dispose === 'function') await dispose()
  }
  assert.equal(harness.toolDefs.size, 0, 'disposing the fiber must unmount every registered tool')
})

test('vision_describe cancellation does not poison same-session backend failure memory or retries', async () => {
  const config = {
    freeFallback: false,
    cache: false,
    timeoutMs: 120000,
    visionTaskTimeoutMs: 120000,
    httpProviders: [{
      name: 'abort-then-recover',
      baseURL: 'http://127.0.0.1:9/v1',
      model: 'vision-model',
      apiKeyEnv: '',
    }],
  }
  const harness = bootHarness(config)
  let requestCount = 0
  let firstSignal
  let releaseRequest
  const requestStarted = new Promise(resolve => { releaseRequest = resolve })
  const providerTransport = {
    async fetch(_url, init) {
      requestCount++
      if (requestCount === 1) {
        firstSignal = init.signal
        releaseRequest()
        return new Promise((_, reject) => {
          const onAbort = () => reject(init.signal?.reason ?? new Error('provider aborted'))
          if (init.signal?.aborted) onAbort()
          else init.signal?.addEventListener('abort', onAbort, { once: true })
        })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'RECOVERED_AFTER_CANCEL' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-describe-cancel-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  const session = { header: { cwd: home } }
  try {
    apply(installVisionToolRuntimeBoundary(harness.ctx, config), runtimeFixtureConfig(config), { providerTransport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const describe = harness.toolDefs.get('vision_describe')
    const controller = new AbortController()
    const task = describe.execute({ paths: [img], question: 'What is visible?' },
      { signal: controller.signal, agent: { session } })
    await Promise.race([requestStarted, new Promise((_,reject)=>setTimeout(()=>reject(new Error('first fetch never started')),2500))])
    controller.abort()
    await assert.rejects(task, /abort/i)
    assert.equal(firstSignal?.aborted, true)
    await new Promise(resolve=>setTimeout(resolve,100))
    const recovered = await describe.execute({ paths: [img], question: 'What is visible?' },
      { signal: new AbortController().signal, agent: { session } })
    assert.equal(recovered, 'RECOVERED_AFTER_CANCEL')
    assert.equal(requestCount, 2, 'cancellation must not mark the vision provider failed for this session')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('vision_describe 550 then user abort does not turn a healthy later retry into a circuit lock', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 120000, visionTaskTimeoutMs: 120000,
    httpProviders: [
      { name: 'server-550', baseURL: 'http://127.0.0.1:9/v1', model: 'fail', apiKeyEnv: '' },
      { name: 'cancel-pending', baseURL: 'http://127.0.0.1:9/v1', model: 'recover', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let count = 0
  let signalStarted
  const pendingStarted = new Promise(resolve => { signalStarted = resolve })
  const transport = {
    async fetch(_url, init) {
      count += 1
      if (count === 1) return new Response('provider 550', { status: 550 })
      if (count === 2) {
        signalStarted()
        return new Promise((_, reject) => {
          const onAbort = () => reject(init.signal?.reason ?? new Error('request aborted'))
          if (init.signal?.aborted) onAbort()
          else init.signal?.addEventListener('abort', onAbort, { once: true })
        })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'RESTORED_BACKEND_ANSWER' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-550-then-cancel-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  const session = { header: { cwd: home } }
  const args = { paths: [img], question: 'What is visible?' }
  try {
    apply(installVisionToolRuntimeBoundary(harness.ctx, config), runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const describe = harness.toolDefs.get('vision_describe')
    const ctrl = new AbortController()
    const first = describe.execute(args, { signal: ctrl.signal, agent: { session } })
    await Promise.race([pendingStarted, new Promise((_,reject) => setTimeout(()=>reject(new Error('second backend not reached')),2500))])
    ctrl.abort()
    await assert.rejects(first, /abort/i)
    await new Promise(resolve=>setTimeout(resolve,100))
    const result = await describe.execute(args, { signal: new AbortController().signal, agent: { session } })
    assert.equal(result, 'RESTORED_BACKEND_ANSWER')
    assert.equal(count, 3)
  } finally { rmSync(home, { recursive:true, force:true }) }
})

test('vision_describe genuine consecutive 550 and 503 keeps all-failed state for the same turn', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 120000, visionTaskTimeoutMs: 120000,
    httpProviders: [
      { name: 'server-550', baseURL: 'http://127.0.0.1:9/v1', model: 'fail1', apiKeyEnv: '' },
      { name: 'server-503', baseURL: 'http://127.0.0.1:9/v1', model: 'fail2', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let count = 0
  const transport = { async fetch() {
    count++
    return new Response('unavailable', { status: count === 1 ? 550 : 503 })
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-genuine-server-failures-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  const session = { header: { cwd: home } }
  const args = { paths: [img], question: 'What is visible?' }
  try {
    apply(installVisionToolRuntimeBoundary(harness.ctx, config), runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const describe = harness.toolDefs.get('vision_describe')
    const first = JSON.parse(await describe.execute(args, { agent: { session } }))
    assert.equal(first.ok, false)
    assert.equal(count, 2)
    const repeat = JSON.parse(await describe.execute(args, { agent: { session } }))
    assert.equal(repeat.code, 'VISION_BACKEND_UNAVAILABLE_THIS_TURN')
    assert.equal(count, 2, 'genuine server failures must still avoid repeated backend requests this turn')
  } finally { rmSync(home, { recursive:true, force:true }) }
})


test('issue #791: two server failures cannot leave the last HTTP model silent for the whole default-sized task', async () => {
  // A scaled 2s budget simulates 120s defaults without burning two minutes.
  // Pre-fix the third model consumes the entire remaining budget; post-fix
  // a repeatedly failing SERVER chain returns a structured failure promptly.
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2000, visionTaskTimeoutMs: 2000,
    httpProviders: [
      { name: 'first-550', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'second-503', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
      { name: 'third-silent', baseURL: 'http://127.0.0.1:9/v1', model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  let lastAborted = false
  const transport = { async fetch(_url, init) {
    requests++
    if (requests <= 2) return new Response('server unavailable', { status: requests === 1 ? 550 : 503 })
    return new Promise((_, reject) => {
      const onAbort = () => {
        lastAborted = true
        reject(init.signal?.reason ?? new Error('timeout'))
      }
      if (init.signal?.aborted) onAbort()
      else init.signal?.addEventListener('abort', onAbort, { once: true })
    })
  }}
  const home = mkdtempSync(path.join(tmpdir(), 'vr-server-chain-stall-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const start = Date.now()
    const result = JSON.parse(await harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is visible?',
    }, { agent: { session: { header: { cwd: home } } } }))
    const elapsedMs = Date.now() - start
    assert.equal(requests, 3)
    assert.equal(lastAborted, true)
    assert.equal(result.ok, false)
    assert.ok(elapsedMs < 1500,
      'two HTTP 5xx responses followed by a silent last model must not consume the full 2s task budget: ' + elapsedMs)
  } finally { rmSync(home, { recursive: true, force: true }) }
})




test('issue #791: real loopback HTTP 550 to 503 to a silent socket ends in structured failure', async () => {
  const server = await startFakeOpenAI(async (_req, _body, nth) => {
    if (nth === 1) return { status: 550, body: '{"error":"synthetic server 550"}' }
    if (nth === 2) return { status: 503, body: '{"error":"synthetic server 503"}' }
    return new Promise(() => {}) // accepted HTTP request, no response headers
  })
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2000, visionTaskTimeoutMs: 2000,
    httpProviders: [
      { name: 'wire-550', baseURL: server.baseURL, model: 'a', apiKeyEnv: '' },
      { name: 'wire-503', baseURL: server.baseURL, model: 'b', apiKeyEnv: '' },
      { name: 'wire-silent', baseURL: server.baseURL, model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  const home = mkdtempSync(path.join(tmpdir(), 'vr-550-503-wire-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  let timer
  try {
    apply(harness.ctx, runtimeFixtureConfig(config))
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const start = Date.now()
    const actual = harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is visible?',
    }, { agent: { session: { header: { cwd: home } } } })
    const failure = JSON.parse(await Promise.race([
      actual,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('real HTTP silent third backend exceeded 1500ms')), 1500)
      }),
    ]).finally(() => clearTimeout(timer)))
    assert.equal(failure.ok, false)
    assert.equal(server.requests.length, 3)
    assert.ok(Date.now() - start < 1500)
  } finally {
    clearTimeout(timer)
    await server.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('issue #791 unbranded HTTP 550 and 503 still bound a silent final fallback', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2000, visionTaskTimeoutMs: 2000,
    httpProviders: [
      { name: 'adapter-550-text', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'adapter-503-text', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
      { name: 'adapter-last-silent', baseURL: 'http://127.0.0.1:9/v1', model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  const transport = { async fetch() {
    requests += 1
    if (requests === 1) throw new Error('HTTP 550 upstream gateway rejected the visual request')
    if (requests === 2) throw new Error('request failed with status code 503')
    return new Promise(() => {}) // third-party transport ignores AbortSignal forever
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-unbranded-server-status-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  let timer
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const start = Date.now()
    const resultPromise = harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'Describe the image.',
    }, { agent: { session: { header: { cwd: home } } } })
    const result = JSON.parse(await Promise.race([
      resultPromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('unbranded 5xx chain took more than 1500ms')), 1500)
      }),
    ]).finally(() => clearTimeout(timer)))
    assert.equal(requests, 3)
    assert.equal(result.ok, false)
    assert.ok(Date.now() - start < 1500)
  } finally {
    clearTimeout(timer)
    rmSync(home, { recursive: true, force: true })
  }
})

test('issue #791: a noncooperative third HTTP transport cannot ignore the post-5xx budget', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2000, visionTaskTimeoutMs: 2000,
    httpProviders: [
      { name: 'server-550', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'server-503', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
      { name: 'ignores-abort', baseURL: 'http://127.0.0.1:9/v1', model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  let thirdSignal
  const transport = { async fetch(_url, init) {
    requests++
    if (requests <= 2) return new Response('unavailable', { status: requests === 1 ? 550 : 503 })
    thirdSignal = init.signal
    return new Promise(() => {}) // intentionally ignores AbortSignal
  }}
  const home = mkdtempSync(path.join(tmpdir(), 'vr-ignores-abort-server-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const start = Date.now()
    let timer
    const outcome = harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is visible?',
    }, { agent: { session: { header: { cwd: home } } } })
    const failure = JSON.parse(await Promise.race([
      outcome,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('noncooperative transport did not settle within 1500ms')), 1500)
      }),
    ]).finally(() => clearTimeout(timer)))
    const elapsed = Date.now() - start
    assert.equal(requests, 3)
    assert.equal(thirdSignal?.aborted, true)
    assert.equal(failure.ok, false)
    assert.ok(elapsed < 1500, 'noncooperative HTTP transport exceeded outage recovery budget: ' + elapsed)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('issue #791: a single 550 must not truncate a legitimately slow healthy second HTTP model', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2400, visionTaskTimeoutMs: 2400,
    httpProviders: [
      { name: 'server-550', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'slow-but-valid', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  const transport = { async fetch() {
    requests++
    if (requests === 1) return new Response('server unavailable', { status: 550 })
    await new Promise(resolve => setTimeout(resolve, 850))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'VALID_SLOW_SECOND_BACKEND' } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-one-server-failure-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const result = await harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is visible?',
    }, { agent: { session: { header: { cwd: home } } } })
    assert.equal(result, 'VALID_SLOW_SECOND_BACKEND')
    assert.equal(requests, 2)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('issue #791: healthy third HTTP model still answers after 550 and 503', async () => {
  const config = {
    freeFallback: false, cache: false, timeoutMs: 2000, visionTaskTimeoutMs: 2000,
    httpProviders: [
      { name: 'server-550', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'server-503', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
      { name: 'healthy-third', baseURL: 'http://127.0.0.1:9/v1', model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  const transport = { async fetch() {
    requests++
    if (requests <= 2) return new Response('server unavailable', { status: requests === 1 ? 550 : 503 })
    await new Promise(resolve => setTimeout(resolve, 70))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'THIRD_BACKEND_OK_AFTER_550_503' } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-three-server-recovery-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const result = await harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is visible?',
    }, { agent: { session: { header: { cwd: home } } } })
    assert.equal(result, 'THIRD_BACKEND_OK_AFTER_550_503')
    assert.equal(requests, 3)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('vision_describe reserves a real attempt for later HTTP fallback when first backend never responds', async () => {
  const config = {
    freeFallback: false, cache: false,
    timeoutMs: 3000, visionTaskTimeoutMs: 1200,
    httpProviders: [
      { name: 'first-hangs', baseURL: 'http://127.0.0.1:9/v1', model: 'slow', apiKeyEnv: '' },
      { name: 'second-works', baseURL: 'http://127.0.0.1:9/v1', model: 'fast', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let attempts = 0
  const transport = {
    async fetch(_url, init) {
      attempts += 1
      if (attempts === 1) return new Promise((_, reject) => {
        const onAbort = () => reject(init.signal?.reason ?? new Error('timeout'))
        if (init.signal?.aborted) onAbort()
        else init.signal?.addEventListener('abort', onAbort, { once: true })
      })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'SECOND_HTTP_VISUAL_RESPONSE' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-http-fallback-time-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const result = await harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is pictured?',
    }, { agent: { session: { header: { cwd: home } } } })
    assert.equal(result, 'SECOND_HTTP_VISUAL_RESPONSE')
    assert.equal(attempts, 2, 'the healthy second HTTP backend must receive an actual request')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('single HTTP vision provider retains full shared-budget chance for a slow valid answer', async () => {
  const config = {
    freeFallback: false, cache: false,
    timeoutMs: 3000, visionTaskTimeoutMs: 1200,
    httpProviders: [
      { name: 'slow-valid', baseURL: 'http://127.0.0.1:9/v1', model: 'legit', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  const transport = { async fetch() {
    await new Promise(resolve => setTimeout(resolve, 800))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'SLOW_VALID_VISUAL_RESPONSE' } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-single-http-time-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const result = await harness.toolDefs.get('vision_describe').execute({
      paths: [img], question: 'What is pictured?',
    }, { agent: { session: { header: { cwd: home } } } })
    assert.equal(result, 'SLOW_VALID_VISUAL_RESPONSE')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('vision_ocr vision-engine reserves later HTTP fallback after first backend stalls', async () => {
  const config = {
    freeFallback: false, cache: false, ocrEngine: 'vision',
    timeoutMs: 3000, visionTaskTimeoutMs: 1200, ocrTimeoutMs: 1200,
    httpProviders: [
      { name: 'ocr-hangs', baseURL: 'http://127.0.0.1:9/v1', model: 'slow', apiKeyEnv: '' },
      { name: 'ocr-works', baseURL: 'http://127.0.0.1:9/v1', model: 'fast', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  const providerTransport = {
    async fetch(_url, init) {
      requests++
      if (requests === 1) return new Promise((_, reject) => {
        const onAbort = () => reject(init.signal?.reason ?? new Error('timeout'))
        if (init.signal?.aborted) onAbort()
        else init.signal?.addEventListener('abort', onAbort, { once: true })
      })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OCR_FALLBACK_TEXT' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-ocr-http-budget-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const tool = harness.toolDefs.get('vision_ocr')
    const parsed = JSON.parse(await tool.execute({ image: img, engine: 'vision' },
      { agent: { session: { header: { cwd: home } } } }))
    assert.equal(parsed.text, 'OCR_FALLBACK_TEXT')
    assert.equal(requests, 2, 'vision OCR must try the healthy second HTTP provider')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('issue #791 a silent HTTP transport cannot hang vision_ocr after two 5xx', async () => {
  const config = {
    freeFallback: false, cache: false, ocrEngine: 'vision',
    timeoutMs: 2000, visionTaskTimeoutMs: 2000, ocrTimeoutMs: 2000,
    httpProviders: [
      { name: 'ocr-first-550', baseURL: 'http://127.0.0.1:9/v1', model: 'a', apiKeyEnv: '' },
      { name: 'ocr-second-503', baseURL: 'http://127.0.0.1:9/v1', model: 'b', apiKeyEnv: '' },
      { name: 'ocr-third-silent', baseURL: 'http://127.0.0.1:9/v1', model: 'c', apiKeyEnv: '' },
    ],
  }
  const harness = bootHarness(config)
  let requests = 0
  const transport = { async fetch() {
    requests += 1
    if (requests === 1) throw new Error('HTTP 550 upstream gateway rejected the visual request')
    if (requests === 2) throw new Error('request failed with status code 503')
    return new Promise(() => {}) // third-party transport ignores AbortSignal forever
  } }
  const home = mkdtempSync(path.join(tmpdir(), 'vr-ocr-silent-'))
  const img = path.join(home, 'small.png')
  writeFileSync(img, PNG_BYTES)
  let timer
  try {
    apply(harness.ctx, runtimeFixtureConfig(config), { providerTransport: transport })
    await harness.toolDefs.get('vision_activate').execute({}, {})
    const result = JSON.parse(await Promise.race([
      harness.toolDefs.get('vision_ocr').execute({ image: img, engine: 'vision' },
        { agent: { session: { header: { cwd: home } } } }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('vision_ocr hung on a silent HTTP transport')), 1500)
      }),
    ]).finally(() => clearTimeout(timer)))
    assert.equal(requests, 3)
    assert.equal(result.ok, false)
  } finally { clearTimeout(timer); rmSync(home, { recursive: true, force: true }) }
})

test('normal screenshot: two HTTP providers receive identical canonical image bytes with one Host attachment read', async () => {
  const first=await startFakeOpenAI(async()=>({status:503,body:'temporarily unavailable'}))
  const second=await startFakeOpenAI(async()=>chatOk('SCREENSHOT_FALLBACK_OK'))
  const screenshot=readFileSync(new URL('../assets/dsh-conversation-image-qa.png',import.meta.url))
  const config={freeFallback:false,cache:false,downscale:false,timeoutMs:5000,visionTaskTimeoutMs:10000,
    httpProviders:[
      {name:'screenshot-first',baseURL:first.baseURL,model:'vision-first',apiKeyEnv:''},
      {name:'screenshot-second',baseURL:second.baseURL,model:'vision-second',apiKeyEnv:''}
    ]}
  const harness=bootHarness(config)
  let reads=0
  harness.ctx.get('attachments').readImage=async()=>{reads++;return {data:screenshot,ref:{mediaType:'image/png'}}}
  const home=mkdtempSync(path.join(tmpdir(),'vr-screenshot-fallback-'))
  const file=path.join(home,'screenshot.png')
  writeFileSync(file,screenshot)
  try {
    apply(harness.ctx,runtimeFixtureConfig(config))
    await harness.toolDefs.get('vision_activate').execute({},{})
    const started=performance.now()
    const result=await harness.toolDefs.get('vision_describe').execute({paths:[file],question:'What is visible?'},{agent:{session:{header:{cwd:home}}}})
    assert.equal(result,'SCREENSHOT_FALLBACK_OK')
    assert.equal(first.requests.length,1)
    assert.equal(second.requests.length,1)
    assert.equal(reads,1)
    assert.deepEqual(first.requests[0].body.messages,second.requests[0].body.messages)
    const url=second.requests[0].body.messages[0].content.find(block=>block.type==='image_url').image_url.url
    assert.equal(url,'data:image/png;base64,'+screenshot.toString('base64'))
    console.log('DVR_SCREENSHOT_FALLBACK',JSON.stringify({bytes:screenshot.byteLength,providers:2,attachmentReads:reads,elapsedMs:performance.now()-started}))
  } finally {await first.close();await second.close();rmSync(home,{recursive:true,force:true})}
})
