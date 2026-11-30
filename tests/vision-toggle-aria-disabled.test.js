// Transient Host blocks must not set the HTML disabled attribute.
// Confirmed session-level prohibitions retain native disabled.
//
// The Host refreshes the model directory while a pointer gesture is in flight.
// A button that flips to disabled between mousedown and mouseup loses the click
// and Chromium keeps dropping it after the control is re-enabled, which reads as
// "the icon is not clickable". The toggle therefore keeps an aria-disabled state,
// stays focusable/clickable, and explains a blocked press through the existing
// toast + title channel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SOURCE = fileURLToPath(new URL('../src/lib/client-presentation-boundary-main.js', import.meta.url))
const BUILD = fileURLToPath(new URL('../lib/client-presentation-boundary-main.js', import.meta.url))

function readToggleSource(file) {
  return readFileSync(file, 'utf8')
}

test('composer Vision toggle keeps aria-disabled instead of the HTML disabled attribute', () => {
  const source = readToggleSource(SOURCE)

  assert.match(
    source,
    /var ariaDisabled = disabled \? 'true' : 'false'/,
    'the toggle must derive an aria-disabled state from the blocked computation',
  )
  assert.match(
    source,
    /'aria-disabled': ariaDisabled/,
    'the toggle must expose aria-disabled',
  )
  assert.doesNotMatch(
    source,
    /\n\s*disabled: disabled,/,
    'the toggle must not set the HTML disabled attribute from transient blocked state',
  )
})

test('a blocked press reports why instead of doing nothing', () => {
  const source = readToggleSource(SOURCE)

  assert.match(
    source,
    /if \(disabled\) \{ announceBlocked\(blockedReason\); return; \}/,
    'a blocked press must reach the handler and announce the reason',
  )
  assert.match(
    source,
    /function announceBlocked\(reason\)/,
    'the toggle must define the blocked-press announcer',
  )
  const blockedBody = source.slice(source.indexOf('function announceBlocked(reason)'))
  assert.match(
    blockedBody,
    /setToast\(function \(previous\)/,
    'the blocked-press announcer must publish through the existing toast channel',
  )
})

test('stale native observations surface the same explanation instead of a silent return', () => {
  const source = readToggleSource(SOURCE)

  assert.match(
    source,
    /nativeBridge\.getSnapshot\(\) !== nativeMount\) \{ announceBlocked\('loading'\); return; \}/,
    'a bridge swap during the press must be announced',
  )
  assert.match(
    source,
    /nativeObservation\.current !== nativeView\.ticket\)\) \{ announceBlocked\('loading'\); return; \}/,
    'a stale observation during the press must be announced',
  )
})

test('chip styling treats aria-disabled as a real blocked state', () => {
  const source = readToggleSource(SOURCE)

  assert.match(
    source,
    /\.vr-vision-toggle\[aria-disabled="true"\]\{cursor:default\}/,
    'the aria-disabled chip must not offer the click cursor',
  )
  assert.match(
    source,
    /\.vr-vision-toggle:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/,
    'the hover fill must not fire on a blocked chip',
  )
  assert.match(
    source,
    /\.vr-vision-toggle\[data-active="true"\]:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/,
    'the active hover fill must not fire on a blocked chip either',
  )
})

test('the built artifact matches the source contract when lib is present', () => {
  if (!existsSync(BUILD)) return
  const built = readToggleSource(BUILD)
  assert.match(built, /'aria-disabled': ariaDisabled/)
  assert.match(built, /disabled: !!permanentBlocked/)
  assert.doesNotMatch(built, /\n\s*disabled: disabled,/)
})
