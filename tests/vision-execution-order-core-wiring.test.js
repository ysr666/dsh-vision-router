import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import fc from 'fast-check'
import vm from 'node:vm'

test('production core consumers apply scoped execution order only after building eligible bases', async () => {
  const source = await readFile(new URL('../index.js', import.meta.url), 'utf8')

  assert.match(
    source,
    /import \{ currentVisionExecutionOrder \} from '\.\/lib\/vision-execution-order\.js'/,
    'index.js must read the scoped execution order directly',
  )
  assert.match(
    source,
    /import \{ applyVisionExecutionOrder \} from '\.\/lib\/vision-execution-order-apply\.js'/,
    'index.js must use the reorder-only application helper',
  )
  assert.match(
    source,
    /const routingPairs = \(\) => \{[\s\S]*?const base = \[\.\.\.native, \.\.\.local, \.\.\.http\]\.filter\([\s\S]*?return applyVisionExecutionOrder\(base, currentVisionExecutionOrder\(\)\)/,
    'whole-turn routing must build/filter/dedupe the eligible base before applying scoped order',
  )
  assert.match(
    source,
    /const resolveToolVisionPairs = async \(rejectedPairs\) => \{[\s\S]*?const capabilities = await collectVisionBackendCapabilities\(\)[\s\S]*?return applyVisionExecutionOrder\(out, currentVisionExecutionOrder\(\)\)/,
    'tool routing must finish explicit/local/discovery eligibility before applying scoped order',
  )
})

test('property: one configured capability pass preserves routing admission, order and rejection diagnostics', async () => {
  const source=await readFile(new URL('../index.js',import.meta.url),'utf8')
  const start=source.indexOf('  const resolveToolVisionPairs = async (rejectedPairs) => {')
  const end=source.indexOf('\n  }',start)
  assert.ok(start>=0&&end>start)
  const build=vm.runInNewContext('(function(pairs,adapterAvailable,ctx,resolveVisionBackendCapability,HTTP_ROUTE,localProvidersOf,current,localOnlyVisionEnabled,collectVisionBackendCapabilities,ownRoutes,applyVisionExecutionOrder,currentVisionExecutionOrder){\n'+source.slice(start,end+4)+'\nreturn resolveToolVisionPairs\n})')
  const row=fc.record({id:fc.integer({min:0,max:2}),registered:fc.boolean(),attemptable:fc.boolean()})
  await fc.assert(fc.asyncProperty(fc.array(row,{minLength:1,maxLength:3}),fc.boolean(),fc.boolean(),async (rows,localOnly,includeLocal)=>{
    const explicit=rows.map((r,i)=>({provider:'p'+i,model:'m'+r.id}))
    const local=includeLocal?[{name:'local',model:'m'}]:[]
    const discovery={cloud:{vision:{attemptable:true,image:true},text:{attemptable:true,image:false}}}
    let checks=0,discoveries=0,eligible
    const order={}
    const resolve=build(()=>explicit,(_,provider)=>rows[Number(provider.slice(1))].registered, {llm:{}},
      async provider=>{checks++;return {attemptable:rows[Number(provider.slice(1))].attemptable,reason:'blocked'}},
      'vision-http',()=>local,()=>({localOnly}),cfg=>cfg.localOnly,
      async()=>{discoveries++;return discovery},()=>new Set(),
      (base,providedOrder)=>{assert.equal(providedOrder,order);eligible=base;return [...base].reverse()},()=>order)
    const rejected=[]
    const result=await resolve(rejected)
    const expected=explicit.filter((_,i)=>rows[i].registered&&rows[i].attemptable)
    if(includeLocal)expected.push({provider:'vision-http',model:'local/m'})
    if(!localOnly)expected.push({provider:'cloud',model:'vision'})
    const diagnostics=explicit.flatMap((p,i)=>!rows[i].registered
      ?[`${p.provider}/${p.model}: provider adapter is not registered`]
      :!rows[i].attemptable?[`${p.provider}/${p.model}: structurally unavailable (blocked)`]:[])
    assert.deepEqual(JSON.parse(JSON.stringify(eligible)),expected)
    assert.deepEqual(JSON.parse(JSON.stringify(result)),[...expected].reverse())
    assert.deepEqual(rejected,diagnostics)
    assert.equal(checks,rows.filter(r=>r.registered).length)
    assert.equal(discoveries,localOnly?0:1)
  }),{numRuns:200,seed:9683})
})
