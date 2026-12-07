import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, existsSync } from 'node:fs'
import fc from 'fast-check'

const chunk = readFileSync(new URL('../lib/client.settings.js', import.meta.url), 'utf8')

test('property: native Settings chunk is inert to unrelated registrations and queue/live transitions', () => {
  // The native chunk registers an ordinary spec. It must never wrap the global
  // loader, replace another plugin, or decorate an unrelated settings factory.
  fc.assert(fc.property(fc.array(fc.constantFrom('unrelated', 'settings', 'transition'), { maxLength: 24 }), events => {
    const pending = [], live = new Map()
    const originalOther = () => ({ apply() {} })
    const register = spec => { live.set(spec.chunk ?? spec.id, spec); return spec }
    const queuedLoad = spec => { pending.push(spec); return spec }
    const loader = { load: queuedLoad, create() {
      this.load = register
      for (const spec of pending.splice(0)) register(spec)
    } }
    const create = loader.create
    const sandbox = vm.createContext({ window: { __ModuleLoader__: loader } })
    let transitioned = false, seenSettings = false, seenOther = false
    for (const event of events) {
      if (event === 'transition' && !transitioned) {
        loader.create()
        transitioned = true
      } else if (event === 'settings') {
        vm.runInContext(chunk, sandbox)
        seenSettings = true
      } else if (event === 'unrelated') {
        loader.load({ id: 'other-plugin', factory: originalOther })
        seenOther = true
      }
      assert.equal(loader.create, create)
      assert.equal(loader.load, transitioned ? register : queuedLoad)
    }
    if (!transitioned) loader.create()
    assert.equal(live.has('client.settings.js'), seenSettings)
    assert.equal(live.get('other-plugin')?.factory, seenOther ? originalOther : undefined)
    if (seenSettings) {
      const owner = live.get('client.settings.js').factory()
      assert.equal(typeof owner.createSettingsComponent, 'function')
      const locale = owner.patchSettingsCopy('vision-router', { zh: { quickStartTitle: 'old' }, en: {} })
      assert.equal(locale.zh.quickStartTitle, '聊天模型和识图模型分开设置')
    }
  }), { numRuns: 250, seed: 9311 })
})

test('retired settings factory and card decorators are absent from source and built package', () => {
  for (const root of ['../src/lib/', '../lib/']) {
    for (const name of ['settings-factory-lifecycle.js', 'settings-native-card-layout.js']) {
      assert.equal(existsSync(new URL(root + name, import.meta.url)), false)
    }
  }
})
