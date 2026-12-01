import assert from 'node:assert/strict'
import test from 'node:test'

import {
  UNVERIFIED_SESSION_VISION_POLICY,
  resolveSessionVisionModeAuthority,
} from '../lib/session-vision-mode-authority.js'
import { userSessionVisionPolicy } from '../lib/session-vision-policy.js'

const OWNER = Symbol.for('dsh-vision-router.adapter-owner')

function ctx({ settings } = {}) {
  const adapters = new Map([
    ['deepseek-official', { stream() {} }],
    ['openai', { stream() {} }],
    ['deepseek-vision', { stream() {}, [OWNER]: { route: 'deepseek-vision' } }],
  ])
  return {
    llm: {
      registration(provider) {
        const adapter = adapters.get(provider)
        return adapter === undefined ? undefined : { adapter }
      },
    },
    sessionProjections: {
      stateOf(session, key) {
        assert.equal(key, 'modelSelection')
        return session.selectionState
      },
    },
    settings,
    get(name) {
      if (name === 'sessionProjections') return this.sessionProjections
      if (name === 'settings') return settings
      return undefined
    },
  }
}

function agent(provider = 'openai', model = 'm') {
  return {
    session: {
      selectionState: { lastUsed: { provider, model }, pending: null },
      requestHeader() { return { config: { provider, model } } },
    },
  }
}

test('visionOnByDefault off keeps the historical opt-in behaviour', () => {
  const authority = resolveSessionVisionModeAuthority(ctx(), agent(), {})
  assert.equal(authority.enabled, false)
  assert.equal(authority.reason, 'ordinary-route')
})

test('visionOnByDefault turns an ordinary route on when no session policy exists', () => {
  const authority = resolveSessionVisionModeAuthority(ctx(), agent(), { visionOnByDefault: true })
  assert.equal(authority.enabled, true)
  assert.equal(authority.reason, 'default-on')
})

test('visionOnByDefault is read from live Host settings, not only the fallback config', () => {
  const settings = { get: (ns) => (ns === 'vision-router' ? { visionOnByDefault: true } : undefined) }
  const authority = resolveSessionVisionModeAuthority(ctx({ settings }), agent(), {})
  assert.equal(authority.enabled, true)
  assert.equal(authority.reason, 'default-on')
})

test('an explicit per-session OFF outranks visionOnByDefault', () => {
  const authority = resolveSessionVisionModeAuthority(
    ctx(), agent(), { visionOnByDefault: true },
    { sessionPolicy: userSessionVisionPolicy(false) },
  )
  assert.equal(authority.enabled, false)
  assert.equal(authority.reason, 'session-policy')
})

test('an explicit per-session ON still wins and reports session-policy', () => {
  const authority = resolveSessionVisionModeAuthority(
    ctx(), agent(), { visionOnByDefault: false },
    { sessionPolicy: userSessionVisionPolicy(true) },
  )
  assert.equal(authority.enabled, true)
  assert.equal(authority.reason, 'session-policy')
})

test('visionOnByDefault stays fail-closed for an unverified policy read', () => {
  const authority = resolveSessionVisionModeAuthority(
    ctx(), agent(), { visionOnByDefault: true },
    { sessionPolicy: UNVERIFIED_SESSION_VISION_POLICY },
  )
  assert.equal(authority.enabled, false)
  assert.equal(authority.reason, 'unverified-session-policy')
})

test('visionOnByDefault never grants vision when the tool surface is disabled', () => {
  const authority = resolveSessionVisionModeAuthority(ctx(), agent(), {
    visionOnByDefault: true,
    tool: false,
  })
  assert.equal(authority.enabled, false)
  assert.equal(authority.reason, 'ordinary-route')
})

test('a vision-router-owned route keeps its own reason even with the default on', () => {
  const authority = resolveSessionVisionModeAuthority(ctx(), agent('deepseek-vision'), {
    visionOnByDefault: true,
  })
  assert.equal(authority.enabled, true)
  assert.equal(authority.reason, 'vision-router-route')
})
