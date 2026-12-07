import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

function loadClientBundle() {
  let spec = null
  globalThis.window = {
    __ModuleLoader__: {
      load(s) {
        spec = s
      },
    },
  }
  const url = new URL('../lib/client.js', import.meta.url)
  // eslint-disable-next-line no-eval
  ;(0, eval)(readFileSync(url, 'utf8'))
  const ReactStub = {
    useState: (initial) => [initial, () => {}],
    useMemo: (fn) => fn(),
    useSyncExternalStore: () => ({ status: 'ready', writable: true, value: {}, user: {} }),
  }
  return spec.factory((name) => {
    if (name === 'react') return ReactStub
    if (name === '@deepseek-ai/dsh-client-ui-attachment') return { ImageGallery: () => null }
    throw new Error('require(' + name + ')')
  })
}

function fakeElement() {
  return {
    className: '',
    dataset: {},
    children: [],
    offsetWidth: 360,
    offsetHeight: 160,
    isConnected: true,
    style: {
      removeProperty() {},
      setProperty() {},
    },
    classList: {
      add() {},
      remove() {},
      toggle() {},
    },
    setAttribute() {},
    addEventListener() {},
    remove() {},
    append(...items) {
      this.children.push(...items)
    },
    querySelector(selector) {
      const cls = selector.match(/^\.([\w-]+)$/)
      return cls
        ? this.children.find((child) => String(child.className).split(/\s+/).includes(cls[1])) ?? null
        : null
    },
    getBoundingClientRect() {
      return { x: 100, y: 100, width: 120, height: 40, left: 100, right: 220, top: 100, bottom: 140 }
    },
    getAttribute() {
      return null
    },
    closest() {
      return null
    },
  }
}

function harness() {
  const counters = { queries: 0, rects: 0 }
  const listeners = new Map()
  const frames = []
  let mutationCallback, mutationOptions

  const target = fakeElement()
  target.getBoundingClientRect = () => {
    counters.rects += 1
    return { x: 100, y: 100, width: 120, height: 40, left: 100, right: 220, top: 100, bottom: 140 }
  }
  const gear = fakeElement()
  const panel = fakeElement()
  panel.querySelector = () => null

  const document = {
    body: { appendChild() {} },
    documentElement: {},
    activeElement: null,
    addEventListener(type, fn) {
      listeners.set('document:' + type, fn)
    },
    removeEventListener(type) {
      listeners.delete('document:' + type)
    },
    dispatchEvent() {},
    createElement() {
      return fakeElement()
    },
    querySelectorAll(selector) {
      counters.queries += 1
      if (selector.includes('conversation.input.model')) return [target]
      if (selector === 'button[aria-haspopup="dialog"]') return [gear]
      if (selector === '[role="dialog"][aria-modal="true"]') return [panel]
      return []
    },
    querySelector() {
      counters.queries += 1
      return null
    },
  }

  class FakeMutationObserver {
    constructor(callback) {
      mutationCallback = callback
    }
    observe(_target,options) { mutationOptions=options }
    disconnect() {
      mutationCallback = undefined
    }
  }

  const window = {
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: FakeMutationObserver,
    addEventListener(type, fn) {
      listeners.set('window:' + type, fn)
    },
    removeEventListener(type) {
      listeners.delete('window:' + type)
    },
    dispatchEvent() {},
    requestAnimationFrame(fn) {
      frames.push(fn)
      return frames.length
    },
    cancelAnimationFrame() {},
    setTimeout(fn) {
      frames.push(fn)
      return frames.length
    },
    clearTimeout() {},
    localStorage: {
      getItem() {
        return null
      },
      setItem() {},
      removeItem() {},
    },
  }

  return {
    counters,
    document,
    window,
    listeners,
    scroll() {
      const fn = listeners.get('document:scroll')
      if (fn) fn()
    },
    target,
    get mutationOptions(){return mutationOptions},
    mutate(records=[{type:'childList',target:document.body,addedNodes:[target],removedNodes:[]}]) {
      if (typeof mutationCallback === 'function') mutationCallback(records)
    },
    frame() {
      const work = frames.splice(0)
      for (const fn of work) fn()
    },
  }
}

function boot() {
  const h = harness()
  const bundle = loadClientBundle()
  globalThis.document = h.document
  globalThis.window = h.window
  const dispose = bundle.installVisionSettingsGuide((key) => key)
  return { h, bundle, dispose }
}

test('idle guide runtime installs zero global hot-path listeners and does zero DOM work', () => {
  const { h, dispose } = boot()
  try {
    assert.equal(h.listeners.has('document:scroll'), false)
    assert.equal(h.listeners.has('window:resize'), false)
    assert.equal(h.counters.queries, 0)
    for (let i = 0; i < 20; i += 1) {
      h.scroll()
      h.frame()
    }
    assert.equal(h.counters.queries, 0)
  } finally {
    dispose()
  }
})

test('active guide installs listeners lazily and keeps scroll-frame resolution bounded', () => {
  const { h, bundle, dispose } = boot()
  const realNow = Date.now
  Date.now = () => 0
  try {
    bundle.startVisionSettingsGuide((key) => key)
    assert.equal(h.listeners.has('document:scroll'), true)
    const afterStart = h.counters.queries
    assert.ok(afterStart > 0)
    for (let i = 0; i < 30; i += 1) {
      h.scroll()
      h.frame()
    }
    assert.equal(h.counters.queries, afterStart, 'cached active frames must not re-query DOM')
    assert.ok(h.counters.rects > 0)
  } finally {
    Date.now = realNow
    bundle.finishVisionSettingsGuide()
    dispose()
  }
})

test('structural DOM mutations invalidate cached guide target resolution immediately', () => {
  const { h, bundle, dispose } = boot()
  const realNow = Date.now
  Date.now = () => 1000
  try {
    bundle.startVisionSettingsGuide((key) => key)
    h.frame()
    const beforeMutation = h.counters.queries
    h.mutate()
    h.frame()
    assert.ok(h.counters.queries > beforeMutation, 'structural mutation must bypass the target cache')
  } finally {
    Date.now = realNow
    bundle.finishVisionSettingsGuide()
    dispose()
  }
})

test('ending a guide disposes global listeners so later scrolls stay inert', () => {
  const { h, bundle, dispose } = boot()
  try {
    bundle.startVisionSettingsGuide((key) => key)
    assert.equal(h.listeners.has('document:scroll'), true)
    bundle.finishVisionSettingsGuide()
    assert.equal(h.listeners.has('document:scroll'), false)
    const queries = h.counters.queries
    for (let i = 0; i < 10; i += 1) {
      h.scroll()
      h.frame()
    }
    assert.equal(h.counters.queries, queries)
  } finally {
    dispose()
  }
})


test('real guide observer ignores transient class, unrelated controls and its own DOM writes', () => {
  const { h, bundle, dispose } = boot()
  const realNow = Date.now
  Date.now = () => 1000
  try {
    bundle.startVisionSettingsGuide(key=>key)
    h.frame()
    assert.equal(h.mutationOptions.attributeFilter.includes('class'),false)
    const before=h.counters.queries
    const outside=fakeElement()
    const owned=fakeElement()
    owned.closest=()=>owned
    for(let i=0;i<60;i++){
      h.mutate([{type:'attributes',attributeName:'class',target:outside}])
      h.mutate([{type:'attributes',attributeName:'aria-busy',target:outside}])
      h.mutate([{type:'childList',target:owned,addedNodes:[{}],removedNodes:[]}])
      h.scroll()
      h.frame()
    }
    assert.equal(h.counters.queries,before,'no expensive resolution after irrelevant or guide-owned mutations')
    h.mutate([{type:'attributes',attributeName:'aria-pressed',target:h.target}])
    h.frame()
    assert.ok(h.counters.queries>before,'live target changes must still refresh')
  }finally{
    Date.now=realNow
    bundle.finishVisionSettingsGuide()
    dispose()
  }
})
