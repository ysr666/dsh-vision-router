import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import fc from 'fast-check'

import { readFileSync } from 'node:fs'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

function reactStub(stateValues = []) {
  let stateIndex = 0
  const updates = []
  return {
    updates,
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useMemo(factory) { return factory() },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    useState(initial) {
      const index = stateIndex++
      const value = index in stateValues ? stateValues[index] : initial
      return [value, (next) => { updates.push([index, next]) }]
    },
    useEffect() {},
    useRef(initial) { return { current: initial } },
  }
}

function walk(node, visit) {
  if (node === undefined || node === null || node === false) return
  if (Array.isArray(node)) {
    node.forEach((item) => walk(item, visit))
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  for (const child of Array.isArray(node.children) ? node.children : []) walk(child, visit)
}

function findOne(tree, predicate) {
  const matches = []
  walk(tree, (node) => { if (predicate(node)) matches.push(node) })
  assert.equal(matches.length, 1)
  return matches[0]
}

function baseSettings(overrides = {}) {
  return {
    providers: [{ provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B', fallbacks: [] }],
    freeFallback: true,
    tool: true,
    structuredVisionBootstrap: false,
    visionDepth: 'standard',
    visionDepthMaxCalls: 0,
    guidanceOverrides: [],
    localOllama: { enabled: false, baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen2.5vl', format: 'openai' },
    localLmStudio: { enabled: false, baseURL: 'http://localhost:1234/v1', model: '', format: 'openai' },
    desktopScreenshot: false,
    downscale: true,
    downscaleMaxPixels: 4000000,
    cache: true,
    cacheTtlSeconds: 3600,
    cacheMaxEntries: 200,
    timeoutMs: 120000,
    visionTaskTimeoutMs: 120000,
    visionTurnBudgetMs: 0,
    ocrTimeoutMs: 30000,
    ocrEngine: 'auto',
    freeCloudFirst: false,
    autoWrapProviders: true,
    wrappedProviders: [{ provider: 'deepseek-official', models: [] }],
    allowRemoteSettings: false,
    proxy: '',
    proxyHosts: [],
    rewriteImages: true,
    routing: false,
    reverseRouting: true,
    textProvider: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    progressiveTools: false,
    stealth: false,
    wrapperRoute: 'deepseek-vision',
    chainRoute: 'vision-chain',
    extraVisionModels: [],
    ...overrides,
  }
}

function createHarness(React, { value = baseSettings(), user = {}, base = {}, guideStep, guideService = 0, commitOutcome } = {}) {
  let captured
  let registeredComponent
  let guideStarts = 0
  let guideContinues = 0
  const finishCalls = []
  const commits = []
  const loader = { load(spec) { captured = spec; return spec } }
  const events = new Map()
  const sandbox = {
    window: { __ModuleLoader__: loader, location: { hostname: '127.0.0.1' }, addEventListener(name,fn){events.set(name,fn)}, removeEventListener(name,fn){if(events.get(name)===fn)events.delete(name)} },
    document: { documentElement: { lang: 'zh-CN' } },
    navigator: {},
    Object,
    Promise,
    Array,
    String,
    Number,
    Map,
    Set,
    WeakMap,
    Reflect,
    Proxy,
    Symbol,
    Math,
    JSON,
    Error,
    TypeError,
    URL,
    console,
    setTimeout() { return 1 },
    clearTimeout() {},
  }
  vm.runInNewContext(SETTINGS_CHUNK, sandbox)
  const direct = captured.factory()
  const helpers = {
        startVisionSettingsGuide() { guideStarts += 1 },
        continueVisionSettingsGuide() { guideContinues += 1; return true },
        readVisionGuideStep() { return guideStep },
        takeVisionGuideService() { const service=guideService; guideService=0; return service },
        finishVisionSettingsGuide(options) { finishCalls.push(options) },
        async commitSettingsPlan(_scope, items) {
          commits.push(items.map((item) => ({ key: item.key, run: item.run })))
          return commitOutcome ?? { landed: true, failed: false, landedFields: items.map((item) => item.key), failures: [] }
        },
  }
  registeredComponent = direct.createSettingsComponent(React, helpers)

  const scope = {
    subscribe() { return () => {} },
    getSnapshot() { return { status: 'ready', writable: true, value, user, base } },
    async set() {},
    async load() {},
  }

  return {
    scope,
    commits,
    registeredComponent,
    changeGuide(step,service=0){guideStep=step;guideService=service;events.get('dsh-vision-router:vision-settings-guide')?.()},
    get guideStarts() { return guideStarts },
    get guideContinues() { return guideContinues },
    get finishCalls() { return finishCalls },
  }
}

function stateValues({ cardsOpen = { general: true }, drafts = {}, saveState = { status: 'idle' } } = {}) {
  return [
    cardsOpen,
    drafts,
    undefined,
    undefined,
    undefined,
    saveState,
    { status: 'ready', groups: [], failures: [] },
    { ollama: false, lmstudio: false, developer: false },
    { status: 'ready', capabilities: {}, builtinFallback: [], anonymousRpmPerModel: 2 },
  ]
}

test('hidden invalid Advanced draft does not block a valid General save', () => {
  const React = reactStub(stateValues({
    cardsOpen: { general: true },
    drafts: { freeFallback: false, timeoutMs: 999 },
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const root = findOne(tree, (node) => node.props?.['data-vr-settings-ia'] === '1')
  const general = findOne(tree, node => node.props?.['data-vr-settings-card'] === 'general')
  const advanced = findOne(tree, node => node.props?.['data-vr-settings-card'] === 'advanced')
  const save = findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='general'), node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  const advancedSave = findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='advanced'), node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')

  assert.equal(root.props['data-vr-dirty'], '1')
  assert.equal(root.props['data-vr-invalid'], '1')
  assert.equal(save.props.disabled, false)
  assert.equal(advancedSave.props.disabled, true)
})

test('saving General commits only General-owned fields', () => {
  const React = reactStub(stateValues({
    cardsOpen: { general: true },
    drafts: { freeFallback: false, timeoutMs: 130000 },
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const general = findOne(tree, node => node.props?.['data-vr-settings-card'] === 'general')
  const advanced = findOne(tree, node => node.props?.['data-vr-settings-card'] === 'advanced')
  const save = findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='general'), node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  const advancedSave = findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='advanced'), node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')

  assert.equal(advancedSave.props.disabled, false)
  save.props.onClick()
  assert.equal(harness.commits.length, 1)
  assert.deepEqual([...harness.commits[0].map((item) => item.key)], ['freeFallback'])
})

test('Diagnostics never owns a settings save/discard footer; staged home settings remain saveable', () => {
  const React = reactStub(stateValues({
    cardsOpen: { diagnostics: true },
    drafts: { freeFallback: false },
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const footers = []
  walk(tree, (node) => {
    if (node.props?.className === 'vr-ia-card-footer') footers.push(node)
  })
  assert.equal(footers.length, 1)
  const save = findOne(tree, (node) => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  save.props.onClick()
  assert.deepEqual([...harness.commits[0].map((item) => item.key)], ['freeFallback'])
})

test('guide replay uses the exported guide API without mounting the legacy Settings section', () => {
  const React = reactStub(stateValues({ cardsOpen: {} }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const guide = findOne(tree, (node) => node.props?.className === 'vr-btn vr-ia-guide-button')

  assert.equal(guide.props.disabled, false)
  guide.props.onClick()
  assert.equal(harness.guideStarts, 1)
  assert.doesNotMatch(SETTINGS_CHUNK, /data-vr-guide-bridge/)
})

test('routing settings stage changes in the General transaction instead of performing an immediate write', () => {
  const React = reactStub(stateValues({cardsOpen:{general:true},drafts:{freeFallback:false}}))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({scope:harness.scope})
  const speed = findOne(tree, node => node.props?.className === 'vr-routing-choice' && node.props?.['data-value'] === 'speed')
  speed.props.onClick()
  assert.equal(harness.commits.length,0)
  const update=React.updates.find(([index])=>index===1)
  assert.ok(update)
  assert.equal(update[1]({freeFallback:false}).routingPreference,'speed')
  assert.equal(update[1]({freeFallback:false}).freeFallback,false)
})

test('General card renders the guide completion callout while the guide is on step 2', () => {
  const React = reactStub(stateValues({ cardsOpen: { general: true } }))
  const harness = createHarness(React, { guideStep: 'step2' })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const callout = findOne(tree, (node) => node.props?.className === 'vr-guide-callout')
  const title = findOne(tree, (node) => node.props?.className === 'vr-guide-callout-title')
  const done = findOne(tree, (node) => {
    if (node.props?.className !== 'vr-btn vr-btn-save') return false
    const children = Array.isArray(node.children) ? node.children : [node.children]
    return children.some((child) => child === '继续体验识图')
  })

  assert.match(String(title.children), /准备开始识图/)
  assert.equal(harness.finishCalls.length, 0)
  done.props.onClick()
  assert.equal(harness.guideContinues, 1)
  assert.equal(harness.finishCalls.length, 0)
  assert.ok(callout)
})

test('guide completion callout stays hidden when the guide is not on step 2', () => {
  const React = reactStub(stateValues({ cardsOpen: { general: true } }))
  const harness = createHarness(React, { guideStep: undefined })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const callouts = []
  walk(tree, (node) => { if (node.props?.className === 'vr-guide-callout') callouts.push(node) })
  assert.equal(callouts.length, 0)
})

test('saving General keeps the active guide available for optional tests', async () => {
  const React = reactStub(stateValues({
    cardsOpen: { general: true },
    drafts: { freeFallback: false },
  }))
  const harness = createHarness(React, { guideStep: 'step2' })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const save = findOne(tree, (node) => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')

  save.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(harness.commits.length, 1)
  assert.equal(harness.finishCalls.length, 0)
  assert.equal(harness.guideContinues, 0)
})

test('saving General does not touch the guide when it is not active', () => {
  const React = reactStub(stateValues({
    cardsOpen: { general: true },
    drafts: { freeFallback: false },
  }))
  const harness = createHarness(React, { guideStep: undefined })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const save = findOne(tree, (node) => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')

  save.props.onClick()
  assert.equal(harness.commits.length, 1)
  assert.equal(harness.finishCalls.length, 0)
})

test('guide replay button is disabled while any card has staged edits', () => {
  const React = reactStub(stateValues({
    cardsOpen: {},
    drafts: { freeFallback: false },
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const guide = findOne(tree, (node) => node.props?.className === 'vr-btn vr-ia-guide-button')

  assert.equal(guide.props.disabled, true)
})

function localOcrReactState(tesseractState, nativeState = { installed: false, supported: true, canUninstall: false }) {
  const state = stateValues({ cardsOpen: { local: true } })
  state.push(
    { status: 'idle' }, // connection test
    { status: 'idle' }, // update check
    { status: 'idle' }, // self-update
    { status: 'idle' }, // general action state
    { status: 'ready', value: {
      ok: true, // rendering does not require a mutation token
      tesseract: tesseractState,
      ppocrv6: nativeState,
    } }, // local OCR
    undefined, // archive selection
    false, // egress notice
  )
  return state
}
function buttonWithText(tree, text) {
  return findOne(tree, node => node.type === 'button' &&
    (node.children ?? []).some(child => child === text))
}
test('Local settings reuses a working system Tesseract without a duplicate install action', () => {
  const React = reactStub(localOcrReactState({
    installed: true, systemInstalled: true, managedInstalled: false,
    canInstall: false, canUninstall: false,
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const unnecessary = []
  walk(tree, node => { if (node.type === 'button' && node.children.some(child => child === '安装 Tesseract' || child === '卸载插件版')) unnecessary.push(node) })
  assert.equal(unnecessary.length, 0, 'available system OCR should not show disabled installation actions')
  const available = []
  walk(tree, node => {
    for (const child of node.children ?? []) if (typeof child === 'string' &&
      child.includes('系统 Tesseract（简体中文＋英文）已可使用')) available.push(child)
  })
  assert.equal(available.length, 1)
})
test('Local settings offers private Tesseract install only when no usable system installation exists', () => {
  const React = reactStub(localOcrReactState({
    installed: false, systemInstalled: false, managedInstalled: false,
    canInstall: true, canUninstall: false,
  }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  assert.equal(buttonWithText(tree, '安装 Tesseract').props.disabled, false)
  const removal = []
  walk(tree, node => { if (node.type === 'button' && node.children.some(child => child === '卸载插件版')) removal.push(node) })
  assert.equal(removal.length, 0)
  const offline = findOne(tree, node => node.type === 'details' && node.props['data-vr-ocr-offline'] === '1')
  assert.equal(offline.props.open, undefined, 'offline import is collapsed by default')
  assert.equal(buttonWithText(offline, '安装所选离线包').props.disabled, true,
    'PP-OCRv6 may only install after explicit local archive selection')
})

test('Local settings offers PP-OCRv6 removal if owner-installed files are damaged', () => {
  const React = reactStub(localOcrReactState({
    installed: false, systemInstalled: false, managedInstalled: false,
    canInstall: true, canUninstall: false,
  }, { installed: false, damaged: true, supported: true, canUninstall: true }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const ppRow = findOne(tree, node => node.props?.['data-vr-ocr-engine'] === 'ppocrv6')
  assert.equal(buttonWithText(ppRow, '卸载 PP-OCRv6').props.disabled, false)
  assert.equal(findOne(ppRow, node => node.props?.['data-vr-ocr-status'] === 'warning').type, 'p')
  const warnings = []
  walk(tree, node => {
    for (const child of node.children ?? []) if (typeof child === 'string' &&
      child.includes('检测到插件管理的安装文件损坏')) warnings.push(child)
  })
  assert.equal(warnings.length, 1)
})


test('installed PP-OCRv6 exposes removal only in the secondary disclosure', () => {
  const React = reactStub(localOcrReactState({ systemInstalled: true }, { installed: true, supported: true, canUninstall: true, onlineAvailable: true, canDownload: false }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const ppRow = findOne(tree, node => node.props?.['data-vr-ocr-engine'] === 'ppocrv6')
  const offline = findOne(ppRow, node => node.props?.['data-vr-ocr-offline'] === '1')
  assert.equal(buttonWithText(offline, '卸载 PP-OCRv6').props.disabled, false)
  assert.equal(findOne(ppRow, node => node.props?.['data-vr-ocr-status'] === 'ready').type, 'p')
  const downloads = []
  walk(ppRow, node => { if (node.type === 'button' && node.children.includes('下载并安装 PP-OCRv6')) downloads.push(node) })
  assert.equal(downloads.length, 0)
})

test('homepage shows smart routing without loading the model editor and preserves the explicit save boundary', () => {
  const React = reactStub(stateValues({ cardsOpen: {}, drafts: { routingMode: 'ordered' } }))
  const harness = createHarness(React, { value: baseSettings({ routingMode: 'auto' }) })
  const tree = harness.registeredComponent({ scope: harness.scope })
  findOne(tree, (node) => node.props?.['data-vr-home-routing'] === '1')
  let chain = 0
  walk(tree, (node) => { if (node.props?.id === 'vr-vision-backend-chain') chain += 1 })
  assert.equal(chain, 0)
  assert.equal(harness.commits.length, 0)
  const save = findOne(tree, (node) => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  save.props.onClick()
  assert.deepEqual([...harness.commits[0].map((item) => item.key)], ['routingMode'])
})

test('the guide cannot advance to chat while any card has unsaved changes', () => {
  const React = reactStub(stateValues({ cardsOpen: { general: true }, drafts: { freeFallback: false } }))
  const harness = createHarness(React, { guideStep: 'step2' })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const next = findOne(tree, (node) => node.props?.className === 'vr-btn vr-btn-save' && node.children?.includes('继续体验识图'))
  assert.equal(next.props.disabled, true)
  next.props.onClick()
  assert.equal(harness.guideContinues, 0)
})

test('homepage offers two explicit mutually exclusive vision modes and stages the existing config key', () => {
  const React = reactStub(stateValues({ cardsOpen: { strategy: true } }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const onDemand = findOne(tree, (node) => node.props?.['data-vr-vision-mode-choice'] === 'on-demand')
  const deep = findOne(tree, (node) => node.props?.['data-vr-vision-mode-choice'] === 'structured')
  assert.equal(onDemand.props.checked, true)
  assert.equal(deep.props.checked, false)
  findOne(tree, (node) => node.props?.['data-vr-mode-help'] === 'structured')
  findOne(tree, (node) => node.props?.['data-vr-mode-help'] === 'on-demand')
  deep.props.onChange()
  assert.equal(harness.commits.length, 0)
  const draftUpdate = React.updates.find(([index]) => index === 1)
  assert.equal(draftUpdate[1]({}).structuredVisionBootstrap, true)
})

test('OCR default engine is owned by Local and stays independently saveable', async () => {
  const React = reactStub(stateValues({ cardsOpen: { local: true }, drafts: { ocrEngine: 'vision' } }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const card = findOne(tree, (node) => node.props?.['data-vr-settings-card'] === 'local')
  const save = findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='local'), (node) => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  assert.equal(save.props.disabled, false)
  save.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual([...harness.commits[0].map(item => item.key)], ['ocrEngine'])
})


test('home lists saved DSH and local models without mounting the catalog editor', () => {
  const React=reactStub(stateValues({cardsOpen:{strategy:true}}));
  const harness=createHarness(React,{value:baseSettings({providers:[{provider:'demo',model:'vision-a',fallbacks:[]}],localOllama:{enabled:true,model:'vision-local'}})});
  const tree=harness.registeredComponent({scope:harness.scope});
  const list=findOne(tree,node=>node.props?.['data-vr-home-model-list']==='1');
  assert.match(JSON.stringify(list),/vision-a/);assert.match(JSON.stringify(list),/vision-local/);
  assert.doesNotMatch(JSON.stringify(tree),/vr-vision-backend-chain/);
  assert.equal(harness.commits.length,0);
})

test('home local model connection uses the same explicit save transaction', async()=>{
  const React=reactStub(stateValues({cardsOpen:{general:true,localModels:true},drafts:{localOllama:{enabled:true,model:'vision-local',baseURL:'http://127.0.0.1:11434/v1'}}}));
  const harness=createHarness(React);const tree=harness.registeredComponent({scope:harness.scope});
  findOne(tree,node=>node.props?.['data-vr-local-model-editor']==='1');
  const card=findOne(tree,node=>node.props?.['data-vr-settings-card']==='general');
  const save=findOne(findOne(tree,node=>node.props?.['data-vr-save-page']==='general'),node=>node.props?.className==='vr-btn vr-btn-save vr-ia-save');
  save.props.onClick();await new Promise(resolve=>setTimeout(resolve,0));assert.deepEqual([...harness.commits[0].map(item=>item.key)],['localOllama']);
})

test('editing the local Ollama model in Settings preserves its profile warmup opt-out', async () => {
  const cardsOpen = { general: true, localModels: true, localKey: 'localOllama' }
  const value = baseSettings({ localOllama: { enabled: true, autoWarmup: false, model: 'before' } })
  const react = reactStub(stateValues({ cardsOpen }))
  const first = createHarness(react, { value })
  const input = findOne(first.registeredComponent({ scope: first.scope }), (node) => node.props?.id === 'vr-local-model-localOllama')
  input.props.onChange({ target: { value: 'after' } })
  const drafts = react.updates.find(([index]) => index === 1)[1]({})
  const second = createHarness(reactStub(stateValues({ cardsOpen, drafts })), { value })
  const tree = second.registeredComponent({ scope: second.scope })
  findOne(tree, (node) => node.props?.['data-vr-local-editor-save'] === '1').props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(second.commits[0][0].run.value.autoWarmup, false)
  assert.equal(second.commits[0][0].run.value.model, 'after')
})

test('Ollama advanced warmup switch defaults on, stages and saves false, reads back and remains Ollama-only', async () => {
  const cardsOpen = { general: true, localModels: true, localKey: 'localOllama' }
  const value = baseSettings({ localOllama: { enabled: true, model: 'before' } })
  const openState = (input = {}) => {
    const states = stateValues({ cardsOpen, ...input })
    states[7] = { ollama: true, lmstudio: true, developer: false }
    return states
  }
  const firstReact = reactStub(openState())
  const first = createHarness(firstReact, { value })
  const firstTree = first.registeredComponent({ scope: first.scope })
  const control = findOne(firstTree, node => node.props?.id === 'vr-ollama-auto-warmup')
  assert.equal(control.props.checked, true)
  control.props.onChange({ target: { checked: false } })
  assert.equal(first.commits.length, 0, 'the switch stages the existing connection draft, not an immediate write')
  const drafts = firstReact.updates.find(([index]) => index === 1)[1]({})
  assert.equal(drafts.localOllama.autoWarmup, false)
  const second = createHarness(reactStub(openState({ drafts })), { value })
  const secondTree = second.registeredComponent({ scope: second.scope })
  assert.equal(findOne(secondTree, node => node.props?.id === 'vr-ollama-auto-warmup').props.checked, false)
  findOne(secondTree, node => node.props?.['data-vr-local-editor-save'] === '1').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([...second.commits[0].map(item => item.key)], ['localOllama'])
  assert.equal(second.commits[0][0].run.value.autoWarmup, false)
  assert.equal(second.commits[0][0].run.value.model, 'before')
  const savedValue = { ...value, localOllama: JSON.parse(JSON.stringify(second.commits[0][0].run.value)) }
  const readback = createHarness(reactStub(openState()), { value: savedValue })
  assert.equal(findOne(readback.registeredComponent({ scope: readback.scope }), node => node.props?.id === 'vr-ollama-auto-warmup').props.checked, false)
  const lm = createHarness(reactStub(openState({ cardsOpen: { general: true, localModels: true, localKey: 'localLmStudio' } })))
  const lmTree = lm.registeredComponent({ scope: lm.scope })
  const warmupControls = []
  walk(lmTree, node => { if (node.props?.id === 'vr-ollama-auto-warmup') warmupControls.push(node) })
  assert.equal(warmupControls.length, 0)
})

test('first-page add model opens explicit DSH or local source without writing configuration', () => {
  const React=reactStub(stateValues({cardsOpen:{}}));const harness=createHarness(React);const tree=harness.registeredComponent({scope:harness.scope});
  findOne(tree,node=>node.props?.['data-vr-home-add-model']==='1');
  const add=findOne(tree,node=>node.props?.['data-vr-home-add-dsh']==='1');add.props.onClick();
  assert.equal(harness.commits.length,0);
  assert.ok(React.updates.some(([index,fn])=>index===0&&fn({}).picker===true));
  assert.equal(React.updates.some(([index])=>index===2),false);
})


test('smart selection is visible and enabled without measurements; explicit ordered stays off', () => {
  for (const [mode, expected] of [[undefined, true], ['ordered', false]]) {
    const React = reactStub(stateValues({cardsOpen:{}}));
    const harness = createHarness(React,{value:baseSettings({routingMode:mode})});
    const tree = harness.registeredComponent({scope:harness.scope});
    const row=findOne(tree,node=>node.props?.['data-vr-home-routing']==='1');
    const toggle=findOne(row,node=>node.props?.type==='checkbox');
    assert.equal(toggle.props.checked,expected);
    assert.equal(harness.commits.length,0);
  }
})


test('vision mode remains on the home page and configured models precede smart routing', () => {
  const React=reactStub(stateValues({cardsOpen:{}}));
  const harness=createHarness(React);
  const tree=harness.registeredComponent({scope:harness.scope});
  const order=[];
  walk(tree,node=>{
    if(node.props?.['data-vr-settings-card'])order.push(node.props['data-vr-settings-card']);
    if(node.props?.['data-vr-home-routing'])order.push('routing');
    if(node.props?.['data-vr-home-model-list'])order.push('models');
  });
  assert.equal(order[0],'strategy');
  assert.ok(order.indexOf('models')<order.indexOf('routing'));
  findOne(tree,node=>node.props?.['data-vr-vision-mode-choice']==='structured');
  assert.equal(harness.commits.length,0);
})


test('model management targets the correct DSH row; local edit selects its own connection',()=>{
 const React=reactStub(stateValues({cardsOpen:{}}));
 const harness=createHarness(React,{value:baseSettings({providers:[{provider:'demo',model:'a',fallbacks:[]},{provider:'demo',model:'b',fallbacks:[]}],localOllama:{enabled:true,model:'local-a'}})});
 const tree=harness.registeredComponent({scope:harness.scope});
 const menus=[];walk(tree,n=>{if(n.props?.className==='vr-ia-model-edit vr-ia-model-menu')menus.push(n)});
 assert.equal(menus.length,2);
 findOne(menus[1],n=>n.props?.['data-vr-model-action']==='replace').props.onClick({currentTarget:{closest:()=>null}});
 assert.ok(React.updates.some(([index,fn])=>index===0&&typeof fn==='function'&&fn({}).picker===true&&fn({}).pickerIndex===1));
 findOne(tree,n=>n.props?.className==='vr-btn vr-ia-model-edit').props.onClick();
 assert.ok(React.updates.some(([index,fn])=>index===0&&typeof fn==='function'&&fn({}).localKey==='localOllama'));
 assert.equal(harness.commits.length,0);
});

test('catalog selection is explicit and stages only after confirmation',()=>{
 const state=stateValues({cardsOpen:{general:true,picker:true,pickerIndex:0}});
 state[6]={status:'ready',groups:[{id:'demo',name:'Demo',models:[{id:'qwen-vision'},{id:'other'}]},{id:'second',name:'Second',models:[{id:'qwen-vision'}]}],failures:[]};
 state[15]='demo qwen';
 const React=reactStub(state);const harness=createHarness(React,{value:baseSettings({providers:[{provider:'demo',model:'old',fallbacks:[]}]})});
 const tree=harness.registeredComponent({scope:harness.scope});
 const result=findOne(tree,n=>n.props?.['data-vr-model-search-result']==='1');
 assert.equal(findOne(tree,n=>n.props?.['data-vr-picker-save']==='1').props.disabled,true);
 result.props.onClick();
 const pick=React.updates.find(([index,value])=>index===16&&value?.model==='qwen-vision');
 assert.equal(pick[1].provider,'demo');
 assert.equal(React.updates.some(([index])=>index===2),false);
 assert.equal(harness.commits.length,0);
 state[16]=pick[1];
 const nextReact=reactStub(state), nextHarness=createHarness(nextReact,{value:baseSettings({providers:[{provider:'demo',model:'old',fallbacks:[]}]})});
 const next=nextHarness.registeredComponent({scope:nextHarness.scope});
 assert.equal(findOne(next,n=>n.props?.['data-vr-model-search-result']==='1').props['aria-pressed'],true);
 findOne(next,n=>n.props?.['data-vr-picker-stage']==='1').props.onClick();
 const change=nextReact.updates.find(([index,value])=>index===2&&Array.isArray(value));
 assert.equal(change[1][0].provider,'demo');assert.equal(change[1][0].model,'qwen-vision');
 assert.equal(nextHarness.commits.length,0);
});


test('picker cancellation leaves chain and configuration untouched',()=>{
 const state=stateValues({cardsOpen:{picker:true}});const React=reactStub(state);const harness=createHarness(React);const tree=harness.registeredComponent({scope:harness.scope});
 const cancel=findOne(tree,n=>n.props?.['data-vr-picker-cancel']==='1');cancel.props.onClick();assert.equal(harness.commits.length,0);assert.equal(React.updates.some(([index])=>index===2),false);assert.ok(React.updates.some(([index,fn])=>index===0&&fn({picker:true}).picker===false));
});
test('picker disables duplicates and appends without replacing existing order after staging',()=>{
 const state=stateValues({cardsOpen:{picker:true}});
 state[6]={status:'ready',groups:[{id:'demo',name:'Demo',models:[{id:'old'},{id:'new'}]}],failures:[]};
 const value=baseSettings({providers:[{provider:'demo',model:'old',fallbacks:[]}]});
 const React=reactStub(state);const harness=createHarness(React,{value});
 const tree=harness.registeredComponent({scope:harness.scope});
 const entries=[];walk(tree,n=>{if(n.props?.['data-vr-model-search-result'])entries.push(n)});
 assert.equal(entries.length,2);assert.equal(entries[0].props.disabled,true);
 entries[0].props.onClick();assert.equal(React.updates.some(([index])=>index===16),false);
 entries[1].props.onClick();state[16]=React.updates.find(([index,value])=>index===16&&value?.model==='new')[1];
 const nextReact=reactStub(state),nextHarness=createHarness(nextReact,{value});
 findOne(nextHarness.registeredComponent({scope:nextHarness.scope}),n=>n.props?.['data-vr-picker-stage']==='1').props.onClick();
 const update=nextReact.updates.find(([index,value])=>index===2&&Array.isArray(value));
 assert.deepEqual(Array.from(update[1],r=>r.model),['old','new']);assert.equal(nextHarness.commits.length,0);
});

test('mounted Settings consumes each guide handoff once and switches service without saving', () => {
  const React = reactStub()
  let effect
  React.useEffect = (fn) => { if(String(fn).includes('takeVisionGuideService')) effect=fn }
  const harness = createHarness(React)
  harness.registeredComponent({scope:harness.scope})
  assert.equal(typeof effect,'function')
  const dispose=effect()
  assert.equal(React.updates.length,0)
  harness.changeGuide('step2',1)
  let state=React.updates.at(-1)[1]({})
  assert.equal(state.general,true)
  assert.equal(state.picker,true)
  assert.equal(state.localModels,false)
  const count=React.updates.length
  harness.changeGuide('step2')
  assert.equal(React.updates.length,count,'same step must not reopen a dismissed editor')
  harness.changeGuide(undefined)
  harness.changeGuide('step2',2)
  state=React.updates.at(-1)[1](state)
  assert.equal(state.picker,false)
  assert.equal(state.localModels,true)
  assert.equal(harness.commits.length,0)
  dispose()
  const disposed=React.updates.length
  harness.changeGuide(undefined)
  assert.equal(React.updates.length,disposed)
})


test('home presents all three source types in one model list with persistent privacy disclosure',()=>{
 const React=reactStub(stateValues({cardsOpen:{}}));
 const harness=createHarness(React,{value:baseSettings({providers:[{provider:'demo',model:'vision-a',fallbacks:[]}],localOllama:{enabled:true,model:'vision-local'}})});
 const tree=harness.registeredComponent({scope:harness.scope});
 const list=findOne(tree,n=>n.props?.['data-vr-home-model-list']==='1');
 const sources=[];walk(list,n=>{if(n.props?.['data-vr-model-source'])sources.push(n.props['data-vr-model-source']);});
 assert.deepEqual(sources,['dsh','local','free']);
 findOne(tree,n=>n.props?.['data-vr-egress-notice']==='visible');
 assert.equal(harness.commits.length,0);
});


test('approved model table exposes source, capability and action columns with independent privacy section',()=>{
 const React=reactStub(stateValues({cardsOpen:{}}));
 const harness=createHarness(React,{value:baseSettings({providers:[{provider:'demo',model:'vision-a',fallbacks:[]}]})});
 const tree=harness.registeredComponent({scope:harness.scope});
 const table=findOne(tree,n=>n.props?.['data-vr-model-table']==='1');
 findOne(table,n=>n.props?.className==='vr-ia-table-head');
 findOne(table,n=>n.props?.className==='vr-ia-model-origin'&&n.children?.includes('demo'));
 findOne(tree,n=>n.props?.['data-vr-home-privacy']==='1');
 const general=findOne(tree,n=>n.props?.['data-vr-settings-card']==='general');
 const toolbar=findOne(general,n=>n.props?.className==='vr-ia-section-toolbar');
 findOne(toolbar,n=>n.props?.['data-vr-home-add-model']==='1');
 assert.equal(harness.commits.length,0);
});


test('privacy flow uses saved policy even when the switch has an opposite unsaved draft',()=>{
  for(const [saved,draft,expected] of [[false,true,'cloud-allowed'],[true,false,'local-only'],[true,true,'local-only'],[false,false,'cloud-allowed']]){
    const React=reactStub(stateValues({cardsOpen:{},drafts:{localOnlyVision:draft}}))
    const harness=createHarness(React,{value:baseSettings({localOnlyVision:saved})})
    const tree=harness.registeredComponent({scope:harness.scope})
    const flow=findOne(tree,n=>n.props?.['data-vr-egress-policy']===expected)
    const pending=[];walk(flow,n=>{if(n.props?.['data-vr-egress-pending'])pending.push(n)})
    assert.equal(pending.length,saved===draft?0:1)
    const free=findOne(tree,n=>n.props?.['data-vr-model-source']==='free')
    const source=findOne(free,n=>n.props?.className==='vr-ia-model-origin')
    assert.match(source.props.title,/^OVHcloud · 云端；.*发送图片/)
    assert.equal(harness.commits.length,0)
  }
})

function checkNumericDraft(key, raw) {
  const limits = {
    timeoutMs: [1000, 600000, 1],
    visionTaskTimeoutMs: [1000, 180000, 1000],
    ocrTimeoutMs: [1000, 120000, 1],
    visionTurnBudgetMs: [0, 600000, 1000],
  }
  const [min, max, step] = limits[key]
  const valid = Number.isInteger(raw) && raw >= min && raw <= max &&
    (raw - min) % step === 0 && (key !== 'visionTurnBudgetMs' || raw === 0 || raw >= 10000)
  const saved = baseSettings({ [key]: raw === 120000 ? 18000 : 120000 })
  const React = reactStub(stateValues({ cardsOpen: { advanced: true }, drafts: { [key]: raw } }))
  const harness = createHarness(React, { value: saved })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const root = findOne(tree, node => node.props?.['data-vr-settings-ia'] === '1')
  const save = findOne(tree, node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save')
  assert.equal(root.props['data-vr-invalid'], valid ? '0' : '1')
  assert.equal(save.props.disabled, !valid)
  save.props.onClick()
  assert.equal(harness.commits.length, valid ? 1 : 0)
  if (valid) {
    assert.equal(harness.commits[0].length, 1)
    assert.equal(harness.commits[0][0].key, key)
    assert.equal(harness.commits[0][0].run.value, raw)
  }
}

test('property #307: native numeric drafts cannot bypass bounds, steps or the custom turn minimum', () => {
  fc.assert(fc.property(
    fc.constantFrom('timeoutMs', 'visionTaskTimeoutMs', 'ocrTimeoutMs', 'visionTurnBudgetMs'),
    fc.oneof(fc.integer({ min: -10000, max: 610000 }), fc.integer({ min: -1, max: 601 }).map(n => n * 1000),
      fc.constantFrom(0, 999, 1000, 9000, 10000, 120500, 180000, 181000, 600000, 600001, 1200.5)),
    checkNumericDraft,
  ), { numRuns: 250, seed: 3071 })
})

test('issue 307: native diagnostics show active timeout and override source, not staged values', () => {
  const React = reactStub(stateValues({ cardsOpen: { diagnostics: true }, drafts: { visionTaskTimeoutMs: 180000 } }))
  const harness = createHarness(React, {
    value: baseSettings({ visionTaskTimeoutMs: 120000, visionTurnBudgetMs: 180000 }),
    user: { visionTurnBudgetMs: 180000 },
  })
  const tree = harness.registeredComponent({ scope: harness.scope })
  const report = findOne(tree, node => node.type === 'textarea' && node.props?.['aria-label'] === '诊断报告')
  assert.match(report.props.value, /单次识图任务超时: 120 秒 · 默认/)
  assert.match(report.props.value, /首次识图后的整轮时间上限: 180 秒 · 用户设置/)
  const notice = findOne(tree, node => node.props?.role === 'status' && node.children?.includes('以下为已生效设置；未保存的修改不计入诊断。'))
  assert.ok(notice)
})

test('issue 307: rejected Host save retains draft and reports actual failure', async () => {
  const React = reactStub(stateValues({ cardsOpen: { advanced: true }, drafts: { visionTaskTimeoutMs: 180000 } }))
  const harness = createHarness(React, {
    commitOutcome: { landed: false, failed: true, landedFields: [], failures: [{ key: 'visionTaskTimeoutMs' }] },
  })
  const tree = harness.registeredComponent({ scope: harness.scope })
  findOne(tree, node => node.props?.className === 'vr-btn vr-btn-save vr-ia-save').props.onClick()
  for (let i = 0; i < 12; i++) await Promise.resolve()
  assert.equal(harness.commits.length, 1)
  const failure = React.updates.find(([index, state]) => index === 5 && state?.status === 'error')
  assert.ok(failure)
  assert.match(failure[1].error, /Host 未接受或未持久化/)
})

test('DSH picker excludes synthetic manual entries and delegates to the native Models navigation without writes',()=>{
  const sentinel='__vision_router_manual_model__'
  const state=stateValues({cardsOpen:{picker:true}})
  state[6]={status:'ready',groups:[{id:'demo',name:'Demo',models:[{id:sentinel},{id:'real'}]}],failures:[]}
  const React=reactStub(state),harness=createHarness(React)
  const tree=harness.registeredComponent({scope:harness.scope})
  const entries=[];walk(tree,n=>{if(n.props?.['data-vr-picker-model'])entries.push(n.props['data-vr-picker-model'])})
  assert.deepEqual(entries,['real'])
  const action=findOne(tree,n=>n.props?.['data-vr-picker-host-models']==='1')
  let clicked=0,closed=0
  const nav={textContent:'模型',disabled:false,getClientRects:()=>[{}],click(){clicked++}}
  const dialog={open:true,close(){closed++;this.open=false},parentElement:{closest:()=>({querySelectorAll:()=>[nav]})}}
  action.props.onClick({currentTarget:{closest:()=>dialog}})
  assert.equal(clicked,1);assert.equal(closed,1);assert.equal(harness.commits.length,0)
  assert.equal(React.updates.some(([index])=>index===2),false)
  const absent=reactStub(state),fallback=createHarness(absent)
  findOne(fallback.registeredComponent({scope:fallback.scope}),n=>n.props?.['data-vr-picker-host-models']==='1').props.onClick({currentTarget:{closest:()=>null}})
  assert.equal(absent.updates.some(([index,value])=>index===17&&value===true),true)
  assert.equal(fallback.commits.length,0)
  const dirty=reactStub(stateValues({cardsOpen:{picker:true},drafts:{freeFallback:false}})),d=createHarness(dirty)
  assert.equal(findOne(d.registeredComponent({scope:d.scope}),n=>n.props?.['data-vr-picker-host-models']==='1').props.disabled,true)
})

test('free vision retains effective status until Save and identifies the pending change',()=>{
  for(const [saved,draft,localOnly,expected] of [[true,false,false,'未验证'],[false,true,false,'已关闭'],[true,false,true,'已暂停'],[true,true,false,'未验证']]){
    const React=reactStub(stateValues({cardsOpen:{},drafts:{freeFallback:draft}}));
    const harness=createHarness(React,{value:baseSettings({freeFallback:saved,localOnlyVision:localOnly})});
    const tree=harness.registeredComponent({scope:harness.scope});
    const free=findOne(tree,n=>n.props?.['data-vr-model-source']==='free');
    const state=findOne(free,n=>n.props?.className==='vr-ia-free-status');
    const toggle=findOne(free,n=>n.props?.role==='switch');
    assert.equal(state.children[0],expected);
    assert.equal(state.props['data-vr-free-pending'],saved!==draft?'1':undefined);
    assert.equal(toggle.props.checked,draft);
    assert.equal(harness.commits.length,0);
  }
});

test('supplementary model options precede independent privacy controls',()=>{
  const React=reactStub(stateValues({cardsOpen:{}}));
  const harness=createHarness(React);
  const tree=harness.registeredComponent({scope:harness.scope});
  const order=[];
  walk(tree,n=>{
    if(n.props?.['data-vr-home-model-list'])order.push('models');
    if(n.props?.['data-vr-routing-settings-panel'])order.push('routing');
    if(n.props?.className==='vr-ia-plugin-card-header vr-model-extra-disclosure vr-settings-disclosure')order.push('options');
    if(n.props?.['data-vr-home-privacy'])order.push('privacy');
  });
  assert.deepEqual(order,['models','routing','options','privacy']);
  assert.equal(harness.commits.length,0);
});


test('property: scope and text fallback datalist preserve the ordered first 60 matches and exclude manual sentinel',()=>{
  const match=SETTINGS_CHUNK.match(/  function boundedModelIdMatches\(models,current\)\{[\s\S]*?\n  \}/)
  assert.ok(match)
  const select=vm.runInNewContext('('+match[0].trim()+')',{arr:value=>Array.isArray(value)?value:[]})
  const sentinel='__vision_router_manual_model__'
  const model=fc.oneof(fc.constant(null),fc.constant(undefined),fc.record({
    id:fc.constantFrom('alpha','BETA','Beta','model-1',sentinel,'',undefined,1),
    name:fc.constantFrom('alpha','Beta','different','',undefined)
  }))
  fc.assert(fc.property(fc.array(model,{maxLength:250}),fc.constantFrom('','a','BETA','model','different','never','1',undefined),(models,current)=>{
    const needle=String(current||'').toLowerCase()
    const expected=models.filter(m=>m&&m.id&&m.id!==sentinel)
      .filter(m=>!needle||String(m.id).toLowerCase().includes(needle)||String(m.name||'').toLowerCase().includes(needle)).slice(0,60)
    const actual=select(models,current)
    assert.equal(actual.length,expected.length)
    for(let i=0;i<expected.length;i++)assert.equal(actual[i],expected[i])
  }),{numRuns:400,seed:9631})
  const large=Array.from({length:10000},(_,i)=>({id:'model-'+i}))
  // The suffix must not be read once the full visible prefix is collected.
  Object.defineProperty(large,60,{get(){throw Error('irrelevant suffix read')}})
  assert.equal(select(large,'').length,60)
})


test('dirty strategy and model settings share one save dock without changing save ownership', () => {
  const React = reactStub(stateValues({ cardsOpen: { general: true }, drafts: { structuredVisionBootstrap: true, freeFallback: false } }))
  const harness = createHarness(React)
  const tree = harness.registeredComponent({ scope: harness.scope })
  const dock = findOne(tree, node => node.props?.['data-vr-settings-save-dock'] === '1')
  const footers=[]
  walk(dock,node=>{if(node.props?.['data-vr-save-page'])footers.push(node.props['data-vr-save-page'])})
  assert.deepEqual(footers.sort(),['general','strategy'])
  for(const id of footers){
    const card = findOne(tree,node=>node.props?.['data-vr-settings-card']===id)
    let nested=0;walk(card,node=>{if(node.props?.['data-vr-save-page'])nested++})
    assert.equal(nested,0)
  }
  const strategy = findOne(dock,node=>node.props?.['data-vr-save-page']==='strategy')
  findOne(strategy,node=>node.props?.className==='vr-btn vr-btn-save vr-ia-save').props.onClick()
  assert.deepEqual([...harness.commits[0].map(item=>item.key)],['structuredVisionBootstrap'])
})
