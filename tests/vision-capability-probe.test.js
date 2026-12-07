import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import {
  CAPABILITY_PROFILE_CACHE_VERSION,
  capabilityProfileCachePath,
  createCapabilityProfileStore,
  runExactCapabilityBenchmark,
} from '../lib/vision-capability-probe.js'
import { CAPABILITY_BENCHMARK_SUITE_REVISION } from '../lib/vision-capability-benchmark.js'
import { capabilityEvidenceFingerprint } from '../lib/vision-capability-identity.js'

function outputForFixture(fixture) {
  if (fixture.intent === 'ocr') return fixture.expected.text
  if (fixture.intent === 'grounding') return JSON.stringify(fixture.expected.box)
  if (fixture.intent === 'structured') {
    return JSON.stringify({
      visual_kind: 'ui',
      overview: (fixture.expected.tokens ?? []).join(' '),
      regions: [],
      visible_text: fixture.expected.tokens ?? [],
      relationships: [],
      uncertainties: [],
    })
  }
  if (fixture.intent === 'document') return JSON.stringify(fixture.expected)
  return (fixture.expected.tokens ?? []).join(' ')
}

function memoryFs(initial = {}) {
  const files = new Map(Object.entries(initial))
  const writes = []
  return {
    files,
    writes,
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
      async writeFile(file, body, options) {
        writes.push({ file, body, options })
        files.set(file, body)
      },
      async rename(from, to) {
        files.set(to, files.get(from))
        files.delete(from)
      },
    },
  }
}

function recordBase(overrides = {}) {
  return {
    suiteRevision: CAPABILITY_BENCHMARK_SUITE_REVISION,
    fingerprint: 'ep2_1234567890abcdef1234567890abcdef',
    provider: 'p',
    model: 'm',
    measuredAt: 50_000,
    scores: { general: 0.8 },
    benchmarkMedianLatencyMsByAxis: { general: 100 },
    fixtureCount: 1,
    failureCount: 0,
    ...overrides,
  }
}

test('exact benchmark probes one backend sequentially and stores benchmark latency as observation only', async () => {
  let clock = 10_000
  let active = 0
  let maxActive = 0
  const calls = []
  const backend = {
    provider: 'custom-provider',
    model: 'vision-model',
    endpoint: 'https://example.test/v1?api_key=secret&region=us',
    config: { quantization: 'q8', nested: { temperature: 0, token: 'secret' } },
  }

  const { record, results } = await runExactCapabilityBenchmark({
    backend,
    intents: ['ocr', 'grounding', 'general'],
    now: () => { clock += 11; return clock },
    invoke: async (request) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      calls.push(request)
      const output = outputForFixture(request.fixture)
      active -= 1
      return { output, usedFingerprint: request.backend.fingerprint, latencyMs: 7 }
    },
  })

  assert.equal(maxActive, 1)
  assert.equal(calls.length, 4)
  assert.equal(results.length, 4)
  assert.equal(record.fingerprint, capabilityEvidenceFingerprint(backend))
  assert.equal(record.scores.ocr, 1)
  assert.equal(record.scores.grounding, 1)
  assert.equal(record.scores.general, 1)
  assert.equal(record.benchmarkMedianLatencyMsByAxis.ocr, 7)
  assert.equal(record.benchmarkLatencyMs, 7)
  assert.equal('medianLatencyMs' in record, false)
  assert.equal('latencyMs' in record, false)
  assert.equal('endpoint' in record, false)
  assert.equal('config' in record, false)
})

test('backend fingerprint mismatch aborts instead of persisting fallback evidence', async () => {
  await assert.rejects(
    runExactCapabilityBenchmark({
      backend: { provider: 'p', model: 'm', endpoint: 'https://example.test/v1' },
      intents: ['general'],
      invoke: async () => ({ output: '3 circle square triangle', usedFingerprint: 'ep2_00000000000000000000000000000000' }),
    }),
    (error) => error?.code === 'CAPABILITY_BENCHMARK_BACKEND_MISMATCH',
  )
})

test('any invocation failure fails fast instead of manufacturing zero-score evidence', async () => {
  let calls = 0
  await assert.rejects(
    runExactCapabilityBenchmark({
      backend: { provider: 'p', model: 'm', endpoint: 'https://example.test/v1' },
      intents: ['ocr', 'general'],
      invoke: async () => { calls += 1; throw new Error('provider unavailable') },
    }),
    /provider unavailable/,
  )
  assert.equal(calls, 1)
})

test('capability profile store uses cache v4 and persists no freshness or secret material', async () => {
  assert.equal(CAPABILITY_PROFILE_CACHE_VERSION, 4)
  assert.match(capabilityProfileCachePath('/tmp/dsh-home'), /cache[\\/]vision-router[\\/]capability-profiles\.json$/)
  const mem = memoryFs()
  const cacheFile = '/virtual/capability-profiles.json'
  const store = createCapabilityProfileStore({ cacheFile, fsOps: mem.ops })
  const record = await store.put(recordBase({
    provider: 'provider-a',
    model: 'model-a',
    scores: { ocr: 0.91, grounding: 0.4, general: 0.82 },
    benchmarkMedianLatencyMsByAxis: { ocr: 123, grounding: 222, general: 456 },
    fixtureCount: 6,
    groundingDiagnostic: {
      score: 0.4,
      iou: 0.4,
      formatValid: true,
      parseSource: 'json',
      coordinateSpace: 'normalized-1000',
      responseShape: 'array',
      rawOutput: 'SECRET MUST NOT PERSIST',
    },
    endpoint: 'https://secret.example/v1',
    apiKey: ['never', 'persist', 'me'].join('-'),
  }))
  await store.flush()

  assert.deepEqual(record.measuredAtByAxis, { ocr: 50_000, grounding: 50_000, general: 50_000 })
  assert.equal(record.benchmarkMedianLatencyMsByAxis.ocr, 123)
  assert.equal(record.benchmarkLatencyMs, 222)
  const persistedText = mem.files.get(cacheFile)
  assert.equal(persistedText.includes('never-persist-me'), false)
  assert.equal(persistedText.includes('secret.example'), false)
  assert.equal(persistedText.includes('SECRET MUST NOT PERSIST'), false)
  assert.equal(/fresh|stale|expired/i.test(persistedText), false)
  const persisted = JSON.parse(persistedText)
  assert.equal(persisted.version, 4)
  assert.equal(mem.writes.at(-1).options.mode, 0o600)
})

test('cache v3 is not migrated because capability identity semantics changed in v4', async () => {
  const cacheFile = '/virtual/capability-profiles.json'
  const mem = memoryFs({
    [cacheFile]: JSON.stringify({ version: 3, profiles: [recordBase()] }),
  })
  assert.deepEqual(await createCapabilityProfileStore({ cacheFile, fsOps: mem.ops }).list(), [])
})

test('profile age never prunes capability observations', async () => {
  const cacheFile = '/virtual/capability-profiles.json'
  const old = recordBase({
    measuredAt: 1,
    measuredAtByAxis: { general: 1 },
    scores: { general: 0.8 },
  })
  const mem = memoryFs({
    [cacheFile]: JSON.stringify({ version: CAPABILITY_PROFILE_CACHE_VERSION, profiles: [old] }),
  })
  const [loaded] = await createCapabilityProfileStore({ cacheFile, fsOps: mem.ops }).list()
  assert.equal(loaded.scores.general, 0.8)
  assert.equal(loaded.measuredAtByAxis.general, 1)
})

test('partial retest updates only covered axes and keeps benchmark observations separate', async () => {
  const mem = memoryFs()
  const store = createCapabilityProfileStore({ cacheFile: '/virtual/capability-profiles.json', fsOps: mem.ops })
  const fingerprint = 'ep2_1234567890abcdef1234567890abcdef'
  await store.put(recordBase({
    fingerprint,
    measuredAt: 90_000,
    scores: { ocr: 0.8, document: 0.9, general: 0.8 },
    benchmarkMedianLatencyMsByAxis: { ocr: 600, document: 800, general: 500 },
    fixtureCount: 4,
  }))
  const returned = await store.put(recordBase({
    fingerprint,
    measuredAt: 100_000,
    scores: { ocr: 1, general: 1 },
    benchmarkMedianLatencyMsByAxis: { ocr: 350, general: 400 },
    fixtureCount: 3,
  }))

  assert.deepEqual(returned.scores, { ocr: 1, document: 0.9, general: 1 })
  assert.equal(returned.measuredAtByAxis.document, 90_000)
  assert.equal(returned.measuredAtByAxis.ocr, 100_000)
  assert.equal(returned.benchmarkMedianLatencyMsByAxis.document, 800)
  assert.equal(returned.benchmarkMedianLatencyMsByAxis.ocr, 350)
})

test('wrong-suite evidence is ignored rather than compared with the current suite', async () => {
  const cacheFile = '/virtual/capability-profiles.json'
  const mem = memoryFs({
    [cacheFile]: JSON.stringify({
      version: CAPABILITY_PROFILE_CACHE_VERSION,
      profiles: [recordBase({ suiteRevision: CAPABILITY_BENCHMARK_SUITE_REVISION - 1 })],
    }),
  })
  assert.deepEqual(await createCapabilityProfileStore({ cacheFile, fsOps: mem.ops }).list(), [])
})

test('capability profile live state is bounded on load and matches persisted survivors after put', async () => {
  const cacheFile = '/virtual/capability-profiles.json'
  const profiles = Array.from({ length: 5 }, (_, index) => recordBase({
    fingerprint: `ep2_${(index + 1).toString(16).padStart(32, '0')}`,
    model: `model-${index + 1}`,
    measuredAt: index + 1,
    measuredAtByAxis: { general: index + 1 },
  }))
  const mem = memoryFs({
    [cacheFile]: JSON.stringify({ version: CAPABILITY_PROFILE_CACHE_VERSION, profiles }),
  })
  const store = createCapabilityProfileStore({ cacheFile, fsOps: mem.ops, maxEntries: 3 })

  const loaded = await store.list()
  assert.equal(loaded.length, 3)
  assert.deepEqual(loaded.map((item) => item.measuredAt), [5, 4, 3])

  const newestFingerprint = `ep2_${'f'.repeat(32)}`
  assert.ok(await store.put(recordBase({
    fingerprint: newestFingerprint,
    model: 'newest',
    measuredAt: 100,
    measuredAtByAxis: { general: 100 },
  })))
  const live = await store.list()
  assert.equal(live.length, 3)
  await store.flush()
  const disk = JSON.parse(mem.files.get(cacheFile)).profiles
  assert.deepEqual(disk.map((item) => item.fingerprint), live.map((item) => item.fingerprint))

  const tooOldFingerprint = `ep2_${'e'.repeat(32)}`
  assert.equal(await store.put(recordBase({
    fingerprint: tooOldFingerprint,
    model: 'too-old',
    measuredAt: 1,
    measuredAtByAxis: { general: 1 },
  })), undefined)
  assert.equal((await store.list()).some((item) => item.fingerprint === tooOldFingerprint), false)
})

test('late first observation fills an unmeasured axis without overwriting newer evidence',async()=>{
  const mem=memoryFs(),store=createCapabilityProfileStore({cacheFile:'/virtual/axis.json',fsOps:mem.ops})
  await store.put(recordBase({scores:{ocr:0.8},measuredAt:200,benchmarkMedianLatencyMsByAxis:{ocr:10}}))
  const result=await store.put(recordBase({scores:{grounding:0.7},measuredAt:100,benchmarkMedianLatencyMsByAxis:{grounding:20},groundingDiagnostic:{score:0.7,iou:0.7}}))
  assert.deepEqual(result.scores,{ocr:0.8,grounding:0.7})
  assert.deepEqual(result.measuredAtByAxis,{ocr:200,grounding:100})
  assert.equal(result.measuredAt,200)
  assert.equal(result.groundingDiagnostic.score,0.7)
})

test('property: persisted profile is the union of measured axes with per-axis latest observation',async()=>{
  const axes=['ocr','general','grounding','structured','document']
  const sample=fc.record({axis:fc.constantFrom(...axes),at:fc.integer({min:1,max:20}),score:fc.integer({min:0,max:100}),latency:fc.option(fc.integer({min:0,max:1000}),{nil:undefined}),count:fc.integer({min:1,max:3}),diagnostic:fc.boolean()})
  const op=fc.record({deployment:fc.integer({min:0,max:1}),samples:fc.uniqueArray(sample,{selector:x=>x.axis,minLength:1,maxLength:5})})
  await fc.assert(fc.asyncProperty(fc.array(op,{minLength:1,maxLength:20}),async(operations)=>{
    const mem=memoryFs(),cacheFile='/virtual/property-axis.json'
    const store=createCapabilityProfileStore({cacheFile,fsOps:mem.ops,maxEntries:4})
    const fingerprints=['ep2_'+ 'a'.repeat(32),'ep2_'+ 'b'.repeat(32)]
    const oracle=new Map(fingerprints.map(f=>[f,new Map()]))
    for(const {deployment,samples} of operations){
      const fingerprint=fingerprints[deployment],expected=oracle.get(fingerprint)
      const scores={},measuredAtByAxis={},fixtureCountByAxis={},benchmarkMedianLatencyMsByAxis={}
      let groundingDiagnostic
      for(const s of samples){
        const {axis,at,score,latency,count,diagnostic}=s
        scores[axis]=score/100
        measuredAtByAxis[axis]=at
        fixtureCountByAxis[axis]=count
        if(latency!==undefined)benchmarkMedianLatencyMsByAxis[axis]=latency
        const diag=axis==='grounding'&&diagnostic?{score:score/100,iou:score/100,rawOutput:'must-not-persist'}:undefined
        if(axis==='grounding')groundingDiagnostic=diag
        if(!expected.has(axis)||expected.get(axis).at<=at)expected.set(axis,{...s,diag})
      }
      await store.put(recordBase({fingerprint,scores,measuredAtByAxis,fixtureCountByAxis,benchmarkMedianLatencyMsByAxis,groundingDiagnostic,measuredAt:Math.max(...Object.values(measuredAtByAxis))}))
      for(const [f,e] of oracle){
        const r=await store.get(f)
        if(!e.size){assert.equal(r,undefined);continue}
        assert.equal(Object.keys(r.scores).length,e.size)
        for(const [axis,s] of e){
          assert.equal(r.scores[axis],s.score/100)
          assert.equal(r.measuredAtByAxis[axis],s.at)
          assert.equal(r.fixtureCountByAxis[axis],s.count)
          assert.equal(r.benchmarkMedianLatencyMsByAxis[axis],s.latency)
          if(axis==='grounding')assert.equal(r.groundingDiagnostic?.score,s.diag?.score)
        }
        assert.equal(r.measuredAt,Math.max(...Array.from(e.values(),s=>s.at)))
        assert.equal(r.fixtureCount,Array.from(e.values(),s=>s.count).reduce((a,b)=>a+b,0))
      }
    }
    await store.flush()
    const reloaded=createCapabilityProfileStore({cacheFile,fsOps:mem.ops,maxEntries:4})
    for(const f of fingerprints)assert.deepEqual(await reloaded.get(f),await store.get(f))
    assert.doesNotMatch(mem.files.get(cacheFile),/must-not-persist/)
  }),{numRuns:150,seed:9571})
})
