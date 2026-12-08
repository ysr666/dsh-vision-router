import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import {migrateLegacyVisionSettings} from '../lib/settings-migration.js'
import {harness,baseSettings,findAll,one,button,textOf,settle} from './helpers/native-settings-harness.js'
test('property: nested fallback rows preserve their original provider across primary replacement',()=>{
 fc.assert(fc.property(fc.integer({min:1,max:10}),count=>{
 const fallbacks=Array.from({length:count},(_,i)=>'qwen-backup-'+i)
 const options={cards:{general:true,picker:true,pickerIndex:0},value:baseSettings({freeFallback:false,providers:[{provider:'openrouter',model:'qwen-vl',fallbacks}]}),catalog:{status:'ready',failures:[],groups:[{id:'zhipu',name:'Zhipu',models:[{id:'glm-4.6v'}]}]}}
 const view=harness(options),tree=view.tree()
 const list=one(tree,n=>n.props?.['data-vr-home-model-list']==='1')
 assert.deepEqual(findAll(list,n=>n.props?.['data-vr-model-selection']==='model').map(n=>n.props.value),['qwen-vl',...fallbacks])
 one(tree,n=>n.props?.['data-vr-picker-model']==='glm-4.6v').props.onClick()
 const picked=view.stateWrites.find(w=>w.slot===16&&w.next)?.next
 assert.ok(picked)
 const next=harness({...options,extraStates:{16:picked}})
 one(next.tree(),n=>n.props?.['data-vr-picker-stage']==='1').props.onClick()
 const rows=next.stateWrites.find(w=>w.slot===2&&Array.isArray(w.next))?.next
 assert.ok(rows)
 assert.deepEqual(JSON.parse(JSON.stringify(rows.map(r=>[r.provider,r.model,r.fallbacks]))),[['zhipu','glm-4.6v',[]],...fallbacks.map(m=>['openrouter',m,[]])])
 }),{numRuns:30})
})
test('diagnostics does not probe connection or updates before explicit click',async()=>{
 const view=harness({page:'diagnostics'})
 view.tree();await view.runEffects()
 assert.equal(view.fetchCalls.some(([u])=>String(u).includes('/test-connection')),false)
 assert.equal(view.fetchCalls.some(([u])=>String(u).includes('/update-check')),false)
 button(view.tree(),'测试连接').props.onClick()
 button(view.tree(),'检查更新').props.onClick()
 await settle()
 assert.ok(view.fetchCalls.some(([u])=>u==='/_dsh/vision-router/test-connection'))
 assert.ok(view.fetchCalls.some(([u])=>u==='/_dsh/vision-router/update-check?force=1'))
})
test('native local editor refuses blank enabled LM Studio across realms',()=>{
 const view=harness({cards:{general:true,localModels:true,localKey:'localLmStudio'},drafts:{localLmStudio:{enabled:true,baseURL:'http://localhost:1234/v1',model:'',format:'openai'}}})
 const tree=view.tree()
 assert.match(textOf(tree),/请输入模型标识/)
 assert.equal(one(tree,n=>n.props?.['data-vr-local-editor-save']==='1').props.disabled,true)
})
test('adversarial: migration conflict re-reads settings and never overwrites a concurrent providers chain', async () => {
  const concurrentProviders = [{ provider: 'zhipu', model: 'glm-4.6v-flash', fallbacks: [] }]
  let describes = 0
  const mutations = []
  const settings = {
    writable: true,
    describe() {
      describes += 1
      if (describes === 1) {
        return [{
          ns: 'vision-router',
          revision: 4,
          user: {
            provider: 'openrouter',
            model: 'qwen-vl',
            fallbacks: ['qwen-vl-backup'],
          },
          value: {
            provider: 'openrouter',
            model: 'qwen-vl',
            fallbacks: ['qwen-vl-backup'],
            providers: [{ provider: 'vision-http', model: 'ovh/Qwen3.5-397B-A17B', fallbacks: [] }],
          },
        }]
      }
      return [{
        ns: 'vision-router',
        revision: 5,
        user: {
          providers: concurrentProviders,
          provider: 'openrouter',
          model: 'qwen-vl',
          fallbacks: ['qwen-vl-backup'],
        },
        value: {
          provider: 'openrouter',
          model: 'qwen-vl',
          fallbacks: ['qwen-vl-backup'],
          providers: concurrentProviders,
        },
      }]
    },
    async mutate(ns, ops, revision) {
      mutations.push({ ns, ops, revision })
      if (mutations.length === 1) {
        const error = new Error('stale settings revision')
        error.code = 'SETTINGS_CONFLICT'
        throw error
      }
    },
  }

  const result = await migrateLegacyVisionSettings(settings)
  assert.equal(result.migrated, true)
  assert.equal(describes, 2)
  assert.equal(mutations.length, 2)
  assert.equal(mutations[1].revision, 5)
  assert.equal(mutations[1].ops.some((op) => op.op === 'set' && op.path[0] === 'providers'), false)
  assert.deepEqual(
    mutations[1].ops.map((op) => [op.op, op.path[0]]),
    [
      ['unset', 'provider'],
      ['unset', 'model'],
      ['unset', 'fallbacks'],
    ],
  )
})
