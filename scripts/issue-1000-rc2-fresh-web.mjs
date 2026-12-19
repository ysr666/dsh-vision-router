/**
 * Issue #1000: exact-release fresh Web onboarding characterization.
 * Run only with --run (see docs/architecture/host-native-rc2-web-fixture.md).
 * Does not use a personal profile, submit prompts, or open a visible browser.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (!process.argv.includes('--run')) {
  console.error('Opt in with --run. See docs/architecture/host-native-rc2-web-fixture.md.')
  process.exit(2)
}
const expectedHost = '0.3.0-rc.2'
const dsh = process.env.DSH_CLI ?? 'dsh'
const dvrRoot = resolve(process.env.DVR_SOURCE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const requirePlaywright = createRequire(process.env.DSH_SOURCE_ROOT
  ? join(resolve(process.env.DSH_SOURCE_ROOT), 'apps/web/package.json')
  : import.meta.url)
const { chromium } = requirePlaywright('playwright')
const chromiumPath = process.env.DVR_SMOKE_CHROMIUM_PATH ?? chromium.executablePath()
const scratch = await mkdtemp(join(tmpdir(), 'dvr-1000-rc2-web-'))
const abort = new AbortController()
const onSignal = () => abort.abort()
process.once('SIGINT', onSignal)
process.once('SIGTERM', onSignal)

function envFor(dir) {
  const home = join(dir, 'home')
  return {
    PATH: process.env.PATH ?? '',
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    DSH_HOME: join(home, '.dsh'),
    DSH_AGENTS_HOME: join(home, '.dsh-agents'),
    TMPDIR: dir, TMP: dir, TEMP: dir,
    LANG: 'en_US.UTF-8',
    CI: 'true',
  }
}

function scrub(text) {
  return String(text ?? '')
    .replace(/([?&]token=)[^\s)"&]+/g, '$1[redacted]')
    .replace(/(Authorization:\s*(?:Bearer\s+)?)\S+/gi, '$1[redacted]')
    .replaceAll(scratch, '<fixture>')
}

const keylessPackage = 'dvr-fixture-keyless-host-native'
const keylessRoute = 'fixture-native-keyless'
const emptyPackage = 'dvr-fixture-empty-host-native'
const emptyRoute = 'fixture-native-empty'
async function installKeylessFixture(profile, empty) {
  // Either catalog-positive or a dormant route with no models. Neither can infer.
  const packageName = empty ? emptyPackage : keylessPackage
  const route = empty ? emptyRoute : keylessRoute
  const model = empty ? null : { provider: route, id: 'catalog-only', name: 'Catalog only', inputModalities: ['text'] }
  const dir = join(profile, 'node_modules', packageName)
  await mkdir(dir)
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    name: packageName,
    version: '1.0.0',
    type: 'module',
    exports: './index.mjs',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }))
  await writeFile(join(dir, 'cordis.patch.yml'), `- insert:
    - name: ${packageName}
      id: ${packageName}
`)
  await writeFile(join(dir, 'index.mjs'), `export const inject = ['llm']
export function apply(ctx) {
  const route = ${JSON.stringify(route)}
  const model = ${JSON.stringify(model)}
  const requireModel = () => {
    if (model === null) throw new Error('Dormant fixture has no model')
    return model
  }
  const noInference = async function* () { throw new Error('Fixture forbids model inference') }
  ctx.llm.registerAdapter([route], {
    providerInfo: id => ({ id, name: ${JSON.stringify(empty ? 'Fixture dormant native provider' : 'Fixture keyless provider')} }),
    providerRetryPolicy: () => undefined,
    listModels: async () => model === null ? [] : [model],
    resolveModel: async () => requireModel(),
    prepareCall: async () => ({ model: requireModel(), stream: noInference }),
    imageRequestPricing: () => undefined,
    imageRequestTarget: (_p, _m, image) => ({ width: image.width, height: image.height, maxBytes: image.bytes }),
    stream: noInference,
  })
}
`)
  return packageName
}

const cases = process.argv.includes('--empty-provider-control')
  ? ['host-empty-provider-control']
  : ['pure', 'dvr-default', 'dvr-disabled-backends', 'dvr-explicit-dormant', 'host-keyless-control']
async function seedProfile(env, scenario) {
  if (scenario === 'pure') return
  const profile = join(env.DSH_HOME, 'profiles', 'web')
  const modules = join(profile, 'node_modules')
  await mkdir(modules, { recursive: true })
  const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
  const dependencies = {}
  if (scenario === 'host-keyless-control' || scenario === 'host-empty-provider-control') {
    const bundle = await installKeylessFixture(profile, scenario === 'host-empty-provider-control')
    bundles.push(bundle)
    dependencies[bundle] = '1.0.0'
  } else {
    await symlink(dvrRoot, join(modules, 'dsh-vision-router'), 'junction')
    const dvr = JSON.parse(await readFile(join(dvrRoot, 'package.json'), 'utf8'))
    await readFile(join(dvrRoot, 'lib/public-entry.js'))
    bundles.push('dsh-vision-router')
    dependencies['dsh-vision-router'] = dvr.version
    // Never run background model benchmarks in the fixture, in any scenario.
    const lines = ["- id: vision-router", "  config:", "    backgroundBenchmarking: 'off'"]
    if (scenario !== 'dvr-default') {
      lines.push(
        '    freeFallback: false',
        '    autoWrapProviders: false',
        '    providers: []',
        '    httpProviders: []',
        '    localOnlyVision: true',
        '    localOllama: { enabled: false }',
        '    localLmStudio: { enabled: false }',
        scenario === 'dvr-explicit-dormant'
          ? '    wrappedProviders: [{ provider: fixture-absent-source, models: [fictional-model] }]'
          : '    wrappedProviders: []',
      )
    }
    await writeFile(join(profile, 'cordis.patch.yml'), lines.join('\n') + '\n')
  }
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'dvr-1000-web-fixture', private: true, dependencies, dsh: { profile: { bundles } },
  }, null, 2))
}

function awaitWeb(child) {
  return new Promise((ok, fail) => {
    let output = ''
    const timer = setTimeout(() => settle(fail, 'Web ready timeout'), 35000)
    const onData = chunk => {
      output = (output + chunk.toString('utf8')).slice(-24000)
      const match = /dsh web:\s+(http:\/\/127\.0\.0\.1:\d+[^\s]*)/i.exec(output)
      if (match) settle(ok, match[1], true)
    }
    const onClose = code => settle(fail, 'Web exited before ready: ' + code)
    const onError = error => settle(fail, error.message)
    const onAbort = () => settle(fail, 'Interrupted')
    function settle(fn, value, ready = false) {
      clearTimeout(timer)
      child.stdout.off('data', onData)
      child.stderr.off('data', onData)
      child.off('exit', onClose)
      child.off('error', onError)
      abort.signal.removeEventListener('abort', onAbort)
      child.stdout.resume()
      child.stderr.resume()
      fn(ready ? value : new Error(scrub(`${value}\n${output.slice(-1500)}`)))
    }
    if (abort.signal.aborted) return onAbort()
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.once('exit', onClose)
    child.once('error', onError)
    abort.signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  const closed = once(child, 'exit')
  const hardStop = setTimeout(() => child.kill('SIGKILL'), 3000)
  try { child.kill('SIGTERM'); await closed } finally { clearTimeout(hardStop) }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function runCase(scenario) {
  abort.signal.throwIfAborted()
  const dir = join(scratch, scenario)
  const env = envFor(dir)
  await mkdir(env.HOME, { recursive: true })
  await seedProfile(env, scenario)
  // DSH starts here with zero credential env vars and an empty, case-specific home.
  const child = spawn(dsh, ['web', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
    cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  let browser
  try {
    const url = await awaitWeb(child)
    const origin = new URL(url).origin
    browser = await chromium.launch({
      executablePath: chromiumPath,
      headless: true,
      env,
      args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'],
      timeout: 20000,
    })
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' })
    let unexpectedBrowserNetwork = 0
    let forbiddenInferenceRequests = 0
    await context.route('**/*', route => {
      const target = new URL(route.request().url())
      if (target.origin !== origin) {
        unexpectedBrowserNetwork++
        return route.abort()
      }
      if (/\/(?:prompt|followup|sendMessage|benchmark|generate|completion)(?:\/|$)/i.test(target.pathname)) {
        forbiddenInferenceRequests++
        return route.abort()
      }
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    let pageErrors = 0
    let routes, catalog
    page.on('pageerror', () => { pageErrors++ })
    page.on('response', async response => {
      const path = new URL(response.url()).pathname
      if (path !== '/api/llm/listProviders' && path !== '/api/models/catalog') return
      try {
        const envelope = (await response.json()).result
        if (envelope?.ok !== true) return
        if (path === '/api/llm/listProviders' && Array.isArray(envelope.value)) {
          routes = envelope.value.map(row => row.id).sort()
        } else if (path === '/api/models/catalog' && Array.isArray(envelope.value?.groups)) {
          catalog = envelope.value.groups.map(group => [group.id, group.models.length]).sort()
        }
      } catch {}
    })
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
    assert.equal(response?.status(), 200)
    const preview = page.getByRole('dialog', { name: 'Preview Notice', exact: true })
    const dvrOnboarding = page.locator('.vr-onboarding-backdrop')
    const hostOnboarding = page.getByRole('dialog', { name: 'Get started', exact: true })
    if (scenario.startsWith('dvr-')) {
      await dvrOnboarding.waitFor({ state: 'visible' })
      // Use the real product action: do not force-click under a different overlay.
      await dvrOnboarding.locator('.vr-onboarding-secondary').click()
      await dvrOnboarding.waitFor({ state: 'hidden' })
    }
    await preview.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
    const sawPreview = await preview.isVisible()
    if (sawPreview) await preview.getByRole('button', { name: 'Continue', exact: true }).click()
    const until = Date.now() + 8000
    while ((!routes || !catalog) && Date.now() < until && !abort.signal.aborted) await sleep(100)
    assert.ok(routes && catalog, `${scenario}: live registry and model catalog must both settle`)
    await hostOnboarding.waitFor({ state: 'visible', timeout: 3500 }).catch(() => {})
    const getStarted = await hostOnboarding.isVisible()
    assert.equal(forbiddenInferenceRequests, 0, 'fixture must not send inference requests')
    assert.equal(pageErrors, 0, 'fixture page must render without exceptions')

    // Validate baselines/controls. The DVR current miss is characterization,
    // never a passing product contract and never a premise for deleting routes.
    if (scenario === 'pure') {
      assert.ok(getStarted, 'pure Host must show official missing-credentials onboarding')
      assert.deepEqual(catalog, [], 'pure no-credential Host must expose no models')
    }
    if (scenario === 'host-keyless-control') {
      assert.ok(!getStarted && catalog.some(([id, n]) => id === keylessRoute && n === 1),
        'Host should accept legitimate keyless catalog reachability')
    }
    if (scenario === 'host-empty-provider-control') {
      // Measure the prompt, never require it to stay hidden if Host fixes readiness.
      assert.ok(sawPreview, 'the real Preview Notice must render')
      assert.deepEqual(routes, ['deepseek-account', 'deepseek-official', emptyRoute])
      assert.deepEqual(catalog, [], 'dormant route must not contribute a selectable model')
      assert.equal(unexpectedBrowserNetwork, 0)
    }
    if (scenario.startsWith('dvr-')) {
      assert.ok(routes.includes('vision-http') && routes.includes('deepseek-vision'), 'DVR must have actually mounted')
    }
    if (scenario === 'dvr-explicit-dormant') {
      assert.ok(routes.includes('fixture-absent-source-vision'), 'dormant identity must remain registered')
    }

    return { scenario, httpStatus: response.status(), sawPreview, getStarted, liveRoutes: routes, catalog, unexpectedBrowserNetwork, forbiddenInferenceRequests, pageErrors }
  } finally {
    try { await browser?.close() } finally { await stopChild(child) }
  }
}

try {
  const env = envFor(scratch)
  await mkdir(env.HOME)
  const version = spawnSync(dsh, ['--version'], { cwd: scratch, env, encoding: 'utf8', timeout: 15000, windowsHide: true })
  assert.equal(version.status, 0, 'Set DSH_CLI to the executable of packaged DSH 0.3.0-rc.2')
  assert.equal(version.stdout.trim(), expectedHost, 'use the exact installed 0.3.0-rc.2, not a nearby release')
  const report = []
  for (const scenario of cases) {
    try { report.push(await runCase(scenario)) }
    catch (error) {
      report.push({ scenario, error: scrub(error.message) })
      process.exitCode = 1
    }
  }
  console.log(JSON.stringify({ host: expectedHost, noCredentials: true, backgroundBenchmarks: false, report }, null, 2))
} finally {
  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)
  await rm(scratch, { recursive: true, force: true })
}
