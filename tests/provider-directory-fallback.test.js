import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const SETTINGS_CHUNK=readFileSync(new URL('../lib/client.settings.js',import.meta.url),'utf8')
const MANUAL_MODEL_ID='__vision_router_manual_model__'
const rpc=value=>({rpcId:'test',result:{ok:true,value}})
const settle=async()=>{for(let i=0;i<16;i++)await Promise.resolve()}
function harness({directoryFails=false,liveProviders=[]}={}){
  let captured,modelCalls=0,providerCalls=0,requests=0
  const base=rpc({groups:[{id:'deepseek-official',name:'DeepSeek',models:[{id:'deepseek-chat',name:'DeepSeek Chat'}]}],failures:[{id:'openrouter',message:'catalog unavailable'}]})
  const directory=rpc({providers:[{provider:'deepseek-official',displayName:'DeepSeek',active:true},{provider:'openrouter',displayName:'OpenRouter',active:true},{provider:'dormant-provider',displayName:'Dormant',active:false}]})
  vm.runInNewContext(SETTINGS_CHUNK,{
    window:{__ModuleLoader__:{load(spec){captured=spec}}},AbortController,setTimeout(){return 1},clearTimeout(){},
    fetch(){requests++;return Promise.resolve({ok:true,json:async()=>({ok:true,version:1,refreshing:false,providers:liveProviders})})}
  })
  const owner=captured.factory().createLiveCatalogOwner({})
  const connection={api:{llm:{async models(){modelCalls++;return base},async providers(){providerCalls++;if(directoryFails)throw Error('directory offline');return directory}}}}
  return {owner,base,connection,read:()=>owner.read(connection),calls:()=>({modelCalls,providerCalls,requests})}
}
const groups=body=>body.result.value.groups
const ids=group=>Array.from(group.models,m=>m.id)

test('native Settings uses active llm.providers when llm.models is partial',async()=>{
  const h=harness()
  try{
    const body=await h.read()
    assert.deepEqual(Array.from(groups(body),g=>g.id),['deepseek-official','openrouter'])
    const openrouter=groups(body)[1]
    assert.equal(openrouter.name,'OpenRouter')
    assert.equal(openrouter.visionRouterProviderDirectory,true)
    assert.deepEqual(ids(openrouter),[MANUAL_MODEL_ID])
    assert.match(openrouter.models[0].name,/手动输入模型 ID|Enter model ID/)
    assert.deepEqual(h.calls(),{modelCalls:1,providerCalls:1,requests:0})
    assert.equal(h.base.result.value.groups.length,1,'Host catalog is not modified')
  }finally{h.owner.dispose()}
})

test('native provider directory failure is fail-soft',async()=>{
  const h=harness({directoryFails:true})
  try{
    assert.deepEqual(Array.from(groups(await h.read()),g=>g.id),['deepseek-official'])
    assert.deepEqual(h.calls(),{modelCalls:1,providerCalls:1,requests:0})
  }finally{h.owner.dispose()}
})

test('native live augmentation preserves authoritative model metadata and never invents image support',async()=>{
  const h=harness({liveProviders:[{provider:'deepseek-official',discoveredAt:1,stale:false,models:[{id:'deepseek-chat',name:'duplicate'},{id:'live-only',name:'Live only',inputModalities:['image']}]}]})
  const stop=h.owner.subscribe(()=>{})
  try{
    await h.read();await settle()
    const group=groups(await h.read())[0]
    assert.deepEqual(ids(group),['deepseek-chat','live-only'])
    assert.equal(group.models[0].name,'DeepSeek Chat')
    assert.equal(group.models[1].visionRouterLiveDiscovered,true)
    assert.equal(Object.hasOwn(group.models[1],'inputModalities'),false)
    assert.deepEqual(ids(h.base.result.value.groups[0]),['deepseek-chat'])
  }finally{stop();h.owner.dispose()}
})
