import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import puppeteer from 'puppeteer-core'

import { prepareNativeBenchmarkBrowser } from './helpers/native-benchmark-browser.js'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH

async function withBrowserPage(run) {
  assert.ok(executablePath, 'PUPPETEER_EXECUTABLE_PATH or CHROME_PATH is required')
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><html lang="zh-CN"><head></head><body></body></html>')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')

  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  })
  try {
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: 'domcontentloaded' })
    await run(page)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
}

test('Chromium Settings Ollama warmup switch uses the existing connection save and readback', async () => {
  const source = await readFile(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
  await withBrowserPage(async page => {
    await page.evaluate(() => { window.__ModuleLoader__ = { load(spec) { window.__warmupSpec = spec } } })
    await page.addScriptTag({ content: source })
    await page.evaluate(() => {
      window.warmupSaved = { providers: [], localOllama: { enabled: true, model: 'before', baseURL: 'http://127.0.0.1:11434/v1' }, localLmStudio: { enabled: true, model: 'lm', baseURL: 'http://localhost:1234/v1' } }
      window.warmupWrites = []
      // A bounded browser hook/DOM fixture. The shipped Settings component
      // owns the real edit, draft normalization, save and readback callbacks.
      window.mountWarmup = key => {
        const states = [{ general: true, localModels: true, localKey: key }, {}, undefined, undefined, undefined,
          { status: 'idle' }, { status: 'ready', groups: [], failures: [] }, { ollama: true, lmstudio: true, developer: false },
          { status: 'ready', capabilities: {}, builtinFallback: [], anonymousRpmPerModel: 2 }]
        const refs = []
        let cursor = 0, refCursor = 0, queued = false
        const schedule = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; render() }) } }
        const React = {
          Fragment: Symbol('Fragment'),
          createElement(type, props, ...children) { return { type, props: props || {}, children } },
          useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; schedule() }] },
          useRef(initial) { const i = refCursor++; return refs[i] ??= { current: initial } },
          useMemo(fn) { return fn() }, useEffect() {}, useSyncExternalStore(_sub, read) { return read() },
        }
        const scope = { subscribe() { return () => {} }, getSnapshot() { return { status: 'ready', writable: true, user: {}, value: window.warmupSaved } }, async load() {} }
        const helpers = { async commitSettingsPlan(_scope, items) {
          for (const { key, run } of items) {
            window.warmupWrites.push(key)
            window.warmupSaved[key] = JSON.parse(JSON.stringify(run.value))
          }
          return { landed: true, failed: false, landedFields: items.map(item => item.key), failures: [] }
        } }
        const component = window.__warmupSpec.factory().createSettingsComponent(React, helpers)
        function find(node, predicate) {
          if (Array.isArray(node)) { for (const child of node) { const hit = find(child, predicate); if (hit) return hit } }
          else if (node && typeof node === 'object') { if (predicate(node)) return node; return find(node.children, predicate) }
        }
        function append(parent, node) {
          if (node === undefined || node === null || node === false || node === true) return
          if (Array.isArray(node)) { node.forEach(child => append(parent, child)); return }
          if (typeof node === 'string' || typeof node === 'number') { parent.append(document.createTextNode(String(node))); return }
          if (node.type === React.Fragment) { append(parent, node.children); return }
          if (typeof node.type === 'function') return
          const element = document.createElement(node.type)
          for (const [prop, value] of Object.entries(node.props || {})) {
            if (prop === 'key' || prop === 'ref' || value === undefined || value === null) continue
            if (prop.startsWith('on') && typeof value === 'function') { element.addEventListener(prop.slice(2).toLowerCase(), value); continue }
            if (['checked','disabled','value'].includes(prop)) { element[prop] = value; continue }
            if (prop === 'className') element.setAttribute('class', value)
            else if (prop === 'style') Object.assign(element.style, value)
            else element.setAttribute(prop, String(value))
          }
          append(element, node.children)
          parent.append(element)
        }
        function render() {
          cursor = 0; refCursor = 0
          const tree = component({ scope })
          const editor = find(tree, node => node.props?.['data-vr-local-model-editor'] === '1')
          const root = document.createElement('main')
          if (editor) {
            // Render the actual editor controls (except unrelated picker children).
            append(root, find(editor, node => node.props?.id === 'vr-ollama-auto-warmup'))
            append(root, find(editor, node => node.props?.['data-vr-local-editor-save'] === '1'))
          }
          document.body.replaceChildren(root)
        }
        render()
      }
      window.mountWarmup('localOllama')
    })
    assert.equal(await page.$eval('#vr-ollama-auto-warmup', input => input.checked), true)
    await page.click('#vr-ollama-auto-warmup')
    await page.waitForFunction(() => document.querySelector('#vr-ollama-auto-warmup')?.checked === false)
    assert.equal(await page.evaluate(() => window.warmupWrites.length), 0)
    await page.click('[data-vr-local-editor-save]')
    await page.waitForFunction(() => window.warmupSaved.localOllama.autoWarmup === false)
    assert.deepEqual(await page.evaluate(() => window.warmupWrites), ['localOllama'])
    await page.evaluate(() => window.mountWarmup('localOllama'))
    assert.equal(await page.$eval('#vr-ollama-auto-warmup', input => input.checked), false)
    await page.evaluate(() => window.mountWarmup('localLmStudio'))
    assert.equal(await page.$('#vr-ollama-auto-warmup'), null)
  })
})

test('Chromium native benchmark projection: Host remount retires the old polling owner and restores one row', async () => {
  const source=await readFile(new URL('../lib/client.settings.js',import.meta.url),'utf8')
  await withBrowserPage(async page=>{
    await prepareNativeBenchmarkBrowser(page,source)
    await page.evaluate(()=>{
      window.testReads=0
      window.fetch=async()=>{
        window.testReads++
        return {ok:true,json:async()=>({ok:true,candidates:[{...{provider:'demo',model:'vision'},key:'demo/vision',fingerprint:'A',benchmarkable:true,presentation:{background:{state:'waiting'}}}],jobs:[]})}
      }
      window.fixture=window.mountBenchmarkFixture()
    })
    await page.waitForFunction(()=>document.querySelector('[data-vr-capability-status]')?.textContent.includes('等待后台测评'))
    await page.evaluate(()=>{
      window.fixture.dispose()
      const html=document.createElement('html');html.lang='zh-CN';html.append(document.createElement('head'),document.createElement('body'))
      document.replaceChild(html,document.documentElement)
      window.fixture=window.mountBenchmarkFixture()
    })
    await page.waitForFunction(()=>document.querySelector('[data-vr-capability-status]')?.textContent.includes('等待后台测评'))
    assert.equal(await page.$$eval('[data-vr-capability-primary]',nodes=>nodes.length),1)
    await page.evaluate(()=>window.fixture.dispose())
    const reads=await page.evaluate(()=>window.testReads)
    await new Promise(resolve=>setTimeout(resolve,3200))
    assert.equal(await page.evaluate(()=>window.testReads),reads)
  })
})

for (const firstAction of ['skip','direct','direct-changed']) test('real Chromium: first-run '+firstAction+' persists only explicitly confirmed settings and permits replay', async () => {
  const clientSource = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  const activationSource = await readFile(new URL('../lib/client.activation.js', import.meta.url), 'utf8')
  const settingsSource = await readFile(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
  const stylesSource = await readFile(new URL('../lib/client.settings.styles.js', import.meta.url), 'utf8')

  await withBrowserPage(async (page) => {
    await page.evaluate(() => {
      window.__dvrSpec = undefined
      window.__ModuleLoader__ = {
        load(spec) {
          if (spec.chunk === 'client.settings.styles.js') window.__dvrStylesSpec = spec
          else if (spec.chunk === 'client.settings.js') window.__dvrSettingsSpec = spec
          else if (spec.chunk) window.__dvrActivationSpec = spec
          else window.__dvrSpec = spec
          return spec
        },
      }
    })
    await page.addScriptTag({ content: clientSource })
    await page.addScriptTag({ content: activationSource })
    await page.addScriptTag({ content: settingsSource })
    await page.addScriptTag({ content: stylesSource })

    const result = await page.evaluate(async (firstAction) => {
      const ReactStub = {
        useState(initial) { return [initial, () => {}] },
        useRef(initial) { return { current: initial } },
        useMemo(factory) { return factory() },
        useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
        createElement() { return null },
      }
      function require(name) {
        if (name === 'react') return ReactStub
        throw new Error(`unexpected require: ${name}`)
      }
      require.async = async (name) => {
        if (name === './client.settings.js') return window.__dvrSettingsSpec.factory(require)
        if (name === './client.settings.styles.js') return window.__dvrStylesSpec.factory(require)
        if (name !== './client.activation.js') throw new Error('unexpected chunk: ' + name)
        return window.__dvrActivationSpec.factory(require)
      }
      const bundle = window.__dvrSpec.factory(require)

      const value = { structuredVisionBootstrap: false }
      const user = {}
      const writes = []
      let revision = 1
      let activeScope
      window.fetch = async (url, init) => {
        if (url !== '/_dsh/vision-router/local-settings') throw new Error('unexpected HTTP ' + url)
        if (init.method === 'POST') {
          const body = JSON.parse(init.body)
          if (body.expectedRevision !== revision) throw new Error('unexpected stale revision')
          for (const op of body.ops) {
            const field = op.path[0]
            if (op.op === 'set') {
              writes.push(['set', field, op.value])
              value[field] = op.value
              user[field] = op.value
            } else {
              writes.push(['unset', field])
              delete value[field]
              delete user[field]
            }
          }
          revision++
        }
        return { ok: true, async json() {
          return { ok: true, value: { value: { ...value }, user: { ...user }, revision, writable: true } }
        } }
      }
      const noop = () => {}
      const slots = {
        register(options) {
          if (options.name === 'settings.section' && options.id === 'vision-router') activeScope = options.inject().scope
          return noop
        },
        inject(_name, factory) {
          const iterator = typeof factory === 'function' ? factory() : undefined
          if (iterator && typeof iterator.next === 'function') {
            for (let step = iterator.next(); !step.done; step = iterator.next()) {}
          }
          return noop
        },
      }
      let dictionary = {}
      const ctx = {
        configForms: {},
        slots,
        locale: {
          register(_namespace, dictionaries) { dictionary = dictionaries.zh; return noop },
          define() {},
          bind() { return (key) => dictionary[key] ?? key },
        },
        sessions: {},
        remote: {},
        effect(factory) { return typeof factory === 'function' ? (factory() || noop) : noop },
        on() { return noop },
        get() { return undefined },
      }

      await bundle.apply(ctx)
      await activeScope.load()
      window.localStorage.removeItem('dsh-vision-router:onboarding:model-guide-v2')
      // Exercise the actual explicit skip affordance. It must persist in the
      // Host profile, not just the current browser origin (#78).
      const currentPage = () => document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-page')
      const advance = () => document.querySelector('.vr-onboarding-next').click()
      if (currentPage() !== '1') throw new Error('guide must begin on page 1')
      if (!document.querySelector('.vr-onboarding-steps > div')) throw new Error('missing explanatory visual tiles')
      if (document.querySelector('.vr-onboarding-setup') || document.querySelector('.vr-onboarding-primary')) throw new Error('final actions shown too early')
      const guideChoices = () => [...document.querySelectorAll('.vr-onboarding-steps button')]
      if (guideChoices().length !== 0) throw new Error('page 1 must not have selectable examples')
      if (document.querySelectorAll('.vr-onboarding-steps > div').length !== 2) throw new Error('page 1 must explain both model types')
      advance()
      if (currentPage() !== '2') throw new Error('page 2 not shown')
      if (guideChoices().length !== 2) throw new Error('page 2 missing mode choices')
      guideChoices()[1].click()
      if (guideChoices()[1].getAttribute('aria-pressed') !== 'true' || guideChoices()[0].getAttribute('aria-pressed') !== 'false') throw new Error('deep mode not selected')
      document.querySelector('.vr-onboarding-back').click()
      if (currentPage() !== '1' || guideChoices().length !== 0) throw new Error('back must restore the non-interactive overview')
      advance()
      if (guideChoices()[1].getAttribute('aria-pressed') !== 'true') throw new Error('page 2 choice lost on back')
      if (firstAction === 'direct') guideChoices()[0].click()
      if (writes.some(entry=>entry[0]==='set'&&entry[1]==='structuredVisionBootstrap')) throw new Error('mode selection wrote before confirmation')
      advance()
      if (currentPage() !== '3') throw new Error('page 3 not shown')
      if (firstAction !== 'skip') {
        const choices = [...document.querySelectorAll('.vr-onboarding-steps button')]
        if (choices.length !== 3) throw new Error('missing interactive service choices')
        choices[1].click()
        if (choices[1].getAttribute('aria-pressed') !== 'true' || choices[0].getAttribute('aria-pressed') !== 'false') throw new Error('service choice did not update')
        choices[0].click()
        advance()
        if (currentPage() !== '4') throw new Error('page 4 not shown')
        const composer = [...document.querySelectorAll('.vr-onboarding-steps > div')].map(node=>node.textContent)
        if (composer.length !== 7 || !composer[2].includes('权限') || composer[3]!=='识图' || !composer[4].includes('当前模型')) throw new Error('composer preview control order differs from Desktop')
      }
      if (writes.some(entry => entry[0] === 'set' && entry[1] === 'onboardingSeen')) throw new Error('navigation persisted completion early')
      if(firstAction!=='skip'&&document.querySelectorAll('.vr-onboarding-primary').length!==1)throw new Error('final page must have one primary action')
      if(document.querySelector('.vr-onboarding-setup'))throw new Error('duplicate final setup action')
      const prompt = document.querySelector(firstAction !== 'skip' ? '.vr-onboarding-primary' : '.vr-onboarding-secondary')
      if (!prompt) throw new Error('missing first-run control')
      prompt.click()
      if (firstAction !== 'skip') {
        const deadline = Date.now() + 3000
        while (document.querySelector('.vr-onboarding-backdrop') && Date.now() < deadline) await new Promise(resolve=>setTimeout(resolve,10))
        if (document.querySelector('.vr-onboarding-backdrop')) throw new Error('confirmed guide did not finish saving')
      }
      const directStep = bundle.readVisionGuideStep()
      const beforeCompletion = writes.filter(entry => entry[0] === 'set' && entry[1] === 'onboardingSeen').length
      if (firstAction !== 'skip') {
        if (directStep !== 'step3') throw new Error('direct path entered settings')
        bundle.finishVisionSettingsGuide({complete:true})
      }
      const deadline = Date.now() + 1500
      while (user.onboardingSeen !== true && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      if (user.onboardingSeen !== true) throw new Error('skip did not persist to the profile before replay')
      const skipWrites = writes.filter(entry => entry[0] === 'set' && entry[1] === 'onboardingSeen').length

      window.localStorage.removeItem('dsh-vision-router:onboarding:model-guide-v2')
      // Fresh module instance simulates a new Desktop origin with the same profile.
      const restarted = window.__dvrSpec.factory(require)
      await restarted.apply(ctx)
      await activeScope.load()
      const restartedDisposition = restarted.readOnboardingDisposition()
      const repeatedOverview = !!document.querySelector('.vr-onboarding-backdrop')
      restarted.showVisionOnboarding()
      if (currentPage() !== '1') throw new Error('manual replay did not begin on page 1')
      document.querySelector('.vr-onboarding-secondary').click()
      bundle.startVisionSettingsGuide()
      const before = bundle.readVisionGuideStep()
      bundle.finishVisionSettingsGuide({ complete: true })
      return {
        before,
        directStep,
        beforeCompletion,
        skipWrites,
        repeatedOverview,
        restartedDisposition,
        after: bundle.readVisionGuideStep(),
        state: bundle.guideState(),
        onboardingSeen: user.onboardingSeen,
        savedMode: value.structuredVisionBootstrap,
        localStorageSeen: window.localStorage.getItem('dsh-vision-router:onboarding:model-guide-v2'),
        writes,
      }
    }, firstAction)

    if (firstAction !== 'skip') {
      assert.equal(result.directStep, 'step3')
      assert.equal(result.beforeCompletion, 0)
    }
    assert.equal(result.before, 'step1')
    assert.equal(result.after, undefined)
    assert.equal(result.onboardingSeen, true)
    assert.equal(result.restartedDisposition, 'seen')
    assert.equal(result.skipWrites, 1)
    assert.equal(result.repeatedOverview, false)
    assert.equal(result.savedMode, firstAction === 'direct-changed')
    assert.deepEqual(result.writes.filter(entry=>entry[0]==='set'&&entry[1]==='structuredVisionBootstrap'),firstAction==='direct-changed'?[['set','structuredVisionBootstrap',true]]:[])
    assert.ok(result.writes.every(entry => entry[0] !== 'set' || entry[1] === 'onboardingSeen' || entry[1] === 'structuredVisionBootstrap'))
    assert.ok(result.writes.some((entry) => entry[0] === 'set' && entry[1] === 'onboardingSeen' && entry[2] === true))
  })
})

test('Chromium native benchmark projection: revalidates confirmation, displays progress and retires hidden owner',async()=>{
  const source=await readFile(new URL('../lib/client.settings.js',import.meta.url),'utf8')
  await withBrowserPage(async page=>{
    await prepareNativeBenchmarkBrowser(page,source)
    await page.evaluate(()=>{
      window.testFingerprint='first';window.testPosts=0;window.testReads=0;window.testJob=undefined
      window.fetch=async(_url,init={})=>{
        if(init.method==='POST'){
          window.testPosts++
          window.testJob={id:'fixture',key:'demo/vision',fingerprint:window.testFingerprint,mode:'full',state:'running',completed:2,total:6}
          return {ok:true,json:async()=>({ok:true,job:window.testJob})}
        }
        window.testReads++
        return {ok:true,json:async()=>({ok:true,candidates:[{provider:'demo',model:'vision',key:'demo/vision',fingerprint:window.testFingerprint,benchmarkable:true,cloudCostWarning:true,presentation:{background:{state:'policy-excluded'}}}],jobs:window.testJob?[window.testJob]:[]})}
      }
      window.fixture=window.mountBenchmarkFixture()
    })
    await page.waitForFunction(()=>document.querySelector('[data-vr-capability-status]')?.textContent.includes('尚未测评'))
    await page.click('[data-vr-capability-primary]')
    await page.waitForSelector('[data-modal-action="full"]:not(:disabled)',{visible:true})
    await page.evaluate(()=>{window.testFingerprint='changed'})
    await page.click('[data-modal-action="full"]')
    await page.waitForFunction(()=>document.querySelector('[data-vr-exact-check-status]')?.textContent.includes('重新确认'))
    assert.equal(await page.evaluate(()=>window.testPosts),0)
    await page.click('.vr-owned-dialog-close')
    await page.waitForSelector('[data-vr-capability-modal]',{hidden:true})
    await page.click('[data-vr-capability-primary]')
    await page.waitForSelector('[data-modal-action="full"]:not(:disabled)',{visible:true})
    await page.click('[data-modal-action="full"]')
    await page.waitForFunction(()=>window.testPosts===1)
    await page.waitForFunction(()=>{
      const progress=document.querySelector('[data-vr-capability-progress]')
      return progress&&progress.max===6&&progress.value===2
    })
    await page.evaluate(()=>window.fixture.dispose())
    const reads=await page.evaluate(()=>window.testReads)
    await new Promise(resolve=>setTimeout(resolve,1250))
    assert.equal(await page.evaluate(()=>window.testReads),reads)
  })
})

test('Chromium native benchmark projection: saved partial profile does not fabricate zero-valued axes or start a test',async()=>{
  const source=await readFile(new URL('../lib/client.settings.js',import.meta.url),'utf8')
  await withBrowserPage(async page=>{
    await prepareNativeBenchmarkBrowser(page,source)
    await page.evaluate(()=>{
      window.methods=[]
      window.fetch=async(_url,init)=>{
        window.methods.push(init.method)
        return {ok:true,json:async()=>({ok:true,jobs:[],candidates:[{key:'demo/vision',provider:'demo',model:'vision',fingerprint:'A',benchmarkable:true,measured:{scores:{general:0.9,ocr:0.85,grounding:0},measuredAxes:['general','ocr']},presentation:{background:{state:'measured'}}}]})}
      }
      window.fixture=window.mountBenchmarkFixture()
    })
    await page.waitForFunction(()=>document.querySelector('[data-vr-capability-primary]')?.textContent==='画像')
    assert.match(await page.$eval('[data-vr-capability-status]',node=>node.textContent),/擅长/)
    await page.click('[data-vr-capability-primary]')
    await page.waitForSelector('[data-vr-capability-radar]')
    assert.deepEqual(await page.evaluate(()=>({axes:document.querySelectorAll('[data-vr-radar-axis]').length,polygon:!!document.querySelector('[data-vr-radar-polygon]'),methods:[...new Set(window.methods)]})),{axes:2,polygon:false,methods:['GET']})
    assert.match(await page.$eval('[data-vr-capability-modal]',node=>node.textContent),/未测不等于零分/)
    await page.evaluate(()=>window.fixture.dispose())
  })
})
