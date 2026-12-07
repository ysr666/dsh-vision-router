import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import puppeteer from 'puppeteer-core'

import { CAPABILITY_BENCHMARK_CLIENT } from '../lib/vision-capability-benchmark-client.js'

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

test('real Chromium: benchmark controls survive shell documentElement replacement without manual events', async () => {
  await withBrowserPage(async (page) => {
    await page.evaluate(() => {
      window.fetch = async () => ({
        ok: true,
        async json() {
          return {
            ok: true,
            candidates: [{
              provider: 'demo-provider',
              model: 'demo-vision',
              key: 'demo-provider/demo-vision',
              benchmarkable: true,
              presentation: { background: { state: 'waiting' } },
            }],
            jobs: [],
          }
        },
      })
    })
    await page.addScriptTag({ content: CAPABILITY_BENCHMARK_CLIENT })

    // Replace the complete shell root first, then lazily mount General later.
    // No change/click/input event is dispatched anywhere in this test.
    await page.evaluate(() => {
      const html = document.createElement('html')
      html.lang = 'zh-CN'
      html.append(document.createElement('head'), document.createElement('body'))
      document.replaceChild(html, document.documentElement)
    })
    await new Promise((resolve) => setTimeout(resolve, 50))

    await page.evaluate(() => {
      const chain = document.createElement('div')
      chain.id = 'vr-vision-backend-chain'
      const row = document.createElement('div')
      row.className = 'vr-chain-row'

      const provider = document.createElement('select')
      const providerOption = document.createElement('option')
      providerOption.value = 'demo-provider'
      providerOption.textContent = 'Demo provider'
      provider.appendChild(providerOption)
      provider.value = 'demo-provider'

      const model = document.createElement('select')
      const modelOption = document.createElement('option')
      modelOption.value = 'demo-vision'
      modelOption.textContent = 'Demo vision'
      model.appendChild(modelOption)
      model.value = 'demo-vision'

      row.append(provider, model)
      chain.appendChild(row)
      document.body.appendChild(chain)
    })

    await page.waitForSelector('#vr-vision-backend-chain [data-vr-capability-control="1"]', { timeout: 3000 })
    const state = await page.evaluate(() => ({
      controls: document.querySelectorAll('#vr-vision-backend-chain [data-vr-capability-control="1"]').length,
      status: document.querySelector('[data-vr-capability-status]')?.textContent || '',
    }))
    assert.equal(state.controls, 1)
    assert.match(state.status, /等待后台测评|Waiting for background benchmark/)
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

test('real Chromium: capability confirmation rejects a changed endpoint and does not poll a hidden chain', async () => {
  await withBrowserPage(async (page) => {
    await page.evaluate(() => {
      window.testFingerprint = 'first'
      window.testPosts = 0
      window.testReads = 0
      window.testJob = undefined
      window.fetch = async (_url, init = {}) => {
        if (init.method === 'POST') window.testPosts++
        else window.testReads++
        return { ok: true, async json() {
          return {
            ok: true, candidates: [{ provider: 'demo', model: 'vision', key: 'demo/vision',
              fingerprint: window.testFingerprint, benchmarkable: true, cloudCostWarning: true,
              presentation: { background: { state: 'policy-excluded' } } }],
            jobs: window.testJob ? [window.testJob] : [],
          }
        } }
      }
      document.body.innerHTML = '<div id="vr-vision-backend-chain"><div class="vr-chain-row"><select><option value="demo">Demo</option></select><select><option value="vision">Vision</option></select></div></div>'
    })
    await page.addScriptTag({ content: CAPABILITY_BENCHMARK_CLIENT })
    await page.waitForFunction(() => document.querySelector('[data-vr-capability-primary]')?.textContent === '测评')
    await page.click('[data-vr-capability-primary]')
    await page.waitForSelector('[data-modal-action="full"]', { visible: true })
    await page.evaluate(() => { window.testFingerprint = 'changed' })
    await page.click('[data-modal-action="full"]')
    await page.waitForFunction(() => document.querySelector('[data-vr-capability-status]')?.textContent.includes('重新确认'))
    assert.equal(await page.evaluate(() => window.testPosts), 0)
    await page.click('[data-vr-capability-primary]')
    await page.waitForSelector('[data-modal-action="full"]', { visible: true })
    await page.click('[data-modal-action="full"]')
    await page.waitForFunction(() => window.testPosts === 1)
    await page.evaluate(() => {
      window.testJob = { id: 'fixture', key: 'demo/vision', mode: 'full', state: 'running', completed: 2, total: 6 }
      window.dispatchEvent(new Event('vision-router:capability-updated'))
    })
    await page.waitForFunction(() => {
      const progress = document.querySelector('[data-vr-capability-progress]')
      return progress && !progress.hidden && progress.max === 6 && progress.value === 2
    })
    await page.evaluate(() => document.querySelector('#vr-vision-backend-chain').remove())
    await new Promise(resolve => setTimeout(resolve, 200))
    const reads = await page.evaluate(() => window.testReads)
    await new Promise(resolve => setTimeout(resolve, 1250))
    assert.equal(await page.evaluate(() => window.testReads), reads)
  })
})


test('real Chromium: saved home model restores measured profile without starting a test; partial axes are not zero-filled', async () => {
  await withBrowserPage(async page => {
    await page.evaluate(() => {
      window.methods=[];
      window.fetch=async (_url,init)=>{
        window.methods.push(init.method);
        return {ok:true,async json(){return {ok:true,jobs:[],candidates:[{key:'demo/vision',provider:'demo',model:'vision',benchmarkable:true,measured:{scores:{general:0.9,ocr:0.85,grounding:0},measuredAxes:['general','ocr']},presentation:{background:{state:'measured'}}}]}}};
      };
      const row=document.createElement('div');row.setAttribute('data-vr-home-benchmark','1');
      for(const value of ['demo','vision']){const input=document.createElement('input');input.type='hidden';input.setAttribute('data-vr-model-selection','1');input.value=value;row.appendChild(input);}
      document.body.appendChild(row);
    });
    await page.addScriptTag({content:CAPABILITY_BENCHMARK_CLIENT});
    await page.waitForFunction(()=>document.querySelector('[data-vr-capability-primary]')?.textContent==='查看画像');
    assert.match(await page.$eval('[data-vr-capability-status]',node=>node.textContent),/擅长/);
    await page.click('[data-vr-capability-primary]');
    await page.waitForSelector('[data-vr-capability-radar]');
    assert.deepEqual(await page.evaluate(()=>({axes:document.querySelectorAll('[data-vr-radar-axis]').length,polygon:!!document.querySelector('[data-vr-radar-polygon]'),methods:[...new Set(window.methods)]})),{axes:2,polygon:false,methods:['GET']});
  });
});
