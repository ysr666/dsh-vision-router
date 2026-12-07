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
