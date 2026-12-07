import test from 'node:test'
import assert from 'node:assert/strict'

import vm from 'node:vm'
import { readFileSync, existsSync } from 'node:fs'
import fc from 'fast-check'
const SETTINGS_CHUNK = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
import { CAPABILITY_BENCHMARK_CLIENT } from '../lib/vision-capability-benchmark-client.js'
import { REMOTE_SETTINGS_RISK_CLIENT_PRELUDE } from '../lib/remote-settings-risk-confirmation.js'
import {
  REMOTE_SETTINGS_AUTHORIZE_ENDPOINT,
  REMOTE_SETTINGS_PERMISSION,
  createVisionRouterRemoteSettingsHandler,
} from '../lib/remote-settings-bridge.js'

function renderRouting(saved, drafts, writable = true) {
  const updates = [], commits = []
  let i = 0, spec
  const states = [{ general: true }, drafts, undefined, undefined, undefined,
    { status: 'idle' }, { status: 'ready', groups: [], failures: [] },
    { ollama: false, lmstudio: false, developer: false },
    { status: 'ready', capabilities: {}, builtinFallback: [], anonymousRpmPerModel: 2 }]
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useMemo(fn) { return fn() },
    useSyncExternalStore(_subscribe, read) { return read() },
    useState(initial) { const index = i++; return [index in states ? states[index] : initial, next => updates.push([index, next])] },
    useEffect() {}, useRef(current) { return { current } },
  }
  vm.runInNewContext(SETTINGS_CHUNK, {
    window: { __ModuleLoader__: { load(s) { spec = s } }, location: { hostname: '127.0.0.1' } },
    document: { documentElement: { lang: 'en' } },
    navigator: {}, Object, Array, Map, Set, WeakMap, Promise, String, Number, Math, JSON,
    Reflect, Proxy, Symbol, Error, TypeError, console,
    setTimeout() { return 1 }, clearTimeout() {},
  })
  const value = { providers: [{ provider: 'p', model: 'm', fallbacks: [] }], freeFallback: true, ...saved }
  const scope = { subscribe() { return () => {} }, getSnapshot() { return { status: 'ready', writable, value, user: {} } }, async set() {}, async load() {} }
  const component = spec.factory().createSettingsComponent(React, {
    async commitSettingsPlan(_scope, items) {
      commits.push(items)
      return { landed: true, failed: false, landedFields: items.map(item => item.key), failures: [] }
    },
  })
  return { tree: component({ scope }), updates, commits }
}
function nodes(tree, predicate) {
  const found = []
  function walk(node) {
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (!node || typeof node !== 'object') return
    if (predicate(node)) found.push(node)
    walk(node.children)
  }
  walk(tree)
  return found
}
function checkRouting(mode, preference, background, writable) {
  const drafts = { freeFallback: false }
  const h = renderRouting({ routingMode: mode, routingPreference: preference, backgroundBenchmarking: background }, drafts, writable)
  const general = nodes(h.tree, n => n.props?.['data-vr-settings-card'] === 'general')
  assert.equal(general.length, 1)
  const panel = nodes(general, n => n.props?.['data-vr-routing-settings-panel'] === '1')
  assert.equal(panel.length, 1)
  assert.equal(nodes(h.tree, n => n.props?.['data-vr-routing-settings-panel'] === '1').length, 1)
  const groups = nodes(panel, n => n.props?.role === 'group')
  assert.equal(groups.length, 2)
  for (const [index, expected] of [preference, background].entries()) {
    const group = groups[index]
    assert.ok(group.props['aria-label'])
    const buttons = nodes(group, n => n.props?.className === 'vr-routing-choice')
    assert.equal(buttons.length, index === 0 ? 4 : 3)
    assert.equal(buttons.filter(n => n.props['aria-pressed'] === true).length, 1)
    assert.equal(buttons.find(n => n.props['aria-pressed']).props['data-value'], expected)
    for (const button of buttons) assert.equal(button.props.disabled, mode !== 'auto' || !writable)
  }
  const switchNode = nodes(general, n => n.props?.role === 'switch' && n.props?.['aria-label'] === 'Smart model selection')
  assert.equal(switchNode.length, 1)
  assert.equal(switchNode[0].props.checked, mode === 'auto')
  assert.equal(switchNode[0].props.disabled, !writable)
  if (writable) {
    switchNode[0].props.onChange({ target: { checked: mode !== 'auto' } })
    const update = h.updates.find(([index]) => index === 1)
    assert.ok(update)
    const next = update[1](drafts)
    assert.equal(next.routingMode, mode === 'auto' ? 'ordered' : 'auto')
    assert.equal(next.freeFallback, false)
    assert.equal(Object.hasOwn(next, 'backgroundBenchmarking'), false, 'toggling Auto does not authorize profiling')
    assert.equal(h.commits.length, 0, 'no partial writes before Save')
    const staged = renderRouting({ routingMode: mode, routingPreference: preference, backgroundBenchmarking: background }, next, true)
    const save = nodes(staged.tree, n => n.props?.className === 'vr-btn vr-btn-save vr-ia-save')
    assert.equal(save.length, 1)
    assert.equal(save[0].props.disabled, false)
    save[0].props.onClick()
    assert.equal(staged.commits.length, 1)
    assert.deepEqual(Array.from(staged.commits[0], item => item.key).sort(), ['freeFallback', 'routingMode'])
  }
}
test('property: native General routing preserves separate consent, accessible selection and transactional writes', () => {
  fc.assert(fc.property(fc.constantFrom('auto', 'ordered'),
    fc.constantFrom('balanced', 'quality', 'speed', 'local'),
    fc.constantFrom('off', 'local-free', 'all'), fc.boolean(), checkRouting),
  { numRuns: 150, seed: 9501 })
})
test('retired injected routing/IA convergence owner is absent', () => {
  for (const root of ['../src/lib/', '../lib/']) {
    assert.equal(existsSync(new URL(root + 'v2-settings-ia-integration.js', import.meta.url)), false)
  }
})

test('Auto introduction, Benchmark modal, and no-automatic-remote-prompt remain product contracts', () => {
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /AUTO_INTRO_ATTR/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /showAutoIntroOnce/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /已开启 Auto/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /后台测评由「后台补充能力数据」单独控制/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /MODAL_ATTR/)
  assert.match(CAPABILITY_BENCHMARK_CLIENT, /开始能力测评/)
  assert.doesNotMatch(CAPABILITY_BENCHMARK_CLIENT, /快速测评|完整测评/)
  assert.doesNotMatch(REMOTE_SETTINGS_RISK_CLIENT_PRELUDE, /window\.confirm/)
  assert.doesNotMatch(REMOTE_SETTINGS_RISK_CLIENT_PRELUDE, /authorizeAndRefresh/)
})

test('legacy authorize is read-only and normal remote settings remain editable', async () => {
  let revision = 10
  const value = {
    [REMOTE_SETTINGS_PERMISSION]: true,
    routingMode: 'ordered',
    routingPreference: 'balanced',
    backgroundBenchmarking: 'off',
    proxy: '',
    localOllama: { enabled: false },
  }
  const user = {}
  const settings = {
    writable: true,
    describe() {
      return [{
        ns: 'vision-router',
        value: structuredClone(value),
        base: {
          [REMOTE_SETTINGS_PERMISSION]: false,
          routingMode: 'ordered',
          routingPreference: 'balanced',
          backgroundBenchmarking: 'off',
          proxy: '',
          localOllama: { enabled: false },
        },
        user: structuredClone(user),
        revision,
        applies: 'live',
        secrets: [],
      }]
    },
    async mutate(ns, ops, expectedRevision) {
      assert.equal(ns, 'vision-router')
      assert.equal(expectedRevision, revision)
      const op = ops[0]
      if (op.op === 'set') {
        value[op.path[0]] = structuredClone(op.value)
        user[op.path[0]] = structuredClone(op.value)
      } else {
        delete user[op.path[0]]
      }
      revision += 1
    },
  }

  const handler = createVisionRouterRemoteSettingsHandler(settings)
  const before = await handler('describe', {})
  assert.equal(before.value.enabled, true)
  assert.equal(before.value.reason, 'enabled')
  assert.equal(before.value.writable, true)

  const authorized = await handler(REMOTE_SETTINGS_AUTHORIZE_ENDPOINT, { acceptedRisk: true })
  assert.equal(authorized.ok, true)
  assert.equal(authorized.value.enabled, true)
  assert.equal(authorized.value.writable, true)
  assert.equal(authorized.value.view.revision, 10)
  assert.equal(revision, 10, 'legacy authorize must not mutate the local permission')

  let expectedRevision = authorized.value.view.revision
  for (const [field, next] of [
    ['routingMode', 'auto'],
    ['routingPreference', 'quality'],
    ['backgroundBenchmarking', 'local-free'],
  ]) {
    const result = await handler('mutate', {
      ops: [{ op: 'set', path: [field], value: next }],
      expectedRevision,
    })
    assert.equal(result.ok, true, field)
    assert.equal(result.value.enabled, true, field)
    assert.equal(result.value.writable, true, field)
    assert.equal(result.value.view.value[field], next, field)
    assert.equal(result.value.view.user[field], next, field)
    expectedRevision = result.value.view.revision
  }

  assert.equal(value.routingMode, 'auto')
  assert.equal(value.routingPreference, 'quality')
  assert.equal(value.backgroundBenchmarking, 'local-free')
})

test('remote v2 access allows normal network, local-backend and privacy preferences after authorization', async () => {
  let revision = 2
  const value = {
    [REMOTE_SETTINGS_PERMISSION]: true,
    routingMode: 'auto',
    routingPreference: 'balanced',
    backgroundBenchmarking: 'off',
    proxy: '',
    localOllama: { enabled: false },
    desktopScreenshot: false,
  }
  const user = { [REMOTE_SETTINGS_PERMISSION]: true }
  const settings = {
    writable: true,
    describe(options) {
      assert.equal(options?.redactSecrets, true)
      return [{
        ns: 'vision-router',
        value: structuredClone(value),
        user: structuredClone(user),
        revision,
        applies: 'live',
        secrets: [],
      }]
    },
    async mutate(namespace, ops, expectedRevision) {
      assert.equal(namespace, 'vision-router')
      assert.equal(expectedRevision, revision)
      const op = ops[0]
      assert.equal(op.op, 'set')
      value[op.path[0]] = structuredClone(op.value)
      user[op.path[0]] = structuredClone(op.value)
      revision += 1
    },
  }
  const handler = createVisionRouterRemoteSettingsHandler(settings)
  for (const [field, next] of [
    ['proxy', 'http://127.0.0.1:8080'],
    ['localOllama', { enabled: true, baseURL: 'http://127.0.0.1:11434/v1', model: 'x' }],
    ['desktopScreenshot', true],
  ]) {
    const result = await handler('mutate', {
      ops: [{ op: 'set', path: [field], value: next }],
      expectedRevision: revision,
    })
    assert.equal(result.ok, true, field)
    assert.deepEqual(result.value.view.value[field], next, field)
  }
  const consentMutation = await handler('mutate', {
    ops: [{ op: 'set', path: [REMOTE_SETTINGS_PERMISSION], value: false }],
    expectedRevision: revision,
  })
  assert.equal(consentMutation.ok, false)
  assert.equal(consentMutation.error.code, 'bad-request')
})
