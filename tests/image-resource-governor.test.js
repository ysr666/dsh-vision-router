import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import {
  ImageResourceGovernor,
  boundedOcrTiles,
  estimateDecodedBytes,
  estimateImageOperationBytes,
  scaleBox,
  scaledDimensions,
} from '../lib/image-resource-governor.js'
import { runWithVisionTurnBudget } from '../lib/turn-budget-context.js'

test('decoded working-set estimates scale with pixels and operation copies', () => {
  assert.equal(estimateDecodedBytes(100, 50, { channels: 4, copies: 1, safetyFactor: 1 }), 20_000)
  assert.ok(estimateImageOperationBytes('pixel-diff', 1000, 1000) > estimateImageOperationBytes('preview', 1000, 1000))
})

test('scaledDimensions preserves aspect ratio and target pixel bound', () => {
  const scaled = scaledDimensions(10_000, 10_000, 4_000_000)
  assert.ok(scaled.width * scaled.height <= 4_000_000)
  assert.ok(Math.abs(scaled.width / scaled.height - 1) < 0.001)
  assert.equal(scaledDimensions(1000, 1000, 4_000_000).scale, 1)
})

test('bounded OCR tiles cover tall images without exceeding tile pixel budget', () => {
  const tiles = boundedOcrTiles(2400, 20_000, {
    chunkHeight: 1200,
    overlap: 120,
    maxTilePixels: 4_000_000,
  })
  assert.ok(tiles.length > 1)
  assert.equal(tiles[0].left, 0)
  assert.equal(tiles[0].right, 2400)
  assert.equal(tiles[0].top, 0)
  assert.equal(tiles.at(-1).bottom, 20_000)
  for (const tile of tiles) {
    assert.ok((tile.right - tile.left) * (tile.bottom - tile.top) <= 4_000_000)
  }
})

test('bounded OCR tiles split ultra-wide images horizontally and cover every edge', () => {
  const tiles = boundedOcrTiles(20_000, 2400, {
    chunkHeight: 1200,
    overlap: 120,
    maxTilePixels: 4_000_000,
  })
  assert.ok(tiles.some((tile) => tile.left > 0))
  assert.ok(tiles.some((tile) => tile.right === 20_000))
  assert.ok(tiles.some((tile) => tile.bottom === 2400))
  for (const tile of tiles) {
    assert.ok((tile.right - tile.left) * (tile.bottom - tile.top) <= 4_000_000)
  }
})

test('scaleBox maps original coordinates to bounded preview coordinates', () => {
  assert.deepEqual(
    scaleBox({ x1: 100, y1: 50, x2: 900, y2: 450 }, 1000, 500, 500, 250),
    { x1: 50, y1: 25, x2: 450, y2: 225 },
  )
})

test('governor enforces both byte budget and concurrency', async () => {
  const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 2 })
  const releaseA = await governor.acquire(60)
  assert.deepEqual(governor.stats(), {
    maxBytes: 100,
    maxConcurrent: 2,
    activeBytes: 60,
    activeCount: 1,
    queued: 0,
    exclusive: false,
  })

  let grantedB = false
  const b = governor.acquire(60).then((release) => {
    grantedB = true
    return release
  })
  await Promise.resolve()
  assert.equal(grantedB, false)
  assert.equal(governor.stats().queued, 1)
  releaseA()
  const releaseB = await b
  assert.equal(grantedB, true)
  releaseB()
  assert.equal(governor.stats().activeCount, 0)
})

test('oversized estimates run exclusively rather than deadlocking forever', async () => {
  const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 3 })
  const releaseA = await governor.acquire(10)
  let grantedHuge = false
  const huge = governor.acquire(1000).then((release) => {
    grantedHuge = true
    return release
  })
  await Promise.resolve()
  assert.equal(grantedHuge, false)
  releaseA()
  const releaseHuge = await huge
  assert.equal(governor.stats().exclusive, true)
  assert.equal(governor.stats().activeBytes, 100)
  releaseHuge()
  assert.equal(governor.stats().activeBytes, 0)
})

test('aborting a queued request removes it without leaking a permit', async () => {
  const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 1 })
  const release = await governor.acquire(40)
  const controller = new AbortController()
  const queued = governor.acquire(40, { signal: controller.signal })
  assert.equal(governor.stats().queued, 1)
  controller.abort()
  await assert.rejects(queued, (error) => error && error.name === 'AbortError')
  assert.equal(governor.stats().queued, 0)
  release()
  assert.equal(governor.stats().activeCount, 0)
})

test('ambient structured-turn budget aborts queued image work even without an explicit call-site signal', async () => {
  const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 1 })
  const release = await governor.acquire(40)
  const controller = new AbortController()
  let queued
  await runWithVisionTurnBudget(
    { deadlineAt: Date.now() + 10_000, signal: controller.signal },
    async () => {
      queued = governor.acquire(40)
      assert.equal(governor.stats().queued, 1)
    },
  )
  controller.abort()
  await assert.rejects(queued, (error) => error && error.name === 'AbortError')
  assert.equal(governor.stats().queued, 0)
  release()
  assert.equal(governor.stats().activeCount, 0)
})

test('withBudget releases on thrown errors', async () => {
  const governor = new ImageResourceGovernor({ maxBytes: 100, maxConcurrent: 1 })
  await assert.rejects(
    governor.withBudget(80, {}, async () => {
      throw new Error('boom')
    }),
    /boom/,
  )
  assert.equal(governor.stats().activeBytes, 0)
  assert.equal(governor.stats().activeCount, 0)
})


test('property: positive image dimensions respect the pixel cap even after min-one rounding', () => {
  fc.assert(fc.property(
    fc.integer({ min: 1, max: 1_000_000 }),
    fc.oneof(fc.integer({ min: 1, max: 5 }), fc.integer({ min: 1, max: 1_000_000 })),
    fc.integer({ min: 1, max: 1_000_000 }),
    (w,h,limit) => {
      for (const [width,height] of [[w,h],[h,w]]) {
        const actual = scaledDimensions(width,height,limit)
        assert.ok(actual.width >= 1 && actual.width <= width)
        assert.ok(actual.height >= 1 && actual.height <= height)
        assert.ok(actual.width * actual.height <= limit)
        const oldScale = width*height <= limit ? 1 : Math.sqrt(limit/(width*height))
        const oldWidth = Math.max(1,Math.floor(width*oldScale))
        const oldHeight = Math.max(1,Math.floor(height*oldScale))
        if (oldWidth*oldHeight <= limit) {
          assert.equal(actual.width,oldWidth)
          assert.equal(actual.height,oldHeight)
          assert.equal(actual.scale,oldScale)
        }
      }
    }
  ), {numRuns: 1000, seed: 9651})
  assert.deepEqual(scaledDimensions(1_000_000,1,100),{width:100,height:1,scale:0.0001})
  assert.deepEqual(scaledDimensions(1,1_000_000,100),{width:1,height:100,scale:0.0001})
})

test('property: saturated queue shortcut preserves first runnable and bypass order', () => {
  const item = fc.record({
    settled:fc.boolean(), bypassCount:fc.integer({min:0,max:5}),
    request:fc.record({exclusive:fc.boolean(),charged:fc.integer({min:1,max:100})})
  })
  fc.assert(fc.property(
    fc.integer({min:1,max:5}),fc.integer({min:0,max:5}),fc.integer({min:0,max:100}),
    fc.boolean(),fc.integer({min:0,max:5}),fc.array(item,{maxLength:100}),
    (cap,count,bytes,exclusive,maxBypasses,queue)=>{
      const governor = new ImageResourceGovernor({maxBytes:100,maxConcurrent:cap,maxBypasses})
      governor.activeCount=Math.min(count,cap)
      governor.activeBytes=governor.activeCount===0?0:Math.max(1,bytes)
      governor.activeExclusive=governor.activeCount===1&&exclusive
      governor.queue=queue
      const bypassed=[]
      let expected
      for(let index=0;index<queue.length;index++){
        const row=queue[index]
        if(row.settled)continue
        const canRun=!governor.activeExclusive&&(row.request.exclusive
          ?governor.activeCount===0
          :governor.activeCount<cap&&governor.activeBytes+row.request.charged<=100)
        if(canRun){expected={index,item:row,bypassed};break}
        if(row.request.exclusive||row.bypassCount>=maxBypasses)break
        bypassed.push(row)
      }
      assert.deepEqual(governor._nextRunnable(),expected)
    }
  ), {numRuns:1000,seed:9652})
})

test('saturated queue does not repeatedly scan waiters and cancellation releases no active permit', async () => {
  const governor=new ImageResourceGovernor({maxBytes:100,maxConcurrent:1})
  const release=await governor.acquire(1)
  const original=governor._canRun.bind(governor)
  let checks=0
  governor._canRun=request=>{checks++;return original(request)}
  const controllers=Array.from({length:100},()=>new AbortController())
  const pending=controllers.map(controller=>governor.acquire(1,{signal:controller.signal}).catch(error=>error))
  assert.ok(checks<=1)
  assert.equal(governor.stats().queued,100)
  for(const controller of controllers)controller.abort()
  for(const error of await Promise.all(pending))assert.equal(error.name,'AbortError')
  assert.equal(governor.stats().queued,0)
  assert.equal(governor.stats().activeCount,1)
  release();release()
  assert.equal(governor.stats().activeCount,0)
  assert.equal(governor.stats().activeBytes,0)
})
