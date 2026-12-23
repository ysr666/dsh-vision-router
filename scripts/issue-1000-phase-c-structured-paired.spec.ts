import assert from 'node:assert/strict'
import { it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Socket, Server } from 'node:net'
import { Socket as DatagramSocket } from 'node:dgram'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { boot, initProfile, readProfilePatches } from '@deepseek-ai/dsh-app-boot'
import Timer from '@deepseek-ai/cordis-plugin-timer'
import Hmr from '@deepseek-ai/dsh-hmr'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import Settings from '../src/index.ts'
import * as llm from '../../../llm/llm/src/index.ts'
import Typert from '../../../typert/registry/src/index.ts'
import Remote from '../../../api/remote-access/src/index.ts'
import Sessions from '../../../core/session-store/src/index.ts'
import SessionDataProvider from '../../../session/session-data-persisted/src/index.ts'
import * as Persistence from '../../../session/session-persistence-jsonl/src/index.ts'
import Projection from '../../../session/session-projection/src/index.ts'
import System from '../../../core/system-prompt/src/index.ts'
import Tools from '../../../core/tools/src/index.ts'
import * as NativeTools from '../../../core/tool-registry-native/src/index.ts'
import Agent from '../../../core/agent/src/index.ts'
import AgentLoop from '../../../core/agent-loop/src/index.ts'
import Attachments from '../../../attachment/attachment-local/src/index.ts'
import Commands from '../../../interaction/commands/src/index.ts'
const entry = process.env.DVR_ENTRY
const arm = process.env.DVR_PHASE_C_ARM
const output = process.env.DVR_PHASE_C_OUT
assert.ok(entry && output)
assert.equal(basename(entry), 'entry.js')
assert.ok(arm === 'default' || arm === 'private')

const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const one = 'http://127.0.0.1:19081/v1'
const base = { progressiveTools: true, freeFallback: false, cache: false, localOnlyVision: true, routing: false, downscale: false,
  localLmStudio: { enabled: true, baseURL: one, model: 'fixture-vl' }, providers: [], fallbacks: [], httpProviders: [],
  desktopScreenshot: false, autoWrapProviders: false, backgroundBenchmarking: 'off', visionTaskTimeoutMs: 10000 }
it('native Loader/Agent structured correction: ' + arm, async () => {
  const expectedHostSha = process.env.DVR_PHASE_C_HOST_SHA
  assert.match(expectedHostSha ?? '', /^[0-9a-f]{40}$/, 'exact reviewed Host SHA required')
  assert.equal(execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim(), expectedHostSha)
  const home = await realpath(await mkdtemp(join(tmpdir(), 'dvr-c2-stock-')))
  const dir = join(home,'profile'), bundle = join(dir,'node_modules','fixture-bundle'), conf = join(dir,'cordis.yml')
  const profile = { name:'test', startedBundles:['fixture-bundle'], dir, patchPath:join(dir,'cordis.patch.yml'), installAnchor:join(home,'package.json'), cwd:home, home, overlayPaths:[], telemetryDisabledEnv:undefined }
  const deny = () => { throw new Error('Phase C fixture forbids real sockets') }
  const restorers = [[Socket.prototype, 'connect'], [Server.prototype, 'listen'],
    [DatagramSocket.prototype, 'connect'], [DatagramSocket.prototype, 'bind'],
    [DatagramSocket.prototype, 'send']].map(([target, key]) => {
    const previous = target[key]; target[key] = deny
    return () => { target[key] = previous }
  })
  const posts: string[] = [], lifecycle: string[] = [], publicAttempts: string[] = [], blocked: string[] = []
  const wire=[], replies=[]
  const originalFetch = globalThis.fetch
  const proxyKeys = ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy','NODE_USE_ENV_PROXY']
  const proxy = new Map(proxyKeys.filter(k=>Object.hasOwn(process.env,k)).map(k=>[k,process.env[k]]))
  let ctx, h, oldAudit
  try {
    for (const name of proxyKeys) delete process.env[name]
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (url === 'https://registry.npmjs.org/dsh-vision-router/latest') return Response.json({version:process.env.DVR_FIXTURE_PACKAGE_VERSION})
      blocked.push(new URL(url).origin); throw new Error('fixture blocks external fetch')
    }
    const dvr = await import(pathToFileURL(entry).href)
    initProfile(dir,['fixture-bundle'])
    await mkdir(bundle,{recursive:true})
    await writeFile(profile.installAnchor,'{"name":"fixture-root"}\n')
    await writeFile(join(bundle,'package.json'),JSON.stringify({name:'fixture-bundle',version:'1.0.0',dsh:{bundle:{patch:'cordis.patch.yml'}}}))
    await writeFile(join(bundle,'cordis.patch.yml'),JSON.stringify([{insert:[{id:'dvr',name:'cordis:dvr',config:base}]}]))
    await writeFile(conf,'[]\n')
    const bootStock = () => boot('test',conf,readProfilePatches('test',profile),async ctx=>{
      ctx.provide('profileContext',profile)
      ctx.provide('appReady',{onReady(cb){cb();return()=>{}}})
      for(const plug of [Timer,ConfigEditor,Settings,Typert,Remote,llm.default,Sessions]) await ctx.plugin(plug)
      await ctx.plugin(Persistence,{root:join(home,'sessions'),listConcurrency:1,compression:'none'})
      await ctx.plugin(SessionDataProvider)
      for(const plug of [Projection,System,Tools,NativeTools,Agent,AgentLoop,Commands]) await ctx.plugin(plug)
      await ctx.plugin(Attachments,{dshHome:home})
      ctx.on('llm/stream',(o,next)=>{publicAttempts.push(o.provider); return next()})
      ctx.loader.builtins.dvr = { name:dvr.name, inject:dvr.inject, Config:dvr.Config, apply(scope, cfg) {
        const endpoint = cfg.localLmStudio.baseURL
        lifecycle.push('mount:'+endpoint)
        scope.effect(()=>()=>{lifecycle.push('dispose:'+endpoint)})
        return dvr.apply(scope,cfg,{internalPhaseCStructuredDescribe:arm==='private', providerTransport:{async fetch(url,init){
          const request = JSON.parse(init.body)
          assert.equal(init.method,'POST')
          assert.equal(request.model,'fixture-vl')
          const images=request.messages.flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(b=>b.type==='image_url')
          assert.equal(images.length,1)
          assert.equal(images[0].image_url.url,'data:image/png;base64,'+bytes.toString('base64'))
          assert.deepEqual(Buffer.from(images[0].image_url.url.split(',')[1],'base64'),bytes)
          wire.push(init.body)
          posts.push(String(url))
          const reply = {choices:[{message:{content:posts.length===1?'not json':'{"summary":"fixture"}'},finish_reason:'stop'}],usage:{prompt_tokens:11,completion_tokens:7,prompt_cache_hit_tokens:3}}
          replies.push(reply)
          return Response.json(reply)
        }}})
      } }
    })
    ctx = await bootStock()
    await ctx.plugin(Hmr,{root:[],ignored:[],debounce:0})
    await ctx.hmr.runExclusive(async()=>{})
    assert.deepEqual(lifecycle,['mount:'+one])
    h = await ctx.agents.create({sessionId:'dvr-c2-stock-session',agentOptions:{provider:'vision-http',model:'local-lmstudio/fixture-vl'},meta:{cwd:home}})
    const agent = h.agent, session = agent.session
    agent.model.select({provider:"vision-http",model:"local-lmstudio/fixture-vl"})
    assert.equal(session.snapshotEvents().filter(event=>event.type==="model/selection").length,1)
    assert.ok(ctx.sessionPersistence)
    const image = await ctx.attachments.saveImage({data:bytes,mediaType:'image/png'})
    session.append('user/message',llm.createUserMessage({source:{kind:'user'},content:[{type:'image',attachment:image}]}),{surfaceOp:'append'})
    const durableBefore = structuredClone(session.deriveMessages())
    const headerBefore = structuredClone(session.requestHeader())
    const selectionBefore = {provider:agent.model.current().provider,model:agent.model.current().model}
    const invoke = (name,args) => ctx.tools.execute({agent,signal:AbortSignal.timeout(12000),calls:[{type:'tool-call',id:'fixture-'+name,name,arguments:JSON.stringify(args)}]})
    const activation = await invoke('vision_activate',{})
    assert.equal(activation.results[0].result.isError,false,JSON.stringify(activation))
    oldAudit = ctx.commands.find(agent,'vision-cache')
    assert.ok(oldAudit)
    const report = await invoke('vision_describe',{attachmentIds:[image.attachmentId],question:'Fixture only',json:true})
    assert.deepEqual(blocked,[])
    assert.deepEqual(posts,Array(2).fill(one+'/chat/completions'))
    assert.deepEqual(publicAttempts, arm === 'private' ? [] : ['vision-http','vision-http'])
    const out=report.results[0].result
    assert.equal(out.isError, false)
    const result=JSON.parse(out.value)
    const audit = oldAudit.handler({agent})
    assert.deepEqual(session.deriveMessages(),durableBefore)
    assert.deepEqual(session.requestHeader(),headerBefore)
    assert.deepEqual({provider:agent.model.current().provider,model:agent.model.current().model},selectionBefore)
    assert.equal(result.summary,'fixture')
    const receipt={posts, publicAttempts, lifecycle, wire, mainSessionUnchanged:true,
      structuredResult:result, commandAudit:audit.text.split(String.fromCharCode(10)).filter(x=>x.startsWith('Observed vision')),
      replies}
    await writeFile(output,JSON.stringify(receipt,null,2)+'\n')

  } finally {
    try {
      try { await h?.dispose() } finally { await ctx?.fiber.dispose() }
    } finally {
      for (const restore of restorers) restore()
      await rm(home,{recursive:true,force:true})
      for(const name of proxyKeys) delete process.env[name]
      for(const [k,v] of proxy) process.env[k]=v
      globalThis.fetch=originalFetch
    }
  }
},20000)
