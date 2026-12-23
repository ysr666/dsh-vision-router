// Offline conformance: actual Host AgentLoop, native registry, PiAI wire adapter,
// durable attachment bytes and built DVR entry. Synthetic model responses only.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Socket, Server } from 'node:net'
import { Socket as DatagramSocket } from 'node:dgram'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'
import { readAlphaPin } from './dsh-alpha-pin.mjs'
import { sessionComposition, mountSessionComposition, nativeToolComposition } from './dsh-test-host-composition.mjs'

const dvrRoot = path.resolve(process.env.DVR_SOURCE_ROOT || fileURLToPath(new URL('..', import.meta.url)))
const sourceRoot = process.env.DSH_SOURCE_ROOT
const publishedHost = process.env.DSH_CONTRACT_HOST_DIR
assert.notEqual(Boolean(sourceRoot), Boolean(publishedHost), 'set exactly one Host source or published directory')
const moving = process.env.DVR_MOVING_CANARY === '1'
assert(!moving || publishedHost, 'moving canary must exercise the installed packed package')
const pinKind = process.env.DSH_SOURCE_PIN_KIND ?? 'current'
assert.ok(pinKind === 'current' || pinKind === 'alpha', 'unknown exact Host source pin kind')
assert.ok(sourceRoot || pinKind === 'current', 'alpha pin selects an immutable source checkout, not a floating package')
const pin = pinKind === 'alpha' ? readAlphaPin() : readCurrentHostPin()
if (sourceRoot) {
  assert.equal(execFileSync('git',['-C', sourceRoot,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pin.sha)
  const hostManifest = JSON.parse(await readFile(path.join(sourceRoot,'packages/llm/llm/package.json'),'utf8'))
  assert.equal(hostManifest.version,pin.version)
}
const { version: dvrVersion } = JSON.parse(await readFile(path.join(dvrRoot,'package.json'),'utf8'))
const hostRequire = createRequire(path.join(sourceRoot ? path.join(sourceRoot, 'packages/llm/llm') : publishedHost, 'package.json'))
const load = (name, source) => import(pathToFileURL(sourceRoot ? path.join(sourceRoot, source) : hostRequire.resolve(name)).href)
const llm = await load('@deepseek-ai/dsh-llm', 'packages/llm/llm/src/index.ts')
const sessionApi = await load('@deepseek-ai/dsh-session', 'packages/core/session/src/index.ts')
const llmRequire = sourceRoot ? hostRequire : createRequire(hostRequire.resolve('@deepseek-ai/dsh-llm'))
const { Context } = await import(pathToFileURL(llmRequire.resolve('@deepseek-ai/cordis')).href)
const sessionServices = await sessionComposition(load, sessionApi)
const toolModule = await load('@deepseek-ai/dsh-tools', 'packages/core/tools/src/index.ts')
const nativeTools = await nativeToolComposition(load, toolModule.default)
if (moving) {
  const expectedVersion = process.env.DSH_VERSION
  assert.ok(expectedVersion, 'resolved channel version required')
  for (const name of ['dsh-agent','dsh-agent-loop','dsh-api-remote-access','dsh-commands','dsh-session','dsh-session-projection','dsh-llm','dsh-tools','dsh-llm-pi-ai','dsh-typert-registry']) {
    const manifest = JSON.parse(await readFile(path.join(publishedHost, 'node_modules/@deepseek-ai', name, 'package.json'), 'utf8'))
    assert.equal(manifest.version, expectedVersion, name + ' published channel version')
  }
  const packedManifest = JSON.parse(await readFile(path.join(publishedHost, 'node_modules/dsh-vision-router/package.json'), 'utf8'))
  assert.equal(packedManifest.version,dvrVersion,'actual packed DVR version')
}
const coreEntry = moving ? hostRequire.resolve('dsh-vision-router') : path.join(dvrRoot, 'entry.js')
// Packed public entry captures the Host fetch at import time. Capture one
// fail-closed delegator rather than real network, then swap its fixture target.
const actualFetch = globalThis.fetch
const socketConnect = Socket.prototype.connect, serverListen = Server.prototype.listen
const datagramMethods = ['bind','connect','send'].map(name => [name,DatagramSocket.prototype[name]])
function blockRealNetwork() {
  Socket.prototype.connect=function(){throw Error('Real network disabled in offline fixture')}
  Server.prototype.listen=function(){throw Error('Real socket listener disabled in offline fixture')}
  for (const [name] of datagramMethods) DatagramSocket.prototype[name]=function(){throw Error('Real datagram disabled in offline fixture')}
}
let caseFetch
const canaryFetch = (...args) => {
  assert.equal(typeof caseFetch,'function','fixture transport used outside a canary case')
  return caseFetch(...args)
}
if (moving) { globalThis.fetch = canaryFetch; blockRealNetwork() }
const core = await import(pathToFileURL(coreEntry).href)
const base = 'http://127.0.0.1:19000'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const ANSWER = 'DVR_PROGRESSIVE_AUTHORITY_OK'
const callId = 'progressive-authority-describe'
const originalHome = process.env.DSH_HOME, originalKey = process.env.DVR_FIXTURE_KEY
const root = await mkdtemp(path.join(tmpdir(), 'dvr-progressive-authority-'))
const add = async (ctx, name, source, config = {}) => {
  const m = await load('@deepseek-ai/' + name, source)
  await ctx.plugin(m.default ?? m, config)
}

function assistantHas(agent, marker) {
  return agent.session.deriveMessages().some(m=>m.role==='assistant' && Array.isArray(m.content) && m.content.some(b=>b.type==='text' && typeof b.text==='string' && b.text.includes(marker)))
}

async function exercise({name, native = false, nativeMode, raw = false, image = true, auto = true, tool = true, allow = false, whole = false}) {
  const home = path.join(root, name)
  process.env.DSH_HOME = home
  process.env.DVR_FIXTURE_KEY = 'offline-contract-fixture'
  const ctx = new Context()
  const wires = []
  let attachment, handle, other
  caseFetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url === 'https://registry.npmjs.org/dsh-vision-router/latest') return Response.json({version: dvrVersion})
    assert.ok(url === base + '/vision/v1/chat/completions' || url === base + '/text/v1/chat/completions', 'unexpected transport: ' + url)
    const body = JSON.parse(init.body ?? await input.text())
    const nativeSubcall = url.includes('/text/') && body.messages.length === 1 && body.messages[0].role === 'user' && JSON.stringify(body.messages).includes('Describe image.')
    wires.push({ url, body, nativeSubcall })
    if (nativeSubcall) {
      assert.ok(native && allow && JSON.stringify(body).includes(png), 'native precision subcall must retain exact image bytes and require opt-in')
      const chunks=[{choices:[{delta:{content:ANSWER}}]},{choices:[{finish_reason:'stop',delta:{}}]}]
      return new Response(chunks.map(chunk=>'data: '+JSON.stringify(chunk)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
    }
    if (url.includes('/vision/')) {
      assert.ok(JSON.stringify(body).includes(png), 'actual retained attachment bytes must reach vision')
      return Response.json({ choices: [{ message: { content: ANSWER } }] })
    }
    if (whole) {
      assert.ok(JSON.stringify(body.messages).includes('DVR_CANARY_TEXT_AFTER_IMAGE'), 'whole-turn image must not enter text route')
      assert.ok(!JSON.stringify(body.messages).includes(png), 'text followup must not include raw image bytes')
      const chunks=[{choices:[{delta:{content:'DVR_CANARY_TEXT_RESTORED'}}]},{choices:[{finish_reason:'stop',delta:{}}]}]
      return new Response(chunks.map(chunk=>'data: '+JSON.stringify(chunk)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
    }
    const prior = body.messages.find(message => message.role === 'tool')
    const chunks = prior ? [
      { choices: [{ delta: { content: 'END: ' + prior.content } }] },
      { choices: [{ finish_reason: 'stop', delta: {} }] },
    ] : [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: callId, type: 'function', function: { name: 'vision_describe' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ attachmentIds: [attachment.attachmentId], question: 'Describe image.' }) } }] } }] },
      { choices: [{ finish_reason: 'tool_calls', delta: {} }] },
    ]
    return new Response(chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n', { headers: {'content-type': 'text/event-stream'} })
  }
  globalThis.fetch = moving ? canaryFetch : caseFetch
  let timer
  try {
    await add(ctx, 'dsh-typert-registry', 'packages/typert/registry/src/index.ts')
    await add(ctx, 'dsh-api-remote-access', 'packages/api/remote-access/src/index.ts')
    await ctx.plugin(llm.default)
    await mountSessionComposition(ctx, sessionServices)
    await add(ctx, 'dsh-session-projection', 'packages/session/session-projection/src/index.ts')
    await add(ctx, 'dsh-system-prompt', 'packages/core/system-prompt/src/index.ts')
    await ctx.plugin(toolModule.default)
    await ctx.plugin(nativeTools)
    await add(ctx, 'dsh-agent', 'packages/core/agent/src/index.ts')
    await add(ctx, 'dsh-agent-loop', 'packages/core/agent-loop/src/index.ts')
    await add(ctx, 'dsh-commands', 'packages/interaction/commands/src/index.ts')
    await add(ctx, 'dsh-attachment-local', 'packages/attachment/attachment-local/src/index.ts', {dshHome: home})
    await add(ctx, 'dsh-llm-pi-ai', 'packages/llm/llm-pi-ai/src/index.ts', {providers:{'desktop-e2e':{
      displayName:'Offline Contract', api:'openai-completions', apiKeyEnv:'DVR_FIXTURE_KEY', baseURL:base+'/text/v1',
      models:[{id:'desktop-text',input:native ? ['text','image'] : ['text'],contextWindow:whole ? 131072 : 32768,maxTokens:2048}],
    }}})
    const cfg = core.Config({progressiveTools:!whole,autoActivateOnImage:auto,tool,provider:'vision-http',model:'desktop-vision',
      ...(whole ? {routing:true,reverseRouting:true,freeFallback:false,downscale:false,cache:false,backgroundBenchmarking:'off',autoWrapProviders:false,
        wrappedProviders:[{provider:'desktop-e2e',models:['desktop-text']}],
        providers:[{provider:'vision-http',model:'desktop-e2e/desktop-vision',fallbacks:[]}]} : {}),
      httpProviders:[{name:'desktop-e2e',baseURL:base+'/vision/v1',model:'desktop-vision'}]})
    await ctx.plugin({inject:core.inject,apply(scope){return core.apply(scope,cfg)}})
    attachment = await ctx.attachments.saveImage({data:Buffer.from(png,'base64'),mediaType:'image/png'})
    const route = {provider:native || raw || whole ? 'desktop-e2e' : 'desktop-e2e-vision',model:'desktop-text'}
    handle = await ctx.agents.create({sessionId:sessionApi.SessionId('progressive-'+name),agentOptions:route,meta:{cwd:home}})
    const agent = handle.agent
    if (nativeMode) {
      const command = ctx.commands.find(agent,'vision-router')
      assert.ok(command)
      const result = await command.handler({agent,rawInput:nativeMode,attachments:[],signal:AbortSignal.timeout(4000)})
      assert.equal(result.kind,'success',name+' explicit native mode')
    }
    if (!whole) assert.equal(ctx.tools.getAll(agent).some(t=>t.name==='vision_describe'),false,name+' initially unmounted')
    agent.followup(llm.createUserMessage({source:{kind:'user'},content:[{type:'text',text:'Inspect image.'},...(image?[{type:'image',attachment}]:[])]}))
    await Promise.race([agent.whenIdle(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(name+' did not finish')),10000)})])
    if (whole) {
      assert.deepEqual(wires.map(w=>w.url),[base+'/vision/v1/chat/completions'],name+' natural image routes to visual backend only')
      assert.equal(agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data.reason.kind,'completed')
      assert.notEqual(agent.model.current().provider,route.provider,name+' first image selects distinct route')
      assert.ok(assistantHas(agent,ANSWER),name+' actual assistant visual answer')
      agent.followup(llm.createUserMessage({source:{kind:'user'},content:[{type:'text',text:'DVR_CANARY_TEXT_AFTER_IMAGE'}]}))
      clearTimeout(timer)
      await Promise.race([agent.whenIdle(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(name+' text followup did not finish')),10000)})])
      assert.deepEqual(wires.map(w=>w.url),[base+'/vision/v1/chat/completions',base+'/text/v1/chat/completions'])
      assert.deepEqual(agent.model.current(),route,name+' text route restored')
      assert.ok(assistantHas(agent,'DVR_CANARY_TEXT_RESTORED'),name+' actual assistant text followup answer')
      const finals=agent.session.snapshotEvents().filter(e=>e.type==='turn/end')
      assert.equal(finals.length,2)
      assert.ok(finals.every(e=>e.data.reason.kind==='completed'))
      console.log('DSH_REAL_MOVING_WHOLE_TURN_OK',name,'vision=1 text=1')
      return
    }
    const texts=wires.filter(w=>w.url===base+'/text/v1/chat/completions'&&!w.nativeSubcall)
    const visions=wires.filter(w=>w.url===base+'/vision/v1/chat/completions'||w.nativeSubcall)
    assert.equal(texts.length,2,name+' text request count')
    assert.equal(visions.length,allow?1:0,name+' exact visual request count')
    const declared=texts[0].body.tools?.map(t=>t.function?.name)??[]
    assert.equal(declared.includes('vision_describe'),allow,name+' first model-step declaration')
    if (native&&image) assert.ok(JSON.stringify(texts[0].body.messages).includes(png),name+' native raw image preserved')
    if (!allow) {
      const text=JSON.stringify(texts[0].body.messages)
      assert.ok(!text.includes('已自动挂载')&&!text.includes('automatically mounted'),name+' no misleading mount notice')
    }
    const events=agent.session.snapshotEvents()
    const event=events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===callId)
    assert.ok(event,name+' actual Host tool result event')
    assert.equal(event.data.message.isError, !allow)
    if (allow) {
      assert.ok(JSON.stringify(event.data.message.content).includes(ANSWER))
      if (moving) assert.ok(assistantHas(agent,ANSWER),name+' actual assistant tool-backed answer')
    }
    else assert.equal(event.data.error?.code,'UNKNOWN_TOOL')
    assert.equal(events.findLast(e=>e.type==='turn/end')?.data.reason.kind,'completed')
    assert.deepEqual(agent.model.current(),route)
    other=await ctx.agents.create({sessionId:sessionApi.SessionId('untouched-'+name),agentOptions:{provider:'desktop-e2e-vision',model:'desktop-text'}})
    assert.equal(ctx.tools.getAll(other.agent).some(t=>t.name==='vision_describe'),allow,name+' no unauthorized global mount')
    const firstTools = ctx.tools.getAll(agent)
    assert.equal(firstTools.some(t=>t.name==='vision_describe'),allow)
    console.log('DSH_REAL_PROGRESSIVE_AUTHORITY_OK',name,'vision='+visions.length)
  } finally {
    clearTimeout(timer)
    caseFetch = undefined
    try { await other?.dispose(); await handle?.dispose() } finally { await ctx.fiber.dispose() }
  }
}
try {
  blockRealNetwork()
  for(const cases of (moving ? [
    {name:'wrapper-on',allow:true},
    {name:'ordinary-route',raw:true},
    {name:'whole-turn-and-text-restore',whole:true},
  ] : [
    {name:'wrapper-on',allow:true},
    {name:'auto-off',auto:false},
    {name:'no-image',image:false},
    {name:'native-unopted',native:true},
    {name:'native-off',native:true,nativeMode:'off'},
    {name:'native-on',native:true,nativeMode:'on',allow:true},
    {name:'ordinary-route',raw:true},
    {name:'global-tool-off',tool:false},
  ])) await exercise(cases)
} finally {
  globalThis.fetch=actualFetch
  Socket.prototype.connect=socketConnect
  Server.prototype.listen=serverListen
  for(const [name,method] of datagramMethods) DatagramSocket.prototype[name]=method
  if(originalHome===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=originalHome
  if(originalKey===undefined)delete process.env.DVR_FIXTURE_KEY;else process.env.DVR_FIXTURE_KEY=originalKey
  await rm(root,{recursive:true,force:true})
}
