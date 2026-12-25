import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { SETTINGS_CHUNK,baseSettings,harness,one,findAll,textOf,button,card,settle } from './helpers/native-settings-harness.js'

test('retired Settings IA decorator is absent and native Settings is the sole owner',()=>{
  for(const root of ['../src/lib/','../lib/'])assert.equal(existsSync(new URL(root+'settings-ia-client-prelude.js',import.meta.url)),false)
  assert.doesNotMatch(SETTINGS_CHUNK,/data-vision-router-settings-ia|previousElementSibling|nextElementSibling/)
  const tree=harness().tree()
  assert.equal(findAll(tree,n=>n.props?.['data-vr-settings-ia']==='1').length,1)
  for(const id of ['general','strategy','local','advanced','diagnostics'])assert.equal(findAll(tree,n=>n.props?.['data-vr-settings-card']===id).length,1)
})

test('property: privacy disclosure follows saved policy, not draft, origin or storage failure',()=>{
  fc.assert(fc.property(fc.boolean(),fc.boolean(),fc.boolean(),fc.boolean(),fc.boolean(),(saved,draft,free,local,brokenStorage)=>{
    const storage=brokenStorage?{getItem(){throw Error('denied')},setItem(){throw Error('denied')}}:undefined
    const view=harness({value:baseSettings({localOnlyVision:saved,freeFallback:free}),drafts:{localOnlyVision:draft},local,storage})
    const tree=view.tree(),notice=one(tree,n=>n.props?.['data-vr-egress-notice']==='visible')
    assert.equal(notice.props['data-vr-egress-policy'],saved?'local-only':'cloud-allowed')
    assert.equal(findAll(notice,n=>n.props?.['data-vr-egress-pending']==='1').length,saved===draft?0:1)
    const copy=textOf(notice)
    assert.match(copy,/结果文字.*出网|结果文字.*云端聊天模型/)
    assert.match(copy,/原生.*图片输入/)
    if(saved)assert.match(copy,/仅允许本地视觉|仅限制 DVR 视觉请求/)
    else{assert.match(copy,/上传图片、裁剪和提示词/);assert.match(copy,/免费或免 Key 不等于离线/)}
    const freeRow=one(tree,n=>n.props?.['data-vr-model-source']==='free')
    const state=one(freeRow,n=>n.props?.className==='vr-ia-free-status')
    assert.equal(state.children[0],saved?'已暂停':free?'未验证':'已关闭')
    assert.equal(one(freeRow,n=>n.props?.role==='switch').props.disabled,draft)
    assert.equal(view.calls.length,0)
  }),{numRuns:100,seed:9601})
})

test('property: native readiness trusts Host declaration and structural eligibility over inferred image support',()=>{
  fc.assert(fc.property(fc.constantFrom('ready','loading','error'),fc.constantFrom(undefined,true,false),fc.constantFrom(undefined,['text'],['text','image']),fc.boolean(),(status,attemptable,declared,image)=>{
    const provider='demo',model='vision'
    const cap={attemptable,hostInputModalities:declared,image}
    const view=harness({value:baseSettings({providers:[{provider,model,fallbacks:[]}]}),caps:{status,capabilities:{demo:{vision:cap}},builtinFallback:[]}})
    const tree=view.tree()
    const rows=findAll(tree,n=>n.props?.['data-vr-model-readiness']).map(n=>n.props['data-vr-model-readiness'])
    if(status==='loading')assert.deepEqual(rows,[])
    else if(status==='error')assert.deepEqual(rows,['unknown'])
    else if(attemptable===false)assert.deepEqual(rows,['blocked'])
    else if(declared&&declared.length&&!declared.includes('image')){assert.deepEqual(rows,['text-only']);assert.match(textOf(tree),/设置 → 模型/);assert.match(textOf(tree),/重新检测/)}
    else if(image)assert.deepEqual(rows,[])
    else assert.deepEqual(rows,['unknown'])
    assert.doesNotMatch(textOf(tree),/识图已就绪/)
  }),{numRuns:100,seed:9602})
})

test('native strategy owns depth and independent optional cap; advanced owns network and whole-turn timeout',()=>{
  const strategy=card(harness({page:'strategy',value:baseSettings({structuredVisionBootstrap:true,visionDepthMaxCalls:5})}).tree(),'strategy')
  assert.equal(findAll(strategy,n=>n.props?.['data-vr-depth-strategy']==='1').length,1)
  assert.equal(findAll(strategy,n=>n.props?.['data-vr-depth-cap-toggle']==='1').length,1)
  assert.equal(findAll(strategy,n=>n.props?.['data-vr-depth-cap-value']==='1').length,1)
  assert.match(textOf(strategy),/自定义识图引导/)
  const advanced=card(harness({page:'advanced',value:baseSettings({routing:true})}).tree(),'advanced')
  for(const label of ['性能与稳定性','首次识图后的整轮时间上限','不限制（推荐）','识图模式范围','自动允许已启用模型使用识图','视觉专用代理覆盖','DSH/Host','兼容模式','开发者设置'])assert.ok(textOf(advanced).includes(label),label)
  assert.doesNotMatch(textOf(advanced),/OCR 默认引擎/)
})

test('remote and local users can edit connection preferences; OS-only actions require a local page',()=>{
  for(const location of [{hostname:'127.0.0.1'},{hostname:'app',protocol:'dsh-app:'},{hostname:'10.0.0.20'},{hostname:'example.test',protocol:'https:'}]){
    const view=harness({cards:{general:true,local:true,localModels:true,localKey:'localLmStudio'},location})
    const tree=view.tree(),local=card(tree,'local')
    assert.match(textOf(local),/允许 Agent 读取桌面截图/)
    assert.match(textOf(local),/OCR 默认引擎/)
    assert.equal(findAll(tree,n=>n.props?.['data-vr-local-model-editor']==='1').length,1)
    assert.equal(findAll(tree,n=>n.props?.['data-vr-ocr-panel']==='1').length,location.hostname==='127.0.0.1'||location.protocol==='dsh-app:'?1:0)
  }
})

test('#822: unavailable local and remote scopes expose their own actionable error',()=>{
  const local=harness({status:'unavailable',writable:false,mode:'host'}).tree()
  assert.match(textOf(local),/本地设置不可用/)
  assert.match(textOf(local),/\/_dsh\/vision-router\/local-settings/)
  assert.doesNotMatch(textOf(local),/远程设置通道不可用/)
  const remote=harness({status:'unavailable',writable:false,mode:'remote',local:false}).tree()
  assert.match(textOf(remote),/远程设置通道不可用/)
  assert.doesNotMatch(textOf(remote),/本地设置不可用/)
  assert.match(textOf(remote),/重试/)
})

test('property: OCR mutations retry once only for the exact pre-mutation token rejection',async()=>{
  await fc.assert(fc.asyncProperty(fc.constantFrom(200,403,409,500),fc.constantFrom('invalid OCR operation token','cross-origin OCR operation rejected','native OCR archive integrity mismatch'),fc.boolean(),async(status,error,retrySuccess)=>{
    const posts=[]
    // Mock one-time tokens are generated per case, never committed credentials.
    const previousToken=randomUUID(),refreshedToken=randomUUID()
    const value={token:previousToken,ppocrv6:{supported:true,onlineAvailable:true,canDownload:true}}
    const reply=(status,body)=>({ok:status===200,status,json:async()=>body})
    const view=harness({page:'local',extraStates:{13:{status:'ready',value}},fetchImpl:async(url,init)=>{
      if(init.method!=='POST')return reply(200,{ok:true,token:refreshedToken,ppocrv6:{installed:true}})
      posts.push([String(url),init.headers['x-dsh-vision-router-ocr-token']])
      if(posts.length===1)return reply(status,status===200?{ok:true}:{ok:false,error})
      return reply(retrySuccess?200:403,retrySuccess?{ok:true}:{ok:false,error:'invalid OCR operation token'})
    }})
    const download=button(view.tree(),'下载并安装 PP-OCRv6')
    assert.equal(download.props.disabled,false)
    download.props.onClick()
    await settle()
    const retry=status===403&&error==='invalid OCR operation token'
    assert.equal(posts.length,retry?2:1)
    assert.equal(posts[0][1],previousToken)
    if(retry)assert.equal(posts[1][1],refreshedToken)
    assert.ok(posts.every(([url])=>url.endsWith('engine=ppocrv6&action=download')))
  }),{numRuns:80,seed:9603})
})

// Both supported engines use the actual package-owned Settings action. A
// missing/throwing dialog is not consent, and non-boolean bridge values
// cannot authorize a destructive request. A normal cancel leaves state alone.
test('native OCR removal requires affirmative confirmation for both managed engines',async()=>{
  for(const [engine,labels] of [['ppocrv6',['卸载 PP-OCRv6','Remove PP-OCRv6']],['tesseract',['卸载插件版','Remove plugin copy']]]){
    for(const [lang,label] of [['zh-CN',labels[0]],['en-US',labels[1]]]){
      for(const [name,confirmImpl,allowed,unavailable] of [
        ['missing',null,false,true],['throwing',()=>{throw Error('dialog unavailable')},false,true],
        ['cancel',()=>false,false,false],['undefined',()=>undefined,false,false],
        ['truthy',()=>({accepted:true}),false,false],['affirmative',()=>true,true,false],
      ]){
        const value={token:randomUUID(),ppocrv6:{supported:true,installed:true,canUninstall:true},tesseract:{managedInstalled:true,canUninstall:true}}
        const view=harness({page:'local',lang,confirmImpl,extraStates:{13:{status:'ready',value}},fetchImpl:async()=>({ok:true,status:200,json:async()=>({ok:true})})})
        const remove=button(view.tree(),label)
        assert.equal(remove.props.disabled,false)
        remove.props.onClick()
        await settle()
        const posts=view.fetchCalls.filter(([,init])=>init.method==='POST')
        assert.equal(posts.length,allowed?1:0,engine+' '+lang+' '+name)
        if(allowed)assert.match(String(posts[0][0]),new RegExp('engine='+engine+'&action=uninstall$'))
        if(unavailable){
          const error=view.stateWrites.find(({next})=>next?.status==='ready'&&typeof next.error==='string')
          assert.ok(error,engine+' '+lang+' missing actionable error')
          assert.equal(error.next.value,value)
        }
      }
    }
  }
})


test('all Settings dialogs refuse silent non-modal fallback',()=>{
  const open=harness().owner.openSettingsModal
  assert.equal(typeof open,'function')
  assert.equal(open(null),false)
  assert.equal(open({open:false}),false)
  assert.equal(open({open:false,showModal(){throw Error('not supported')}}),false)
  assert.equal(open({open:true,showModal(){},matches(){return false}}),false)
  assert.equal(open({open:false,showModal(){this.open=true},matches(selector){return selector===':modal'}}),true)
  assert.equal(open({open:true,showModal(){},matches(){return true}}),true)
})

test('OCR progress displays actual bytes and distinct phases in both languages; initiating and reopened Settings poll read-only', async()=>{
  for(const lang of ['zh-CN','en-US'])for(const status of ['running','ready']){
    const timers=[],value={token:'fixture',busy:status==='ready',ppocrv6:{supported:true},progress:{phase:'downloading',source:'mirror',receivedBytes:1048576,totalBytes:2097152}}
    const view=harness({page:'local',lang,extraStates:{13:{status,value}},timerImpl:(fn,ms)=>{timers.push({fn,ms});return timers.length},fetchImpl:async(url)=>({ok:true,status:200,json:async()=>String(url).endsWith('?progress=1')?{ok:true,busy:true,progress:{phase:'verifying'}}:{ok:true,...value}})})
    const tree=view.tree();const meter=one(tree,n=>n.type==='progress'&&n.props?.max===2097152)
    assert.equal(meter.props.value,1048576);assert.match(textOf(tree),/1\.0 \/ 2\.0 MiB/);assert.match(textOf(tree),lang==='zh-CN'?/镜像重试/:/mirror retry/)
    const cleanup=await view.runEffects(); const poll=timers.find(x=>x.ms===1000);assert.ok(poll);poll.fn();await settle()
    assert.ok(view.fetchCalls.some(([url,init])=>String(url).endsWith('local-ocr?progress=1')&&init.method!=='POST'))
    assert.equal(view.fetchCalls.some(([,init])=>init.method==='POST'),false)
    const write=view.stateWrites.filter(w=>w.slot===13&&typeof w.next==='function').at(-1);assert.ok(write)
    const next=write.next({status,value});assert.equal(next.status,status);assert.equal(next.value.progress.phase,'verifying')
    const terminal={status:'ready',value:{busy:false}};assert.equal(write.next(terminal),terminal)
    cleanup()
    const stage=harness({page:'local',lang,extraStates:{13:next}}).tree();assert.match(textOf(stage),lang==='zh-CN'?/正在校验 PP-OCRv6/:/Verifying PP-OCRv6/)
    const installing=harness({page:'local',lang,extraStates:{13:{status,value:{...value,progress:{phase:'installing'}}}}}).tree();assert.match(textOf(installing),lang==='zh-CN'?/正在安装 PP-OCRv6 并校验/:/Installing PP-OCRv6 and verifying/)
  }
})

test('OCR progress GET times out, resumes read-only polling, and aborts on removal of Settings', async()=>{
  const timers=[], signals=[],value={busy:true,progress:{phase:'downloading',source:'registry',receivedBytes:10,totalBytes:20}}
  const view=harness({page:'local',extraStates:{13:{status:'ready',value}},timerImpl:(fn,ms)=>{const timer={fn,ms,cleared:false};timers.push(timer);return timer},clearTimerImpl:t=>{if(t)t.cleared=true},fetchImpl:async(url,init)=>{
    if(String(url).endsWith('?progress=1'))return new Promise((_,reject)=>{signals.push(init.signal);init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})})
    return {ok:true,status:200,json:async()=>({ok:true,...value})}
  }})
  view.tree();const cleanup=await view.runEffects();timers.find(t=>t.ms===1000).fn();await settle();assert.equal(signals.length,1)
  timers.find(t=>t.ms===5000).fn();await settle();assert.equal(signals[0].aborted,true)
  const clear=view.stateWrites.filter(w=>w.slot===13&&typeof w.next==='function').at(-1);assert.equal(clear.next({status:'ready',value}).value.progress,null)
  const retry=timers.filter(t=>t.ms===1000).at(-1);retry.fn();await settle();assert.equal(signals.length,2);assert.equal(signals[1].aborted,false)
  const writes=view.stateWrites.length;cleanup();await settle();assert.equal(signals[1].aborted,true);assert.equal(view.stateWrites.length,writes)
  assert.equal(view.fetchCalls.some(([,init])=>init.method==='POST'),false)
})
