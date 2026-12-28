import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

it('DVR #43: real Settings catalogue shows five provider states', async () => {
  const dvr = process.env.DVR_SOURCE_ROOT
  if (!dvr) throw Error('DVR_SOURCE_ROOT required')
  const P = 'fixture-directory-alpha', Q = 'fixture-directory-beta'
  const failure = 'fixture directory temporarily unavailable'
  const stages = [
    { name:'initial', a:['a-one','a-two'], b:['b-one'], error:false, pairs:[[P,'a-one'],[P,'a-two'],[Q,'b-one']] },
    { name:'partial', a:['a-one'], b:[], error:true, pairs:[[P,'a-one']] },
    { name:'changed', a:['a-three'], b:['b-two'], error:false, pairs:[[P,'a-three'],[Q,'b-two']] },
    { name:'empty', a:[], b:[], error:false, pairs:[] },
    { name:'recovered', a:['a-four'], b:['b-three'], error:false, pairs:[[P,'a-four'],[Q,'b-three']] },
  ]
  let active=stages[0], streamCalls=0
  const enumerations:Record<string,number>={[P]:0,[Q]:0}
  class Fixture extends LlmAdapter {
    providerInfo(id:string){return {id,name:id}}
    async listModels(provider:string){
      enumerations[provider]++
      if(provider===Q&&active.error) throw Error(failure)
      return Promise.all((provider===P?active.a:active.b).map(id=>this.resolveModel(provider,id)))
    }
    async resolveModel(provider:string,id:string){
      return {provider,id,name:id,inputModalities:['text','image'] as ('text'|'image')[],contextWindow:128_000,context:{contextWindow:128_000},maxTokens:1024,defaultMaxTokens:1024}
    }
    async *stream():AsyncIterable<never>{streamCalls++;throw Error('catalogue-only fixture must not infer')}
  }
  // Official isolated missing-key scaffold, no replay provider and no logged-in account.
  const scaffold=await launchWebScaffold({deepSeekMissingCredential:true,profile:{packages:[{dir:dvr,enabled:true}]}})
  let registration:ReturnType<typeof scaffold.ctx.llm.registerAdapter>|undefined
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  let page:Awaited<ReturnType<typeof newEnglishPage>>|undefined
  try {
    // Preflight, not a second accepted run: only expected built-in keyless routes.
    // Unknown routes or nonempty/failed built-in enumeration must fail this test,
    // never remove a route or silently subtract its models.
    const permittedBuiltIns=new Set(['deepseek-official','deepseek-account','vision-http','deepseek-vision','deepseek-account-vision','vision-chain'])
    const baseline=scaffold.ctx.llm.listProviders()
    expect(baseline.every(row=>permittedBuiltIns.has(row.id))).toBe(true)
    for(const row of baseline) expect(await scaffold.ctx.llm.listModels(row.id),`keyless baseline ${row.id}`).toEqual([])
    registration=scaffold.ctx.llm.registerAdapter([P,Q],new Fixture())
    browser=await chromium.launch()
    page=await newEnglishPage(browser)
    const tripwire=watchConsole(page)
    await page.goto(scaffold.authenticatedUrl,{waitUntil:'load'})
    const overlay=page.locator('.vr-onboarding-backdrop')
    if(await overlay.isVisible()){
      await overlay.locator('.vr-onboarding-secondary').click()
      await overlay.waitFor({state:'hidden',timeout:15000})
    }
    const notice=page.getByRole('dialog',{name:/^(?:Internal Testing Notice|Preview Notice)$/}).first()
    if(await notice.isVisible()) await notice.getByRole('button',{name:'Continue',exact:true}).click()
    const settings=page.getByRole('button',{name:/^(Settings|设置)$/})
    if(await settings.isVisible())await settings.click()
    else {
      const menu=page.getByRole('button',{name:/账号菜单|Account menu/i})
      await menu.waitFor({state:'visible',timeout:30000});await menu.click()
      await page.getByRole('menuitem',{name:/设置|Settings/i}).first().click()
    }
    const dialog=page.getByRole('dialog',{name:/^(Settings|设置)$/})
    await dialog.waitFor({state:'visible',timeout:15000})
    await dialog.getByRole('button',{name:'Vision Router',exact:true}).click()
    const root=dialog.locator('[data-vr-settings-ia="1"]')
    await expect.poll(()=>root.count()).toBe(1)
    await root.waitFor({state:'visible'})
    const general=root.locator('[data-vr-settings-card="general"]')
    const diagnostics=root.locator('[data-vr-settings-card="diagnostics"]')
    const header=diagnostics.locator('button.vr-ia-plugin-card-header')
    if(await header.getAttribute('aria-expanded')==='false')await header.click()
    const state=diagnostics.locator('.vr-ia-diag-row').filter({has:page.getByText('Model catalog',{exact:true})}).locator('strong')
    const stat=diagnostics.locator('.vr-ia-diag-row').filter({has:page.getByText('Selectable models',{exact:true})}).locator('strong')
    await expect.poll(()=>state.count(),{timeout:15000}).toBe(1)
    await expect.poll(()=>stat.count(),{timeout:15000}).toBe(1)
    const partial=diagnostics.locator('[data-vr-catalog-partial="1"]')
    const report=[]
    for(const [i,stage] of stages.entries()){
      const before={...enumerations};active=stage
      // Existing public atomic adapter update emits llm/adapters-updated;
      // DVR actually observes this event, unlike llm/models-updated.
      if(i>0)registration.replace([P,Q])
      await expect.poll(()=>enumerations[P],{timeout:20000}).toBeGreaterThan(i===0?0:before[P])
      await expect.poll(()=>enumerations[Q],{timeout:20000}).toBeGreaterThan(i===0?0:before[Q])
      await expect.poll(async()=>({state:(await state.innerText()).trim(),count:(await stat.innerText()).trim(),errors:await partial.count()}),{timeout:20000}).toEqual({state:'Ready',count:String(stage.pairs.length),errors:stage.error?1:0})
      if(stage.error){
        await partial.waitFor({state:'visible',timeout:15000});expect(await partial.innerText()).toContain(failure);expect(await partial.innerText()).toContain(Q)
      } else await partial.waitFor({state:'hidden',timeout:15000})
      await general.locator('[data-vr-home-add-model]').click()
      await general.locator('[data-vr-home-add-dsh]').click()
      const picker=root.locator('[data-vr-model-picker]')
      await picker.waitFor({state:'visible'})
      const search=picker.locator('[data-vr-model-search]');await search.waitFor({state:'visible'});expect(await search.inputValue()).toBe('')
      const rows=picker.locator('[data-vr-model-search-result]')
      const readRows=async()=> (await rows.evaluateAll(nodes=>nodes.map(node=>[node.getAttribute('data-vr-picker-provider'),node.getAttribute('data-vr-picker-model')]))).map(pair=>JSON.stringify(pair)).sort()
      const expected=stage.pairs.map(pair=>JSON.stringify(pair)).sort()
      await expect.poll(readRows,{timeout:20000}).toEqual(expected)
      expect(await picker.locator('[data-vr-model-search-result]:enabled').count()).toBe(expected.length)
      const noResults=picker.getByText('No matching models. Try another search or configure the model in DSH Settings.',{exact:true})
      const loading=picker.getByText('Loading DSH models…',{exact:true})
      if(stage.pairs.length===0)await noResults.waitFor({state:'visible',timeout:15000})
      else await noResults.waitFor({state:'hidden',timeout:15000})
      await loading.waitFor({state:'hidden',timeout:15000})
      report.push({stage:stage.name,visible:await readRows(),partial:stage.error,enumerations:{...enumerations}})
      await saveFailureShot(page,`dvr-directory-${stage.name}`)
      await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'})
      expect(await root.getAttribute('data-vr-dirty')).toBe('0')
      expect((await state.innerText()).trim()).toBe('Ready');expect((await stat.innerText()).trim()).toBe(String(expected.length))
    }
    expect(tripwire.pageErrors).toEqual([]);expect(streamCalls).toBe(0)
    console.log(JSON.stringify({scenario:'DVR #43 real host catalogue five states',report}))
  }catch(error){
    if(page)await saveFailureShot(page,'dvr-directory-five-state-failure').catch(()=>{})
    throw error
  }finally{
    await browser?.close();registration?.();await scaffold.close()
  }
},180000)
