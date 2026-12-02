import test from 'node:test'
import assert from 'node:assert/strict'

import {
  V2_SETTINGS_IA_CLIENT,
  V2_SETTINGS_IA_STYLE,
  injectV2SettingsIaIntegration,
} from '../lib/v2-settings-ia-integration.js'
import { VISION_ROUTING_SETTINGS_PRELUDE } from '../lib/vision-routing-settings-prelude.js'
import { CAPABILITY_BENCHMARK_CLIENT } from '../lib/vision-capability-benchmark-client.js'
import { REMOTE_SETTINGS_RISK_CLIENT_PRELUDE } from '../lib/remote-settings-risk-confirmation.js'
import {
  REMOTE_SETTINGS_AUTHORIZE_ENDPOINT,
  REMOTE_SETTINGS_PERMISSION,
  createVisionRouterRemoteSettingsHandler,
} from '../lib/remote-settings-bridge.js'

test('v2 routing controls are visually integrated into General instead of becoming another settings card', () => {
  assert.match(VISION_ROUTING_SETTINGS_PRELUDE, /CHAIN_ROOT = '#vr-vision-backend-chain'/)
  assert.match(VISION_ROUTING_SETTINGS_PRELUDE, /chain\.insertBefore\(panel, chain\.firstChild\)/)
  assert.match(
    V2_SETTINGS_IA_STYLE,
    /\.vr-settings-ia-root #vr-vision-backend-chain > \[data-vr-routing-settings-panel\]\.vr-routing-panel/,
  )
  assert.match(V2_SETTINGS_IA_STYLE, /border:0/)
  assert.match(V2_SETTINGS_IA_STYLE, /background:transparent/)
  assert.doesNotMatch(V2_SETTINGS_IA_STYLE, /display\s*:\s*none[^;]*data-vr-routing-settings-panel/i)
})

test('new IA restores a strong disabled affordance for Ordered-only Auto controls', () => {
  assert.match(
    V2_SETTINGS_IA_STYLE,
    /\[data-vr-routing-settings-panel\][^}]*\.vr-routing-choice:disabled\{[^}]*opacity:\.45;[^}]*cursor:not-allowed/s,
  )
  assert.match(V2_SETTINGS_IA_STYLE, /data-vr-ia-disabled/)
})

test('v2 settings IA integration is scoped, script-backed, and idempotent', () => {
  const html = '<html><head></head><body></body></html>'
  const once = injectV2SettingsIaIntegration(html)
  assert.match(once, /data-vision-router-v2-settings-ia/)
  assert.match(once, /Save or discard the current changes/)
  assert.equal(injectV2SettingsIaIntegration(once), once)
  assert.match(V2_SETTINGS_IA_STYLE, /\.vr-settings-ia-root/)
})

test('mixed save semantics cannot partially apply routing while the React IA has unsaved changes', () => {
  assert.match(V2_SETTINGS_IA_CLIENT, /root\.querySelector\('\.vr-ia-savebar'\)/)
  assert.match(V2_SETTINGS_IA_CLIENT, /event\.preventDefault\(\)/)
  assert.match(V2_SETTINGS_IA_CLIENT, /event\.stopPropagation\(\)/)
  assert.match(V2_SETTINGS_IA_CLIENT, /event\.stopImmediatePropagation/)
  assert.match(V2_SETTINGS_IA_CLIENT, /请先保存或放弃当前修改，再调整模型选择方式/)
  assert.match(V2_SETTINGS_IA_CLIENT, /避免出现部分设置已生效、部分仍未保存/)
})

test('General copy describes Auto as measured reprioritization of a baseline order', () => {
  assert.match(V2_SETTINGS_IA_CLIENT, /负责看图的模型，以及多个模型之间如何选择/)
  assert.match(V2_SETTINGS_IA_CLIENT, /配置基线顺序；Auto会根据已有实测能力临时调整优先级/)
  assert.match(V2_SETTINGS_IA_CLIENT, /没有可靠测评依据时仍保持此顺序/)
  assert.match(V2_SETTINGS_IA_CLIENT, /配置顺序：/)
  assert.match(V2_SETTINGS_IA_CLIENT, /执行顺序：/)
})

test('background profiling copy matches the separate-authority but Auto-only execution contract', () => {
  assert.match(V2_SETTINGS_IA_CLIENT, /后台测评是独立授权，不会因开启Auto自动开启/)
  assert.match(V2_SETTINGS_IA_CLIENT, /后台测评已单独授权，但只在Auto模式下运行/)
  assert.match(V2_SETTINGS_IA_CLIENT, /当前固定顺序不会产生后台测评请求/)
  assert.match(V2_SETTINGS_IA_CLIENT, /云端API可能产生费用/)
})

test('segmented routing controls expose selection state to assistive technology', () => {
  assert.match(V2_SETTINGS_IA_CLIENT, /setAttribute\('role','group'\)/)
  assert.match(V2_SETTINGS_IA_CLIENT, /setAttribute\('aria-label'/)
  assert.match(V2_SETTINGS_IA_CLIENT, /setAttribute\('aria-pressed'/)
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

test('legacy authorize is read-only after local opt-in and normal remote settings remain editable', async () => {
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
