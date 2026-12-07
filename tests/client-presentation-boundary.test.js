import test from 'node:test'
import fc from 'fast-check'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import {
  CLIENT_PRESENTATION_PRELUDE,
  injectClientPresentationBoundary,
} from '../lib/client-presentation-boundary.js'

const LEGACY_ATTACHMENT_VALUE = '@deepseek-ai/dsh-client-ui-attachment'

function fakeReact() {
  return {
    createElement() {},
    useState() { return [undefined, () => {}] },
    useEffect() {},
    Fragment: Symbol('Fragment'),
  }
}

function materializePresentation(order) {
  let registered
  const pendingQueue = []
  const loader = {
    mode: 'queue',
    pendingQueue,
    load(spec) {
      pendingQueue.push(spec)
      return spec
    },
    create() {
      assert.equal(this.mode, 'queue')
      const pending = this.pendingQueue.splice(0)
      this.mode = 'live'
      // This assignment is what rc.8 ClientModuleSystem performs. It used to
      // erase both Vision Router parser-time load wrappers before our lazy
      // bundle arrived.
      this.load = (spec) => {
        registered = spec
        return spec
      }
      for (const spec of pending) this.load(spec)
      return { mode: 'live' }
    },
  }
  const window = { __ModuleLoader__: loader }
  const context = {
    window,
    Object,
    Promise,
    Array,
    String,
    Map,
    Set,
    WeakMap,
    Math,
    setTimeout() { return 1 },
    clearTimeout() {},
  }
  for (const source of order) vm.runInNewContext(source, context)
  loader.create()

  const requested = []
  const React = fakeReact()
  loader.load({
    id: 'dsh-vision-router',
    factory(require) {
      const presentation = require(LEGACY_ATTACHMENT_VALUE)
      return {
        ImageGallery: presentation.ImageGallery,
        empty: presentation.ImageGallery({ images: [] }),
      }
    },
  })

  assert.equal(loader.mode, 'live')
  assert.equal(typeof registered.factory, 'function')
  const exports = registered.factory((id) => {
    requested.push(id)
    if (id === 'react') return React
    throw new Error(`unexpected host value request: ${id}`)
  })
  return { exports, requested }
}

test('presentation prelude survives rc8 loader.create without requiring DSH ui-attachment', () => {
  const { exports, requested } = materializePresentation([CLIENT_PRESENTATION_PRELUDE])
  assert.equal(typeof exports.ImageGallery, 'function')
  assert.equal(exports.empty, null)
  // Test the compatibility contract, not the exact list/order of optional
  // presentation dependencies the boundary may probe while materializing.
  assert.ok(requested.includes('react'))
  assert.ok(!requested.includes(LEGACY_ATTACHMENT_VALUE))
})


test('index transforms run after the DSH queue-loader bootstrap and before shell startup', () => {
  // rc.8 first creates the parser queue facade in <head>; the shell later
  // calls its create(), which replaces load() while retaining the same object.
  // The active presentation prelude must run after the parser bootstrap so it can
  // wrap create() as well as the initial queue-mode load().
  const dshBootstrapped = [
    '<!doctype html><html><head>',
    '<script data-dsh-module-bootstrap>window.__ModuleLoader__={mode:"queue",load(){},create(){}}</script>',
    '</head><body><script type="module" src="/assets/app.js"></script></body></html>',
  ].join('')

  for (const [inject, marker] of [
    [injectClientPresentationBoundary, 'data-vision-router-presentation-boundary'],
  ]) {
    const output = inject(dshBootstrapped)
    const bootstrapAt = output.indexOf('data-dsh-module-bootstrap')
    const preludeAt = output.indexOf(marker)
    const closeHeadAt = output.indexOf('</head>')
    assert.ok(bootstrapAt !== -1)
    assert.ok(preludeAt > bootstrapAt, `${marker} must run after DSH creates its queue loader`)
    assert.ok(preludeAt < closeHeadAt, `${marker} must still run before the shell in body`)
  }
})

test('presentation prelude is idempotent, leaves other plugins alone, and injects once', () => {
  const originalCalls = []
  const loader = {
    load(spec) {
      originalCalls.push(spec.id)
      return spec
    },
  }
  const window = { __ModuleLoader__: loader }
  vm.runInNewContext(CLIENT_PRESENTATION_PRELUDE, { window, Object, Promise, Array, String })
  const first = loader.load
  vm.runInNewContext(CLIENT_PRESENTATION_PRELUDE, { window, Object, Promise, Array, String })
  assert.equal(loader.load, first)

  loader.load({ id: 'other-plugin', factory() { return {} } })
  assert.deepEqual(originalCalls, ['other-plugin'])

  const once = injectClientPresentationBoundary('<html><head></head><body></body></html>')
  const twice = injectClientPresentationBoundary(once)
  assert.equal(once, twice)
  assert.match(once, /data-vision-router-presentation-boundary/)
})

test('clipboard BMP compatibility bounds decoded bytes before createImageBitmap', () => {
  const transformed = CLIENT_PRESENTATION_PRELUDE

  assert.match(transformed, /maxBitmapDecodedBytes = 128 \* 1024 \* 1024/)
  assert.match(transformed, /maxBitmapBatchDecodedBytes = 256 \* 1024 \* 1024/)
  assert.match(transformed, /pixels \* 4 <= maxBitmapDecodedBytes/)
  assert.match(transformed, /decodedBytes > decodeBudget\.remaining/)
  assert.match(transformed, /decodeBudget\.remaining -= decodedBytes/)
})

test('clipboard BMP normalization is serialized instead of decoding a batch with Promise.all', () => {
  assert.doesNotMatch(
    CLIENT_PRESENTATION_PRELUDE,
    /Promise\.all\(files\.map\(function\(file\)\{[\s\S]*?normalizeFile\(file\)/,
  )
  assert.match(CLIENT_PRESENTATION_PRELUDE, /var normalizeChain = Promise\.resolve\(\)/)
  assert.match(CLIENT_PRESENTATION_PRELUDE, /normalizeChain = normalizeChain\.then\(function\(\)\{/)
  assert.match(CLIENT_PRESENTATION_PRELUDE, /normalizeFile\(file, decodeBudget\)/)
})

function bitmapBudgetHelpers() {
  const limits = CLIENT_PRESENTATION_PRELUDE.match(/var maxBitmapSourceBytes = [\s\S]*?var maxBitmapBatchDecodedBytes = [^;]+;/)
  const allowed = CLIENT_PRESENTATION_PRELUDE.match(/function bitmapDecodeAllowed\(file, info\) \{[\s\S]*?\n      \}/)
  const normalize = CLIENT_PRESENTATION_PRELUDE.match(/function normalizeFile\(file, decodeBudget\) \{[\s\S]*?\n      \}/)
  assert.ok(limits && allowed && normalize)
  return vm.runInNewContext(limits[0]+'\n'+allowed[0]+'\n'+normalize[0]+'\n({bitmapDecodeAllowed, normalizeFile})', {
    supported: {}, headType: file => Promise.resolve(file.info),
    bitmapToPng: file => Promise.resolve({converted:file}),
  })
}

test('property #414: decoded BMP admission depends on RGBA bytes, not merely compressed source bytes', () => {
  const {bitmapDecodeAllowed} = bitmapBudgetHelpers()
  const dimension=fc.oneof(fc.integer({min:-1,max:12000}),fc.constantFrom(0,1,4096,5792,5793,10000,10001,NaN,Infinity))
  const size=fc.oneof(fc.integer({min:-1,max:70000000}),fc.constantFrom(0,1,67108864,67108865,NaN,Infinity))
  fc.assert(fc.property(dimension,dimension,size,(width,height,bytes)=>{
    const expected=Number.isFinite(bytes)&&bytes>0&&bytes<=64*1024*1024&&
      Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0&&width<=10000&&height<=10000&&
      width*height*4<=128*1024*1024
    assert.equal(bitmapDecodeAllowed({size:bytes},{width,height}),expected)
  }),{numRuns:1000,seed:41401})
  assert.equal(bitmapDecodeAllowed({size:12500000},{width:10000,height:10000}),false)
})

test('property #414: normalizing an ordered BMP batch never spends the remaining decode budget twice', async () => {
  const {normalizeFile}=bitmapBudgetHelpers()
  const dim=fc.constantFrom(1,1024,4096,5792,5793,8192,10000,10001)
  await fc.assert(fc.asyncProperty(fc.array(fc.tuple(dim,dim),{maxLength:30}),async dimensions=>{
    const budget={remaining:256*1024*1024}
    let expected=budget.remaining
    for(const [width,height] of dimensions){
      const file={size:1024,info:{type:'image/bmp',width,height}}
      const cost=width*height*4
      const accept=width<=10000&&height<=10000&&cost<=128*1024*1024&&cost<=expected
      const actual=await normalizeFile(file,budget)
      if(accept){expected-=cost;assert.equal(actual.converted,file)}
      else assert.equal(actual,file)
      assert.equal(budget.remaining,expected)
      assert.ok(budget.remaining>=0)
    }
  }),{numRuns:500,seed:41402})
})

test('the composer vision chip follows the shipped chip chrome and collapses on narrow rows', () => {
  const prelude = CLIENT_PRESENTATION_PRELUDE
  // Chrome comes from the shipped chip language (ui-plan PlanChip / the access-mode trigger):
  // token radius, no hand-rolled border or brand fill, token hover and focus ring.
  assert.match(prelude, /\.vr-vision-toggle\{[^}]*height:28px/)
  assert.match(prelude, /\.vr-vision-toggle\{[^}]*border:none/)
  assert.match(prelude, /\.vr-vision-toggle\{[^}]*border-radius:var\(--dsw-radius-sm\)/)
  assert.match(prelude, /\.vr-vision-toggle\{[^}]*font-size:13px/)
  assert.match(prelude, /\.vr-vision-toggle:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)\{background:var\(--dsw-alias-interactive-bg-hover\)\}/)
  assert.match(prelude, /\.vr-vision-toggle:focus-visible\{outline:var\(--dsw-focus-ring-width\)/)
  assert.match(prelude, /\.vr-vision-toggle\[data-active="true"\]\{[^}]*--dsw-alias-button-ghost-active-fill/)
  // Only the unavailable/loading states dim the chip; waiting on this toggle's own
  // selection must not grey it out.
  assert.match(prelude, /\.vr-vision-toggle\[data-dimmed="true"\]\{opacity:\.45\}/)
  assert.ok(!/\.vr-vision-toggle:disabled\{opacity/.test(prelude), 'the chip must not dim on every disabled state')
  assert.ok(!prelude.includes("border: '1px solid '"), 'the chip must not carry a hand-rolled border')
  // The composer row is a size container, so the label collapses to the 14px glyph below the
  // same 460px cut the shipped access-mode trigger uses.
  assert.match(prelude, /@container \(max-width:460px\)\{\.vr-vision-toggle-label\{display:none\}\}/)
  assert.match(prelude, /\.vr-vision-toggle-glyph\{[^}]*width:14px/)
  assert.ok(prelude.includes("className: 'vr-vision-toggle-label'"), 'the label carries the collapsing class')
  assert.ok(prelude.includes("className: 'vr-vision-toggle-glyph'"), 'the glyph slot carries its own class')
  // The check marks the state only while the label is there to explain it; once the label
  // collapses, the Vision eye stays so an icon-only chip still says what it does. The rule is
  // assembled from concatenated fragments at runtime, so assert the fragments.
  assert.ok(prelude.includes("'.vr-vision-toggle-glyph-check{display:none}'"))
  assert.ok(prelude.includes("'@container (min-width:460.01px){'"))
  assert.ok(prelude.includes("'.vr-vision-toggle[data-active=\"true\"] .vr-vision-toggle-glyph-eye{display:none}'"))
  assert.ok(prelude.includes("'.vr-vision-toggle[data-active=\"true\"] .vr-vision-toggle-glyph-check{display:inline-flex}}'"))
  assert.ok(prelude.includes('vr-vision-toggle-glyph-part vr-vision-toggle-glyph-eye'))
  assert.ok(prelude.includes('vr-vision-toggle-glyph-part vr-vision-toggle-glyph-check'))
  // The plugin stylesheet is installed with the toggle and torn down with its effect.
  assert.ok(prelude.includes("tag.dataset.pluginCss = 'dsh-vision-router/mode-toggle'"))
})

test('manifest does not declare DSH ui-attachment as a client value dependency', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.dependencies?.[LEGACY_ATTACHMENT_VALUE], undefined)
  assert.equal(pkg.peerDependencies?.[LEGACY_ATTACHMENT_VALUE], undefined)
  assert.equal(pkg.devDependencies?.[LEGACY_ATTACHMENT_VALUE], undefined)
  assert.ok(!Array.isArray(pkg.dsh?.client?.inject) || !pkg.dsh.client.inject.includes(LEGACY_ATTACHMENT_VALUE))
  assert.ok(!Array.isArray(pkg.dsh?.client?.external) || !pkg.dsh.client.external.includes(LEGACY_ATTACHMENT_VALUE))
})
test('issue #902: optional HTML carrier does not break structured injection or route ownership', async () => {
  const { installSettings017ClientCompatibility } = await import('../lib/settings-client-017-compat.js')
  const { installRemoteSettingsRiskConfirmationBridge } = await import('../lib/remote-settings-risk-confirmation.js')
  const { createVisionToggleRootHardening } = await import('../lib/vision-toggle-root-hardening.js')
  const { installClientScriptCarriers } = await import('../lib/client-script-carrier.js')
  const installers = [
    [installSettings017ClientCompatibility, 'data-vision-router-settings-017-compat'],
    [installRemoteSettingsRiskConfirmationBridge, null],
    [ctx => createVisionToggleRootHardening(ctx).installClientBoundary(), 'data-vision-router-root-ownership'],
    [ctx => installClientScriptCarriers(ctx, { marker: 'data-issue-902', prelude: 'void 0', label: 'test carrier' }), 'data-issue-902'],
  ]
  for (const capability of ['missing', 'non-callable', 'available']) {
    for (const [install, marker] of installers) {
      const transforms = []
      const listeners = []
      const disposers = []
      const routes = []
      let disposed = 0
      const webServer = {
        register(route) {
          routes.push(route)
          return () => { disposed += 1 }
        },
      }
      if (capability === 'non-callable') webServer.tapIndex = true
      if (capability === 'available') webServer.tapIndex = function (transform) {
        assert.equal(this, webServer)
        transforms.push(transform)
        return () => { disposed += 1 }
      }
      const webCtx = {
        webServer,
        on(event, callback) {
          assert.equal(event, 'webserver/index-inject')
          listeners.push(callback)
        },
        effect(callback) { disposers.push(callback()) },
      }
      install({ inject(_dependencies, callback) { callback(webCtx) } })
      assert.equal(transforms.length, capability === 'available' ? 1 : 0, install.name)
      const rows = []
      for (const listener of listeners) listener(rows)
      if (marker) assert.ok(rows.some(row => row.kind === 'script' && row.text.includes(marker)), marker)
      else assert.equal(rows.length, 0)
      assert.equal(routes.length, marker === 'data-vision-router-root-ownership' ? 1 : 0)
      if (routes.length) assert.equal(routes[0].path, '/_dsh/vision-router/route-ownership')
      for (const transform of transforms) {
        const html = '<html><head></head><body></body></html>'
        assert.notEqual(transform(html), html, install.name)
      }
      assert.equal(disposers.length, transforms.length + routes.length)
      for (const dispose of disposers) dispose()
      assert.equal(disposed, disposers.length)
    }
  }
})

test('presentation compatibility forwards official loader chunk and asset capabilities', async () => {
  let registered
  const loader = { mode: 'live', load(spec) { registered = spec } }
  const sandbox = { window: { __ModuleLoader__: loader }, console }
  vm.runInNewContext(CLIENT_PRESENTATION_PRELUDE, sandbox)
  let received
  loader.load({ id: 'dsh-vision-router', factory(require) {
    received = require
    return { apply() {} }
  } })
  const react = fakeReact()
  function require(id) {
    if (id === 'react') return react
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return {}
    throw new Error('unexpected module: ' + id)
  }
  require.async = async function (id) {
    assert.equal(this, require)
    return { id }
  }
  require.asset = function (id) {
    assert.equal(this, require)
    return 'asset:' + id
  }
  registered.factory(require)
  assert.equal(typeof received(LEGACY_ATTACHMENT_VALUE).ImageGallery, 'function')
  assert.deepEqual(await received.async('./client.settings.js'), { id: './client.settings.js' })
  assert.equal(received.asset('icon.svg'), 'asset:icon.svg')
})


test('legacy boot copy preserves four-page titles; native Settings owns its own copy',async()=>{
  const activation=await readFile(new URL('../lib/client.activation.js',import.meta.url),'utf8');
  assert.doesNotMatch(activation,/function contextWithVisionModeCopy\(/);
  assert.match(activation,/const decorated = ctx/);
  for(const source of [CLIENT_PRESENTATION_PRELUDE]){
    const start=source.indexOf('  function patchVisionModeCopy('),end=source.indexOf('  function contextWithVisionModeCopy(',start);
    assert.ok(start>=0&&end>start);
    const patch=vm.runInNewContext(source.slice(start,end)+'\npatchVisionModeCopy');
    const input={zh:{onboardingVisual4:'composer',onboardingStep1Title:'新引导',onboardingStep1Body:'新介绍'},en:{onboardingVisual4:'composer',onboardingStep1Title:'New guide',onboardingStep1Body:'New introduction'}};
    const result=patch('vision-router',input);
    for(const lang of ['zh','en']){assert.equal(result[lang].onboardingStep1Title,input[lang].onboardingStep1Title);assert.equal(result[lang].onboardingStep1Body,input[lang].onboardingStep1Body);assert.ok(result[lang].guideStep1Body);}
    assert.match(patch('vision-router',{en:{}}).en.onboardingStep1Title,/enable Vision/);
  }
});
