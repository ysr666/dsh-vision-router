import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

export const SETTINGS_CHUNK=readFileSync(new URL('../../lib/client.settings.js',import.meta.url),'utf8')
export function baseSettings(overrides = {}) {
  return {
    providers: [{ provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B', fallbacks: [] }],
    freeFallback: true,
    tool: true,
    structuredVisionBootstrap: false,
    visionDepth: 'standard',
    visionDepthMaxCalls: 0,
    guidanceOverrides: [],
    localOllama: { enabled: false, baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen2.5vl', format: 'openai' },
    localLmStudio: { enabled: false, baseURL: 'http://localhost:1234/v1', model: '', format: 'openai' },
    desktopScreenshot: false,
    downscale: true,
    downscaleMaxPixels: 4000000,
    cache: true,
    cacheTtlSeconds: 3600,
    cacheMaxEntries: 200,
    timeoutMs: 120000,
    visionTaskTimeoutMs: 120000,
    visionTurnBudgetMs: 0,
    ocrTimeoutMs: 30000,
    freeCloudFirst: false,
    autoWrapProviders: true,
    wrappedProviders: [{ provider: 'deepseek-official', models: [] }],
    allowRemoteSettings: false,
    proxy: '',
    proxyHosts: [],
    rewriteImages: true,
    routing: false,
    reverseRouting: true,
    textProvider: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    progressiveTools: false,
    stealth: false,
    wrapperRoute: 'deepseek-vision',
    chainRoute: 'vision-chain',
    extraVisionModels: [],
    settingsContractRevision: 4,
    ...overrides,
  }
}


export function walk(node,visit){
  if(node===null||node===undefined||node===false)return
  if(Array.isArray(node)){node.forEach(x=>walk(x,visit));return}
  if(typeof node==='string'||typeof node==='number'){visit(node);return}
  if(typeof node!=='object')return
  visit(node)
  for(const child of node.children??[])walk(child,visit)
}
export function findAll(tree,predicate){
  const found=[]
  walk(tree,n=>{if(n&&typeof n==='object'&&predicate(n))found.push(n)})
  return found
}
export function one(tree,predicate){
  const found=findAll(tree,predicate)
  assert.equal(found.length,1)
  return found[0]
}
export function textOf(tree){
  const parts=[]
  walk(tree,n=>{if(typeof n==='string'||typeof n==='number')parts.push(String(n))})
  return parts.join(' ')
}
export function button(tree,label){
  return one(tree,n=>n.type==='button'&&textOf(n).trim()===label)
}
export function card(tree,id){return one(tree,n=>n.props?.['data-vr-settings-card']===id)}
export function saveButton(tree,id){return one(one(tree,n=>n.props?.['data-vr-save-page']===id),n=>n.props?.className==='vr-btn vr-btn-save vr-ia-save')}
export const settle=()=>new Promise(resolve=>setImmediate(resolve))
export function harness({
  page='general',cards, drafts={},value=baseSettings(),user={},base={},status='ready',writable=true,
  mode='host',remoteDisabled=false,remoteReason,remoteErrorCode,local=true,location,storage,fetchImpl,mutateScope,confirmImpl=()=>true,
  catalog={status:'ready',groups:[],failures:[]},caps={status:'ready',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2},
  extraStates={},helpers={},lang='zh-CN',clipboardWrite=async()=>{},timerImpl=()=>1,clearTimerImpl=()=>{}, persistentRefs=false,componentProps={},
}={}){
  const stateWrites=[],effects=[],fetchCalls=[],calls=[]
  let cursor=0,captured,refCursor=0
  const refs=[]
  const states=[cards??{[page]:true},drafts,undefined,undefined,undefined,{status:'idle'},catalog,{ollama:false,lmstudio:false,developer:true},caps]
  for(const [index,v] of Object.entries(extraStates))states[Number(index)]=v
  const React={
    Fragment:Symbol('Fragment'),createElement(type,props,...children){return {type,props:props??{},children}},
    useMemo(fn){return fn()},useSyncExternalStore(_sub,get){return get()},
    useState(initial){const slot=cursor++;return [slot in states?states[slot]:initial,next=>stateWrites.push({slot,next})]},
    useEffect(fn){effects.push(fn)},useRef(current){if(!persistentRefs)return {current};const slot=refCursor++;return refs[slot]??(refs[slot]={current})}
  }
  const sandbox={
    window:{__ModuleLoader__:{load(spec){captured=spec}},location:location??{hostname:local?'127.0.0.1':'10.0.0.20'},localStorage:storage,confirm:confirmImpl,addEventListener(){},removeEventListener(){}},
    document:{documentElement:{lang}},navigator:{clipboard:{writeText:clipboardWrite}},
    Object,Promise,Array,String,Number,Map,Set,WeakMap,Reflect,Proxy,Symbol,Math,JSON,Error,TypeError,URL,AbortController,console,
    setTimeout:timerImpl,clearTimeout:clearTimerImpl,
    fetch:async(url,init={})=>{fetchCalls.push([url,init]);return fetchImpl?fetchImpl(url,init):{ok:true,status:200,json:async()=>({ok:true,capabilities:{},builtinFallback:[],candidates:[],jobs:[]})}}
  }
  vm.runInNewContext(SETTINGS_CHUNK,sandbox)
  const owner=captured.factory(),Component=owner.createSettingsComponent(React,helpers)
  let snapshot={status,writable,mode,remoteDisabled,remoteReason,remoteErrorCode,value,user,base,revision:3}
  const scope={
    subscribe(){return()=>{}},getSnapshot(){return snapshot},
    async load(){calls.push(['load'])},
    async set(key,next){calls.push(['set',key,next]);if(mutateScope)return mutateScope({operation:'set',key,value:next,snapshot,setSnapshot:s=>{snapshot=s}});snapshot={...snapshot,value:{...snapshot.value,[key]:next},user:{...snapshot.user,[key]:next}}},
    async unset(key){calls.push(['unset',key]);if(mutateScope)return mutateScope({operation:'unset',key,snapshot,setSnapshot:s=>{snapshot=s}});const u={...snapshot.user};delete u[key];snapshot={...snapshot,user:u}}
  }
  return {owner,scope,stateWrites,fetchCalls,calls,states,getSnapshot:()=>snapshot,
    tree(){cursor=0;refCursor=0;effects.length=0;return Component({scope,...componentProps})},
    async runEffects(){const cleanups=effects.splice(0).map(fn=>fn()).filter(fn=>typeof fn==='function');await settle();return()=>cleanups.forEach(fn=>fn())}
  }
}
