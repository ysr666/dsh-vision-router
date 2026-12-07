import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import fc from 'fast-check'

const SETTINGS_CHUNK=readFileSync(new URL('../lib/client.settings.js',import.meta.url),'utf8')
function nativeSettings(){
  let captured
  vm.runInNewContext(SETTINGS_CHUNK,{window:{__ModuleLoader__:{load(spec){captured=spec}}}})
  return captured.factory()
}

test('native settings section follows built-ins and skips occupied third-party orders',()=>{
  const {settingsSectionOrder}=nativeSettings(),id='vision-router'
  const base=settingsSectionOrder(undefined,id)
  assert.ok(base>=1_000_000)
  fc.assert(fc.property(fc.integer({min:0,max:30}),fc.array(fc.integer({min:0,max:100}),{maxLength:15}),(occupied,builtins)=>{
    const entries=[...builtins.map((order,i)=>({options:{id:'builtin'+i,order}})),
      ...Array.from({length:occupied},(_,i)=>({options:{id:'other'+i,order:base+i}})),
      {options:{id,order:base+occupied}}]
    const before=JSON.stringify(entries)
    assert.equal(settingsSectionOrder({entries(name){assert.equal(name,'settings.section');return entries}},id),base+occupied)
    assert.equal(JSON.stringify(entries),before,'ordering must not rewrite other plugins')
  }),{numRuns:100,seed:9541})
})

test('native locale separates chat and vision models and preserves unrelated depth copy',()=>{
  const {patchSettingsCopy}=nativeSettings()
  const input={zh:{hintVisionDepthMaxCalls:'old zh',hintVisionDepth:'old depth',visionDepthStandard:'standard',visionDepthDeep:'deep'},en:{hintVisionDepthMaxCalls:'old en',hintVisionDepth:'old depth',visionDepthStandard:'standard',visionDepthDeep:'deep'}}
  const result=patchSettingsCopy('vision-router',input)
  assert.match(result.zh.quickStartBody,/聊天模型.*聊天页.*读取图片/)
  assert.match(result.en.quickStartBody,/chat model.*composer.*read images/)
  for(const locale of ['zh','en'])for(const key of Object.keys(input[locale]))assert.equal(result[locale][key],input[locale][key])
  assert.equal(patchSettingsCopy('other-plugin',input),input)
})
