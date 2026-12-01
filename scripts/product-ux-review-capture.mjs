import assert from 'node:assert/strict'

// Only used with disposable real DSH Host profiles. Do not emulate palette CSS;
// use the Host's own Appearance control and verify the resulting palette.
export async function captureProductUxReview(page, screenshotPath, openVisionSettings) {
  const prefix=screenshotPath.replace(/\.png$/i,'')
  const dialog=page.getByRole('dialog',{name:/^(Settings|设置)$/})
  const root=page.locator('[data-vr-settings-ia="1"]')
  const general=root.locator('[data-vr-settings-card="general"]')
  const snap=async(name,locator)=> {
    if(locator) await locator.screenshot({path:prefix+'-'+name+'.png',animations:'disabled'})
    else await page.screenshot({path:prefix+'-'+name+'.png',fullPage:true,animations:'disabled'})
  }
  async function cleanHome(){
    const expert=root.locator('[data-vr-strategy-expert][open] > summary')
    if(await expert.count()) await expert.click()
    const closeLocal=root.getByRole('button',{name:/^(收起本地连接设置|Hide local connection settings)$/})
    if(await closeLocal.count()) await closeLocal.click()
    const header=general.locator('button.vr-ia-plugin-card-header')
    if(await header.getAttribute('aria-expanded')==='true') await header.click()
    const add=general.locator('.vr-ia-add-model[open] > summary')
    if(await add.count())await add.click()
    await root.locator('.vr-ia-page-head').scrollIntoViewIfNeeded()
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','review must use committed settings')
  }
  async function setPalette(palette){
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    const control=dialog.getByRole('button',{name:palette==='dark'?/^(Dark|深色)$/:/^(Light|浅色)$/})
    await control.waitFor({state:'visible',timeout:10000})
    await control.click()
    await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,palette==='dark')
    await openVisionSettings()
    await cleanHome()
  }
  const initialDark=await page.evaluate(()=>document.body.hasAttribute('data-ds-dark-theme'))
  const observed=[]
  for(const palette of ['light','dark']){
    await setPalette(palette)
    const mode=root.locator('[data-vr-vision-mode-choice="on-demand"]')
    await mode.waitFor({state:'visible'})
    const before=await mode.isChecked()
    const help=root.locator('[data-vr-mode-help="structured"] > summary')
    await help.click()
    assert.equal(await mode.isChecked(),before,'opening explanation must not change selection')
    await snap(palette+'-mode-help')
    await help.click()
    await snap(palette+'-home')
    await snap(palette+'-models',general)
    observed.push(await root.evaluate(el=>getComputedStyle(el).color))
    const existing=general.locator('.vr-ia-model-edit').first()
    if(await existing.count()){
      await existing.click()
      const editor=root.locator('#vr-vision-backend-chain, [data-vr-local-model-editor]').first()
      await editor.waitFor({state:'visible'})
      await snap(palette+'-saved-model-edit',editor)
      await cleanHome()
    }else console.log('Product UX review: no saved custom model in this fixture; existing-model editor screenshot not applicable')
    const add=general.locator('[data-vr-home-add-model]')
    await add.click()
    await snap(palette+'-add-source',general.locator('.vr-ia-add-model'))
    await general.locator('[data-vr-home-add-dsh]').click()
    const chain=root.locator('#vr-vision-backend-chain')
    await chain.waitFor({state:'visible'})
    await chain.locator('[data-vr-edit-row]').last().waitFor({state:'visible'})
    await snap(palette+'-dsh-editor',chain)
    const discard=general.locator('.vr-ia-discard')
    if(await discard.count())await discard.click()
    await cleanHome()
    await add.click()
    await general.locator('[data-vr-home-local-model]').click()
    const local=root.locator('[data-vr-local-model-editor]')
    await local.waitFor({state:'visible'})
    await snap(palette+'-local-editor',local)
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','opening local editor must not write settings')
    await cleanHome()
    await root.locator('.vr-ia-guide-button').click()
    const guide=page.locator('.vr-onboarding-dialog')
    for(let i=1;i<=4;i++){
      await page.waitForFunction(i=>document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-page')===String(i),i)
      await snap(palette+'-guide-'+i,guide)
      if(i<4)await guide.locator('.vr-onboarding-next').click()
    }
    await guide.locator('.vr-onboarding-secondary').first().click()
    await guide.waitFor({state:'hidden'})
    await openVisionSettings()
    await cleanHome()
  }
  assert.notEqual(observed[0],observed[1],'actual Host text color must change across palettes')
  await setPalette(initialDark?'dark':'light')
  await page.screenshot({path:screenshotPath,fullPage:true,animations:'disabled'})
  console.log('Product UX review: real Host light/dark palettes, onboarding and model-editor captures complete')
}
