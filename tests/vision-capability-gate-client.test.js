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
  const updates = [], requests = [], timers = [], effects = []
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
    useEffect(effect,deps) { effects.push({effect,deps}) }, useRef(current) { return { current } },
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
  return { updates, requests, timers, effects, dialog: dialog.props, button, find,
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


test('exact rejection is scoped to its observed deployment, not the model name', async () => {
  const h = exactHarness()
  const pending = h.dialog.onAction('exact', { provider: 'p', model: 'm' })
  h.requests[0].finish({ ok: false, code: 'VISION_CHECK_UNSUPPORTED_IMAGE', error: 'old endpoint rejected image', fingerprint: 'deployment-a' }, 422)
  await pending
  assert.equal(h.latest().exactFingerprint, 'deployment-a')
  const render = (fingerprint, settingsIdentity = h.dialog.settingsIdentity) => h.render({
    benchmarkOperation: h.latest(), settingsIdentity,
    store: { ...h.dialog.store, getSnapshot: () => ({ body: {
      candidates: fingerprint ? [{ provider: 'p', model: 'm', key: 'p/m', fingerprint, benchmarkable: true }] : [], jobs: [],
    } }) },
  })
  const status = node => node.props?.['data-vr-exact-check-status'] === '1'
  assert.ok(h.find(render('deployment-a'), status))
  assert.equal(h.find(render('deployment-b'), status), undefined)
  assert.equal(h.find(render(undefined), status), undefined)
  assert.equal(h.find(render('deployment-a', 'changed-settings'), status), undefined)
})

test('unfingerprinted exact response is not attributed to a known replacement deployment', async () => {
  const h = exactHarness()
  const pending = h.dialog.onAction('exact', { provider: 'p', model: 'm' })
  h.requests[0].finish({ ok: false, code: 'VISION_CHECK_UNSUPPORTED_IMAGE', error: 'unidentified endpoint' }, 422)
  await pending
  const render = h.render({ benchmarkOperation: h.latest(), store: { ...h.dialog.store, getSnapshot: () => ({ body: { candidates: [{ provider: 'p', model: 'm', key: 'p/m', fingerprint: 'replacement', benchmarkable: true }], jobs: [] } }) } })
  assert.equal(h.find(render, node => node.props?.['data-vr-exact-check-status'] === '1'), undefined)
})


test('an unidentified image rejection does not borrow the preflight catalog fingerprint', async () => {
  const h = exactHarness()
  const row = { provider: 'p', model: 'm', key: 'p/m', fingerprint: 'deployment-a', benchmarkable: true }
  h.dialog.store.publish(() => ({ body: { candidates: [row], jobs: [] } }))
  const pending = h.dialog.onAction('exact', { provider: 'p', model: 'm' })
  h.requests[0].finish({ ok: false, code: 'VISION_CHECK_UNSUPPORTED_IMAGE', error: 'unidentified endpoint' }, 422)
  await pending
  assert.equal(h.latest().exactFingerprint, undefined)
  const rendered = h.render({ benchmarkOperation: h.latest() })
  assert.equal(h.find(rendered, node => node.props?.['data-vr-exact-check-status'] === '1'), undefined)
})


test('native benchmark history never attributes an old deployment failure to the replacement', () => {
  const h=exactHarness()
  const render=(fingerprint)=>h.render({
    store:{...h.dialog.store,getSnapshot:()=>({body:{
      candidates:[{provider:'p',model:'m',key:'p/m',fingerprint,benchmarkable:true}],
      jobs:[{id:'old',key:'p/m',fingerprint:'A',state:'failed',errorClass:'visual-proof',error:'old deployment failure'}],
    }})},
  })
  const oldFailure=node=>node.type==='p'&&node.children?.includes('old deployment failure')
  assert.ok(h.find(render('A'),oldFailure))
  assert.equal(h.find(render('B'),oldFailure),undefined)
})


test('retiring exact work on saved-settings change clears busy state, without clearing replacement work',async()=>{
  const h=exactHarness()
  const settingsEffect=h.effects.find(e=>e.deps?.length===1&&e.deps[0]===h.dialog.settingsIdentity)
  assert.ok(settingsEffect)
  const cleanup=settingsEffect.effect()
  const pending=h.dialog.onAction('exact',{provider:'p',model:'m'})
  const busy=h.latest()
  assert.equal(busy.busy,true)
  cleanup()
  assert.equal(h.requests[0].options.signal.aborted,true)
  const clear=h.latest()
  assert.equal(typeof clear,'function')
  assert.deepEqual(JSON.parse(JSON.stringify(clear(busy))),{})
  const replacement={kind:'exact',settingsIdentity:'replacement',busy:true}
  assert.equal(clear(replacement),replacement)
  const full={kind:'full',busy:true}
  assert.equal(clear(full),full)
  h.requests[0].finish({ok:true,latencyMs:20,fingerprint:'old'})
  await pending
  assert.equal(h.latest(),clear,'late completion must not publish or restore busy state')
})

test('property: indexed native benchmark snapshots equal exact deployment scan and never reuse a retired snapshot',()=>{
  let spec
  const instrumented=SETTINGS_CHUNK.replace('return makeComponent(React, helpers)','return { findCandidate, latestJob, prepareBenchmarkSnapshot }')
  assert.notEqual(instrumented,SETTINGS_CHUNK)
  vm.runInNewContext(instrumented,{window:{__ModuleLoader__:{load(s){spec=s}}},WeakMap,Map,Array,Object,Number,String})
  const {findCandidate,latestJob,prepareBenchmarkSnapshot}=spec.factory().createSettingsComponent({}, {})
  const provider=fc.constantFrom('a','a/b','b'),model=fc.constantFrom('b/c','c','d')
  const key=fc.constantFrom('a/b/c','k1','k2'),fingerprint=fc.constantFrom('old','new','other')
  const candidate=fc.record({provider,model,key,fingerprint})
  const job=fc.record({key,fingerprint,state:fc.constantFrom('running','queued','failed','completed','cancelled'),enqueuedAt:fc.integer({min:0,max:10}),profileDiagnostic:fc.boolean()})
  const rank=j=>j.state==='running'?0:j.state==='queued'?1:2
  fc.assert(fc.property(fc.array(candidate,{maxLength:80}),fc.array(job,{maxLength:100}),fc.array(candidate,{maxLength:20}),(candidates,jobs,replacement)=>{
    const body={candidates,jobs},next={candidates:replacement,jobs:[]}
    const before=JSON.stringify(body)
    prepareBenchmarkSnapshot(body)
    prepareBenchmarkSnapshot(next)
    for(const c of [...candidates,...replacement]){
      assert.equal(findCandidate(body,c),candidates.find(x=>x.provider===c.provider&&x.model===c.model))
      assert.equal(latestJob(body,c.key,c.fingerprint),jobs.filter(j=>j.key===c.key&&j.fingerprint===c.fingerprint).sort((a,b)=>rank(a)-rank(b)||Number(a.profileDiagnostic)-Number(b.profileDiagnostic)||b.enqueuedAt-a.enqueuedAt)[0])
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
  const tree=h.render({benchmarkOperation:{identity:'p/m',queuedId:job.id,benchmarkFingerprint:'A',checkingSubmission:true},store:{...h.dialog.store,getSnapshot:()=>({body:{candidates:[candidate],jobs:[job]}})}})
  const full=h.find(tree,n=>n.props?.['data-modal-action']==='full')
  assert.ok(full)
  assert.equal(full.props.disabled,false)
  assert.equal(h.find(tree,n=>n.type==='progress'),undefined)
})

test('property: bounded picker search preserves first 30 ordered matches and the overflow signal',()=>{
  let spec
  const instrumented=SETTINGS_CHUNK.replace('return makeComponent(React, helpers)','return {boundedSearch}')
  assert.notEqual(instrumented,SETTINGS_CHUNK)
  vm.runInNewContext(instrumented,{window:{__ModuleLoader__:{load(s){spec=s}}}})
  const {boundedSearch}=spec.factory().createSettingsComponent({}, {})
  fc.assert(fc.property(fc.array(fc.constantFrom('a b','b c','a/c','abc','中文 a',''),{maxLength:300}),fc.array(fc.constantFrom('a','b','c','中文','absent'),{maxLength:4}),(rows,tokens)=>{
    const entries=rows.map((hay,id)=>({hay,id}))
    const expected=entries.filter(e=>tokens.every(token=>e.hay.includes(token)))
    const before=JSON.stringify(entries)
    const actual=boundedSearch(entries,tokens)
    assert.deepEqual(Array.from(actual,e=>e.id),expected.slice(0,31).map(e=>e.id))
    assert.equal(actual.length>30,expected.length>30)
    assert.equal(JSON.stringify(entries),before)
  }),{numRuns:400,seed:9621})
  for(const count of [0,1,30,31,32,10000]){
    let reads=0
    const rows=Array.from({length:count},(_,id)=>({id,get hay(){reads++;return 'all'}}))
    assert.equal(boundedSearch(rows,['all']).length,Math.min(count,31))
    assert.equal(reads,Math.min(count,31),'do not scan after the overflow bit is known')
  }
})
