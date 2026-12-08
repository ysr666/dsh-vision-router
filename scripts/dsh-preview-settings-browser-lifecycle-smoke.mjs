import assert from 'node:assert/strict'
import { captureProductUxReview } from './product-ux-review-capture.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dvrRoot = resolve(process.env.DVR_SOURCE_ROOT || join(here, '..'))
const dshRoot = resolve(process.env.DSH_SOURCE_ROOT || '')
if (!process.env.DSH_SOURCE_ROOT) throw new Error('DSH_SOURCE_ROOT is required')

const dshRequire = createRequire(join(dshRoot, 'package.json'))
const webRequire = createRequire(join(dshRoot, 'apps/web/package.json'))
const tsxLoader = pathToFileURL(dshRequire.resolve('tsx')).href
const cli = join(dshRoot, 'apps/cli/src/bin.ts')
const localSettingsPath = '/_dsh/vision-router/local-settings'

function setOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT
  if (!output) return
  appendFileSync(output, `${name}=${String(value).replace(/[\r\n]+/g, ' ')}\n`)
}

function installCurrentPlugin(env) {
  const result = spawnSync(
    process.execPath,
    ['--import', tsxLoader, cli, 'plugin', '--profile', 'web', 'add', `file:${dvrRoot}`],
    { cwd: dshRoot, env, encoding: 'utf8', stdio: 'pipe' },
  )
  if (result.status !== 0) {
    throw new Error([
      `failed to install current dsh-vision-router checkout (exit ${result.status})`,
      result.stdout,
      result.stderr,
    ].filter(Boolean).join('\n'))
  }
}

function waitForReadyLine(child) {
  return new Promise((resolveReady, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`dsh web not ready in 90s; output:\n${output}`)), 90_000)
    const onData = (chunk) => {
      output += chunk.toString()
      const match = /dsh web: (http:\/\/[^\s]+)/.exec(output)
      if (match?.[1]) {
        clearTimeout(timer)
        resolveReady(match[1])
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`dsh web exited early (code ${code}); output:\n${output}`))
    })
  })
}

async function dismissFirstRunOverlays(page) {
  const vrOnboarding = page.locator('.vr-onboarding-backdrop')
  try { await vrOnboarding.waitFor({ state: 'visible', timeout: 5_000 }) } catch (_) {}
  if (await vrOnboarding.isVisible()) {
    await vrOnboarding.locator('.vr-onboarding-secondary').click()
    await vrOnboarding.waitFor({ state: 'hidden', timeout: 15_000 })
  }

  const notice = page.getByRole('dialog', { name: /^(?:Internal Testing Notice|Preview Notice)$/ }).first()
  try { await notice.waitFor({ state: 'visible', timeout: 5_000 }) } catch (_) {}
  if (await notice.isVisible()) {
    await notice.getByRole('button', { name: 'Continue', exact: true }).click()
    await notice.waitFor({ state: 'hidden', timeout: 30_000 })
  }
}

async function openVisionRouterSettings(page) {
  const settings = page.getByRole('button', { name: /^(Settings|设置)$/ })
  if (await settings.isVisible()) {
    await settings.click()
  } else {
    // Newer DSH Web shells moved Settings into the Account menu. Keep the
    // older first-class button path for supported legacy Host versions.
    const accountMenu = page.getByRole('button', { name: /账号菜单|Account menu/i })
    await accountMenu.waitFor({ state: 'visible', timeout: 30_000 })
    await accountMenu.click()
    await page.getByRole('menuitem', { name: /设置|Settings/i }).first().click()
  }

  const dialog = page.getByRole('dialog', { name: /^(Settings|设置)$/ })
  await dialog.waitFor({ state: 'visible', timeout: 15_000 })

  const nav = dialog.getByRole('button', { name: 'Vision Router', exact: true })
  await nav.waitFor({ state: 'visible', timeout: 15_000 })
  assert.equal(await nav.count(), 1, 'Settings must expose exactly one first-class Vision Router section')
  // On alpha.3+ the Settings shell renders a native icon slot.
  if (process.env.DVR_EXPECT_NATIVE_SETTINGS_ICON === '1') {
    const icon = nav.locator('[data-slot="settings.section.icon"] img')
    await icon.waitFor({ state: 'visible', timeout: 15_000 })
    assert.equal(await icon.count(), 1, 'Vision Router must register its native navigation icon exactly once')
    assert.match(await icon.getAttribute('src'), /^data:image\/svg\+xml,/)
    const decoded = await icon.evaluate((image) => image.complete && image.naturalWidth > 0)
    assert.equal(decoded, true, 'Vision Router icon must decode in the real browser')
  }
  await nav.click()

  const root = dialog.locator('[data-vr-settings-ia="1"]')
  await root.waitFor({ state: 'visible', timeout: 15_000 })
  assert.equal(await root.count(), 1, 'Vision Router Settings 2.0 must mount exactly once')
  assert.equal(await root.getAttribute('data-vr-dirty'), '0')
  assert.equal(await root.getAttribute('data-vr-invalid'), '0')
  return { dialog, root }
}

async function openStrategyCard(root) {
  const card = root.locator('[data-vr-settings-card="strategy"], li.vr-ia-plugin-card:has-text("Vision strategy")').first()
  await card.waitFor({ state: 'visible', timeout: 15_000 })
  const header = card.locator('button.vr-ia-plugin-card-header')
  if (await header.count() && (await header.getAttribute('aria-expanded')) !== 'true') await header.click()
  await card.locator('.vr-ia-plugin-card-body').waitFor({ state: 'visible', timeout: 10_000 })
  return card
}

async function strategyControls(card) {
  const structured = card.locator('[data-vr-vision-mode-choice="structured"], .vr-ia-toggle-row:has-text("Structured pre-scan (1+x)") input[type="checkbox"]').first()
  await structured.waitFor({ state: 'attached', timeout: 10_000 })

  return {
    structured,
    depth: async () => {
      const disclosure = card.locator('[data-vr-strategy-expert]')
      if (await disclosure.count() && (await disclosure.getAttribute('open')) === null) await disclosure.locator('summary').click()
      const field = card.locator('.vr-field').filter({ hasText: 'Vision depth' }).first()
      await field.waitFor({ state: 'visible', timeout: 10_000 })
      const select = field.locator('select').first()
      await select.waitFor({ state: 'visible', timeout: 10_000 })
      return select
    },
  }
}

async function captureFailure(page, stage, error, diagnostics) {
  const payload = {
    stage,
    error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack?.slice(0, 8_000) } : String(error),
    diagnostics,
  }
  if (page) {
    try {
      payload.page = await page.evaluate(() => ({
        url: location.href,
        title: document.title,
        bodyText: (document.body?.innerText || '').slice(0, 16_000),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).map((dialog) => ({
          ariaLabel: dialog.getAttribute('aria-label'),
          text: (dialog.textContent || '').slice(0, 8_000),
        })),
      }))
    } catch (_) {}
    if (process.env.SMOKE_SCREENSHOT_PATH) {
      try { await page.screenshot({ path: process.env.SMOKE_SCREENSHOT_PATH, fullPage: true }) } catch (_) {}
    }
  }
  if (process.env.SMOKE_DIAGNOSTIC_PATH) {
    try { writeFileSync(process.env.SMOKE_DIAGNOSTIC_PATH, `${JSON.stringify(payload, null, 2)}\n`) } catch (_) {}
  }
}

const rootDir = mkdtempSync(join(tmpdir(), 'dvr-settings-browser-smoke-'))
const workspacePath = join(rootDir, 'workspace')
mkdirSync(workspacePath)
const env = {
  ...process.env,
  DSH_HOME: join(rootDir, '.dsh'),
  DSH_AGENTS_HOME: join(rootDir, '.agents'),
  DEEPSEEK_API_KEY: ['keyless', 'dvr', 'settings-smoke', 'no-call'].join('-'),
  TSX_TSCONFIG_PATH: join(dshRoot, 'tsconfig.json'),
}

let child
let browser
let page
let hostOutput = ''
let stage = 'resolve-playwright'
const diagnostics = []

try {
  const playwright = webRequire('playwright')
  const chromium = playwright?.chromium
  if (!chromium || typeof chromium.launch !== 'function' || typeof chromium.executablePath !== 'function') {
    throw new Error('Playwright chromium API is unavailable from @deepseek-ai/dsh-web-frontend')
  }
  const chromiumPath = process.env.DVR_SMOKE_CHROMIUM_PATH || chromium.executablePath()
  if (!existsSync(chromiumPath)) {
    throw new Error(`Chromium executable does not exist: ${chromiumPath}`)
  }

  stage = 'plugin-install'
  installCurrentPlugin(env)

  stage = 'host-start'
  child = spawn(
    process.execPath,
    ['--import', tsxLoader, cli, 'web', '--no-open', '--port', '0'],
    { cwd: rootDir, env, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const recordHostOutput = (chunk) => {
    hostOutput = `${hostOutput}${chunk.toString()}`.slice(-32_000)
  }
  child.stdout?.on('data', recordHostOutput)
  child.stderr?.on('data', recordHostOutput)
  const readyUrl = await waitForReadyLine(child)

  stage = 'browser-launch'
  browser = await chromium.launch({ headless: true, executablePath: chromiumPath })
  const context = await browser.newContext({ locale: 'en-US' })
  page = await context.newPage()
  page.on('pageerror', (error) => diagnostics.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.push(`console error: ${message.text()}`)
  })
  page.on('request', (request) => {
    if (request.url().includes(localSettingsPath)) diagnostics.push(`settings request: ${request.method()} ${request.url()}`)
  })
  page.on('response', (response) => {
    if (response.url().includes(localSettingsPath)) diagnostics.push(`settings response: ${response.status()} ${response.url()}`)
  })
  page.on('requestfailed', (request) => {
    if (request.url().includes(localSettingsPath)) {
      diagnostics.push(`settings request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText || 'unknown'}`)
    }
  })

  stage = 'open-page'
  await page.goto(readyUrl, { waitUntil: 'domcontentloaded' })
  await dismissFirstRunOverlays(page)

  stage = 'settings-mount'
  let { dialog, root } = await openVisionRouterSettings(page)

  stage = 'wallpaper-token-interop'
  const glass = await root.evaluate(el => {
    const oldBg=el.style.getPropertyValue('--dsw-alias-bg-layer-2'),oldBlur=el.style.getPropertyValue('--dsw-mask-blur');
    el.style.setProperty('--dsw-alias-bg-layer-2','rgba(0,0,0,0.08)');
    el.style.setProperty('--dsw-mask-blur','blur(16px)');
    const dialog=document.createElement('dialog');dialog.className='vr-ia-model-picker vr-owned-benchmark-dialog';el.appendChild(dialog);
    try{dialog.showModal();const surface=getComputedStyle(dialog),mask=getComputedStyle(dialog,'::backdrop');return {background:surface.backgroundColor,mask:mask.backgroundColor,blur:mask.backdropFilter||mask.webkitBackdropFilter};}
    finally{dialog.close();dialog.remove();if(oldBg)el.style.setProperty('--dsw-alias-bg-layer-2',oldBg);else el.style.removeProperty('--dsw-alias-bg-layer-2');if(oldBlur)el.style.setProperty('--dsw-mask-blur',oldBlur);else el.style.removeProperty('--dsw-mask-blur');}
  });
  assert.ok(glass.background.startsWith('rgb('),'dialog must stay opaque when Host background becomes translucent')
  assert.ok(glass.blur.includes('blur('),'modal backdrop must retain blur')
  assert.notEqual(glass.mask,'rgba(0, 0, 0, 0)','modal backdrop must dim the page')
  const disclosures=await root.locator('.vr-settings-disclosure').evaluateAll(nodes=>nodes.map(node=>{const s=getComputedStyle(node),arrow=getComputedStyle(node,'::before');return [s.fontSize,s.lineHeight,s.fontWeight,s.minHeight,s.gap,arrow.width,arrow.height]}))
  assert.ok(disclosures.length>=4,'home plus data-flow disclosure must use the common style')
  for(const disclosure of disclosures)assert.deepEqual(disclosure,disclosures[0])

  stage = 'settings-edit'
  let strategy = await openStrategyCard(root)
  let controls = await strategyControls(strategy)
  assert.equal(await controls.structured.isChecked(), false, 'structured pre-scan must start at the default false value')
  await controls.structured.click()
  const depth = await controls.depth()
  assert.equal(await depth.inputValue(), 'standard', 'vision depth must start at the default standard value')
  await depth.selectOption('fast')
  assert.equal(await root.getAttribute('data-vr-dirty'), '1', 'editing Settings must mark the IA dirty')

  stage = 'settings-save'
  const save = root.locator('[data-vr-save-page="strategy"] button.vr-ia-save')
  assert.equal(await root.locator('[data-vr-settings-save-dock]').count(),1,'only one save dock is mounted')
  assert.equal(await root.locator('[data-vr-settings-save-dock]').evaluate(el=>getComputedStyle(el).position),'sticky')
  await save.waitFor({ state: 'visible', timeout: 10_000 })
  assert.equal(await save.isEnabled(), true, 'strategy save must be enabled for a valid dirty edit')
  await save.click()
  await page.waitForFunction(() => {
    const mounted = document.querySelector('[data-vr-settings-ia="1"]')
    return mounted?.getAttribute('data-vr-dirty') === '0'
  }, undefined, { timeout: 15_000 })
  // The new homepage keeps vision mode visible after save. A legacy card may collapse.
  if (await strategy.getAttribute('data-vr-settings-card') === 'strategy') {
    assert.equal(await strategy.locator('.vr-ia-plugin-card-header').getAttribute('aria-expanded'), 'true')
    assert.equal(await controls.structured.isChecked(), true)
  } else assert.equal(await strategy.locator('button.vr-ia-plugin-card-header').getAttribute('aria-expanded'), 'false')

  stage = 'settings-reload'
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissFirstRunOverlays(page)

  stage = 'settings-readback'
  ;({ dialog, root } = await openVisionRouterSettings(page))
  strategy = await openStrategyCard(root)
  controls = await strategyControls(strategy)
  assert.equal(await controls.structured.isChecked(), true, 'structured pre-scan must persist through a real Host/browser reload')
  const reloadedDepth = await controls.depth()
  assert.equal(await reloadedDepth.inputValue(), 'fast', 'vision depth must persist through a real Host/browser reload')
  assert.equal(await root.getAttribute('data-vr-dirty'), '0')
  assert.equal(await root.getAttribute('data-vr-invalid'), '0')

  // Exercise the actual per-card Save path, not just the Host config schema.
  // A new field must belong to the General card's save allowlist.
  async function defaultVisionControls(root) {
    const card = root.locator('[data-vr-settings-card="general"], li.vr-ia-plugin-card:has(.vr-ia-plugin-card-name:text-is("General"))').first()
    const header = card.locator('button.vr-ia-plugin-card-header')
    await header.waitFor({ state: 'visible', timeout: 15_000 })
    if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click()
    const row = card.locator('.vr-ia-toggle-row').filter({ hasText: 'Vision on by default for new native-image sessions' })
    await row.waitFor({ state: 'visible', timeout: 15_000 })
    assert.equal(await row.count(), 1)
    return { card, checkbox: row.locator('input[type="checkbox"]') }
  }

  stage = 'default-vision-setting-enable'
  let general = await defaultVisionControls(root)
  assert.equal(await general.checkbox.isChecked(), false, 'default Vision must be opt-in')
  await general.checkbox.check()
  assert.equal(await root.getAttribute('data-vr-dirty'), '1')
  let generalSave = root.locator('[data-vr-save-page="general"] button.vr-ia-save')
  assert.equal(await generalSave.isEnabled(), true, 'General Save must own visionOnByDefault')
  await generalSave.click()
  await page.waitForFunction(() => document.querySelector('[data-vr-settings-ia="1"]')?.getAttribute('data-vr-dirty') === '0', undefined, { timeout: 15_000 })

  stage = 'default-vision-setting-readback'
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissFirstRunOverlays(page)
  ;({ dialog, root } = await openVisionRouterSettings(page))
  general = await defaultVisionControls(root)
  assert.equal(await general.checkbox.isChecked(), true, 'saved default Vision must survive browser reload')
  await general.checkbox.uncheck()
  generalSave = root.locator('[data-vr-save-page="general"] button.vr-ia-save')
  assert.equal(await generalSave.isEnabled(), true)
  await generalSave.click()
  await page.waitForFunction(() => document.querySelector('[data-vr-settings-ia="1"]')?.getAttribute('data-vr-dirty') === '0', undefined, { timeout: 15_000 })

  stage = 'default-vision-setting-disabled-readback'
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissFirstRunOverlays(page)
  ;({ dialog, root } = await openVisionRouterSettings(page))
  general = await defaultVisionControls(root)
  assert.equal(await general.checkbox.isChecked(), false, 'disabled default Vision must also persist')

  if (process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH) {
    await captureProductUxReview(page, process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH, async () => {
      const settingsDialog=page.getByRole('dialog', {name:/^(Settings|设置)$/})
      if (await settingsDialog.isVisible()) {
        await settingsDialog.getByRole('button', {name:'Vision Router',exact:true}).click()
        await settingsDialog.locator('[data-vr-settings-ia="1"]').waitFor({state:'visible'})
      } else await openVisionRouterSettings(page)
    })
  }
  const pageErrors = diagnostics.filter((line) => line.startsWith('pageerror:'))
  assert.deepEqual(pageErrors, [], `Settings lifecycle emitted browser page errors:\n${pageErrors.join('\n')}`)
  const localSettingsGets = diagnostics.filter((line) => line.startsWith('settings request: GET '))
  const localSettingsPosts = diagnostics.filter((line) => line.startsWith('settings request: POST '))
  const expectedDshVersion = process.env.DSH_EXPECTED_VERSION || 'unknown'
  if (expectedDshVersion.startsWith('0.1.7')) {
    assert.ok(localSettingsGets.length >= 2, '0.1.7 lifecycle must read local settings before and after browser reload')
    assert.ok(localSettingsPosts.length >= 1, '0.1.7 lifecycle must persist edits through the Host local-settings transport')
  }

  console.log(JSON.stringify({
    ok: true,
    dsh: expectedDshVersion,
    settingsSection: 'vision-router',
    structuredVisionBootstrap: true,
    defaultVisionSettingEnabledAndDisabledReadback: true,
    visionDepth: 'fast',
    reloaded: true,
    localSettingsGets: localSettingsGets.length,
    localSettingsPosts: localSettingsPosts.length,
  }))
  setOutput('status', 'pass')
} catch (error) {
  setOutput('status', 'fail')
  setOutput('stage', stage)
  setOutput('detail', error instanceof Error ? error.message : String(error))
  if (hostOutput.trim()) diagnostics.push(`host output tail:\n${hostOutput.slice(-24_000)}`)
  await captureFailure(page, stage, error, diagnostics)
  throw error
} finally {
  try { await browser?.close() } catch (_) {}
  if (child && child.exitCode === null) {
    try { child.kill('SIGTERM') } catch (_) {}
    await new Promise((resolveDone) => {
      const timer = setTimeout(resolveDone, 5_000)
      child.once('exit', () => { clearTimeout(timer); resolveDone() })
    })
  }
  rmSync(rootDir, { recursive: true, force: true })
}
