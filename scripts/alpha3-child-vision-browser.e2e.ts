// Copied into the pinned Host's apps/web/tests by CI. The product Web shell,
// Cordis graph, React 19, client bundle and Gateway all run unmodified.
// Synthetic model responses are the only model dependency.
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import { launchWebScaffold, watchConsole, readPersistedEvents } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, showSessionPanel, dismissSessionPanel, saveFailureShot, writeComposerDraft } from './support.ts'

it('DVR real GUI: cold child policy, native model picker and resumed tool authority', async () => {
  const dvr = process.env.DVR_SOURCE_ROOT
  if (!dvr) throw Error('DVR_SOURCE_ROOT required')
  const scaffold = await launchWebScaffold({
    profile: { packages: [{ dir: dvr, enabled: true }] },
  })
  const browser = await chromium.launch()
  const page = await newEnglishPage(browser)
  const requests: any[] = []
  const gates: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
  let holdSession: string | undefined
  class Fixture extends LlmAdapter {
    providerInfo(id: string) { return { id, name: 'DVR fixture' } }
    async listModels(provider: string) { return Promise.all(['initial', 'selected'].map(id => this.resolveModel(provider, id))) }
    async resolveModel(provider: string, id: string) {
      // Alpha.3's real compaction pre-step requires exact-route context metadata
      // when a saved conversation switches model. Catalog contextWindow alone
      // is not the resolved context contract; keep both surfaces accurate.
      return { provider, id, name: 'DVR ' + id, inputModalities: ['text', 'image'],
        contextWindow: 128_000, context: { contextWindow: 128_000 },
        maxTokens: 1024, defaultMaxTokens: 1024 }
    }
    async *stream(options: any) {
      requests.push(options)
      if (holdSession !== undefined && options.sessionId === holdSession) {
        const gate = Promise.withResolvers<void>()
        gates.push(gate)
        await gate.promise
      }
      yield { type: 'block-start', index: 0, blockType: 'text' } as const
      yield { type: 'text-delta', index: 0, text: 'DVR fixture answer' } as const
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'DVR fixture answer' } } as const
      yield { type: 'finish', reason: { kind: 'stop' } } as const
    }
  }
  const registration = scaffold.ctx.llm.registerAdapter(['dvr-gui-proof'], new Fixture())
  const calls: string[] = []
  page.on('request', request => calls.push(new URL(request.url()).pathname))
  const tripwire = watchConsole(page)
  const dismissFirstRunOverlays = async () => {
    // Every real reload may mount the first-run surface again in a fresh
    // browser context. Dismiss it through its shipped controls, never by
    // forcing clicks through the backdrop or editing the application DOM.
    const onboarding = page.locator('.vr-onboarding-backdrop')
    if (await onboarding.isVisible().catch(() => false)) {
      await onboarding.locator('.vr-onboarding-secondary').click()
      await onboarding.waitFor({ state: 'hidden', timeout: 15000 })
    }
    const welcome = page.getByRole('dialog', { name: /^(?:Internal Testing Notice|Preview Notice)$/ }).first()
    if (await welcome.isVisible().catch(() => false)) {
      await welcome.getByRole('button', { name: 'Continue', exact: true }).click()
    }
  }
  try {
    for (const model of ['initial', 'selected']) {
      const info = await scaffold.ctx.llm.resolveModelInfo('dvr-gui-proof', model)
      expect(info.context?.contextWindow, 'fixture must satisfy the Host model-switch compaction contract').toBe(128_000)
    }
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await dismissFirstRunOverlays()
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const parent = scaffold.ctx.agents.list().find(agent => agent.session.header.origin !== 'subagent')
    if (!parent) throw Error('workspace did not create parent')
    parent.model.select({ provider: 'dvr-gui-proof', model: 'initial' })
    parent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'parent fixture' }] }))
    await parent.whenIdle()
    const parentToggle = page.locator('[data-vision-router-mode-toggle="true"]').first()
    await parentToggle.waitFor({ timeout: 30000 })
    const bootEntries = await page.evaluate(() => (window as any).__DSH_BOOT__?.entries ?? [])
    for (const name of ['ui-slots', 'ui-primitives', 'ui-dockkit']) {
      expect(bootEntries.some((entry: any) => entry.id === '@deepseek-ai/dsh-client-' + name && entry.immediately === true)).toBe(true)
    }
    await expect.poll(() => parentToggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('false')
    const label = 'DVR interactive child'
    const childRun = await scaffold.ctx.subagents.startActivation({
      delivery: 'parent', provider: 'spawn', parent, label,
      signal: AbortSignal.timeout(30000), prompt: [{ type: 'text', text: 'child fixture' }],
      agentOptions: { provider: 'dvr-gui-proof', model: 'initial' },
    })
    const id = childRun.childId
    await expect.poll(() => scaffold.ctx.agents.get(id), { timeout: 15000 }).toBeUndefined()
    await parent.whenIdle()
    const before = requests.length
    const childRequests = () => requests.filter(request => request.sessionId === id)
    const childBefore = childRequests().length
    expect(childBefore).toBeGreaterThan(0)
    await page.reload({ waitUntil: 'load' })
    await dismissFirstRunOverlays()
    const panel = await showSessionPanel(page)
    await panel.locator('[data-session-panel-section="subagents"]').getByRole('treeitem', { name: new RegExp(label) }).getByText(label, { exact: true }).click()
    await dismissSessionPanel(page)
    const toggle = page.locator('[data-vision-router-mode-toggle="true"]').first()
    await toggle.waitFor({ timeout: 30000 })
    await expect.poll(() => toggle.getAttribute('data-native-vision-state'), { timeout: 20000 }).toBe('native')
    await expect.poll(() => toggle.getAttribute('aria-pressed')).toBe('false')
    await expect.poll(() => toggle.getAttribute('aria-disabled')).not.toBe('true')
    const beforeSize = await toggle.boundingBox()
    expect(beforeSize?.height).toBe(28)
    expect(await page.locator('style[data-plugin-css="dsh-vision-router/mode-toggle"]').count()).toBe(1)
    await toggle.click()
    await expect.poll(() => toggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('true')
    const afterSize = await toggle.boundingBox()
    expect(afterSize?.height).toBe(28)
    expect(Math.abs((afterSize?.width ?? 0) - (beforeSize?.width ?? 0))).toBeLessThanOrEqual(1)
    expect(scaffold.ctx.agents.get(id)).toBeUndefined()
    expect(requests.length).toBe(before)
    await page.reload({ waitUntil: 'load' })
    await dismissFirstRunOverlays()
    await dismissSessionPanel(page)
    await toggle.waitFor({ timeout: 30000 })
    await expect.poll(() => toggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('true')
    // The ordinary Host model-picker seat uses subagents.selectModelByUser.
    const picker = page.getByRole('button', { name: /^Select model/ })
    await picker.click()
    await page.getByRole('menuitem', { name: /^Model/ }).click()
    await page.getByRole('menuitemradio', { name: 'DVR selected', exact: true }).click()
    await expect.poll(() => picker.getAttribute('aria-label'), { timeout: 20000 }).toContain('DVR selected')
    await expect.poll(() => scaffold.ctx.agents.get(id), { timeout: 15000 }).toBeUndefined()
    expect(parent.model.current()?.model).toBe('initial')
    expect(requests.length).toBe(before)
    expect((await readPersistedEvents(scaffold, id)).findLast(e => e.type === 'model/selection')?.data.model).toBe('selected')
    // A deliberate route change may reset route-derived policy. Re-enable
    // for the newly selected native route, rather than assuming old intent
    // overrides the existing model-selection contract.
    await expect.poll(() => toggle.getAttribute('aria-disabled'), { timeout: 20000 }).not.toBe('true')
    if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
    await expect.poll(() => toggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('true')
    expect(scaffold.ctx.agents.get(id)).toBeUndefined()
    expect(requests.length).toBe(before)
    // Prove the main conversation is still the child (not the parent) after
    // the model picker operation, then target the Host's accessible composer.
    const hierarchy = page.getByRole('navigation', { name: 'Session hierarchy' })
    await hierarchy.getByRole('button', { name: `Switch subagent: ${label}`, exact: true }).waitFor({ timeout: 15000 })
    // A real UI send resumes the child; it receives the cold policy and model.
    holdSession = id
    const input = page.getByRole('textbox', { name: 'Message or run a task, / commands, @ files or sessions' })
    await input.waitFor({ timeout: 15000 })
    // The Host uses Lexical: fill() can silently drop text after a menu
    // interaction while the editor's internal selection is being restored.
    // Use the pinned Host's own per-key composer helper and verify the draft.
    const callsBeforeSend = calls.length
    await writeComposerDraft(page, input, 'resume with Vision')
    await expect.poll(() => input.innerText(), { timeout: 10000 }).toContain('resume with Vision')
    const promptResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/subagents/prompt', { timeout: 15000 })
    await page.keyboard.press('Enter')
    const response = await promptResponse
    const receipt = await response.json()
    expect(response.ok(), JSON.stringify(receipt)).toBe(true)
    expect(receipt.result?.ok, 'Host prompt admission: ' + JSON.stringify(receipt)).toBe(true)
    try {
      await expect.poll(() => childRequests().length, { timeout: 20000 }).toBe(childBefore + 1)
    } catch {
      throw new Error('child follow-up did not reach the selected child Session; observed requests: ' +
        JSON.stringify(requests.slice(before)) + '; GUI requests after send: ' +
        JSON.stringify(calls.slice(callsBeforeSend)) + '; page errors: ' +
        JSON.stringify(tripwire.pageErrors) + '; admission: ' + JSON.stringify(receipt) +
        '; live child: ' + JSON.stringify({ status: scaffold.ctx.agents.get(id)?.status,
          model: scaffold.ctx.agents.get(id)?.model.current() }) +
        '; persisted child tail: ' + JSON.stringify((await readPersistedEvents(scaffold, id)).slice(-20)))
    }
    expect(requests.slice(before).every(request => request.sessionId === id)).toBe(true)
    expect(childRequests().at(-1).model).toBe('selected')
    expect((childRequests().at(-1).tools ?? []).some((t: any) => t.name === 'vision_describe')).toBe(true)
    gates.at(-1)?.resolve()
    holdSession = undefined
    await expect.poll(() => scaffold.ctx.agents.get(id), { timeout: 15000 }).toBeUndefined()
    await expect.poll(() => toggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('true')
    await toggle.focus()
    await page.keyboard.press('Space')
    await expect.poll(() => toggle.getAttribute('aria-pressed'), { timeout: 20000 }).toBe('false')
    expect(childRequests().length).toBe(childBefore + 1)
    expect(calls).toContain('/api/subagents/selectModelByUser')
    expect(calls).not.toContain('/api/session/selectModel')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings.filter(message => /getSnapshot.*cached|React.*(?:error|invalid|deprecated)|Invalid hook call|element\.ref/i.test(String(message)))).toEqual([])
    await saveFailureShot(page, 'dvr-alpha3-child-vision-success')
    console.log(JSON.stringify({ scenario: 'real Chromium child controls on React 19 Host',
      coldPointer: true, reloadPersisted: true, nativeModelPicker: true, resumedVision: true, coldKeyboard: true }))
  } catch (error) {
    await saveFailureShot(page, 'dvr-alpha3-child-vision-failure').catch(() => {})
    throw error
  } finally {
    for (const gate of gates) gate.resolve()
    await browser.close()
    registration.dispose?.()
    await scaffold.close()
  }
}, 180000)
