// Official published DSH storage hub, storage-domain and JSON backend.
// No model calls, profile data, application patch, or upstream changes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSessionImageProjectionModeStore, imageProjectionModeDomainSpec } from '../lib/session-image-projection-mode.js'
import { createSessionVisionPolicyRuntimeStore, sessionVisionPolicyDomainSpec } from '../lib/session-vision-policy-domain.js'
import { verifyImageProjectionAdmission } from '../lib/session-image-projection-admission.js'
import { userSessionVisionPolicy, delegatedSessionVisionPolicy } from '../lib/session-vision-policy.js'

const root = process.env.DSH_STORAGE_FIXTURE_ROOT
const sourceRoot = process.env.DSH_SOURCE_ROOT
assert.ok(root || sourceRoot, 'stock exact-version npm fixture or pinned Host source required')
const requireHost = createRequire(root ? join(resolve(root), 'package.json')
  : join(resolve(sourceRoot), 'packages/storage/storage/package.json'))
const load = (name, path) => import(pathToFileURL(root ? requireHost.resolve(name)
  : join(resolve(sourceRoot), path)).href)
const sqlite = process.env.DSH_STORAGE_BACKEND === 'sqlite'
const [{ Context }, { default: Storage }, StorageBackend, StorageDomain] = await Promise.all([
  import(pathToFileURL(requireHost.resolve('@deepseek-ai/cordis')).href),
  load('@deepseek-ai/dsh-storage', 'packages/storage/storage/src/index.ts'),
  sqlite ? load('@deepseek-ai/dsh-storage-sqlite','packages/storage/storage-sqlite/src/index.ts')
    : load('@deepseek-ai/dsh-storage-json','packages/storage/storage-json/src/index.ts'),
  load('@deepseek-ai/dsh-storage-domain','packages/storage/storage-domain/src/index.ts'),
])
const disk = await mkdtemp(join(tmpdir(), 'dvr-1023-stock-storage-'))
const id = 'qq:user:synthetic#19'
const group = 'qq:group:synthetic#34'
const alias = createHash('sha256').update(id, 'utf16le').digest('hex')
const session = id => ({
  id, requestHeader: () => ({}),
  snapshotEvents: () => [{type:'request/header'}, {type:'user/message',data:{content:[{type:'image',attachment:{id:'synthetic'}}]}}, {type:'assistant/message'}],
})
const legacyModeSpec = {...imageProjectionModeDomainSpec,tables:{modes:imageProjectionModeDomainSpec.tables.modes}}
const legacyPolicySpec = {...sessionVisionPolicyDomainSpec,tables:{policies:sessionVisionPolicyDomainSpec.tables.policies}}
async function withHost(fn) {
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(StorageBackend,sqlite?{path:join(disk,'storage.sqlite')}:{root:disk})
  await ctx.plugin(StorageDomain,{backend:sqlite?'sqlite':'json'})
  const facility=ctx.get('storageDomain')
  assert.ok(facility,'official Host storageDomain capability')
  const owned=[]
  const consumer={
    get(name){return name==='storageDomain'?facility:undefined},
    effect(setup){owned.push(setup())},
    logger:{warn(message,...args){throw new Error('unexpected DVR storage degradation '+message+args.map(String).join(' '))}},
  }
  try { await fn(facility,consumer) }
  finally { for (const close of owned.reverse()) await close?.(); await ctx.fiber.dispose() }
}
try {
  // Seed using the old v1 descriptor, then reopen the same physical directory
  // with the additive table declaration. Preserve the old raw-digest row.
  await withHost(async facility=>{
    const projection=await facility.open(legacyModeSpec)
    const modes=projection.table('modes')
    await modes.put(alias,{revision:1,mode:'stable'})
    if (sqlite) await modes.put(id,{revision:1,mode:'stable'})
    else await assert.rejects(()=>modes.put(id,{revision:1,mode:'legacy'}),/not path-safe/)
    await projection.close()
    const policy=await facility.open(legacyPolicySpec)
    await policy.table('policies').put(alias,userSessionVisionPolicy(true))
    if (sqlite) await policy.table('policies').put(id,userSessionVisionPolicy(false))
    await policy.close()
  })
  await withHost(async (_facility,consumer)=>{
    const mode=createSessionImageProjectionModeStore(consumer)
    await verifyImageProjectionAdmission({session:session(id),payload:{messages:[{content:[{type:'text',text:'next'}]}]},decision:{messages:[]},modeStore:mode,settings:{},hasRetainedImage:blocks=>blocks.some(b=>b.type==='image')})
    assert.equal(await mode.resolve(session(id),false),sqlite?'stable':'legacy')
    assert.equal(await mode.resolve(session(group),false),'legacy')
    assert.equal(await mode.resolve(session(alias),false),'stable')
    const policies=createSessionVisionPolicyRuntimeStore(consumer)
    if (sqlite) assert.equal((await policies.hydrate(id))?.enabled,false)
    await policies.set(id,userSessionVisionPolicy(false))
    assert.equal(policies.durable,true)
    assert.equal((await policies.hydrate(alias))?.enabled,true)
    assert.equal(await policies.hydrate(group),undefined)
    assert.deepEqual(await policies.initializeDurablyIfAbsent(group,delegatedSessionVisionPolicy(true,id),()=>true),delegatedSessionVisionPolicy(true,id))
  })
  await withHost(async (_facility,consumer)=>{
    const mode=createSessionImageProjectionModeStore(consumer)
    assert.equal(await mode.resolve(session(id),true),sqlite?'stable':'legacy')
    assert.equal(await mode.resolve(session(group),true),'legacy')
    assert.equal(await mode.resolve(session(alias),false),'stable')
    const policies=createSessionVisionPolicyRuntimeStore(consumer)
    assert.equal((await policies.hydrate(id))?.enabled,false)
    assert.equal((await policies.hydrate(alias))?.enabled,true)
    assert.deepEqual(await policies.hydrate(group),delegatedSessionVisionPolicy(true,id))
    await policies.delete(id)
    await policies.set(group,userSessionVisionPolicy(false))
    assert.equal(policies.durable,true)
  })
  // Open the older descriptor again: old raw data remains readable and the
  // encoded table is not projected into that older namespace.
  await withHost(async facility=>{
    const projection=await facility.open(legacyModeSpec)
    assert.deepEqual(projection.table('modes').get(alias),{revision:1,mode:'stable'})
    assert.deepEqual(projection.table('modes').get(id),sqlite?{revision:1,mode:'stable'}:undefined)
    await projection.close()
  })
  await withHost(async (_facility,consumer)=>{
    const policies=createSessionVisionPolicyRuntimeStore(consumer)
    assert.equal(await policies.hydrate(id),undefined)
    assert.equal((await policies.hydrate(alias))?.enabled,true)
    assert.equal((await policies.hydrate(group))?.enabled,false)
  })
  if (!sqlite) {
    const encoded=await readdir(join(disk,'vision_router_image_projection','encoded_sessions'))
    const groupKey=createHash('sha256').update(group,'utf16le').digest('hex')
    assert.deepEqual(encoded.sort(),[alias+'.json',groupKey+'.json'].sort())
    const rows=await readdir(join(disk,'vision_router_session_policy','encoded_sessions'))
    assert.equal(rows.length,1)
    assert.ok(rows.every(name=>/^[a-f0-9]{64}\.json$/.test(name)))
  }
  console.log(JSON.stringify({officialStorageHost:true,backend:sqlite?'sqlite':'json',legacyDescriptorReopened:true,rawDigestAliasIsolated:true,
    historicalImageNextTextAdmitted:true,coldRestart:true,policyDeleteAndUpdate:true,physicalEncodedPath:!sqlite,legacyOpaqueRecordPreserved:sqlite,modelCalls:0}))
} finally { await rm(disk,{recursive:true,force:true}) }
