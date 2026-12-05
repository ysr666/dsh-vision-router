// Diagnostic only. The driver runs against disposable, pinned worktrees.
// No production switch, no installed-user settings or credentials.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'

function replaceOne(source, from, to, label) {
  assert.equal(source.split(from).length, 2, 'diagnostic anchor: ' + label)
  return source.replace(from,to)
}
async function prepare(root, arm) {
  const edit = (path, fn) => {
    const file=join(root,path)
    writeFileSync(file,fn(readFileSync(file,'utf8')))
  }
  // Reuse the real, disposable Desktop Host fixture but skip unrelated
  // onboarding/toggle/save/LLM acceptance after successful boot.
  copyFileSync(fileURLToPath(import.meta.url),join(root,'scripts/settings-scroll-causal.mjs'))
  edit('scripts/dsh-desktop-renderer-e2e.mjs',s=>{
    s=replaceOne(s,"import assert from 'node:assert/strict'","import assert from 'node:assert/strict'\nimport { captureCausalScroll } from './settings-scroll-causal.mjs'","diagnostic import")
    s=replaceOne(s,"    '- id: vision-router',\n    '  config:',","    '- id: vision-router',\n    '  config:',\n    '    onboardingSeen: true',","common fixture: onboarding already seen")
    s=replaceOne(s,"  reportPhase('vision-toggle-ready')","  reportPhase('vision-toggle-ready')\n  if (process.env.DVR_CAUSAL_CASE) {\n    await captureCausalScroll(page, process.env.DVR_CAUSAL_CASE, process.env.DVR_CAUSAL_OUTPUT, rendererErrors)\n  } else {","diagnostic entry")
    const end=s.indexOf('\n} catch (error) {\n  if (page && screenshotPath)')
    assert.ok(end>0,'fixture try/finally boundary')
    return s.slice(0,end)+'\n  }'+s.slice(end)
  })
  if(arm==='B'){
    edit('src/lib/client.js',s=>{
      s=replaceOne(s,"    function ensureGuideRuntime(t = guideTranslator) {","    function ensureGuideRuntime(t = guideTranslator) {\n      return // diagnostic: no guide runtime, including replay","B runtime")
      return replaceOne(s,"      ctx.effect(() => installVisionSettingsGuide(t), 'vision-router: model selection guide')","      // diagnostic B: guide activation disabled","B activation")
    })
  }
  if(arm==='C'||arm==='D'){
    edit('src/lib/web/index.js',s=>replaceOne(replaceOne(s,'  installers.routingSection(ctx)','  // diagnostic: routing DOM reconciler disabled','C routing'),'  installers.benchmarkPanel(ctx)','  // diagnostic: benchmark DOM reconciler disabled','C benchmark'))
    edit('src/lib/remote-settings-bridge.js',s=>replaceOne(s,'  installV2SettingsIaIntegration(ctx)','  // diagnostic: v2 DOM reconciler disabled','C v2'))
    edit('src/lib/vision-background-benchmark.js',s=>replaceOne(s,'  installVisionExactCheckClient(ctx)','  // diagnostic: exact check DOM reconciler disabled','C exact'))
  }
  if(arm==='D'){
    // Extract the exact old transformed React component and its helpers.
    // C -> D removes the two Settings factory decorators, not the UI tree.
    const { SETTINGS_NATIVE_CARD_IA_PRELUDE: old }=await import(pathToFileURL(join(root,'src/lib/settings-native-card-layout.js')).href)
    const a=old.indexOf('(function(){'),b=old.indexOf('  function wrapSlots(')
    assert.ok(a>=0&&b>a,'old generated component boundary')
    const component=old.slice(a,b)+'\nreturn { makeComponent, patchCopy };\n})()'
    assert.ok(component.includes('function makeComponent(')&&component.includes('function patchCopy('))
    edit('src/lib/client.js',s=>{
      s=replaceOne(s,'    function apply(ctx) {','    const causalDirectSettings = '+component+'\n    function apply(ctx) {','D direct component source')
      const start=s.indexOf('      const VisionRouterSettingsSection = (sectionProps) =>')
      const end=s.indexOf('      ctx.effect(',start)
      assert.ok(start>=0&&end>start,'D slot declaration')
      s=s.slice(0,start)+'      const VisionRouterSettingsSection = causalDirectSettings.makeComponent(React, exports)\n'+s.slice(end)
      // Locale copy remains equivalent, without the context proxy.
      return replaceOne(s,"ctx.locale.register(NS, { zh, en })","ctx.locale.register(NS, causalDirectSettings.patchCopy(NS, { zh, en }))","D direct locale")
    })
    // Preserve both original stylesheets and removal of earlier script
    // markers by the old carrier. Only its executable factory body is inert.
    edit('src/lib/settings-factory-lifecycle.js',s=>{
      const start=s.indexOf('export const SETTINGS_FACTORY_LIFECYCLE_PRELUDE = String.raw')
      const end=s.indexOf('\n/**',start)
      assert.ok(start>=0&&end>start,'D factory carrier')
      return s.slice(0,start)+"export const SETTINGS_FACTORY_LIFECYCLE_PRELUDE = '/* causal D: direct component */'\n"+s.slice(end)
    })
  }
  execFileSync(process.execPath,['--check',join(root,'src/lib/client.js')],{stdio:'inherit'})
  execFileSync(process.execPath,['--check',join(root,'scripts/dsh-desktop-renderer-e2e.mjs')],{stdio:'inherit'})
}

export async function captureCausalScroll(page, arm, out, rendererErrors) {
  assert.ok(out,'DVR_CAUSAL_OUTPUT is required')
  mkdirSync(out,{recursive:true})
  const dialog=page.getByRole('dialog',{name:/^(Settings|设置)$/})
  const root=page.locator('[data-vr-settings-ia="1"]')
  const menu=page.getByRole('button',{name:/账号菜单|Account menu/i})
  const open=async()=>{
    if(!await dialog.isVisible()){
      await menu.click()
      await page.getByRole('menuitem',{name:/设置|Settings/i}).click()
      await dialog.waitFor({state:'visible'})
    }
  }
  const close=async()=>{
    if(await dialog.isVisible()){
      await dialog.getByRole('button',{name:/^(Close|关闭)$/}).click()
      await dialog.waitFor({state:'hidden'})
    }
  }
  const select=async(name)=>{await open();await dialog.locator('nav').getByRole('button',{name}).click()}
  const geometry=()=>dialog.evaluate(el=>{
    const r=el.querySelector('[data-vr-settings-ia]')
    const nav=el.querySelector('nav'), nr=nav?.getBoundingClientRect()
    let scroller=r
    while(scroller&&!(scroller.scrollHeight>scroller.clientHeight+8&&/auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement
    if(!r){
      scroller=[...el.querySelectorAll('*')].filter(n=>!n.closest('nav')&&n.clientWidth>100&&n.clientHeight>100&&n.scrollHeight>n.clientHeight+8&&/auto|scroll/.test(getComputedStyle(n).overflowY)).sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
    }
    if(!scroller||!nr)return null
    scroller.scrollTop=0
    const sr=scroller.getBoundingClientRect()
    const crop=(box,height)=>({left:Math.max(0,box.left+4),top:Math.max(0,box.top+4),right:Math.min(innerWidth,box.right-4),bottom:Math.min(innerHeight,box.bottom-4,box.top+height)})
    return {nav:crop(nr,220),scroll:crop(sr,10000),range:scroller.scrollHeight-scroller.clientHeight,viewport:[innerWidth,innerHeight],devicePixelRatio,root:!!r}
  })
  const manifest=[]
  const save=async()=>writeFile(join(out,'manifest.json'),JSON.stringify({arm,platform:process.platform,rendererErrors:rendererErrors.length,capture:'CDP compositor + rAF; not physical display',trials:manifest},null,2))
  // Repeat the same wheel sequence in the same palette and viewport.
  // Manual mode allows a physical Mac operator to use the trackpad; its OS
  // screen recording must be collected independently and timestamped.
  const manualMs=Math.max(0,Math.min(60000,Number(process.env.DVR_CAUSAL_MANUAL_MS)||0))
  async function trial(label,palette,index,section){
    const prefix=join(out,label+'-'+palette+'-'+index)
    const record={label,palette,index,qualified:false}
    manifest.push(record)
    let cdp,dom,frames=[]
    try {
      await close()
      const closed=await page.screenshot({path:prefix+'-closed.png',animations:'disabled'})
      await open()
      if(section==='dvr'){
        await dialog.locator('nav').getByText('Vision Router',{exact:true}).click()
        await root.waitFor({state:'visible'})
        const advanced=root.locator('[data-vr-settings-card="advanced"] button.vr-ia-plugin-card-header')
        if(await advanced.getAttribute('aria-expanded')!=='true')await advanced.click()
      }else{
        await select(/^(Models|模型)$/)
      }
      await page.waitForTimeout(350)
      let box=await geometry()
      if(section==='native'&&!box){await select(/^(General|通用(?:设置)?)$/);box=await geometry()}
      assert.ok(box&&box.range>8&&box.root===(section==='dvr'),'qualified scroll surface required')
      record.geometry=box
      const point={x:(box.scroll.left+box.scroll.right)/2,y:(box.scroll.top+box.scroll.bottom)/2}
      await page.mouse.move(point.x,point.y)
      const opened=await page.screenshot({path:prefix+'-open.png',animations:'disabled'})
      async function pixels(buffer){
        const f=sharp(buffer),m=await f.metadata(),x=m.width/box.viewport[0],y=m.height/box.viewport[1]
        const left=Math.max(0,Math.floor(box.nav.left*x)),top=Math.max(0,Math.floor(box.nav.top*y)),right=Math.min(m.width,Math.ceil(box.nav.right*x)),bottom=Math.min(m.height,Math.ceil(box.nav.bottom*y))
        return f.extract({left,top,width:right-left,height:bottom-top}).resize(96,128,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
      }
      const a=await pixels(opened),b=await pixels(closed)
      const distance=(p,q)=>{let n=0;for(let i=0;i<p.length;i++)n+=Math.abs(p[i]-q[i]);return n/p.length}
      const separation=distance(a,b)
      record.separation=separation
      assert.ok(separation>=5,'open/closed control not distinguishable')
      await dialog.evaluate(panel=>{
        const root=panel.querySelector('[data-vr-settings-ia]'),overlay=panel.parentElement,mask=[...overlay.children].find(n=>n!==panel)
        let scroller=root
        while(scroller&&!(scroller.scrollHeight>scroller.clientHeight+8&&/auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement
        if(!root)scroller=[...panel.querySelectorAll('*')].filter(n=>!n.closest('nav')&&n.clientWidth>100&&n.clientHeight>100&&n.scrollHeight>n.clientHeight+8&&/auto|scroll/.test(getComputedStyle(n).overflowY)).sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
        const state={rows:[],active:true,frame:0}
        const visible=n=>!!n&&n.isConnected&&n.getClientRects().length>0&&getComputedStyle(n).display!=='none'&&getComputedStyle(n).visibility!=='hidden'&&Number(getComputedStyle(n).opacity)>.01
        const tick=t=>{
          if(!state.active)return
          const current=document.querySelector('[data-shortcut-modal="settings"]')||document.querySelector('[role="dialog"][aria-modal="true"]')
          state.rows.push({t,scroll:scroller?.scrollTop??null,panel:visible(panel),overlay:visible(overlay),mask:mask?visible(mask):null,same:current===panel,root:root?root===panel.querySelector('[data-vr-settings-ia]')&&root.isConnected:null})
          if(state.rows.length<12000)state.frame=requestAnimationFrame(tick)
        }
        window.__dvrCausalScroll=state
        state.frame=requestAnimationFrame(tick)
      })
      cdp=await page.context().newCDPSession(page)
      cdp.on('Page.screencastFrame',event=>{
        if(frames.length<1800)frames.push({data:event.data,t:event.metadata?.timestamp})
        void cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
      })
      await cdp.send('Page.startScreencast',{format:'jpeg',quality:80,everyNthFrame:1,maxWidth:1280,maxHeight:900})
      if(manualMs){console.log('CAUSAL TRACKPAD START',label,palette,index,new Date().toISOString());await page.waitForTimeout(manualMs)}
      else for(let i=0;i<40;i++){await page.mouse.wheel(0,Math.floor(i/5)%2===0?440:-440);await page.waitForTimeout(35)}
      await page.waitForTimeout(250)
      await cdp.send('Page.stopScreencast')
      record.input=manualMs?'physical trackpad operator':'CDP wheel'
    }catch(e){record.error=String(e)}
    finally{
      if(cdp)await cdp.detach().catch(()=>{})
      dom=await page.evaluate(()=>{const s=window.__dvrCausalScroll;if(!s)return null;s.active=false;cancelAnimationFrame(s.frame);delete window.__dvrCausalScroll;return s.rows}).catch(()=>null)
      record.dom=dom
      for(let i=0;i<frames.length;i++)await writeFile(prefix+'-frame-'+String(i).padStart(4,'0')+'.jpg',Buffer.from(frames[i].data,'base64'))
      record.frames=frames.length
      record.timestamps=frames.map(f=>f.t)
      await save()
    }
    if(!record.error&&dom&&frames.length>=8){
      const scrolls=dom.map(d=>d.scroll).filter(Number.isFinite)
      record.travel=scrolls.length?Math.max(...scrolls)-Math.min(...scrolls):0
      record.domDropouts=dom.filter(d=>!d.panel||!d.overlay||d.mask===false||!d.same||d.root===false)
      const box=record.geometry
      async function pixels(buffer){
        const f=sharp(buffer),m=await f.metadata(),x=m.width/box.viewport[0],y=m.height/box.viewport[1]
        const left=Math.max(0,Math.floor(box.nav.left*x)),top=Math.max(0,Math.floor(box.nav.top*y)),right=Math.min(m.width,Math.ceil(box.nav.right*x)),bottom=Math.min(m.height,Math.ceil(box.nav.bottom*y))
        return f.extract({left,top,width:right-left,height:bottom-top}).resize(96,128,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
      }
      const a=await pixels(readFileSync(prefix+'-open.png')),b=await pixels(readFileSync(prefix+'-closed.png'))
      const distance=(p,q)=>{let n=0;for(let i=0;i<p.length;i++)n+=Math.abs(p[i]-q[i]);return n/p.length}
      record.compositorDropouts=[]
      for(let i=0;i<frames.length;i++){
        const p=await pixels(Buffer.from(frames[i].data,'base64')),toOpen=distance(p,a),toClosed=distance(p,b)
        if(toClosed<record.separation*.72&&toOpen>record.separation*.48&&toClosed<toOpen)record.compositorDropouts.push({i,toOpen,toClosed,t:frames[i].t})
      }
      record.qualified=dom.length>=8&&record.travel>=Math.min(100,box.range*.5)
      if(!record.qualified)record.error='insufficient real scroll movement or samples'
    }
    await save()
    console.log('CAUSAL RESULT',JSON.stringify({...record,dom:undefined,timestamps:undefined}))
  }
  for(const palette of ['light','dark']){
    await select(/^(General|通用(?:设置)?)$/)
    await dialog.getByRole('button',{name:palette==='dark'?/^(Dark|深色)$/:/^(Light|浅色)$/}).click()
    await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,palette==='dark')
    for(let i=1;i<=3;i++)await trial(arm,palette,i,'dvr')
    if(arm==='A')for(let i=1;i<=3;i++)await trial('E',palette,i,'native')
  }
  await close()
  await save()
  // A dropout is evidence, not a failed regression test. Unqualified trials
  // are not counted as clean; preserve the full manifests either way.
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [command,root,arm]=process.argv.slice(2)
  assert.equal(command,'prepare')
  assert.ok(['A','B','C','D','F'].includes(arm))
  await prepare(resolve(root),arm)
}
