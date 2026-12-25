import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync, existsSync } from 'node:fs'
import fc from 'fast-check'

const SETTINGS_CHUNK=readFileSync(new URL('../lib/client.settings.js',import.meta.url),'utf8')
const MAIN_CHUNK=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8')
function mainCatalogInstaller(){
  let captured
  vm.runInNewContext(MAIN_CHUNK,{window:{__ModuleLoader__:{load(spec){captured=spec}}}})
  const React={useState:initial=>[initial,()=>{}],useMemo:fn=>fn()}
  return captured.factory(id=>{if(id==='react')return React;throw Error('unexpected import '+id)}).installLiveCatalogOwner
}
const settle=async()=>{for(let i=0;i<16;i++)await Promise.resolve()}
function harness(){
  let captured,nextTimer=0,notifications=0
  const flights=[],timers=new Map(),liveSubscriptions=new Set()
  vm.runInNewContext(SETTINGS_CHUNK,{
    window:{__ModuleLoader__:{load(spec){captured=spec}}},AbortController,
    setTimeout(fn,delay){const id=++nextTimer;timers.set(id,{fn,delay});return id},
    clearTimeout(id){timers.delete(id)},
    fetch(url,options){let resolve;const pending=new Promise(r=>resolve=r);flights.push({url,signal:options.signal,finish(body,status=200){resolve({ok:status===200,json:async()=>body})},headers(json,status=200){resolve({ok:status===200,json})}});return pending}
  })
  const ctx={remote:{$on(event){liveSubscriptions.add(event);return()=>liveSubscriptions.delete(event)}},on(event){liveSubscriptions.add(event);return()=>liveSubscriptions.delete(event)}}
  const api=captured.factory()
  const connection={api:{llm:{models(){return {groups:[],failures:[]}}}}}
  const owner=api.createLiveCatalogOwner(ctx)
  return {api,ctx,owner,flights,timers,liveSubscriptions,notifications:()=>notifications,subscribe:()=>owner.subscribe(()=>notifications++),
    async read(){await owner.read(connection);await settle()},
    async finish(body,status){flights.at(-1).finish(body,status);await settle()},
    async poll(){const timer=[...timers].find(([,t])=>t.delay===400);assert.ok(timer,'owned retry/poll expected');timers.delete(timer[0]);timer[1].fn();await settle()}
  }
}
const body=(version,refreshing,fullDiscoveryRequested=true)=>({ok:true,version,refreshing,fullDiscoveryRequested,refreshAllowed:true,providers:[]})

test('property: native catalog transport progress never emits until the discovery batch settles',async()=>{
  await fc.assert(fc.asyncProperty(fc.array(fc.boolean(),{minLength:1,maxLength:12}),async(changes)=>{
    const h=harness(),stop=h.subscribe()
    let version=1
    try{
      assert.equal(h.flights.length,0,'closed or unread Settings does not schedule discovery')
      await h.read()
      for(const changed of changes){
        if(changed)version++
        await h.finish(body(version,true))
        assert.equal(h.notifications(),0)
        await h.poll()
      }
      await h.finish(body(version,false))
      assert.equal(h.notifications(),1)
      await h.read();await h.finish(body(version,true));await h.poll();await h.finish(body(version,false))
      assert.equal(h.notifications(),1,'progress-only cycle does not invalidate the catalog')
      await h.read();await h.finish(body(version+1,false))
      assert.equal(h.notifications(),2)
    }finally{stop();h.owner.dispose()}
    assert.equal(h.timers.size,0)
    assert.equal(h.liveSubscriptions.size,0)
  }),{numRuns:60,seed:9542})
})

test('native full demand retries a transient 404 and a fresh Host generation without leaking after unmount (#893)',async()=>{
  const h=harness(),stop=h.subscribe()
  try{
    await h.read()
    assert.equal(h.flights[0].url.slice(-1),'1')
    await h.finish({},404);await h.poll()
    await h.finish(body(1,false,false));await h.poll()
    await h.finish(body(2,false,true))
    assert.deepEqual(h.flights.map(f=>f.url.slice(-1)),['1','1','1'])
    assert.equal(h.notifications(),1)
    stop()
    assert.equal(h.timers.size,0)
    const stopNext=h.subscribe()
    assert.equal(h.flights.length,3,'retired Settings intent is not retained across consumer generations')
    await h.read();assert.equal(h.flights.length,4)
    stopNext();assert.equal(h.flights[3].signal.aborted,true)
    await h.finish(body(3,false,true))
    assert.equal(h.notifications(),1)
  }finally{stop();h.owner.dispose()}
})

test('native catalog lifecycle registration failure immediately releases all subscriptions',()=>{
  const h=harness()
  h.owner.dispose()
  const install=mainCatalogInstaller()
  h.ctx.effect=()=>{throw Error('inactive fiber')}
  assert.throws(()=>install(h.ctx,h.api),/inactive fiber/)
  assert.equal(h.liveSubscriptions.size,0)
  delete h.ctx.effect
  assert.throws(()=>install(h.ctx,h.api),/effect/)
  assert.equal(h.liveSubscriptions.size,0)
  let cleanup
  h.ctx.effect=factory=>{cleanup=factory()}
  const owner=install(h.ctx,h.api)
  assert.ok(owner)
  assert.equal(h.liveSubscriptions.size,3)
  cleanup()
  assert.equal(h.liveSubscriptions.size,0)
})

test('retired live-model DOM prelude is absent from source; native Settings owns discovery',()=>{
  assert.equal(existsSync(new URL('../src/lib/live-model-client-prelude.js',import.meta.url)),false)
})

test('property: last consumer alone retires native discovery demand and late publication',async()=>{
  await fc.assert(fc.asyncProperty(fc.integer({min:1,max:6}),fc.boolean(),async(count,lateSuccess)=>{
    const h=harness(),stops=Array.from({length:count},()=>h.subscribe())
    try{
      await h.read()
      assert.equal(h.flights.length,1)
      for(let i=0;i<count-1;i++){stops[i]();assert.equal(h.flights[0].signal.aborted,false)}
      stops[count-1]()
      assert.equal(h.flights[0].signal.aborted,true)
      await h.finish(lateSuccess?body(1,false):{},lateSuccess?200:404)
      assert.equal(h.notifications(),0)
      assert.equal(h.timers.size,0)
      await h.read()
      assert.equal(h.flights.length,1,'a detached Settings read cannot trigger provider I/O')
    }finally{for(const stop of stops)stop();h.owner.dispose()}
  }),{numRuns:80,seed:9544})
})

test('live catalog timeout covers response body after headers and permits retry when body ignores abort',async()=>{
  const h=harness(),stop=h.subscribe()
  try{
    await h.read()
    const flight=h.flights[0]
    // A transport that returns headers but whose body never settles must not
    // own this browser's single-flight slot forever.
    flight.headers(()=>new Promise(()=>{}));await settle()
    const timer=[...h.timers].find(([,entry])=>entry.delay===1200)
    assert.ok(timer,'deadline remains owned throughout JSON body consumption')
    h.timers.delete(timer[0]);timer[1].fn();await settle()
    assert.equal(flight.signal.aborted,true)
    await h.poll();assert.equal(h.flights.length,2)
    await h.finish(body(4,false));assert.equal(h.notifications(),1)
  }finally{stop();h.owner.dispose()}
  assert.equal(h.timers.size,0)
})

test('retiring a catalog body flight cancels its deadline without clearing a newer owner',async()=>{
  const h=harness(),stop=h.subscribe(),old=[]
  try{
    await h.read()
    h.flights[0].headers(()=>new Promise(resolve=>old.push(resolve)));await settle()
    assert.equal(h.timers.size,1)
    stop();assert.equal(h.timers.size,0);assert.equal(h.flights[0].signal.aborted,true)
    const stopNext=h.subscribe()
    await h.read();assert.equal(h.flights.length,2)
    assert.equal(h.timers.size,1)
    old[0](body(99,false));await settle()
    assert.equal(h.notifications(),0)
    assert.equal(h.timers.size,1)
    await h.finish(body(2,false));assert.equal(h.notifications(),1)
    stopNext()
  }finally{stop();h.owner.dispose()}
  assert.equal(h.timers.size,0)
})
