import assert from 'node:assert/strict'
import test from 'node:test'
import {harness,textOf,SETTINGS_CHUNK} from './helpers/native-settings-harness.js'
import {WRAPPER_SCOPE_CLIENT_PRELUDE,injectWrapperScopeClientPrelude} from '../lib/wrapper-scope-client-prelude.js'
test('F: diagnostics retains operational status fields',()=>{
 const view=harness({page:'diagnostics',catalog:{status:'ready',failures:[],groups:[{id:'openrouter',name:'OpenRouter',models:[{id:'qwen-vl'}]}]}})
 const copy=textOf(view.tree())
 for(const label of ['设置协议','模型目录','可选 Provider','可选模型','已配置识图模型','Ollama','LM Studio','桌面截图','重新检测模型','复制诊断信息','dsh-vision-router doctor'])assert.ok(copy.includes(label),label)
})
test('H1: advanced network keeps DSH/Host as default',()=>{
 const copy=textOf(harness({page:'advanced'}).tree())
 assert.match(copy,/DSH\/Host/);assert.match(copy,/视觉专用代理覆盖/);assert.match(copy,/留空即沿用 DSH\/Host/)
 assert.match(SETTINGS_CHUNK,/Vision-only proxy override/);assert.match(SETTINGS_CHUNK,/Leave empty to follow DSH\/Host/);assert.doesNotMatch(SETTINGS_CHUNK,/Leave empty to disable/)
})
test('G: native onboarding teaches composer and privacy, not wrapper groups',()=>{
 const {owner}=harness()
 const original={zh:{quickStartBody:'old'},en:{quickStartBody:'old'}}
 const d=owner.patchSettingsCopy('vision-router',original)
 assert.equal(original.zh.quickStartBody,'old')
 assert.match(d.zh.quickStartBody,/👁 识图/)
 assert.match(d.zh.onboardingStep1Body,/纯文本模型/);assert.match(d.zh.onboardingStep1Body,/额外视觉工具/)
 assert.match(d.zh.onboardingStep2Body,/深度识图先看整体/)
 assert.match(d.zh.onboardingStep3Body,/云端会上传图片、裁剪和提示词/)
 assert.match(d.zh.onboardingStep3Body,/结果文字仍可能出网/)
 assert.match(d.zh.onboardingStep4Body,/👁 识图/);assert.match(d.zh.onboardingStep4Body,/不需要先做能力测评/)
 assert.match(d.en.quickStartBody,/👁 Vision/);assert.match(d.en.onboardingStep4Body,/Enable Vision beside the composer/);assert.match(d.en.onboardingStep4Body,/Capability testing is not required/)
})
test('J: no sibling-DOM hiding',()=>assert.doesNotMatch(SETTINGS_CHUNK,/previousElementSibling|nextElementSibling/))
test('J: old wrapper-scope compatibility is inert',()=>{
 assert.equal(WRAPPER_SCOPE_CLIENT_PRELUDE,'')
 const html='<html><head></head><body></body></html>'
 assert.equal(injectWrapperScopeClientPrelude(html),html)
})
