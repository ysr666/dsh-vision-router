import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

// Only used with disposable real DSH Host profiles. Do not emulate palette CSS;
// use the Host's own Appearance control and verify the resulting palette.
export async function captureProductUxReview(page, screenshotPath, openVisionSettings, chineseOnly=false) {
  const prefix=screenshotPath.replace(/\.png$/i,'')
  const dialog=page.getByRole('dialog',{name:/^(Settings|设置)$/})
  const root=page.locator('[data-vr-settings-ia="1"]')
  const general=root.locator('[data-vr-settings-card="general"]')
  const snap=async(name,locator)=> {
    if(locator) await locator.screenshot({path:prefix+'-'+name+'.png',animations:'disabled'})
    else await page.screenshot({path:prefix+'-'+name+'.png',fullPage:true,animations:'disabled'})
  }
  async function cleanHome(){
    const closeLocal=root.locator('[data-vr-local-editor-cancel]')
    if(await closeLocal.count()) await closeLocal.click()
    const expert=root.locator('[data-vr-strategy-expert][open] > summary')
    if(await expert.count()) await expert.click()
    const routing=root.locator('[data-vr-routing-settings-panel][open] > summary')
    if(await routing.count()) await routing.click()
    const header=general.locator('button.vr-ia-plugin-card-header')
    if(await header.getAttribute('aria-expanded')==='true') await header.click()
    const add=general.locator('.vr-ia-add-model[open] > summary')
    if(await add.count())await add.click()
    for(const lower of await root.locator('[data-vr-settings-card="local"] button.vr-ia-plugin-card-header[aria-expanded="true"], [data-vr-settings-card="advanced"] button.vr-ia-plugin-card-header[aria-expanded="true"], [data-vr-settings-card="diagnostics"] button.vr-ia-plugin-card-header[aria-expanded="true"]').all()) await lower.click()
    await root.locator('.vr-ia-page-head').scrollIntoViewIfNeeded()
    await root.evaluate(el=>{let n=el.parentElement;while(n&&!/auto|scroll/.test(getComputedStyle(n).overflowY))n=n.parentElement;if(n)n.scrollTop=0;})
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','review must use committed settings')
    const surface=await root.evaluate(el=>{const s=getComputedStyle(el);return {color:s.backgroundColor,image:s.backgroundImage}})
    assert.equal(surface.color,'rgba(0, 0, 0, 0)','DVR settings must inherit the Host surface without an independent opaque rectangle')
    assert.equal(surface.image,'none','DVR settings root must not introduce a second background layer')
  }
  async function checkControlAlignment(){
    const values=await root.evaluate(el=>{
      const add=el.querySelector('[data-vr-home-add-model]');
      const icon=add.querySelector('.vr-ia-add-icon'), label=add.querySelector('.vr-ia-add-label');
      const rect=n=>n.getBoundingClientRect(),cx=n=>{const r=rect(n);return r.left+r.width/2},cy=n=>{const r=rect(n);return r.top+r.height/2};
      const groupMid=(rect(icon).left+rect(label).right)/2;
      const collapsed=[...el.querySelectorAll('.vr-ia-plugin-card-header[aria-expanded="false"]')].map(header=>{const arrow=header.querySelector('.vr-ia-chevron'),name=header.querySelector('.vr-ia-plugin-card-name');return arrow&&name?Math.abs(cy(arrow)-cy(name)):0});
      return {addHorizontal:Math.abs(cx(add)-groupMid),addIconVertical:Math.abs(cy(add)-cy(icon)),addTextVertical:Math.abs(cy(add)-cy(label)),collapsedArrowVertical:collapsed};
    })
    assert.ok(values.addHorizontal<=1.5&&values.addIconVertical<=1.5&&values.addTextVertical<=1.5,'add control icon and label must be centered: '+JSON.stringify(values))
    assert.ok(values.collapsedArrowVertical.every(delta=>delta<=1.5),'collapsed arrows must align with labels: '+JSON.stringify(values))
    return values
  }
  async function reviewOcrDisclosure(palette){
    const local=root.locator('[data-vr-settings-card="local"]');
    const header=local.locator('button.vr-ia-plugin-card-header');
    await header.scrollIntoViewIfNeeded();
    assert.equal(await header.getAttribute('aria-expanded'),'false');
    await header.hover();
    const hover=await header.evaluate(el=>{
      const probe=document.createElement('span');
      probe.style.backgroundColor='var(--vr-disclosure-hover)';
      el.append(probe);
      const expected=getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {actual:getComputedStyle(el).backgroundColor,expected,height:el.getBoundingClientRect().height};
    });
    assert.equal(hover.actual,hover.expected,'disclosure hover must use neutral foreground mix');
    assert.ok(hover.height>=44&&hover.height<=48,'collapsed disclosure must have a deliberate hit area');
    await snap(palette+'-ocr-hover');
    await header.click();
    await root.locator('.vr-ia-page-title').hover({force:true}).catch(()=>{});
    const panel=local.locator('[data-vr-ocr-panel]');
    if(await panel.count()){
      await panel.waitFor({state:'visible'});
      const engines=panel.locator('[data-vr-ocr-engine]');
      assert.equal(await engines.count(),2);
      const offline=panel.locator('[data-vr-ocr-offline]');
      if(await offline.count()){
        assert.equal(await offline.evaluate(el=>el.open),false);
        assert.equal(await offline.locator('input[type="file"]').isVisible(),false,'offline import must not occupy default layout');
      }
      const geometry=await panel.evaluate(el=>({
        width:el.clientWidth,overflow:Math.max(0,el.scrollWidth-el.clientWidth),
        rows:[...el.querySelectorAll('.vr-ia-ocr-engine-row')].map(n=>({height:n.getBoundingClientRect().height,overflow:Math.max(0,n.scrollWidth-n.clientWidth)}))
      }));
      assert.ok(geometry.overflow<=2&&geometry.rows.every(r=>r.height>=44&&r.overflow<=2),'OCR rows must fit without clipping');
      await header.scrollIntoViewIfNeeded();
      await page.mouse.move(1,1);
      const expanded=await header.evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.match(expanded,/^rgba\(0, 0, 0, 0\)$|^transparent$/,'expanded disclosure must not look selected');
      await snap(palette+'-ocr-expanded');
      if(chineseOnly)assert.match(await panel.innerText(),/本地文字识别/,'OCR panel must follow the Chinese Host locale');
      await snap(palette+'-ocr-detail',panel);
      await writeFile(prefix+'-'+palette+'-ocr-approved-layout.json',JSON.stringify({hover,expanded,...geometry},null,2));
    }
    await header.click();
    await cleanHome();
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
  // Test-only Chinese capture: use the actual Host language menu, not DOM text replacement.
  if(chineseOnly){
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    if(!await page.evaluate(()=>document.documentElement.lang.toLowerCase().startsWith('zh'))){
      await dialog.getByRole('button',{name:'English',exact:true}).click()
      await page.getByText('中文',{exact:true}).filter({visible:true}).click()
      await page.waitForFunction(()=>document.documentElement.lang.toLowerCase().startsWith('zh'))
    }
    const reopen=async()=>{await openVisionSettings();await root.waitFor({state:'visible'});await cleanHome()}
    for(const palette of ['light','dark']){
      await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
      await dialog.getByRole('button',{name:palette==='dark'?/^(Dark|深色)$/:/^(Light|浅色)$/}).click()
      await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,palette==='dark')
      await reopen()
      // Wait for the actual mounted localized controls, not only html.lang.
      await root.getByRole('radiogroup',{name:'识图方式',exact:true}).waitFor({state:'visible',timeout:10000})
      const copy=await root.innerText()
      for(const text of ['按需识图','深度识图','隐私与数据流向','诊断'])assert.ok(copy.includes(text),'missing Chinese UI: '+text+'; actual: '+copy.slice(0,1000))
      const geo=await root.evaluate(el=>{
        const rect=n=>n?.getBoundingClientRect();
        let scroller=el.parentElement;while(scroller&&!/auto|scroll/.test(getComputedStyle(scroller).overflowY))scroller=scroller.parentElement;
        const end=el.querySelector('[data-vr-settings-card="diagnostics"]'),table=el.querySelector('[data-vr-model-table]');
        return {lang:document.documentElement.lang,viewport:[innerWidth,innerHeight],paneWidth:el.clientWidth,paneHeight:scroller?.clientHeight,contentHeight:Math.round(rect(el).height),remainingPx:Math.round((rect(scroller)?.bottom??0)-(rect(end)?.bottom??0)),horizontalOverflow:Math.max(0,el.scrollWidth-el.clientWidth),tableOverflow:Math.max(0,table.scrollWidth-table.clientWidth),rows:[...table.querySelectorAll('.vr-ia-model-summary')].map(n=>Math.round(rect(n).height))}
      })
      geo.controlAlignment=await checkControlAlignment()
      await writeFile(prefix+'-'+palette+'-approved-layout.json',JSON.stringify(geo,null,2))
      await snap(palette+'-home')
      assert.ok(geo.horizontalOverflow<=2&&geo.tableOverflow<=2,'Chinese home must not overflow horizontally')
      await snap(palette+'-models',general)
      await reviewOcrDisclosure(palette)
      await root.locator('[data-vr-home-add-model]').click()
      await snap(palette+'-add-source')
      await general.locator('[data-vr-home-add-dsh]').click()
      const picker=root.locator('[data-vr-model-picker]')
      await picker.waitFor({state:'visible'})
      await snap(palette+'-dsh-picker',picker)
      const candidate=picker.locator('[data-vr-model-search-result]:enabled').first()
      await candidate.waitFor({state:'visible',timeout:20000})
      const model=await candidate.getAttribute('data-vr-picker-model'),provider=await candidate.getAttribute('data-vr-picker-provider')
      await candidate.click()
      await snap(palette+'-dsh-picker-confirm',picker)
      await picker.locator('[data-vr-picker-save]').click()
      await picker.waitFor({state:'hidden'})
      const benchmark=root.locator('[data-vr-capability-modal]')
      await benchmark.waitFor({state:'visible'})
      assert.match(await benchmark.innerText(),/模型已添加/)
      assert.ok((await benchmark.innerText()).includes(model))
      await page.waitForFunction(()=>!document.querySelector('[data-vr-capability-modal] .vr-owned-benchmark-state')?.textContent.includes('正在读取测评状态'),null,{timeout:15000})
      await snap(palette+'-benchmark-after-add',benchmark)
      // Use deterministic injected HTTP failures, not a paid provider request.
      // The UI is the real Host/plugin; the responses are explicit fixtures.
      if(/^https?:/.test(page.url())){
        const routePattern='**/_dsh/vision-router/capability-runtime';
        let scenario={status:401,body:{ok:false,errorClass:'auth',error:'Synthetic credential refusal'}},calls=0;
        const mock=async route=>{
          if(route.request().method()!=='POST')return route.continue();
          calls++;
          await route.fulfill({status:scenario.status,contentType:'application/json',body:JSON.stringify(scenario.body)});
        };
        await page.route(routePattern,mock);
        try{
          const exact=benchmark.locator('[data-vr-exact-check-button]');
          const state=benchmark.locator('.vr-owned-benchmark-state');
          const result=benchmark.locator('[data-vr-exact-check-status]');
          await exact.click();
          await result.filter({hasText:'鉴权失败'}).waitFor({state:'visible'});
          assert.equal(await state.getAttribute('data-state'),'error');
          assert.match(await exact.innerText(),/重新验证/);
          await snap(palette+'-fixture-auth-failure',benchmark);
          scenario={status:422,body:{ok:false,code:'CAPABILITY_BENCHMARK_VISUAL_PROOF_FAILED',error:'Synthetic visual proof mismatch'}};
          await exact.click();
          await result.filter({hasText:'不代表模型不支持识图'}).waitFor({state:'visible'});
          assert.equal(await state.getAttribute('data-state'),'error');
          await snap(palette+'-fixture-proof-inconclusive',benchmark);
          // Exact-check successes are scoped to a real candidate deployment.
          // Read its current identity from the same authenticated, read-only
          // catalog used by the UI; only the provider POST remains synthetic.
          const response=await page.request.get(new URL('/_dsh/vision-router/capability-benchmark',page.url()).href,{timeout:10000});
          assert.ok(response.ok(),'fixture must read the real benchmark catalog');
          const catalog=await response.json();
          const candidates=catalog.candidates?.filter(row=>row.provider===provider&&row.model===model)??[];
          assert.equal(candidates.length,1,'fixture must identify exactly one current deployment');
          const {fingerprint,key}=candidates[0];
          assert.ok(typeof fingerprint==='string'&&fingerprint.length>0,'exact success requires the current deployment fingerprint');
          scenario={status:200,body:{ok:true,verified:true,key,fingerprint,latencyMs:250}};
          await exact.click();
          await state.filter({hasText:'已确认支持识图'}).waitFor({state:'visible'});
          assert.equal(await state.getAttribute('data-state'),'verified');
          assert.equal(await result.count(),0,'successful status must not be duplicated');
          await snap(palette+'-fixture-verification-success',benchmark);
          assert.equal(calls,3,'all three synthetic exact requests must be intercepted');
        }finally{await page.unroute(routePattern,mock)}
      }
      await benchmark.locator('[data-vr-benchmark-later]').click()
      await benchmark.waitFor({state:'hidden'})
      let saved
      for(const row of await general.locator('[data-vr-home-benchmark]').all()){
        const identity=await row.evaluate(el=>[el.querySelector('[data-vr-model-selection="provider"]')?.value,el.querySelector('[data-vr-model-selection="model"]')?.value])
        if(identity[0]===provider&&identity[1]===model){saved=row;break}
      }
      assert.ok(saved,'localized picker must save the selected model')
      await saved.locator('.vr-ia-model-menu summary').click()
      await snap(palette+'-model-management',saved.locator('.vr-ia-model-menu-actions'))
      const contrast=await saved.locator('[data-vr-model-action="remove"]').evaluate(el=>{const rgb=s=>s.match(/[\d.]+/g)?.slice(0,3).map(Number);const lum=c=>c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const fg=lum(rgb(getComputedStyle(el).color)),bg=lum(rgb(getComputedStyle(el.parentElement).backgroundColor));return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)});
      assert.ok(contrast>=4.5,'destructive menu text must remain readable: '+contrast)
      await saved.locator('[data-vr-model-action="remove"]').click()
      await root.locator('[data-vr-save-page="general"] .vr-ia-save').click()
      await page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia]')?.getAttribute('data-vr-dirty')==='0')
      await root.locator('[data-vr-home-add-model]').click()
      await general.locator('[data-vr-home-local-model]').click()
      const local=root.locator('[data-vr-local-model-editor]')
      await local.waitFor({state:'visible'})
      assert.match(await local.innerText(),/添加 Ollama/)
      await snap(palette+'-local-editor',local)
      await local.locator('[data-vr-local-editor-cancel]').click()
      await cleanHome()
      await root.locator('.vr-ia-guide-button').click()
      const guide=page.locator('.vr-onboarding-dialog')
      for(let i=1;i<=4;i++){
        await page.waitForFunction(i=>document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-page')===String(i),i)
        const expected=[/让你的 AI 更好地看图/,/选择(?:适合你的)?识图方式/,/选择开始方式/,/开始第一次识图/][i-1]
        assert.match(await guide.innerText(),expected)
        if(i===1)assert.equal(await guide.locator('.vr-onboarding-steps button').count(),0,'overview is informational');
        if(i===2||i===3){const choices=guide.locator('.vr-onboarding-steps button');assert.equal(await choices.count(),i===3?3:2);await choices.first().click();assert.equal(await choices.first().getAttribute('aria-pressed'),'true')}
        await snap(palette+'-guide-'+i,guide)
        if(i<4)await guide.locator('.vr-onboarding-next').click()
      }
      await guide.locator('.vr-onboarding-secondary').first().click()
      await guide.waitFor({state:'hidden'})
      // Onboarding dismissal can close the Host Settings; reopen through its normal entry.
      await reopen()
    }
    // Restore English in the disposable profile for the existing smoke's trailing English selectors.
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    await dialog.getByRole('button',{name:'中文',exact:true}).click()
    await page.getByText('English',{exact:true}).filter({visible:true}).click()
    await page.waitForFunction(()=>document.documentElement.lang.toLowerCase().startsWith('en'))
    await openVisionSettings()
    return
  }
  const initialDark=await page.evaluate(()=>document.body.hasAttribute('data-ds-dark-theme'))
  const observed=[],pickerColors=[]
  async function reviewSavedPrivacy(){
    const privacy=root.locator('[data-vr-home-privacy]')
    const toggle=privacy.getByRole('switch',{name:/^(Enable local-only vision|开启后仅本地视觉)$/})
    const flow=privacy.locator('[data-vr-egress-policy]')
    const pending=privacy.locator('[data-vr-egress-pending]')
    const original=await toggle.isChecked()
    const policy=enabled=>enabled?'local-only':'cloud-allowed'
    const waitPolicy=async enabled=>page.waitForFunction(expected=>document.querySelector('[data-vr-egress-policy]')?.getAttribute('data-vr-egress-policy')===expected,policy(enabled))
    const waitClean=()=>page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia]')?.getAttribute('data-vr-dirty')==='0')
    assert.equal(await flow.getAttribute('data-vr-egress-policy'),policy(original))
    assert.equal(await pending.count(),0)
    await toggle.click()
    assert.equal(await toggle.isChecked(),!original)
    assert.equal(await flow.getAttribute('data-vr-egress-policy'),policy(original),'draft must not change the effective data-flow diagram')
    await pending.waitFor({state:'visible'})
    await snap('privacy-unsaved',privacy)
    await root.locator('[data-vr-save-page="general"] .vr-ia-discard').click()
    await waitClean()
    assert.equal(await toggle.isChecked(),original)
    assert.equal(await pending.count(),0)
    await toggle.click()
    await root.locator('[data-vr-save-page="general"] .vr-ia-save').click()
    await waitClean()
    await waitPolicy(!original)
    assert.equal(await pending.count(),0)
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    await openVisionSettings()
    await cleanHome()
    assert.equal(await toggle.isChecked(),!original)
    assert.equal(await flow.getAttribute('data-vr-egress-policy'),policy(!original),'saved privacy policy must survive a real Settings remount')
    await snap('privacy-saved',privacy)
    await toggle.click()
    await root.locator('[data-vr-save-page="general"] .vr-ia-save').click()
    await waitClean()
    await waitPolicy(original)
    await cleanHome()
    console.log('Product UX saved privacy policy roundtrip passed')
  }
  for(const palette of ['light','dark']){
    await setPalette(palette)
    if(palette==='light')await reviewSavedPrivacy()
    const mode=root.locator('[data-vr-vision-mode-choice="on-demand"]')
    await mode.waitFor({state:'visible'})
    const before=await mode.isChecked()
    const help=root.locator('[data-vr-mode-help="structured"] > button')
    await help.hover()
    await root.locator('[data-vr-mode-help="structured"] [role="tooltip"]').waitFor({state:'visible'})
    assert.equal(await mode.isChecked(),before,'opening explanation must not change selection')
    await snap(palette+'-mode-help')
    await root.locator('.vr-ia-page-title').hover()
    await root.locator('[data-vr-mode-help="structured"] [role="tooltip"]').waitFor({state:'hidden'})
    const layout=await root.evaluate(el=>{
      const table=el.querySelector('[data-vr-model-table]'), header=table?.querySelector('.vr-ia-table-head'), add=el.querySelector('[data-vr-home-add-model]'), privacy=el.querySelector('[data-vr-home-privacy]'), modes=el.querySelectorAll('[data-vr-vision-mode-choice]');
      const bounds=n=>n?.getBoundingClientRect();
      let scroller=el.parentElement;while(scroller&&!/auto|scroll/.test(getComputedStyle(scroller).overflowY))scroller=scroller.parentElement;
      const end=el.querySelector('[data-vr-settings-card="diagnostics"]'), title=el.querySelector('.vr-ia-page-title');
      const density={rootHeight:Math.round(bounds(el).height),visibleHeight:scroller?.clientHeight??null,diagnosticsBottom:Math.round(bounds(end)?.bottom??0),visibleBottom:Math.round(bounds(scroller)?.bottom??0),titlePx:parseFloat(getComputedStyle(title).fontSize),modeHeights:[...el.querySelectorAll('.vr-ia-mode-option')].map(n=>Math.round(bounds(n).height)),modelRowHeights:[...el.querySelectorAll('[data-vr-model-table] .vr-ia-model-summary')].map(n=>Math.round(bounds(n).height))};
      const measure=n=>{if(!n)return null;const s=getComputedStyle(n),b=bounds(n);return {fontSize:parseFloat(s.fontSize),lineHeight:parseFloat(s.lineHeight),weight:Number(s.fontWeight),x:Math.round(b.left),y:Math.round(b.top),h:Math.round(b.height),w:Math.round(b.width)};};
      const typography={title:measure(title),sections:[...el.querySelectorAll('.vr-ia-plugin-card-name,.vr-ia-privacy-heading')].map(measure),modelNames:[...table.querySelectorAll('.vr-ia-model-summary strong')].map(measure),captions:[...table.querySelectorAll('.vr-ia-model-origin')].map(measure)};
      const columnOffsets=[...table.querySelectorAll('.vr-ia-model-summary')].map(row=>[row.querySelector('.vr-ia-grow'),row.querySelector('.vr-ia-model-origin')].map(n=>Math.round(bounds(n).left)));
      const footer=[...el.querySelectorAll('[data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]')].map(n=>measure(n));
      const fit={remainingPx:density.visibleBottom-density.diagnosticsBottom,modelCount:columnOffsets.length,horizontalOverflow:Math.max(0,el.scrollWidth-el.clientWidth),tableOverflow:Math.max(0,table.scrollWidth-table.clientWidth),footer};
      const actions=[...table.querySelectorAll('.vr-ia-model-summary')].map(row=>{const primary=row.querySelector('[data-vr-capability-primary]:not([hidden]), .vr-ia-model-test, .vr-ia-free-actions');const edit=row.querySelector('.vr-ia-model-edit');return {primary:primary&&getComputedStyle(primary).display!=='none'?measure(primary):null,edit:measure(edit)};});
      const headerOffsets=header&&getComputedStyle(header).display!=='none'?[...header.children].slice(0,2).map(n=>Math.round(bounds(n).left)):null;
      const sourceClipping=[...table.querySelectorAll('.vr-ia-model-origin')].map(n=>Math.max(0,n.scrollWidth-n.clientWidth));
      return {density,typography,columnOffsets,headerOffsets,sourceClipping,fit,actions,table:!!table,headerVisible:!!header&&getComputedStyle(header).display!=='none',add:!!add,privacy:!!privacy,modes:modes.length,contentWidth:el.clientWidth,tableWidth:bounds(table)?.width,tableTop:bounds(table)?.top,addTop:bounds(add)?.top,privacyTop:bounds(privacy)?.top,tableBottom:bounds(table)?.bottom,footerIcons:[...el.querySelectorAll('[data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]')].filter(n=>n.querySelector('.vr-ia-section-icon')).length};
    });
    layout.controlAlignment=await checkControlAlignment();
    await writeFile(prefix+'-'+palette+'-approved-layout.json',JSON.stringify(layout,null,2));
    await snap(palette+'-home');
    assert.ok(layout.table&&layout.add&&layout.privacy&&layout.modes===2&&layout.footerIcons===3,'approved settings composition must be present');
    assert.ok(layout.addTop<layout.tableTop&&layout.privacyTop>=layout.tableBottom,'add control must precede model table and privacy must follow it');
    assert.ok(layout.tableWidth<=layout.contentWidth+2,'model table must fit the actual Settings pane');
    if(layout.contentWidth>540)assert.equal(layout.headerVisible,true,'wide Settings pane must show the four-column table');
    assert.ok(layout.density.titlePx<=18,'DVR title must match native Settings typography');
    assert.ok(layout.fit.footer.every(row=>row.h>=44&&row.h<=50),'collapsed disclosure rows must have a 44–48px control plus at most a border');
    assert.ok(layout.typography.sections.every(s=>s.fontSize===14&&s.lineHeight===22&&s.weight>=500),'section role must use the shared hierarchy');
    assert.ok(layout.typography.modelNames.every(s=>s.fontSize===14&&s.lineHeight===22),'model text role must be consistent');
    assert.ok(layout.typography.captions.every(s=>s.fontSize===12&&s.lineHeight===18),'model metadata role must remain readable');
    assert.ok(layout.columnOffsets.every(row=>row.every((x,i)=>Math.abs(x-layout.columnOffsets[0][i])<=1)),'model identity and source columns must align');
    if(layout.headerOffsets&&layout.columnOffsets.length)assert.ok(layout.headerOffsets.every((x,i)=>Math.abs(x-layout.columnOffsets[0][i])<=2),'table headers must align with their content');
    assert.ok(layout.sourceClipping.every(n=>n<=2),'source names must fit without horizontal clipping');
    assert.ok(layout.fit.horizontalOverflow<=2&&layout.fit.tableOverflow<=2,'settings and model table must not overflow horizontally');
    const actionText=await general.locator('[data-vr-model-table] [data-vr-capability-primary]:visible, [data-vr-model-table] .vr-ia-model-test:visible').evaluateAll(nodes=>nodes.map(n=>{const s=getComputedStyle(n),range=document.createRange();range.selectNodeContents(n);const rects=[...range.getClientRects()];const lines=new Set(rects.filter(r=>r.width>0&&r.height>0).map(r=>Math.round(r.top)));return {text:n.textContent.trim(),width:n.clientWidth,scrollWidth:n.scrollWidth,lines:lines.size,whiteSpace:s.whiteSpace}}));
    assert.ok(actionText.every(x=>x.scrollWidth<=x.width+2&&x.lines===1&&x.whiteSpace==='nowrap'),'model action labels must fit on one line: '+JSON.stringify(actionText));
    const edits=layout.actions.map(row=>row.edit).filter(Boolean);
    assert.ok(edits.every(action=>Math.abs(action.x-edits[0].x)<=1),'edit actions must share the same column');
    const depthControl=root.locator('[data-vr-depth-strategy]');
    if(await depthControl.count())assert.equal(await depthControl.isVisible(),false,'depth tuning belongs in collapsed advanced vision settings');
    assert.ok(layout.density.modeHeights.every(h=>h<=84),'default strategy cards must remain compact');
    console.log('Product UX home density',JSON.stringify(layout.density));
    await snap(palette+'-models',general)
    await reviewOcrDisclosure(palette)
    await captureSettingsScroll(page,prefix,palette,openVisionSettings,cleanHome)
    await cleanHome();
    observed.push(await root.evaluate(el=>getComputedStyle(el).color))
    const existing=general.locator('.vr-ia-model-edit').first()
    if(await existing.count()){
      if(await existing.evaluate(el=>el.tagName==='DETAILS')){await existing.locator('summary').click();await existing.locator('[data-vr-model-action="replace"]').click()}else await existing.click()
      const editor=root.locator('[data-vr-model-picker], [data-vr-local-model-editor]').first()
      await editor.waitFor({state:'visible'})
      await snap(palette+'-saved-model-edit',editor)
      if(await editor.getAttribute('data-vr-model-picker'))await editor.locator('[data-vr-picker-cancel]').click()
      await cleanHome()
    }else console.log('Product UX review: no saved custom model in this fixture; existing-model editor screenshot not applicable')
    const add=general.locator('[data-vr-home-add-model]')
    await add.click()
    await snap(palette+'-add-source',general.locator('.vr-ia-add-model'))
    await general.locator('[data-vr-home-add-dsh]').click()
    const picker=root.locator('[data-vr-model-picker]')
    await picker.waitFor({state:'visible'})
    const search=picker.locator('[data-vr-model-search]')
    await search.waitFor({state:'visible'})
    await page.waitForFunction(()=>{const el=document.querySelector('[data-vr-model-picker]');return el?.matches(':modal')&&el.querySelector('[data-vr-model-search]')===document.activeElement;})
    pickerColors.push(await picker.evaluate(el=>({background:getComputedStyle(el).backgroundColor,foreground:getComputedStyle(el).color})))
    assert.match(pickerColors.at(-1).background,/^rgb\(/,'model picker must have an opaque surface')
    await snap(palette+'-dsh-picker',picker)
    await search.fill('dvr-no-match-123456')
    assert.equal(await picker.locator('[data-vr-model-search-result]').count(),0)
    await snap(palette+'-dsh-search',picker)
    await page.keyboard.press('Escape')
    await picker.waitFor({state:'hidden'})
    assert.equal(await dialog.isVisible(),true,'Escape must close only the nested model picker, not the Host Settings dialog')
    await page.waitForFunction(()=>document.activeElement?.matches('[data-vr-home-add-model]'))
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','cancel picker must not stage settings')
    const routing=general.locator('[data-vr-home-routing] input')
    const initialRouting=await routing.isChecked()
    await routing.click()
    await add.click()
    await general.locator('[data-vr-home-add-dsh]').click()
    await picker.waitFor({state:'visible'})
    // Positive-control actual Host catalog, not a synthetic DOM item. Refuse to mark this path passed if no selectable model exists.
    const candidate=picker.locator('[data-vr-model-search-result]:enabled').first()
    await candidate.waitFor({state:'visible',timeout:20000})
    const provider=await candidate.getAttribute('data-vr-picker-provider'),model=await candidate.getAttribute('data-vr-picker-model')
    assert.ok(provider&&model,'real Host catalog identity required')
    await search.fill(model)
    // Match exact IDs even if different providers expose the same display name.
    const exact=await picker.locator('[data-vr-model-search-result]:enabled').all()
    let selected
    for(const entry of exact){if(await entry.getAttribute('data-vr-picker-provider')===provider&&await entry.getAttribute('data-vr-picker-model')===model){selected=entry;break}}
    assert.ok(selected,'exact model must survive filtering')
    await snap(palette+'-dsh-picker-result',picker)
    await selected.click()
    assert.equal(await selected.getAttribute('aria-pressed'),'true','selecting marks the exact model in the picker')
    assert.equal(await selected.locator('.vr-ia-picker-check svg').count(),1,'selection must have a non-text indicator')
    assert.equal(await root.getAttribute('data-vr-dirty'),'1','the unrelated routing draft must remain')
    assert.equal(await general.locator('[data-vr-pending-model="1"]').count(),0)
    const save=picker.locator('[data-vr-picker-save]')
    const benchmark=root.locator('[data-vr-capability-modal]')
    assert.equal(await benchmark.count(),0,'selection must not open the post-save offer')
    assert.equal(await save.isEnabled(),true)
    await snap(palette+'-dsh-picker-confirm',picker)
    const benchmarkRequests=[]
    const observeBenchmark=request=>{if(request.method()==='POST'&&/\/(capability-runtime|capability-benchmark)(?:\?|$)/.test(request.url()))benchmarkRequests.push(request.url())}
    page.on('request',observeBenchmark)
    try{
      await save.click()
      await picker.waitFor({state:'hidden'})
      await benchmark.waitFor({state:'visible'})
      assert.equal(await root.getAttribute('data-vr-dirty'),'1','model save must not commit unrelated routing changes')
      assert.equal(await benchmark.getAttribute('data-vr-after-add'),'1')
      assert.ok((await benchmark.innerText()).includes(model),'automatic offer must identify the saved model')
      await page.waitForFunction(()=>!document.querySelector('[data-vr-capability-modal] .vr-owned-benchmark-state')?.textContent.includes('Loading test status'),null,{timeout:15000})
      await snap(palette+'-benchmark-after-add')
      await snap(palette+'-benchmark-detail',benchmark)
      await benchmark.locator('[data-vr-benchmark-later]').click()
      await benchmark.waitFor({state:'hidden'})
      assert.equal(benchmarkRequests.length,0,'saving and skipping must not send a benchmark request')
      await root.locator('[data-vr-save-page="general"] .vr-ia-discard').click()
      assert.equal(await routing.isChecked(),initialRouting,'discard after model save must restore the original routing mode')
    }finally{page.off('request',observeBenchmark)}
    await cleanHome()
    // Leave the settings section and mount again so readback cannot rely on the editor draft.
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    await openVisionSettings()
    await cleanHome()
    const saved=general.locator('[data-vr-home-benchmark]')
    let persisted
    for(const row of await saved.all()){const identity=await row.evaluate(el=>[el.querySelector('[data-vr-model-selection="provider"]')?.value,el.querySelector('[data-vr-model-selection="model"]')?.value]);if(identity[0]===provider&&identity[1]===model){persisted=row;break}}
    assert.ok(persisted,'saved model must survive Settings remount')
    await snap(palette+'-saved-model-readback',persisted)
    // Open the real benchmark dialog without starting a billable request.
    await persisted.locator('[data-vr-capability-primary]').click()
    await benchmark.waitFor({state:'visible'})
    assert.equal(await benchmark.getAttribute('data-vr-after-add'),null,'manual reopening is not an add-model offer')
    await snap(palette+'-benchmark-dialog')
    await page.keyboard.press('Escape')
    await benchmark.waitFor({state:'hidden'})
    assert.equal(await dialog.isVisible(),true,'closing benchmark must leave Host Settings open')
    const manager=persisted.locator('.vr-ia-model-menu')
    await manager.locator('summary').click()
    await snap(palette+'-saved-model-management',manager.locator('.vr-ia-model-menu-actions'))
    await manager.locator('[data-vr-model-action="replace"]').click()
    await picker.waitFor({state:'visible'})
    await snap(palette+'-saved-model-edit',picker)
    await picker.locator('[data-vr-picker-cancel]').click()
    await picker.waitFor({state:'hidden'})
    await manager.locator('summary').click()
    await manager.locator('[data-vr-model-action="remove"]').click()
    assert.equal(await picker.count(),0,'removal must not open replacement dialog')
    await root.locator('[data-vr-save-page="general"] .vr-ia-save').click()
    await page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia]')?.getAttribute('data-vr-dirty')==='0')
    await cleanHome()
    await dialog.getByRole('button',{name:/^(General|通用(?:设置)?)$/}).click()
    await openVisionSettings()
    await cleanHome()
    const restored=await general.locator('[data-vr-home-benchmark]').evaluateAll(rows=>rows.map(el=>[el.querySelector('[data-vr-model-selection="provider"]')?.value,el.querySelector('[data-vr-model-selection="model"]')?.value]))
    assert.ok(!restored.some(ids=>ids[0]===provider&&ids[1]===model),'fixture model must be removed after real save/readback')
    await add.click()
    await general.locator('[data-vr-home-add-dsh]').click()
    await picker.waitFor({state:'visible'})
    assert.equal(await picker.locator('[data-vr-manual-model-form]').count(),0)
    await picker.locator('[data-vr-picker-host-models]').click()
    await root.waitFor({state:'hidden'})
    assert.equal(await dialog.locator('nav').getByRole('button',{name:/^(Models|模型)$/}).getAttribute('aria-current'),'true')
    await openVisionSettings()
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','Host navigation must not stage or save a DVR model')
    await cleanHome()
    await add.click()
    await general.locator('[data-vr-home-local-model]').click()
    const local=root.locator('[data-vr-local-model-editor]')
    await local.waitFor({state:'visible'})
    await snap(palette+'-local-editor',local)
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','opening local editor must not write settings')
    assert.equal(await local.locator('#vr-local-model-localLmStudio').count(),0,'Ollama editor must not expose unrelated LM Studio fields')
    await local.locator('#vr-local-url-localOllama').fill('not-a-url')
    assert.equal(await local.locator('[data-vr-local-editor-save]').isEnabled(),false,'malformed URL must not be saved')
    await local.locator('#vr-local-url-localOllama').fill('http://127.0.0.1:12345/v1')
    await page.keyboard.press('Escape')
    await local.waitFor({state:'hidden'})
    assert.equal(await root.getAttribute('data-vr-dirty'),'0','Escape must cancel only edits made in the local dialog')
    await add.click()
    await general.locator('[data-vr-home-local-lmstudio]').click()
    await local.waitFor({state:'visible'})
    assert.equal(await local.locator('#vr-local-model-localOllama').count(),0,'LM Studio editor must not expose Ollama fields')
    await local.locator('#vr-local-model-localLmStudio').fill('dvr-review-local-model')
    await snap(palette+'-lmstudio-editor',local)
    await local.locator('[data-vr-local-editor-done]').click()
    await local.waitFor({state:'hidden'})
    assert.equal(await root.getAttribute('data-vr-dirty'),'1','adding local model stages its enabled connection')
    assert.equal(await general.locator('[data-vr-model-source="local"][data-vr-pending-model="1"]').count(),1)
    assert.equal(await benchmark.count(),0,'uncommitted local connection must not offer testing')
    await root.locator('[data-vr-save-page="general"] .vr-ia-discard').click()
    await cleanHome()
    await add.click()
    await general.locator('[data-vr-home-local-lmstudio]').click()
    await local.waitFor({state:'visible'})
    await local.locator('#vr-local-model-localLmStudio').fill('dvr-review-local-model')
    await local.locator('[data-vr-local-editor-save]').click()
    await local.waitFor({state:'hidden'})
    await benchmark.waitFor({state:'visible'})
    assert.equal(await benchmark.getAttribute('data-vr-after-add'),'1')
    assert.match(await benchmark.innerText(),/dvr-review-local-model/)
    await benchmark.locator('[data-vr-benchmark-later]').click()
    await benchmark.waitFor({state:'hidden'})
    const lmRow=general.locator('[data-vr-model-source="local"]').filter({hasText:'dvr-review-local-model'})
    assert.equal(await lmRow.getAttribute('data-vr-pending-model'),null,'local model must be persisted before invitation')
    await lmRow.locator('.vr-ia-model-edit').click()
    await local.waitFor({state:'visible'})
    await local.getByRole('switch',{name:'LM Studio',exact:true}).uncheck()
    await local.locator('[data-vr-local-editor-save]').click()
    await local.waitFor({state:'hidden'})
    assert.equal(await benchmark.count(),0,'disabling a connection must not offer a benchmark')
    assert.equal(await lmRow.count(),0)
    await cleanHome()
    await root.locator('.vr-ia-guide-button').click()
    const guide=page.locator('.vr-onboarding-dialog')
    for(let i=1;i<=4;i++){
      await page.waitForFunction(i=>document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-page')===String(i),i)
      const copy=await guide.innerText()
      const expected=[/让你的 AI 更好地看图|Help your AI see better/,/选择(?:适合你的)?识图方式|Choose how to inspect images/,/选择开始方式|Choose how to get started/,/开始第一次识图|Try your first image/][i-1]
      assert.match(copy,expected,'real Host must show the current four-page copy')
      if(i===1)assert.equal(await guide.locator('.vr-onboarding-steps button').count(),0,'first page must not require a selection');
      if(i===2)assert.equal(await guide.locator('.vr-onboarding-steps button').count(),2,'strategy is a real choice');
      const guideStyle=await guide.locator('.vr-onboarding-title').evaluate(n=>({size:getComputedStyle(n).fontSize,weight:getComputedStyle(n).fontWeight}));
      assert.equal(guideStyle.size,'18px');assert.equal(guideStyle.weight,'500');
      if(i===2||i===3){const choices=guide.locator('.vr-onboarding-steps button');assert.equal(await choices.count(),i===3?3:2);const first=choices.first();await first.click();assert.equal(await first.getAttribute('aria-pressed'),'true');}
      if(i===3)assert.match(copy,/云端会上传|发送到互联网|Cloud vision (?:uploads|sends)/,'cloud disclosure must appear on onboarding page three')
      if(i===4){
        const layout=await guide.locator('.vr-onboarding-steps').evaluate(el=>{
          const box=el.getBoundingClientRect(),items=[...el.children].map(x=>x.getBoundingClientRect());
          return {length:items.length,gap:items[3]?.left-items[2]?.right,modelWidth:items[4]?.width,total:box.width,visionRight:items[3]?.right,modelLeft:items[4]?.left};
        });
        assert.equal(layout.length,7);assert.ok(layout.gap>=layout.total*0.1&&layout.modelWidth<layout.total/2&&layout.visionRight<=layout.modelLeft,'composer must keep a visibly empty flexible middle gap and compact model control');
      }
      await snap(palette+'-guide-'+i,guide)
      if(i<4)await guide.locator('.vr-onboarding-next').click()
    }
    await guide.locator('.vr-onboarding-back').click()
    await guide.locator('.vr-onboarding-steps button').nth(1).click()
    assert.equal(await guide.getAttribute('data-vr-onboarding-page'),'3')
    assert.equal(await guide.getAttribute('data-vr-onboarding-final'),'1')
    assert.equal(await guide.locator('.vr-onboarding-next').count(),0,'configured path must not require a redundant preview')
    assert.equal(await guide.locator('.vr-onboarding-primary').count(),1)
    await snap(palette+'-guide-setup-dsh',guide)
    await guide.locator('.vr-onboarding-steps button').nth(2).click()
    assert.equal(await guide.getAttribute('data-vr-onboarding-final'),'1')
    assert.equal(await guide.locator('.vr-onboarding-primary').count(),1)
    await snap(palette+'-guide-setup-local',guide)
    await guide.locator('.vr-onboarding-secondary').first().click()
    await guide.waitFor({state:'hidden'})
    await openVisionSettings()
    await cleanHome()
  }
  assert.notEqual(observed[0],observed[1],'actual Host text color must change across palettes')
  assert.notEqual(pickerColors[0].background,pickerColors[1].background,'picker surface must follow actual Host palette')
  assert.notEqual(pickerColors[0].foreground,pickerColors[1].foreground,'picker text must follow actual Host palette')
  await setPalette(initialDark?'dark':'light')
  await page.screenshot({path:screenshotPath,fullPage:true,animations:'disabled'})
  console.log('Product UX review: real Host light/dark palettes, onboarding and model-editor captures complete')
  if(process.env.DVR_PRODUCT_UX_CAPTURE_ZH==='1')await captureProductUxReview(page,prefix+'-zh.png',openVisionSettings,true)
}

// Independent renderer regression gate; no model mutation or provider calls.
export async function captureSettingsScroll(page,prefix,palette,openVisionSettings,cleanHome=async()=>{}, options={}) {
  const dialog=page.getByRole('dialog',{name:/^(Settings|设置)$/})
  const root=page.locator('[data-vr-settings-ia="1"]')
    // Scroll the real Settings container, not a standalone fixture. Track
    // root identity and computed visibility on every sampled animation frame.
    // This detects DOM/remount blanking, not a compositor-only flash.
    const sampleScroll=()=>root.evaluate(async el=>{
      let scroller=el;
      while(scroller&&!(scroller.scrollHeight>scroller.clientHeight+8&&/auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;
      if(!scroller)return {sampled:0,blank:0,reason:'no-scrollable-ancestor'};
      const start=scroller.scrollTop,max=scroller.scrollHeight-scroller.clientHeight;
      let blank=0,sampled=0;
      for(let i=0;i<48;i++){
        scroller.scrollTop=max*(i<24?i/23:(47-i)/23);
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const current=document.querySelector('[data-vr-settings-ia]');
        if(current!==el||!el.isConnected||getComputedStyle(el).visibility==='hidden'||getComputedStyle(el).display==='none'||Number(getComputedStyle(el).opacity)===0||el.getBoundingClientRect().height===0)blank++;
        sampled++;
      }
      scroller.scrollTop=start;return {sampled,blank};
    });
    let scroll=await sampleScroll();
    if(!scroll.sampled){
      const advanced=root.locator('[data-vr-settings-card="advanced"] button.vr-ia-plugin-card-header');
      const wasOpen=await advanced.getAttribute('aria-expanded')==='true';
      if(!wasOpen)await advanced.click();
      scroll=await sampleScroll();
      if(!wasOpen)await advanced.click();
    }
    assert.equal(scroll.sampled,48,'real settings scroll must actually be sampled');
    assert.equal(scroll.blank,0,'settings root must stay mounted and visible during scroll');
    console.log('Product UX scroll samples',JSON.stringify(scroll));
    // The maintainer's camera recording shows the entire Host Settings
    // overlay disappearing, not a white DVR content rectangle. Capture a
    // real closed-dialog positive control at the same viewport, then reopen
    // the same section. A static Host navigation crop is independent of
    // scrolling content and is compared against both open and closed controls.
    await dialog.getByRole('button',{name:/^(Close|关闭)$/}).click()
    await dialog.waitFor({state:'hidden'})
    await page.waitForTimeout(250)
    const closedReference=await page.screenshot({path:prefix+'-'+palette+'-settings-closed-control.png',animations:'disabled'})
    await openVisionSettings()
    await cleanHome()
    const advanced=root.locator('[data-vr-settings-card="advanced"] button.vr-ia-plugin-card-header');
    const wasOpen=await advanced.getAttribute('aria-expanded')==='true';
    if(!wasOpen)await advanced.click();
    if(options.dirty){
      const toggle=root.locator('[data-vr-free-model] input[role="switch"]')
      await toggle.waitFor({state:'visible'})
      await toggle.click()
      await page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia]')?.getAttribute('data-vr-dirty')==='1')
      await root.locator('[data-vr-settings-save-dock]').waitFor({state:'visible'})
    }
    const scrollBox=await root.evaluate(el=>{
      let scroller=el;while(scroller&&!(scroller.scrollHeight>scroller.clientHeight+8&&/auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;
      if(!scroller)return null;const r=scroller.getBoundingClientRect();
      const left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
      return {x:(left+right)/2,y:(top+bottom)/2,left,top,right,bottom,viewportWidth:innerWidth,viewportHeight:innerHeight};
    });
    assert.ok(scrollBox&&scrollBox.right>scrollBox.left&&scrollBox.bottom>scrollBox.top&&scrollBox.viewportWidth>0&&scrollBox.viewportHeight>0,'actual wheel capture needs a visible scrollable Settings viewport');
    const shellBox=await dialog.evaluate(el=>{
      const box=el.getBoundingClientRect(),nav=el.querySelector('nav'),n=nav?.getBoundingClientRect()
      // The upper portion of the navigation rail is stationary while options scroll.
      if(!n||n.width<40||n.height<40)return null
      const left=Math.max(0,n.left+4),top=Math.max(0,n.top+4),right=Math.min(innerWidth,n.right-4),bottom=Math.min(innerHeight,n.bottom-4,n.top+220)
      return {left,top,right,bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,panel:{x:box.x,y:box.y,width:box.width,height:box.height}}
    })
    assert.ok(shellBox&&shellBox.right>shellBox.left&&shellBox.bottom>shellBox.top,'a visible static Host navigation crop is required')
    await page.mouse.move(scrollBox.x,scrollBox.y)
    const openReference=await page.screenshot({path:prefix+'-'+palette+'-settings-open-control.png',animations:'disabled'})
    async function railPixels(buffer){
      const f=sharp(buffer),m=await f.metadata()
      const x=m.width/shellBox.viewportWidth,y=m.height/shellBox.viewportHeight
      const left=Math.max(0,Math.floor(shellBox.left*x)),top=Math.max(0,Math.floor(shellBox.top*y)),right=Math.min(m.width,Math.ceil(shellBox.right*x)),bottom=Math.min(m.height,Math.ceil(shellBox.bottom*y))
      return f.extract({left,top,width:right-left,height:bottom-top}).resize(96,128,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
    }
    const opened=await railPixels(openReference),closed=await railPixels(closedReference)
    const distance=(a,b)=>{let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);return sum/a.length}
    const separation=distance(opened,closed)
    assert.ok(separation>=5,'open/closed Host controls must be visually distinguishable; cannot claim a calibrated flash test: '+separation)
    const classify=pixels=>{
      const toOpen=distance(pixels,opened),toClosed=distance(pixels,closed)
      return {toOpen,toClosed,missing:toClosed<separation*.72&&toOpen>separation*.48&&toClosed<toOpen}
    }
    assert.equal(classify(opened).missing,false)
    assert.equal(classify(closed).missing,true)
    // Track actual wheel input and Host shell presence alongside compositor
    // frames. DOM continuity does not establish native display continuity.
    await page.evaluate(()=>{
      const panel=document.querySelector('[data-shortcut-modal="settings"]')||document.querySelector('[role="dialog"][aria-modal="true"]')
      const root=document.querySelector('[data-vr-settings-ia]')
      const overlay=panel?.parentElement
      const state={sampled:0,missing:0,changed:0,maskMissing:0,active:true,frame:0}
      const mask=overlay&&[...overlay.children].find(n=>n!==panel)
      const tick=()=>{
        if(!state.active)return
        const current=document.querySelector('[data-shortcut-modal="settings"]')||document.querySelector('[role="dialog"][aria-modal="true"]')
        const visible=el=>!!el&&el.isConnected&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none'&&Number(getComputedStyle(el).opacity)>.01
        state.sampled++
        if(!visible(panel)||!visible(overlay))state.missing++
        if(current!==panel||document.querySelector('[data-vr-settings-ia]')!==root)state.changed++
        if(mask&&!visible(mask))state.maskMissing++
        state.frame=requestAnimationFrame(tick)
      }
      window.__dvrWheelShellProbe=state
      state.frame=requestAnimationFrame(tick)
    })
    let cdp, frames=[],captureError,shellDom;
    try{
      cdp=await page.context().newCDPSession(page);
      cdp.on('Page.screencastFrame',event=>{
        if(frames.length<120)frames.push({data:event.data,timestamp:event.metadata?.timestamp});
        void cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{});
      });
      await cdp.send('Page.startScreencast',{format:'jpeg',quality:80,everyNthFrame:1,maxWidth:1280,maxHeight:900});
      await page.mouse.move(scrollBox.x,scrollBox.y);
      for(let i=0;i<40;i++){await page.mouse.wheel(0,Math.floor(i/5)%2===0?440:-440);await page.waitForTimeout(35);}
      await page.waitForTimeout(180);
      await cdp.send('Page.stopScreencast');
    }catch(error){captureError=String(error);}
    finally{if(cdp)await cdp.detach().catch(()=>{});shellDom=await page.evaluate(()=>{const s=window.__dvrWheelShellProbe;if(!s)return null;s.active=false;cancelAnimationFrame(s.frame);delete window.__dvrWheelShellProbe;return {sampled:s.sampled,missing:s.missing,changed:s.changed,maskMissing:s.maskMissing}}).catch(()=>null);}
    // Keep failure evidence even if geometry or pixel analysis subsequently fails.
    for(let i=0;i<frames.length;i++)await writeFile(prefix+'-'+palette+'-scroll-frame-'+String(i).padStart(3,'0')+'.jpg',Buffer.from(frames[i].data,'base64'));
    const manifestPath=prefix+'-'+palette+'-scroll-frames.json';
    const manifest={count:frames.length,captureError,scrollBox,shellBox,shellDom,closedControlSeparation:separation,timestamps:frames.map(x=>x.timestamp)};
    await writeFile(manifestPath,JSON.stringify(manifest,null,2));
    assert.equal(captureError,undefined,'Chromium compositor screencast must complete');
    assert.ok(frames.length>=8,'real wheel scrolling must yield at least eight compositor frames');
    // Electron/CDP pages may have no Playwright viewport override. CSS viewport
    // geometry is available from the real renderer. Crop the scrolling surface,
    // not the outer dialog (its persistent navigation can mask a white content pane).
    const blankFrames=[],missingShellFrames=[];
    for(let i=0;i<frames.length;i++){
      const shell=classify(await railPixels(Buffer.from(frames[i].data,'base64')))
      if(shell.missing)missingShellFrames.push({index:i,...shell})
      const frame=sharp(Buffer.from(frames[i].data,'base64'));
      const meta=await frame.metadata();
      const scaleX=meta.width/scrollBox.viewportWidth,scaleY=meta.height/scrollBox.viewportHeight;
      const left=Math.max(0,Math.floor(scrollBox.left*scaleX)),top=Math.max(0,Math.floor(scrollBox.top*scaleY));
      const right=Math.min(meta.width,Math.ceil(scrollBox.right*scaleX)),bottom=Math.min(meta.height,Math.ceil(scrollBox.bottom*scaleY));
      assert.ok(right>left&&bottom>top,'scrolling content crop must lie inside the compositor frame');
      const pixels=await frame.extract({left,top,width:right-left,height:bottom-top}).resize({width:128}).toColourspace('srgb').removeAlpha().raw().toBuffer();
      let sum=0,sum2=0,white=0,count=pixels.length/3;
      for(let j=0;j<pixels.length;j+=3){const y=.2126*pixels[j]+.7152*pixels[j+1]+.0722*pixels[j+2];sum+=y;sum2+=y*y;if(y>=248)white++;}
      const mean=sum/count,variance=Math.max(0,sum2/count-mean*mean),whiteRatio=white/count;
      if(mean>=248&&variance<=20&&whiteRatio>=.99)blankFrames.push({index:i,mean:Number(mean.toFixed(2)),variance:Number(variance.toFixed(2)),whiteRatio:Number(whiteRatio.toFixed(3))});
    }
    await writeFile(manifestPath,JSON.stringify({...manifest,blankFrames,missingShellFrames},null,2));
    assert.ok(shellDom&&shellDom.sampled>=8,'Host shell must be sampled during actual wheel input')
    assert.equal(shellDom.missing+shellDom.changed+shellDom.maskMissing,0,'Host Settings shell, mask and DVR root must remain present during wheel input')
    assert.deepEqual(missingShellFrames,[],'compositor must not reveal the underlying chat by dropping the Settings shell');
    assert.deepEqual(blankFrames,[],'settings surface must not collapse into a blank white compositor frame');
    console.log('Product UX compositor frame evidence',JSON.stringify({palette,count:frames.length,captureError}));
    if(options.dirty){
      await root.locator('[data-vr-save-page="general"] .vr-ia-discard').click()
      await page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia]')?.getAttribute('data-vr-dirty')==='0')
    }
    if(!wasOpen)await advanced.click();
    // A native-only control in the identical macOS renderer, profile, palette
    // and Settings shell. This is diagnostic, not a substitute for physical
    // display evidence on the maintainer's machine.
    if(process.platform==='darwin'&&!options.dirty){
      const nativeManifest={palette,qualified:false,section:null,count:0,missingShellFrames:[]}
      let nativeCdp
      try{
        let nativeBox
        for(const section of [/^(Models|模型)$/, /^(General|通用(?:设置)?)$/]){
          const entry=dialog.locator('nav').getByRole('button',{name:section})
          if(await entry.count()!==1)continue
          await entry.click()
          await root.waitFor({state:'hidden'})
          nativeBox=await dialog.evaluate(el=>{
            const nodes=[...el.querySelectorAll('*')].filter(n=>!n.closest('nav')&&n.clientWidth>100&&n.clientHeight>100&&n.scrollHeight>n.clientHeight+8&&/auto|scroll/.test(getComputedStyle(n).overflowY))
            const n=nodes.find(n=>getComputedStyle(n).gridArea==='options')||nodes.sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
            if(!n)return null
            const r=n.getBoundingClientRect(),left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom)
            if(right<=left||bottom<=top)return null
            return {x:(left+right)/2,y:(top+bottom)/2,range:n.scrollHeight-n.clientHeight}
          })
          if(nativeBox){nativeManifest.section=String(section);break}
        }
        if(nativeBox){
          await page.mouse.move(nativeBox.x,nativeBox.y)
          const nativeOpen=await railPixels(await page.screenshot({path:prefix+'-'+palette+'-native-open-control.png',animations:'disabled'}))
          const nativeSeparation=distance(nativeOpen,closed)
          nativeManifest.separation=nativeSeparation
          nativeManifest.scrollRange=nativeBox.range
          if(nativeSeparation>=5){
            const nativeFrames=[]
            nativeCdp=await page.context().newCDPSession(page)
            nativeCdp.on('Page.screencastFrame',event=>{
              if(nativeFrames.length<120)nativeFrames.push(event.data)
              void nativeCdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
            })
            await nativeCdp.send('Page.startScreencast',{format:'jpeg',quality:80,everyNthFrame:1,maxWidth:1280,maxHeight:900})
            for(let i=0;i<40;i++){await page.mouse.wheel(0,Math.floor(i/5)%2===0?440:-440);await page.waitForTimeout(35)}
            await page.waitForTimeout(180)
            await nativeCdp.send('Page.stopScreencast')
            nativeManifest.count=nativeFrames.length
            for(let i=0;i<nativeFrames.length;i++){
              const buffer=Buffer.from(nativeFrames[i],'base64')
              const pixels=await railPixels(buffer),toOpen=distance(pixels,nativeOpen),toClosed=distance(pixels,closed)
              if(toClosed<nativeSeparation*.72&&toOpen>nativeSeparation*.48&&toClosed<toOpen)nativeManifest.missingShellFrames.push({index:i,toOpen,toClosed})
              await writeFile(prefix+'-'+palette+'-native-scroll-'+String(i).padStart(3,'0')+'.jpg',buffer)
            }
            nativeManifest.qualified=nativeFrames.length>=8
            if(!nativeManifest.qualified)nativeManifest.reason='insufficient compositor frames'
          }else nativeManifest.reason='native open/closed rail references not distinguishable'
        }else nativeManifest.reason='no scrollable native section in disposable fixture'
      }catch(error){nativeManifest.reason=String(error)}
      finally{
        if(nativeCdp)await nativeCdp.detach().catch(()=>{})
        await writeFile(prefix+'-'+palette+'-native-scroll-control.json',JSON.stringify(nativeManifest,null,2))
        console.log('Native Host scroll control',JSON.stringify(nativeManifest))
        await openVisionSettings()
      }
    }

}
