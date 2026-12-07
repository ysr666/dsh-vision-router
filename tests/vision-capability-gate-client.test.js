import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CAPABILITY_BENCHMARK_CLIENT } from '../lib/vision-capability-benchmark-client.js'
import vm from 'node:vm'
import { readFileSync, existsSync } from 'node:fs'
import fc from 'fast-check'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

test('capability UI distinguishes measured text-only from visual proof failure', () => {
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /measured-text-only/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /实测仅文本 · 图片请求被模型拒绝 · 后台不再自动测/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /'visual-proof': \['视觉验证未通过'/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /vision-router:capability-updated/)
})


function exactHarness({ host = '127.0.0.1', selection = { provider: 'p', model: 'm' }, chunk = SETTINGS_CHUNK } = {}) {
  const updates = [], requests = [], timers = []
  let stateIndex = 0, spec
  const states = [{ general: true }, {}, undefined, undefined, undefined,
    { status: 'idle' }, { status: 'ready', groups: [], failures: [] },
    { ollama: false, lmstudio: false, developer: false },
    { status: 'ready', capabilities: {}, builtinFallback: [], anonymousRpmPerModel: 2 }]
  states[18] = { selection }
  states[19] = {}
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useMemo(fn) { return fn() },
    useSyncExternalStore(_subscribe, read) { return read() },
    useState(initial) {
      const index = stateIndex++
      return [index in states ? states[index] : initial, next => updates.push([index, next])]
    },
    useEffect() {}, useRef(current) { return { current } },
  }
  vm.runInNewContext(chunk, {
    window: { __ModuleLoader__: { load(s) { spec = s } }, location: { hostname: host } },
    document: { documentElement: { lang: 'en' } }, navigator: {},
    Object, Array, Map, Set, WeakMap, Promise, String, Number, Math, JSON, Reflect, Proxy, Symbol, Error, TypeError,
    AbortController, console,
    setTimeout(fn, ms) { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer },
    clearTimeout(timer) { if (timer) timer.cleared = true },
    fetch(url, options = {}) {
      if (!url.endsWith('/capability-runtime')) return Promise.resolve({ ok: true, json: async () => ({ ok: true, capabilities: {}, builtinFallback: [] }) })
      let finish
      const promise = new Promise(resolve => { finish = resolve })
      requests.push({ url, options, finish(body, status = 200) { finish({ ok: status < 400, status, json: async () => body }) } })
      return promise
    },
  })
  const component = spec.factory().createSettingsComponent(React, {})
  const scope = { subscribe() { return () => {} }, getSnapshot() {
    return { status: 'ready', writable: true, value: { providers: [{ ...selection, fallbacks: [] }] }, user: {} }
  } }
  const tree = component({ scope })
  function find(node, predicate) {
    if (Array.isArray(node)) { for (const child of node) { const hit = find(child, predicate); if (hit) return hit } }
    else if (node && typeof node === 'object') {
      if (predicate(node)) return node
      return find(node.children, predicate)
    }
  }
  const dialog = find(tree, n => n.props?.benchmarkModal)
  assert.ok(dialog)
  const rendered = dialog.type(dialog.props)
  const button = find(rendered, n => n.props?.['data-vr-exact-check-button'] === '1')
  assert.ok(button)
  return { updates, requests, timers, dialog: dialog.props, button, find,
    render(overrides) { return dialog.type({ ...dialog.props, ...overrides }) },
    latest() { return updates.filter(([i]) => i === 19).at(-1)?.[1] } }
}

test('property: native exact check is local-only, single-request and distinguishes error classes', async () => {
  const expected = {
    VISION_CHECK_UNSUPPORTED_IMAGE: 'Measured text-only',
    VISION_CHECK_STALE_CONFIG: 'retest required',
    VISION_CHECK_BACKEND_STALE: 'not currently callable',
    VISION_CHECK_TIMEOUT: 'Test timed out',
    CAPABILITY_BENCHMARK_VISUAL_PROOF_FAILED: 'inconclusive',
  }
  await fc.assert(fc.asyncProperty(
    fc.constantFrom('127.0.0.1', 'localhost', 'example.invalid'),
    fc.constantFrom('success', ...Object.keys(expected)),
    fc.integer({ min: 1, max: 1000 }),
    async (host, outcome, number) => {
      const selection = { provider: 'p', model: 'm' + number }
      const h = exactHarness({ host, selection })
      assert.equal(h.button.props.disabled, host === 'example.invalid')
      const pending = h.dialog.onAction('exact', selection)
      if (host === 'example.invalid') {
        await pending
        assert.equal(h.requests.length, 0)
        return
      }
      assert.equal(h.requests.length, 1)
      assert.equal(h.requests[0].options.method, 'POST')
      assert.deepEqual(JSON.parse(h.requests[0].options.body), selection)
      assert.equal(h.timers.some(timer => timer.ms === 50000), true)
      const success = outcome === 'success'
      h.requests[0].finish(success ? { ok: true, latencyMs: 25 } : { ok: false, code: outcome, error: 'raw backend detail' }, success ? 200 : 422)
      await pending
      assert.equal(h.requests.length, 1, 'no fallback or benchmark POST')
      if (success) assert.equal(h.latest().verified, true)
      else {
        assert.equal(h.latest().error, true)
        assert.ok(h.latest().message.includes(expected[outcome]))
        assert.equal(h.latest().message.includes('raw backend detail'), false)
      }
    }), { numRuns: 100, seed: 9521 })
})

test('native exact modal retirement detaches noncooperative flight and suppresses late completion', async () => {
  const h = exactHarness()
  const old = h.dialog.onAction('exact', { provider: 'p', model: 'old' })
  h.dialog.onClose()
  assert.equal(h.requests[0].options.signal.aborted, true)
  const current = h.dialog.onAction('exact', { provider: 'p', model: 'new' })
  assert.equal(h.requests.length, 2, 'new modal must not wait for old transport')
  h.requests[0].finish({ ok: true, latencyMs: 10 })
  await old
  assert.equal(h.latest().identity, 'p/new')
  assert.equal(h.latest().busy, true)
  h.requests[1].finish({ ok: true, latencyMs: 20 })
  await current
  assert.equal(h.latest().identity, 'p/new')
  assert.equal(h.latest().verified, true)
})

test('retired exact-check decorator is absent; native browser owner is tested directly', () => {
  for (const root of ['../src/lib/', '../lib/']) {
    assert.equal(existsSync(new URL(root + 'vision-exact-check-client.js', import.meta.url)), false)
  }
})

test('native exact verification is hidden after the observable candidate fingerprint changes', async () => {
  const h = exactHarness()
  const pending = h.dialog.onAction('exact', { provider: 'p', model: 'm' })
  h.requests[0].finish({ ok: true, latencyMs: 20, fingerprint: 'deployment-a' })
  await pending
  assert.equal(h.latest().exactFingerprint, 'deployment-a')
  const render = fingerprint => h.render({
    benchmarkOperation: h.latest(),
    store: { ...h.dialog.store, getSnapshot: () => ({ body: {
      candidates: [{ provider: 'p', model: 'm', key: 'p/m', fingerprint, benchmarkable: true }],
      jobs: [],
    } }) },
  })
  const status = node => node.props?.className === 'vr-owned-benchmark-state' && node.props?.['data-state'] === 'verified'
  assert.ok(h.find(render('deployment-a'), status))
  assert.equal(h.find(render('deployment-b'), status), undefined)
})

test('property: indexed native benchmark snapshots equal exact deployment scan and never reuse a retired snapshot',()=>{
  let spec
  const instrumented=SETTINGS_CHUNK.replace('return { createSettingsComponent, patchSettingsCopy, createLiveCatalogOwner, settingsSectionOrder, onboardingKeyboard }','return { findCandidate, latestJob, prepareBenchmarkSnapshot }')
  assert.notEqual(instrumented,SETTINGS_CHUNK)
  vm.runInNewContext(instrumented,{window:{__ModuleLoader__:{load(s){spec=s}}},WeakMap,Map,Array,Object,Number,String})
  const {findCandidate,latestJob,prepareBenchmarkSnapshot}=spec.factory()
  const provider=fc.constantFrom('a','a/b','b'),model=fc.constantFrom('b/c','c','d')
  const key=fc.constantFrom('a/b/c','k1','k2'),fingerprint=fc.constantFrom('old','new','other')
  const candidate=fc.record({provider,model,key,fingerprint})
  const job=fc.record({key,fingerprint,state:fc.constantFrom('running','queued','failed','completed','cancelled'),enqueuedAt:fc.integer({min:0,max:10})})
  const rank=j=>j.state==='running'?0:j.state==='queued'?1:2
  fc.assert(fc.property(fc.array(candidate,{maxLength:80}),fc.array(job,{maxLength:100}),fc.array(candidate,{maxLength:20}),(candidates,jobs,replacement)=>{
    const body={candidates,jobs},next={candidates:replacement,jobs:[]}
    const before=JSON.stringify(body)
    prepareBenchmarkSnapshot(body)
    prepareBenchmarkSnapshot(next)
    for(const c of [...candidates,...replacement]){
      assert.equal(findCandidate(body,c),candidates.find(x=>x.provider===c.provider&&x.model===c.model))
      assert.equal(latestJob(body,c.key,c.fingerprint),jobs.filter(j=>j.key===c.key&&j.fingerprint===c.fingerprint).sort((a,b)=>rank(a)-rank(b)||b.enqueuedAt-a.enqueuedAt)[0])
      assert.equal(findCandidate(next,c),replacement.find(x=>x.provider===c.provider&&x.model===c.model))
      assert.equal(latestJob(next,c.key,c.fingerprint),undefined)
    }
    assert.equal(JSON.stringify(body),before)
    const unindexed={candidates:replacement,jobs}
    for(const c of replacement)assert.equal(findCandidate(unindexed,c),replacement.find(x=>x.provider===c.provider&&x.model===c.model))
  }),{numRuns:200,seed:9591})
})

test('native model modal cannot treat a previous deployment job as current progress or a completed result',()=>{
  const h=exactHarness()
  const candidate={key:'p/m',provider:'p',model:'m',fingerprint:'B',benchmarkable:true,imageCapability:'native-image',cloudCostWarning:false,presentation:{background:{state:'waiting'}}}
  const job={id:'old-job',key:'p/m',fingerprint:'A',state:'running',completed:2,total:6}
  const tree=h.render({benchmarkOperation:{identity:'p/m',queuedId:job.id,submittedFingerprint:'A',checkingSubmission:true},store:{...h.dialog.store,getSnapshot:()=>({body:{candidates:[candidate],jobs:[job]}})}})
  const full=h.find(tree,n=>n.props?.['data-modal-action']==='full')
  assert.ok(full)
  assert.equal(full.props.disabled,false)
  assert.equal(h.find(tree,n=>n.type==='progress'),undefined)
})
