import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { inspectDshHostCapabilities } from '../scripts/dsh-host-capabilities.mjs'
import { webRouteRemoteCapability, WEB_ROUTE_REMOTE_CAPABILITY } from '../lib/web-capability-boundary.js'

test('Host capability snapshot reads seams without invoking registrations', () => {
  let registrations = 0
  const attachments = {
    saveImages() {},
    imageLimits: { maxImageDimension: 10_000 },
  }
  const llm = {
    registerAdapter() { registrations += 1 },
    prepareCall() {},
  }
  // Match the real DSH SettingsProvider shape: register() is on the service;
  // get()/watch() are on the SettingsScope returned by a registration.
  const settings = { register() { registrations += 1 } }
  const tools = { register() { registrations += 1 }, execute() {} }
  const jobs = { enqueue() {} }
  const ctx = {
    get(name) {
      return { attachments, llm, settings, tools, jobs }[name]
    },
  }

  const result = inspectDshHostCapabilities(ctx)
  assert.equal(result.batchAttachments, true)
  assert.equal(result.maxImageDimension, true)
  assert.equal(result.adapterRegistration, true)
  assert.equal(result.registrationReplace, 'unknown')
  assert.equal(result.jobs, true)
  assert.equal(result.surfaceReplacement, 'unknown')
  assert.equal(result.settingsLiveNamespace, true)
  assert.equal(result.settingsWebExposure, 'unknown')
  assert.equal(result.prepareCall, true)
  assert.equal(result.toolRegistration, true)
  assert.equal(result.toolExecution, true)
  assert.equal(registrations, 0, 'Host probe must not mutate Host topology')
})

test('SettingsForms plus ConfigEditor satisfy the live namespace capability without writes', () => {
  let calls = 0
  const settings = {
    describe() { calls += 1 },
    configure() { calls += 1 },
  }
  const configEditor = {
    configuration() { calls += 1 },
    edit() { calls += 1 },
  }
  const result = inspectDshHostCapabilities({
    get(name) {
      return { settings, configEditor }[name]
    },
  })
  assert.equal(result.settingsLiveNamespace, true)
  assert.equal(calls, 0, 'Host probe must not read forms or mutate profile configuration')
})

test('registration replace stays unknown when only registerAdapter is observable', () => {
  const result = inspectDshHostCapabilities({
    get(name) {
      return name === 'llm' ? { registerAdapter() {} } : undefined
    },
  })
  assert.equal(result.adapterRegistration, true)
  assert.equal(result.registrationReplace, 'unknown')
})

test('unavailable capability evidence does not become a version-derived assertion', () => {
  const result = inspectDshHostCapabilities({ get() { throw new Error('not mounted') } })
  assert.equal(result.batchAttachments, false)
  assert.equal(result.registrationReplace, false)
  assert.equal(result.surfaceReplacement, 'unknown')
  assert.equal(result.settingsWebExposure, 'unknown')
})

test('retired Doctor HTTP endpoint has no production registrar or remote exception', async () => {
  const [composition, compat] = await Promise.all([
    readFile(new URL('../lib/runtime-composition.js', import.meta.url), 'utf8'),
    readFile(new URL('../lib/dsh-contract-compat.js', import.meta.url), 'utf8'),
  ])
  assert.doesNotMatch(composition, /installDshHostCapabilityDiagnostics/)
  assert.doesNotMatch(compat, /host-capabilities|installDshHostCapabilityDiagnostics/)
  assert.equal(webRouteRemoteCapability('/_dsh/vision-router/host-capabilities', 'GET'),
    WEB_ROUTE_REMOTE_CAPABILITY.LOCAL_ONLY)
})
