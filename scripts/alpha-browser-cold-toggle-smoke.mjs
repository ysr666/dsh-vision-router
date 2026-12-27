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

function setOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT
  if (!output) return
  appendFileSync(output, `${name}=${String(value).replace(/[\r\n]+/g, ' ')}\n`)
}

function waitForReadyLine(child) {
  return new Promise((resolveReady, reject) => {
    let output = ''
    const timer = setTimeout(() => {
      reject(new Error(`dsh web not ready in 90s; output:\n${output}`))
    }, 90_000)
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

function installCurrentPlugin(env) {
  const result = spawnSync(
    process.execPath,
    ['--import', tsxLoader, cli, 'plugin', '--profile', 'web', 'add', `file:${dvrRoot}`],
    {
      cwd: dshRoot,
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    },
  )
  if (result.status !== 0) {
    throw new Error([
      `failed to install current dsh-vision-router checkout (exit ${result.status})`,
      result.stdout,
      result.stderr,
    ].filter(Boolean).join('\n'))
  }
}

function classifyBrowserLaunch(message) {
  if (/executable.*(?:doesn['’]?t exist|not found)|ENOENT/i.test(message)) return 'browser-executable-missing'
  if (/error while loading shared libraries|cannot open shared object file/i.test(message)) return 'browser-missing-library'
  if (/sandbox|No usable sandbox|SUID sandbox/i.test(message)) return 'browser-sandbox'
  if (/browser.*(?:closed|crash)|Target page, context or browser has been closed/i.test(message)) return 'browser-process-crash'
  return 'browser-launch-other'
}

async function captureFailureState({ page, error, stage, kind, detail, diagnostics }) {
  const diagnosticPath = process.env.SMOKE_DIAGNOSTIC_PATH
  const screenshotPath = process.env.SMOKE_SCREENSHOT_PATH
  const captureErrors = []
  let pageState

  if (page) {
    try {
      pageState = await page.evaluate(() => ({
        url: location.href,
        title: document.title,
        lang: document.documentElement.lang || null,
        readyState: document.readyState,
        buttons: Array.from(document.querySelectorAll('button')).slice(0, 50).map((button, index) => ({
          index,
          text: (button.innerText || '').trim().slice(0, 200),
          ariaLabel: button.getAttribute('aria-label'),
          title: button.getAttribute('title'),
          disabled: button.disabled,
          visible: Boolean(button.offsetWidth || button.offsetHeight || button.getClientRects().length),
          outerHTML: button.outerHTML.slice(0, 800),
        })),
        inputs: Array.from(document.querySelectorAll('input, textarea')).slice(0, 30).map((input, index) => ({
          index,
          tag: input.tagName.toLowerCase(),
          value: 'value' in input ? String(input.value).slice(0, 500) : null,
          placeholder: input.getAttribute('placeholder'),
          ariaLabel: input.getAttribute('aria-label'),
          disabled: 'disabled' in input ? Boolean(input.disabled) : false,
          visible: Boolean(input.offsetWidth || input.offsetHeight || input.getClientRects().length),
        })),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).slice(0, 10).map((dialog, index) => ({
          index,
          text: (dialog.textContent || '').trim().slice(0, 2_000),
          ariaLabel: dialog.getAttribute('aria-label'),
          ariaLabelledBy: dialog.getAttribute('aria-labelledby'),
        })),
        bodyText: (document.body?.innerText || '').slice(0, 12_000),
      }))
    } catch (captureError) {
      captureErrors.push(`page-state: ${captureError instanceof Error ? captureError.message : String(captureError)}`)
    }

    if (screenshotPath) {
      try {
        await page.screenshot({ path: screenshotPath, fullPage: true })
      } catch (captureError) {
        captureErrors.push(`screenshot: ${captureError instanceof Error ? captureError.message : String(captureError)}`)
      }
    }
  }

  const payload = {
    stage,
    kind,
    detail,
    error: {
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack?.slice(0, 8_000) : undefined,
    },
    diagnostics,
    page: pageState,
    captureErrors,
  }

  if (diagnosticPath) {
    try {
      writeFileSync(diagnosticPath, `${JSON.stringify(payload, null, 2)}\n`)
    } catch (captureError) {
      console.error(`failed to write smoke diagnostic: ${captureError instanceof Error ? captureError.message : String(captureError)}`)
    }
  }
  return payload
}

async function dismissFirstRunOverlays(page) {
  const vrOnboarding = page.locator('.vr-onboarding-backdrop')
  try {
    await vrOnboarding.waitFor({ state: 'visible', timeout: 5_000 })
  } catch (_) {}
  if (await vrOnboarding.isVisible()) {
    await vrOnboarding.locator('.vr-onboarding-secondary').click()
    await vrOnboarding.waitFor({ state: 'hidden', timeout: 15_000 })
  }

  const welcome = page.getByRole('dialog', { name: /^(?:Internal Testing Notice|Preview Notice)$/ }).first()
  try {
    await welcome.waitFor({ state: 'visible', timeout: 5_000 })
  } catch (_) {}
  if (await welcome.isVisible()) {
    await welcome.getByRole('button', { name: 'Continue', exact: true }).click()
    await welcome.waitFor({ state: 'hidden', timeout: 30_000 })
  }
}

async function adoptRealWorkspace(page, workspacePath) {
  // Exact alpha.4 consumes the zero-workspace hero request directly into its
  // only directory flow. Headless Linux resolves the auto picker to the
  // in-app browse backend, so this remains a real Host-backed UI mutation.
  const chooseWorkspace = page.getByRole('button', { name: 'Choose workspace', exact: true })
  await chooseWorkspace.waitFor({ state: 'visible', timeout: 30_000 })
  await chooseWorkspace.click()

  const picker = page.getByRole('dialog', { name: /^(?:Select Workspace Directory|Select folder)$/ })
  await picker.waitFor({ state: 'visible', timeout: 30_000 })
  await picker.getByRole('button', { name: 'Edit path', exact: true }).click()

  const pathInput = picker.getByRole('textbox', { name: 'Edit path', exact: true })
  await pathInput.waitFor({ state: 'visible', timeout: 10_000 })
  await pathInput.fill(workspacePath)
  await pathInput.press('Enter')
  // Successful submitted navigation closes the editor only after the Host has
  // resolved the requested path.
  await pathInput.waitFor({ state: 'hidden', timeout: 30_000 })

  // Open stays disabled while navigation/draft state is pending. Ordinary
  // Playwright actionability therefore prevents adopting the stale home path.
  await picker.getByRole('button', { name: 'Open', exact: true }).click({ timeout: 30_000 })
  await picker.waitFor({ state: 'hidden', timeout: 30_000 })
}

async function selectedWorkspaceName(page) {
  const selector = page.getByRole('button', { name: 'Choose workspace', exact: true })
  await selector.waitFor({ state: 'visible', timeout: 30_000 })
  return { selector, name: (await selector.innerText()).trim() }
}

async function assertVisionToggleSettledWithPair(toggle, phase) {
  const deadline = Date.now() + 10_000
  let state
  while (Date.now() < deadline) {
    state = await toggle.evaluate((element) => ({
      disabled: Boolean(element.disabled),
      title: element.getAttribute('title') || '',
      ariaLabel: element.getAttribute('aria-label') || '',
    }))
    const detail = `${state.title}
${state.ariaLabel}`
    if (/No matching.*Auto Vision|没有对应.*自动识图/i.test(detail)) {
      const error = new Error(`${phase} Vision toggle has no matching Vision Router twin: ${detail.trim()}`)
      error.code = 'VISION_TWIN_UNAVAILABLE'
      throw error
    }
    if (!/Loading model information|正在读取模型信息/i.test(detail)) return state
    await toggle.page().waitForTimeout(250)
  }
  const error = new Error(`${phase} Vision toggle did not settle its model directory in 10s`)
  error.code = 'VISION_TWIN_DIRECTORY_TIMEOUT'
  throw error
}

async function ensureExistingWorkspaceSelected(page, expectedName) {
  let current = await selectedWorkspaceName(page)
  if (current.name === expectedName) return

  await current.selector.click()
  const item = page.getByRole('menuitem', { name: expectedName, exact: true })
  await item.waitFor({ state: 'visible', timeout: 30_000 })
  await item.click()

  current = await selectedWorkspaceName(page)
  if (current.name !== expectedName) {
    throw new Error(`workspace selection did not project ${JSON.stringify(expectedName)} (got ${JSON.stringify(current.name)})`)
  }
}

async function readTogglePressed(toggle) {
  return toggle.evaluate((element) => element.getAttribute('aria-pressed'))
}

async function pressedAfterChange(toggle, before, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const current = await readTogglePressed(toggle)
    if (['true', 'false'].includes(current) && current !== before) return current
    await toggle.page().waitForTimeout(100)
  }
  throw new Error(
    `Vision toggle aria-pressed did not change from ${JSON.stringify(before)} within ${timeoutMs}ms`,
  )
}

async function waitForToggleSettled(toggle, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await toggle.evaluate((element) => {
      const directory = window.__dvrSelectionProbe?.directory
      const state = directory?.store.getSnapshot()
      return {
        busy: element.getAttribute('aria-busy') === 'true',
        ariaDisabled: element.getAttribute('aria-disabled') === 'true',
        disabled: element.disabled === true,
        directoryStatus: state?.status ?? null,
        directoryReady: !directory || (state?.status === 'ready' &&
          state.current != null && state.pending == null && state.error == null),
      }
    })
    // Older Hosts intentionally keep the chip actionable during a warm catalog
    // refresh. An enabled button is not evidence that the catalog is ready.
    if (!last.busy && !last.ariaDisabled && !last.disabled && last.directoryReady) return last
    await toggle.page().waitForTimeout(150)
  }
  throw new Error(`Vision toggle did not settle within ${timeoutMs}ms (last ${JSON.stringify(last)})`)
}

// #903 acceptance A: a real pointer press has to reach the control. Playwright's
// click refuses to act on a natively disabled element, so this also proves the
// element was not disabled at press time.
async function assertToggleFlipsWithPointer(toggle) {
  const before = await readTogglePressed(toggle)
  const disabledAtPress = await toggle.evaluate((element) => element.disabled === true)
  if (disabledAtPress) throw new Error('Vision toggle was natively disabled before a real pointer press')
  await toggle.click({ timeout: 10_000 })
  const after = await pressedAfterChange(toggle, before)
  return { before, after, disabledAtPress }
}

// #903 acceptance B: keyboard activation. A native <button> only takes Tab focus
// and Space/Enter while the disabled attribute is absent, so focusability here
// is the same invariant as above observed through the keyboard path.
async function assertToggleFlipsWithKeyboard(toggle) {
  const before = await readTogglePressed(toggle)
  await toggle.focus()
  const focused = await toggle.evaluate((element) => document.activeElement === element)
  if (!focused) throw new Error('Vision toggle could not take keyboard focus while enabled')
  await toggle.page().keyboard.press('Space')
  const afterSpace = await pressedAfterChange(toggle, before)
  return { before, afterSpace, focused }
}

// Read the live component's directory and observation controller from React's
// committed fiber, only in this smoke page. Native Vision never calls the
// legacy route-selection API, so observe those two dispatch boundaries
// independently. The actual methods still execute, and the Host's observed
// projection is the acceptance result. A missing test seam fails explicitly.
async function installSelectionProbe(page) {
  await page.evaluate(() => {
    const restores = []
    const instrumented = new WeakMap()
    const probe = { native: 0, writes: 0, directory: null, controller: null }
    function wrap(object, method, counter) {
      let methods = instrumented.get(object)
      if (!methods) { methods = new Set(); instrumented.set(object, methods) }
      if (methods.has(method)) return
      const original = object[method]
      if (typeof original !== 'function') throw new Error('missing test dispatch seam ' + method)
      const own = Object.getOwnPropertyDescriptor(object, method)
      const wrapped = function(...args) {
        probe[counter]++
        return original.apply(this, args)
      }
      Object.defineProperty(object, method, { configurable: true, writable: true, value: wrapped })
      restores.push(() => {
        if (own) Object.defineProperty(object, method, own)
        else delete object[method]
      })
      methods.add(method)
    }
    probe.sync = () => {
      const button = document.querySelector('[data-vision-router-mode-toggle="true"]')
      if (!button) throw new Error('missing live Vision button')
      const fiberKey = Object.keys(button).find(key => key.startsWith('__reactFiber$'))
      const propsKey = Object.keys(button).find(key => key.startsWith('__reactProps$'))
      if (!fiberKey || !propsKey) throw new Error('React committed fiber test seam unavailable')
      let fiber = button[fiberKey]
      const committed = button[propsKey]
      if (fiber.memoizedProps?.onClick !== committed.onClick) {
        if (fiber.alternate?.memoizedProps?.onClick !== committed.onClick) {
          throw new Error('cannot locate committed Vision button fiber')
        }
        fiber = fiber.alternate
      }
      let owner = fiber.return
      while (owner && !(owner.memoizedProps?.directory?.store && owner.memoizedProps?.sessionId)) owner = owner.return
      if (!owner) throw new Error('live Vision component directory test seam unavailable')
      const directory = owner.memoizedProps.directory
      if (probe.directory && probe.directory !== directory) throw new Error('session directory changed during acceptance')
      probe.directory = directory
      wrap(directory, 'select', 'writes')
      let controller = null
      for (let hook = owner.memoizedState; hook; hook = hook.next) {
        const ticket = hook.memoizedState?.current
        if (ticket?.directory === directory && ticket.controller &&
            typeof ticket.controller.set === 'function' && typeof ticket.controller.isCurrent === 'function') {
          controller = ticket.controller
          break
        }
      }
      probe.controller = controller
      if (controller) wrap(controller, 'set', 'native')
      const mode = button.getAttribute('data-native-vision-state')
      const actionable = button.getAttribute('aria-disabled') !== 'true' && !button.disabled
      if (mode === 'native' && actionable && !controller) throw new Error('missing live native controller')
      return { mode, actionable }
    }
    probe.snapshot = () => {
      const { mode } = probe.sync()
      const snapshot = probe.directory.store.getSnapshot()
      const current = snapshot.current
      const model = current && snapshot.groups?.find(group => group.id === current.provider)?.models?.find(model => model.id === current.model)
      // The Host may materialize the adapter's default effort in its saved
      // selection after a route change (undefined -> high). Compare effective
      // effort; an explicit different effort still fails.
      const defaultEffort = current && (probe.directory.catalog?.reasoningFor?.(current)?.defaultEffort ?? model?.reasoning?.defaultEffort)
      return {
        native: probe.native, writes: probe.writes, mode,
        route: current ? { provider: current.provider, model: current.model, reasoningEffort: current.reasoningEffort ?? defaultEffort ?? null } : null,
        storedEffort: current?.reasoningEffort ?? null,
      }
    }
    probe.restore = () => {
      for (const restore of restores.reverse()) restore()
      delete window.__dvrSelectionProbe
    }
    window.__dvrSelectionProbe = probe
    try { probe.sync() } catch (error) { probe.restore(); throw error }
  })
}

async function selectionCounts(page) {
  return page.evaluate(() => window.__dvrSelectionProbe.snapshot())
}

function assertSelectionDelta(before, after, expected, phase) {
  const nativeExpected = before.mode === 'native' ? expected : 0
  const routeExpected = before.mode === 'native' ? 0 : expected
  if (after.native - before.native !== nativeExpected ||
      after.writes - before.writes !== routeExpected) {
    throw new Error(phase + ' unexpected dispatch counts: ' + JSON.stringify({ before, after, nativeExpected, routeExpected }))
  }
  if ((expected === 0 || before.mode === 'native') &&
      JSON.stringify(before.route) !== JSON.stringify(after.route)) {
    throw new Error(phase + ' unexpectedly changed route: ' + JSON.stringify({ before, after }))
  }
  if (expected === 1 && before.mode !== 'native' &&
      (!before.route || !after.route || before.route.provider === after.route.provider ||
       before.route.model !== after.route.model || before.route.reasoningEffort !== after.route.reasoningEffort)) {
    throw new Error(phase + ' did not change only the wrapper route: ' + JSON.stringify({ before, after }))
  }
}

// The pinned Host ModelCatalogDirectory exposes resetGeneration(), used on
// connection reset. It invalidates the catalog synchronously and reloads via
// the real Host modelCatalog RPC. Delay the start of that actual load so the
// pointer-up can deterministically occur during the real directory's blocked
// state. This is controlled scheduling, not a claim of an unmodified timing
// reproduction. No production state or selection method is replaced permanently.
async function beginControlledCatalogReset(page) {
  const baseline = await page.waitForFunction(() => {
    const probe = window.__dvrSelectionProbe
    const directory = probe?.directory
    const catalog = directory?.catalog
    if (!catalog || typeof catalog.resetGeneration !== 'function' ||
        typeof catalog.load !== 'function' || typeof directory.store?.subscribe !== 'function') {
      throw new Error('Host catalog reset seam unavailable')
    }
    const button = document.querySelector('[data-vision-router-mode-toggle="true"]')
    const readyToPress = () => {
      const state = directory.store.getSnapshot()
      return button?.isConnected && document.querySelector('[data-vision-router-mode-toggle="true"]') === button &&
        state.status === 'ready' && state.current != null && state.pending == null && state.error == null &&
        !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
        button.getAttribute('aria-busy') !== 'true'
    }
    if (!readyToPress()) return false
    const countsBefore = probe.snapshot()
    const pressed = button.getAttribute('aria-pressed')
    if (!['true', 'false'].includes(pressed)) throw new Error('invalid initial aria-pressed')
    if (!readyToPress()) return false
    const evidence = { statuses: ['ready'], downs: 0, readyDowns: 0, ups: 0, clicks: 0, nativeDisabled: false, changedTarget: false, loadCalls: 0, controlledLoadCalls: 0, controlledStatuses: [] }
    const observeRefresh = () => ({ loadCalls: evidence.loadCalls, controlledLoadCalls: evidence.controlledLoadCalls, observedStatus: evidence.statuses.at(-1), currentStatus: directory.store.getSnapshot().status, controlledStatus: evidence.controlledStatuses.at(-1) ?? null })
    evidence.refreshTiming = { prepare: observeRefresh(), firstDown: null, beforeControlledStart: null, afterControlledStart: null }
    const originalLoad = catalog.load
    const ownLoad = Object.getOwnPropertyDescriptor(catalog, 'load')
    let release
    const gate = new Promise(resolve => { release = resolve })
    let released = false
    let controlled = false
    const unblock = () => {
      if (released) return
      released = true
      if (ownLoad) Object.defineProperty(catalog, 'load', ownLoad)
      else delete catalog.load
      release()
    }
    catalog.load = function(...args) {
      evidence.loadCalls++
      if (!controlled) return originalLoad.apply(this, args)
      evidence.controlledLoadCalls++
      return gate.then(() => originalLoad.apply(this, args))
    }
    const sample = () => {
      if (document.querySelector('[data-vision-router-mode-toggle="true"]') !== button) evidence.changedTarget = true
      if (button.disabled) evidence.nativeDisabled = true
    }
    const inspect = () => {
      const status = directory.store.getSnapshot().status
      if (evidence.statuses.at(-1) !== status) evidence.statuses.push(status)
      if (controlled && evidence.controlledStatuses.at(-1) !== status) evidence.controlledStatuses.push(status)
      sample()
    }
    const onPointer = event => {
      if (!event.isTrusted || !button.contains(event.target)) return
      if (event.type === 'pointerdown') {
        evidence.downs++
        if (readyToPress()) evidence.readyDowns++
        if (evidence.downs === 1) evidence.refreshTiming.firstDown = observeRefresh()
      }
      else if (event.type === 'pointerup') evidence.ups++
      else if (event.type === 'click') evidence.clicks++
    }
    const observer = new MutationObserver(records => {
      if (records.some(record => record.target === button && record.attributeName === 'disabled' &&
          record.oldValue !== null)) evidence.nativeDisabled = true
      sample()
    })
    observer.observe(button, { attributes: true, attributeOldValue: true, attributeFilter: ['disabled', 'aria-disabled', 'aria-busy'] })
    const stop = directory.store.subscribe(inspect)
    for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, onPointer, true)
    window.__dvrRefreshProbe = {
      evidence, button, pressed, unblock,
      start() {
        if (controlled || released) throw new Error('invalid controlled catalog gate lifecycle')
        evidence.refreshTiming.beforeControlledStart = observeRefresh()
        if (!readyToPress()) throw new Error('catalog no longer ready before controlled reset')
        controlled = true
        evidence.controlledStatuses.push('ready')
        catalog.resetGeneration(); inspect()
        evidence.refreshTiming.afterControlledStart = observeRefresh()
      },
      finish() {
        inspect()
        observer.disconnect()
        stop()
        for (const type of ['pointerdown', 'pointerup', 'click']) document.removeEventListener(type, onPointer, true)
        unblock()
        delete window.__dvrRefreshProbe
        return { ...evidence, pressed }
      },
    }
    return { before: pressed, countsBefore }
  }, null, { timeout: 20_000 })
  try {
    return await baseline.jsonValue()
  } finally {
    await baseline.dispose()
  }
}

async function assertPressSpansDirectoryRefresh(page, toggle, releaseWhileBlocked) {
  const { before, countsBefore } = await beginControlledCatalogReset(page)
  let held = false
  let evidence
  let reason
  try {
    const box = await toggle.boundingBox()
    if (!box) throw new Error('Vision toggle has no layout box')
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    held = true
    await page.evaluate(() => {
      const p = window.__dvrRefreshProbe
      if (p.evidence.downs !== 1 || p.evidence.readyDowns !== 1 || p.evidence.clicks !== 0) {
        throw new Error('initial trusted pointer-down did not land on the ready original button; ui=' + JSON.stringify({
          downs: p.evidence.downs,
          readyDowns: p.evidence.readyDowns,
          clicks: p.evidence.clicks,
          directoryStatus: p.evidence.statuses.at(-1),
          loadCalls: p.evidence.loadCalls,
          refreshTiming: p.evidence.refreshTiming,
          busy: p.button.getAttribute('aria-busy') === 'true',
          ariaDisabled: p.button.getAttribute('aria-disabled') === 'true',
          connected: p.button.isConnected,
          sameButton: document.querySelector('[data-vision-router-mode-toggle="true"]') === p.button
        }))
      }
      p.start()
    })
    await page.waitForFunction(() => {
      const p = window.__dvrRefreshProbe
      return p.evidence.statuses.includes('loading') &&
        p.evidence.controlledStatuses.includes('loading') && p.evidence.controlledLoadCalls >= 1 &&
        p.button.getAttribute('aria-disabled') === 'true' && !p.button.disabled
    }, null, { timeout: 10_000 })
    if (releaseWhileBlocked) {
      reason = await toggle.getAttribute('title')
      if (!reason || /Enable Vision mode|Disable Vision mode/i.test(reason)) throw new Error('missing blocked reason')
    } else {
      await page.evaluate(() => window.__dvrRefreshProbe.unblock())
      await waitForToggleSettled(toggle)
    }
    // The adjacent native model seat can shrink while its catalog is empty,
    // moving the entire chip. Test a gesture on the SAME control, not a fixed
    // viewport coordinate. Moving the held pointer does not generate a new
    // down/click. Explicitly record layout displacement, and fail on remount.
    const target = await page.evaluate(({ x, y }) => {
      const p = window.__dvrRefreshProbe
      if (!p.button.isConnected || document.querySelector('[data-vision-router-mode-toggle="true"]') !== p.button) {
        throw new Error('Vision button was replaced during held gesture')
      }
      const box = p.button.getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2,
        originalPointStillHits: p.button.contains(document.elementFromPoint(x, y)) }
    }, { x, y })
    if (!target.originalPointStillHits) await page.mouse.move(target.x, target.y)
    const releasePoint = target.originalPointStillHits ? { x, y } : target
    const releaseState = await page.evaluate(({ x, y }) => {
      const p = window.__dvrRefreshProbe
      return {
        sameTarget: p.button.isConnected && document.querySelector('[data-vision-router-mode-toggle="true"]') === p.button &&
          p.button.contains(document.elementFromPoint(x, y)),
        blocked: p.button.getAttribute('aria-disabled') === 'true',
        disabled: p.button.disabled,
      }
    }, releasePoint)
    if (!releaseState.sameTarget || releaseState.disabled || releaseState.blocked !== releaseWhileBlocked) {
      throw new Error('unexpected pointer-up state: ' + JSON.stringify(releaseState))
    }
    const releaseCounts = await selectionCounts(page)
    if (releaseCounts.native !== countsBefore.native || releaseCounts.writes !== countsBefore.writes) {
      throw new Error('dispatch before pointer-up')
    }
    if (!releaseWhileBlocked && (releaseCounts.mode !== countsBefore.mode || JSON.stringify(releaseCounts.route) !== JSON.stringify(countsBefore.route))) {
      throw new Error('authority changed before recovered pointer-up')
    }
    await page.mouse.up()
    held = false
    if (releaseWhileBlocked) {
      // A blocked click must be delivered and explain itself, not switch models.
      await page.getByText(reason, { exact: true }).first().waitFor({ state: 'visible', timeout: 5000 })
      const blockedCounts = await selectionCounts(page)
      if (blockedCounts.native !== countsBefore.native || blockedCounts.writes !== countsBefore.writes) {
        throw new Error('blocked pointer-up dispatched: ' + JSON.stringify({ countsBefore, blockedCounts }))
      }
      await page.evaluate(() => window.__dvrRefreshProbe.unblock())
      await waitForToggleSettled(toggle)
      if (await readTogglePressed(toggle) !== before) throw new Error('blocked press changed the recovered selection')
      assertSelectionDelta(countsBefore, await selectionCounts(page), 0, 'blocked pointer-up after recovery')
    } else {
      const after = await pressedAfterChange(toggle, before)
      if (after !== (before === 'true' ? 'false' : 'true')) throw new Error('invalid recovered selection')
      await waitForToggleSettled(toggle)
      assertSelectionDelta(countsBefore, await selectionCounts(page), 1, 'recovered pointer-up')
    }
    // The Host can begin another catalog refresh after an earlier ready
    // observation. Take final readiness, selection and gesture evidence in
    // one browser callback rather than asserting that a later RPC still sees
    // the preceding snapshot. A stalled refresh still fails the deadline.
    const finalHandle = await page.waitForFunction(() => {
      const p = window.__dvrRefreshProbe
      const selection = window.__dvrSelectionProbe
      const ready = () => {
        const state = selection.directory.store.getSnapshot()
        return state.status === 'ready' && state.current != null &&
          state.pending == null && state.error == null &&
          !p.button.disabled && p.button.getAttribute('aria-disabled') !== 'true' &&
          p.button.getAttribute('aria-busy') !== 'true'
      }
      if (!ready()) return false
      const counts = selection.snapshot()
      if (!ready()) return false
      const after = p.button.getAttribute('aria-pressed')
      return { evidence: p.finish(), counts, after }
    }, null, { timeout: 20_000 })
    const final = await finalHandle.jsonValue()
    await finalHandle.dispose()
    evidence = final.evidence
    assertSelectionDelta(countsBefore, final.counts, releaseWhileBlocked ? 0 : 1, 'final refresh observation')
    const expectedPressed = releaseWhileBlocked ? before : (before === 'true' ? 'false' : 'true')
    if (final.after !== expectedPressed) throw new Error('final refresh observation changed selection: ' + JSON.stringify(final))
    if (evidence.nativeDisabled || evidence.changedTarget || evidence.downs !== 1 || evidence.ups !== 1 || evidence.clicks !== 1 ||
        evidence.loadCalls < 1 || evidence.controlledLoadCalls < 1 || !evidence.statuses.includes('loading') ||
        !evidence.controlledStatuses.includes('loading') || evidence.controlledStatuses.at(-1) !== 'ready' ||
        evidence.statuses.at(-1) !== 'ready') {
      throw new Error('incomplete refresh gesture evidence: ' + JSON.stringify(evidence))
    }
    return { ...evidence, releaseWhileBlocked, reason, originalPointStillHits: target.originalPointStillHits, before, after: final.after }
  } finally {
    if (held) await page.mouse.up().catch(() => {})
    await page.evaluate(() => window.__dvrRefreshProbe?.finish()).catch(() => {})
  }
}

const root = mkdtempSync(join(tmpdir(), 'dvr-alpha-browser-smoke-'))
const workspacePath = join(root, 'workspace')
mkdirSync(workspacePath)
const env = {
  ...process.env,
  DSH_HOME: join(root, '.dsh'),
  DSH_AGENTS_HOME: join(root, '.agents'),
  DEEPSEEK_API_KEY: ['keyless', 'dvr', 'browser-smoke', 'no-call'].join('-'),
  TSX_TSCONFIG_PATH: join(dshRoot, 'tsconfig.json'),
}

let stage = 'resolve-playwright'
let child
let browser
let page
let diagnostics = []
let failureKind = 'harness-or-host'
let detail = 'none'
let failed = false

try {
  const playwright = webRequire('playwright')
  const chromium = playwright?.chromium
  if (!chromium || typeof chromium.executablePath !== 'function' || typeof chromium.launch !== 'function') {
    throw new Error('Playwright chromium API is unavailable from @deepseek-ai/dsh-web-frontend')
  }

  stage = 'plugin-install'
  installCurrentPlugin(env)

  stage = 'host-start'
  child = spawn(
    process.execPath,
    ['--import', tsxLoader, cli, 'web', '--no-open', '--port', '0'],
    {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const readyUrl = await waitForReadyLine(child)

  stage = 'browser-launch'
  const browserExecutable = chromium.executablePath()
  detail = existsSync(browserExecutable) ? 'executable-present' : 'executable-missing'
  if (!existsSync(browserExecutable)) {
    failureKind = 'browser-executable-missing'
    throw new Error(`Playwright Chromium executable does not exist: ${browserExecutable}`)
  }
  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ locale: 'en-US' })
  page = await context.newPage()

  page.on('pageerror', (error) => {
    diagnostics.push(`pageerror: ${error.message}`)
  })
  page.on('console', (message) => {
    const text = message.text()
    if (/remote\.session|without inject/i.test(text)) {
      diagnostics.push(`console ${message.type()}: ${text}`)
    }
  })

  stage = 'open-page'
  await page.goto(readyUrl)

  stage = 'first-run-overlays'
  await dismissFirstRunOverlays(page)

  stage = 'new-session'
  const newSession = page.getByRole('button', { name: 'New session', exact: true }).first()
  await newSession.waitFor({ timeout: 30_000 })
  await newSession.click()

  // Only the real Workspace-to-Session transition onward belongs to #387's
  // cold model-directory seam.
  diagnostics = []
  stage = 'workspace-picker'
  await adoptRealWorkspace(page, workspacePath)

  stage = 'workspace-adopt'
  // Prove the Host mutation landed through an alpha.4-owned projection instead
  // of coupling this smoke to the composer's editor implementation.
  await ensureExistingWorkspaceSelected(page, 'workspace')

  // Acceptance edge: exact alpha.4 InputBar renders conversation.input.right
  // before conversation.input.model. DVR registers the Vision toggle in the
  // right slot; the stock model seat is the next consumer of the same
  // per-session ModelDirectory. This first fresh Session Intent is a baseline
  // that proves the real browser path is healthy before the required reload.
  stage = 'session-scope'
  const toggle = page.locator('[data-vision-router-mode-toggle="true"]')
  await toggle.waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForTimeout(750)
  const firstToggleState = await assertVisionToggleSettledWithPair(toggle, 'first session')

  let injectionErrors = diagnostics.filter((line) =>
    /cannot get property ["']remote\.session["'] without inject/i.test(line),
  )
  if (injectionErrors.length > 0) {
    failureKind = 'product-injection-regression'
    throw new Error(`first cold Vision toggle hit the Cordis injection regression:\n${injectionErrors.join('\n')}`)
  }
  if (diagnostics.some((line) => line.startsWith('pageerror:'))) {
    failureKind = 'browser-pageerror'
    throw new Error(`browser pageerror during first cold Vision toggle smoke:\n${diagnostics.join('\n')}`)
  }

  // #387 explicitly requires a real Host retest after page refresh. An unsent
  // Session Intent is intentionally page-local, so do not expect that draft
  // intent to survive reload. Reload the browser (cold ModelDirectoryResolver),
  // then create a NEW Session Intent against the persisted real Workspace.
  stage = 'cold-reload'
  diagnostics = []
  await page.reload({ waitUntil: 'domcontentloaded' })

  stage = 'cold-overlays'
  await dismissFirstRunOverlays(page)

  stage = 'cold-session-intent'
  const coldNewSession = page.getByRole('button', { name: 'New session', exact: true }).first()
  await coldNewSession.waitFor({ state: 'visible', timeout: 30_000 })
  await coldNewSession.click()

  stage = 'cold-workspace'
  await ensureExistingWorkspaceSelected(page, 'workspace')

  // Do not open the stock model picker. The Vision slot must be the first
  // consumer that can cold-resolve this session-scoped model directory.
  stage = 'cold-toggle'
  const coldToggle = page.locator('[data-vision-router-mode-toggle="true"]')
  await coldToggle.waitFor({
    state: 'visible',
    timeout: 30_000,
  })
  await page.waitForTimeout(750)
  const coldToggleState = await assertVisionToggleSettledWithPair(coldToggle, 'refreshed session')

  // #903: exercise real browser input plus both release outcomes across the
  // actual Host directory reset lifecycle, with a test-only scheduling gate.
  await waitForToggleSettled(coldToggle)
  await installSelectionProbe(page)
  stage = 'acceptance-pointer'
  const pointerBefore = await selectionCounts(page)
  const pointerActivation = await assertToggleFlipsWithPointer(coldToggle)
  await waitForToggleSettled(coldToggle)
  assertSelectionDelta(pointerBefore, await selectionCounts(page), 1, 'pointer activation')
  stage = 'acceptance-keyboard'
  const keyboardBefore = await selectionCounts(page)
  const keyboardActivation = await assertToggleFlipsWithKeyboard(coldToggle)
  await waitForToggleSettled(coldToggle)
  assertSelectionDelta(keyboardBefore, await selectionCounts(page), 1, 'keyboard activation')
  stage = 'acceptance-refresh-blocked'
  const blockedRefresh = await assertPressSpansDirectoryRefresh(page, coldToggle, true)
  stage = 'acceptance-refresh-recovered'
  const recoveredRefresh = await assertPressSpansDirectoryRefresh(page, coldToggle, false)
  const refreshWindow = { blockedRefresh, recoveredRefresh, controlledScheduling: true }
  await page.evaluate(() => window.__dvrSelectionProbe.restore())

  stage = 'diagnostics'
  injectionErrors = diagnostics.filter((line) =>
    /cannot get property ["']remote\.session["'] without inject/i.test(line),
  )
  if (injectionErrors.length > 0) {
    failureKind = 'product-injection-regression'
    throw new Error(`refreshed cold Vision toggle hit the Cordis injection regression:\n${injectionErrors.join('\n')}`)
  }
  if (diagnostics.some((line) => line.startsWith('pageerror:'))) {
    failureKind = 'browser-pageerror'
    throw new Error(`browser pageerror during refreshed cold Vision toggle smoke:\n${diagnostics.join('\n')}`)
  }

  stage = 'complete'
  detail = 'passed'
  console.log(JSON.stringify({
    ok: true,
    dsh: process.env.DSH_EXPECTED_VERSION || 'unknown',
    dvr: 'current-checkout',
    workspaceAdoptedThroughRealUi: true,
    firstSessionIntentVisionToggleVisible: true,
    refreshedSessionIntentVisionToggleVisible: true,
    firstSessionVisionToggleState: firstToggleState,
    refreshedSessionVisionToggleState: coldToggleState,
    pointerActivation,
    keyboardActivation,
    refreshWindow,
    nativeModelPickerOpened: false,
    modelRequestSent: false,
  }))
} catch (error) {
  failed = true
  const message = error instanceof Error ? error.message : String(error)
  if (error && (error.code === 'VISION_TWIN_UNAVAILABLE' || error.code === 'VISION_TWIN_DIRECTORY_TIMEOUT')) {
    failureKind = 'vision-twin-unavailable'
  } else if (/cannot get property ["']remote\.session["'] without inject/i.test(message)) {
    failureKind = 'product-injection-regression'
  } else if (/pageerror:/i.test(message)) {
    failureKind = 'browser-pageerror'
  } else if (stage === 'browser-launch') {
    failureKind = classifyBrowserLaunch(message)
  }
  detail = `${detail}; ${message}`
  const failureState = await captureFailureState({ page, error, stage, kind: failureKind, detail, diagnostics })
  console.error(JSON.stringify({ ok: false, ...failureState }))
} finally {
  await page?.evaluate(() => { window.__dvrRefreshProbe?.finish(); window.__dvrSelectionProbe?.restore() }).catch(() => {})
  await browser?.close()
  if (child && child.exitCode === null) {
    const closed = new Promise((resolveClose) => child.once('close', resolveClose))
    child.kill('SIGTERM')
    await closed
  }
  rmSync(root, { recursive: true, force: true })
}

setOutput('status', failed ? 'fail' : 'pass')
setOutput('stage', stage)
setOutput('kind', failed ? failureKind : 'none')
setOutput('detail', detail)
