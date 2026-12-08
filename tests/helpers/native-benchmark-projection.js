import vm from 'node:vm'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
export const SETTINGS_CHUNK=readFileSync(new URL('../../lib/client.settings.js',import.meta.url),'utf8')
export function nativeBenchmarkProjection(lang='en'){
  let spec
  const source=SETTINGS_CHUNK.replace('return makeComponent(React, helpers)','return {benchmarkView,pollDelay,coverageOf,coverageKindText,axisMeasuredAt,matchesConfirmedCandidate,failureMessage,useBenchmarkStore}')
  assert.notEqual(source,SETTINGS_CHUNK)
  vm.runInNewContext(source,{window:{__ModuleLoader__:{load(value){spec=value}}},document:{documentElement:{lang}}})
  return spec.factory().createSettingsComponent({}, {})
}
export function candidate(background={},extra={}){
  return {provider:'p',model:'m',key:'p/m',fingerprint:'deployment-a',benchmarkable:true,cloudCostWarning:false,imageCapability:'native-image',presentation:{background},...extra}
}
export function snapshot(c,jobs=[]){return {candidates:[c],jobs}}
