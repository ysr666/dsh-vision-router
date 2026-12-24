import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import {harness,baseSettings,one,card,saveButton,button,textOf,settle,SETTINGS_CHUNK} from './helpers/native-settings-harness.js'
test('acceptance harness: repeated renders restart the React hook cursor', () => {
  const view = harness({
    cards: {general:true,localModels:true,localKey:'localLmStudio'},
    drafts: { localLmStudio: { enabled: true, baseURL: 'http://localhost:1234/v1', model: '', format: 'openai' } },
  })
  const first = textOf(view.tree())
  const second = textOf(view.tree())
  assert.equal(second, first)
  assert.match(second, /请输入模型标识/)
})

test('acceptance: remote disabled/unavailable settings render an actionable state instead of blank', () => {
  const remote = harness({
    status: 'unavailable',
    writable: false,
    mode: 'remote',
    local: false,
    remoteDisabled: true,
    remoteReason: 'permission-disabled',
  })
  const text = textOf(remote.tree())
  assert.match(text, /远程设置未启用/)
  assert.match(text, /重试/)
})

test('acceptance: retired remote permission has no setting control regardless of stored value', () => {
  for(const value of [false,true,'true']) {
    const view=harness({page:'advanced',value:baseSettings({allowRemoteSettings:value}),user:{allowRemoteSettings:value}})
    assert.doesNotMatch(textOf(view.tree()),/允许可信 Host 远程修改设置/)
  }
})

test('acceptance: a resolved-but-unlanded write is retried and never treated as success', async () => {
  const view = harness({
    page: 'advanced',
    drafts: { cache: false },
    user: {},
    mutateScope() {
      // Deliberately resolve without changing snapshot.user: this is the exact
      // Host failure mode that previously produced false “saved” UI.
    },
  })
  saveButton(view.tree(), 'advanced').props.onClick(); await settle()
  assert.equal(view.calls.filter((call) => call[0] === 'set' && call[1] === 'cache').length, 2)
  assert.equal(view.calls.some((call) => call[0] === 'load'), true)
  assert.equal(view.stateWrites.some((write) => write.slot === 5 && write.next?.status === 'saved'), false)
  assert.equal(view.stateWrites.some((write) => write.slot === 5 && write.next?.status === 'error'), true)
})

test('acceptance: only landed fields clear while a failed draft remains reported', async () => {
  const view = harness({
    page: 'advanced',
    drafts: { cache: false, downscale: false },
    user: {},
    mutateScope({ key, value, snapshot, setSnapshot }) {
      if (key !== 'cache') return
      setSnapshot({ ...snapshot, value: { ...snapshot.value, [key]: value }, user: { ...snapshot.user, [key]: value } })
    },
  })
  saveButton(view.tree(), 'advanced').props.onClick(); await settle()
  const draftWrite = view.stateWrites.find((write) => write.slot === 1 && typeof write.next === 'function')
  assert.ok(draftWrite, 'landed fields must update the draft object')
  const nextDrafts = draftWrite.next({ cache: false, downscale: false })
  assert.equal(Object.hasOwn(nextDrafts, 'cache'), false)
  assert.equal(nextDrafts.downscale, false)
  assert.equal(view.stateWrites.some((write) => write.slot === 5 && write.next?.status === 'error'), true)
})

test('acceptance: saving desktop capture on triggers the native permission probe only after readback lands', async () => {
  const view = harness({ page: 'local', drafts: { desktopScreenshot: true } })
  saveButton(view.tree(), 'local').props.onClick(); await settle()
  assert.equal(view.fetchCalls.some(([url, init]) => url === '/_dsh/vision-router/request-screenshot-permission' && init?.method === 'POST'), true)
})

test('acceptance: overridden fields retain the user-layer reset path', async () => {
  const view = harness({ page: 'advanced', user: { cache: true } })
  button(card(view.tree(),'advanced'), '恢复默认').props.onClick(); await settle()
  assert.deepEqual(view.calls.find((call) => call[0] === 'unset'), ['unset', 'cache'])
})

test('acceptance: invalid numbers, blank enabled LM Studio, and half text fallback block save', () => {
  const badNumber = harness({ page: 'advanced', drafts: { timeoutMs: 999 } })
  assert.equal(saveButton(badNumber.tree(),'advanced').props.disabled, true)

  const badLocal = harness({
    cards: {general:true,localModels:true,localKey:'localLmStudio'},
    drafts: { localLmStudio: { enabled: true, baseURL: 'http://localhost:1234/v1', model: '', format: 'openai' } },
  })
  assert.equal(one(badLocal.tree(),n=>n.props?.['data-vr-local-editor-save']==='1').props.disabled, true)
  assert.match(textOf(badLocal.tree()), /请输入模型标识/)

  const badText = harness({
    page: 'advanced',
    value: baseSettings({ routing: true }),
    drafts: { textProvider: { provider: 'deepseek-official', model: '' } },
  })
  assert.equal(saveButton(badText.tree(),'advanced').props.disabled, true)
  assert.match(textOf(badText.tree()), /Provider 和 model 必须同时填写/)
})

test('acceptance: structural non-generative capability rejects stay out of the vision picker', () => {
  const view = harness({
    cards:{general:true,picker:true},
    value: baseSettings({ providers: [{ provider: 'openrouter', model: 'good-vl', fallbacks: [] }] }),
    catalog: {
      status: 'ready',
      failures: [],
      groups: [{ id: 'openrouter', name: 'OpenRouter', models: [{ id: 'good-vl' }, { id: 'bad-embedding-vl' }] }],
    },
    caps: {
      status: 'ready',
      builtinFallback: [],
      anonymousRpmPerModel: 2,
      capabilities: {
        openrouter: {
          'good-vl': { attemptable: true, image: true },
          'bad-embedding-vl': { attemptable: false, image: false, reason: 'non-generative' },
        },
      },
    },
  })
  const text = textOf(view.tree())
  assert.match(text, /good-vl/)
  assert.doesNotMatch(text, /bad-embedding-vl/)
})

test('acceptance: diagnostics retains operational controls from the previous settings surface', () => {
  const view = harness({ page: 'diagnostics' })
  const text = textOf(view.tree())
  for (const expected of ['测试连接', '重新检测模型', '打开日志文件夹', '复制诊断信息', '版本更新', '检查更新', '并非完整运行时诊断']) {
    assert.match(text, new RegExp(expected))
  }
})

test('acceptance: every necessary editable setting from the old surface has one destination in the new IA', () => {
  const expected = [
    'providers', 'freeFallback',
    'tool', 'structuredVisionBootstrap', 'visionDepth', 'visionDepthMaxCalls', 'guidanceOverrides',
    'localOllama', 'localLmStudio', 'desktopScreenshot',
    'downscale', 'downscaleMaxPixels', 'cache', 'cacheTtlSeconds', 'cacheMaxEntries',
    'timeoutMs', 'visionTaskTimeoutMs', 'visionTurnBudgetMs', 'ocrTimeoutMs', 'freeCloudFirst',
    'autoWrapProviders', 'wrappedProviders', 'proxy', 'proxyHosts',
    'rewriteImages', 'routing', 'reverseRouting', 'textProvider',
    'progressiveTools', 'stealth', 'wrapperRoute', 'chainRoute', 'extraVisionModels',
  ]
  for (const key of expected) assert.match(SETTINGS_CHUNK, new RegExp(`['\\\"]${key}['\\\"]`), key)
  for (const retired of ['instantDescribe', 'localDescribeStyle', 'visionGuideStep']) {
    assert.doesNotMatch(SETTINGS_CHUNK, new RegExp(`['\\\"]${retired}['\\\"]`), retired)
  }
})

test('property: draft clearing follows exact readback for every partial write outcome',async()=>{
 await fc.assert(fc.asyncProperty(fc.boolean(),fc.boolean(),async(cache,downscale)=>{
 const view=harness({page:'advanced',drafts:{cache:false,downscale:false},mutateScope({key,value,snapshot,setSnapshot}){
 if((key==='cache'&&cache)||(key==='downscale'&&downscale))setSnapshot({...snapshot,value:{...snapshot.value,[key]:value},user:{...snapshot.user,[key]:value}})
 }})
 saveButton(view.tree(),'advanced').props.onClick();await settle()
 const update=view.stateWrites.find(w=>w.slot===1&&typeof w.next==='function')
 assert.ok(update)
 const remaining=update.next({cache:false,downscale:false})
 assert.equal(Object.hasOwn(remaining,'cache'),!cache)
 assert.equal(Object.hasOwn(remaining,'downscale'),!downscale)
 assert.equal(view.stateWrites.some(w=>w.slot===5&&w.next?.status==='error'),!(cache&&downscale))
 }),{numRuns:20})
})

test('acceptance: diagnostic report and clipboard share honest, localized, sanitized support guidance', async () => {
  for (const local of [true, false]) for (const lang of ['zh-CN', 'en']) {
    const zh = lang === 'zh-CN', copied = []
    const marker = `redaction-fixture-${lang}-${local ? 'local' : 'remote'}`
    const view = harness({page:'diagnostics',lang,local,mode:local?'host':'remote', clipboardWrite:async value=>copied.push(value),
      value:baseSettings({proxy:`https://${marker}-user:${marker}-password@example.invalid/private-path`,
        localOllama:{enabled:true,baseURL:`http://${marker}.invalid:11434/v1`,model:`${marker}-model`,apiKey:`${marker}-key`},
        providers:[{provider:`${marker}-provider`,model:`${marker}-model`,apiKey:`${marker}-api-key`}]})})
    const tree = view.tree()
    const report = one(tree,n=>n.type==='textarea'&&n.props?.['aria-label']===(zh?'诊断报告':'Diagnostic report')).props.value
    const guidance = zh?'并非完整运行时诊断':'not a full runtime diagnosis'
    assert.ok(report.includes(guidance))
    assert.ok(textOf(tree).includes(guidance))
    assert.match(report,/DVR \/ DSH/)
    assert.doesNotMatch(report,/dsh-vision-router doctor/)
    assert.ok(!report.includes(marker))
    assert.doesNotMatch(textOf(tree),/dsh-vision-router doctor/)
    button(tree,zh?'复制诊断信息':'Copy diagnostics').props.onClick(); await settle()
    assert.deepEqual(copied,[report])
    assert.equal(view.fetchCalls.length,0)
  }
})
