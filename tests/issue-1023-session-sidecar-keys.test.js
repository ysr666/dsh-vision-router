import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createSessionImageProjectionModeStore } from '../lib/session-image-projection-mode.js'
import { verifyImageProjectionAdmission } from '../lib/session-image-projection-admission.js'
import { createSessionVisionPolicyRuntimeStore } from '../lib/session-vision-policy-domain.js'
import { userSessionVisionPolicy, delegatedSessionVisionPolicy } from '../lib/session-vision-policy.js'

// Reflect the published DSH JSON per-record write/delete namespace contract.
// Independently named tables are distinct namespaces; no hidden migration.
function harness(rows = new Map(), {enforcePathSafe=true, beforePut=async()=>{}}={}) {
  const warnings = []
  const ctx = {
    get(name) {
      if (name !== 'storageDomain') return undefined
      return { async open(spec) {
        return { table(name) {
          assert.ok(spec.tables[name], 'Host opens only declared tables')
          const address = key => spec.name + '/' + name + '/' + key
          const validate = key => {
            if (enforcePathSafe && !/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error('per-record key is not path-safe')
          }
          return { get(key) { return rows.get(address(key)) },
            async put(key, value) { validate(key); await beforePut(key,value); rows.set(address(key), structuredClone(value)) },
            async delete(key) { validate(key); return rows.delete(address(key)) } }
        }, async close() {} }
      } }
    },
    effect(setup) { this.dispose = setup() },
    logger: { warn(...args) { warnings.push(args) } },
  }
  return { ctx, rows, warnings }
}
const qq = 'qq:user:synthetic#19'
const old = id => ({
  id, requestHeader: () => ({}),
  snapshotEvents: () => [{type:'request/header'}, {type:'user/message',data:{id:'synthetic-old-image',content:[{type:'image',attachment:{id:'synthetic'}}]}}, {type:'assistant/message'}],
})
const rawAlias = createHash('sha256').update(qq, 'utf16le').digest('hex')
const normal = 'session-existing'
const modeAddress = 'vision_router_image_projection/modes/'
const policyAddress = 'vision_router_session_policy/policies/'

test('#1023: historical non-path-safe ID can verify legacy image mode; safe rows retain format and cannot alias', async () => {
  const h = harness(new Map([[modeAddress + rawAlias,{revision:1,mode:'stable'}], [modeAddress + normal,{revision:1,mode:'stable'}]]))
  const store = createSessionImageProjectionModeStore(h.ctx)
  await verifyImageProjectionAdmission({session:old(qq),payload:{messages:[{content:[{type:'text',text:'next text-only turn'}]}]},decision:{messages:[]},modeStore:store,settings:{},hasRetainedImage:blocks=>blocks.some(b=>b.type==='image')})
  assert.equal(await store.resolve(old(qq), false), 'legacy')
  assert.equal(await store.resolve(old(rawAlias), false), 'stable')
  assert.equal(await store.resolve(old(normal), false), 'stable')
  assert.equal(h.warnings.length, 0)
  assert.equal(h.rows.size,3)
  await h.ctx.dispose()
  const cold = harness(h.rows)
  const restored = createSessionImageProjectionModeStore(cold.ctx)
  assert.equal(await restored.resolve(old(qq), true), 'legacy')
  assert.equal(await restored.resolve(old(rawAlias), false), 'stable')
  assert.equal(await restored.resolve(old(normal), false), 'stable')
  assert.equal(cold.rows.size,3)
  await cold.ctx.dispose()
})

test('#1023: distinct custom Session Vision policies persist, update, delete and never degrade other sessions', async () => {
  const h = harness(new Map([[policyAddress+rawAlias,userSessionVisionPolicy(true)],[policyAddress+normal,userSessionVisionPolicy(false)]]))
  const policy = createSessionVisionPolicyRuntimeStore(h.ctx)
  await policy.set(qq,userSessionVisionPolicy(false))
  assert.equal(policy.durable,true)
  assert.equal((await policy.hydrate(rawAlias))?.enabled,true)
  assert.equal((await policy.hydrate(normal))?.enabled,false)
  const group='qq:group:synthetic#34'
  assert.equal(await policy.hydrate(group),undefined)
  assert.equal(policy.isUnverified(group),false)
  assert.deepEqual(await policy.initializeDurablyIfAbsent(group,delegatedSessionVisionPolicy(true,qq),()=>true),delegatedSessionVisionPolicy(true,qq))
  await h.ctx.dispose()
  const cold=harness(h.rows)
  const restored=createSessionVisionPolicyRuntimeStore(cold.ctx)
  assert.equal((await restored.hydrate(qq))?.enabled,false)
  assert.deepEqual(await restored.hydrate(group),delegatedSessionVisionPolicy(true,qq))
  assert.equal((await restored.hydrate(rawAlias))?.enabled,true)
  await restored.delete(qq)
  assert.equal(restored.durable,true)
  await restored.set(group,userSessionVisionPolicy(false))
  await cold.ctx.dispose()
  const again=harness(h.rows)
  const next=createSessionVisionPolicyRuntimeStore(again.ctx)
  assert.equal(await next.hydrate(qq),undefined)
  assert.equal((await next.hydrate(group))?.enabled,false)
  assert.equal((await next.hydrate(rawAlias))?.enabled,true)
  assert.equal((await next.hydrate(normal))?.enabled,false)
  assert.equal(again.warnings.length,0)
  await again.ctx.dispose()
})

test('#1023: digest namespace is deterministic, bounded and exact for distinct Unicode and traversal IDs', async () => {
  const { sessionSidecarAddress } = await import('../lib/session-sidecar-address.js')
  const pathological=['qq:user:synthetic#19','qq:user:synthetic#20','../outside','..\\outside','x/y','x\\y',
    'qq:\uD800','qq:\uD801','qq:\uFFFD','qq:世界','qq:'+'x'.repeat(3000),'ending-newline\n']
  const addresses=pathological.map(id=>sessionSidecarAddress(id,'modes'))
  assert.equal(new Set(addresses.map(a=>a.key)).size,pathological.length)
  for (const address of addresses) {
    assert.equal(address.table,'encoded_sessions')
    assert.match(address.key,/^[a-f0-9]{64}$/)
  }
  assert.deepEqual(sessionSidecarAddress(pathological[0],'modes'),addresses[0])
  assert.deepEqual(sessionSidecarAddress(addresses[0].key,'modes'),{table:'modes',key:addresses[0].key})
  assert.deepEqual(sessionSidecarAddress('session-old_123','policies'),{table:'policies',key:'session-old_123'})
})

test('#1023: previous opaque backend raw custom keys keep their existing policy and image format', async () => {
  const h=harness(new Map([[modeAddress+qq,{revision:1,mode:'stable'}],[policyAddress+qq,userSessionVisionPolicy(false)]]),{enforcePathSafe:false})
  const mode=createSessionImageProjectionModeStore(h.ctx)
  assert.equal(await mode.resolve(old(qq),false),'stable')
  await h.ctx.dispose()
  const p=harness(h.rows,{enforcePathSafe:false})
  const policy=createSessionVisionPolicyRuntimeStore(p.ctx)
  assert.equal((await policy.hydrate(qq))?.enabled,false)
  await policy.set(qq,userSessionVisionPolicy(true))
  assert.equal(p.rows.get(policyAddress+qq).enabled,true)
  assert.equal(p.rows.size,2)
  await policy.delete(qq)
  assert.equal(policy.isUnverified(qq),false)
  assert.equal(p.rows.has(policyAddress+qq),false)
  await p.ctx.dispose()
})

test('#1023: ambiguous legacy and encoded custom rows never silently grant or delete authority', async () => {
  const seed=new Map([
    [modeAddress+qq,{revision:1,mode:'stable'}],
    ['vision_router_image_projection/encoded_sessions/'+rawAlias,{revision:1,mode:'legacy'}],
    [policyAddress+qq,userSessionVisionPolicy(false)],
    ['vision_router_session_policy/encoded_sessions/'+rawAlias,userSessionVisionPolicy(true)],
  ])
  const h=harness(seed,{enforcePathSafe:false})
  const mode=createSessionImageProjectionModeStore(h.ctx)
  assert.equal(await mode.resolve(old(qq),false),'unknown')
  assert.equal(await mode.resolve({id:qq, firstLiveSeq:0,header:{isSeeded:false},snapshotEvents:()=>[]},true),'unknown')
  await h.ctx.dispose()
  const p=harness(seed,{enforcePathSafe:false})
  const policy=createSessionVisionPolicyRuntimeStore(p.ctx)
  assert.equal(await policy.hydrate(qq),undefined)
  assert.equal(policy.isUnverified(qq),true)
  assert.equal(await policy.initializeDurablyIfAbsent(qq,userSessionVisionPolicy(true),()=>true),undefined)
  await policy.delete(qq)
  assert.equal(policy.isUnverified(qq),true)
  assert.equal(p.rows.size,4)
  await p.ctx.dispose()
  // Deleting before warm hydration also must not transiently mark confirmed absent.
  const cold=harness(seed,{enforcePathSafe:false})
  const fresh=createSessionVisionPolicyRuntimeStore(cold.ctx)
  const deleting=fresh.delete(qq)
  assert.equal(fresh.isUnverified(qq),true)
  await deleting
  assert.equal(fresh.isUnverified(qq),true)
  assert.equal(cold.rows.size,4)
  await cold.ctx.dispose()
})

test('#1023: cancelled automatic initialization rolls back only its own encoded row', async () => {
  let signalStarted, release
  const started=new Promise(r=>{signalStarted=r})
  const hold=new Promise(r=>{release=r})
  const h=harness(new Map([[policyAddress+rawAlias,userSessionVisionPolicy(false)]]),
    {beforePut:async key=>{if(key===rawAlias){signalStarted();await hold}}})
  const policy=createSessionVisionPolicyRuntimeStore(h.ctx)
  assert.equal(await policy.hydrate(qq),undefined)
  let guard=true
  const pending=policy.initializeDurablyIfAbsent(qq,userSessionVisionPolicy(true),()=>guard)
  await started
  guard=false
  release()
  assert.equal(await pending,undefined)
  assert.equal(h.rows.has('vision_router_session_policy/encoded_sessions/'+rawAlias),false)
  assert.deepEqual(h.rows.get(policyAddress+rawAlias),userSessionVisionPolicy(false))
  assert.equal(policy.durable,true)
  assert.equal((await policy.hydrate(rawAlias))?.enabled,false)
  await h.ctx.dispose()
})

test('opaque ID whitespace variants never inherit or overwrite a legacy normalized policy', async () => {
  const exact = 'session-canonical'
  const padded = ' session-canonical '
  const h = harness(new Map([[policyAddress+exact,userSessionVisionPolicy(true)]]))
  const store = createSessionVisionPolicyRuntimeStore(h.ctx)
  assert.equal(await store.hydrate(padded),undefined)
  assert.equal(store.isUnverified(padded),true,'old normalized alias is not verified absence')
  assert.equal(await store.initializeDurablyIfAbsent(padded,userSessionVisionPolicy(true),()=>true),undefined)
  assert.equal((await store.hydrate(exact))?.enabled,true)
  await store.set(padded,userSessionVisionPolicy(false))
  assert.equal(store.get(exact).enabled,true)
  assert.equal(store.get(padded).enabled,false)
  await h.ctx.dispose()
  const cold = harness(h.rows)
  const restored = createSessionVisionPolicyRuntimeStore(cold.ctx)
  assert.equal((await restored.hydrate(exact))?.enabled,true)
  assert.equal((await restored.hydrate(padded))?.enabled,false)
  await restored.delete(padded)
  assert.equal(restored.isUnverified(padded),true)
  assert.equal(await restored.hydrate(padded),undefined)
  assert.equal(restored.isUnverified(padded),true)
  assert.equal((await restored.hydrate(exact))?.enabled,true)
  await cold.ctx.dispose()
})

test('nonempty opaque whitespace IDs can own independently durable policy and image format', async () => {
  const id = ' '
  const parent = ' parent '
  const h = harness()
  const store = createSessionVisionPolicyRuntimeStore(h.ctx)
  assert.equal(await store.hydrate(id),undefined)
  assert.equal(store.isUnverified(id),false)
  await store.set(id,delegatedSessionVisionPolicy(true,parent))
  assert.equal(store.get(id).inheritedFrom,parent)
  await h.ctx.dispose()
  const cold = harness(h.rows)
  const restored = createSessionVisionPolicyRuntimeStore(cold.ctx)
  assert.equal((await restored.hydrate(id))?.inheritedFrom,parent)
  assert.equal(await restored.hydrate(parent),undefined)
  assert.equal(restored.isUnverified(parent),false)
  await cold.ctx.dispose()
  const p = harness(h.rows)
  const mode = createSessionImageProjectionModeStore(p.ctx)
  assert.equal(await mode.resolve(old(id),false),'legacy')
  await p.ctx.dispose()
})

test('volatile policy and delegated provenance preserve opaque Session identity', async () => {
  const {createVolatileSessionVisionPolicyStore,parseSessionVisionPolicy}=await import('../lib/session-vision-policy.js')
  const store=createVolatileSessionVisionPolicyStore()
  await store.set('same',userSessionVisionPolicy(true))
  assert.equal(store.get(' same '),undefined)
  await store.set(' same ',delegatedSessionVisionPolicy(false,' parent '))
  assert.equal(store.get('same').enabled,true)
  assert.deepEqual(store.get(' same '),{revision:1,enabled:false,source:'delegation',inheritedFrom:' parent '})
  assert.equal(parseSessionVisionPolicy({revision:1,enabled:true,source:'delegation',inheritedFrom:' '}).inheritedFrom,' ')
  assert.throws(()=>store.get(''),/non-empty session id/)
})
