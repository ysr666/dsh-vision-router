import { test } from 'node:test'
import { lmStudioNativeOutcomeCases } from './fixtures/vision-http-lmstudio-native-outcomes.mjs'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import path from 'node:path'
import sharp from 'sharp'
import { parseVersionComparator } from '../lib/version-range.js'
import { postServerOutageBudgetMs } from '../lib/core-primitives.js'
import { VISION_SUCCESS_GUIDANCE, visionDescribeSuccessContext } from '../lib/vision-evidence-guidance.js'
import { directSessionAffinityHeaders, sessionIdentityOf, wireSessionAffinityId } from '../lib/session-affinity.js'
import { currentVisionSessionAffinityId } from '../lib/session-affinity-runtime.js'
import { createSessionVisionStateStore } from '../lib/session-vision-state.js'
import {
  mediaTypeOf,
  sniffMediaType,
  isAttachmentIdInput,
  artifactStemOf,
  boxesToSvg,
  annotateBoxesBuffer,
  visionDetectInstruction,
  describeStructuredInstruction,
  normalizeDetectResult,
  normalizeDescribeResult,
  posterizeSvgColor,
  basenameOf,
  blocksHaveImage,
  eventHasImage,
  classifyFailure,
  createChunkAssembler,
  providersOf,
  rewriteImageBlocks,
  rewriteImagesDeep,
  sanitizeToolResultImages,
  sanitizeToolResultMessage,
  planToolResultImageShadows,
  toolImageMarker,
  deepFreezeLocal,
  collectEventAttachmentRefs,
  parseVersionParts,
  versionSatisfies,
  looksLikeVisionModel,
  looksLikeNonGenerativeVisionModel,
  decideVisionBackendCapability,
  resolveChannelBridgeTransport,
  renderVisionPresent,
  extractJson,
  createCache,
  downscaleImage,
  toOpenAIContent,
  toRealPath,
  chromiumCandidates,
  callOpenAICompatible,
  cacheKeyFor,
  adapterAvailable,
  httpProvidersOf,
  DEFAULT_HTTP_PROVIDERS,
  httpProviderFallbackWeight,
  weightedFallbackBudget,
  reverseRouteTarget,
  stripImageBlocks,
  replaceImageBlocksWithMemory,
  rewriteHistoryImages,
  dedupeHttpProviders,
  collectImageBlocks,
  lastUserText,
  switchRoute,
  hostMatchesAny,
  DEFAULT_PROXY_HOSTS,
  createStealthAdapter,
  estimateTokens,
  estimateMessages,
  trimMessagesToBudget,
  parseBox,
  longOcrWindows,
  computePixelDiff,
  renderDiffHeatmap,
  quantizeColors,
  boxToSvg,
  floodFillBackground,
  bitmapOfGray,
  posterizeSvg,
  apply,
  Config,
} from '../index.js'

test('sniffMediaType detects formats from magic bytes', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  assert.equal(sniffMediaType(png), 'image/png')
  const jpeg = Buffer.from('ffd8ffe000104a464946000101000001', 'hex')
  assert.equal(sniffMediaType(jpeg), 'image/jpeg')
  const webp = Buffer.from('524946461200000057454250565038', 'hex')
  assert.equal(sniffMediaType(webp), 'image/webp')
  const gif = Buffer.from('474946383961000000000000000000', 'hex')
  assert.equal(sniffMediaType(gif), 'image/gif')
  assert.equal(sniffMediaType(Buffer.from('000102030405060708090a0b', 'hex')), undefined)
  assert.equal(sniffMediaType(Buffer.alloc(4)), undefined)
})

test('mediaTypeOf maps extensions', () => {
  assert.equal(mediaTypeOf('/a/b.PNG'), 'image/png')
  assert.equal(mediaTypeOf('x.jpeg'), 'image/jpeg')
  assert.equal(mediaTypeOf('x.jpg'), 'image/jpeg')
  assert.equal(mediaTypeOf('x.webp'), 'image/webp')
  assert.equal(mediaTypeOf('x.gif'), 'image/gif')
  assert.equal(mediaTypeOf('x.tiff'), undefined)
  assert.equal(mediaTypeOf('x.heic'), undefined)
  assert.equal(mediaTypeOf('noext'), undefined)
})

test('basenameOf returns the last path segment', () => {
  assert.equal(basenameOf('/a/b/c.png'), 'c.png')
  assert.equal(basenameOf('c.png'), 'c.png')
})

test('blocksHaveImage detects image blocks and nested tool results', () => {
  assert.equal(blocksHaveImage([]), false)
  assert.equal(blocksHaveImage([{ type: 'text', text: 'hi' }]), false)
  assert.equal(blocksHaveImage([{ type: 'image' }]), true)
  assert.equal(blocksHaveImage([{ type: 'tool-result', content: [{ type: 'image' }] }]), true)
  assert.equal(
    blocksHaveImage([{ type: 'tool-result', content: [{ type: 'text', text: 'nope' }] }]),
    false,
  )
  assert.equal(blocksHaveImage('not an array'), false)
  assert.equal(blocksHaveImage(undefined), false)
})

test('eventHasImage scans the three known event shapes', () => {
  assert.equal(eventHasImage({ data: { content: [{ type: 'image' }] } }), true)
  assert.equal(eventHasImage({ data: { message: { content: [{ type: 'image' }] } } }), true)
  assert.equal(
    eventHasImage({ data: { inserted: [{ content: [{ type: 'text', text: 'x' }] }] } }),
    false,
  )
  assert.equal(eventHasImage({ data: { inserted: [{ content: [{ type: 'image' }] }] } }), true)
  assert.equal(eventHasImage({ data: {} }), false)
  assert.equal(eventHasImage({}), false)
  assert.equal(eventHasImage(undefined), false)
})

test('classifyFailure recognizes the provider failure vocabulary', () => {
  assert.equal(classifyFailure('This model is not available in your region.'), 'region')
  assert.equal(
    classifyFailure('The request is prohibited due to a violation of provider Terms Of Service.'),
    'tos',
  )
  assert.equal(classifyFailure('Insufficient credits: balance 0'), 'quota')
  assert.equal(classifyFailure('402 Payment Required'), 'quota')
  assert.equal(classifyFailure('429 rate limited'), 'rate-limit')
  assert.equal(classifyFailure('fetch failed ECONNREFUSED'), 'network')
  assert.equal(classifyFailure('something entirely different'), 'other')
})

test('chunk assembler builds text from the raw chunk protocol', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'hel' })
  a.push({ type: 'text-delta', index: 0, text: 'lo' })
  a.push({ type: 'block-start', index: 1, blockType: 'reasoning' })
  a.push({ type: 'reasoning-delta', index: 1, text: 'ignored' })
  a.push({ type: 'usage', usage: {} })
  a.push({ type: 'finish', reason: { kind: 'stop' } })
  assert.equal(a.finish(), 'hello')
})

test('chunk assembler preserves interleaved blocks and historical completion metadata', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'hel' })
  a.push({ type: 'block-start', index: 1, blockType: 'reasoning' })
  a.push({ type: 'reasoning-delta', index: 1, text: 'ordinary reasoning' })
  a.push({ type: 'text-delta', index: 0, text: 'lo' })
  a.push({ type: 'block-end', index: 0, block: { text: 'hello' } })
  a.push({ type: 'finish', reason: { kind: 'stop' } })
  assert.equal(a.finish(), 'hello')
})

test('chunk assembler keeps the completed text block for a consistent block type', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'hel' })
  a.push({ type: 'block-end', index: 0, block: { type: 'text', text: 'hello' } })
  a.push({ type: 'finish', reason: { kind: 'stop' } })
  assert.equal(a.finish(), 'hello')
})

test('chunk assembler rejects an inconsistent terminal block type from an adapter', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'partial' })
  assert.throws(() => a.push({ type: 'block-end', index: 0, block: { type: 'image' } }), /block type mismatch/)
})

test('chunk assembler rejects a text delta assigned to a non-text block', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'image' })
  assert.throws(() => a.push({ type: 'text-delta', index: 0, text: 'placeholder' }), /block type mismatch/)
})

test('chunk assembler keeps partial text on max-tokens', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'partial' })
  a.push({ type: 'finish', reason: { kind: 'max-tokens' } })
  assert.equal(a.finish(), 'partial')
})

test('chunk assembler rejects an incomplete stream at EOF', () => {
  const a = createChunkAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'partial' })
  assert.throws(() => a.finish(), /ended without terminal finish/)
})

test('chunk assembler rejects legacy error or aborted terminals without details', () => {
  for (const type of ['error', 'aborted']) {
    const a = createChunkAssembler()
    a.push({ type: 'block-start', index: 0, blockType: 'text' })
    a.push({ type: 'text-delta', index: 0, text: 'partial' })
    a.push({ type })
    assert.throws(() => a.finish(), new RegExp(type))
  }
})

test('chunk assembler throws the failure message carried by the finish chunk', () => {
  const a = createChunkAssembler()
  a.push({
    type: 'finish',
    reason: { kind: 'error', failure: { message: 'Insufficient credits', code: 'QUOTA' } },
  })
  assert.throws(() => a.finish(), { message: 'Insufficient credits', code: 'QUOTA' })
})

test('chunk assembler throws on unexpected finish kinds', () => {
  const a = createChunkAssembler()
  a.push({ type: 'finish', reason: { kind: 'weird' } })
  assert.throws(() => a.finish(), /weird/)
})

test('chunk assembler ignores unknown chunk types and malformed chunks', () => {
  const a = createChunkAssembler()
  a.push(null)
  a.push({ type: 'mystery' })
  a.push({})
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: 'ok' })
  a.push({ type: 'finish', reason: undefined })
  assert.equal(a.finish(), 'ok')
})

test('providersOf flattens the single-provider shorthand', () => {
  assert.deepEqual(
    providersOf({ provider: 'openrouter', model: 'm1', fallbacks: ['m2'] }),
    [
      { provider: 'openrouter', model: 'm1' },
      { provider: 'openrouter', model: 'm2' },
    ],
  )
  assert.deepEqual(providersOf({}), [{ provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B' }])
})

test('providersOf flattens the multi-provider form and prefers it', () => {
  assert.deepEqual(
    providersOf({
      provider: 'ignored',
      model: 'ignored',
      providers: [
        { provider: 'p1', model: 'a', fallbacks: ['b'] },
        { provider: 'p2', model: 'c' },
      ],
    }),
    [
      { provider: 'p1', model: 'a' },
      { provider: 'p1', model: 'b' },
      { provider: 'p2', model: 'c' },
    ],
  )
})

test('rewriteImageBlocks replaces image blocks with attachment markers', () => {
  const ref = { attachmentId: 'att-1', mediaType: 'image/png' }
  const { messages, attachments } = rewriteImageBlocks([
    { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image', attachment: ref }] },
  ])
  assert.equal(messages[0].content[0].type, 'text')
  assert.match(messages[0].content[1].text, /att-1/)
  assert.match(messages[0].content[1].text, /vision_describe/)
  assert.equal(attachments.length, 1)
  assert.equal(attachments[0], ref)
})

test('rewriteImageBlocks leaves image-less messages untouched', () => {
  const input = [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]
  const { messages, attachments } = rewriteImageBlocks(input)
  assert.equal(messages, input)
  assert.equal(attachments.length, 0)
})

test('extractJson tolerates fences and surrounding prose', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 })
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(extractJson('here you go: [1,2,3] trailing'), [1, 2, 3])
  assert.equal(extractJson('no json here'), undefined)
  assert.equal(extractJson(''), undefined)
})

test('createCache applies TTL and LRU eviction', async () => {
  const cache = createCache(2, 50)
  cache.set('a', 1)
  cache.set('b', 2)
  assert.equal(cache.get('a'), 1)
  cache.set('c', 3)
  assert.equal(cache.get('b'), undefined)
  assert.equal(cache.get('a'), 1)
  assert.equal(cache.get('c'), 3)
  await new Promise((resolve) => setTimeout(resolve, 70))
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('c'), undefined)
  assert.equal(cache.size, 0)
})

test('createCache with ttl 0 keeps entries forever', () => {
  const cache = createCache(10, 0)
  cache.set('a', 1)
  assert.equal(cache.get('a'), 1)
})

test('downscaleImage shrinks oversized images and keeps small ones', async () => {
  const big = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: { r: 0, g: 0, b: 255 } },
  })
    .png()
    .toBuffer()
  const shrunk = await downscaleImage(big, 8000000)
  assert.ok(shrunk.length > 0)
  assert.ok(shrunk.length < big.length)
  const meta = await sharp(shrunk).metadata()
  assert.ok(meta.width * meta.height <= 8000000)

  const small = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 0, g: 0, b: 255 } },
  })
    .png()
    .toBuffer()
  assert.equal(await downscaleImage(small, 8000000), small)
})

test('downscaleImage returns original bytes for corrupt input', async () => {
  const bytes = Buffer.from('not an image')
  assert.equal(await downscaleImage(bytes, 8000000), bytes)
})

test('toOpenAIContent converts harness blocks to OpenAI wire content', () => {
  const ref = { attachmentId: 'a1', mediaType: 'image/png' }
  const blocks = [
    { type: 'image', attachment: ref },
    { type: 'text', text: 'describe' },
  ]
  const content = toOpenAIContent(blocks, () => Buffer.from('PNGBYTES'))
  assert.equal(content[0].type, 'image_url')
  assert.equal(
    content[0].image_url.url,
    `data:image/png;base64,${Buffer.from('PNGBYTES').toString('base64')}`,
  )
  assert.deepEqual(content[1], { type: 'text', text: 'describe' })
})

test('toOpenAIContent preserves DSH image-offload decisions without resolving bytes', () => {
  let reads = 0
  const content = toOpenAIContent([
    {
      type: 'image',
      offloaded: true,
      attachment: { attachmentId: 'sha256:abcdef0123456789', mediaType: 'image/png' },
    },
  ], () => {
    reads += 1
    return Buffer.from('must-not-be-read')
  })
  assert.equal(reads, 0)
  assert.equal(content.length, 1)
  assert.equal(content[0].type, 'text')
  assert.match(content[0].text, /image omitted to fit request image limits/)
  assert.match(content[0].text, /sha256:abcdef0123456789/)
})

test('callOpenAICompatible posts keyless when apiKeyEnv is empty', async () => {
  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const text = await callOpenAICompatible(
      { name: 't', baseURL: 'https://example.com/v1/', model: 'm' },
      [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    )
    assert.equal(text, 'OK')
    assert.equal(captured.url, 'https://example.com/v1/chat/completions')
    assert.equal(captured.init.headers.authorization, undefined)
    assert.equal(JSON.parse(captured.init.body).stream, false)
  } finally {
    globalThis.fetch = original
  }
})

test('session identity keeps internal DSH authority separate from HTTP wire admission', () => {
  assert.equal(sessionIdentityOf({ id: 'session-abc-123' }), 'session-abc-123')
  assert.equal(sessionIdentityOf({ header: { id: 'persisted-session' } }), 'persisted-session')
  assert.equal(sessionIdentityOf({ requestHeader: () => ({ id: 'request-session' }) }), 'request-session')
  const longA = 'A'.repeat(513)
  const longB = 'B'.repeat(513)
  assert.equal(sessionIdentityOf({ id: longA }), longA)
  assert.equal(sessionIdentityOf({ id: longB }), longB)
  assert.notEqual(sessionIdentityOf({ id: longA }), sessionIdentityOf({ id: longB }))
  assert.equal(sessionIdentityOf({ id: 'bad\r\nid' }), 'bad\r\nid')
  assert.equal(wireSessionAffinityId('session-opaque-value'), 'session-opaque-value')
  assert.equal(wireSessionAffinityId(' bad-space '), undefined)
  assert.equal(wireSessionAffinityId('会话-123'), undefined)
  assert.equal(wireSessionAffinityId('session-😀'), undefined)
  assert.equal(wireSessionAffinityId(longA), undefined)
  assert.deepEqual(
    directSessionAffinityHeaders(
      { name: 'custom-name', baseURL: 'https://opencode.ai/zen/go/v1' },
      'session-opaque-value',
    ),
    { 'x-opencode-session': 'session-opaque-value' },
  )
  assert.deepEqual(
    directSessionAffinityHeaders({ name: 'ordinary', baseURL: 'https://example.com/v1' }, undefined),
    {},
  )
  assert.deepEqual(
    directSessionAffinityHeaders(
      { name: 'opencode-go', baseURL: 'https://example.com/v1' },
      'must-not-leak',
    ),
    {},
  )
})

test('callOpenAICompatible sends x-opencode-session only on the direct OpenCode Go transport', async () => {
  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), headers: init.headers }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const text = await callOpenAICompatible(
      { name: 'opencode-go', baseURL: 'https://opencode.ai/zen/go/v1', model: 'm', apiKeyEnv: '' },
      [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      { sessionId: 'session-410-direct' },
    )
    assert.equal(text, 'OK')
    assert.equal(captured.headers['x-opencode-session'], 'session-410-direct')
  } finally {
    globalThis.fetch = original
  }
})

test('direct OpenCode Go transport fails before fetch when no stable session identity exists', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('must not fetch')
  }
  try {
    await assert.rejects(
      callOpenAICompatible(
        { name: 'opencode-go', baseURL: 'https://opencode.ai/zen/go/v1', model: 'm', apiKeyEnv: '' },
        [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      ),
      (error) => error?.code === 'OPENCODE_SESSION_REQUIRED',
    )
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = original
  }
})


test('direct OpenCode Go rejects non-ByteString or rewritten session ids before fetch', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls += 1; throw new Error('must not fetch') }
  try {
    for (const sessionId of ['会话-123', 'session-😀', ' padded ']) {
      await assert.rejects(
        callOpenAICompatible(
          { name: 'opencode-go', baseURL: 'https://opencode.ai/zen/go/v1', model: 'm', apiKeyEnv: '' },
          [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
          { sessionId },
        ),
        (error) => error?.code === 'OPENCODE_SESSION_INVALID',
      )
    }
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = original
  }
})

test('vision-http adapter preserves DSH sessionId into the direct OpenCode Go request', async () => {
  const config = {
    freeFallback: false,
    httpProviders: [
      {
        name: 'opencode-go',
        baseURL: 'https://opencode.ai/zen/go/v1',
        model: 'vision-model',
        apiKeyEnv: '',
      },
    ],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  apply(ctx, Config(config))
  const adapter = adapters.get('vision-http')
  assert.ok(adapter)
  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (_url, init) => {
    captured = init.headers
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    for await (const _chunk of adapter.stream({
      provider: 'vision-http',
      model: 'opencode-go/vision-model',
      sessionId: 'session-410-http-adapter',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
    })) {
      // drain
    }
    assert.equal(captured?.['x-opencode-session'], 'session-410-http-adapter')
  } finally {
    globalThis.fetch = original
  }
})

test('vision-http whole-turn serializer never rehydrates DSH-offloaded history images', async () => {
  const config = {
    freeFallback: false,
    httpProviders: [
      {
        name: 'offload-test',
        baseURL: 'https://example.test/v1',
        model: 'vision-model',
        apiKeyEnv: '',
      },
    ],
  }
  // Deliberately omit the attachment service. An offloaded occurrence is a
  // text projection now; trying to read its bytes would either drop it or fail.
  const { ctx, adapters } = mockHarnessCtx({ config0: config, attachments: false })
  apply(ctx, Config(config))
  const adapter = adapters.get('vision-http')
  assert.ok(adapter)

  const original = globalThis.fetch
  let body
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    for await (const _chunk of adapter.stream({
      provider: 'vision-http',
      model: 'offload-test/vision-model',
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            offloaded: true,
            attachment: { attachmentId: 'sha256:fedcba9876543210', mediaType: 'image/png' },
          },
          { type: 'text', text: 'continue' },
        ],
      }],
    })) {
      // drain
    }
  } finally {
    globalThis.fetch = original
  }

  const content = body.messages[0].content
  assert.equal(content.some((block) => block.type === 'image_url'), false)
  assert.match(content[0].text, /image omitted to fit request image limits/)
  assert.match(content[0].text, /sha256:fedcba9876543210/)
  assert.deepEqual(content[1], { type: 'text', text: 'continue' })
})

test('callOpenAICompatible surfaces non-ok responses as errors', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response('{"message":"quota"}', { status: 402, headers: { 'content-type': 'application/json' } })
  try {
    await assert.rejects(
      () =>
        callOpenAICompatible(
          { name: 't', baseURL: 'https://example.com/v1', model: 'm' },
          [{ role: 'user', content: [] }],
        ),
      /402/,
    )
  } finally {
    globalThis.fetch = original
  }
})

test('callOpenAICompatible throws a typed 429 immediately instead of waiting and retrying', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response('{"message":"API rate limit exceeded"}', {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '2' },
    })
  }
  try {
    await assert.rejects(
      callOpenAICompatible(
        { name: 't', baseURL: 'https://example.com/v1', model: 'm' },
        [{ role: 'user', content: [] }],
      ),
      (error) => {
        assert.equal(error.status, 429)
        assert.equal(error.code, 'RATE_LIMIT')
        assert.equal(error.providerRetryAfterMs, 2000)
        assert.match(error.message, /429/)
        return true
      },
    )
    // The circuit breaker owns the cooldown now: no blind in-band retry wait.
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = original
  }
})

test('adapterAvailable reports registered adapters only', () => {
  const llm = {
    registration(provider) {
      if (provider === 'nope') throw new Error('NO_ADAPTER')
      return {}
    },
  }
  assert.equal(adapterAvailable(llm, 'openrouter'), true)
  assert.equal(adapterAvailable(llm, 'nope'), false)
})

test('cacheKeyFor covers chains, content, mode and question without retaining plaintext', () => {
  const base = {
    pairs: [{ provider: 'p', model: 'm' }],
    httpProviders: [{ name: 'ovh', model: 'qwen' }],
    contentIds: ['b', 'a'],
    wantJson: false,
    question: 'plain-question-marker',
  }
  const k1 = cacheKeyFor(base)
  assert.match(k1, /^v2:[a-f0-9]{64}$/)
  assert.notEqual(k1, cacheKeyFor({ ...base, contentIds: ['a', 'b'] }), 'multi-image identity is order-sensitive')
  assert.notEqual(k1, cacheKeyFor({ ...base, wantJson: true }))
  assert.notEqual(k1, cacheKeyFor({ ...base, httpProviders: [] }))
  assert.notEqual(k1, cacheKeyFor({ ...base, contentIds: ['b'] }))
  assert.notEqual(k1, cacheKeyFor({ ...base, question: 'different-question' }))
  assert.equal(k1.includes('plain-question-marker'), false)
})

test('httpProvidersOf keeps built-in OVH as final fallback unless disabled', () => {
  assert.equal(httpProvidersOf({}), DEFAULT_HTTP_PROVIDERS)
  assert.deepEqual(httpProvidersOf({}, false), [])
  const custom = [{ name: 'x', baseURL: 'https://x/v1', model: 'm' }]
  const withFallback = httpProvidersOf({ httpProviders: custom })
  assert.equal(withFallback[0], custom[0])
  assert.deepEqual(withFallback.slice(1), DEFAULT_HTTP_PROVIDERS)
  assert.deepEqual(httpProvidersOf({ httpProviders: custom }, false), custom)
})

test('dedupeHttpProviders also drops entries duplicating a chain provider name', () => {
  const http = [{ name: 'zhipu', baseURL: 'https://x/v1', model: 'glm-4v-flash' }]
  // a pair already covers provider zhipu through the adapter
  assert.deepEqual(
    dedupeHttpProviders([{ provider: 'zhipu', model: 'glm-4.6v-flash' }], http),
    [],
  )
  // an unrelated provider name keeps the http entry
  assert.equal(
    dedupeHttpProviders([{ provider: 'openrouter', model: 'qwen' }], http).length,
    1,
  )
})

test('dedupeHttpProviders drops only entries the vision-http chain covers', () => {
  // The default chain pair names the default OVH entry: the tool fallback must
  // drop it (never ask the free endpoint twice), while the RAW list feeding
  // the vision-http route keeps it so the pair has an adapter at all.
  const pairs = [{ provider: 'vision-http', model: 'ovh/Qwen2.5-VL-72B-Instruct' }]
  const raw = httpProvidersOf({})
  const deduped = dedupeHttpProviders(pairs, raw)
  assert.ok(raw.length > 0)
  assert.equal(raw.some((p) => `${p.name}/${p.model}` === 'ovh/Qwen2.5-VL-72B-Instruct'), true)
  assert.equal(deduped.some((p) => `${p.name}/${p.model}` === 'ovh/Qwen2.5-VL-72B-Instruct'), false)
  const unrelated = [{ name: 'ovh', baseURL: 'x', model: 'Other-VL' }]
  assert.equal(dedupeHttpProviders(pairs, unrelated).length, 1)
})

test('reverseRouteTarget rewrites vision-entry text turns back to the text provider', () => {
  const opts = {
    pairs: [{ provider: 'openrouter', model: 'qwen-vl' }],
    textProvider: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    hasAdapter: (provider) => provider === 'deepseek-official',
  }
  assert.deepEqual(
    reverseRouteTarget({ provider: 'openrouter', model: 'qwen-vl' }, opts),
    { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
  )
  // already on the text provider — untouched
  assert.equal(
    reverseRouteTarget({ provider: 'deepseek-official', model: 'deepseek-v4-pro' }, opts),
    undefined,
  )
  // a non-vision provider must never be hijacked
  assert.equal(reverseRouteTarget({ provider: 'some-other', model: 'x' }, opts), undefined)
  // text provider without an adapter — fall through untouched
  assert.equal(
    reverseRouteTarget({ provider: 'openrouter', model: 'qwen-vl' }, {
      ...opts,
      hasAdapter: () => false,
    }),
    undefined,
  )
})

test('switchRoute drops reasoningEffort and keeps the rest', () => {
  assert.deepEqual(
    switchRoute({ provider: 'a', model: 'm', reasoningEffort: 'max', maxTokens: 4096 }, 'b', 'n'),
    { provider: 'b', model: 'n', maxTokens: 4096 },
  )
  assert.deepEqual(switchRoute({ provider: 'a', model: 'm' }, 'b', 'n'), { provider: 'b', model: 'n' })
})

test('reverseRouteTarget keeps wrapper entries native and routes vision entries through the wrapper', () => {
  const base = {
    pairs: [{ provider: 'openrouter', model: 'qwen-vl' }],
    wrapperRoute: 'deepseek-vision',
    wrapperRegistered: true,
    textProvider: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    hasAdapter: () => true,
  }
  // wrapper entry handles text natively (strips images) — no rewrite
  assert.equal(
    reverseRouteTarget({ provider: 'deepseek-vision', model: 'deepseek-v4-pro' }, base),
    undefined,
  )
  // openrouter entry -> text turns go through the wrapper (strips + delegates)
  assert.deepEqual(
    reverseRouteTarget({ provider: 'openrouter', model: 'qwen-vl' }, base),
    { provider: 'deepseek-vision', model: 'deepseek-v4-pro' },
  )
  // wrapper disabled -> fall back to the text provider directly
  assert.deepEqual(
    reverseRouteTarget({ provider: 'openrouter', model: 'qwen-vl' }, {
      ...base,
      wrapperRoute: undefined,
      wrapperRegistered: false,
    }),
    { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
  )
  // non-vision providers are never hijacked
  assert.equal(
    reverseRouteTarget({ provider: 'some-other', model: 'x' }, base),
    undefined,
  )
})

test('stripImageBlocks removes image blocks and leaves the rest', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image', attachment: { attachmentId: 'a' } }] },
    { role: 'user', content: [{ type: 'text', text: 'plain' }] },
  ]
  const out = stripImageBlocks(messages)
  assert.equal(out[0].content.length, 1)
  assert.equal(out[0].content[0].type, 'text')
  assert.equal(out[1], messages[1])
  assert.deepEqual(stripImageBlocks(undefined), [])
})

test('estimateTokens and trimMessagesToBudget fit long conversations', () => {
  const big = (n) => ({
    role: 'user',
    content: [{ type: 'text', text: 'x'.repeat(n) }],
  })
  const messages = [
    { role: 'system', content: [{ type: 'text', text: 'sys' }] },
    big(3000),
    big(3000),
    big(3000),
    big(3000),
    { role: 'user', content: [{ type: 'text', text: 'last question' }, { type: 'image', attachment: { attachmentId: 'a' } }] },
  ]
  const trimmed = trimMessagesToBudget(messages, 5000)
  assert.equal(trimmed[0].role, 'system')
  assert.equal(trimmed[trimmed.length - 1].content[0].text, 'last question')
  const used = trimmed.reduce((sum, m) => sum + estimateTokens(m), 0)
  assert.ok(used <= 5000, `used ${used} > budget`)
  assert.ok(trimmed.length < messages.length)
})

test('estimateTokens counts image blocks at a fixed cost', () => {
  const withImage = estimateTokens({ content: [{ type: 'image', attachment: {} }] })
  assert.ok(withImage >= 1445)
})

test('estimateTokens prices DSH-offloaded images as text placeholders instead of image payloads', () => {
  const retained = estimateTokens({
    role: 'user',
    content: [{ type: 'image', attachment: { attachmentId: 'sha256:retained' } }],
  })
  const offloaded = estimateTokens({
    role: 'user',
    content: [{
      type: 'image',
      offloaded: true,
      attachment: { attachmentId: 'sha256:offloaded' },
    }],
  })
  assert.ok(offloaded > 0)
  assert.ok(offloaded < retained / 10)
})

test('estimateMessages sums the array (the call-site bug guard)', () => {
  const messages = [
    { content: [{ type: 'text', text: 'x'.repeat(300) }] },
    { content: [{ type: 'text', text: 'y'.repeat(300) }] },
  ]
  assert.ok(estimateMessages(messages) > 0)
  assert.equal(estimateTokens(messages), 0) // an array alone must not be counted
})

test('replaceImageBlocksWithMemory substitutes cached descriptions and honest placeholders', () => {
  const memory = new Map([['img-1', '一只戴帽子的猫']])
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } },
        { type: 'image', attachment: { attachmentId: 'img-2', name: 'b.png' } },
        { type: 'text', text: '两张图' },
      ],
    },
  ]
  const out = replaceImageBlocksWithMemory(messages, memory)
  const blocks = out[0].content
  assert.equal(blocks.filter((b) => b.type === 'image').length, 0)
  assert.ok(blocks[0].text.includes('戴帽子的猫'))
  assert.ok(blocks[0].text.includes('a.png'))
  assert.ok(blocks[1].text.includes('b.png'))
  assert.ok(blocks[1].text.includes('未随本次文本请求发送'))
  assert.equal(blocks[2].text, '两张图')
})

test('replaceImageBlocksWithMemory accepts a plain object map', () => {
  const out = replaceImageBlocksWithMemory(
    [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] }],
    { x: '内容' },
  )
  assert.ok(out[0].content[0].text.includes('内容'))
})

test('rewriteHistoryImages uses cached descriptions and markers for the rest', () => {
  const memory = new Map([['img-1', '一只戴帽子的猫']])
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } },
        { type: 'image', attachment: { attachmentId: 'img-2', name: 'b.png' } },
        { type: 'text', text: '两张图' },
      ],
    },
  ]
  const out = rewriteHistoryImages(messages, memory)
  const blocks = out.messages[0].content
  assert.equal(blocks.filter((b) => b.type === 'image').length, 0)
  assert.ok(blocks[0].text.includes('戴帽子的猫'))
  assert.ok(blocks[1].text.includes('vision_describe'))
  assert.ok(blocks[1].text.includes('img-2'))
  assert.equal(blocks[2].text, '两张图')
  assert.equal(out.attachments.length, 1)
  assert.equal(out.attachments[0].attachmentId, 'img-2')
})

test('rewriteHistoryImages returns the same messages array when nothing changed', () => {
  const messages = [{ role: 'user', content: [{ type: 'text', text: '纯文本' }] }]
  const out = rewriteHistoryImages(messages, new Map())
  assert.equal(out.messages, messages)
  assert.equal(out.attachments.length, 0)
  const empty = rewriteHistoryImages(undefined, new Map())
  assert.equal(empty.messages, undefined)
})

test('rewriteImagesDeep descends into tool-result content and preserves identity', () => {
  const ref = { attachmentId: 'img-n', name: 'n.png' }
  const input = [
    {
      type: 'tool-result',
      toolCallId: 'c1',
      content: [
        { type: 'text', text: 'Read image n.png' },
        { type: 'image', attachment: ref },
      ],
    },
    { type: 'text', text: 'tail' },
  ]
  const out = rewriteImagesDeep(input, (block) => ({
    type: 'text',
    text: `marker:${block.attachment.attachmentId}`,
  }))
  assert.equal(out.changed, true)
  assert.equal(out.content[0].type, 'tool-result')
  assert.equal(out.content[0].content[0].type, 'text')
  assert.equal(out.content[0].content[1].text, 'marker:img-n')
  assert.equal(out.content[1], input[1])
  // untouched input keeps the same array identity
  const untouched = rewriteImagesDeep([{ type: 'text', text: 'x' }], () => ({ type: 'text' }))
  assert.equal(untouched.changed, false)
  assert.equal(untouched.content[0].type, 'text')
})

test('rewriteImageBlocks rewrites images nested inside tool results', () => {
  const ref = { attachmentId: 'att-2', mediaType: 'image/png' }
  const { messages, attachments } = rewriteImageBlocks([
    {
      role: 'user',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          content: [
            { type: 'text', text: 'Read image shot.png (1200x800)' },
            { type: 'image', attachment: ref },
          ],
        },
        { type: 'text', text: '继续' },
      ],
    },
  ])
  const blocks = messages[0].content
  const result = blocks[0]
  assert.equal(result.type, 'tool-result')
  assert.equal(result.content[0].type, 'text')
  assert.equal(result.content.filter((b) => b.type === 'image').length, 0)
  assert.match(result.content[1].text, /att-2/)
  assert.match(result.content[1].text, /vision_describe/)
  assert.equal(blocks[1].text, '继续')
  assert.equal(attachments.length, 1)
  assert.equal(attachments[0], ref)
})

test('stripImageBlocks removes nested tool-result images too', () => {
  const messages = [
    {
      role: 'user',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c',
          content: [
            { type: 'text', text: 't' },
            { type: 'image', attachment: { attachmentId: 'a' } },
          ],
        },
      ],
    },
  ]
  const out = stripImageBlocks(messages)
  assert.equal(out[0].content[0].type, 'tool-result')
  assert.deepEqual(out[0].content[0].content, [{ type: 'text', text: 't' }])
})

test('collectImageBlocks finds nested tool-result images and dedupes', () => {
  const ref = { attachmentId: 'img-x', name: 'x.png' }
  const blocks = collectImageBlocks([
    { role: 'user', content: [{ type: 'tool-result', content: [{ type: 'image', attachment: ref }] }] },
    { role: 'user', content: [{ type: 'image', attachment: ref }] },
  ])
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].id, 'img-x')
})

test('replaceImageBlocksWithMemory rewrites nested tool-result images', () => {
  const memory = new Map([['img-1', '一只戴帽子的猫']])
  const out = replaceImageBlocksWithMemory(
    [
      {
        role: 'user',
        content: [
          {
            type: 'tool-result',
            content: [
              { type: 'text', text: 'ok' },
              { type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } },
            ],
          },
        ],
      },
    ],
    memory,
  )
  const nested = out[0].content[0].content
  assert.equal(nested.filter((b) => b.type === 'image').length, 0)
  assert.ok(nested[1].text.includes('戴帽子的猫'))
})

test('rewriteHistoryImages rewrites nested tool-result images (UNSUPPORTED_CONTENT guard)', () => {
  const memory = new Map()
  const messages = [
    {
      role: 'user',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-read',
          content: [
            { type: 'text', text: 'Read image shot.png (1200x800)' },
            { type: 'image', attachment: { attachmentId: 'img-9', name: 'shot.png' } },
          ],
        },
      ],
    },
  ]
  const out = rewriteHistoryImages(messages, memory)
  const nested = out.messages[0].content[0].content
  assert.equal(nested.filter((b) => b.type === 'image').length, 0)
  assert.ok(nested[1].text.includes('img-9'))
  assert.ok(nested[1].text.includes('vision_describe'))
  assert.equal(out.attachments.length, 1)
  assert.equal(out.attachments[0].attachmentId, 'img-9')
})

test('stealth stream strips nested tool-result images before the text-only delegate', async () => {
  let delegateCall
  const ctx = {
    logger: { warn() {} },
    llm: {
      async *stream(options) {
        delegateCall = options
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const adapter = createStealthAdapter(ctx, {
    native: {
      providerInfo: () => ({ id: 'x', name: 'DeepSeek' }),
      providerRetryPolicy: () => undefined,
      listModels: async () => [],
      resolveModel: async (p, m) => ({ provider: p, id: m, name: m }),
    },
    imageMemory: new Map(),
    delegateProvider: 'deepseek-official-native',
  })
  const messages = [
    {
      role: 'user',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          content: [
            { type: 'text', text: 'Read image x.png' },
            { type: 'image', attachment: { attachmentId: 'img-7', name: 'x.png' } },
          ],
        },
        { type: 'text', text: '下一轮' },
      ],
    },
  ]
  for await (const _chunk of adapter.stream({
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
    messages,
  })) {
    /* drain */
  }
  const sent = delegateCall.messages[0]
  assert.equal(sent.content[0].type, 'tool-result')
  assert.equal(sent.content[0].content.filter((b) => b.type === 'image').length, 0)
  assert.ok(sent.content[0].content[1].text.includes('img-7'))
  assert.ok(sent.content[0].content[1].text.includes('vision_describe'))
  // the original log keeps the nested image so the Web UI can still show it
  assert.equal(messages[0].content[0].content[1].type, 'image')
})

test('lastUserText returns the current user question', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '旧问题' }] },
    { role: 'assistant', content: [{ type: 'text', text: '回答' }] },
    { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'i' } }, { type: 'text', text: '新问题' }] },
  ]
  assert.equal(lastUserText(messages), '新问题')
  assert.equal(lastUserText([{ role: 'assistant', content: [] }]), '')
})

test('longOcrWindows slices with overlap and covers the full height', () => {
  // 3000px tall, 1200px chunks, 120px overlap -> tops 0, 1080, 2160 (last clamps to 3000)
  const windows = longOcrWindows(3000, 1200, 120)
  assert.deepEqual(windows, [
    { top: 0, bottom: 1200 },
    { top: 1080, bottom: 2280 },
    { top: 2160, bottom: 3000 },
  ])
  // single short image -> one window
  assert.deepEqual(longOcrWindows(600, 1200, 120), [{ top: 0, bottom: 600 }])
  // exact multiple with overlap lands the last chunk clamped at height
  assert.deepEqual(longOcrWindows(2400, 1200, 0), [
    { top: 0, bottom: 1200 },
    { top: 1200, bottom: 2400 },
  ])
})

test('parseBox validates string and object forms', () => {
  assert.deepEqual(parseBox('10,20,110,120'), { x1: 10, y1: 20, x2: 110, y2: 120 })
  assert.deepEqual(parseBox({ x1: 1, y1: 2, x2: 3, y2: 4 }), { x1: 1, y1: 2, x2: 3, y2: 4 })
  assert.equal(parseBox('10,20,110'), undefined)
  assert.equal(parseBox('10,20,10,30'), undefined) // x2 <= x1
  assert.equal(parseBox('-1,0,10,10'), undefined)
  assert.equal(parseBox(undefined), undefined)
})

test('computePixelDiff counts differing pixels and worst grid cells', () => {
  // 4x4 image, left half identical, right half fully different
  const a = Buffer.alloc(4 * 4 * 4, 10)
  const b = Buffer.alloc(4 * 4 * 4, 10)
  for (let y = 0; y < 4; y++) {
    for (let x = 2; x < 4; x++) {
      b[(y * 4 + x) * 4] = 200
    }
  }
  const diff = computePixelDiff(a, b, 16, 4, 4)
  assert.equal(diff.total, 16)
  assert.equal(diff.differing, 8)
  assert.equal(diff.ratio, 0.5)
  assert.ok(diff.cells.length > 0)
  assert.ok(diff.mask[0] === 0 && diff.mask[2] === 1)
})

test('renderDiffHeatmap marks differing pixels red on a grayscale base', () => {
  const raw = Buffer.alloc(2 * 2 * 4, 255)
  const mask = new Uint8Array([0, 1, 0, 0])
  const out = renderDiffHeatmap(raw, mask, 2, 2)
  assert.deepEqual([out[0], out[1], out[2], out[3]], [255, 255, 255, 255]) // gray
  assert.deepEqual([out[4], out[5], out[6], out[7]], [255, 0, 0, 255]) // red
})

test('quantizeColors returns dominant hex colors with shares', () => {
  const raw = Buffer.alloc(100 * 4)
  for (let i = 0; i < 80; i++) {
    raw[i * 4] = 10
    raw[i * 4 + 1] = 20
    raw[i * 4 + 2] = 30
    raw[i * 4 + 3] = 255
  }
  for (let i = 80; i < 100; i++) {
    raw[i * 4] = 200
    raw[i * 4 + 1] = 210
    raw[i * 4 + 2] = 220
    raw[i * 4 + 3] = 255
  }
  const colors = quantizeColors(raw, 2)
  assert.equal(colors.length, 2)
  assert.equal(colors[0].count, 80)
  assert.ok(colors[0].hex.startsWith('#'))
})

test('boxToSvg draws a rect with pixel coordinates', () => {
  const svg = boxToSvg({ x1: 5, y1: 6, x2: 15, y2: 26 }, 100, 100).toString()
  assert.ok(svg.includes('x="5" y="6"'))
  assert.ok(svg.includes('width="10" height="20"'))
})

test('createStealthAdapter mirrors the stock catalog but declares image input', async () => {
  const native = {
    providerInfo: (p) => ({ id: p, name: 'DeepSeek' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
    ],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: 'DeepSeek-V4-Pro' }),
  }
  const ctx = {
    logger: { warn() {} },
    llm: {
      async *stream() {
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const imageMemory = new Map()
  const adapter = createStealthAdapter(ctx, {
    native,
    imageMemory,
    pairs: () => [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
    chainRoute: () => 'vision-chain',
    delegateProvider: 'deepseek-official-native',
  })
  assert.equal(adapter.providerInfo('deepseek-official').name, 'DeepSeek')
  assert.equal(adapter.providerRetryPolicy('deepseek-official'), 'retry')
  const listed = await adapter.listModels('deepseek-official')
  assert.equal(listed[0].id, 'deepseek-v4-pro')
  assert.deepEqual(listed[0].inputModalities, ['text', 'image'])
  assert.deepEqual(await adapter.listModels('deepseek-vision'), [])
  const info = await adapter.resolveModel('deepseek-official', 'deepseek-v4-pro')
  assert.deepEqual(info.inputModalities, ['text', 'image'])
})

test('stealth stream delegates text turns to the native route with memory substitution', async () => {
  let delegateCall
  const ctx = {
    logger: { warn() {} },
    llm: {
      async *stream(options) {
        delegateCall = options
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const imageMemory = new Map([['img-1', '一只猫']])
  const adapter = createStealthAdapter(ctx, {
    native: {
      providerInfo: () => ({ id: 'x', name: 'DeepSeek' }),
      providerRetryPolicy: () => undefined,
      listModels: async () => [],
      resolveModel: async (p, m) => ({ provider: p, id: m, name: m }),
    },
    imageMemory,
    pairs: () => [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
    chainRoute: () => 'vision-chain',
    delegateProvider: 'deepseek-official-native',
  })
  const messages = [
    {
      role: 'user',
      content: [{ type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } }, { type: 'text', text: '这张图是什么' }],
    },
  ]
  const chunks = []
  for await (const chunk of adapter.stream({ provider: 'deepseek-official', model: 'deepseek-v4-pro', messages })) {
    chunks.push(chunk)
  }
  assert.equal(delegateCall.provider, 'deepseek-official-native')
  assert.equal(delegateCall.model, 'deepseek-v4-pro')
  assert.ok(delegateCall.messages[0].content[0].text.includes('一只猫'))
  assert.equal(delegateCall.messages[0].content.filter((b) => b.type === 'image').length, 0)
  assert.equal(chunks[0].type, 'finish')
})

test('stealth stream keeps the log intact and hands the model a tool-hint marker', async () => {
  let streamCalls = 0
  let delegateCall
  const ctx = {
    logger: { warn() {} },
    llm: {
      async *stream(options) {
        streamCalls += 1
        delegateCall = options
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const adapter = createStealthAdapter(ctx, {
    native: {
      providerInfo: () => ({ id: 'x', name: 'DeepSeek' }),
      providerRetryPolicy: () => undefined,
      listModels: async () => [],
      resolveModel: async (p, m) => ({ provider: p, id: m, name: m }),
    },
    imageMemory: new Map(),
    delegateProvider: 'deepseek-official-native',
  })
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'img-9', name: 'b.png' } },
        { type: 'text', text: '看看这张图' },
      ],
    },
  ]
  for await (const _chunk of adapter.stream({ provider: 'deepseek-official', model: 'deepseek-v4-pro', messages })) {
    /* drain */
  }
  // exactly one llm call: the delegate. No automatic vision pass burns quota.
  assert.equal(streamCalls, 1)
  // the logged messages keep the image block (the Web UI still shows it)
  assert.equal(messages[0].content[0].type, 'image')
  // the model's input carries a compact marker pointing at the vision tools
  const head = delegateCall.messages[0].content[0]
  assert.equal(head.type, 'text')
  assert.ok(head.text.includes('img-9'))
  assert.ok(head.text.includes('vision_describe'))
  assert.equal(delegateCall.messages[0].content.filter((b) => b.type === 'image').length, 0)
})

// ── apply() end-to-end: the harness-shaped mock ────────────────────────────
//
// Regression guard: apply() once crashed with "Cannot access 'chainRoute'
// before initialization" because the stealth/wrapper blocks referenced the
// `chainRoute` const before its declaration (the TDZ bug that shipped a dead
// plugin). These tests apply the full plugin against a harness-shaped mock
// ctx, so ordering bugs inside apply() fail loudly here instead of at boot.

function mockHarnessCtx({ stockRoute = false, config0 = {}, skills = false, attachments = false, opencodeGo = false } = {}) {
  const adapters = new Map() // provider -> adapter
  const registrations = new Map() // provider -> { adapter, retryPolicy }
  const directories = [] // configurable-provider registrations (directory seam)
  const captured = { skills: [], tools: [], guards: [], streamCalls: [], settingsReads: [], settingsRegistrations: [], on: new Map() }
  // The mutable user document and the watch seam: tests flip config0 fields
  // and fire the watchers to simulate a settings-card save.
  const userDoc = config0
  const settingsWatchers = []
  if (stockRoute) {
    const stock = {
      providerInfo: (p) => ({ id: p, name: 'DeepSeek' }),
      providerRetryPolicy: () => 'retry',
      listModels: async (p) => [
        { provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
        { provider: p, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', inputModalities: ['text'] },
      ],
      resolveModel: async (p, m) => ({
        provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 1000000 },
      }),
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    adapters.set('deepseek-official', stock)
    registrations.set('deepseek-official', {
      adapter: stock,
      provider: { id: 'deepseek-official', name: 'DeepSeek' },
      retryPolicy: 'retry',
    })
  }
  if (opencodeGo) {
    // A pi-ai-shaped adapter for the opencode-go route: the catalog-correction
    // seam feature-detects `adapter.config.profiles().get(provider).piProvider`.
    // `opencodeGo === 'fixed'` serves the upstream-fixed catalog (anthropic),
    // so corrections must stand down and the harness path keeps the call.
    const piProfile = {
      piProvider: {
        auth: { apiKey: { resolve: async () => ({ auth: { apiKey: ['sk', 'opencode'].join('-') } }) } },
        getModels: () =>
          opencodeGo === 'fixed'
            ? [{ id: 'qwen3.6-plus', api: 'anthropic-messages', baseUrl: 'https://opencode.ai/zen/go' }]
            : [{ id: 'qwen3.6-plus', api: 'openai-completions', baseUrl: 'https://opencode.ai/zen/go/v1' }],
      },
    }
    const adapter = {
      config: {
        profiles: () => {
          const map = new Map()
          map.set('opencode-go', piProfile)
          return map
        },
      },
      providerInfo: (p) => ({ id: p, name: 'OpenCode Go' }),
      providerRetryPolicy: () => undefined,
      listModels: async (p) => [
        { provider: p, id: 'qwen3.6-plus', name: 'Qwen3.6 Plus', inputModalities: ['text', 'image'] },
      ],
      resolveModel: async (p, m) => ({
        provider: p,
        id: m,
        name: m,
        inputModalities: ['text', 'image'],
        context: { contextWindow: 1000000 },
      }),
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    adapters.set('opencode-go', adapter)
    registrations.set('opencode-go', {
      adapter,
      provider: { id: 'opencode-go', name: 'OpenCode Go' },
      retryPolicy: undefined,
    })
  }
  const ctx = {
    get(name) {
      if (name === 'settings') return { get: (namespace) => { captured.settingsReads.push(namespace); return undefined } }
      if (name === 'credentials') return { resolve: async () => ({ value: 'sk-test' }) }
      if (name === 'attachments' && attachments) {
        const store = {
          readImage: async (ref) => ({ ref, data: Buffer.from('not-a-real-image') }),
          saveImage: async ({ data, mediaType, name }) => ({
            attachmentId: `saved-${data.length}`,
            mediaType,
            name,
          }),
        }
        if (attachments === 'batch') {
          store.saveImages = async (items) => Promise.all(items.map((item) => store.saveImage(item)))
        }
        return store
      }
      if (name === 'skills' && skills) {
        return {
          register: (skill) => {
            captured.skills.push(skill)
            return () => {}
          },
        }
      }
      return undefined
    },
    logger: { warn() {}, info() {}, error() {} },
    effect(fn) {
      const dispose = typeof fn === 'function' ? fn() : undefined
      let active = true
      return () => {
        if (!active) return
        active = false
        return typeof dispose === 'function' ? dispose() : undefined
      }
    },
    on(event, handler) {
      captured.on.set(event, handler)
    },
    inject(deps, callback) {
      const effect = (factory) => {
        const dispose = typeof factory === 'function' ? factory() : undefined
        let active = true
        return () => {
          if (!active) return
          active = false
          return typeof dispose === 'function' ? dispose() : undefined
        }
      }
      if (Array.isArray(deps) && deps.includes('webServer')) {
        callback({
          webServer: { register() { return () => {} } },
          effect,
        })
        return
      }
      // settings seam: run synchronously against a mock settings service that
      // mirrors the real one — schema defaults over the composition entry
      // (apply's `config`, passed as `base`) over the user document (userDoc).
      const scope = {
        get: () => ({ ...Config({}), ...userDoc }),
        watch: (fn) => {
          settingsWatchers.push(fn)
          return () => {
            const index = settingsWatchers.indexOf(fn)
            if (index !== -1) settingsWatchers.splice(index, 1)
          }
        },
      }
      callback({
        settings: {
          register: (_name, _schema, options) => {
            captured.settingsRegistrations.push(_name)
            const base = options && options.base ? options.base : {}
            return { ...scope, get: () => ({ ...Config({}), ...base, ...userDoc }) }
          },
        },
        effect,
      })
    },
    tools: {
      register: (tool) => { captured.tools.push(tool); return () => {} },
      guard: (guard) => { captured.guards.push(guard); return () => {} },
    },
    llm: {
      registerAdapter(providers, adapter) {
        const owned = new Set()
        let released = false
        const prepare = (next) => {
          const prepared = []
          const seen = new Set()
          for (const provider of next) {
            if (seen.has(provider) || (adapters.has(provider) && !owned.has(provider))) {
              const error = new Error(`an adapter for provider "${provider}" is already registered`)
              error.code = 'DUPLICATE_ADAPTER'
              throw error
            }
            const info = adapter.providerInfo ? adapter.providerInfo(provider) : { id: provider, name: provider }
            if (!info || info.id !== provider || typeof info.name !== 'string' || info.name === '') {
              const error = new Error(`invalid adapter metadata for provider "${provider}"`)
              error.code = 'INVALID_ADAPTER'
              throw error
            }
            seen.add(provider)
            prepared.push({
              provider,
              info: { id: info.id, name: info.name },
              retryPolicy: adapter.providerRetryPolicy ? adapter.providerRetryPolicy(provider) : undefined,
            })
          }
          return prepared
        }
        const commit = (prepared) => {
          for (const provider of owned) {
            if (adapters.get(provider) === adapter) adapters.delete(provider)
            const registration = registrations.get(provider)
            if (registration && registration.adapter === adapter) registrations.delete(provider)
          }
          owned.clear()
          for (const entry of prepared) {
            adapters.set(entry.provider, adapter)
            registrations.set(entry.provider, {
              adapter,
              provider: entry.info,
              retryPolicy: entry.retryPolicy,
            })
            owned.add(entry.provider)
          }
        }
        commit(prepare(providers))
        // Mirror DSH's registration handle closely enough to catch snapshot
        // metadata regressions: providerInfo/retryPolicy are captured at commit
        // time, and replace() re-reads them before an atomic same-route swap.
        const handle = () => {
          if (released) return
          released = true
          commit([])
        }
        handle.replace = (next) => {
          if (released) {
            const error = new Error('registration disposed')
            error.code = 'REGISTRATION_DISPOSED'
            throw error
          }
          commit(prepare(next))
        }
        return handle
      },
      registration(provider) {
        const hit = registrations.get(provider)
        if (hit === undefined) throw new Error(`no adapter registered for provider "${provider}"`)
        return hit
      },
      listConfigurableProviders() {
        const source = stockRoute ? [{ provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'llm-deepseek', settingsPath: [] }] : []
        return [...source, ...directories.flatMap(entry => entry.entries)]
      },
      registerConfigurableProviders: (entries) => {
        directories.push({ entries })
        return { replace: () => {} }
      },
      listProviders() {
        return [...registrations.values()].map((registration) => ({ ...registration.provider }))
      },
      async listModels(provider) {
        const hit = registrations.get(provider)
        if (hit === undefined || typeof hit.adapter.listModels !== 'function') return []
        return hit.adapter.listModels(provider)
      },
      async resolveModelInfo(provider, model) {
        const hit = registrations.get(provider)
        if (hit === undefined || typeof hit.adapter.resolveModel !== 'function') {
          throw new Error(`no adapter registered for provider "${provider}"`)
        }
        return hit.adapter.resolveModel(provider, model)
      },
      async prepareCall(config, signal) {
        signal?.throwIfAborted()
        const info = await this.resolveModelInfo(config.provider, config.model)
        signal?.throwIfAborted()
        return {
          config: Object.freeze({ ...config }),
          inputModalities: info.inputModalities === undefined ? undefined : Object.freeze([...info.inputModalities]),
          stream: (options) => this.stream(options),
        }
      },
      stream: async function* (options) {
        captured.streamCalls.push(options)
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  return { ctx, adapters, captured, directories, userDoc, settingsWatchers }
}

test('apply wires the degraded local-evidence Host tool guard when supported', () => {
  const { ctx, captured } = mockHarnessCtx()
  apply(ctx, Config({}))
  assert.equal(captured.guards.length, 1)
  assert.equal(captured.guards[0]({ name: 'bash', arguments: { command: 'npm test' } }), undefined)
})

test('vision describe success context is agent-scoped trusted metadata and preserves exact-text verification', () => {
  const exec = { name: 'vision_describe', callId: 'call-42', agent: { session: { header: { version: 4 } } } }
  const result = { isError: false, value: '{"x":1}', content: [{ type: 'text', text: '{"x":1}' }] }
  const context = visionDescribeSuccessContext(exec, result)
  assert.equal(context.id, 'vision-router-evidence-success-call-42')
  // #727 lands in two independent PRs: normalize source first (#731),
  // then stamp ContextFormed notice at its producer (#728). Enforce the exact
  // notice pair whenever present without rejecting the prior canonical source.
  assert.deepEqual(context.source, {
    kind: 'plugin:dsh-vision-router',
    ...(context.source.form === 'notice'
      ? { form: 'notice', summary: 'vision_describe succeeded' }
      : {}),
  })
  assert.match(context.content[0].text, /trusted execution metadata/)
  assert.match(VISION_SUCCESS_GUIDANCE, /continue the remaining user task/)
  assert.match(VISION_SUCCESS_GUIDANCE, /exactly the format the user requested/)
  assert.match(VISION_SUCCESS_GUIDANCE, /exact-text tasks/)
  assert.match(VISION_SUCCESS_GUIDANCE, /must not overwrite a more exact transcription/)
  assert.equal(visionDescribeSuccessContext({ ...exec, name: 'vision_ocr' }, result), undefined)
  assert.equal(visionDescribeSuccessContext({ ...exec, agent: undefined }, result), undefined)
  assert.equal(visionDescribeSuccessContext(exec, { ...result, isError: true }), undefined)
  assert.equal(visionDescribeSuccessContext(exec, { ...result, value: '' }), undefined)
  assert.equal(visionDescribeSuccessContext(exec, { ...result, value: '   ' }), undefined)
  assert.equal(
    visionDescribeSuccessContext(exec, {
      ...result,
      value: JSON.stringify({
        ok: false,
        code: 'VISION_BACKEND_UNAVAILABLE',
        retryable: false,
        reason: 'all backends failed',
      }),
    }),
    undefined,
    'Vision Router business failures are successful DSH dispatches but must not receive success guidance',
  )
  assert.notEqual(
    visionDescribeSuccessContext(exec, {
      ...result,
      value: JSON.stringify({ ok: false, code: 'USER_DATA', label: 'visible JSON' }),
    }),
    undefined,
    'arbitrary user-requested JSON must not be mistaken for a Vision Router failure envelope',
  )
})

test('vision describe post-execute guidance preserves canonical tool result and downstream policy', async () => {
  const { ctx, captured } = mockHarnessCtx()
  apply(ctx, Config({ freeFallback: false }))
  const post = captured.on.get('tools/post-execute')
  assert.equal(typeof post, 'function')
  const exec = { name: 'vision_describe', callId: 'call-99', agent: { session: { header: { version: 4 } } } }
  const result = { isError: false, value: '{"x":1}', content: [{ type: 'text', text: '{"x":1}' }] }
  const prior = { role: 'user', id: 'prior', content: [{ type: 'text', text: 'prior' }], source: { kind: 'plugin', plugin: 'other' } }
  const accepted = await post(exec, result, async () => ({ kind: 'accept', additionalContexts: [prior] }))
  assert.equal(accepted.kind, 'accept')
  assert.equal(Object.hasOwn(accepted, 'value'), false)
  assert.equal(Object.hasOwn(accepted, 'content'), false)
  assert.equal(accepted.additionalContexts.length, 2)
  assert.equal(accepted.additionalContexts[0].id, 'vision-router-evidence-success-call-99')
  assert.deepEqual(accepted.additionalContexts[0].source, {
    kind: 'plugin:dsh-vision-router',
    ...(accepted.additionalContexts[0].source.form === 'notice'
      ? { form: 'notice', summary: 'vision_describe succeeded' }
      : {}),
  })
  assert.equal(accepted.additionalContexts[1], prior)
  assert.equal(result.value, '{"x":1}', 'canonical tool value must remain byte-exact')

  const blocked = { kind: 'block', feedback: [{ type: 'text', text: 'blocked' }] }
  assert.equal(await post(exec, result, async () => blocked), blocked)
  const other = { kind: 'accept', additionalContexts: [prior] }
  assert.equal(await post({ ...exec, name: 'vision_ocr' }, result, async () => other), other)
  assert.equal(await post(exec, { ...result, isError: true }, async () => other), other)
  const businessFailure = {
    ...result,
    value: JSON.stringify({
      ok: false,
      code: 'VISION_RATE_LIMITED',
      retryable: false,
      reason: 'rate limited',
    }),
  }
  assert.equal(
    await post(exec, businessFailure, async () => other),
    other,
    'post-execute must not label a Vision Router failure envelope as successful evidence',
  )

})

test('apply skips the chain route by default on the supported Host contract', () => {
  const { ctx, adapters } = mockHarnessCtx({ attachments: 'batch' })
  apply(ctx, Config({}))
  // Tools-first philosophy: no whole-turn chain routing by default, while the
  // vision-http backend and visible wrapper stay mounted. Supported Hosts own
  // deepseek-official, so DVR must not reconstruct the legacy native route.
  assert.equal(adapters.has('vision-chain'), false)
  assert.ok(adapters.has('vision-http'))
  assert.ok(adapters.has('deepseek-vision'))
  assert.equal(adapters.has('deepseek-official-native'), false)
})

test('stealth defaults to false (issue #34: explicit opt-in, no stealth takeover by default)', () => {
  assert.equal(Config({}).stealth, false)
  assert.equal(Config({ stealth: undefined }).stealth, false)
})

test('wrappedProviders pre-fills the stock deepseek-official row out of the box', () => {
  // like the vision chain pre-fills vision-http, the wrappers section ships
  // one visible default row so users see the built-in wrapper at first glance
  assert.deepEqual(Config({}).wrappedProviders, [{ provider: 'deepseek-official', models: [] }])
})


test('autoWrapProviders defaults to true', () => {
  assert.equal(Config({}).autoWrapProviders, true)
  assert.equal(Config({ autoWrapProviders: false }).autoWrapProviders, false)
})
test('the vision chain ships with the built-in free model as its first row', () => {
  assert.deepEqual(Config({}).providers, [
    { provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B', fallbacks: [] },
  ])
})

test('supported Host ownership never rebuilds or resurrects a missing official DeepSeek route', async () => {
  const { ctx, adapters, directories, captured } = mockHarnessCtx({ attachments: 'batch' })
  apply(ctx, Config({ stealth: true }))

  assert.equal(adapters.has('deepseek-official-native'), false)
  assert.equal(adapters.has('deepseek-official'), false)
  assert.equal(
    captured.settingsReads.includes('llm-deepseek'),
    false,
    'supported ownership must never read stock settings to reconstruct a provider',
  )
  assert.ok(adapters.has('deepseek-vision'), 'the visible auto-vision wrapper remains mounted')
  assert.deepEqual(
    directories.filter((entry) => entry.entries.some((row) => row && row.provider === 'deepseek-official')),
    [],
    'modern DVR must never claim the official provider directory when Host ownership is active',
  )

  // If the Host-owned row appears later, the wrapper follows it live instead
  // of requiring a synthetic takeover or plugin restart.
  const lateStock = {
    providerInfo: (provider) => ({ id: provider, name: 'DeepSeek' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (provider) => [
      { provider, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', inputModalities: ['text'] },
    ],
    resolveModel: async (provider, model) => ({ provider, id: model, name: model, inputModalities: ['text'] }),
    stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } },
  }
  ctx.llm.registerAdapter(['deepseek-official'], lateStock)
  const listed = await adapters.get('deepseek-vision').listModels('deepseek-vision')
  assert.deepEqual(listed.map((model) => model.id), ['deepseek-v4-pro'])
  assert.equal(adapters.has('deepseek-official-native'), false)
})

test('internal vision routes have no configurable-provider aliases and retain source settings and image admission', async () => {
  const { ctx, adapters, directories, captured } = mockHarnessCtx({ stockRoute: true, attachments: 'batch' })
  await apply(ctx, Config({}))
  assert.deepEqual(directories, [], 'DVR must not declare a separate configurable provider')
  assert.deepEqual(ctx.llm.listConfigurableProviders().map(row => row.provider), ['deepseek-official'])
  assert.ok(captured.settingsRegistrations.includes('vision-router'), 'real settings namespace must remain registered')
  assert.ok(adapters.has('deepseek-vision'))
  assert.ok(adapters.has('vision-http'))
  const model = await ctx.llm.resolveModelInfo('deepseek-vision', 'deepseek-v4-pro')
  assert.equal(model.provider, 'deepseek-vision')
  assert.deepEqual(model.inputModalities, ['text', 'image'])
  const native = await ctx.llm.resolveModelInfo('deepseek-official', 'deepseek-v4-pro')
  assert.deepEqual(native.inputModalities, ['text'])
})

test('stealth off + alive stock route performs no takeover at all', async () => {
  const { ctx, adapters } = mockHarnessCtx({ stockRoute: true })
  apply(ctx, Config({ stealth: false }))
  // the stock adapter keeps owning deepseek-official; the plugin registers no
  // hidden native route and no public takeover — only the visible wrapper
  assert.equal(adapters.has('deepseek-official-native'), false)
  const stock = adapters.get('deepseek-official')
  const listed = await stock.listModels('deepseek-official')
  assert.deepEqual(listed[0].inputModalities, ['text'])
  assert.ok(adapters.has('deepseek-vision'), 'expected the visible wrapper route')
  assert.equal(adapters.has('deepseek-official-native'), false)
})

// ── catalog routing corrections (issue: opencode-go qwen3.6-plus) ──────────
//
// The pi-ai catalog routes opencode-go/qwen3.6-plus to openai-completions
// while the gateway only serves it on /v1/messages; the correction dispatches
// the pair directly over the Anthropic protocol and stands down the moment
// the resolved catalog agrees.

const opencodeGoChainConfig = {
  providers: [{ provider: 'opencode-go', model: 'qwen3.6-plus' }],
  routing: true,
}

test('catalog correction answers opencode-go/qwen3.6-plus on the Anthropic endpoint', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    opencodeGo: true,
    attachments: true,
    config0: opencodeGoChainConfig,
  })
  apply(ctx, Config(opencodeGoChainConfig))
  const chain = adapters.get('vision-chain')
  assert.ok(chain, 'expected the vision chain route with routing: true')

  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), headers: init.headers, body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'opencode-go/qwen3.6-plus',
      sessionId: 'session-410-chain',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', attachment: { attachmentId: 'img-1', mediaType: 'image/png' } },
            { type: 'text', text: 'What is this?' },
          ],
        },
      ],
    })) {
      chunks.push(chunk)
    }
    // The call went straight to the Anthropic Messages endpoint, not through
    // the harness adapter's openai-completions route.
    assert.equal(captured.url, 'https://opencode.ai/zen/go/v1/messages')
    assert.equal(captured.headers['x-api-key'], 'sk-opencode')
    assert.equal(captured.headers['anthropic-version'], '2023-06-01')
    assert.equal(captured.headers['x-opencode-session'], 'session-410-chain')
    assert.equal(captured.body.model, 'qwen3.6-plus')
    assert.ok(
      captured.body.messages[0].content.some((block) => block.type === 'image'),
      'expected the image to reach the Anthropic payload as a base64 block',
    )
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.text)
      .join('')
    assert.equal(text, 'OK')
    assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
  } finally {
    globalThis.fetch = original
  }
})

test('catalog-corrected Chain sends one-shot system first and preserves explicit sampling only for that call', async () => {
  const config = { ...opencodeGoChainConfig, freeFallback: false, downscale: false }
  const { ctx, adapters } = mockHarnessCtx({ opencodeGo: true, attachments: true, config0: config })
  // Materialized named credentials also participate in Chain's pre-dispatch
  // circuit fingerprint. A malformed cap must not even trigger that read.
  const catalog = ctx.llm.registration('opencode-go').adapter.config
  const profile = {
    ...catalog.profiles().get('opencode-go'), provider: 'opencode-go', apiKeyEnv: 'fixture-corrected-cap',
  }
  catalog.profiles = () => new Map([['opencode-go', profile]])
  const origGet = ctx.get
  let readCount = 0
  let credentialReads = 0
  ctx.get = (name) => {
    if (name === 'credentials') return { async resolve(ref) {
      assert.equal(ref, profile.apiKeyEnv)
      credentialReads++
      return { value: 'fixture-only-key' }
    } }
    const value = origGet(name)
    if (name !== 'attachments') return value
    return {
      ...value,
      async readImage(ref, signal) {
        readCount++
        return value.readImage(ref, signal)
      },
    }
  }
  const original = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    apply(ctx, Config(config))
    const chain = adapters.get('vision-chain')
    assert.ok(chain)
    const messages = [
      { role: 'system', content: [{ type: 'text', text: 'existing system history' }] },
      { role: 'user', content: [
        { type: 'image', attachment: { attachmentId: 'retained-fixture', mediaType: 'image/png' } },
        { type: 'text', text: 'Describe the image.' },
      ] },
    ]
    const request = {
      provider: 'vision-chain',
      model: 'opencode-go/qwen3.6-plus',
      sessionId: 'fixture-corrected-controls',
      messages,
    }
    const collect = async (extra) => Array.fromAsync(chain.stream({ ...request, ...extra }))
    const system = '  explicit one-shot system  '
    const stop = ['  first stop  ', '\nsecond stop']
    const explicit = await collect({ system, temperature: 0, stop, maxTokens: 123 })
    assert.equal(explicit.at(-1)?.reason?.kind, 'stop', JSON.stringify(explicit))
    assert.equal(requests.length, 1)
    assert.equal(readCount, 1)
    assert.equal(credentialReads, 2, 'the fingerprint and wire each use the named credential')
    assert.equal(requests[0].url, 'https://opencode.ai/zen/go/v1/messages')
    assert.equal(requests[0].body.system, system + '\n\nexisting system history')
    assert.equal(requests[0].body.temperature, 0)
    assert.deepEqual(requests[0].body.stop_sequences, stop)
    assert.equal('stop' in requests[0].body, false)
    assert.equal(requests[0].body.max_tokens, 123)
    assert.equal(messages[0].content[0].text, 'existing system history', 'the Host history is not rewritten')

    for (const invalid of [{ system: 7 }, { temperature: Number.NaN }, { stop: 'END' }]) {
      const rejected = await collect(invalid)
      assert.equal(rejected.length, 1)
      assert.equal(rejected[0]?.reason?.failure?.code, 'INVALID_REQUEST')
    }
    assert.equal(requests.length, 1, 'invalid Host controls must not dispatch')
    assert.equal(readCount, 1, 'invalid Host controls must fail before reading private image bytes')

    const credentialReadsBeforeInvalidCaps = credentialReads
    for (const maxTokens of [0, -5, 2.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN, '123', null]) {
      assert.deepEqual(await collect({ maxTokens }), [
        { type: 'finish', reason: { kind: 'error', failure: {
          code: 'INVALID_REQUEST', message: 'corrected route: maxTokens must be a positive safe integer',
        } } },
      ])
    }
    assert.deepEqual([credentialReads, readCount, requests.length], [credentialReadsBeforeInvalidCaps, 1, 1],
      'invalid caps must precede credential lookup, attachment access, wire dispatch, and fallback')

    const defaults = await collect({})
    assert.equal(defaults.at(-1)?.reason?.kind, 'stop')
    assert.equal(requests.length, 2, 'request errors must not trip the provider circuit')
    assert.equal(requests[1].body.system, 'existing system history')
    assert.equal(requests[1].body.max_tokens, 65536, 'keep the Chain default cap')
    assert.equal((await collect({ maxTokens: 70000 })).at(-1)?.reason.kind, 'stop')
    assert.equal(requests[2].body.max_tokens, 70000, 'do not invent a provider ceiling')
    assert.equal(credentialReads, credentialReadsBeforeInvalidCaps + 4,
      'subsequent valid caps still use the normal credential path')
    assert.equal('temperature' in requests[1].body, false)
    assert.equal('stop_sequences' in requests[1].body, false)
  } finally {
    globalThis.fetch = original
  }
})

test('catalog-corrected Chain never dispatches partially delivered retained images', async () => {
  const config = {
    ...opencodeGoChainConfig, downscale: false, freeFallback: false,
    providers: [...opencodeGoChainConfig.providers, { provider: 'fixture-native', model: 'm' }],
  }
  const { ctx, adapters } = mockHarnessCtx({ opencodeGo: true, config0: config })
  const get = ctx.get
  const reads = []
  const native = []
  let badRead
  ctx.get = (name) => name === 'attachments' ? { async readImage({ attachmentId }) {
    reads.push(attachmentId)
    if (attachmentId === 'second-fixture' && badRead === 'throw') {
      throw new Error('HTTP 403 from local storage; /private/fixture.png')
    }
    return { data: attachmentId === 'second-fixture' && badRead === 'empty' ? Buffer.alloc(0)
      : attachmentId === 'second-fixture' && badRead === 'wrong-type' ? '/private/fixture.png'
        : Buffer.from('fixture') }
  } } : get(name)
  ctx.llm.registerAdapter(['fixture-native'], {
    async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } },
  })
  ctx.llm.stream = async function* (options) {
    assert.equal(options.provider, 'fixture-native')
    native.push(options.messages)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'native fixture answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'native fixture answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const wire = []
  const providerTransport = { async fetch(url, init) {
    assert.equal(String(url), 'https://opencode.ai/zen/go/v1/messages')
    wire.push(JSON.parse(init.body))
    return Response.json({ content: [{ type: 'text', text: 'corrected fixture answer' }], stop_reason: 'end_turn' })
  } }
  await apply(ctx, Config(config), { providerTransport })
  const image = (attachmentId, offloaded = false) => ({
    type: 'image', attachment: { attachmentId, mediaType: 'image/png' }, ...(offloaded ? { offloaded } : {}),
  })
  const first = image('first-fixture')
  const second = image('second-fixture')
  const question = { type: 'text', text: 'Describe the pair.' }
  const messages = [{ role: 'user', content: [first, second, question] }]
  const run = (currentMessages = messages) => Array.fromAsync(adapters.get('vision-chain').stream({
    provider: 'vision-chain', model: 'opencode-go/qwen3.6-plus',
    sessionId: 'fixture-corrected-image', messages: currentMessages,
  }))
  const answer = (chunks) => chunks.find(c => c.type === 'text-delta')?.text

  assert.equal(answer(await run()), 'corrected fixture answer')
  assert.equal(wire[0].messages[0].content.filter(c => c.type === 'image').length, 2)
  for (badRead of ['throw', 'empty', 'wrong-type']) {
    reads.length = 0
    const chunks = await run()
    assert.equal(answer(chunks), 'native fixture answer', badRead)
    assert.equal(chunks.filter(c => c.type === 'finish').length, 1)
    assert.deepEqual(reads, ['first-fixture', 'second-fixture'])
    assert.deepEqual(native.at(-1), messages, 'fallback gets the unmodified retained images')
    assert.equal(wire.length, 1, 'already encoded pixels must not dispatch as a partial request')
  }

  badRead = 'throw'
  reads.length = 0
  const offloaded = await run([{ role: 'user', content: [first, image('second-fixture', true), question] }])
  assert.equal(answer(offloaded), 'corrected fixture answer')
  assert.deepEqual(reads, ['first-fixture'])
  assert.equal(wire.at(-1).messages[0].content.filter(c => c.type === 'image').length, 1)
  assert.ok(wire.at(-1).messages[0].content.some(c => c.type === 'text' && /image omitted to fit request image limits/.test(c.text)))
  badRead = undefined
  assert.equal(answer(await run()), 'corrected fixture answer', 'an attachment failure must not trip provider health')
  assert.equal(wire.at(-1).messages[0].content.filter(c => c.type === 'image').length, 2)
  assert.equal(native.length, 3)
})

test('catalog-corrected Chain can retry when the retained-image service becomes available', async () => {
  const config = { ...opencodeGoChainConfig, downscale: false, freeFallback: false }
  const { ctx, adapters } = mockHarnessCtx({ opencodeGo: true, config0: config })
  const get = ctx.get
  let mounted = false
  ctx.get = (name) => name === 'attachments' && mounted
    ? { async readImage() { return { data: Buffer.from('fixture') } } } : get(name)
  let dispatched = 0
  const providerTransport = { async fetch(url) {
    assert.equal(String(url), 'https://opencode.ai/zen/go/v1/messages')
    dispatched++
    return Response.json({ content: [{ type: 'text', text: 'corrected fixture answer' }] })
  } }
  await apply(ctx, Config(config), { providerTransport })
  const run = () => Array.fromAsync(adapters.get('vision-chain').stream({
    provider: 'vision-chain', model: 'opencode-go/qwen3.6-plus', sessionId: 'fixture-corrected-image-service',
    messages: [{ role: 'user', content: [
      { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } },
      { type: 'text', text: 'Describe the fixture.' },
    ] }],
  }))
  const failed = await run()
  assert.equal(failed.length, 1)
  assert.equal(failed[0].reason.failure.code, 'VISION_CHAIN_EXHAUSTED')
  assert.match(failed[0].reason.failure.message, /retained image could not be delivered/)
  assert.equal(dispatched, 0)
  mounted = true
  assert.equal((await run()).at(-1)?.reason.kind, 'stop')
  assert.equal(dispatched, 1, 'missing local image service must not poison a later provider call')
})

test('corrected vision_describe still sends its own prompt and auxiliary token budget', async () => {
  const config = {
    ...opencodeGoChainConfig, progressiveTools: true, freeFallback: false,
    downscale: false, cache: false,
  }
  const { ctx, captured } = mockHarnessCtx({ opencodeGo: true, attachments: true, config0: config })
  const originalGet = ctx.get.bind(ctx)
  ctx.get = (name) => name === 'fs'
    ? {
      resolve: async (value) => value,
      readBytes: async () => Buffer.from('fake-png-bytes'),
    }
    : originalGet(name)
  const original = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'fixture evidence' }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    apply(ctx, Config(config))
    const activate = captured.tools.find(entry => entry?.name === 'vision_activate')
    assert.ok(activate)
    await activate.execute({}, {})
    const describe = captured.tools.find(entry => entry?.name === 'vision_describe')
    assert.ok(describe)
    const result = await describe.execute(
      { paths: ['/tmp/fake.png'], question: 'Describe this fixture' },
      { agent: { session: { header: { id: 'fixture-corrected-auxiliary' }, events: [] } } },
    )
    assert.equal(result, 'fixture evidence')
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, 'https://opencode.ai/zen/go/v1/messages')
    assert.match(JSON.stringify(requests[0].body.messages), /Describe this fixture/)
    assert.equal(requests[0].body.max_tokens, 4096)
    assert.equal('system' in requests[0].body, false)
    assert.equal('temperature' in requests[0].body, false)
    assert.equal('stop_sequences' in requests[0].body, false)
  } finally {
    globalThis.fetch = original
  }
})

test('catalog-corrected Chain candidate declines Host tools before any HTTP dispatch', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    opencodeGo: true, attachments: true, config0: opencodeGoChainConfig,
  })
  apply(ctx, Config(opencodeGoChainConfig))
  const chain = adapters.get('vision-chain')
  const original = globalThis.fetch
  let dispatches = 0
  globalThis.fetch = async () => {
    dispatches++
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const options = {
    provider: 'vision-chain',
    model: 'opencode-go/qwen3.6-plus',
    sessionId: 'fixture-chain-tool-contract',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }],
  }
  const tool = { name: 'fixture', description: 'fixture', parameters: { type: 'object', properties: {} } }
  const collect = async (extra) => {
    const chunks = []
    for await (const chunk of chain.stream({ ...options, ...extra })) chunks.push(chunk)
    return chunks
  }
  try {
    for (const scope of [{ tools: [tool] }, { toolHistory: { tools: [tool], updates: [] } },
      { toolHistory: { tools: [], updates: [{ messageId: 'm1', additions: [tool] }] } }]) {
      const chunks = await collect(scope)
      assert.equal(chunks.length, 1)
      assert.equal(chunks[0].reason.kind, 'error')
      assert.match(chunks[0].reason.failure.message, /cannot carry Host tool declarations or history/)
    }
    assert.equal(dispatches, 0)
    const plain = await collect({})
    assert.equal(plain.at(-1)?.reason.kind, 'stop', JSON.stringify(plain))
    assert.equal(dispatches, 1, 'unsupported requests must not mark the route unhealthy')
  } finally {
    globalThis.fetch = original
  }
})

test("vision Chain can hand a corrected route's refused tools to a native candidate", async () => {
  const config = {
    ...opencodeGoChainConfig,
    freeFallback: false,
    providers: [...opencodeGoChainConfig.providers, { provider: 'fixture-native', model: 'm' }],
  }
  const { ctx, adapters, captured } = mockHarnessCtx({
    opencodeGo: true, attachments: true, config0: config,
  })
  ctx.llm.registerAdapter(['fixture-native'], {
    async resolveModel(provider, id) {
      return { provider, id, name: id, inputModalities: ['text', 'image'] }
    },
  })
  apply(ctx, Config(config))
  const chain = adapters.get('vision-chain')
  const original = globalThis.fetch
  let dispatched = 0
  globalThis.fetch = async () => { dispatched++; throw new Error('unexpected corrected transport') }
  const tools = [{ name: 'fixture', description: 'fixture', parameters: { type: 'object', properties: {} } }]
  const toolHistory = { tools, updates: [] }
  try {
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'opencode-go/qwen3.6-plus',
      sessionId: 'fixture-chain-native-tools',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }],
      maxTokens: 0, // The corrected candidate is already ineligible; the native target owns its cap.
      tools,
      toolHistory,
    })) chunks.push(chunk)
    assert.equal(chunks.at(-1)?.reason.kind, 'stop', JSON.stringify(chunks))
    assert.equal(dispatched, 0)
    const request = captured.streamCalls.find(row => row.provider === 'fixture-native')
    assert.ok(request)
    assert.deepEqual(request.tools, tools)
    assert.deepEqual(request.toolHistory, toolHistory)
  } finally {
    globalThis.fetch = original
  }
})

test('vision chain never attributes a successful answer to an offloaded history image', async () => {
  const store = createSessionVisionStateStore()
  const owner = { id: 'session-offload-memory-owner' }
  const offloadedId = 'sha256:1111111111111111'
  const retainedId = 'sha256:2222222222222222'
  store.recordAttachments(owner, [
    { attachmentId: offloadedId, mediaType: 'image/png' },
    { attachmentId: retainedId, mediaType: 'image/png' },
  ])

  const { ctx, adapters } = mockHarnessCtx({
    opencodeGo: true,
    attachments: true,
    config0: opencodeGoChainConfig,
  })
  apply(ctx, Config(opencodeGoChainConfig), { sessionVision: { stateStore: store } })
  const chain = adapters.get('vision-chain')
  assert.ok(chain)

  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ content: [{ type: 'text', text: 'retained image answer' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  try {
    for await (const _chunk of chain.stream({
      provider: 'vision-chain',
      model: 'opencode-go/qwen3.6-plus',
      sessionId: 'session-offload-memory-wire',
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            offloaded: true,
            attachment: { attachmentId: offloadedId, mediaType: 'image/png' },
          },
          {
            type: 'image',
            attachment: { attachmentId: retainedId, mediaType: 'image/png' },
          },
          { type: 'text', text: 'continue' },
        ],
      }],
    })) {
      // drain
    }
  } finally {
    globalThis.fetch = original
  }

  assert.equal(store.hasDescription(owner, offloadedId), false)
  assert.equal(store.getDescription(owner, retainedId), 'retained image answer')
})

test('vision_describe threads the live DSH session id into its child Harness call', async () => {
  const config = {
    // This test targets dynamic deep-tool activation, an explicit opt-in
    // after the #865 production default was made schema-stable.
    progressiveTools: true,
    providers: [{ provider: 'opencode-go', model: 'qwen3.6-plus' }],
    downscale: false,
  }
  const { ctx, captured } = mockHarnessCtx({
    opencodeGo: 'fixed',
    attachments: true,
    config0: config,
  })
  const originalGet = ctx.get.bind(ctx)
  ctx.get = (name) => {
    if (name === 'fs') {
      return {
        resolve: async (value) => value,
        readBytes: async () => Buffer.from('fake-png-bytes'),
      }
    }
    return originalGet(name)
  }
  let seen
  let seenAffinityScope
  ctx.llm.stream = async function* (options) {
    seen = options
    seenAffinityScope = currentVisionSessionAffinityId()
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'saw it' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'saw it' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  apply(ctx, Config(config))
  const activate = captured.tools.find((entry) => entry?.name === 'vision_activate')
  assert.ok(activate)
  await activate.execute({}, {})
  const describe = captured.tools.find((entry) => entry?.name === 'vision_describe')
  assert.ok(describe)
  const result = await describe.execute(
    { paths: ['/tmp/fake.png'], question: 'what is here?' },
    { agent: { session: { header: { id: 'session-410-tool' }, events: [] } } },
  )
  assert.equal(result, 'saw it')
  assert.equal(seen?.provider, 'opencode-go')
  assert.equal(seen?.model, 'qwen3.6-plus')
  assert.equal(seen?.sessionId, 'session-410-tool')
  assert.equal(seenAffinityScope, 'session-410-tool')
})

test('Host OpenCode Go path rejects a non-wire-safe session before pi-ai starts', async () => {
  const config = {
    providers: [{ provider: 'opencode-go', model: 'qwen3.6-plus' }],
    routing: true,
    freeFallback: false,
    downscale: false,
  }
  const { ctx, adapters } = mockHarnessCtx({
    opencodeGo: 'fixed',
    attachments: true,
    config0: config,
  })
  apply(ctx, Config(config))
  const chain = adapters.get('vision-chain')
  assert.ok(chain)
  let hostCalls = 0
  ctx.llm.stream = async function* () {
    hostCalls += 1
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const chunks = []
  for await (const chunk of chain.stream({
    provider: 'vision-chain',
    model: 'opencode-go/qwen3.6-plus',
    sessionId: '会话-123',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'What is this?' }] }],
  })) chunks.push(chunk)
  assert.equal(hostCalls, 0)
  const finish = chunks.at(-1)
  assert.equal(finish?.type, 'finish')
  assert.equal(finish?.reason?.kind, 'error')
  assert.match(finish?.reason?.failure?.message ?? '', /not safe for an HTTP header/)
})

test('the correction stands down once the catalog routes the pair correctly', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    opencodeGo: 'fixed',
    attachments: true,
    config0: opencodeGoChainConfig,
  })
  apply(ctx, Config(opencodeGoChainConfig))
  const chain = adapters.get('vision-chain')
  assert.ok(chain)
  let seenHarnessOptions
  let seenAffinityScope
  ctx.llm.stream = async function* (options) {
    seenHarnessOptions = options
    seenAffinityScope = currentVisionSessionAffinityId()
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const original = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = async (url, init) => {
    fetchCalls += 1
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'SHOULD NOT RUN' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'opencode-go/qwen3.6-plus',
      sessionId: 'session-410-normal-chain',
      maxTokens: 0, // An inactive correction must not reject a delegated cap.
      messages: [{ role: 'user', content: [{ type: 'text', text: 'What is this?' }] }],
    })) {
      chunks.push(chunk)
    }
    assert.equal(fetchCalls, 0, 'the corrected Anthropic path must not run once upstream is fixed')
    assert.equal(seenHarnessOptions?.sessionId, 'session-410-normal-chain')
    assert.equal(seenAffinityScope, 'session-410-normal-chain')
    assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
  } finally {
    globalThis.fetch = original
  }
})

// ── legacy routing fallback (routing: true, chainRoute: '') ────────────────
//
// Regression guard: the agent/request fallback used to read current.provider /
// current.model, but `current` is a function — so every image turn in legacy
// routing mode was switched to provider/model undefined. It must route to the
// first chain pair instead, and leave the config alone when it is already on
// that pair.

function legacyRoutingHarness(configOverrides = {}) {
  const config = {
    provider: 'openrouter',
    providers: [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
    routing: true,
    chainRoute: '',
    autoActivateOnImage: false,
    ...configOverrides,
  }
  const { ctx, captured } = mockHarnessCtx({ config0: config })
  apply(ctx, Config(config))
  const session = { events: [] }
  const payload = {
    agent: { session },
    turn: 7,
    messages: [
      {
        role: 'user',
        content: [{ type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } }],
      },
    ],
  }
  return {
    ctx,
    captured,
    session,
    payload,
    preStep: captured.on.get('agent/pre-step'),
    request: captured.on.get('agent/request'),
  }
}


function modernMidTurnRoutingHarness(tailSteps) {
  const config = {
    provider: 'openrouter',
    providers: [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
    routing: true,
    chainRoute: '',
    autoActivateOnImage: false,
  }
  const { ctx, captured } = mockHarnessCtx({ config0: config })
  let syncReads = 0
  const session = {
    id: 'modern-midturn-session',
    snapshotEvents() { syncReads += 1; throw new Error('deprecated sync history read') },
  }
  Object.defineProperty(session, 'events', {
    get() { syncReads += 1; throw new Error('deprecated bare history read') },
  })
  const tailCalls = []
  let tailIndex = 0
  const sessionEventTailReader = async (_session, anchorSeq, options) => {
    tailCalls.push({ anchorSeq, options })
    const step = tailSteps[tailIndex++]
    if (step instanceof Error) throw step
    return step
  }
  apply(ctx, Config(config), {
    sessionTurnResolver: {
      turnOf: () => 7,
      eventAnchorOf: () => 5,
    },
    sessionEventTailReader,
  })
  const payload = {
    agent: { session },
    turn: 7,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'continue' }] }],
  }
  return {
    payload,
    preStep: captured.on.get('agent/pre-step'),
    request: captured.on.get('agent/request'),
    tailCalls,
    syncReads: () => syncReads,
  }
}

test('agent/request detects a modern mid-turn tool image through async Session tail reads only', async () => {
  const toolImage = {
    seq: 7,
    type: 'tool/result',
    data: {
      message: {
        content: [{
          type: 'tool-result',
          content: [{ type: 'image', attachment: { attachmentId: 'sha256:0123456789abcdef0123456789abcdef' } }],
        }],
      },
    },
  }
  const harness = modernMidTurnRoutingHarness([
    { supported: true, events: [], capturedThroughSeq: 6, truncated: false },
    { supported: true, events: [toolImage], capturedThroughSeq: 7, truncated: false },
  ])
  await harness.preStep(harness.payload, async () => ({ messages: harness.payload.messages }))
  const routed = await harness.request(harness.payload, async () => ({
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
  }))
  assert.equal(routed.provider, 'openrouter')
  assert.equal(routed.model, 'qwen/qwen3-vl-235b-a22b-instruct')
  assert.equal(harness.syncReads(), 0)
  assert.deepEqual(harness.tailCalls, [
    { anchorSeq: 5, options: { collect: false } },
    { anchorSeq: 6, options: undefined },
  ])
})

test('agent/request keeps a modern text-only turn on the text route after an empty async tail scan', async () => {
  const harness = modernMidTurnRoutingHarness([
    { supported: true, events: [], capturedThroughSeq: 6, truncated: false },
    { supported: true, events: [{ seq: 7, type: 'step/start', data: {} }], capturedThroughSeq: 7, truncated: false },
  ])
  await harness.preStep(harness.payload, async () => ({ messages: harness.payload.messages }))
  const routed = await harness.request(harness.payload, async () => ({
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
  }))
  assert.equal(routed.provider, 'deepseek-official')
  assert.equal(routed.model, 'deepseek-v4-pro')
  assert.equal(harness.syncReads(), 0)
})

test('agent/request routes conservatively to vision when an advertised modern tail read fails', async () => {
  const harness = modernMidTurnRoutingHarness([
    { supported: true, events: [], capturedThroughSeq: 6, truncated: false },
    new Error('SessionQuery transient failure'),
  ])
  await harness.preStep(harness.payload, async () => ({ messages: harness.payload.messages }))
  const routed = await harness.request(harness.payload, async () => ({
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
  }))
  assert.equal(routed.provider, 'openrouter')
  assert.equal(routed.model, 'qwen/qwen3-vl-235b-a22b-instruct')
  assert.equal(harness.syncReads(), 0)
})

test('agent/request legacy routing sends image turns to the first chain pair', async () => {
  const { payload, preStep, request } = legacyRoutingHarness()
  assert.equal(typeof preStep, 'function')
  assert.equal(typeof request, 'function')
  await preStep(payload, async () => ({ messages: payload.messages }))
  const routed = await request(payload, async () => ({
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
  }))
  assert.equal(routed.provider, 'openrouter')
  assert.equal(routed.model, 'qwen/qwen3-vl-235b-a22b-instruct')
  // the effort belongs to the previous provider and must be dropped on switch
  assert.equal(routed.reasoningEffort, undefined)
})

test('agent/request legacy routing keeps the config when already on the first pair', async () => {
  const { payload, preStep, request } = legacyRoutingHarness()
  await preStep(payload, async () => ({ messages: payload.messages }))
  const config0 = {
    provider: 'openrouter',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
  }
  const routed = await request(payload, async () => ({ ...config0 }))
  assert.deepEqual(routed, config0)
})

test('Host-native B: Core rejects LM Studio native history before image or wire I/O', async () => {
  const config = {
    routing: false, freeFallback: false, autoWrapProviders: false, downscale: false,
    wrappedProviders: [], providers: [],
    localLmStudio: { enabled: true, model: 'fixture', format: 'lmstudio', baseURL: 'http://127.0.0.1:9/v1' },
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  const get = ctx.get.bind(ctx)
  let imageReads = 0
  ctx.get = (name) => name === 'attachments' ? {
    async readImage() { imageReads++; return { data: Buffer.from('fixture') } },
  } : get(name)
  await apply(ctx, Config(config))
  const adapter = adapters.get('vision-http')
  assert.ok(adapter)
  const previousFetch = globalThis.fetch
  let requests = 0
  globalThis.fetch = async () => {
    requests++
    return Response.json({ output: [{ type: 'message', content: 'should not see this' }] })
  }
  try {
    const image = { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } }
    const user = { role: 'user', content: [image] }
    for (const role of ['assistant', 'tool', 'developer', 'system']) {
      const chunks = []
      for await (const chunk of adapter.stream({
        provider: 'vision-http', model: 'local-lmstudio/fixture',
        messages: [user, { role, content: [{ type: 'text', text: 'role-bearing history' }] }],
      })) chunks.push(chunk)
      assert.equal(chunks.length, 1, role)
      assert.equal(chunks[0].type, 'finish', role)
      assert.equal(chunks[0].reason?.kind, 'error', role)
      assert.equal(chunks[0].reason?.failure?.code, 'UNSUPPORTED_CONTENT', role)
      assert.equal(imageReads, 0, role)
      assert.equal(requests, 0, role)
    }
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('Host-native B: Core reports native LM Studio outcomes without invented usage', async () => {
  const config = {
    routing: false, freeFallback: false, autoWrapProviders: false, downscale: false,
    wrappedProviders: [], providers: [],
    localLmStudio: { enabled: true, model: 'fixture', format: 'lmstudio', baseURL: 'http://127.0.0.1:9/v1' },
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  await apply(ctx, Config(config))
  const adapter = adapters.get('vision-http')
  const previousFetch = globalThis.fetch
  let fixture
  let calls = 0
  globalThis.fetch = async (url, init) => {
    assert.equal(new URL(url).pathname, '/api/v1/chat')
    const request = JSON.parse(init.body)
    assert.equal(request.store, false)
    assert.equal(request.previous_response_id, undefined)
    assert.equal(request.max_output_tokens, 17)
    calls++
    return new Response(fixture.body, { headers: { 'content-type': 'application/json' } })
  }
  try {
    for (fixture of lmStudioNativeOutcomeCases) {
      const chunks = []
      for await (const chunk of adapter.stream({
        provider: 'vision-http', model: 'local-lmstudio/fixture', maxTokens: 17,
        messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }],
      })) chunks.push(chunk)
      assert.equal(chunks.at(-1)?.type, 'finish', fixture.name)
      assert.equal(chunks.at(-1)?.reason?.kind, fixture.expected.kind, fixture.name)
      assert.equal(chunks.at(-1)?.reason?.failure?.code, fixture.expected.code, fixture.name)
      assert.equal(chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join(''),
        fixture.expected.text ?? '', fixture.name)
      assert.ok(!chunks.some((chunk) => chunk.type === 'usage'), fixture.name)
    }
    assert.equal(calls, lmStudioNativeOutcomeCases.length)
  } finally {
    globalThis.fetch = previousFetch
  }
})

// Run the actual Core adapter and capture the final outbound wire. The
// tools observation is still temporary characterization, not a supported
// tool contract.
test('Host-native B: vision-http preserves system, budget and sampling on the wire', async () => {
  const config = {
    freeFallback: false, routing: false, autoWrapProviders: false,
    wrappedProviders: [], providers: [],
    httpProviders: [{ name: 'contract-fixture', baseURL: 'https://example.test/v1',
      model: 'vision-model', apiKeyEnv: '', maxTokens: 321 }],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  await apply(ctx, Config(config))
  const http = adapters.get('vision-http')
  assert.ok(http)
  const bodies = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'fixture answer' }, finish_reason: 'stop' }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const baseRequest = {
      provider: 'vision-http', model: 'contract-fixture/vision-model',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'fixture history system' }] },
        { role: 'user', content: [{ type: 'text', text: 'fixture question' }] },
      ],
      signal: AbortSignal.timeout(5000),
    }
    const stopSequences = ['  fixture stop  ', '\nnext sequence']
    const requests = [
      ['plain', {}],
      ['one-shot system', { system: 'fixture one-shot system' }],
      ['caller cap below backend cap', { maxTokens: 17 }],
      ['caller cap above backend cap', { maxTokens: 512 }],
      ['temperature', { temperature: 0.125 }],
      ['zero temperature', { temperature: 0 }],
      ['stop', { stop: stopSequences }],
      ['empty stop', { stop: [] }],
      ['tools', { tools: [{ name: 'fixture_tool', description: 'fixture', parameters: { type: 'object', properties: {} } }] }],
    ]
    for (const [field, extra] of requests) {
      const start = bodies.length
      const chunks = []
      for await (const chunk of http.stream({ ...baseRequest, ...extra })) chunks.push(chunk)
      assert.equal(bodies.length, start + 1, field + ': baseline dispatches once')
      assert.equal(chunks.at(-1)?.reason?.kind, 'stop', field + ': baseline reports success')
    }
    const [plain, system, smaller, larger, temperature, zero, withStop, emptyStop, tools] = bodies
    const history = [
      { role: 'system', content: [{ type: 'text', text: 'fixture history system' }] },
      { role: 'user', content: [{ type: 'text', text: 'fixture question' }] },
    ]
    assert.equal(plain.model, 'vision-model')
    assert.equal(plain.max_tokens, 321)
    assert.deepEqual(plain.messages, history)
    assert.deepEqual(system.messages, [
      { role: 'system', content: [{ type: 'text', text: 'fixture one-shot system' }] },
      ...history,
    ])
    assert.deepEqual(baseRequest.messages, history, 'Host history is not mutated')
    assert.equal(smaller.max_tokens, 17)
    assert.equal(larger.max_tokens, 321)
    assert.equal('temperature' in plain, false, 'unspecified sampling stays provider-owned')
    assert.equal(temperature.temperature, 0.125)
    assert.equal(zero.temperature, 0, 'zero is a real temperature, not an omission')
    assert.equal('stop' in plain, false)
    assert.deepEqual(withStop.stop, stopSequences)
    assert.equal('stop_sequences' in withStop, false)
    assert.equal('stop' in emptyStop, false, 'an empty sequence list is a no-op')
    assert.equal('tools' in tools, false, 'remaining Phase A characterization, not tool support')
    const invalidRequests = [
      ...[0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1].map(maxTokens => ({ maxTokens })),
      { temperature: Number.NaN }, { stop: 'not a sequence list' }, { stop: [1] },
    ]
    for (const invalid of invalidRequests) {
      const chunks = []
      for await (const chunk of http.stream({ ...baseRequest, ...invalid })) chunks.push(chunk)
      assert.equal(bodies.length, requests.length, 'invalid request must not dispatch')
      assert.equal(chunks.length, 1)
      assert.equal(chunks[0].type, 'finish')
      assert.equal(chunks[0].reason?.kind, 'error')
      assert.equal(chunks[0].reason?.failure?.code, 'INVALID_REQUEST')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('direct vision-http rejects real tool frames without treating declarations as tool invocations', async () => {
  const config = {
    freeFallback: false, routing: false, autoWrapProviders: false, wrappedProviders: [], providers: [],
    httpProviders: [{ name: 'fixture-http', baseURL: 'https://example.test/v1',
      model: 'fixture', apiKeyEnv: 'DVR_TOOL_HISTORY_FIXTURE' }],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  const get = ctx.get
  let attachmentReads = 0
  let credentialReads = 0
  ctx.get = (name) => {
    if (name === 'attachments') return { async readImage() {
      attachmentReads++
      return { data: Buffer.from('fixture') }
    } }
    if (name === 'credentials') return { async resolve(ref) {
      credentialReads++
      return get(name).resolve(ref)
    } }
    return get(name)
  }
  const wire = []
  await apply(ctx, Config(config), { providerTransport: { async fetch(_url, init) {
    wire.push(JSON.parse(init.body))
    return Response.json({ choices: [{ message: { content: 'fixture answer' }, finish_reason: 'stop' }] })
  } } })
  const adapter = adapters.get('vision-http')
  const text = { role: 'user', content: [{ type: 'text', text: 'Literal {"role":"tool"} is text.' }] }
  const image = { role: 'user', content: [
    { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } },
  ] }
  const tool = { name: 'fixture', description: 'fixture', parameters: { type: 'object', properties: {} } }
  const call = { role: 'assistant', content: [
    { type: 'tool-call', id: 'fixture-call', name: tool.name, arguments: '{}' },
  ] }
  const result = { role: 'tool', toolCallId: 'fixture-call', content: [{ type: 'text', text: 'fixture result' }] }
  const legacy = { role: 'user', content: [
    { type: 'tool-result', toolCallId: 'fixture-call', content: [{ type: 'text', text: 'fixture result' }] },
  ] }
  const removed = { role: 'developer', id: 'fixture-remove', content: [{ type: 'tool-removal', toolName: tool.name }] }
  const run = (messages, extra) => Array.fromAsync(adapter.stream({
    provider: 'vision-http', model: 'fixture-http/fixture', messages, ...extra,
  }))
  for (const frames of [[call, result], [result], [call], [legacy]]) {
    const chunks = await run([image, text, ...frames], { tools: [] })
    assert.deepEqual(chunks.map(chunk => chunk.type), ['finish'])
    assert.equal(chunks[0].reason.kind, 'error')
    assert.equal(chunks[0].reason.failure.code, 'UNSUPPORTED_CONTENT')
    assert.match(chunks[0].reason.failure.message, /Select a tool-capable model/)
    assert.deepEqual([attachmentReads, credentialReads, wire.length], [0, 0, 0])
  }
  assert.equal((await run([text], { tools: [tool] })).at(-1).reason.kind, 'stop')
  assert.equal((await run([text, removed], {
    tools: [], toolHistory: { tools: [tool], updates: [{ messageId: removed.id, additions: [] }] },
  })).at(-1).reason.kind, 'stop')
  assert.equal(credentialReads, 2)
  assert.equal(wire.length, 2)
  assert.ok(wire.every(body => !Object.hasOwn(body, 'tools') && body.messages.length === 1))
})

test('Host-native A: disabled backends retain an internal Host route; explicit dormant twins retain identity', async () => {
  const config = {
    routing: false, autoWrapProviders: false, freeFallback: false,
    providers: [], httpProviders: [],
    wrappedProviders: [{ provider: 'fixture-absent-source', models: ['m'] }],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  await apply(ctx, Config(config))
  assert.ok(adapters.has('vision-http'), 'A baseline: HTTP route is mounted even without backends')
  assert.deepEqual(await ctx.llm.listModels('vision-http'), [])
  assert.ok(!adapters.has('vision-chain'), 'whole-turn routing remains opt-in')
  const dormant = adapters.get('fixture-absent-source-vision')
  assert.ok(dormant, '#983: explicit identity must survive absent source')
  assert.deepEqual(await dormant.listModels(), [])
  await assert.rejects(() => dormant.resolveModel('fixture-absent-source-vision', 'm'), /no adapter registered yet/)
  assert.equal(ctx.llm.listConfigurableProviders().some(row => row.provider === 'vision-http' || row.provider === 'fixture-absent-source-vision'), false)
})

test('vision-http resolveModel returns exact id metadata (llm service contract)', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  apply(ctx, Config({}))
  const http = adapters.get('vision-http')
  assert.ok(http)
  const resolved = await http.resolveModel('vision-http', 'ovh/Qwen2.5-VL-72B-Instruct')
  assert.equal(resolved.provider, 'vision-http')
  assert.equal(resolved.id, 'ovh/Qwen2.5-VL-72B-Instruct')
  assert.equal(typeof resolved.name, 'string')
  assert.ok(resolved.name.length > 0)
  // the llm service would reject string reasoning efforts (INVALID_MODEL_REASONING)
  assert.equal(resolved.reasoning, undefined)
  await assert.rejects(
    () => http.resolveModel('vision-http', 'nope/missing'),
    /unknown model/,
  )
})

test('vision-http stream emits the indexed block protocol the assemblers need', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  apply(ctx, Config({}))
  const http = adapters.get('vision-http')
  assert.ok(http)
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  try {
    const chunks = []
    for await (const chunk of http.stream({
      provider: 'vision-http',
      model: 'ovh/Qwen2.5-VL-72B-Instruct',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
    })) chunks.push(chunk)
    const kinds = chunks.map((c) => c.type)
    assert.ok(kinds.includes('block-start'))
    const delta = chunks.find((c) => c.type === 'text-delta')
    assert.equal(delta.index, 0)
    assert.equal(delta.text, 'hi')
    const finish = chunks.find((c) => c.type === 'finish')
    assert.equal(finish.reason.kind, 'stop')
    // the tool's chunk assembler must recover the full text
    const assembler = createChunkAssembler()
    for (const chunk of chunks) assembler.push(chunk)
    assert.equal(assembler.finish(), 'hi')
  } finally {
    globalThis.fetch = original
  }
})

test('apply registers the vision-tools skill with source and content', () => {
  const { ctx, captured } = mockHarnessCtx({ skills: true })
  // Skill is only needed when tools mount progressively; all-at-boot mode
  // already exposes the same tools and must not add this skill by default.
  apply(ctx, Config({ progressiveTools: true }))
  const skill = captured.skills.find((s) => s.name === 'vision-tools')
  assert.ok(skill, 'expected the vision-tools skill registration')
  // the skill registry validates the LOADED definition against these fields
  assert.equal(typeof skill.source, 'string')
  assert.ok(skill.source.length > 0)
  assert.equal(typeof skill.content, 'string')
  assert.ok(skill.content.includes('vision_describe') || skill.content.includes('vision_ground'))
})

test('auto-wrap discovers existing providers including native vision models', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  const mixed = {
    providerInfo: (p) => ({ id: p, name: 'MiniMax' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'minimax-m2.7', name: 'MiniMax M2.7', inputModalities: ['text'] },
      { provider: p, id: 'minimax-vision-native', name: 'MiniMax Vision', inputModalities: ['text', 'image'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p,
      id: m,
      name: m,
      inputModalities: m === 'minimax-vision-native' ? ['text', 'image'] : ['text'],
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['minimax'], mixed)
  apply(ctx, Config({}))
  const twin = adapters.get('minimax-vision')
  assert.ok(twin, 'expected an automatically discovered minimax-vision twin')
  const listed = await twin.listModels('minimax-vision')
  assert.deepEqual(listed.map((m) => m.id), ['minimax-m2.7', 'minimax-vision-native'])
  for (const model of listed) assert.deepEqual(model.inputModalities, ['text', 'image'])
})

test('auto-wrap follows providers that become live after plugin apply', async () => {
  const { ctx, adapters, captured } = mockHarnessCtx()
  apply(ctx, Config({}))
  assert.equal(adapters.has('opencode-go-vision'), false)
  const thirdParty = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], thirdParty)
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire)
  fire()
  assert.ok(adapters.has('opencode-go-vision'), 'expected the live provider to be auto-wrapped')
  const listed = await adapters.get('opencode-go-vision').listModels('opencode-go-vision')
  assert.deepEqual(listed.map((m) => m.id), ['deepseek-v4-flash'])
})

test('auto-wrap can be disabled while explicit wrappedProviders still work', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  const thirdParty = {
    providerInfo: (p) => ({ id: p, name: p }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [{ provider: p, id: 'm1', name: 'm1', inputModalities: ['text'] }],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['minimax'], thirdParty)
  ctx.llm.registerAdapter(['opencode-go'], thirdParty)
  apply(ctx, Config({
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'opencode-go', models: [] }],
  }))
  assert.equal(adapters.has('minimax-vision'), false)
  assert.ok(adapters.has('opencode-go-vision'))
})

test('apply registers an image-capable twin route for wrappedProviders', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  // register a third-party text-only provider in the mock before apply
  const thirdParty = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], thirdParty)
  apply(ctx, Config({
    wrappedProviders: [{ provider: 'opencode-go', models: ['deepseek-v4-flash'] }],
  }))
  const twin = adapters.get('opencode-go-vision')
  assert.ok(twin, 'expected the opencode-go-vision twin route')
  const listed = await twin.listModels('opencode-go-vision')
  assert.deepEqual(listed.map((m) => m.id), ['deepseek-v4-flash'])
  assert.deepEqual(listed[0].inputModalities, ['text', 'image'])
  const resolved = await twin.resolveModel('opencode-go-vision', 'deepseek-v4-flash')
  assert.deepEqual(resolved.inputModalities, ['text', 'image'])
  // text turns delegate to the original provider with image-free messages
  let delegateCall
  ctx.llm.stream = async function* (options) {
    delegateCall = options
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const messages = [
    { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } }, { type: 'text', text: '看这张图' }] },
  ]
  for await (const _c of twin.stream({ provider: 'opencode-go-vision', model: 'deepseek-v4-flash', messages })) {
    /* drain */
  }
  assert.equal(delegateCall.provider, 'opencode-go')
  assert.equal(delegateCall.messages[0].content.filter((b) => b.type === 'image').length, 0)
  assert.ok(delegateCall.messages[0].content[0].text.includes('img-1'))
})

test('twin mirrors the source reasoning metadata one-to-one (defaultEffort inheritance)', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    config0: { wrappedProviders: [{ provider: 'opencode-go', models: [] }] },
  })
  const source = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      {
        provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'],
        reasoning: { efforts: ['low', 'high', 'max'], defaultEffort: 'high' },
      },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
      reasoning: { efforts: ['low', 'high', 'max'], defaultEffort: 'high' },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], source)
  apply(ctx, Config({}))
  const twin = adapters.get('opencode-go-vision')
  const listed = await twin.listModels('opencode-go-vision')
  assert.equal(listed[0].reasoning.defaultEffort, 'high')
  assert.deepEqual(listed[0].reasoning.efforts, ['low', 'high', 'max'])
  const resolved = await twin.resolveModel('opencode-go-vision', 'deepseek-v4-flash')
  assert.equal(resolved.reasoning.defaultEffort, 'high')
})

test('twin wrapper re-injects the last explicit reasoningEffort on later steps (issue #103)', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    config0: { wrappedProviders: [{ provider: 'opencode-go', models: [] }] },
  })
  const source = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'm', name: 'M', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], source)
  apply(ctx, Config({}))
  const twin = adapters.get('opencode-go-vision')
  const calls = []
  ctx.llm.stream = async function* (options) {
    calls.push({ ...options })
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const drain = async (options) => {
    for await (const _c of twin.stream(options)) {
      /* drain */
    }
  }
  // step 1 carries the effort explicitly; the later steps arrive without it
  // (the agent drops it once the twin metadata lacks a default) and must
  // inherit the remembered value so every step keeps thinking.
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'same-session', messages: [], reasoningEffort: 'max' })
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'same-session', messages: [] })
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'same-session', messages: [], reasoningEffort: 'off' })
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'same-session', messages: [] })
  assert.equal(calls[0].reasoningEffort, 'max')
  assert.equal(calls[1].reasoningEffort, 'max')
  assert.equal(calls[2].reasoningEffort, 'off')
  assert.equal(calls[3].reasoningEffort, 'off')
  // the memory is scoped per Session+provider+model: a second model on the same
  // twin must not inherit the first model's remembered effort
  await drain({ provider: 'opencode-go-vision', model: 'other', sessionId: 'same-session', messages: [] })
  assert.equal(calls[4].reasoningEffort, undefined)
})

test('twin wrapper leaves the effort untouched when nothing was seen or configured', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    config0: { wrappedProviders: [{ provider: 'opencode-go', models: [] }] },
  })
  const source = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [{ provider: p, id: 'm', name: 'M', inputModalities: ['text'] }],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], source)
  apply(ctx, Config({}))
  const twin = adapters.get('opencode-go-vision')
  const calls = []
  ctx.llm.stream = async function* (options) {
    calls.push({ ...options })
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  for await (const _c of twin.stream({ provider: 'opencode-go-vision', model: 'm', messages: [] })) {
    /* drain */
  }
  assert.equal(calls[0].reasoningEffort, undefined)
})

test('issues #446/#983 explicit twin survives cold start and refreshes real source metadata', async () => {
  // A saved default model may refer to the twin before the source registers.
  // Do not fabricate models, but atomically refresh the name when it appears.
  const { ctx, adapters, captured } = mockHarnessCtx()
  apply(ctx, Config({
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'ctyun', models: [] }],
  }))
  const dormant = ctx.llm.registration('ctyun-vision').adapter
  assert.ok(dormant)
  assert.deepEqual(await dormant.listModels('ctyun-vision'), [])
  const missing = { code: 'NO_ADAPTER', message: /wrapped provider "ctyun".*twin "ctyun-vision"/ }
  await assert.rejects(() => ctx.llm.resolveModelInfo('ctyun-vision', 'deepseek-v4-flash'), missing)
  await assert.rejects(() => dormant.prepareCall('ctyun-vision', 'deepseek-v4-flash'), missing)
  await assert.rejects(async () => {
    for await (const _ of dormant.stream({ provider: 'ctyun-vision', model: 'deepseek-v4-flash', messages: [] })) {}
  }, missing)
  assert.equal(captured.streamCalls.length, 0, 'no fallback or delegate call while source is missing')

  const thirdParty = {
    providerInfo: (p) => ({ id: p, name: '天翼云' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
      { provider: p, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['ctyun'], thirdParty)
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire, 'expected the adapters-updated listener to be registered')
  fire()

  const twin = adapters.get('ctyun-vision')
  assert.strictEqual(twin, dormant, 'cold start must retain the same twin adapter')
  assert.equal(ctx.llm.registration('ctyun-vision').retryPolicy, 'retry')
  assert.deepEqual(
    ctx.llm.listProviders().find((entry) => entry.id === 'ctyun-vision'),
    { id: 'ctyun-vision', name: '天翼云 + 自动识图' },
  )
  const listed = await twin.listModels('ctyun-vision')
  assert.deepEqual(listed.map((m) => m.id), ['deepseek-v4-flash', 'deepseek-v4-pro'])
  for (const model of listed) assert.deepEqual(model.inputModalities, ['text', 'image'])
  const resolved = await twin.resolveModel('ctyun-vision', 'deepseek-v4-flash')
  assert.deepEqual(resolved.inputModalities, ['text', 'image'])
  const prepared = await twin.prepareCall('ctyun-vision', 'deepseek-v4-flash')
  for await (const _ of prepared.stream({ provider: 'ctyun-vision', model: 'deepseek-v4-flash', messages: [] })) {}
  assert.equal(captured.streamCalls.at(-1).provider, 'ctyun')
  assert.equal(captured.streamCalls.at(-1).model, 'deepseek-v4-flash')
})

test('issue #446 atomically refreshes twin presentation metadata without changing its adapter instance', () => {
  const { ctx, adapters, captured } = mockHarnessCtx()
  let displayName = '天翼云'
  const source = {
    providerInfo: (p) => ({ id: p, name: displayName }),
    providerRetryPolicy: () => 'retry',
    listModels: async () => [],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const sourceHandle = ctx.llm.registerAdapter(['ctyun'], source)
  apply(ctx, Config({
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'ctyun', models: [] }],
  }))
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire)
  const twin = adapters.get('ctyun-vision')
  assert.ok(twin)
  assert.equal(
    ctx.llm.listProviders().find((entry) => entry.id === 'ctyun-vision')?.name,
    '天翼云 + 自动识图',
  )

  displayName = '天翼云模型服务'
  sourceHandle.replace(['ctyun'])
  fire()
  assert.strictEqual(adapters.get('ctyun-vision'), twin, 'same twin adapter should survive metadata refresh')
  assert.equal(
    ctx.llm.listProviders().find((entry) => entry.id === 'ctyun-vision')?.name,
    '天翼云模型服务 + 自动识图',
  )
})

test('issue #983 retains explicit twin during source reload and withdraws it when intent is removed', async () => {
  const userDoc = { autoWrapProviders: false, wrappedProviders: [{ provider: 'ctyun', models: [] }] }
  const { ctx, adapters, captured, settingsWatchers } = mockHarnessCtx({ config0: userDoc })
  const makeSource = (name) => ({
    providerInfo: (p) => ({ id: p, name }),
    providerRetryPolicy: () => 'retry',
    listModels: async () => [],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  let sourceHandle = ctx.llm.registerAdapter(['ctyun'], makeSource('天翼云'))
  apply(ctx, Config(userDoc))
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire)
  const twin = adapters.get('ctyun-vision')
  assert.ok(twin)
  const prepared = await twin.prepareCall('ctyun-vision', 'm')

  sourceHandle()
  fire()
  assert.strictEqual(adapters.get('ctyun-vision'), twin)
  assert.equal(ctx.llm.registration('ctyun-vision').retryPolicy, undefined)
  assert.deepEqual(await twin.listModels('ctyun-vision'), [])
  await assert.rejects(() => twin.prepareCall('ctyun-vision', 'm'), { code: 'NO_ADAPTER' })
  await assert.rejects(async () => {
    for await (const _ of prepared.stream({ provider: 'ctyun-vision', model: 'm', messages: [] })) {}
  }, { code: 'NO_ADAPTER' })
  assert.equal(captured.streamCalls.length, 0)

  sourceHandle = ctx.llm.registerAdapter(['ctyun'], makeSource('天翼云重载'))
  fire()
  assert.strictEqual(adapters.get('ctyun-vision'), twin)
  assert.equal(ctx.llm.registration('ctyun-vision').retryPolicy, 'retry')
  assert.equal((await twin.prepareCall('ctyun-vision', 'm')).model.id, 'm')
  assert.equal(
    ctx.llm.listProviders().find((entry) => entry.id === 'ctyun-vision')?.name,
    '天翼云重载 + 自动识图',
  )
  sourceHandle()
  fire()
  assert.strictEqual(adapters.get('ctyun-vision'), twin)
  userDoc.wrappedProviders = []
  for (const watch of settingsWatchers) watch()
  assert.equal(adapters.has('ctyun-vision'), false)
})

test('issue #446 auto-only twin reconciliation converges and withdraws on source removal', () => {
  const { ctx, adapters, captured } = mockHarnessCtx()
  apply(ctx, Config({ autoWrapProviders: true, wrappedProviders: [] }))
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire)

  // The real DSH registry emits adapters-updated synchronously from register,
  // replace and disposal. Decorate this test mock after apply so a twin
  // mutation re-enters syncTwins exactly while the outer reconciliation runs.
  const rawRegister = ctx.llm.registerAdapter.bind(ctx.llm)
  ctx.llm.registerAdapter = (providers, adapter) => {
    const rawHandle = rawRegister(providers, adapter)
    const handle = () => {
      rawHandle()
      fire()
    }
    handle.replace = (next) => {
      rawHandle.replace(next)
      fire()
    }
    fire()
    return handle
  }

  let displayName = '天翼云'
  const source = {
    providerInfo: (p) => ({ id: p, name: displayName }),
    providerRetryPolicy: () => 'retry',
    listModels: async () => [],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const sourceHandle = ctx.llm.registerAdapter(['ctyun'], source)
  assert.ok(adapters.has('ctyun-vision'))

  displayName = '天翼云模型服务'
  sourceHandle.replace(['ctyun'])
  assert.equal(
    ctx.llm.listProviders().find((entry) => entry.id === 'ctyun-vision')?.name,
    '天翼云模型服务 + 自动识图',
  )

  sourceHandle()
  assert.equal(adapters.has('ctyun-vision'), false)
})

test('issue #446 model-filter edits refresh one live twin without replacing its adapter instance', async () => {
  const userDoc = {
    autoWrapProviders: false,
    wrappedProviders: [{ provider: 'ctyun', models: ['model-a'] }],
  }
  const { ctx, adapters, settingsWatchers } = mockHarnessCtx({ config0: userDoc })
  const source = {
    providerInfo: (p) => ({ id: p, name: '天翼云' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'model-a', name: 'A', inputModalities: ['text'] },
      { provider: p, id: 'model-b', name: 'B', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({ provider: p, id: m, name: m, inputModalities: ['text'] }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['ctyun'], source)
  apply(ctx, Config(userDoc))
  const twin = adapters.get('ctyun-vision')
  assert.ok(twin)
  assert.deepEqual((await twin.listModels('ctyun-vision')).map((model) => model.id), ['model-a'])

  userDoc.wrappedProviders = [{ provider: 'ctyun', models: ['model-b'] }]
  assert.ok(settingsWatchers.length > 0)
  for (const watch of settingsWatchers) watch()

  assert.strictEqual(adapters.get('ctyun-vision'), twin)
  assert.deepEqual((await twin.listModels('ctyun-vision')).map((model) => model.id), ['model-b'])
})

test('auto-wrap also exposes a twin for an already image-capable GLM model', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  const glm = {
    providerInfo: (p) => ({ id: p, name: 'Zhipu GLM' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'glm-4.6v-flash', name: 'GLM-4.6V-Flash', inputModalities: ['text', 'image'] },
      { provider: p, id: 'glm-4v-flash', name: 'GLM-4V-Flash', inputModalities: ['text', 'image'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text', 'image'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['zhipu'], glm)
  apply(ctx, Config({ autoWrapProviders: true }))
  assert.ok(adapters.has('zhipu-vision'), 'expected Zhipu GLM + auto-vision twin')
  const listed = await adapters.get('zhipu-vision').listModels('zhipu-vision')
  assert.deepEqual(listed.map((m) => m.id), ['glm-4.6v-flash', 'glm-4v-flash'])
  for (const model of listed) assert.deepEqual(model.inputModalities, ['text', 'image'])
})

test('native multimodal twin preserves original image blocks instead of forcing tool conversion', async () => {
  const { ctx, adapters } = mockHarnessCtx()
  const glm = {
    providerInfo: (p) => ({ id: p, name: 'Zhipu GLM' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'glm-4.6v-flash', name: 'GLM-4.6V-Flash', inputModalities: ['text', 'image'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text', 'image'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['zhipu'], glm)
  apply(ctx, Config({ autoWrapProviders: true }))
  const twin = adapters.get('zhipu-vision')
  assert.ok(twin)

  let delegateCall
  ctx.llm.stream = async function* (options) {
    delegateCall = options
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'glm-img', name: 'glm.png' } },
        { type: 'text', text: '直接看看这张图' },
      ],
    },
  ]
  for await (const _c of twin.stream({ provider: 'zhipu-vision', model: 'glm-4.6v-flash', messages })) {
    /* drain */
  }
  assert.equal(delegateCall.provider, 'zhipu')
  assert.strictEqual(delegateCall.messages, messages)
  assert.equal(delegateCall.messages[0].content.filter((b) => b.type === 'image').length, 1)
  assert.equal(delegateCall.messages[0].content[0].attachment.attachmentId, 'glm-img')
})

test('twin sync is idempotent across llm/adapters-updated events', async () => {
  const { ctx, adapters, captured } = mockHarnessCtx()
  apply(ctx, Config({ wrappedProviders: [{ provider: 'opencode-go', models: [] }] }))
  const fire = captured.on.get('llm/adapters-updated')
  assert.ok(fire, 'expected the adapters-updated listener to be registered')
  const thirdParty = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
      { provider: p, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['opencode-go'], thirdParty)
  // every adapter change re-runs the sync; repeated runs must neither
  // duplicate the route nor throw DUPLICATE_ADAPTER
  fire()
  fire()
  fire()
  assert.ok(adapters.has('opencode-go-vision'))
  const listed = await adapters.get('opencode-go-vision').listModels('opencode-go-vision')
  assert.deepEqual(listed.map((m) => m.id), ['deepseek-v4-flash', 'deepseek-v4-pro'])
})

test('apply falls back to the visible wrapper when the stock route is still active', async () => {
  const { ctx, adapters } = mockHarnessCtx({ stockRoute: true })
  apply(ctx, Config({
    provider: 'openrouter',
    providers: [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
  }))

  // the stock adapter still owns deepseek-official (stealth gave up cleanly)
  const listed = await adapters.get('deepseek-official').listModels('deepseek-official')
  assert.deepEqual(listed.map((m) => m.id), ['deepseek-v4-flash', 'deepseek-v4-pro'])
  assert.deepEqual(listed[0].inputModalities, ['text'])

  // the wrapper route mirrors the stock models; in the default tools-first
  // mode (routing off) the vision-chain pairs stay out of this group — they
  // are legacy whole-turn routing markers, not DeepSeek entries
  const wrapper = adapters.get('deepseek-vision')
  const wrapped = await wrapper.listModels('deepseek-vision')
  assert.deepEqual(wrapped.map((m) => m.id), ['deepseek-v4-flash', 'deepseek-v4-pro'])
  assert.deepEqual(wrapped[0].inputModalities, ['text', 'image'])
})

test('issue #479: main DeepSeek wrapper mirrors the live official catalog and ignores relay textProvider', async () => {
  const { ctx, adapters, captured } = mockHarnessCtx({
    stockRoute: true,
    opencodeGo: true,
    config0: { textProvider: { provider: 'opencode-go', model: 'qwen3.6-plus' } },
  })
  const official = adapters.get('deepseek-official')
  official.listModels = async (provider) => [
    { provider, id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
    { provider, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', inputModalities: ['text'] },
    {
      provider,
      id: 'deepseek-v4.1-flash-expires-on-0910',
      name: 'DeepSeek-V4.1-Flash',
      inputModalities: ['text'],
    },
  ]

  apply(ctx, Config({}))
  const wrapper = adapters.get('deepseek-vision')
  const listed = await wrapper.listModels('deepseek-vision')
  assert.deepEqual(listed.map((model) => model.id), [
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'deepseek-v4.1-flash-expires-on-0910',
  ])
  assert.ok(listed.every((model) => model.provider === 'deepseek-vision'))
  assert.ok(listed.every((model) => model.inputModalities.includes('image')))
  assert.equal(wrapper.providerRetryPolicy('deepseek-vision'), 'retry')

  const resolved = await wrapper.resolveModel(
    'deepseek-vision',
    'deepseek-v4.1-flash-expires-on-0910',
  )
  assert.equal(resolved.id, 'deepseek-v4.1-flash-expires-on-0910')
  assert.equal(resolved.provider, 'deepseek-vision')
  await assert.rejects(
    wrapper.resolveModel('deepseek-vision', 'relay-only-model'),
    /not in the live official catalog/,
  )

  for await (const _chunk of wrapper.stream({
    model: 'deepseek-v4.1-flash-expires-on-0910',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  })) {
    // drain
  }
  assert.equal(captured.streamCalls.at(-1)?.provider, 'deepseek-official')
})

test('wrapper lists the vision-chain pairs only when whole-turn routing is on', async () => {
  const { ctx, adapters } = mockHarnessCtx({ stockRoute: true, config0: { routing: true } })
  ctx.llm.registerAdapter(['openrouter'], {
    providerInfo: (p) => ({ id: p, name: 'OpenRouter' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'qwen/qwen3-vl-235b-a22b-instruct', name: 'Qwen3-VL', inputModalities: ['text', 'image'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text', 'image'], context: { contextWindow: 100000 },
    }),
  })
  apply(ctx, Config({
    provider: 'openrouter',
    providers: [{ provider: 'openrouter', model: 'qwen/qwen3-vl-235b-a22b-instruct' }],
    routing: true,
  }))
  const wrapper = adapters.get('deepseek-vision')
  const wrapped = await wrapper.listModels('deepseek-vision')
  assert.deepEqual(wrapped.map((m) => m.id), [
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'openrouter/qwen/qwen3-vl-235b-a22b-instruct',
  ])
  const visionEntry = wrapped.find((m) => m.id === 'openrouter/qwen/qwen3-vl-235b-a22b-instruct')
  assert.ok(visionEntry)
  assert.deepEqual(visionEntry.inputModalities, ['text', 'image'])
  assert.ok(String(visionEntry.name).includes('视觉'))
  // resolving a vision-pair entry still returns image-capable metadata
  const resolved = await wrapper.resolveModel('deepseek-vision', 'openrouter/qwen/qwen3-vl-235b-a22b-instruct')
  assert.deepEqual(resolved.inputModalities, ['text', 'image'])
  assert.equal(resolved.id, 'openrouter/qwen/qwen3-vl-235b-a22b-instruct')
})
test('floodFillBackground clears border-connected background pixels', () => {
  // 4x4: white background, black 2x2 square in the middle
  const raw = Buffer.alloc(4 * 4 * 4)
  for (let i = 0; i < 16; i++) {
    raw[i * 4] = 255
    raw[i * 4 + 1] = 255
    raw[i * 4 + 2] = 255
    raw[i * 4 + 3] = 255
  }
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
    const o = (y * 4 + x) * 4
    raw[o] = 0
    raw[o + 1] = 0
    raw[o + 2] = 0
  }
  const out = floodFillBackground(raw, 4, 4, 40)
  assert.equal(out[3], 0) // corner cleared
  const center = (1 * 4 + 1) * 4
  assert.equal(out[center + 3], 255) // foreground kept opaque
})

test('bitmapOfGray marks dark pixels as foreground', () => {
  const raw = Buffer.alloc(2 * 2 * 3, 255)
  raw[3] = 0; raw[4] = 0; raw[5] = 0
  const bitmap = bitmapOfGray(raw, 2, 2)
  assert.deepEqual([...bitmap], [0, 1, 0, 0])
})

test('posterizeSvg vectorizes a tiny PNG into SVG', async () => {
  const png = await sharp({
    create: { width: 8, height: 8, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([{ input: Buffer.from('<svg width="8" height="8"><rect x="2" y="2" width="4" height="4" fill="black"/></svg>') }])
    .png()
    .toBuffer()
  const svg = await posterizeSvg(png, 2)
  assert.ok(svg.includes('<svg'))
  assert.ok(svg.length > 100)
})


test('dedupeHttpProviders drops endpoints already covered by vision-http pairs', () => {
  const http = [{ name: 'ovh', model: 'Qwen2.5-VL-72B-Instruct', baseURL: 'https://x/v1' }]
  assert.deepEqual(
    dedupeHttpProviders([{ provider: 'vision-http', model: 'ovh/Qwen2.5-VL-72B-Instruct' }], http),
    [],
  )
  assert.deepEqual(
    dedupeHttpProviders([{ provider: 'openrouter', model: 'qwen' }], http),
    http,
  )
})


test('hostMatchesAny matches exact hosts and subdomains only', () => {
  const hosts = ['api.openrouter.ai', 'openrouter.ai']
  assert.equal(hostMatchesAny('api.openrouter.ai', hosts), true)
  assert.equal(hostMatchesAny('openrouter.ai', hosts), true)
  assert.equal(hostMatchesAny('api.openrouter.ai.evil.com', hosts), false)
  assert.equal(hostMatchesAny('api.deepseek.com', hosts), false)
  assert.equal(hostMatchesAny('API.OPENROUTER.AI.', [' api.openrouter.ai ']), true)
  assert.equal(hostMatchesAny('xn--bcher-kva.de', ['BÜCHER.DE']), true)
  assert.equal(hostMatchesAny('api.openrouter.ai.evil.com.', [' OPENROUTER.AI ']), false)
  assert.equal(hostMatchesAny('openrouter.ai', []), false)
  assert.equal(hostMatchesAny('openrouter.ai', undefined), false)
})

test('DEFAULT_PROXY_HOSTS covers the common foreign AI API domains', () => {
  const proxyHosts = new Set(DEFAULT_PROXY_HOSTS)
  for (const host of ['api.openrouter.ai', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'api.mistral.ai', 'api.together.xyz']) {
    assert.equal(proxyHosts.has(host), true, `missing ${host}`)
  }
  assert.equal(proxyHosts.has('api.deepseek.com'), false, 'DeepSeek stays direct')
})

// ── batch 1: vision_detect + structured describe ────────────────────────────

test('boxesToSvg draws a numbered box per inventory element', () => {
  const svg = boxesToSvg(
    [{ x1: 10, y1: 20, x2: 60, y2: 80 }, { x1: 100, y1: 100, x2: 200, y2: 180 }],
    640,
    480,
  ).toString()
  assert.ok(svg.includes('<svg'))
  assert.equal((svg.match(/<rect /g) || []).length, 2)
  assert.equal((svg.match(/<circle /g) || []).length, 2)
  assert.ok(svg.includes('>1</text>'))
  assert.ok(svg.includes('>2</text>'))
})

test('annotateBoxesBuffer composites numbered boxes onto the image', async () => {
  const png = await sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer()
  const annotated = await annotateBoxesBuffer(png, [{ x1: 2, y1: 2, x2: 30, y2: 30 }])
  assert.ok(annotated.length > 0)
  const meta = await sharp(annotated).metadata()
  assert.equal(meta.width, 64)
  assert.equal(meta.height, 48)
  const passthrough = await annotateBoxesBuffer(png, [])
  assert.deepEqual(passthrough, png)
})

test('visionDetectInstruction demands the fixed inventory schema', () => {
  const text = visionDetectInstruction('buttons', 640, 480)
  assert.ok(text.includes('640x480'))
  assert.ok(text.includes('buttons'))
  assert.ok(text.includes('{"elements":'))
  assert.ok(text.includes('x1'))
  assert.ok(text.includes('ORIGINAL image pixels'))
})

test('describeStructuredInstruction demands the evidence contract', () => {
  const text = describeStructuredInstruction('what is wrong')
  assert.ok(text.includes('what is wrong'))
  assert.ok(text.includes('summary'))
  assert.ok(text.includes('layout'))
  assert.ok(text.includes('entities'))
  assert.ok(text.includes('text'))
})

test('normalizeDetectResult preserves explicit zero detections but rejects partial element schemas', () => {
  const parsed = {
    elements: [
      { label: '发送按钮', box: { x1: -5, y1: 2, x2: 30, y2: 40 } },
      { label: '搜索框', box: { x1: 100.2, y1: 100.4, x2: 300.4, y2: 200.2 } },
    ],
  }
  const out = normalizeDetectResult(parsed, 640, 480)
  assert.equal(out.elements.length, 2)
  assert.equal(out.elements[0].number, 1)
  assert.deepEqual(out.elements[0].box, { x1: 0, y1: 2, x2: 30, y2: 40 })
  assert.equal(out.elements[1].label, '搜索框')
  assert.deepEqual(normalizeDetectResult({ elements: [] }, 640, 480), { width: 640, height: 480, elements: [] })
  assert.equal(normalizeDetectResult({}, 640, 480), undefined)
  assert.equal(normalizeDetectResult({ elements: 'nope' }, 640, 480), undefined)
  assert.equal(normalizeDetectResult({ elements: [{ label: 'button' }] }, 640, 480), undefined)
  assert.equal(normalizeDetectResult({ elements: [{ label: '', box: { x1: 1, y1: 1, x2: 10, y2: 10 } }] }, 640, 480), undefined)
  assert.equal(normalizeDetectResult({ elements: [{ label: 'button', box: { x1: '1', y1: 1, x2: 10, y2: 10 } }] }, 640, 480), undefined)
  assert.equal(normalizeDetectResult({ elements: [{ label: 'button', box: { x1: 50, y1: 50, x2: 10, y2: 10 } }] }, 640, 480), undefined)
  // Small overlaps are clampable, but fully out-of-frame boxes are not real
  // detections and must never collapse into synthetic edge evidence.
  assert.deepEqual(
    normalizeDetectResult({ elements: [{ label: 'button', box: { x1: -5, y1: 2, x2: 30, y2: 40 } }] }, 640, 480),
    { width: 640, height: 480, elements: [{ number: 1, label: 'button', box: { x1: 0, y1: 2, x2: 30, y2: 40 } }] },
  )
  assert.deepEqual(
    normalizeDetectResult({ elements: [{ label: 'button', box: { x1: 630, y1: 2, x2: 650, y2: 40 } }] }, 640, 480),
    { width: 640, height: 480, elements: [{ number: 1, label: 'button', box: { x1: 630, y1: 2, x2: 640, y2: 40 } }] },
  )
  for (const box of [
    { x1: -100, y1: 10, x2: -50, y2: 20 },
    { x1: 700, y1: 10, x2: 750, y2: 20 },
    { x1: 10, y1: -100, x2: 20, y2: -50 },
    { x1: 10, y1: 500, x2: 20, y2: 550 },
  ]) {
    assert.equal(normalizeDetectResult({ elements: [{ label: 'button', box }] }, 640, 480), undefined)
  }
})

test('normalizeDescribeResult fills the documented keys', () => {
  const out = normalizeDescribeResult({
    summary: 'a lake',
    layout: [{ region: 'top', content: 'title' }, { bad: true }],
    entities: [{ type: 'button', label: 'Go' }, { type: 'nope' }],
  })
  assert.equal(out.summary, 'a lake')
  assert.equal(out.layout.length, 1)
  assert.equal(out.entities.length, 1)
  assert.equal(out.text, '')
  assert.equal(normalizeDescribeResult('nope'), undefined)
  assert.equal(normalizeDescribeResult([1, 2]), undefined)
})

test('posterizeSvg rejects on timeout instead of hanging forever', async () => {
  const png = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer()
  await assert.rejects(() => posterizeSvg(png, 4, 'dominant', 0), /timed out/)
})

test('posterizeSvg resolves normally when VTracer finishes in time', async () => {
  const png = await sharp({
    create: { width: 8, height: 8, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([{ input: Buffer.from('<svg width="8" height="8"><rect x="2" y="2" width="4" height="4" fill="black"/></svg>') }])
    .png()
    .toBuffer()
  const svg = await posterizeSvg(png, 2, 'dominant', 30000)
  assert.ok(svg.includes('<svg'))
})


test('posterizeSvg keeps the main event loop responsive while worker computes', async () => {
  const png = await sharp({
    create: { width: 256, height: 256, channels: 3, background: '#ffffff' },
  }).png().toBuffer()
  const work = posterizeSvg(png, 16, 'dominant', 10000)
  const first = await Promise.race([
    work.then(() => 'worker'),
    new Promise((resolve) => setTimeout(() => resolve('main'), 0)),
  ])
  assert.equal(first, 'main', 'worker must not block main thread timers')
  assert.match(await work, /<svg/)
})

// ── color-preserving trace ──────────────────────────────────────────────────

test('posterizeSvgColor emits one colored path per dominant color', async () => {
  // 64x48: white background with a red square
  const raw = Buffer.alloc(64 * 48 * 4)
  for (let i = 0; i < 64 * 48; i++) {
    const o = i * 4
    raw[o] = 255; raw[o + 1] = 255; raw[o + 2] = 255; raw[o + 3] = 255
  }
  for (let y = 10; y < 30; y++) {
    for (let x = 20; x < 40; x++) {
      const o = (y * 64 + x) * 4
      raw[o] = 220; raw[o + 1] = 30; raw[o + 2] = 30
    }
  }
  const palette = quantizeColors(raw, 2)
  assert.ok(palette.length >= 2)
  const svg = await posterizeSvgColor(raw, { width: 64, height: 48 }, palette, 30000)
  assert.ok(svg.includes('<svg'))
  assert.ok(svg.includes('fill="#'))
  assert.ok(svg.includes('<path '))
  // VTracer preserves the visual red region but chooses its own optimized
  // path palette; requiring an exact quantized hex code is not a public contract.
  const fills = [...svg.matchAll(/fill="#[0-9a-f]{6}"/g)].map((match) => match[0])
  assert.ok(fills.some((fill) => {
    const value = Number.parseInt(fill.slice(7, 13), 16)
    const r = (value >> 16) & 255, g = (value >> 8) & 255, b = value & 255
    return r > 140 && r > g * 1.5 && r > b * 1.5
  }), 'expected a visibly red path')
})

test('posterizeSvgColor rejects on timeout', async () => {
  const raw = Buffer.alloc(64 * 64 * 4, 255)
  await assert.rejects(
    () => posterizeSvgColor(raw, { width: 64, height: 64 }, [{ hex: '#ffffff', count: 1, share: 1 }], 0),
    /timed out/,
  )
})

test('toRealPath converts fs resolve results to real paths', () => {
  assert.equal(toRealPath(null, '/abs/page.html'), '/abs/page.html')
  assert.equal(toRealPath(null, 'rel/page.html'), 'rel/page.html')
  assert.equal(
    toRealPath({ processPath: (t) => String(t.targetKey) }, { targetKey: '/abs/page.html', displayPath: '/abs/page.html' }),
    '/abs/page.html',
  )
  assert.equal(toRealPath({}, { targetKey: '/abs/page.html' }), '/abs/page.html')
  assert.equal(toRealPath(null, { targetKey: '/abs/page.html' }), '/abs/page.html')
  assert.equal(toRealPath({}, { targetKey: '' }), '[object Object]')
})


test('vision_present renders a durable image for UI and sanitizer removes it from text-model input', () => {
  const attachment = {
    attachmentId: 'present-1',
    mediaType: 'image/png',
    bytes: 123,
    width: 320,
    height: 200,
    name: 'Preview',
  }
  const rendered = renderVisionPresent({
    path: '/workspace/present.png',
    label: 'Preview',
    width: 320,
    height: 200,
    bytes: 123,
    safePresentation: true,
    attachment,
  })
  assert.equal(rendered.length, 2)
  assert.equal(rendered[1].type, 'image')
  assert.equal(rendered[1].attachment, attachment)
  assert.match(rendered[0].text, /present-1/)

  const wrapped = [{
    role: 'user',
    content: [{ type: 'tool-result', toolCallId: 'call-1', content: rendered }],
  }]
  const sanitized = sanitizeToolResultImages(wrapped)
  assert.equal(sanitized.changed, true)
  assert.equal(sanitized.messages[0].content[0].content.some((block) => block.type === 'image'), false)
  assert.match(sanitized.messages[0].content[0].content.at(-1).text, /present-1/)
})

test('vision_present hands back a reply-ready image snippet so the reader sees it at full size', () => {
  const rendered = renderVisionPresent({
    path: '/workspace/artifacts/before-after.png',
    label: 'Chip [before/after]',
    width: 800,
    height: 200,
    bytes: 456,
    safePresentation: true,
    attachment: { attachmentId: 'present-2', mediaType: 'image/png', bytes: 456, width: 800, height: 200, name: 'Chip before/after' },
  })
  const payload = JSON.parse(rendered[0].text)
  // The tool card renders a 240px thumbnail that later messages push out of view. The host renders
  // an absolute image path inside a message as a full-size api/file image, so the result hands back
  // a paste-ready snippet for the visible reply.
  assert.equal(payload.replyImage, '![Chip before/after](</workspace/artifacts/before-after.png>)')
  assert.match(payload.replyImageHint, /visible reply/)
  assert.equal(rendered[1].type, 'image')
  assert.equal(payload.attachmentId, 'present-2')
})
test('sanitizeToolResultImages removes nested read_image-style images but preserves user images', () => {
  const userRef = { attachmentId: 'user-1', name: 'upload.png' }
  const toolRef = { attachmentId: 'tool-1', name: 'generated.png' }
  const input = [{
    role: 'user',
    content: [
      { type: 'image', attachment: userRef },
      {
        type: 'tool-result',
        content: [
          { type: 'text', text: 'preview' },
          { type: 'image', attachment: toolRef },
        ],
      },
    ],
  }]
  const out = sanitizeToolResultImages(input)
  assert.equal(out.changed, true)
  assert.equal(out.messages[0].content[0].type, 'image')
  const nested = out.messages[0].content[1].content
  assert.equal(nested.some((block) => block.type === 'image'), false)
  assert.match(nested[1].text, /tool-1/)
  assert.match(nested[1].text, /vision_present/)
})

test('sanitizeToolResultImages is identity-preserving when there is no nested image', () => {
  const input = [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }]
  const out = sanitizeToolResultImages(input)
  assert.equal(out.changed, false)
  assert.equal(out.messages, input)
})

test('chromiumCandidates covers Windows, macOS, Linux and explicit overrides', () => {
  const win = chromiumCandidates({
    CHROME_PATH: 'D:\\Portable\\chrome.exe',
    PROGRAMFILES: 'C:\\Program Files',
    'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
    LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
  }, 'win32')
  assert.equal(win[0], 'D:\\Portable\\chrome.exe')
  assert.ok(win.some((value) => value.endsWith('Google\\Chrome\\Application\\chrome.exe')))
  assert.ok(win.some((value) => value.endsWith('Microsoft\\Edge\\Application\\msedge.exe')))

  const mac = chromiumCandidates({}, 'darwin')
  assert.ok(mac.some((value) => value.includes('Google Chrome.app')))

  const linux = chromiumCandidates({}, 'linux')
  assert.ok(linux.includes('/usr/bin/google-chrome'))
  assert.ok(linux.includes('/usr/bin/chromium'))
})


test('built-in OVH anonymous fallback is largest-first across independent model buckets', () => {
  assert.deepEqual(DEFAULT_HTTP_PROVIDERS.map((provider) => provider.model), [
    'Qwen3.5-397B-A17B',
    'Qwen2.5-VL-72B-Instruct',
    'Qwen3.6-27B',
    'Qwen3.5-9B',
  ])
  assert.ok(DEFAULT_HTTP_PROVIDERS.every((provider) => provider.apiKeyEnv === ''))
  // OVH announced this model's retirement for 2026-11-04. It must no longer
  // be added implicitly to anonymous fallback attempts (#717).
  assert.equal(DEFAULT_HTTP_PROVIDERS.some((provider) => provider.model === 'Mistral-Small-3.2-24B-Instruct-2506'), false)
})

test('anonymous OVH 429 surfaces immediately so the next model can run', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response('{"message":"API rate limit exceeded"}', {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '60' },
    })
  }
  const started = Date.now()
  try {
    await assert.rejects(
      () => callOpenAICompatible(
        {
          name: 'ovh',
          baseURL: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',
          model: 'Qwen3.5-397B-A17B',
          apiKeyEnv: '',
        },
        [{ role: 'user', content: [] }],
      ),
      /429/,
    )
    assert.equal(calls, 1)
    assert.ok(Date.now() - started < 1000)
  } finally {
    globalThis.fetch = original
  }
})


test('httpProvidersOf appends built-in OVH fallback after configured HTTP providers', () => {
  const custom = { name: 'custom', baseURL: 'https://example.test/v1', model: 'vision-x', apiKeyEnv: '' }
  const withFallback = httpProvidersOf({ httpProviders: [custom] }, true)
  assert.equal(withFallback[0], custom)
  assert.equal(withFallback.length, 1 + DEFAULT_HTTP_PROVIDERS.length)
  assert.equal(withFallback[1].model, DEFAULT_HTTP_PROVIDERS[0].model)
  assert.deepEqual(httpProvidersOf({ httpProviders: [custom] }, false), [custom])
})

test('isAttachmentIdInput recognizes durable attachment ids but not file paths', () => {
  assert.equal(
    isAttachmentIdInput('sha256:7d76d1467c6545675325558168712483a5d71c4bd639c44d6bc27b1d70ba5dc5'),
    true,
  )
  assert.equal(isAttachmentIdInput('  sha256:7d76d1467c6545675325558168712483a5d71c4bd639c44d6bc27b1d70ba5dc5  '), true)
  assert.equal(isAttachmentIdInput('md5:098f6bcd4621d373cade4e832627b4f6'), true)
  assert.equal(isAttachmentIdInput('sha1:a9993e364706816aba3e25717850c26c9cd0d89d'), true)
  assert.equal(isAttachmentIdInput('/Users/y/.dsh/attachments/v1/objects/7d/7d76d1467c6545675325558168712483a5d71c4bd639c44d6bc27b1d70ba5dc5'), false)
  assert.equal(isAttachmentIdInput('image.png'), false)
  assert.equal(isAttachmentIdInput('./artifacts/photo.png'), false)
  assert.equal(isAttachmentIdInput('sha256:'), false)
  assert.equal(isAttachmentIdInput('sha256:zzzz'), false)
  assert.equal(isAttachmentIdInput(123), false)
  assert.equal(isAttachmentIdInput(undefined), false)
})

test('artifactStemOf keeps long content-addressed inputs distinct', () => {
  const upload =
    '/Users/y/.dsh/attachments/v1/objects/7d/7d76d1467c6545675325558168712483a5d71c4bd639c44d6bc27b1d70ba5dc5'
  const cropA =
    '/Users/y/artifacts/7d76d1467c6545675325558168712483a5d71c4bd639c44d-crop-0-1400-2662-2226.png'
  const cropB =
    '/Users/y/artifacts/7d76d1467c6545675325558168712483a5d71c4bd639c44d-crop-1950-1200-2350-1500.png'
  const groundUpload = artifactStemOf(upload, 'ground')
  const groundCropA = artifactStemOf(cropA, 'ground')
  const groundCropB = artifactStemOf(cropB, 'ground')
  // Before the fingerprint, the 48-char truncation of the 64-char sha256 name
  // made all three collapse onto one stem and overwrite each other.
  assert.notEqual(groundUpload, groundCropA)
  assert.notEqual(groundUpload, groundCropB)
  assert.notEqual(groundCropA, groundCropB)
  for (const stem of [groundUpload, groundCropA, groundCropB]) {
    assert.match(stem, /-ground$/)
    assert.ok(stem.length <= 80)
  }
  // Stable for the same input, different for different suffixes.
  assert.equal(artifactStemOf(upload, 'ground'), groundUpload)
  assert.notEqual(artifactStemOf(upload, 'ground'), artifactStemOf(upload, 'detect'))
})

// ── issue #72: attachment refs from the session event log ───────────────────

const imageRef = (id, name) => ({
  attachmentId: id,
  mediaType: 'image/png',
  bytes: 1234,
  width: 10,
  height: 10,
  name,
})

test('collectEventAttachmentRefs collects refs from user/assistant/tool-result events', () => {
  const events = [
    { seq: 1, type: 'user/message', data: { role: 'user', content: [{ type: 'image', attachment: imageRef('sha256:aaa', 'a.png') }] } },
    {
      seq: 2,
      type: 'assistant/message',
      data: { message: { role: 'assistant', content: [{ type: 'text', text: 'no image' }] } },
    },
    {
      seq: 3,
      type: 'tool/result',
      data: {
        message: {
          role: 'user',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              content: [
                { type: 'text', text: 'read output' },
                { type: 'image', attachment: imageRef('sha256:bbb', 'b.png') },
              ],
            },
          ],
        },
      },
    },
    { seq: 4, type: 'turn/start', data: { turn: 1 } },
  ]
  const refs = collectEventAttachmentRefs(events)
  assert.deepEqual(
    refs.map((ref) => ref.attachmentId),
    ['sha256:aaa', 'sha256:bbb'],
  )
  // Full metadata survives so attachments.readImage(ref) can verify bytes.
  assert.equal(refs[1].mediaType, 'image/png')
  assert.equal(refs[1].bytes, 1234)
})

test('collectEventAttachmentRefs dedups by attachment id in first-seen order', () => {
  const events = [
    { type: 'user/message', data: { content: [{ type: 'image', attachment: imageRef('sha256:dup', 'a') }] } },
    { type: 'tool/result', data: { message: { content: [{ type: 'tool-result', content: [{ type: 'image', attachment: imageRef('sha256:dup', 'a') }] }] } } },
    { type: 'user/message', data: { content: [{ type: 'image', attachment: imageRef('sha256:other', 'b') }] } },
  ]
  const refs = collectEventAttachmentRefs(events)
  assert.deepEqual(refs.map((ref) => ref.attachmentId), ['sha256:dup', 'sha256:other'])
})

test('collectEventAttachmentRefs tolerates missing events and data', () => {
  assert.deepEqual(collectEventAttachmentRefs(undefined), [])
  assert.deepEqual(collectEventAttachmentRefs([null, {}, { type: 'user/message' }, { type: 'tool/result', data: {} }]), [])
})

// ── issue #74: surface shadow sanitization of tool-result images ────────────

const toolResultEvent = (seq, content, callSeq) => ({
  seq,
  type: 'tool/result',
  data: {
    turn: 1,
    step: 1,
    message: {
      id: `msg-${seq}`,
      role: 'user',
      source: { kind: 'tool', callId: 'call-1' },
      content: [{ type: 'tool-result', toolCallId: 'call-1', content, isError: false }],
    },
  },
  sourceEventSeqs: callSeq === undefined ? undefined : [callSeq],
})

test('planToolResultImageShadows plans replacements only for image-bearing tool results', () => {
  const events = [
    toolResultEvent(0, [{ type: 'text', text: 'plain' }]),
    toolResultEvent(1, [
      { type: 'text', text: '{"safePresentation":true}' },
      { type: 'image', attachment: imageRef('sha256:show', 'shown.png') },
    ]),
    { seq: 2, type: 'user/message', data: { role: 'user', content: [{ type: 'image', attachment: imageRef('sha256:user', 'u.png') }] } },
    toolResultEvent(3, [{ type: 'text', text: 'another plain one' }]),
  ]
  const plans = planToolResultImageShadows(events, [0, 1, 2, 3], (seq, event) => seq === 1)
  assert.equal(plans.length, 1)
  assert.equal(plans[0].seq, 1)
  const message = plans[0].message
  // The replacement keeps the tool-result envelope and drops the image.
  assert.equal(message.id, 'msg-1')
  assert.equal(message.content[0].type, 'tool-result')
  assert.equal(blocksHaveImage(message.content), false)
  const texts = message.content[0].content.filter((block) => block.type === 'text').map((block) => block.text)
  assert.equal(texts.some((text) => text.includes('sha256:show')), true)
  // The original event is untouched (the caller replaces it by appending).
  assert.equal(blocksHaveImage(events[1].data.message.content), true)
})

test('planToolResultImageShadows respects the shouldStrip decision', () => {
  const events = [toolResultEvent(0, [{ type: 'image', attachment: imageRef('sha256:keep', 'k.png') }])]
  assert.deepEqual(planToolResultImageShadows(events, [0], () => false), [])
  assert.equal(planToolResultImageShadows(events, [0], () => true).length, 1)
})

test('sanitizeToolResultMessage is identity-preserving without images and frozen with them', () => {
  const plain = toolResultEvent(0, [{ type: 'text', text: 'plain' }]).data.message
  assert.equal(sanitizeToolResultMessage(plain), plain)
  const withImage = toolResultEvent(1, [{ type: 'image', attachment: imageRef('sha256:x', 'x.png') }]).data.message
  const sanitized = sanitizeToolResultMessage(withImage)
  assert.notEqual(sanitized, withImage)
  assert.equal(Object.isFrozen(sanitized), true)
  assert.equal(Object.isFrozen(sanitized.content[0]), true)
  assert.equal(blocksHaveImage(sanitized.content), false)
})

test('toolImageMarker names the attachment id and points at vision_describe', () => {
  const marker = toolImageMarker({ attachment: imageRef('sha256:marker', 'm.png') })
  assert.equal(marker.type, 'text')
  assert.match(marker.text, /sha256:marker/)
  assert.match(marker.text, /vision_describe/)
})

test('deepFreezeLocal freezes nested structures', () => {
  const tree = { a: { b: [{ c: 1 }] } }
  const frozen = deepFreezeLocal(tree)
  assert.equal(frozen, tree)
  assert.equal(Object.isFrozen(tree), true)
  assert.equal(Object.isFrozen(tree.a), true)
  assert.equal(Object.isFrozen(tree.a.b), true)
})

// ── issue #75: sharp peer-range diagnostics ─────────────────────────────────

test('parseVersionParts handles releases, partial versions and prereleases', () => {
  assert.deepEqual(parseVersionParts('0.35.3'), { major: 0, minor: 35, patch: 3, pre: undefined })
  assert.deepEqual(parseVersionParts('1.2.3-beta.4'), { major: 1, minor: 2, patch: 3, pre: 'beta.4' })
  // Partial versions pad to zero like semver ("1" means ">=1.0.0").
  assert.deepEqual(parseVersionParts('1'), { major: 1, minor: 0, patch: 0, pre: undefined })
  assert.deepEqual(parseVersionParts('1.2'), { major: 1, minor: 2, patch: 0, pre: undefined })
  assert.equal(parseVersionParts('1.2.3.4'), undefined)
  assert.equal(parseVersionParts('nonsense'), undefined)
  assert.equal(parseVersionParts(undefined), undefined)
})

test('versionSatisfies evaluates the plugin peer range shape', () => {
  const range = '>=0.35.3 <1'
  assert.equal(versionSatisfies('0.34.0', range), false) // stale v1.1.x-era sharp
  assert.equal(versionSatisfies('0.35.2', range), false)
  assert.equal(versionSatisfies('0.35.3', range), true)
  assert.equal(versionSatisfies('0.35.4', range), true)
  assert.equal(versionSatisfies('1.0.0', range), false)
  // Prereleases of the upper bound still satisfy "<1" (semver ordering).
  assert.equal(versionSatisfies('1.0.0-beta.1', range), true)
  // Alternatives and bare versions.
  assert.equal(versionSatisfies('0.34.5', '>=0.35.3 <1 || 0.34.5'), true)
  assert.equal(versionSatisfies('0.34.5', '0.34.5'), true)
  assert.equal(versionSatisfies('0.35.3', '<=0.35.3'), true)
  assert.equal(versionSatisfies('0.35.3', '>0.35.2'), true)
  assert.equal(versionSatisfies('0.35.3', '>0.35.3'), false)
  assert.equal(versionSatisfies('0.35.3', '=0.35.3'), true)
  assert.equal(versionSatisfies('0.34.5', ''), false)
  assert.equal(versionSatisfies('0.34.5', undefined), false)
  assert.equal(versionSatisfies(undefined, range), false)
})

test('version comparator parsing is linear and malformed ranges fail safe', () => {
  assert.deepEqual(parseVersionComparator('>=0.35.3'), { op: '>=', version: '0.35.3' })
  assert.deepEqual(parseVersionComparator('<=1'), { op: '<=', version: '1' })
  assert.deepEqual(parseVersionComparator('>0.35.3'), { op: '>', version: '0.35.3' })
  assert.deepEqual(parseVersionComparator('<1'), { op: '<', version: '1' })
  assert.deepEqual(parseVersionComparator('=0.35.3'), { op: '=', version: '0.35.3' })
  assert.deepEqual(parseVersionComparator('0.35.3'), { op: '=', version: '0.35.3' })

  const adversarial = `>=${'1'.repeat(100_000)}x`
  assert.equal(parseVersionComparator(adversarial).version.length, 100_001)
  assert.equal(versionSatisfies('1.0.0', adversarial), false)

  for (const malformed of ['>=', '<=', '>', '<', '=', '==1', '=>1', '>>1']) {
    assert.equal(versionSatisfies('1.0.0', malformed), false)
  }
})

// ── vision-backend capability recognition (Zhipu feedback) ──────────────────

test('looksLikeVisionModel recognizes well-known multimodal families conservatively', () => {
  // Zhipu VLM family — the reported case.
  assert.equal(looksLikeVisionModel('glm-4.6v'), true)
  assert.equal(looksLikeVisionModel('glm-4.6v-flash'), true)
  assert.equal(looksLikeVisionModel('glm-4v-plus'), true)
  assert.equal(looksLikeVisionModel('glm-4.5v-plus'), true)
  // Plain glm-4.6 is NOT in the VLM family: no image-input evidence.
  assert.equal(looksLikeVisionModel('glm-4.6'), false)
  assert.equal(looksLikeVisionModel('glm-4.5'), false)
  // Other well-known families.
  assert.equal(looksLikeVisionModel('qwen2.5-vl-72b-instruct'), true)
  assert.equal(looksLikeVisionModel('Qwen/Qwen3-VL-32B-Instruct'), true)
  assert.equal(looksLikeVisionModel('Qwen/Qwen3-VL-Embedding-8B'), false)
  assert.equal(looksLikeVisionModel('Qwen/Qwen3-VL-Reranker-8B'), false)
  assert.equal(looksLikeNonGenerativeVisionModel('Qwen3-VL-Embedding-8B'), true)
  assert.equal(looksLikeNonGenerativeVisionModel('Qwen3-VL-Reranker-8B'), true)
  assert.equal(looksLikeVisionModel('qvq-72b'), true)
  assert.equal(looksLikeVisionModel('gpt-4o-mini'), true)
  assert.equal(looksLikeVisionModel('gpt-4.1'), true)
  assert.equal(looksLikeVisionModel('gpt-5.1'), true)
  assert.equal(looksLikeVisionModel('gemini-2.0-flash'), true)
  assert.equal(looksLikeVisionModel('claude-3-5-sonnet'), true)
  assert.equal(looksLikeVisionModel('internvl3-38b'), true)
  assert.equal(looksLikeVisionModel('doubao-1.5-vision-pro'), true)
  assert.equal(looksLikeVisionModel('step-1v-8k'), true)
  // Text-only names must not match.
  assert.equal(looksLikeVisionModel('deepseek-v4-pro'), false)
  assert.equal(looksLikeVisionModel('qwen3-14b'), false)
  assert.equal(looksLikeVisionModel('glm-4-plus'), false)
  assert.equal(looksLikeVisionModel('gpt-4-mini'), false)
  assert.equal(looksLikeVisionModel('claude-2'), false)
  assert.equal(looksLikeVisionModel(''), false)
  assert.equal(looksLikeVisionModel(undefined), false)
  // Provider-prefixed ids match on the last segment.
  assert.equal(looksLikeVisionModel('openrouter/zhipu/glm-4.6v'), true)
})

test('decideVisionBackendCapability treats metadata as advisory but keeps structural exclusions', () => {
  const declared = { inputModalities: ['text', 'image'] }
  assert.deepEqual(decideVisionBackendCapability(declared, 'zhipu-glm', 'glm-4.6v', []), {
    image: true,
    attemptable: true,
    inputModalities: ['text', 'image'],
    inferred: false,
    reason: undefined,
  })
  // Undeclared glm-4.6v: recognized by name.
  assert.deepEqual(decideVisionBackendCapability({ inputModalities: ['text'] }, 'zhipu-glm', 'glm-4.6v', []), {
    image: true,
    attemptable: true,
    inputModalities: ['text', 'image'],
    hostInputModalities: ['text'],
    inferred: 'name',
    reason: undefined,
  })
  // Undeclared plain glm-4.6: forced via the override list (bare model id).
  assert.deepEqual(
    decideVisionBackendCapability({ inputModalities: ['text'] }, 'zhipu-glm', 'glm-4.6', ['glm-4.6']),
    { image: true, attemptable: true, inputModalities: ['text', 'image'], hostInputModalities: ['text'], inferred: 'override', reason: undefined },
  )
  // "provider/model" override entries match too.
  assert.equal(
    decideVisionBackendCapability(undefined, 'zhipu-glm', 'glm-4.6', ['zhipu-glm/glm-4.6']).image,
    true,
  )
  // Metadata lookup failure still falls back to inference.
  assert.equal(decideVisionBackendCapability(undefined, 'zhipu-glm', 'glm-4.6v', []).image, true)
  // A text-only declaration is advisory: the user may explicitly try it.
  assert.deepEqual(decideVisionBackendCapability({ inputModalities: ['text'] }, 'zhipu-glm', 'glm-4.6', []), {
    image: false,
    attemptable: true,
    inputModalities: ['text'],
    inferred: false,
    reason: 'model metadata declares no image input',
  })
  // Missing input metadata is also advisory rather than an admission failure.
  const unknown = decideVisionBackendCapability({}, 'zhipu-glm', 'glm-4.6', [])
  assert.equal(unknown.image, false)
  assert.equal(unknown.attemptable, true)
})


test('non-generative VL endpoints stay hidden unless explicitly forced', () => {
  const metadata = { inputModalities: ['text', 'image'] }
  const rejected = decideVisionBackendCapability(
    metadata,
    'siliconflow',
    'Qwen/Qwen3-VL-Embedding-8B',
    [],
  )
  assert.equal(rejected.image, false)
  assert.match(rejected.reason, /embedding\/reranker/)
  const forced = decideVisionBackendCapability(
    { inputModalities: ['text'] },
    'siliconflow',
    'Qwen/Qwen3-VL-Reranker-8B',
    ['siliconflow/Qwen/Qwen3-VL-Reranker-8B'],
  )
  assert.equal(forced.image, true)
  assert.equal(forced.inferred, 'override')
})

test('channel bridge transport uses resolved pi-ai catalog model facts', () => {
  const resolved = {
    apiKeyEnv: 'SILICONFLOW_API_KEY',
    piProvider: {
      baseUrl: 'https://provider.example/v1',
      getModels: () => [
        {
          id: 'Qwen/Qwen3-VL-32B-Instruct',
          api: 'openai-completions',
          baseUrl: 'https://model.example/v1',
        },
      ],
    },
  }
  assert.deepEqual(
    resolveChannelBridgeTransport(
      { apiKeyEnv: 'RAW_KEY_ONLY' },
      resolved,
      'Qwen/Qwen3-VL-32B-Instruct',
    ),
    {
      baseURL: 'https://model.example/v1',
      api: 'openai-completions',
      apiKeyEnv: 'SILICONFLOW_API_KEY',
    },
  )
  assert.deepEqual(
    resolveChannelBridgeTransport(
      { baseURL: 'https://raw.example/v1', api: 'anthropic-messages' },
      undefined,
      'claude-4-sonnet',
    ),
    {
      baseURL: 'https://raw.example/v1',
      api: 'anthropic-messages',
      apiKeyEnv: undefined,
    },
  )
})

// ── strict-upstream audit (#103 follow-up) ─────────────────────────────────
// The plugin fabricates capability hints (twin reasoning defaults, image
// declarations on wrapper routes, extraVisionModels overrides). These tests
// run a STRICT upstream that throws on anything it cannot actually handle,
// proving nothing fabricated is ever forwarded unsafely.

test('strict upstream: twin forwards only what the picker explicitly sent', async () => {
  const supported = new Set(['off', 'high', 'max'])
  const { ctx, adapters } = mockHarnessCtx({
    config0: { wrappedProviders: [{ provider: 'opencode-go', models: [] }] },
  })
  const strict = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'm', name: 'M', inputModalities: ['text'], reasoning: { efforts: [...supported] } },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
      reasoning: { efforts: [...supported] },
    }),
  }
  ctx.llm.registerAdapter(['opencode-go'], strict)
  apply(ctx, Config({}))
  const twin = adapters.get('opencode-go-vision')
  const seen = []
  ctx.llm.stream = async function* (options) {
    if (options.reasoningEffort !== undefined && !supported.has(options.reasoningEffort)) {
      throw new Error(`strict upstream rejects reasoningEffort "${options.reasoningEffort}"`)
    }
    seen.push(options.reasoningEffort)
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const drain = async (options) => {
    for await (const _c of twin.stream(options)) {
      /* drain */
    }
  }
  // the user picked 'max' in the bottom-right selector: the first step
  // carries it, and the wrapper remembers it only within this Session
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'strict-session', messages: [], reasoningEffort: 'max' })
  await drain({ provider: 'opencode-go-vision', model: 'm', sessionId: 'strict-session', messages: [] })
  assert.deepEqual(seen, ['max', 'max'])
})

test('strict upstream: twin never leaks image blocks to a text-only source', async () => {
  const { ctx, adapters } = mockHarnessCtx({
    config0: { wrappedProviders: [{ provider: 'opencode-go', models: [] }] },
  })
  const strict = {
    providerInfo: (p) => ({ id: p, name: 'Opencode' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [
      { provider: p, id: 'm', name: 'M', inputModalities: ['text'] },
    ],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text'], context: { contextWindow: 100000 },
    }),
  }
  ctx.llm.registerAdapter(['opencode-go'], strict)
  apply(ctx, Config({}))
  const twin = adapters.get('opencode-go-vision')
  const seen = []
  ctx.llm.stream = async function* (options) {
    const flattened = JSON.stringify(options.messages)
    if (flattened.includes('"type":"image"')) {
      throw new Error('strict upstream rejects image blocks')
    }
    seen.push(options)
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const messages = [
    { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } }, { type: 'text', text: '看这张图' }] },
  ]
  for await (const _c of twin.stream({ provider: 'opencode-go-vision', model: 'm', messages })) {
    /* drain */
  }
  assert.equal(seen.length, 1)
  assert.equal(seen[0].messages[0].content.filter((b) => b.type === 'image').length, 0)
})

test('strict upstream: vision chain fails over when a forced extraVisionModels backend rejects the image', async () => {
  // The chain route is an eager composition-level opt-in (registered while
  // apply() still reads the composition config), while its pair list is read
  // lazily from the settings scope — supply both layers.
  const chainConfig = {
    routing: true,
    chainRoute: 'vision-chain',
    providers: [
      { provider: 'forced', model: 'fake-vl' },
      { provider: 'good', model: 'qwen-vl' },
    ],
    // The expert escape hatch can force a catalog text-only model whose
    // exact resolved modality is unknown. A provider rejection still falls
    // through to the genuinely image-capable backend.
    extraVisionModels: ['forced/fake-vl'],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: chainConfig })
  const forced = {
    providerInfo: (p) => ({ id: p, name: 'Forced' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [{ provider: p, id: 'fake-vl', name: 'Fake-VL', inputModalities: ['text'] }],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, context: { contextWindow: 100000 },
    }),
  }
  const good = {
    providerInfo: (p) => ({ id: p, name: 'Good' }),
    providerRetryPolicy: () => 'retry',
    listModels: async (p) => [{ provider: p, id: 'qwen-vl', name: 'Qwen-VL', inputModalities: ['text', 'image'] }],
    resolveModel: async (p, m) => ({
      provider: p, id: m, name: m, inputModalities: ['text', 'image'], context: { contextWindow: 100000 },
    }),
  }
  ctx.llm.registerAdapter(['forced'], forced)
  ctx.llm.registerAdapter(['good'], good)
  apply(ctx, Config(chainConfig))
  const chain = adapters.get('vision-chain')
  assert.ok(chain, 'expected the vision chain route')
  const calls = []
  ctx.llm.stream = async function* (options) {
    calls.push(options.provider)
    if (options.provider === 'forced') throw new Error('forced backend rejects images')
    yield { type: 'text', text: 'ok' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const messages = [
    { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'img-1', name: 'a.png' } }, { type: 'text', text: '看' }] },
  ]
  const chunks = []
  for await (const chunk of chain.stream({ provider: 'vision-chain', model: 'forced/fake-vl', messages })) {
    chunks.push(chunk)
  }
  assert.deepEqual(calls, ['forced', 'good'])
  assert.equal(chunks[chunks.length - 1].type, 'finish')
  assert.equal(chunks[chunks.length - 1].reason.kind, 'stop')
})

test('legacy routing mounts follow the settings document without a restart', async () => {
  const { ctx, adapters, captured, userDoc, settingsWatchers } = mockHarnessCtx({
    config0: { routing: false },
  })
  apply(ctx, Config({}))
  // The agent/request hook is registered unconditionally and gates at
  // runtime, so the settings switch reaches it immediately.
  assert.equal(typeof captured.on.get('agent/request'), 'function')
  assert.equal(adapters.has('vision-chain'), false, 'chain route off while routing is disabled')
  // the user flips the routing switch in the settings card
  userDoc.routing = true
  for (const watch of settingsWatchers) watch()
  assert.ok(adapters.has('vision-chain'), 'chain route mounts when routing turns on')
  // and off again
  userDoc.routing = false
  for (const watch of settingsWatchers) watch()
  assert.equal(adapters.has('vision-chain'), false, 'chain route unmounts when routing turns off')
})

test('wrapper route mount follows the settings wrapperRoute name', async () => {
  const { ctx, adapters, userDoc, settingsWatchers } = mockHarnessCtx({
    stockRoute: true,
    config0: { wrapperRoute: '' },
  })
  apply(ctx, Config({}))
  assert.equal(adapters.has('deepseek-vision'), false, 'no wrapper while the name is empty')
  userDoc.wrapperRoute = 'deepseek-vision'
  for (const watch of settingsWatchers) watch()
  assert.ok(adapters.has('deepseek-vision'), 'wrapper mounts under the configured name')
  userDoc.wrapperRoute = 'my-wrapper'
  for (const watch of settingsWatchers) watch()
  assert.equal(adapters.has('deepseek-vision'), false, 'old name is disposed')
  assert.ok(adapters.has('my-wrapper'), 'wrapper re-mounts under the new name')
})

test('httpProviderFallbackWeight charges one slice for built-in OVH, a full tier for locals', () => {
  const builtIn = { ...DEFAULT_HTTP_PROVIDERS[0] }
  assert.equal(httpProviderFallbackWeight(builtIn), 1)
  // A local LM Studio / Ollama backend is worth the whole built-in tier, so a
  // healthy local model keeps half of a local→OVH fallback budget.
  const local = {
    name: 'lmstudio',
    baseURL: 'http://127.0.0.1:1234/v1',
    model: 'qwen2.5-vl',
    apiKeyEnv: '',
    maxTokens: 4096,
  }
  assert.equal(httpProviderFallbackWeight(local), DEFAULT_HTTP_PROVIDERS.length)
  // Trailing-slash differences do not disqualify a built-in match.
  assert.equal(httpProviderFallbackWeight({ ...builtIn, baseURL: builtIn.baseURL + '/' }), 1)
  // A built-in row carrying a credential or a changed endpoint is user-owned.
  assert.equal(
    httpProviderFallbackWeight({ ...builtIn, apiKeyEnv: 'OVH_KEY' }),
    DEFAULT_HTTP_PROVIDERS.length,
  )
  assert.equal(
    httpProviderFallbackWeight({ ...builtIn, baseURL: 'https://example.com/v1' }),
    DEFAULT_HTTP_PROVIDERS.length,
  )
  assert.equal(httpProviderFallbackWeight(undefined), DEFAULT_HTTP_PROVIDERS.length)
})

test('postServerOutageBudgetMs preserves normal/one-error calls and bounds the multi-5xx tail', () => {
  assert.equal(postServerOutageBudgetMs(120000, 120000, 0), 120000)
  assert.equal(postServerOutageBudgetMs(120000, 120000, 1), 120000)
  assert.equal(postServerOutageBudgetMs(120000, 120000, 2), 20000)
  assert.equal(postServerOutageBudgetMs(120000, 120000, 3), 20000)
  assert.equal(postServerOutageBudgetMs(2000, 2000, 2), 500)
  assert.equal(postServerOutageBudgetMs(200, 2000, 2), 200)
  assert.equal(postServerOutageBudgetMs(3000, 12000, 2), 3000)
  assert.equal(postServerOutageBudgetMs(180000, 180000, 2), 180000)
})

test('weightedFallbackBudget allocates fair shares and clamps to the limits', () => {
  // 60s left, 20s per call, weight 1 of 3 → a 20s fair share.
  assert.equal(weightedFallbackBudget(60000, 20000, 1, 3), 20000)
  // The per-call timeout caps a larger fair share.
  assert.equal(weightedFallbackBudget(60000, 10000, 1, 3), 10000)
  // The last candidate (weight === remainingWeight) may keep the whole rest,
  // still capped by the per-call limit.
  assert.equal(weightedFallbackBudget(45000, 20000, 3, 3), 20000)
  // The remaining budget wins when smaller than the fair share.
  assert.equal(weightedFallbackBudget(9000, 20000, 1, 3), 3000)
  // Degenerate inputs never return less than 1 ms.
  assert.equal(weightedFallbackBudget(0, 0, 0, 0), 1)
  assert.equal(weightedFallbackBudget(-5, NaN, 0, 0), 1)
})

test('chain injects the configured local backend ahead of the http rows', async () => {
  const config = {
    routing: true,
    freeFallback: false,
    localOllama: { enabled: true, baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen2.5vl' },
  }
  const { ctx, adapters } = mockHarnessCtx({ attachments: true, config0: config })
  apply(ctx, Config(config))
  const chain = adapters.get('vision-chain')
  assert.ok(chain)
  // The stock mock llm.stream is a no-op stub; dispatch to the registered
  // adapter so the chain reaches the vision-http route and its HTTP call.
  ctx.llm.stream = async function* (options) {
    const adapter = adapters.get(options.provider)
    if (adapter === undefined || typeof adapter.stream !== 'function') {
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: { message: `no adapter registered for provider "${options.provider}"` },
        },
      }
      return
    }
    yield* adapter.stream(options)
  }

  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'LOCAL OK' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'local-ollama/qwen2.5vl',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'What is this?' }] }],
    })) {
      chunks.push(chunk)
    }
    assert.equal(captured.url, 'http://127.0.0.1:11434/v1/chat/completions')
    assert.equal(captured.body.model, 'qwen2.5vl')
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.text)
      .join('')
    assert.equal(text, 'LOCAL OK')
    assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
  } finally {
    globalThis.fetch = original
  }
})

test('anthropic-format local backend keeps system text and image blocks', async () => {
  const config = {
    routing: true,
    freeFallback: false,
    downscale: false,
    localOllama: {
      enabled: true,
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5vl',
      format: 'anthropic',
    },
  }
  const { ctx, adapters } = mockHarnessCtx({ attachments: true, config0: config })
  apply(ctx, Config(config))
  const chain = adapters.get('vision-chain')
  assert.ok(chain)
  ctx.llm.stream = async function* (options) {
    const adapter = adapters.get(options.provider)
    if (adapter === undefined || typeof adapter.stream !== 'function') {
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: { message: `no adapter registered for provider "${options.provider}"` },
        },
      }
      return
    }
    yield* adapter.stream(options)
  }

  const original = globalThis.fetch
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), headers: init.headers, body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ANTH OK' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const chunks = []
    for await (const chunk of chain.stream({
      provider: 'vision-chain',
      model: 'local-ollama/qwen2.5vl',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'Be terse.' }] },
        {
          role: 'user',
          content: [
            { type: 'image', attachment: { attachmentId: 'img-1', mediaType: 'image/png' } },
            { type: 'text', text: 'What is this?' },
          ],
        },
      ],
    })) {
      chunks.push(chunk)
    }
    assert.equal(captured.url, 'http://127.0.0.1:11434/v1/messages')
    assert.equal(captured.body.model, 'qwen2.5vl')
    assert.equal(captured.body.system, 'Be terse.')
    const imageBlocks = captured.body.messages[0].content.filter((block) => block.type === 'image')
    assert.equal(imageBlocks.length, 1)
    assert.equal(imageBlocks[0].source.type, 'base64')
    assert.equal(imageBlocks[0].source.media_type, 'image/png')
    assert.ok(imageBlocks[0].source.data.length > 0)
    assert.equal(captured.headers['x-api-key'], undefined, 'keyless local backend omits the header')
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.text)
      .join('')
    assert.equal(text, 'ANTH OK')
  } finally {
    globalThis.fetch = original
  }
})


test('vision_materialize exposes an authorized attachment as a workspace file (issue #153)', async () => {
  const artifactsDir = '.tmp-vision-materialize-test'
  const config = { artifactsDir, freeFallback: false, progressiveTools: false }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  apply(ctx, Config(config))
  const tool = captured.tools.find((entry) => entry && entry.name === 'vision_materialize')
  assert.ok(tool, 'expected vision_materialize to be registered')
  assert.match(tool.description, /NO vision model\/network call/)

  const attachment = { attachmentId: 'sha256:40716778ccda05db57befec33e5af91973ecc810b4d5a8076b2c229421f388c2', mediaType: 'image/png', name: 'image.png' }
  const session = { id: 'issue-153', events: [], header: { cwd: process.cwd() } }
  const messages = [{ role: 'user', content: [{ type: 'image', attachment }, { type: 'text', text: 'look' }] }]
  const preStep = captured.on.get('agent/pre-step')
  assert.equal(typeof preStep, 'function')
  await preStep({ agent: { session }, messages, turn: 1 }, async () => ({ messages }))

  const output = JSON.parse(await tool.execute({ image: attachment.attachmentId }, { agent: { session } }))
  assert.equal(output.mediaType, 'image/png')
  assert.equal(output.safeWorkspaceCopy, true)
  assert.equal(output.source, attachment.attachmentId)
  const portablePath = output.path.split(path.sep).join('/')
  assert.match(portablePath, /\/\.runs\/\.vision-run-handoff\/materialized\/[0-9a-f]{20}\.png$/u)
  assert.equal(
    output.workspaceRelativePath.startsWith(`${artifactsDir}/.runs/.vision-run-handoff/materialized/`),
    true,
  )
  assert.match(output.workspaceRelativePath, /[0-9a-f]{20}\.png$/u)
  const { readFile, rm } = await import('node:fs/promises')
  assert.deepEqual(await readFile(output.path), Buffer.from('not-a-real-image'))
  assert.deepEqual(
    await readFile(path.resolve(session.header.cwd, output.workspaceRelativePath)),
    Buffer.from('not-a-real-image'),
  )
  const repeated = JSON.parse(await tool.execute({ image: attachment.attachmentId }, { agent: { session } }))
  assert.equal(repeated.path, output.path)
  assert.equal(repeated.workspaceRelativePath, output.workspaceRelativePath)
  await rm(new URL('../' + artifactsDir + '/', import.meta.url), { recursive: true, force: true })
})

test('vision_describe uses the same canonical image publication for uploaded IDs and file paths', async () => {
  const imageBytes = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  const sourceId = 'sha256:' + 'a'.repeat(64)
  const sourceRef = { attachmentId: sourceId, mediaType: 'image/png', name: 'upload.png' }
  const saved = []
  const readSignals = []
  const log = []
  const hostAttachments = {
    async readImage(ref, signal) {
      readSignals.push(signal)
      assert.equal(ref.attachmentId, sourceId)
      return { ref, data: imageBytes }
    },
    async saveImage({ data, mediaType }) {
      saved.push({ data: Buffer.from(data), mediaType })
      return { attachmentId: 'sha256:' + 'b'.repeat(64), mediaType }
    },
  }
  const config = {
    freeFallback: false, localOnlyVision: true, progressiveTools: false,
    providers: [{ provider: 'missing-adapter', model: 'none' }],
  }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const originalGet = ctx.get
  ctx.get = (name) => {
    if (name === 'attachments') return hostAttachments
    if (name === 'fs') return {
      async resolve(source) { return source },
      async readBytes() { return imageBytes },
    }
    return originalGet.call(ctx, name)
  }
  ctx.logger = {
    info(...args) { log.push(args) },
    warn(...args) { log.push(args) },
    error() {},
  }
  apply(ctx, Config(config))
  const session = { id: 'describe-unified', header: { cwd: process.cwd() }, events: [] }
  const messages = [{ role: 'user', content: [{ type: 'image', attachment: sourceRef }] }]
  await captured.on.get('agent/pre-step')(
    { agent: { session }, messages, turn: 1 },
    async () => ({ messages }),
  )
  const tool = captured.tools.find((def) => def.name === 'vision_describe')
  assert.ok(tool)
  const controller = new AbortController()
  const exec = { agent: { session }, signal: controller.signal }
  const first = await tool.execute({ attachmentIds: [sourceId], question: 'describe' }, exec)
  const second = await tool.execute({ paths: ['image.png'], question: 'describe' }, exec)
  assert.equal(typeof first, 'string')
  assert.equal(typeof second, 'string')
  assert.equal(saved.length, 2, 'uploaded IDs and ordinary paths each re-publish canonical bytes')
  assert.deepEqual(saved[0], saved[1])
  assert.equal(readSignals[0], controller.signal, 'Host attachment reads observe task cancellation')
  assert.ok(log.some((entry) => entry[0].includes('stage=%s') && entry[3] === 'resolve-upload-refs'))
  assert.ok(log.some((entry) => entry[0].includes('stage=%s') && entry[3] === 'save-normalized-image-0'))
})

test('vision_describe does not confuse legacy attachment IDs with filesystem paths', async () => {
  const ref = { attachmentId: 'legacy-host-image-id', mediaType: 'image/png' }
  const config = { freeFallback: false, localOnlyVision: true, progressiveTools: false }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const originalGet = ctx.get
  let storeReads = 0
  let filesystemReads = 0
  let saves = 0
  ctx.get = (name) => {
    if (name === 'attachments') return {
      async readImage(input) {
        assert.equal(input.attachmentId, ref.attachmentId)
        storeReads++
        return { ref, data: Buffer.from('89504e470d0a1a0a0000000000000000', 'hex') }
      },
      async saveImage({ mediaType }) {
        saves++
        return { attachmentId: 'sha256:' + 'f'.repeat(64), mediaType }
      },
    }
    if (name === 'fs') return {
      async resolve() { filesystemReads++; throw new Error('attachment ID treated as a filesystem path') },
      async readBytes() { throw new Error('unexpected fs read') },
    }
    return originalGet.call(ctx, name)
  }
  apply(ctx, Config(config))
  const session = { id: 'legacy-id', header: { cwd: process.cwd() }, events: [] }
  const messages = [{ role: 'user', content: [{ type: 'image', attachment: ref }] }]
  await captured.on.get('agent/pre-step')(
    { agent: { session }, messages, turn: 1 },
    async () => ({ messages }),
  )
  const tool = captured.tools.find((def) => def.name === 'vision_describe')
  const output = await tool.execute(
    { attachmentIds: [ref.attachmentId], question: 'describe' }, { agent: { session } },
  )
  assert.equal(typeof output, 'string')
  assert.equal(storeReads, 1)
  assert.equal(saves, 1)
  assert.equal(filesystemReads, 0)
})

test('late completion after a canceled attachment read never begins Host publication', async () => {
  const sourceId = 'sha256:' + 'd'.repeat(64)
  const ref = { attachmentId: sourceId, mediaType: 'image/png' }
  const config = { freeFallback: false, localOnlyVision: true, progressiveTools: false }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const originalGet = ctx.get
  let finishRead
  let saved = false
  let seenSignal
  const readStarted = new Promise((resolve) => { seenSignal = resolve })
  ctx.get = (name) => name === 'attachments'
    ? {
      readImage(_ref, signal) {
        seenSignal?.(signal)
        return new Promise((resolve) => { finishRead = resolve })
      },
      async saveImage() { saved = true; return { attachmentId: 'never' } },
    }
    : originalGet.call(ctx, name)
  apply(ctx, Config(config))
  const session = { id: 'cancel-read', header: { cwd: process.cwd() }, events: [] }
  const messages = [{ role: 'user', content: [{ type: 'image', attachment: ref }] }]
  await captured.on.get('agent/pre-step')(
    { agent: { session }, messages, turn: 1 },
    async () => ({ messages }),
  )
  const controller = new AbortController()
  const tool = captured.tools.find((def) => def.name === 'vision_describe')
  const pending = tool.execute({ attachmentIds: [sourceId], question: 'describe' }, {
    agent: { session }, signal: controller.signal,
  })
  const deliveredSignal = await readStarted
  assert.equal(deliveredSignal, controller.signal)
  controller.abort(new Error('the user canceled'))
  finishRead({ ref, data: Buffer.from('89504e470d0a1a0a0000000000000000', 'hex') })
  await assert.rejects(pending, /the user canceled/)
  assert.equal(saved, false, 'late Host attachment bytes must never start a new write')
})

test('vision_describe fails closed when canonical publication rejects an uploaded image', async () => {
  const sourceId = 'sha256:' + 'c'.repeat(64)
  const ref = { attachmentId: sourceId, mediaType: 'image/png' }
  const config = { freeFallback: false, localOnlyVision: true, progressiveTools: false }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const originalGet = ctx.get
  const source = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  let reads = 0
  ctx.get = (name) => name === 'attachments'
    ? {
      async readImage() { reads++; return { ref, data: source } },
      async saveImage() { throw new Error('simulated Host attachment store failure') },
    }
    : originalGet.call(ctx, name)
  apply(ctx, Config(config))
  const session = { id: 'describe-save-fail', header: { cwd: process.cwd() }, events: [] }
  const messages = [{ role: 'user', content: [{ type: 'image', attachment: ref }] }]
  await captured.on.get('agent/pre-step')(
    { agent: { session }, messages, turn: 1 },
    async () => ({ messages }),
  )
  const tool = captured.tools.find((def) => def.name === 'vision_describe')
  await assert.rejects(
    tool.execute({ attachmentIds: [sourceId], question: 'describe' }, { agent: { session } }),
    /simulated Host attachment store failure/,
  )
  assert.equal(reads, 1, 'authorization succeeds but an invalid ref cannot reach any model')
})

test('vision_describe failure contract points attachment ids at vision_materialize (issue #153)', async () => {
  const source = (await import('node:fs')).readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /degradedAccess/)
  assert.match(source, /tool: 'vision_materialize'/)
  assert.match(source, /vision_ocr with \{\"image\":\"<attachment id>\"/)
  assert.match(source, /Use vision_materialize only when a separate non-Vision-Router local parser genuinely requires a filesystem path/)
  assert.match(source, /Do not guess a filename or the attachment store path/)
})


test('batch3: JSON extraction is one-pass and cache retention is byte-bounded', () => {
  const originalParse = JSON.parse
  let parses = 0
  JSON.parse = (...args) => {
    parses += 1
    return originalParse(...args)
  }
  try {
    const parsed = extractJson('{"a":[1,{"text":"} ]"}]}'+ 'x'.repeat(200_000))
    assert.deepEqual(parsed, { a: [1, { text: '} ]' }] })
    assert.equal(parses, 1, 'one balanced candidate should be parsed once, never one suffix at a time')
  } finally {
    JSON.parse = originalParse
  }

  const cache = createCache(100, 0, { maxBytes: 80, maxEntryBytes: 64 })
  assert.equal(cache.set('a', 'x'.repeat(40)), true)
  assert.equal(cache.set('b', 'y'.repeat(40)), true)
  assert.ok(cache.bytes <= 80)
  assert.equal(cache.get('a'), undefined, 'byte pressure evicts LRU entries before count pressure')
  assert.equal(cache.set('too-big', 'z'.repeat(1000)), false)
  assert.ok(cache.bytes <= 80)

  const key = cacheKeyFor({
    pairs: [{ provider: 'p', model: 'm' }],
    httpProviders: [],
    contentIds: ['sha256:x'],
    wantJson: false,
    question: 'secret-question-'.repeat(100_000),
  })
  assert.match(key, /^v2:[a-f0-9]{64}$/)
  assert.equal(key.includes('secret-question'), false)
})

test('batch3: direct OpenAI success bodies are rejected before oversized JSON allocation', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response('{"choices":[]}', {
    status: 200,
    headers: { 'content-type': 'application/json', 'content-length': String(5 * 1024 * 1024) },
  })
  try {
    await assert.rejects(
      callOpenAICompatible(
        { name: 'bounded', baseURL: 'https://example.com/v1', model: 'm' },
        [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      ),
      (error) => error && error.code === 'HTTP_RESPONSE_TOO_LARGE',
    )
  } finally {
    globalThis.fetch = original
  }
})

// ── vision-http chain dispatch: format=lmstudio rides callLocalBackend ──────
//
// Regression for the #550 follow-up: the settings surfaces expose the LM
// Studio native transport (`format: 'lmstudio'`), and callLocalBackend maps
// it to POST {apiRoot}/api/v1/chat — but the vision-http chain's dispatch
// only special-cased format='anthropic', so the main vision chain silently
// hit the OpenAI-compatible /chat/completions endpoint instead (no
// `reasoning: off`, different wire) while every other path (instant local
// describe, vision_screenshot identify) used the native transport.

test('vision_describe stage trace covers the actual adapter request, not only image preprocessing', async () => {
  const config = {
    providers: [{ provider: 'diagnostic-vision-provider', model: 'probe-model' }],
    freeFallback: false,
    progressiveTools: false,
    downscale: false,
    cache: false,
  }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const originalGet = ctx.get
  const pixels = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  ctx.get = (name) => name === 'fs'
    ? {
      async resolve(value) { return value },
      async readBytes() { return pixels },
    }
    : originalGet.call(ctx, name)
  ctx.llm.registerAdapter(['diagnostic-vision-provider'], {
    providerInfo(provider) { return { id: provider, name: provider } },
    providerRetryPolicy() { return undefined },
    listModels: async (provider) => [{ provider, id: 'probe-model', inputModalities: ['text', 'image'] }],
    resolveModel: async (provider, model) =>
      ({ provider, id: model, name: model, inputModalities: ['text', 'image'] }),
  })
  ctx.llm.stream = async function* (options) {
    assert.equal(options.provider, 'diagnostic-vision-provider')
    assert.equal(options.model, 'probe-model')
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'photo seen' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'photo seen' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const stages = []
  ctx.logger = {
    info(template, ...args) {
      if (template.includes('stage=%s')) stages.push({ stage: args[2], status: args[3] })
    },
    warn() {},
    error() {},
  }
  apply(ctx, Config(config))
  const tool = captured.tools.find((def) => def.name === 'vision_describe')
  assert.equal(
    await tool.execute({ paths: ['probe.png'], question: 'describe' }, {
      agent: { session: { id: 'trace-model', header: { cwd: process.cwd() } } },
    }),
    'photo seen',
  )
  assert.ok(stages.some((row) => row.stage === 'adapter-request-0' && row.status === 'begin'))
  assert.ok(stages.some((row) => row.stage === 'adapter-request-0' && row.status === 'ok'))
  assert.ok(stages.some((row) => row.stage === 'save-normalized-image-0' && row.status === 'ok'))
  assert.ok(stages.every((row) => !JSON.stringify(row).includes('probe.png')))
})

for (const reader of ['unavailable', 'throws', 'returns no bytes']) {
  test('vision-http fails closed for retained images when the reader ' + reader, async () => {
    const { ctx } = mockHarnessCtx({
      config0: { localLmStudio: { enabled: true, model: 'qwen2.5-vl', format: 'lmstudio' } },
    })
    const originalGet = ctx.get
    const seen = []
    ctx.get = (name) => name === 'attachments'
      ? (reader === 'unavailable' ? undefined : {
        async readImage(_ref, signal) {
          seen.push(signal)
          if (reader === 'returns no bytes') return { data: Buffer.alloc(0) }
          throw new Error('simulated private store path should not leak')
        },
      })
      : originalGet.call(ctx, name)
    apply(ctx, Config({ localLmStudio: { enabled: true, model: 'qwen2.5-vl', format: 'lmstudio' } }))
    const adapter = ctx.llm.registration('vision-http').adapter
    const controller = new AbortController()
    const originalFetch = globalThis.fetch
    let calls = 0
    globalThis.fetch = async () => {
      calls++
      throw new Error('text-only remote fallback must not happen')
    }
    try {
      const result = []
      for await (const chunk of adapter.stream({
        model: 'local-lmstudio/qwen2.5-vl',
        messages: [{
          role: 'user',
          content: [
            { type: 'image', attachment: { attachmentId: 'sha256:' + 'a'.repeat(64), mediaType: 'image/png' } },
            { type: 'text', text: 'describe' },
          ],
        }],
        signal: controller.signal,
      })) {
        result.push(chunk)
      }
      assert.deepEqual(seen, reader === 'unavailable' ? [] : [controller.signal])
      assert.equal(calls, 0)
      assert.equal(result.length, 1)
      assert.equal(result[0].type, 'finish')
      assert.equal(result[0].reason.kind, 'error')
      assert.equal(result[0].reason.failure.code, 'VISION_IMAGE_DELIVERY_UNAVAILABLE')
      assert.doesNotMatch(JSON.stringify(result), /private store path/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
}

test('vision-http chain routes format=lmstudio through the native local backend', async () => {
  const { ctx } = mockHarnessCtx()
  apply(ctx, Config({
    localLmStudio: { enabled: true, model: 'qwen2.5-vl', format: 'lmstudio' },
  }))
  const adapter = ctx.llm.registration('vision-http').adapter
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    return new Response(JSON.stringify({
      output: [{ type: 'message', content: 'native-ok' }],
      stats: { total_output_tokens: 2 },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const request = {
      model: 'local-lmstudio/qwen2.5-vl',
      messages: [{ role: 'user', content: [{ type: 'text', text: '看这张图' }] }],
      temperature: 0,
    }
    const rejected = await Array.fromAsync(adapter.stream({ ...request, stop: ['END'] }))
    assert.equal(calls.length, 0, 'native stop must not be silently ignored')
    assert.equal(rejected.length, 1)
    assert.equal(rejected[0].reason?.failure?.code, 'UNSUPPORTED_OPTION')
    const chunks = []
    for await (const chunk of adapter.stream(request)) {
      chunks.push(chunk)
    }
    assert.equal(calls.length, 1)
    assert.ok(calls[0].url.endsWith('/api/v1/chat'), `native endpoint expected, got ${calls[0].url}`)
    assert.equal(calls[0].body.reasoning, 'off')
    assert.equal(calls[0].body.temperature, 0)
    assert.equal(calls[0].body.max_output_tokens, 4096)
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.text)
      .join('')
    assert.equal(text, 'native-ok')
  } finally {
    globalThis.fetch = original
  }
})

test('vision-http chain keeps format=openai local backends on the compatible endpoint', async () => {
  const { ctx } = mockHarnessCtx()
  apply(ctx, Config({
    localLmStudio: { enabled: true, model: 'qwen2.5-vl' },
  }))
  const adapter = ctx.llm.registration('vision-http').adapter
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url) })
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'compat-ok' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const chunks = []
    for await (const chunk of adapter.stream({
      model: 'local-lmstudio/qwen2.5-vl',
      messages: [{ role: 'user', content: [{ type: 'text', text: '看这张图' }] }],
    })) {
      chunks.push(chunk)
    }
    assert.equal(calls.length, 1)
    assert.ok(calls[0].url.endsWith('/chat/completions'), `compatible endpoint expected, got ${calls[0].url}`)
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.text)
      .join('')
    assert.equal(text, 'compat-ok')
  } finally {
    globalThis.fetch = original
  }
})

test('issue #646 pre-step instant describe uses the Router-owned provider transport', async () => {
  const config = {
    routing: false,
    rewriteImages: true,
    instantDescribe: true,
    structuredVisionBootstrap: false,
    downscale: false,
    freeFallback: false,
    localLmStudio: {
      enabled: true,
      baseURL: 'https://remote-lm.example/v1',
      model: 'qwen2.5-vl',
      format: 'lmstudio',
    },
  }
  const { ctx, captured } = mockHarnessCtx({ attachments: true, config0: config })
  const transportCalls = []
  const providerTransport = {
    async fetch(input, init) {
      transportCalls.push({ url: String(input), body: JSON.parse(init.body) })
      return new Response(JSON.stringify({
        output: [{ type: 'message', content: 'transport-ok' }],
        stats: { total_output_tokens: 2 },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  }
  apply(ctx, Config(config), { providerTransport })

  const original = globalThis.fetch
  let bareFetchCalls = 0
  globalThis.fetch = async () => {
    bareFetchCalls += 1
    throw new Error('bare fetch must not own provider egress')
  }
  try {
    const attachment = {
      attachmentId: 'sha256:64664664664664664664664664664664',
      mediaType: 'image/png',
      name: 'issue-646.png',
    }
    const messages = [{
      role: 'user',
      content: [{ type: 'image', attachment }, { type: 'text', text: 'describe' }],
    }]
    const preStep = captured.on.get('agent/pre-step')
    assert.equal(typeof preStep, 'function')
    await preStep(
      { agent: { session: { id: 'issue-646', events: [] } }, messages, turn: 1 },
      async () => ({ messages }),
    )
  } finally {
    globalThis.fetch = original
  }

  assert.equal(bareFetchCalls, 0)
  assert.equal(transportCalls.length, 1)
  assert.equal(transportCalls[0].url, 'https://remote-lm.example/api/v1/chat')
  assert.equal(transportCalls[0].body.model, 'qwen2.5-vl')
})

test('issue #791 followup: listed composite visual model must not dispatch to official DeepSeek with a foreign ID', async () => {
  const { ctx, adapters, captured } = mockHarnessCtx({ stockRoute: true, config0: { routing: true } })
  ctx.llm.registerAdapter(['remote-vlm'], {
    providerInfo: (provider) => ({ id: provider, name: 'Remote Visual Model' }),
    providerRetryPolicy: () => undefined,
    listModels: async (provider) => [{
      provider, id: 'qwen/vl-works', name: 'Qwen VL', inputModalities: ['text', 'image'],
    }],
    resolveModel: async (provider, model) => ({
      provider, id: model, name: 'Qwen VL', inputModalities: ['text', 'image'],
      context: { contextWindow: 100000 },
    }),
    stream: async function* () {
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  apply(ctx, Config({
    routing: true,
    freeFallback: false,
    providers: [{ provider: 'remote-vlm', model: 'qwen/vl-works' }],
  }))
  const wrapper = adapters.get('deepseek-vision')
  assert.ok(wrapper)
  const syntheticId = 'remote-vlm/qwen/vl-works'
  const listed = await wrapper.listModels('deepseek-vision')
  assert.ok(listed.some(model => model.id === syntheticId), 'must first prove catalog advertises the selectable model')
  const resolved = await wrapper.resolveModel('deepseek-vision', syntheticId)
  assert.equal(resolved.provider, 'deepseek-vision')
  assert.equal(resolved.id, syntheticId)
  assert.ok(resolved.inputModalities.includes('image'))
  const messages = [{
    role: 'user', content: [
      { type: 'image', attachment: { attachmentId: 'image-42', mediaType: 'image/png' } },
      { type: 'text', text: 'What is shown?' },
    ],
  }]
  for await (const _ of wrapper.stream({ provider: 'deepseek-vision', model: syntheticId, messages })) {}
  const call = captured.streamCalls.at(-1)
  assert.equal(call.provider, 'vision-chain', 'synthetic vision model must route through the actual visual chain')
  assert.equal(call.model, syntheticId)
  assert.equal(call.messages[0].content.some(block => block.type === 'image'), true,
    'image must be preserved for the image-capable visual backend')
  // Prove the actual registered chain can now complete an image-bearing turn,
  // rather than merely checking that the stub llm service sees a new string.
  const originalStream = ctx.llm.stream
  ctx.llm.stream = async function* (request) {
    if (request.provider === 'vision-chain') {
      yield* adapters.get('vision-chain').stream(request)
      return
    }
    if (request.provider === 'remote-vlm') {
      assert.equal(request.model, 'qwen/vl-works')
      assert.ok(request.messages.some(msg => msg.content?.some(block => block.type === 'image')))
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'REAL_VISUAL_CHAIN_DISPATCH_OK' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'REAL_VISUAL_CHAIN_DISPATCH_OK' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    throw new Error('unexpected visual source: ' + request.provider)
  }
  const chunks = []
  for await (const chunk of wrapper.stream({ provider: 'deepseek-vision', model: syntheticId, messages })) {
    chunks.push(chunk)
  }
  assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
    'REAL_VISUAL_CHAIN_DISPATCH_OK')
  assert.equal(chunks.filter(chunk => chunk.type === 'finish').length, 1)
  ctx.llm.stream = originalStream
  captured.streamCalls.length = 0
  for await (const _ of wrapper.stream({
    provider: 'deepseek-vision', model: 'deepseek-v4-flash',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Normal chat still works' }] }],
  })) {}
  assert.equal(captured.streamCalls.at(-1).provider, 'deepseek-official',
    'ordinary DeepSeek mirrored models must still use the official delegate')
})

test('materialized channel profile never inherits endpoint or credential from a superseded row', () => {
  const old = { baseURL: 'https://old.example/v1', api: 'anthropic-messages', apiKeyEnv: 'OLD_REF' }
  const active = {
    provider: 'gateway',
    baseURL: 'https://active.example/v1',
    api: 'openai-completions',
    apiKeyEnv: 'ACTIVE_REF',
  }
  assert.deepEqual(resolveChannelBridgeTransport(old, active, 'm'), {
    baseURL: 'https://active.example/v1',
    api: 'openai-completions',
    apiKeyEnv: 'ACTIVE_REF',
  })
  assert.equal(resolveChannelBridgeTransport(old, { ...active, apiKeyEnv: undefined }, 'm').apiKeyEnv, undefined)
  assert.equal(resolveChannelBridgeTransport(old, { provider: 'gateway' }, 'm').baseURL, undefined)
})

// Frozen pre-optimization reference: four-neighbor border BFS, not span fill.
function referenceFloodFillBackground(raw, width, height, tolerance = 40) {
  const total = width * height
  const out = Buffer.from(raw)
  const marked = new Uint8Array(total)
  let r = 0
  let g = 0
  let b = 0
  const corners = [0, width - 1, (height - 1) * width, total - 1]
  for (const c of corners) {
    const o = c * 4
    r += raw[o]
    g += raw[o + 1]
    b += raw[o + 2]
  }
  r /= 4
  g /= 4
  b /= 4
  const queue = []
  let head = 0
  const push = (x, y) => {
    const i = y * width + x
    if (marked[i]) return
    const o = i * 4
    const d = Math.max(Math.abs(raw[o] - r), Math.abs(raw[o + 1] - g), Math.abs(raw[o + 2] - b))
    if (d > tolerance) return
    marked[i] = 1
    queue.push(i)
  }
  for (let x = 0; x < width; x++) {
    push(x, 0)
    push(x, height - 1)
  }
  for (let y = 0; y < height; y++) {
    push(0, y)
    push(width - 1, y)
  }
  while (head < queue.length) {
    const i = queue[head++]
    const x = i % width
    const y = (i - x) / width
    if (x > 0) push(x - 1, y)
    if (x < width - 1) push(x + 1, y)
    if (y > 0) push(x, y - 1)
    if (y < height - 1) push(x, y + 1)
  }
  for (let i = 0; i < total; i++) {
    if (marked[i]) out[i * 4 + 3] = 0
  }
  return out
}

test('property: foreground span fill preserves exact border-connected alpha for varied RGBA rasters',()=>{
  const shape=fc.record({width:fc.integer({min:1,max:28}),height:fc.integer({min:1,max:28}),tolerance:fc.integer({min:0,max:255}),palette:fc.array(fc.tuple(fc.integer({min:0,max:255}),fc.integer({min:0,max:255}),fc.integer({min:0,max:255}),fc.integer({min:0,max:255})),{minLength:1,maxLength:8})})
  fc.assert(fc.property(shape,fc.integer({min:0,max:0x7fffffff}),({width,height,tolerance,palette},seed)=>{
    const raw=Buffer.alloc(width*height*4);let state=seed
    for(let i=0;i<width*height;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;raw.set(palette[state%palette.length],i*4)}
    const before=Buffer.from(raw)
    const expected=referenceFloodFillBackground(raw,width,height,tolerance)
    const actual=floodFillBackground(raw,width,height,tolerance)
    assert.deepEqual(actual,expected)
    assert.deepEqual(raw,before)
    for(let i=0;i<raw.length;i+=4){assert.deepEqual(actual.subarray(i,i+3),raw.subarray(i,i+3));assert.ok(actual[i+3]===0||actual[i+3]===raw[i+3])}
  }),{numRuns:500,seed:9741})
})

test('foreground span fill does not erase enclosed or diagonally connected matching-color islands',()=>{
  const raw=Buffer.alloc(7*7*4,255)
  for(let y=1;y<6;y++)for(let x=1;x<6;x++)if(x===1||x===5||y===1||y===5){const i=(y*7+x)*4;raw[i]=raw[i+1]=raw[i+2]=0}
  const result=floodFillBackground(raw,7,7,0)
  assert.deepEqual(result,referenceFloodFillBackground(raw,7,7,0))
  assert.equal(result[(3*7+3)*4+3],255)
  assert.equal(result[3],0)
})

test('foreground span fill: actual DVR icon and conversation screenshot match original pixels and report measured times',async()=>{
  const {readFile}=await import('node:fs/promises')
  const {performance}=await import('node:perf_hooks')
  for(const [name,make] of [
    ['dvr-icon-white-1280',async()=>sharp(await readFile(new URL('../assets/icon.svg',import.meta.url))).resize(1280,1280).flatten({background:'#ffffff'}).ensureAlpha().raw().toBuffer({resolveWithObject:true})],
    ['conversation-screenshot',async()=>sharp(await readFile(new URL('../assets/dsh-conversation-image-qa.png',import.meta.url))).ensureAlpha().raw().toBuffer({resolveWithObject:true})],
  ]){
    const {data,info}=await make(),{width,height}=info
    const expected=referenceFloodFillBackground(data,width,height,40)
    assert.deepEqual(floodFillBackground(data,width,height,40),expected)
    const oldTimes=[],newTimes=[]
    for(let i=0;i<3;i++){
      let start=performance.now();const old=referenceFloodFillBackground(data,width,height,40);oldTimes.push(performance.now()-start)
      start=performance.now();const next=floodFillBackground(data,width,height,40);newTimes.push(performance.now()-start)
      assert.deepEqual(next,old)
    }
    const median=a=>a.sort((a,b)=>a-b)[1]
    console.log('DVR_FOREGROUND_REAL_FIXTURE',JSON.stringify({name,width,height,oldMs:median(oldTimes),newMs:median(newTimes),samePixels:true}))
  }
})

test('OpenCode Go current inference gateway receives only real scoped affinity', () => {
  for (const baseURL of [
    'https://opencode.ai/inference/go',
    'https://opencode.ai/inference/go/v1',
    'https://opencode.ai/inference/go/openai/v1',
    'https://opencode.ai/inference/go/anthropic',
  ]) {
    assert.deepEqual(directSessionAffinityHeaders({ baseURL }, 'session-current'), {
      'x-opencode-session': 'session-current',
    })
    assert.throws(() => directSessionAffinityHeaders({ baseURL }, undefined),
      error => error?.code === 'OPENCODE_SESSION_REQUIRED')
  }
  for (const baseURL of [
    'https://opencode.ai:8443/inference/go/v1',
    'https://user@opencode.ai/inference/go/v1',
    'https://opencode.ai/inference/gopher/v1',
    'https://opencode.ai/inference/openai/v1',
    'https://opencode.ai.evil.example/inference/go/v1',
  ]) {
    assert.deepEqual(directSessionAffinityHeaders({ baseURL }, 'must-not-leak'), {})
  }
})

test('Host-native B: OpenAI-compatible vision-http reports provider truncation and measured usage', async () => {
  const config = {
    freeFallback: false, routing: false, autoWrapProviders: false,
    wrappedProviders: [], providers: [],
    httpProviders: [{ name: 'completion-fixture', baseURL: 'https://example.test/v1',
      model: 'vision-model', apiKeyEnv: '', maxTokens: 321 }],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  let fixture
  const wire = []
  const providerTransport = {
    async fetch(input, init) {
      wire.push({ input, body: JSON.parse(init.body) })
      return Response.json(fixture)
    },
  }
  await apply(ctx, Config(config), { providerTransport })
  const stream = adapters.get('vision-http').stream.bind(adapters.get('vision-http'))
  const request = {
    provider: 'vision-http', model: 'completion-fixture/vision-model', maxTokens: 5,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture question' }] }],
  }
  const usage = {
    prompt_tokens: 21, completion_tokens: 5, total_tokens: 26,
    prompt_tokens_details: { cached_tokens: 10, cache_write_tokens: 3 },
    completion_tokens_details: { reasoning_tokens: 2 },
  }
  const mapped = { inputTokens: 8, outputTokens: 5, totalTokens: 26,
    cacheReadTokens: 10, cacheWriteTokens: 3, reasoningTokens: 2 }
  const result = async (finish, content, observedUsage = undefined, extraMessage = {}) => {
    fixture = { choices: [{ message: { content, ...extraMessage }, finish_reason: finish }], usage: observedUsage }
    const before = wire.length
    const chunks = await Array.fromAsync(stream(request))
    assert.equal(wire.length, before + 1, 'one request per completion')
    assert.equal(wire.at(-1).body.max_tokens, 5)
    assert.deepEqual(chunks.filter((chunk) => chunk.type === 'finish'), chunks.slice(-1),
      'terminal finish is emitted exactly once and no chunks follow it')
    return chunks
  }

  const truncated = await result('length', ' partial ', usage)
  assert.deepEqual(truncated.map((c) => c.type), ['block-start', 'text-delta', 'block-end', 'usage', 'finish'])
  assert.equal(truncated[1].text, 'partial')
  assert.deepEqual(truncated.slice(-2), [
    { type: 'usage', usage: mapped }, { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
  const stopped = await result('stop', 'complete', usage)
  assert.deepEqual(stopped.slice(-2), [
    { type: 'usage', usage: mapped }, { type: 'finish', reason: { kind: 'stop' } },
  ], 'a reported stop counts as stop even when usage reaches the requested output budget')
  assert.deepEqual(await result('length', null, usage), [
    { type: 'usage', usage: mapped }, { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
  for (const unsupported of [
    { tool_calls: [{ id: 'fixture', type: 'function', function: { name: 'probe', arguments: '{' } }] },
    { function_call: { name: 'probe', arguments: '{' } },
  ]) {
    const chunks = await result('length', 'unexpected partial tool answer', usage, unsupported)
    assert.deepEqual(chunks.map((c) => c.type), ['usage', 'finish'])
    assert.equal(chunks.at(-1).reason.failure.code, 'UNSUPPORTED_CONTENT')
  }
  const refused = await result('content_filter', 'filtered partial text', usage)
  assert.deepEqual(refused.map((c) => c.type), ['usage', 'finish'])
  assert.equal(refused.at(-1).reason.failure.code, 'CONTENT_REFUSED')
  for (const reason of ['tool_calls', 'unknown provider reason']) {
    const chunks = await result(reason, null)
    assert.equal(chunks.length, 1)
    assert.equal(chunks[0].reason.kind, 'error')
  }
  for (const raw of [undefined, { ...usage, total_tokens: 99 }, { ...usage, prompt_cache_hit_tokens: 11 },
    { ...usage, prompt_tokens_details: { cached_tokens: 25 } }]) {
    const chunks = await result(undefined, 'legacy plain completion', raw)
    assert.equal(chunks.some((c) => c.type === 'usage'), false)
    assert.equal(chunks.at(-1).reason.kind, 'stop')
  }

  fixture = { choices: [{ message: { content: ' legacy partial ' }, finish_reason: 'length' }], usage }
  const legacy = await callOpenAICompatible({
    name: 'legacy', baseURL: 'https://example.test/v1', model: 'vision-model', apiKeyEnv: '',
  }, request.messages, { providerTransport })
  assert.equal(legacy, 'legacy partial', 'the private helper still returns text')
})

test('Host-native B: Anthropic-compatible vision-http qualifies Messages stop, truncation, and usage', async () => {
  const { callAnthropicCompatible } = await import('../lib/catalog-corrections.js')
  const config = {
    freeFallback: false, routing: false, autoWrapProviders: false, wrappedProviders: [],
    providers: [], httpProviders: [],
    localOllama: { enabled: true, baseURL: 'http://127.0.0.1:11434/v1', model: 'messages-fixture', format: 'anthropic' },
  }
  let fixture
  const wire = []
  const providerTransport = { async fetch(input, init) {
    wire.push({ input, body: JSON.parse(init.body) })
    return Response.json(fixture)
  } }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  await apply(ctx, Config(config), { providerTransport })
  const adapter = adapters.get('vision-http')
  const request = {
    provider: 'vision-http', model: 'local-ollama/messages-fixture', maxTokens: 5,
    stop: ['fixture-stop'],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture question' }] }],
  }
  const usage = {
    input_tokens: 8, output_tokens: 5, cache_read_input_tokens: 11, cache_creation_input_tokens: 4,
    output_tokens_details: { thinking_tokens: 2 },
  }
  const measured = { type: 'usage', usage: {
    inputTokens: 8, outputTokens: 5, cacheReadTokens: 11, cacheWriteTokens: 4, totalTokens: 28, reasoningTokens: 2,
  } }
  const content = (text) => [{ type: 'text', text }]
  const result = async (stopReason, blocks, rawUsage) => {
    fixture = { type: 'message', role: 'assistant', stop_reason: stopReason, content: blocks, usage: rawUsage }
    const before = wire.length
    const chunks = await Array.fromAsync(adapter.stream(request))
    assert.equal(wire.length, before + 1)
    assert.equal(wire.at(-1).input, 'http://127.0.0.1:11434/v1/messages')
    assert.equal(wire.at(-1).body.max_tokens, 5)
    assert.deepEqual(wire.at(-1).body.stop_sequences, ['fixture-stop'])
    assert.deepEqual(chunks.filter((c) => c.type === 'finish'), chunks.slice(-1))
    return chunks
  }

  for (const finish of ['end_turn', 'stop_sequence']) {
    const chunks = await result(finish, content('done'), usage)
    assert.equal(chunks[1].text, 'done')
    assert.deepEqual(chunks.slice(-2), [measured, { type: 'finish', reason: { kind: 'stop' } }])
  }
  const partial = await result('max_tokens', [
    { type: 'thinking', thinking: 'private intermediate content' }, ...content(' partial '),
  ], usage)
  assert.deepEqual(partial.map((c) => c.type), ['block-start', 'text-delta', 'block-end', 'usage', 'finish'])
  assert.equal(partial[1].text, 'partial')
  assert.deepEqual(partial.slice(-2), [measured, { type: 'finish', reason: { kind: 'max-tokens' } }])
  assert.deepEqual(await result('max_tokens', [], usage),
    [measured, { type: 'finish', reason: { kind: 'max-tokens' } }])

  for (const [finish, blocks, code] of [
    ['refusal', content('must not publish'), 'CONTENT_REFUSED'],
    ['tool_use', content('must not publish'), 'UNSUPPORTED_CONTENT'],
    ['max_tokens', [...content('must not publish'), { type: 'tool_use', id: 'probe', name: 'probe', input: {} }], 'UNSUPPORTED_CONTENT'],
    ['max_tokens', [...content('must not publish'), { type: 'server_tool_use', id: 'probe', name: 'probe', input: {} }], 'UNSUPPORTED_CONTENT'],
    ['pause_turn', content('must not publish'), 'UNSUPPORTED_CONTENT'],
    ['max_tokens', null, 'MALFORMED_RESPONSE'],
  ]) {
    const chunks = await result(finish, blocks, usage)
    assert.deepEqual(chunks.map((c) => c.type), ['usage', 'finish'])
    assert.equal(chunks[1].reason.failure.code, code)
  }

  const unknownCache = await result(undefined, content('legacy'), {
    input_tokens: 8, output_tokens: 5, cache_read_input_tokens: null,
    prompt_cache_hit_tokens: 100, total_tokens: 999,
  })
  assert.deepEqual(unknownCache.slice(-2), [
    { type: 'usage', usage: { inputTokens: 8, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  for (const raw of [undefined, { ...usage, cache_creation_input_tokens: -1 }, { ...usage, output_tokens: '5' }]) {
    const chunks = await result('end_turn', content('done'), raw)
    assert.equal(chunks.some((c) => c.type === 'usage'), false)
    assert.equal(chunks.at(-1).reason.kind, 'stop')
  }

  const provider = { name: 'legacy', baseURL: 'http://127.0.0.1:11434', model: 'messages-fixture' }
  fixture = { stop_reason: 'max_tokens', content: content(' legacy partial '), usage }
  assert.equal(await callAnthropicCompatible(provider, [], { allowKeyless: true, providerTransport }), 'legacy partial')
  fixture = { stop_reason: 'max_tokens', content: [], usage }
  await assert.rejects(callAnthropicCompatible(provider, [], { allowKeyless: true, providerTransport }), /no text content/)
})

test('Host-native B: corrected Messages outcomes respect Chain staging and fallback', async (t) => {
  const correctedUsage = { type: 'usage', usage: {
    inputTokens: 9, outputTokens: 4, cacheReadTokens: 2, cacheWriteTokens: 1, totalTokens: 16,
  } }
  const fallbackUsage = { type: 'usage', usage: { inputTokens: 21, outputTokens: 5, totalTokens: 26 } }
  const nativeText = 'native fallback selected'
  const content = (text) => [{ type: 'text', text }]
  const response = (stop_reason, blocks) => Response.json({
    type: 'message',
    stop_reason,
    content: blocks,
    usage: { input_tokens: 9, output_tokens: 4, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 },
  })
  const cases = [
    ['staged stop', true, () => response('end_turn', content('accepted direct')), 'stop', 'accepted direct', correctedUsage, false],
    ['staged truncation', true, () => response('max_tokens', content('accepted partial')), 'max-tokens', 'accepted partial', correctedUsage, false],
    ['staged refusal', true, () => response('refusal', content('refused private output')), 'refusal', '', correctedUsage, false],
    ['unbuffered refusal', false, () => response('refusal', content('refused private output')), 'refusal', '', correctedUsage, false],
    ['empty visual truncation', true, () => response('max_tokens', []), 'stop', nativeText, fallbackUsage, true],
    ['empty unbuffered truncation', false, () => response('max_tokens', []), 'stop', nativeText, fallbackUsage, true],
    ['unbuffered unsupported response', false, () => response('max_tokens', [
      ...content('unsupported private output'), { type: 'tool_use', id: 'probe', name: 'probe', input: {} },
    ]), 'stop', nativeText, fallbackUsage, true],
    ['corrected transport error', true, () => new Response('fixture unavailable', { status: 503 }),
      'stop', nativeText, fallbackUsage, true],
  ]
  for (const [name, imageBearing, reply, kind, expectedText, expectedUsage, nativeRan] of cases) {
    await t.test(name, async () => {
      const config = {
        ...opencodeGoChainConfig, freeFallback: false, downscale: false,
        providers: [...opencodeGoChainConfig.providers, { provider: 'fixture-native', model: 'm' }],
      }
      const { ctx, adapters } = mockHarnessCtx({ opencodeGo: true, attachments: true, config0: config })
      ctx.llm.registerAdapter(['fixture-native'], {
        async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } },
      })
      const nativeCalls = []
      ctx.llm.stream = async function* (options) {
        nativeCalls.push(options.provider)
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: nativeText }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: nativeText } }
        yield fallbackUsage
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
      const owner = { id: 'fixture-corrected-outcome' }
      const ref = { attachmentId: 'sha256:' + 'd'.repeat(64), mediaType: 'image/png' }
      const store = createSessionVisionStateStore()
      store.recordAttachments(owner, [ref])
      const wire = []
      let replyForTurn = reply
      const providerTransport = { async fetch(url, init) {
        wire.push({ url, affinity: init.headers['x-opencode-session'] })
        return replyForTurn()
      } }
      apply(ctx, Config(config), { providerTransport, sessionVision: { stateStore: store } })
      const chain = adapters.get('vision-chain')
      const request = {
        provider: 'vision-chain', model: 'opencode-go/qwen3.6-plus',
        sessionId: 'fixture-corrected-outcome',
        messages: [{ role: 'user', content: [
          ...(imageBearing ? [{ type: 'image', attachment: ref }] : []),
          ...content('describe fixture'),
        ] }],
      }
      const chunks = await Array.fromAsync(chain.stream(request))
      assert.deepEqual(wire, [{ url: 'https://opencode.ai/zen/go/v1/messages', affinity: 'fixture-corrected-outcome' }])
      assert.deepEqual(nativeCalls, nativeRan ? ['fixture-native'] : [])
      assert.equal(chunks.filter((c) => c.type === 'text-delta').map((c) => c.text).join(''), expectedText)
      assert.deepEqual(chunks.filter((c) => c.type === 'usage' || c.type === 'finish'), chunks.slice(-2),
        'exactly one selected or refused attempt usage entry, immediately before a single finish')
      assert.deepEqual(chunks.at(-2), expectedUsage)
      if (kind === 'refusal') {
        assert.equal(chunks.at(-1).reason.failure.code, 'CONTENT_REFUSED')
        assert.equal(chunks.length, 2, 'refusal does not publish a text block')
        assert.equal(store.hasDescription(owner, ref.attachmentId), false, 'no refusal evidence enters image memory')
      } else {
        assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind } })
        if (imageBearing) assert.equal(store.getDescription(owner, ref.attachmentId), expectedText)
      }
      if (name === 'unbuffered unsupported response') {
        replyForTurn = () => response('end_turn', content('corrected route still available'))
        const recovered = await Array.fromAsync(chain.stream(request))
        assert.equal(wire.length, 2, 'response mismatch must not poison subsequent turns')
        assert.equal(nativeCalls.length, 1, 'native fallback is not required for the valid response')
        assert.equal(recovered.find((c) => c.type === 'text-delta')?.text, 'corrected route still available')
        assert.deepEqual(recovered.slice(-2), [correctedUsage, { type: 'finish', reason: { kind: 'stop' } }])
      }
    })
  }
})

test('Host-native B: only owned HTTP response mismatches fall back without poisoning later Chain turns', async (t) => {
  const answer = (text) => Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] })
  const mismatch = 'vision-http: LM Studio native chat returned unsupported output'
  const fixtures = [
    ['lmstudio', () => Response.json({ output: [
      { type: 'message', content: 'discarded' }, { type: 'tool_call', name: 'probe', arguments: {} },
    ] }), () => Response.json({ output: [{ type: 'message', content: 'primary answer' }] }), true],
    ['anthropic', () => Response.json({ stop_reason: 'tool_use', content: [
      { type: 'text', text: 'discarded' }, { type: 'tool_use', id: 'probe', name: 'probe', input: {} },
    ] }), () => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'primary answer' }] }), true],
    ['openai', () => Response.json({ choices: [{
      message: { content: 'discarded' }, finish_reason: 'tool_calls',
    }] }), () => answer('primary answer'), true],
    ['invalid HTTP request', () => new Response('unsupported request', { status: 400 }),
      () => answer('primary answer'), false],
    ['rate limit', () => new Response('wait', { status: 429 }), () => answer('primary answer'), false],
    ['transport failure', () => { throw new Error('connection reset') }, () => answer('primary answer'), true],
    ['foreign failure with identical code and diagnostic', undefined, undefined, false],
  ]
  for (const [name, reject, recover, reusable] of fixtures) {
    await t.test(name, async () => {
      const local = name === 'lmstudio' || name === 'anthropic'
      const foreign = reject === undefined
      const primary = {
        provider: foreign ? 'foreign-fixture' : 'vision-http',
        model: local ? 'local-lmstudio/fixture' : foreign ? 'fixture' : 'primary/fixture',
      }
      const fallback = { provider: 'vision-http', model: 'fallback/fixture' }
      const fallbackURL = 'http://127.0.0.1:7281/v1'
      const targetURL = 'http://127.0.0.1:7280/v1'
      const config = {
        freeFallback: false, routing: true, autoWrapProviders: false, downscale: false,
        wrappedProviders: [], providers: local ? [fallback] : [primary, fallback],
        httpProviders: [
          ...(!local && !foreign ? [{ name: 'primary', model: 'fixture', baseURL: targetURL, apiKeyEnv: '' }] : []),
          { name: 'fallback', model: 'fixture', baseURL: fallbackURL, apiKeyEnv: '' },
        ],
        ...(local ? { localLmStudio: {
          enabled: true, format: name, model: 'fixture', baseURL: targetURL,
        } } : {}),
      }
      const { ctx, adapters } = mockHarnessCtx({ config0: config, attachments: true })
      let response = reject
      const attempts = []
      const failures = []
      if (foreign) ctx.llm.registerAdapter(['foreign-fixture'], {
        async resolveModel(provider, id) { return { provider, id, name: id, inputModalities: ['text', 'image'] } },
        async *stream() {
          attempts.push('primary')
          yield { type: 'finish', reason: { kind: 'error', failure: {
            code: 'UNSUPPORTED_CONTENT', message: mismatch,
          } } }
        },
      })
      const providerTransport = { async fetch(url) {
        if (String(url) === fallbackURL + '/chat/completions') {
          attempts.push('fallback')
          return answer('fallback answer')
        }
        const expected = name === 'lmstudio' ? 'http://127.0.0.1:7280/api/v1/chat'
          : targetURL + (name === 'anthropic' ? '/messages' : '/chat/completions')
        assert.equal(String(url), expected)
        attempts.push('primary')
        return response()
      } }
      ctx.llm.stream = async function* (options) {
        for await (const chunk of adapters.get(options.provider).stream(options)) {
          if (chunk.type === 'finish' && chunk.reason.kind === 'error') failures.push(chunk.reason.failure.code)
          yield chunk
        }
      }
      await apply(ctx, Config(config), { providerTransport })
      const chain = adapters.get('vision-chain')
      const run = (turn) => Array.fromAsync(chain.stream({
        provider: 'vision-chain', model: `${primary.provider}/${primary.model}`,
        sessionId: `owned-response-fixture-${turn}`,
        messages: [{ role: 'user', content: [
          { type: 'image', attachment: { attachmentId: 'fixture', mediaType: 'image/png' } },
          { type: 'text', text: 'describe the fixture' },
        ] }],
      }))
      const assertAnswer = (chunks, text) => {
        assert.deepEqual(chunks.filter((c) => c.type === 'text-delta').map((c) => c.text), [text])
        assert.deepEqual(chunks.filter((c) => c.type === 'finish'), [
          { type: 'finish', reason: { kind: 'stop' } },
        ])
      }
      assertAnswer(await run(1), 'fallback answer')
      assert.deepEqual(attempts, ['primary', 'fallback'])
      assert.deepEqual(failures, [({
        'invalid HTTP request': 'HTTP_PROVIDER_FAILED', 'rate limit': 'RATE_LIMIT',
        'transport failure': 'HTTP_PROVIDER_FAILED',
      })[name] ?? 'UNSUPPORTED_CONTENT'])
      response = recover
      assertAnswer(await run(2), reusable ? 'primary answer' : 'fallback answer')
      assert.deepEqual(attempts, ['primary', 'fallback', reusable ? 'primary' : 'fallback'])
    })
  }
})

test('Host-native B: LM Studio native history refusal leaves the Chain route available', async () => {
  const config = {
    routing: true, freeFallback: false, autoWrapProviders: false, downscale: false,
    wrappedProviders: [], providers: [],
    localLmStudio: { enabled: true, model: 'fixture', format: 'lmstudio', baseURL: 'http://127.0.0.1:9/v1' },
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config, attachments: true })
  const wire = []
  const failures = []
  const providerTransport = { async fetch(url, init) {
    wire.push({ url, body: JSON.parse(init.body) })
    return Response.json({ output: [{ type: 'message', content: 'compatible native answer' }] })
  } }
  ctx.llm.stream = async function* (options) {
    for await (const chunk of adapters.get(options.provider).stream(options)) {
      if (chunk.type === 'finish' && chunk.reason.kind === 'error') failures.push(chunk.reason.failure)
      yield chunk
    }
  }
  apply(ctx, Config(config), { providerTransport })
  const chain = adapters.get('vision-chain')
  const request = { provider: 'vision-chain', model: 'vision-http/local-lmstudio/fixture' }
  const user = { role: 'user', content: [{ type: 'text', text: 'fixture' }] }
  const incompatible = await Array.fromAsync(chain.stream({
    ...request,
    sessionId: 'lm-history-fixture',
    messages: [user, { role: 'assistant', content: [{ type: 'text', text: 'previous answer' }] }, user],
  }))
  assert.deepEqual(failures.map((failure) => failure.code), ['UNSUPPORTED_CONTENT'])
  assert.equal(incompatible.at(-1).reason.failure.code, 'VISION_CHAIN_EXHAUSTED')
  assert.equal(wire.length, 0, 'the history guard rejects before sending an HTTP request')

  const compatible = await Array.fromAsync(chain.stream({
    ...request, sessionId: 'lm-history-fixture', messages: [user],
  }))
  assert.equal(wire.length, 1, 'the subsequent compatible turn still reaches the same backend')
  assert.equal(wire[0].url, 'http://127.0.0.1:9/api/v1/chat')
  assert.equal(wire[0].body.store, false, 'do not substitute server-side history')
  assert.equal(compatible.find((chunk) => chunk.type === 'text-delta')?.text, 'compatible native answer')
  assert.equal(compatible.at(-1).reason.kind, 'stop')
})

test('Host-native B: unrelated provider content rejection retains existing Chain breaker behavior', async () => {
  const config = {
    routing: true, freeFallback: false, autoWrapProviders: false,
    wrappedProviders: [], providers: [{ provider: 'foreign-fixture', model: 'fixture' }],
  }
  const { ctx, adapters } = mockHarnessCtx({ config0: config })
  ctx.llm.registerAdapter(['foreign-fixture'], {
    async resolveModel(provider, id) {
      return { provider, id, name: id, inputModalities: ['text', 'image'] }
    },
  })
  let calls = 0
  ctx.llm.stream = async function* () {
    calls++
    yield { type: 'finish', reason: { kind: 'error', failure: {
      code: 'UNSUPPORTED_CONTENT', message: 'fixture provider received unsupported content',
    } } }
  }
  apply(ctx, Config(config))
  const chain = adapters.get('vision-chain')
  const run = () => Array.fromAsync(chain.stream({
    provider: 'vision-chain', model: 'foreign-fixture/fixture',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }],
  }))
  const first = await run()
  const second = await run()
  assert.equal(first.at(-1).reason.failure.code, 'VISION_CHAIN_EXHAUSTED')
  assert.equal(second.at(-1).reason.failure.code, 'VISION_CHAIN_EXHAUSTED')
  assert.equal(calls, 1, 'a foreign provider failure with the same code is not globally exempted')
})
