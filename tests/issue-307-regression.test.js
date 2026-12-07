import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

function requireSource(relative) {
  return readFileSync(new URL(relative, import.meta.url), 'utf8')
}


import {
  SETTINGS_NUMBER_META,
  parseSettingsNumber,
} from '../lib/settings-number-contract.js'
import {
  formatVisionTurnGuard,
  installVisionLimitDiagnostics,
  resolveVisionLimitDiagnostics,
} from '../lib/vision-limit-diagnostics.js'
import {
  formatDoctorVisionLimits,
  parseVisionLimitLog,
} from '../lib/doctor-vision-limits.js'

test('issue 307: vision task timeout default is coherent across public, legacy, and local fallback layers', () => {
  const publicConfig = requireSource('../lib/public-config.js')
  const core = requireSource('../index.js')
  const client = requireSource('../lib/client.js')
  const stabilizer = requireSource('../lib/local-vision-stabilizer.js')
  assert.equal(publicConfig.includes("'visionTaskTimeoutMs',"), true)
  assert.equal(publicConfig.includes('z.number().step(1000).min(1000).max(180000).default(120000)'), true)
  assert.equal(core.includes("visionTaskTimeoutMs: z.number().step(1).min(1000).max(180000).default(120000)"), true)
  const getterStart = core.indexOf('const visionTaskTimeoutMs = () => {')
  const getterEnd = core.indexOf('const ocrBudgetMs = () => {', getterStart)
  assert.ok(getterStart >= 0 && getterEnd > getterStart)
  assert.equal(core.slice(getterStart, getterEnd).includes('? value : 120000'), true)
  assert.equal(client.includes('一次识图任务（含全部 provider、回退与重试）共享的总时限；默认 120000。'), true)
  assert.equal(client.includes('One vision task (all providers, fallbacks and retries) shares this wall-clock budget; default 120000.'), true)
  assert.equal(stabilizer.includes('positive(value.visionTaskTimeoutMs, 120000)'), true)
})

test('issue 307: numeric client contract matches the final public timeout steps', () => {
  assert.deepEqual(SETTINGS_NUMBER_META.visionTaskTimeoutMs, { min: 1000, max: 180000, step: 1000 })
  assert.deepEqual(parseSettingsNumber('visionTaskTimeoutMs', 180000), { value: 180000 })
  assert.equal(parseSettingsNumber('visionTaskTimeoutMs', 181000), undefined)
  assert.equal(parseSettingsNumber('visionTaskTimeoutMs', 120500), undefined)

  // Core timeout/OCR schemas intentionally remain step(1); issue #307 must not
  // accidentally widen the 1000ms step requirement beyond the public task cap.
  assert.deepEqual(parseSettingsNumber('timeoutMs', 120500), { value: 120500 })
  assert.deepEqual(parseSettingsNumber('ocrTimeoutMs', 30500), { value: 30500 })
  assert.deepEqual(parseSettingsNumber('visionTurnBudgetMs', 180000), { value: 180000 })
  assert.equal(parseSettingsNumber('visionTurnBudgetMs', 180500), undefined)
})

test('issue 307: runtime diagnostics preserve budget semantics while exposing limit and source', async () => {
  const settings = {
    get(ns) {
      assert.equal(ns, 'vision-router')
      return { visionTaskTimeoutMs: 120000, visionTurnBudgetMs: 180000 }
    },
    describe() {
      return [{
        ns: 'vision-router',
        value: { visionTaskTimeoutMs: 120000, visionTurnBudgetMs: 180000 },
        base: {},
        user: { visionTurnBudgetMs: 180000 },
      }]
    },
  }
  let registeredTool
  let preStep
  const warnings = []
  const ctx = {
    get(name) { return name === 'settings' ? settings : undefined },
    tools: { register(def) { registeredTool = def } },
    on(event, handler) { if (event === 'agent/pre-step') preStep = handler },
  }
  const resolved = resolveVisionLimitDiagnostics(ctx, {})
  assert.deepEqual(resolved, {
    taskTimeoutMs: 120000,
    turnBudgetMs: 180000,
    taskSource: 'default',
    turnSource: 'user',
  })

  const wrapped = installVisionLimitDiagnostics(ctx, {}, { warn(...args) { warnings.push(args) } })
  wrapped.tools.register({
    name: 'vision_describe',
    async execute() { return JSON.stringify({ ok: false, code: 'VISION_TURN_BUDGET_EXCEEDED' }) },
  })
  wrapped.on('agent/pre-step', async () => ({
    messages: [{
      id: 'vision-router-structured-guard-stop-7',
      content: [{ type: 'text', text: '本轮视觉总时间预算已耗尽。不要再调用视觉工具。' }],
    }],
  }))

  const session = {}
  const decision = await preStep({ agent: { session }, turn: 7 }, undefined)
  await registeredTool.execute({}, { agent: { session } })
  await registeredTool.execute({}, { agent: { session } })
  assert.equal(warnings.length, 1, 'exhaustion is logged once per pre-step turn even when tool exec has no turn field')
  assert.equal(warnings[0].includes(180000), true)
  assert.equal(warnings[0].includes('7'), true)

  const guard = decision.messages[0].content[0].text
  assert.match(guard, /时间上限（180 秒）/)
  assert.match(guard, /默认配置为“不限制”/)
  assert.match(formatVisionTurnGuard(180000), /时间上限（180 秒）/)

  await preStep({ agent: { session }, turn: 8 }, undefined)
  await registeredTool.execute({}, { agent: { session } })
  assert.equal(warnings.length, 2, 'the next pre-step turn owns a fresh exhaustion diagnostic')
})

test('issue 307: doctor parses the effective limit line and warns only for explicit positive turn caps', () => {
  const limits = parseVisionLimitLog([
    '[INFO] vision-router: effective vision limits taskTimeoutMs=120000 taskSource=default turnBudgetMs=180000 turnSource=user',
    '[WARN] vision-router: vision turn deadline exhausted turn=9 budgetMs=180000 elapsedMs=180143',
  ].join('\n'))
  assert.equal(limits.taskTimeoutMs, 120000)
  assert.equal(limits.turnBudgetMs, 180000)
  assert.equal(limits.turnSource, 'user')
  assert.equal(limits.explicitTurnLimit, true)
  assert.deepEqual(limits.latestExhaustion, { turn: '9', budgetMs: 180000, elapsedMs: 180143 })
  const lines = formatDoctorVisionLimits(limits)
  assert.equal(lines.some((line) => line === 'Vision task timeout: 120s (default)'), true)
  assert.equal(lines.some((line) => line === 'Vision turn deadline: 180s (user)'), true)
  assert.equal(lines.some((line) => line.startsWith('WARN:')), true)

  const unlimited = parseVisionLimitLog('[INFO] vision-router: effective vision limits taskTimeoutMs=120000 taskSource=default turnBudgetMs=0 turnSource=default')
  assert.equal(unlimited.explicitTurnLimit, false)
  assert.equal(formatDoctorVisionLimits(unlimited).some((line) => line.startsWith('WARN:')), false)
})

test('issue 307: numeric validation belongs to native Settings, not a legacy injected decorator', () => {
  const chunk = requireSource('../lib/client.settings.js')
  assert.match(chunk, /function numberRun\(/)
  assert.doesNotMatch(chunk, /data-vision-router-settings-limit-hardening/)
})
