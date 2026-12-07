import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { hardenVisionClientSource } from '../lib/vision-toggle-root-hardening.js'
import { installDesktopVisionToggleAudit, installDesktopModelSelectionTrace } from '../scripts/dsh-desktop-toggle-stability.mjs'
import {
  CLIENT_PRESENTATION_PRELUDE,
  resolveVisionModePair,
} from '../lib/client-presentation-boundary.js'

const groups = [
  {
    id: 'opencode-go',
    name: 'OpenCode Go',
    models: [
      { id: 'qwen3.6-plus', name: 'Qwen 3.6 Plus' },
      { id: 'minimax-m2.7', name: 'MiniMax M2.7' },
    ],
  },
  {
    id: 'opencode-go-vision',
    name: 'OpenCode Go + 自动识图',
    models: [
      { id: 'qwen3.6-plus', name: 'Qwen 3.6 Plus' },
      { id: 'minimax-m2.7', name: 'MiniMax M2.7' },
    ],
  },
]

const deepseekGroups = (wrapperRoute = 'deepseek-vision') => [
  {
    id: 'deepseek-official',
    name: 'DeepSeek',
    models: [
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
      { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    ],
  },
  {
    id: wrapperRoute,
    name: 'DeepSeek + 自动识图',
    models: [
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
      { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    ],
  },
]

function translate(key, params) {
  const copy = {
    label: '识图',
    enable: '开启识图模式',
    disable: '关闭识图模式',
    unavailable: '不可用',
    loading: '加载中',
    switching: '切换中',
    failed: '模型操作失败：{message}',
    failedUnknown: '未知错误',
  }
  const template = copy[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
}

function createHookReact(runEffects = false, onExternalStore) {
  const effects = []
  const scheduled = []
  let effectCursor = 0
  const states = []
  const refs = []
  let cursor = 0
  return {
    Fragment: Symbol('Fragment'),
    begin() { cursor = 0; effectCursor = 0 },
    flushEffects() { for (const run of scheduled.splice(0)) run() },
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useState(initial) {
      const at = cursor++
      if (!(at in states)) states[at] = initial
      return [states[at], (next) => {
        states[at] = typeof next === 'function' ? next(states[at]) : next
      }]
    },
    useRef(initial) {
      const at = cursor++
      if (!(at in refs)) refs[at] = { current: initial }
      return refs[at]
    },
    useEffect(run, deps) {
      if (!runEffects) return
      const at = effectCursor++
      const previous = effects[at]
      if (previous && deps?.length === previous.deps?.length && deps.every((v, i) => Object.is(v, previous.deps[i]))) return
      scheduled.push(() => { previous?.cleanup?.(); effects[at] = { deps, cleanup: run() } })
    },
    useSyncExternalStore(subscribe, getSnapshot) { onExternalStore?.(subscribe, getSnapshot); return getSnapshot() },
  }
}

function firstChildOfType(node, type) {
  if (!node) return undefined
  if (node.type === type) return node
  if (!Array.isArray(node.children)) return undefined
  return node.children.find((child) => child && child.type === type)
}

function buttonOf(rendered) {
  return firstChildOfType(rendered, 'button')
}

function createBrowserHarness({
  modelGroups = groups,
  current = { provider: 'opencode-go', model: 'qwen3.6-plus', reasoningEffort: 'high' },
  wrapperRoute = 'deepseek-vision',
  rejectSelection = false,
  returnSelectionFailure = false,
  returnSelectionFailureAt = null,
  staleProjectionAt = null,
  deferSelection = false,
  deferSelectionAt = null,
  deferCompletion = false,
  nativeApi,
  rootHardening,
  onExternalStore,
} = {}) {
  let registered
  const loader = {
    load(spec) {
      registered = spec
      return spec
    },
  }
  const window = { __ModuleLoader__: loader, ...(rootHardening ? { __dshVisionRouterRootHardening: rootHardening } : {}) }
  vm.runInNewContext(rootHardening ? hardenVisionClientSource(CLIENT_PRESENTATION_PRELUDE) : CLIENT_PRESENTATION_PRELUDE, {
    window,
    Object,
    Promise,
    Array,
    String,
    Map,
    Set,
    WeakMap,
    Proxy,
    Reflect,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  })

  const selections = []
  let releaseSelection
  let releaseInjectedSelection
  let releaseCompletion
  const selectionGate = deferSelection
    ? new Promise((resolve) => { releaseSelection = resolve })
    : undefined
  const completionGate = deferCompletion
    ? new Promise((resolve) => { releaseCompletion = resolve })
    : undefined
  let snapshot = {
    current,
    groups: modelGroups,
    status: 'ready',
    error: null,
  }
  let settingsSnapshot = {
    status: 'ready',
    value: { wrapperRoute },
  }
  const store = {
    subscribe() { return () => {} },
    getSnapshot() { return snapshot },
  }
  const directory = {
    store,
    async select(selection) {
      selections.push(selection)
      if (rejectSelection || returnSelectionFailure || selections.length === returnSelectionFailureAt) {
        const failure = rejectSelection || returnSelectionFailure
          || 'session/writer-held: Another writer temporarily owns this session.'
        const message = typeof failure === 'string'
          ? failure
          : 'model-unavailable: Model "qwen3.6-plus" does not accept image input, but this session already contains images; select an image-capable model.'
        snapshot = { ...snapshot, status: 'error', error: message }
        if (rejectSelection) throw new Error(`session.selectModel failed: ${message}`)
        const separator = message.indexOf(': ')
        return {
          ok: false,
          error: {
            code: separator === -1 ? 'model-unavailable' : message.slice(0, separator),
            message: separator === -1 ? message : message.slice(separator + 2),
          },
        }
      }
      if (selectionGate || selections.length === deferSelectionAt) {
        snapshot = { ...snapshot, status: 'selecting', pending: selection, error: null }
        if (selectionGate) await selectionGate
        else await new Promise((resolve) => { releaseInjectedSelection = resolve })
      }
      // A successful Host RPC may settle before its projected model selection
      // reaches the client. The visible mode must not anticipate the projection.
      if (selections.length === staleProjectionAt) {
        snapshot = { ...snapshot, status: 'ready', pending: null, error: null }
        return { ok: true, value: undefined }
      }
      snapshot = { ...snapshot, current: selection, status: 'ready', pending: null, error: null }
      // Reproduce Desktop's real race: the directory advertises ready
      // before the selection request's promise has resolved.
      if (completionGate) await completionGate
      return { ok: true, value: undefined }
    },
  }

  const React = createHookReact(!!nativeApi, onExternalStore)
  function NativeToast() {}
  function WarningIcon() {}
  const primitives = { Toast: NativeToast, IconWarningOutline16: WarningIcon }

  loader.load({
    id: 'dsh-vision-router',
    factory(require) {
      require('@deepseek-ai/dsh-client-ui-attachment')
      return {
        apply(ctx) {
          ctx.locale.register('vision-router', {
            zh: {
              quickStartTitle: '旧标题',
              quickStartBody: '旧快速开始',
              onboardingStep1Title: '旧步骤标题',
              onboardingStep1Body: '旧引导',
              guideStep1Title: '旧高亮标题',
              guideStep1Body: '旧步骤',
            },
            en: {
              quickStartTitle: 'old title',
              quickStartBody: 'old quick start',
              onboardingStep1Title: 'old step title',
              onboardingStep1Body: 'old onboarding',
              guideStep1Title: 'old guide title',
              guideStep1Body: 'old guide',
            },
          })
        },
      }
    },
  })
  const plugin = registered.factory((id) => {
    if (id === 'react') return React
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    throw new Error(`unexpected host value request: ${id}`)
  })

  let dependencyInjection
  const localeRegistrations = []
  const settingsScope = {
    subscribe() { return () => {} },
    getSnapshot() { return settingsSnapshot },
  }
  const ctx = {
    locale: {
      register(namespace, dictionaries) {
        localeRegistrations.push({ namespace, dictionaries })
        return () => {}
      },
    },
    settingsScope: {
      bind(spec) {
        assert.equal(spec.namespace, 'vision-router')
        return settingsScope
      },
    },
    effect(run) { return run() },
    inject(dependencies, callback) { dependencyInjection = { dependencies, callback } },
  }
  plugin.apply(ctx)

  let slotName
  let registration
  let Component
  const scope = {
    modelDirectories: { directoryFor() { return directory } },
    sessions: { subagentAddress() { return undefined } },
    effect(run) { return run() },
    slots: {
      inject(name, entries) {
        slotName = name
        Array.from(entries())
        return () => {}
      },
      register(options, component) {
        registration = options
        Component = component
        return () => {}
      },
    },
  }
  let resetNative
  if (nativeApi) {
    const remote = { async $mount(contribution) {
      assert.equal(contribution.descriptors.length, 2)
      return async () => {}
    }, dvrNativeVision: nativeApi }
    scope.remote = remote
    scope.get = name => name === 'remote' ? remote : name === 'typert' ? {} : undefined
    scope.inject = (_deps, callback) => callback(scope)
    scope.on = (name, callback) => { if (name === 'connection/reset') resetNative = callback; return () => {} }
  }
  dependencyInjection.callback(scope)
  const props = registration.inject('session-1')

  return {
    React,
    primitives,
    dependencyInjection,
    selections,
    store,
    directory,
    props,
    Component,
    registration,
    slotName,
    localeRegistrations,
    setSnapshot(next) { snapshot = next },
    getSnapshot() { return snapshot },
    resolveSelection() {
      if (releaseSelection) releaseSelection()
      if (releaseInjectedSelection) releaseInjectedSelection()
    },
    resolveCompletion() { if (releaseCompletion) releaseCompletion() },
    setSettings(next) { settingsSnapshot = next },
    resetNative() { resetNative?.() },
    render(extra = {}) {
      React.begin()
      const rendered = Component({ ...props, session: {}, t: translate, ...extra })
      React.flushEffects()
      return rendered
    },
  }
}

test('issue #284 maps a normal selection to the matching generated vision twin', () => {
  assert.deepEqual(resolveVisionModePair(groups, {
    provider: 'opencode-go',
    model: 'qwen3.6-plus',
    reasoningEffort: 'high',
  }), {
    mode: 'off',
    target: {
      provider: 'opencode-go-vision',
      model: 'qwen3.6-plus',
      reasoningEffort: 'high',
    },
  })
})

test('issue #284 maps a generated vision twin back to its source route', () => {
  assert.deepEqual(resolveVisionModePair(groups, {
    provider: 'opencode-go-vision',
    model: 'minimax-m2.7',
  }), {
    mode: 'on',
    target: { provider: 'opencode-go', model: 'minimax-m2.7' },
  })
})

test('issue #284 maps default DeepSeek through the built-in deepseek-vision wrapper', () => {
  assert.deepEqual(resolveVisionModePair(deepseekGroups(), {
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
  }), {
    mode: 'off',
    target: {
      provider: 'deepseek-vision',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'high',
    },
  })
  assert.deepEqual(resolveVisionModePair(deepseekGroups(), {
    provider: 'deepseek-vision',
    model: 'deepseek-v4-pro',
  }), {
    mode: 'on',
    target: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
  })
})

test('issue #284 follows a custom configured DeepSeek wrapper route in both directions', () => {
  const wrapperRoute = 'relay-auto-vision'
  const config = { wrapperRoute }
  assert.deepEqual(resolveVisionModePair(deepseekGroups(wrapperRoute), {
    provider: 'deepseek-official',
    model: 'deepseek-v4-flash',
  }, config), {
    mode: 'off',
    target: { provider: wrapperRoute, model: 'deepseek-v4-flash' },
  })
  assert.deepEqual(resolveVisionModePair(deepseekGroups(wrapperRoute), {
    provider: wrapperRoute,
    model: 'deepseek-v4-flash',
  }, config), {
    mode: 'on',
    target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
  })
})

test('issue #284 rejects lookalikes and exact-model mismatches', () => {
  const lookalike = [
    { id: 'third-party', name: 'Third Party', models: [{ id: 'm', name: 'M' }] },
    { id: 'third-party-vision', name: 'Third Party Vision Native', models: [{ id: 'm', name: 'M' }] },
  ]
  assert.deepEqual(resolveVisionModePair(lookalike, {
    provider: 'third-party',
    model: 'm',
  }), { mode: 'unavailable' })

  assert.deepEqual(resolveVisionModePair([
    { id: 'provider', name: 'Provider', models: [{ id: 'a', name: 'A' }] },
    { id: 'provider-vision', name: 'Provider + 自动识图', models: [{ id: 'b', name: 'B' }] },
  ], {
    provider: 'provider',
    model: 'a',
  }), { mode: 'unavailable' })
})

test('issue #284 browser prelude wires the right-slot toggle to shared directory and settings scopes', async () => {
  const harness = createBrowserHarness()
  assert.deepEqual(Array.from(harness.dependencyInjection.dependencies), ['slots', 'modelDirectories', 'sessions', 'remote'])
  assert.equal(harness.slotName, 'conversation.input.right')
  assert.equal(harness.registration.id, 'vision-router-mode-toggle')

  const offButton = buttonOf(harness.render())
  assert.equal(offButton.props['aria-pressed'], false)
  assert.equal(offButton.props['aria-disabled'], String(false))
  assert.equal(offButton.props['data-vision-router-mode-toggle'], 'true')
  // One fixed 14px leading slot carries the state icon, so both states render
  // identical geometry: appending a check only while active used to change the
  // chip width by ~18px and reflow the trailing composer row.
  assert.equal(offButton.children.length, 2)
  assert.equal(offButton.children[0]?.type, 'span')
  // The fixed 14px box lives in the chip stylesheet, which also owns the 460px collapse;
  // the markup carries the class both select.
  assert.equal(offButton.children[0]?.props.className, 'vr-vision-toggle-glyph')
  // One 14px slot, two glyphs: the Vision eye and the check that marks the enabled state.
  // The chip stylesheet shows the check only while the label is there to explain it.
  assert.equal(offButton.children[0]?.children.length, 2)
  assert.equal(offButton.children[0]?.children[0]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-eye')
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.type, 'svg')
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.props.width, 14)
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.props.height, 14)
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.children[0]?.props.fill, 'currentColor')
  assert.equal(offButton.children[0]?.children[1]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-check')
  assert.equal(offButton.children[0]?.children[1]?.children[0]?.children[0]?.props.stroke, 'currentColor')
  offButton.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(harness.selections.at(-1)?.provider, 'opencode-go-vision')
  assert.equal(harness.selections.at(-1)?.reasoningEffort, 'high')

  const onButton = buttonOf(harness.render())
  assert.equal(onButton.props['aria-pressed'], true)
  assert.equal(onButton.props['aria-busy'], false)
  assert.equal(onButton.props['aria-disabled'], String(false))
  assert.equal(onButton.children.length, 2)
  assert.equal(onButton.children[0]?.type, 'span')
  assert.equal(onButton.children[0]?.props.className, 'vr-vision-toggle-glyph')
  // Same slot in both states; the stylesheet is what swaps eye for check, and only while the
  // label is present (<=460px keeps the eye so a collapsed chip still says what it does).
  assert.equal(onButton.children[0]?.children.length, 2)
  assert.equal(onButton.children[0]?.children[0]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-eye')
  assert.equal(onButton.children[0]?.children[0]?.children[0]?.props.width, 14)
  assert.equal(onButton.children[0]?.children[1]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-check')
  // The selected treatment is the shipped ghost-active token pair, pinned by the chip
  // stylesheet instead of an inline brand shadow.
  assert.equal(onButton.props['data-active'], 'true')
  onButton.props.onClick()
  await Promise.resolve()
  assert.equal(harness.selections.at(-1)?.provider, 'opencode-go')
  assert.equal(harness.selections.at(-1)?.reasoningEffort, 'high')
})

test('issue #284 browser toggle follows the live configured DeepSeek wrapper route', async () => {
  const wrapperRoute = 'relay-auto-vision'
  const harness = createBrowserHarness({
    modelGroups: deepseekGroups(wrapperRoute),
    current: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    wrapperRoute,
  })
  const button = buttonOf(harness.render())
  assert.equal(button.props['aria-disabled'], String(false))
  button.props.onClick()
  await Promise.resolve()
  assert.equal(harness.selections.at(-1)?.provider, wrapperRoute)

  harness.setSettings({ status: 'ready', value: { wrapperRoute: 'next-auto-vision' } })
  harness.setSnapshot({
    current: { provider: wrapperRoute, model: 'deepseek-v4-pro' },
    groups: deepseekGroups(wrapperRoute),
    status: 'ready',
    error: null,
  })
  assert.equal(buttonOf(harness.render()).props['aria-disabled'], String(true))
})

test('Vision mode serializes a Host RPC that remains pending after the directory reports ready', async () => {
  const harness = createBrowserHarness({ deferCompletion: true })
  const off = buttonOf(harness.render())
  off.props.onClick()
  assert.equal(harness.selections.length, 1)
  assert.equal(harness.getSnapshot().status, 'ready')
  assert.equal(harness.getSnapshot().current.provider, 'opencode-go-vision')

  // A rerender can show the target state before the Host RPC resolves.
  // The chip must stay busy/disabled and refuse both a stale pre-render
  // click and a second current button click.
  const pending = buttonOf(harness.render())
  assert.equal(pending.props['aria-pressed'], true)
  assert.equal(pending.props['aria-busy'], true)
  assert.equal(pending.props['aria-disabled'], String(true))
  off.props.onClick()
  pending.props.onClick()
  assert.equal(harness.selections.length, 1)

  harness.resolveCompletion()
  await new Promise((resolve) => setImmediate(resolve))
  const ready = buttonOf(harness.render())
  assert.equal(ready.props['aria-pressed'], true)
  assert.equal(ready.props['aria-busy'], false)
  assert.equal(ready.props['aria-disabled'], String(false))
  ready.props.onClick()
  assert.equal(harness.selections.length, 2)
  assert.equal(harness.selections[1].provider, 'opencode-go')
  await new Promise((resolve) => setImmediate(resolve))
  const reverted = buttonOf(harness.render())
  assert.equal(reverted.props['aria-pressed'], false)
  assert.equal(reverted.props['aria-disabled'], String(false))
})

test('issue #684 rejected return selection retains authoritative ON and shows failure', async () => {
  const harness = createBrowserHarness({ returnSelectionFailureAt: 2 })
  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)

  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(harness.selections.length, 2)
  assert.equal(harness.selections[1].provider, 'opencode-go')
  const rendered = harness.render()
  assert.equal(buttonOf(rendered).props['aria-pressed'], true)
  assert.equal(buttonOf(rendered).props['aria-disabled'], String(false))
  assert.match(firstChildOfType(rendered, harness.primitives.Toast)?.props.text ?? '', /session\/writer-held/)
})

test('issue #684 successful return RPC with stale projection never invents OFF', async () => {
  const harness = createBrowserHarness({ staleProjectionAt: 2 })
  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)

  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(harness.selections.length, 2)
  assert.equal(harness.selections[1].provider, 'opencode-go')
  assert.equal(harness.getSnapshot().status, 'ready')
  assert.equal(harness.getSnapshot().current.provider, 'opencode-go-vision')
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)
  assert.equal(buttonOf(harness.render()).props['aria-disabled'], String(false))
})



test('issue #684 fault matrix: rejected OFF selection can look ON/actionable after Host error clears', async () => {
  const harness = createBrowserHarness({ returnSelectionFailureAt: 2 })
  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)

  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(harness.selections[1].provider, 'opencode-go')
  assert.equal(harness.getSnapshot().status, 'error')
  assert.match(firstChildOfType(harness.render(), harness.primitives.Toast)?.props.text ?? '', /session\/writer-held/)

  // An independent Host directory refresh clears the error after rejection.
  // The final toggle matches #684's observed ON/ready/actionable state, but
  // the preserved failure toast distinguishes this from lost projection.
  harness.setSnapshot({ ...harness.getSnapshot(), status: 'ready', error: null, pending: null })
  const recovered = harness.render()
  assert.equal(buttonOf(recovered).props['aria-pressed'], true)
  assert.equal(buttonOf(recovered).props['aria-busy'], false)
  assert.equal(buttonOf(recovered).props['aria-disabled'], String(false))
  assert.match(firstChildOfType(recovered, harness.primitives.Toast)?.props.text ?? '', /session\/writer-held/)
  assert.equal(harness.selections.length, 2)
})

test('issue #684 fault matrix: reset while OFF RPC pending can leave ON/actionable after accepted RPC', async () => {
  const harness = createBrowserHarness({ deferSelectionAt: 2, staleProjectionAt: 2 })
  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)

  buttonOf(harness.render()).props.onClick()
  assert.equal(harness.selections.length, 2)
  assert.equal(harness.selections[1].provider, 'opencode-go')
  assert.equal(harness.getSnapshot().status, 'selecting')
  assert.equal(buttonOf(harness.render()).props['aria-busy'], true)

  // Mirror upstream ModelDirectory.resetConnected(): clear pending, briefly
  // enter loading and restore the earlier authoritative ON projection.
  const before = harness.getSnapshot()
  harness.setSnapshot({ ...before, status: 'loading', pending: null, error: null })
  assert.equal(buttonOf(harness.render()).props['aria-disabled'], String(true))
  harness.setSnapshot({ ...before, status: 'ready', pending: null, error: null })
  harness.resolveSelection()
  await new Promise((resolve) => setImmediate(resolve))

  const after = harness.render()
  assert.equal(harness.getSnapshot().current.provider, 'opencode-go-vision')
  assert.equal(buttonOf(after).props['aria-pressed'], true)
  assert.equal(buttonOf(after).props['aria-busy'], false)
  assert.equal(buttonOf(after).props['aria-disabled'], String(false))
  assert.equal(firstChildOfType(after, harness.primitives.Toast), undefined)
  assert.equal(harness.selections.length, 2)

  // Delayed authoritative projection does recover the button without any
  // additional RPC, which argues against a separately cached plugin boolean.
  harness.setSnapshot({ ...harness.getSnapshot(), current: harness.selections[1] })
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], false)
  assert.equal(harness.selections.length, 2)
})

test('issue #684 fault matrix: catalog hydration during second RPC cannot invent OFF', async () => {
  const harness = createBrowserHarness({ deferSelectionAt: 2, staleProjectionAt: 2 })
  buttonOf(harness.render()).props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  buttonOf(harness.render()).props.onClick()
  assert.equal(harness.selections[1].provider, 'opencode-go')

  const previous = harness.getSnapshot()
  harness.setSnapshot({ ...previous, status: 'loading', pending: null, error: null })
  assert.equal(buttonOf(harness.render()).props['aria-busy'], true)
  harness.setSnapshot({ ...previous, status: 'ready', pending: null, error: null })
  harness.resolveSelection()
  await new Promise((resolve) => setImmediate(resolve))

  const stalled = harness.render()
  assert.equal(buttonOf(stalled).props['aria-pressed'], true)
  assert.equal(buttonOf(stalled).props['aria-busy'], false)
  assert.equal(buttonOf(stalled).props['aria-disabled'], String(false))

  // If the catalog reload is followed by the correct Session projection,
  // the toggle follows it; no local optimistic mode is present.
  harness.setSnapshot({ ...harness.getSnapshot(), current: harness.selections[1] })
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], false)
})

test('issue #284 image-session rejection uses transient toast and keeps the real ON state usable', async () => {
  const error = 'model-unavailable: Model "qwen3.6-plus" does not accept image input, but this session already contains images; select an image-capable model.'
  const harness = createBrowserHarness({
    current: { provider: 'opencode-go-vision', model: 'qwen3.6-plus', reasoningEffort: 'high' },
    rejectSelection: error,
  })

  const before = buttonOf(harness.render())
  assert.equal(before.props['aria-pressed'], true)
  assert.equal(before.children[0]?.children.length, 2)
  assert.equal(before.children[0]?.children[0]?.children[0]?.type, 'svg')
  assert.equal(before.children[0]?.children[0]?.children[0]?.children[0]?.props.fill, 'currentColor')
  before.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(harness.getSnapshot().current.provider, 'opencode-go-vision')
  assert.equal(harness.getSnapshot().status, 'error')

  const rendered = harness.render()
  const button = buttonOf(rendered)
  const toast = firstChildOfType(rendered, harness.primitives.Toast)
  assert.equal(button.props['aria-pressed'], true)
  assert.equal(button.props['aria-disabled'], String(false))
  assert.equal(button.children[0]?.children[0]?.children[0]?.type, 'svg')
  assert.equal(button.children[0]?.children[0]?.children[0]?.children[0]?.props.fill, 'currentColor')
  assert.equal(button.children[1].children[0], '识图')
  assert.equal(button.children.length, 2)
  assert.equal(button.props.title, '关闭识图模式')
  assert.ok(toast)
  assert.equal(toast.props.text, `模型操作失败：${error}`)
  assert.equal(toast.props.anchor, null)

  button.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(harness.selections.length, 2)
})

test('issue #284 treats resolved Host RemoteResult failures as rejected selections', async () => {
  const error = 'session/writer-held: Another writer temporarily owns this session.'
  const harness = createBrowserHarness({
    current: { provider: 'opencode-go', model: 'qwen3.6-plus', reasoningEffort: 'high' },
    returnSelectionFailure: error,
  })

  const before = buttonOf(harness.render())
  assert.equal(before.props['aria-pressed'], false)
  before.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(harness.getSnapshot().current.provider, 'opencode-go')
  assert.equal(harness.getSnapshot().status, 'error')

  const rendered = harness.render()
  const toast = firstChildOfType(rendered, harness.primitives.Toast)
  assert.ok(toast)
  assert.equal(toast.props.text, `模型操作失败：${error}`)
})

test('issue #684 retains an actionable cached complete pair through Host catalog refresh', async () => {
  const harness = createBrowserHarness()
  const initial = buttonOf(harness.render())
  assert.equal(initial.props['aria-disabled'], String(false))
  // The real Host keeps last-good groups/current while reloading after a
  // settings document or adapter event. Its selection RPC is still authoritative.
  harness.setSnapshot({ ...harness.getSnapshot(), status: 'loading', pending: null, routable: null })
  const refreshing = buttonOf(harness.render())
  assert.equal(refreshing.props['aria-pressed'], false)
  assert.equal(refreshing.props['aria-disabled'], String(false))
  assert.equal(refreshing.props['aria-busy'], false)
  assert.equal(refreshing.props['data-dimmed'], 'false')
  refreshing.props.onClick()
  assert.equal(harness.selections.length, 1)
  assert.equal(harness.selections[0].provider, 'opencode-go-vision')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)
})

test('issue #684 never bypasses cold/reset, incomplete, rejected, or pending Host catalogs', () => {
  const harness = createBrowserHarness()
  const base = harness.getSnapshot()
  const cases = [
    { status: 'idle', current: base.current, groups, pending: null },
    { status: 'loading', current: null, groups: [], pending: null },
    { status: 'loading', current: base.current, groups: [groups[0]], pending: null },
    { status: 'loading', current: base.current, groups, pending: { provider: 'opencode-go-vision', model: 'qwen3.6-plus' } },
    { status: 'loading', current: base.current, groups, pending: null, routable: false },
    { status: 'loading', current: base.current, groups, pending: null, error: 'catalog unavailable' },
  ]
  for (const variant of cases) {
    harness.setSnapshot({ ...base, ...variant })
    const button = buttonOf(harness.render())
    assert.equal(button.props['aria-disabled'], String(true), JSON.stringify(variant))
    assert.equal(button.props['aria-busy'], true, JSON.stringify(variant))
    button.props.onClick()
    assert.equal(harness.selections.length, 0, 'no RPC may bypass an incomplete Host catalog')
  }
})

test('issue #284 distinguishes initial model loading from a genuinely unavailable pair', () => {
  const harness = createBrowserHarness()
  harness.setSnapshot({ current: null, groups: [], status: 'loading', error: null })
  const button = buttonOf(harness.render())
  assert.equal(button.props['aria-disabled'], String(true))
  assert.equal(button.props.title, '加载中')
})

test('issue #284 patches onboarding copy and accurately explains the guide spotlight', () => {
  const harness = createBrowserHarness()
  const main = harness.localeRegistrations.find((entry) => entry.namespace === 'vision-router')
  assert.ok(main)
  assert.equal(main.dictionaries.zh.quickStartTitle, '聊天模型 + 识图模式')
  assert.match(main.dictionaries.zh.quickStartBody, /它变成选中态（高亮底色）表示已开启/)
  assert.match(main.dictionaries.zh.onboardingStep1Title, /开启识图/)
  assert.match(main.dictionaries.zh.onboardingStep1Body, /模型选择器左侧的「识图」/)
  assert.match(main.dictionaries.zh.guideStep1Body, /^高亮的是聊天模型选择器/)
  assert.equal(main.dictionaries.zh.guideStep1Body.includes('和「识图」按钮已经被高亮'), false)
  assert.match(main.dictionaries.en.quickStartBody, /lights up in its selected state to mean it is on/)
})

test('issue #357 uses fixed SVG icons instead of platform-dependent text glyphs', () => {
  const harness = createBrowserHarness()
  const offButton = buttonOf(harness.render())
  assert.equal(offButton.children[0]?.type, 'span')
  assert.equal(offButton.children[0]?.children.length, 2)
  assert.equal(offButton.children[0]?.children[0]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-eye')
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.type, 'svg')
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.props.viewBox, '0 0 14 14')
  assert.equal(offButton.children[0]?.children[0]?.children[0]?.children[0]?.props.fill, 'currentColor')
  assert.equal(offButton.children[0]?.children[1]?.props.className, 'vr-vision-toggle-glyph-part vr-vision-toggle-glyph-check')

  harness.setSnapshot({
    current: { provider: 'opencode-go-vision', model: 'qwen3.6-plus', reasoningEffort: 'high' },
    groups,
    status: 'ready',
    error: null,
  })
  const onButton = buttonOf(harness.render())
  assert.equal(onButton.children[0]?.children[0]?.children[0]?.type, 'svg')
  assert.equal(onButton.children[0]?.children[0]?.children[0]?.props.viewBox, '0 0 14 14')
  // Both states ship both glyphs; the stylesheet swaps them, and the negative form of each
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("}, '👁')"), false)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("}, '✓')"), false)
})

test('issue #284 smooths only the directory reload owned by this Vision toggle', async () => {
  const harness = createBrowserHarness({ deferSelection: true })
  const offButton = buttonOf(harness.render())
  assert.equal(offButton.props['aria-disabled'], String(false))

  offButton.props.onClick()
  const target = harness.selections.at(-1)
  assert.equal(target?.provider, 'opencode-go-vision')
  assert.equal(target?.model, 'qwen3.6-plus')
  assert.equal(target?.reasoningEffort, 'high')

  // The official directory owns the transaction. Once its pending selection
  // matches our target, remember only the settled presentation while that same
  // transaction moves through an incomplete generation.
  harness.setSnapshot({
    current: target,
    groups,
    status: 'selecting',
    pending: target,
    error: null,
  })
  const selecting = buttonOf(harness.render())
  assert.equal(selecting.props['aria-pressed'], true)
  assert.equal(selecting.props['aria-disabled'], String(true))
  assert.equal(selecting.props['aria-busy'], true)

  harness.setSnapshot({
    current: target,
    groups: [groups[1]],
    status: 'loading',
    pending: target,
    error: null,
  })
  const partial = buttonOf(harness.render())
  assert.equal(partial.props['aria-pressed'], true)
  assert.equal(partial.props['aria-disabled'], String(true))
  assert.equal(partial.props['aria-busy'], true)
  assert.equal(partial.props.title, '切换中')
  // Waiting on this toggle's own selection must not grey the chip: only the
  // unavailable/loading states set the dimming attribute.
  assert.equal(partial.props['data-dimmed'], 'false')
  assert.equal(partial.children[0]?.props.className, 'vr-vision-toggle-glyph')

  harness.setSnapshot({ current: null, groups: [], status: 'idle', pending: target, error: null })
  const empty = buttonOf(harness.render())
  assert.equal(empty.props['aria-pressed'], true)
  assert.equal(empty.props['aria-disabled'], String(true))
  assert.equal(empty.props['data-dimmed'], 'false')

  harness.resolveSelection()
  await new Promise((resolve) => setImmediate(resolve))
  harness.setSnapshot({ current: target, groups, status: 'ready', pending: null, error: null })
  const ready = buttonOf(harness.render())
  assert.equal(ready.props['aria-pressed'], true)
  assert.equal(ready.props['aria-disabled'], String(false))
  assert.equal(ready.props['aria-busy'], false)

  // The same directory object is also reloaded by connection, adapter,
  // settings and credential updates. Without an owned toggle transaction,
  // incomplete generations stay authoritative instead of reusing stale ON.
  harness.setSnapshot({
    current: target,
    groups: [groups[1]],
    status: 'loading',
    pending: null,
    error: null,
  })
  const externalPartial = buttonOf(harness.render())
  assert.equal(externalPartial.props['aria-pressed'], false)
  assert.equal(externalPartial.props['aria-disabled'], String(true))
  assert.equal(externalPartial.props['aria-busy'], true)
  assert.equal(externalPartial.props.title, '加载中')
  assert.equal(externalPartial.props['data-dimmed'], 'true')

  harness.setSnapshot({ current: null, groups: [], status: 'loading', pending: null, error: null })
  const resetLoading = buttonOf(harness.render())
  assert.equal(resetLoading.props['aria-pressed'], false)
  assert.equal(resetLoading.props['aria-disabled'], String(true))
  assert.equal(resetLoading.props['data-dimmed'], 'true')
})

test('issue #284 remains explicit and persistent with no send/image auto-reset hook', () => {
  const source = readFileSync(new URL('../lib/client-presentation-boundary.js', import.meta.url), 'utf8')
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("ctx.inject(['slots', 'modelDirectories', 'sessions', 'remote']"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("scope.slots.inject('conversation.input.right'"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("id: 'vision-router-mode-toggle'"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("'data-vision-router-mode-toggle': 'true'"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("require('@deepseek-ai/dsh-client-ui-primitives')"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("failed: '模型操作失败：{message}'"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("fill: 'currentColor'"), true)
  // Both glyphs ship as fixed SVG: the filled eye and the stroked check.
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("stroke: 'currentColor'"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes(".vr-vision-toggle-glyph-check{display:none}"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("@container (min-width:460.01px)"), true)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("}, '👁')"), false)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes("}, '✓')"), false)
  assert.equal(CLIENT_PRESENTATION_PRELUDE.includes('failedShort'), false)
  assert.equal(source.includes('send-committed'), false)
  assert.equal(source.includes('conversation.input.attachments'), false)
  assert.equal(source.includes('imageIds'), false)
})


function create684Harness() {
  let ms = 0
  let button = make684Button()
  let deliver
  const globals = {
    window: {},
    document: {
      body: {},
      querySelector: () => button,
    },
    performance: { now: () => ms },
    MutationObserver: class {
      constructor(callback) { deliver = callback }
      observe() {}
    },
  }
  vm.runInNewContext('(' + installDesktopVisionToggleAudit.toString() + ')()', globals)
  const audit = globals.window.__dvrDesktopToggleAudit
  return {
    audit,
    tick(value) { ms = value },
    mutate(patch) {
      Object.assign(button, patch)
      deliver([{ type: 'attributes', target: button, attributeName: 'aria-busy' }])
    },
    replace() {
      button = make684Button()
      deliver([{ type: 'childList', addedNodes: [button], removedNodes: [] }])
    },
    missing() {
      button = null
      deliver([{ type: 'childList', addedNodes: [], removedNodes: [] }])
    },
  }
}

function make684Button() {
  return {
    pressed: 'false',
    busy: 'false',
    ariaDisabled: 'false',
    disabled: false,
    getAttribute(key) {
      if (key === 'aria-pressed') return this.pressed
      if (key === 'aria-busy') return this.busy
      if (key === 'aria-disabled') return this.ariaDisabled
      return null
    },
    matches: (selector) => selector === '[data-vision-router-mode-toggle="true"]',
    querySelector: () => null,
  }
}

test('issue #684 requires an uninterrupted 300ms ready interval, not two matching samples', () => {
  const { audit, tick, mutate } = create684Harness()
  assert.equal(audit.stableFor('false', 300), false)
  tick(299)
  assert.equal(audit.stableFor('false', 300), false)
  tick(300)
  assert.equal(audit.stableFor('false', 300), true)

  // Old gate would see ready at t=300 and t=600, missing this busy pulse.
  tick(350)
  mutate({ busy: 'true' })
  tick(351)
  mutate({ busy: 'false' })
  tick(600)
  assert.equal(audit.stableFor('false', 300), false)
  tick(899)
  assert.equal(audit.stableFor('false', 300), false)
  tick(900)
  assert.equal(audit.stableFor('false', 300), true)
  assert.ok(audit.stabilitySummary().observedMutations >= 2)
})

test('issue #684 restarts the ready window on button replacement and target reversal', () => {
  const { audit, tick, replace, mutate } = create684Harness()
  assert.equal(audit.stableFor('false', 300), false)
  tick(300)
  assert.equal(audit.stableFor('false', 300), true)
  tick(320)
  replace()
  assert.equal(audit.stableFor('false', 300), false)
  tick(620)
  assert.equal(audit.stableFor('false', 300), true)

  tick(621)
  assert.equal(audit.stableFor('true', 300), false)
  mutate({ pressed: 'true' })
  tick(921)
  assert.equal(audit.stableFor('true', 300), false)
  tick(1221)
  assert.equal(audit.stableFor('true', 300), true)
})

test('Desktop readiness rejects focusable but aria-disabled buttons during Host remount', () => {
  const { audit, tick, mutate } = create684Harness()
  mutate({ ariaDisabled: 'true' })
  tick(1500)
  assert.equal(audit.stableFor('false', 300), false)
  mutate({ ariaDisabled: 'false' })
  assert.equal(audit.stableFor('false', 300), false)
  tick(1800)
  assert.equal(audit.stableFor('false', 300), true)
  mutate({ busy: null })
  tick(2200)
  assert.equal(audit.stableFor('false', 300), false)
})

test('issue #684 refuses absent or disabled buttons, keeping history bounded', () => {
  const { audit, tick, mutate, missing } = create684Harness()
  for (let i = 0; i < 70; i++) {
    tick(i)
    mutate({ disabled: i % 2 === 0 })
  }
  assert.ok(audit.history.length <= 48)
  assert.equal(audit.stableFor('false', 300), false)
  tick(500)
  missing()
  assert.equal(audit.stableFor('false', 300), false)
})


test('issue #684 records every client directory transition and never logs raw errors', () => {
  let state = { current: { provider: 'desktop-e2e', model: 'desktop-text' }, pending: null, status: 'ready', error: null }
  const listeners = []
  const store = {
    getSnapshot: () => state,
    subscribe: (listener) => { listeners.push(listener); return () => {} },
  }
  const directory = { store }
  const button = { '__reactFiber$probe': { memoizedProps: { directory }, return: null } }
  const sandbox = {
    window: {},
    document: { querySelector: () => button },
    performance: { now: () => 123 },
  }
  vm.runInNewContext('(' + installDesktopModelSelectionTrace.toString() + ')()', sandbox)
  const trace = sandbox.window.__dvrDesktopModelTrace
  assert.equal(trace.available, true)
  assert.equal(trace.history.length, 1)

  state = { ...state, status: 'selecting', pending: { provider: 'desktop-e2e-vision', model: 'desktop-text' } }
  listeners.forEach((fn) => fn())
  state = { ...state, status: 'error', pending: null, error: 'session/model-unavailable: secret payload should never be logged' }
  listeners.forEach((fn) => fn())
  assert.equal(trace.history[2].errorCode, 'session/model-unavailable')
  assert.equal(trace.history[2].errorOrigin, null)
  assert.equal(trace.history[2].hasError, true)
  assert.equal(JSON.stringify(trace.history).includes('secret payload'), false)

  // Same gateway/internal code, three distinct source classes and a safe
  // unknown fallback. Only fixed enums go into the bounded trace.
  for (const [message, expectedOrigin] of [
    ['gateway/internal: client api: session/selectModel failed: socket secret=abc', 'client-carrier'],
    ['gateway/internal: client api: Remote method session/selectModel is no longer mounted', 'client-withdrawn'],
    ['gateway/internal: resume failed for session "private-id": token xyz', 'host-resume'],
    ['gateway/internal: unknown Host implementation error with user data', 'undetermined'],
  ]) {
    state = { ...state, status: 'error', error: message }
    listeners.forEach((fn) => fn())
    assert.equal(trace.history.at(-1).errorCode, 'gateway/internal')
    assert.equal(trace.history.at(-1).errorOrigin, expectedOrigin)
    assert.equal(JSON.stringify(trace.history).includes(message), false)
  }
  assert.equal(JSON.stringify(trace.history).includes('private-id'), false)
  assert.equal(JSON.stringify(trace.history).includes('secret=abc'), false)
  assert.equal(trace.history[1].pending.provider, 'desktop-e2e-vision')
  assert.equal(trace.directoryChanged(), false)

  for (let i = 0; i < 80; i++) listeners.forEach((fn) => fn())
  assert.equal(trace.history.length, 64)
})

test('issue #684 client directory transition trace is explicit when React internals are absent', () => {
  const sandbox = {
    window: {},
    document: { querySelector: () => ({}) },
  }
  vm.runInNewContext('(' + installDesktopModelSelectionTrace.toString() + ')()', sandbox)
  assert.equal(sandbox.window.__dvrDesktopModelTrace.available, false)
  assert.equal(sandbox.window.__dvrDesktopModelTrace.reason, 'react-fiber-unavailable')
})


test('issue #684 preserves two DOM clicks and the expiring rejection alert without storing message bodies', () => {
  let now = 100
  let mutation
  let onClick
  let alerts = []
  const button = make684Button()
  const globals = {
    window: {},
    document: {
      body: {},
      querySelector: () => button,
      querySelectorAll: (selector) => selector === '[role="alert"]' ? alerts : [],
      addEventListener(type, callback, capture) {
        assert.ok(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].includes(type))
        assert.equal(capture, true)
        if (type === 'click') onClick = callback
      },
    },
    performance: { now: () => now },
    MutationObserver: class {
      constructor(callback) { mutation = callback }
      observe() {}
    },
  }
  vm.runInNewContext('(' + installDesktopVisionToggleAudit.toString() + ')()', globals)
  const audit = globals.window.__dvrDesktopToggleAudit
  const deliverClick = () => onClick({ target: { closest: () => button } })
  const flush = () => mutation([{ type: 'childList', addedNodes: [], removedNodes: [] }])
  deliverClick()
  assert.equal(audit.domClicks.length, 1)
  assert.equal(audit.domClicks[0].pressed, 'false')
  assert.equal(audit.domClicks[0].disabled, false)

  now = 140
  const node = { textContent: 'Model action failed: session/model-unavailable: secret API TOKEN DO NOT LOG' }
  alerts = [node]
  flush()
  assert.equal(audit.alertHistory.at(-1).phase, 'visible')
  assert.equal(audit.alertHistory.at(-1).errorCode, 'session/model-unavailable')
  assert.equal(JSON.stringify(audit.alertHistory).includes('secret API TOKEN'), false)

  now = 4200
  alerts = []
  flush()
  assert.equal(audit.alertHistory.at(-1).phase, 'removed')
  assert.equal(audit.alertHistory.at(-1).errorCode, 'session/model-unavailable')
  for (let i = 0; i < 75; i++) {
    now++
    deliverClick()
    alerts = [{ textContent: 'session/model-unavailable: SECRET VALUE '+i }]
    flush()
    alerts = []
    flush()
  }
  assert.ok(audit.domClicks.length <= 8)
  assert.ok(audit.alertHistory.length <= 32)
  assert.equal(JSON.stringify(audit.alertHistory).includes('SECRET VALUE'), false)
})

test('issue #684 pointer audit detects press on Vision button retargeted to ancestor before click', () => {
  let now = 1000
  let button = make684Button()
  button.getBoundingClientRect = () => ({ left: 10, right: 110, top: 20, bottom: 50, width: 100, height: 30 })
  button.isConnected = true
  button.closest = (selector) => selector === '[data-vision-router-mode-toggle="true"]' ? button : null
  const ancestor = { isConnected: true, closest: () => null }
  const listeners = new Map()
  let mutation
  const globals = {
    window: {},
    document: {
      body: {},
      querySelector: () => button,
      querySelectorAll: () => [],
      addEventListener(type, callback) {
        const list = listeners.get(type) || []
        list.push(callback)
        listeners.set(type, list)
      },
      elementFromPoint: () => button || ancestor,
    },
    performance: { now: () => now },
    MutationObserver: class {
      constructor(callback) { mutation = callback }
      observe() {}
    },
  }
  vm.runInNewContext('(' + installDesktopVisionToggleAudit.toString() + ')()', globals)
  const audit = globals.window.__dvrDesktopToggleAudit
  const fire = (type, target) => {
    for (const callback of listeners.get(type) || []) {
      callback({ type, target, clientX: 50, clientY: 30 })
    }
  }
  fire('pointerdown', button)
  fire('mousedown', button)
  now += 6
  const previous = button
  previous.isConnected = false
  button = make684Button()
  button.getBoundingClientRect = previous.getBoundingClientRect
  button.isConnected = true
  button.closest = previous.closest
  mutation([{ type: 'childList', addedNodes: [button], removedNodes: [previous] }])
  now += 7
  fire('pointerup', ancestor)
  fire('mouseup', ancestor)
  fire('click', ancestor)
  assert.equal(audit.domClicks.length, 0, 'React button onClick would never fire')
  assert.equal(audit.pointerHistory.length, 5)
  assert.equal(audit.pointerHistory[0].phase, 'pointerdown')
  assert.equal(audit.pointerHistory[0].targetToggle, true)
  assert.equal(audit.pointerHistory[0].targetConnected, true)
  assert.equal(audit.pointerHistory.at(-1).phase, 'click')
  assert.equal(audit.pointerHistory.at(-1).targetToggle, false)
  assert.notEqual(audit.pointerHistory[0].currentNode, audit.pointerHistory.at(-1).currentNode)
  assert.equal(audit.pointerHistory.at(-1).hitSameAsCurrent, true)
  assert.equal(audit.pointerHistory.every(row => Object.keys(row).every(
    key => !/text|credential|token|prompt|provider|session|url|coordinate|clientX|clientY/i.test(key)
  )), true, 'pointer trace must not leak sensitive values or coordinates')
});


test('issue #865: shipping composer chip uses observed native permission, not the advertised twin', async () => {
  const streams = []
  const mutations = []
  const selection = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const view = enabled => ({ kind: 'native', selection, enabled, requestedEnabled: enabled, canEnable: true, durable: true })
  const nativeApi = {
    observe(id, signal) {
      let pending
      const record = { id, signal, retired: false, send(value) { pending?.({ done: false, value }) } }
      streams.push(record)
      return {
        [Symbol.asyncIterator]() { return this },
        next() { return new Promise(resolve => { pending = resolve }) },
        dispose() { record.retired = true; pending?.({ done: true }) },
      }
    },
    async set(id, request) {
      mutations.push({ id, request })
      return { ok: true, value: { kind: 'success', text: 'stored' } }
    },
  }
  const h = createBrowserHarness({ nativeApi })
  const turn = () => new Promise(setImmediate)
  await turn()
  assert.equal(buttonOf(h.render()).props['aria-disabled'], String(true), 'unknown state is not OFF')
  streams[0].send(view(false))
  await turn()
  const off = buttonOf(h.render())
  assert.equal(off.props['aria-disabled'], String(false))
  assert.equal(off.props['aria-pressed'], false)
  off.props.onClick()
  await turn()
  assert.equal(mutations.length, 1)
  assert.equal(mutations[0].id, 'session-1')
  assert.equal(mutations[0].request.enabled, true)
  assert.equal(h.selections.length, 0, 'native policy must not select a twin')
  assert.equal(buttonOf(h.render()).props['aria-pressed'], false, 'receipt is not a state update')
  streams[0].send(view(true))
  await turn()
  const on = buttonOf(h.render())
  assert.equal(on.props['aria-pressed'], true)
  h.resetNative()
  on.props.onClick()
  assert.equal(mutations.length, 1, 'stale connection click cannot write')
  assert.equal(buttonOf(h.render()).props['aria-disabled'], String(true))
  assert.equal(streams[0].retired, true)
  streams[1].send({ kind: 'legacy', reason: 'text-only', selection })
  await turn()
  const legacy = buttonOf(h.render())
  assert.equal(legacy.props['aria-disabled'], String(false))
  legacy.props.onClick()
  await turn()
  assert.equal(h.selections.length, 1)
  assert.equal(h.selections[0].provider, 'opencode-go-vision')
  assert.equal(h.selections[0].reasoningEffort, 'high')
  h.render({ sessionId: 'session-two' })
  assert.equal(streams[1].retired, true)
  assert.equal(streams[2].id, 'session-two')
  h.render({ available: false, sessionId: 'session-two' })
  assert.equal(streams[2].retired, true)
})


test('issue #865: old Host Agent API restores standard picker but unavailable current Host does not', async () => {
  const route = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const turn = () => new Promise(setImmediate)
  for (const reason of ['host-control-unsupported', 'metadata-unavailable']) {
    let next
    const nativeApi = {
      observe() { return {
        [Symbol.asyncIterator]() { return this },
        next() { return new Promise(resolve => { next = resolve }) },
        dispose() { next?.({ done: true }) },
      } },
      set() { throw Error('native write must not occur') },
    }
    const h = createBrowserHarness({ nativeApi, current: route })
    await turn()
    h.render()
    next({ done: false, value: { kind: 'unavailable', reason } })
    await turn()
    const button = buttonOf(h.render())
    assert.equal(button.props['data-native-vision-state'], reason)
    assert.equal(button.props['aria-disabled'], String(reason !== 'host-control-unsupported'))
    button.props.onClick()
    await turn()
    assert.equal(h.selections.length, reason === 'host-control-unsupported' ? 1 : 0)
    h.render({ available: false })
  }
})

test('issue #865: same-session route switch retires old observation and resolves fresh Host Agent', async () => {
  const streams = []
  const selection = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const nativeApi = {
    observe(id) {
      let pending
      const record = { id, retired: false, send: value => pending?.({ done: false, value }) }
      streams.push(record)
      return { [Symbol.asyncIterator]() { return this },
        next() { return new Promise(resolve => { pending = resolve }) },
        dispose() { record.retired = true; pending?.({ done: true }) } }
    },
    set() { throw Error('legacy transition does not write native policy') },
  }
  const h = createBrowserHarness({ nativeApi })
  const turn = () => new Promise(setImmediate)
  await turn()
  h.render()
  streams[0].send({ kind: 'legacy', reason: 'text-only', selection })
  await turn()
  const first = buttonOf(h.render())
  assert.equal(first.props['aria-disabled'], String(false))
  first.props.onClick()
  await turn()
  assert.equal(buttonOf(h.render()).props['aria-disabled'], String(true), 'old Agent state cannot authorize the new route')
  assert.equal(streams.length, 2)
  assert.equal(streams[0].retired, true)
  assert.equal(streams[1].id, streams[0].id, 'same Session must re-resolve Agent')
  streams[1].send({ kind: 'legacy', reason: 'dvr-wrapper', selection: { ...selection, provider: 'opencode-go-vision' } })
  await turn()
  const restored = buttonOf(h.render())
  assert.equal(restored.props['aria-disabled'], String(false))
  assert.equal(restored.props['aria-pressed'], true)
  assert.equal(h.selections.length, 1)
  h.render({ available: false })
})

test('post-#888 shipping chip wakes on ownership-only restoration with unchanged Host catalog', () => {
  const listeners = new Set()
  let snapshot = { revision: 1, routes: new Map() }
  let subscribed = false
  let renders = 0
  const rootHardening = {
    sourceFor: provider => snapshot.routes.get(provider),
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
  }
  let harness
  let currentButton
  harness = createBrowserHarness({
    rootHardening,
    onExternalStore(subscribe, getSnapshot) {
      if (subscribe !== rootHardening.subscribe || subscribed) return
      assert.equal(getSnapshot, rootHardening.getSnapshot)
      subscribed = true
      subscribe(() => { renders++; currentButton = buttonOf(harness.render()) })
    },
  })
  const catalog = harness.getSnapshot()
  currentButton = buttonOf(harness.render())
  assert.equal(subscribed, true, 'the real generated toggle must subscribe')
  assert.equal(currentButton.props['aria-disabled'], String(true))
  snapshot = { revision: 2, routes: new Map([['opencode-go-vision', 'opencode-go']]) }
  for (const listener of listeners) listener()
  assert.equal(harness.getSnapshot(), catalog, 'no second Host catalog update')
  assert.equal(renders, 1)
  assert.equal(currentButton.props['aria-disabled'], String(false))
  assert.equal(currentButton.props['aria-pressed'], false)
  assert.equal(harness.selections.length, 0, 'ownership refresh does not select a model')
  snapshot = { revision: 3, routes: new Map() }
  for (const listener of listeners) listener()
  assert.equal(currentButton.props['aria-disabled'], String(true), 'withdrawal also invalidates the UI')
  assert.equal(harness.selections.length, 0)
})

test('real legacy chip preserves a delivered click through an observation-only adapter gap', async () => {
  const streams = []
  const selection = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const legacy = { kind: 'legacy', reason: 'text-only', selection }
  const nativeApi = {
    observe() {
      let next
      const stream = { send(value) { next?.({ done: false, value }) } }
      streams.push(stream)
      return {
        [Symbol.asyncIterator]() { return this },
        next() { return new Promise(resolve => { next = resolve }) },
        dispose() { next?.({ done: true }) },
      }
    },
    set() { throw Error('must never write native policy') },
  }
  const turn = () => new Promise(setImmediate)
  const h = createBrowserHarness({ nativeApi })
  await turn()
  h.render()
  streams[0].send(legacy)
  await turn()
  const enabled = buttonOf(h.render())
  assert.equal(enabled.props['aria-disabled'], String(false))
  // The Remote frame changes before React commits the disabled rendering.
  // This is the real onClick closure, not a reimplemented selection handler.
  streams[0].send({ kind: 'unavailable', reason: 'no-registration' })
  await turn()
  enabled.props.onClick()
  enabled.props.onClick()
  await turn()
  assert.equal(h.selections.length, 0, 'no selection during missing registration')
  assert.equal(buttonOf(h.render()).props['aria-disabled'], String(true))
  streams[0].send({ ...legacy, selection: { ...selection } })
  await turn()
  assert.equal(h.selections.length, 1, 'one explicit click intent is admitted after fresh matching observation')
  assert.equal(h.selections[0].provider, 'opencode-go-vision')
  h.render({ available: false })
})

test('real legacy click is never replayed after denied/native observation, route change or session retirement', async () => {
  const turn = () => new Promise(setImmediate)
  const selection = { provider: 'opencode-go', model: 'qwen3.6-plus' }
  const legacy = { kind: 'legacy', reason: 'text-only', selection }
  for (const outcome of ['denied', 'native', 'route-change', 'session-retired', 'connection-reset']) {
    const streams = []
    const nativeApi = {
      observe() {
        let next
        const stream = { send(value) { next?.({ done: false, value }) } }
        streams.push(stream)
        return {
          [Symbol.asyncIterator]() { return this },
          next() { return new Promise(resolve => { next = resolve }) },
          dispose() { next?.({ done: true }) },
        }
      },
      set() { throw Error('must never write native policy') },
    }
    const h = createBrowserHarness({ nativeApi })
    await turn()
    h.render()
    streams[0].send(legacy)
    await turn()
    const enabled = buttonOf(h.render())
    streams[0].send({ kind: 'unavailable', reason: 'no-registration' })
    await turn()
    enabled.props.onClick()
    if (outcome === 'denied') streams[0].send({ kind: 'unavailable', reason: 'metadata-unavailable' })
    if (outcome === 'native') streams[0].send({ kind: 'native', selection, enabled: false, requestedEnabled: false, canEnable: true, durable: true })
    if (outcome === 'route-change') {
      h.setSnapshot({ ...h.getSnapshot(), current: { ...h.getSnapshot().current, reasoningEffort: 'low' } })
      streams[0].send(legacy)
    }
    if (outcome === 'session-retired') h.render({ available: false })
    if (outcome === 'connection-reset') { h.resetNative(); h.render() }
    await turn()
    assert.equal(h.selections.length, 0, outcome)
    h.render({ available: false })
  }
})

test('issue #903 transient block announces without native disabling or dispatching', async () => {
  const h = createBrowserHarness()
  const base = h.getSnapshot()
  const initial = buttonOf(h.render())
  assert.equal(initial.props.disabled, false)
  h.setSnapshot({ ...base, status: 'loading', current: null, groups: [] })
  const blocked = buttonOf(h.render())
  assert.equal(blocked.props.disabled, false)
  assert.equal(blocked.props['aria-disabled'], 'true')
  blocked.props.onClick()
  assert.equal(h.selections.length, 0)
  assert.equal(firstChildOfType(h.render(), h.primitives.Toast).props.text, '加载中')
  h.setSnapshot(base)
  const recovered = buttonOf(h.render())
  assert.equal(recovered.props['aria-disabled'], 'false')
  recovered.props.onClick()
  assert.equal(h.selections.length, 1)
  await new Promise(setImmediate)
})

test('issue #903 uncertain session availability differs from confirmed prohibition', () => {
  const h = createBrowserHarness()
  const stale = buttonOf(h.render())
  const uncertain = buttonOf(h.render({ available: false }))
  assert.equal(uncertain.props.disabled, false)
  assert.equal(uncertain.props['aria-disabled'], 'true')
  uncertain.props.onClick()
  assert.equal(firstChildOfType(h.render({ available: false }), h.primitives.Toast).props.text, 'nativeUnavailable')
  stale.props.onClick()
  assert.equal(h.selections.length, 0)
  assert.equal(firstChildOfType(h.render({ available: false }), h.primitives.Toast).props.text, 'scopeChanged')
  const subagent = buttonOf(h.render({ available: false, confirmedSubagent: true }))
  assert.equal(subagent.props.disabled, true)
  assert.equal(subagent.props['aria-disabled'], 'true')
  subagent.props.onClick()
  const removed = buttonOf(h.render({ session: { removed: true } }))
  assert.equal(removed.props.disabled, true)
  assert.equal(removed.props['aria-disabled'], 'true')
  removed.props.onClick()
  assert.equal(h.selections.length, 0)
})

// ---- #903 acceptance: the gesture itself ----------------------------------
// The unit harness has no DOM, so a real pointer sequence cannot be replayed.
// What the browser actually keys on is reproduced instead: React updates the
// props of the same DOM node, and Chromium only discards the click when that
// node carries the native disabled attribute at pointerup. So the invariant is
// "the element whose handler receives the click is never natively disabled
// while the block is transient", and that handler must announce its reason.

test('#903 pointer-down/refresh/pointer-up never yields a silent press', async () => {
  const h = createBrowserHarness()
  const base = h.getSnapshot()
  const pressed = buttonOf(h.render())
  assert.equal(pressed.props.disabled, false, 'the element receiving pointerdown must stay enabled')

  // A directory refresh lands between pointerdown and pointerup. React keeps the
  // same DOM node and updates its props; the click must survive that update.
  h.setSnapshot({ ...base, status: 'loading', current: null, groups: [] })
  const atPointerUp = buttonOf(h.render())
  assert.equal(atPointerUp.props.disabled, false, 'the refresh must not disable the gesture target')
  assert.equal(atPointerUp.props['aria-disabled'], 'true')

  const before = h.selections.length
  atPointerUp.props.onClick()
  const toast = firstChildOfType(h.render(), h.primitives.Toast)
  const observable = h.selections.length > before || toast !== undefined
  assert.ok(observable, 'a press around a refresh must dispatch or announce, never do nothing')

  // Recovery keeps the control usable for the next gesture.
  h.setSnapshot(base)
  const recovered = buttonOf(h.render())
  assert.equal(recovered.props.disabled, false)
  assert.equal(recovered.props['aria-disabled'], 'false')
  recovered.props.onClick()
  await new Promise(setImmediate)
  assert.equal(h.selections.length, 1)
})

test('#903 keyboard activation stays possible while a block is transient', () => {
  const h = createBrowserHarness()
  const base = h.getSnapshot()
  h.setSnapshot({ ...base, status: 'loading', current: null, groups: [] })
  const blocked = buttonOf(h.render())

  // A native <button> only accepts Tab focus and Enter/Space activation while
  // the disabled attribute is absent; aria-disabled alone keeps it reachable.
  assert.equal(blocked.props.disabled, false)
  assert.equal(blocked.props['aria-disabled'], 'true')
  assert.notEqual(blocked.props.tabIndex, -1)

  // Enter/Space on a <button> fires the same click handler.
  blocked.props.onClick()
  assert.equal(firstChildOfType(h.render(), h.primitives.Toast).props.text, '加载中')
  assert.equal(h.selections.length, 0)

  // A confirmed session prohibition is different: it may take native disabled.
  const removed = buttonOf(h.render({ session: { removed: true } }))
  assert.equal(removed.props.disabled, true)
})

test('issue #906 shipping toggle uses owned wrapper identity independently of either display label', async () => {
  const wrapperRoute = 'custom-wrapper'
  const modelGroups = deepseekGroups(wrapperRoute)
  modelGroups[0].name = 'DeepSeek API'
  modelGroups[1].name = 'Unrelated presentation label'
  modelGroups.push({ ...modelGroups[1], id: 'foreign-vision', name: 'DeepSeek API + 自动识图' })
  let snapshot = { revision: 1, routes: new Map([[wrapperRoute, 'deepseek-official']]) }
  const ownership = {
    sourceFor: id => snapshot.routes.get(id),
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    select: (directory, selection) => directory.select(selection),
  }
  const harness = createBrowserHarness({
    modelGroups,
    wrapperRoute,
    current: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    rootHardening: ownership,
  })
  const chip = buttonOf(harness.render())
  assert.equal(chip.props['aria-disabled'], 'false')
  chip.props.onClick()
  await new Promise(setImmediate)
  assert.equal(harness.selections.length, 1)
  assert.equal(harness.selections[0].provider, wrapperRoute)
  assert.equal(harness.selections[0].reasoningEffort, 'high')
  assert.equal(buttonOf(harness.render()).props['aria-pressed'], true)
  snapshot = { revision: 2, routes: new Map() }
  const blocked = buttonOf(harness.render())
  assert.equal(blocked.props['aria-disabled'], 'true')
  blocked.props.onClick()
  assert.equal(harness.selections.length, 1)
})
