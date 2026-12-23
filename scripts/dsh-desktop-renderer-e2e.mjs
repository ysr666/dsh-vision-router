import assert from 'node:assert/strict'
import { readCurrentHostPin } from './dsh-current-host-pin.mjs'
import { captureProductUxReview, captureSettingsScroll } from './product-ux-review-capture.mjs'
import { installDesktopVisionToggleAudit, installDesktopModelSelectionTrace } from './dsh-desktop-toggle-stability.mjs'
import { MIXED, UNKNOWN, mixedProviderPatchLines, assertMixedPhaseESelections, assertMixedPhaseEWire } from './dsh-desktop-phase-e-contract.mjs'
import { resolveCiElectronBinary } from './ci-electron-download-retry.mjs'
import { createDesktopTwinTrace, installFixtureGenerationRelay } from './dsh-desktop-twin-trace.mjs'
import {
  LOCAL_SETTINGS_PATH, depthCapOwnerView,
  assertSameDepthCapCommit, waitForDepthCapOwner,
  strategySaveTransition,
} from './dsh-desktop-owner-proof.mjs'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const dvrRoot = resolve(process.env.DVR_SOURCE_ROOT || join(here, '..'))
const dshRoot = resolve(process.env.DSH_SOURCE_ROOT || '')
if (!process.env.DSH_SOURCE_ROOT) throw new Error('DSH_SOURCE_ROOT is required')

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const dshVersion = readJson(join(dshRoot, 'apps/desktop/package.json')).version
const expectedVersion = process.env.DSH_EXPECTED_VERSION
if (expectedVersion && dshVersion !== expectedVersion) {
  throw new Error(`expected DSH ${expectedVersion}, found ${dshVersion}`)
}

const importDsh = (path) => import(pathToFileURL(join(dshRoot, path)).href)
const { prepareDevelopmentProject } = await importDsh('apps/desktop/scripts/development-project.ts')
const { prepareDevelopmentApp } = await importDsh('apps/desktop/scripts/development-app.ts')
const { DesktopProjectManager } = await importDsh('apps/desktop/src/project-manager.ts')
const { resolveDesktopPaths } = await importDsh('apps/desktop/src/paths.ts')
const { DESKTOP_HOST_PROTOCOL_VERSION } = await importDsh('apps/desktop/src/host-protocol.ts')

const desktopRequire = createRequire(join(dshRoot, 'apps/desktop/package.json'))
const webRequire = createRequire(join(dshRoot, 'apps/web/package.json'))
const electron = await resolveCiElectronBinary(desktopRequire)
const { chromium } = webRequire('playwright')

function inspectRuntimePackage(projectRoot, packageName) {
  const runtimeRequire = createRequire(join(projectRoot, 'package.json'))
  const packageJsonPath = join(projectRoot, 'node_modules', ...packageName.split('/'), 'package.json')
  let manifest
  let resolved
  let resolveError
  try { manifest = readJson(packageJsonPath) } catch (error) { resolveError = String(error?.stack || error) }
  try { resolved = runtimeRequire.resolve(packageName) } catch (error) { resolveError = String(error?.stack || error) }
  const main = typeof manifest?.main === 'string' ? manifest.main : 'index.js'
  const mainPath = join(projectRoot, 'node_modules', ...packageName.split('/'), main)
  return {
    packageName,
    packageJsonPath,
    packageJsonExists: existsSync(packageJsonPath),
    version: manifest?.version ?? null,
    main,
    mainPath,
    mainExists: existsSync(mainPath),
    resolved: resolved ?? null,
    resolveError: resolveError ?? null,
  }
}

const CORE_PROBE_SERVICE_NAMES = [
  'storage', 'storageDomain', 'sessionPersistence', 'workspaceRegistry',
  'workspaceController', 'sessionController', 'sessions', 'sessionQuery',
  'agents', 'llm', 'typert', 'webServer',
]

function fixedServiceState(value) {
  if (value?.active === true) return 'active'
  if (value?.present === true) return 'present-inactive'
  return 'missing'
}

function fixedFiberState(value) {
  for (const state of ['PENDING', 'LOADING', 'ACTIVE', 'FAILED', 'DISPOSED', 'UNLOADING']) {
    if (value === state) return state
  }
  return 'UNKNOWN'
}

function fileSafeCoreProbe(probe) {
  const services = Object.fromEntries(CORE_PROBE_SERVICE_NAMES.map((name) => [
    name, fixedServiceState(probe?.services?.[name]),
  ]))
  const fiberStates = Object.fromEntries(
    ['PENDING', 'LOADING', 'ACTIVE', 'FAILED', 'DISPOSED', 'UNLOADING', 'UNKNOWN'].map((state) => [state, 0]),
  )
  if (Array.isArray(probe?.fibers)) {
    for (const fiber of probe.fibers) fiberStates[fixedFiberState(fiber?.state)] += 1
  }
  return {
    available: probe !== undefined && probe !== null && probe?.probeError === undefined,
    services,
    fiberStates,
  }
}

function fileSafeRuntimePackageEvidence(evidence) {
  const summarize = (value) => ({
    packageJsonExists: value?.packageJsonExists === true,
    mainExists: value?.mainExists === true,
    resolved: typeof value?.resolved === 'string',
    resolveFailed: typeof value?.resolveError === 'string',
  })
  return { source: summarize(evidence?.source), developmentProject: summarize(evidence?.developmentProject) }
}

function fileSafeFailureState(state) {
  if (!state) return { captured: false }
  const body = typeof state.bodyText === 'string' ? state.bodyText : ''
  const buttons = Array.isArray(state.composerButtons) ? state.composerButtons : []
  return {
    captured: true,
    desktopOrigin: typeof state.url === 'string' && state.url.startsWith('dsh-app://app/'),
    workspacePrompt: /Choose (?:a )?workspace|选择(?:一个)?工作区/i.test(body),
    composerButtonCount: buttons.length,
    enabledComposerAction: buttons.some((button) => button?.disabled === false && button?.hidden !== true),
  }
}

function fileSafeTurnEvidence(textEvidence, visionEvidence) {
  return {
    text: {
      requests: Number.isSafeInteger(textEvidence?.requests) ? textEvidence.requests : 0,
      toolCalls: Number.isSafeInteger(textEvidence?.toolCalls) ? textEvidence.toolCalls : 0,
      attachmentResolved: typeof textEvidence?.attachmentId === 'string',
      sawVisionResult: textEvidence?.sawVisionResult === true,
    },
    vision: {
      requests: Number.isSafeInteger(visionEvidence?.requests) ? visionEvidence.requests : 0,
      httpRequests: Number.isSafeInteger(visionEvidence?.httpRequests) ? visionEvidence.httpRequests : 0,
      nativeRequests: Number.isSafeInteger(visionEvidence?.nativeRequests) ? visionEvidence.nativeRequests : 0,
      sawImage: visionEvidence?.sawImage === true,
    },
  }
}

const target = process.platform === 'win32'
  ? 'win-x64'
  : process.platform === 'darwin' && process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64'

async function freePort() {
  return await new Promise((accept, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : undefined
      server.close((error) => error ? reject(error) : accept(port))
    })
  })
}


function sendSse(res, events) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' })
  for (const event of events) res.write(`data: ${JSON.stringify(event)}\n\n`)
  res.end('data: [DONE]\n\n')
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function listenHttp(handler) {
  const server = createHttpServer((req, res) => { Promise.resolve(handler(req, res)).catch((error) => {
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: String(error?.stack || error) }))
  }) })
  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('mock HTTP server has no TCP address')
  return { server, url: `http://127.0.0.1:${address.port}` }
}

async function closeServer(server) {
  if (!server) return
  await new Promise((resolveClose) => server.close(() => resolveClose()))
}

function writeHostCoreProbeFixture(directory, phaseE) {
  const name = 'dvr-desktop-core-probe'
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), `${JSON.stringify({
    name,
    version: '1.0.0',
    type: 'module',
    main: './index.js',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, undefined, 2)}\n`)
  writeFileSync(join(directory, 'cordis.patch.yml'), [
    '- insert:',
    `    - id: ${name}`,
    `      name: ${name}`,
    '',
  ].join('\n'))
  writeFileSync(join(directory, 'index.js'), 'const phaseE = ' + JSON.stringify(phaseE) + '\n' + String.raw`import { createHash } from 'node:crypto'
const STATES = ['PENDING', 'LOADING', 'ACTIVE', 'FAILED', 'DISPOSED', 'UNLOADING']
const SERVICE_NAMES = [
  'storage', 'storageDomain', 'sessionPersistence', 'workspaceRegistry',
  'workspaceController', 'sessionController', 'sessions', 'sessionQuery',
  'agents', 'llm', 'typert', 'webServer',
]

function serviceState(ctx, name) {
  let active
  let present
  try { active = ctx.get(name) } catch {}
  try { present = ctx.get(name, false) } catch {}
  return {
    active: active !== undefined,
    present: present !== undefined,
    constructor: (active ?? present)?.constructor?.name ?? null,
  }
}

function fiberError(fiber) {
  const error = fiber?._error
  if (error === undefined || error === null) return null
  return String(error?.stack || error).slice(0, 12000)
}

function modelSelectionSummary(value) {
  if (!value || typeof value !== 'object') return null
  return {
    provider: typeof value.provider === 'string' ? value.provider.slice(0, 120) : null,
    model: typeof value.model === 'string' ? value.model.slice(0, 120) : null,
    reasoningEffort: typeof value.reasoningEffort === 'string'
      ? value.reasoningEffort.slice(0, 80) : null,
  }
}

function collectDvrSources(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectDvrSources(item, out)
    return out
  }
  if (value === null || typeof value !== 'object') return out
  const source = value.source
  if (
    source !== null &&
    typeof source === 'object' &&
    (source.kind === 'plugin:dsh-vision-router' || source.plugin === 'dsh-vision-router')
  ) {
    out.push(source)
  }
  for (const [key, nested] of Object.entries(value)) {
    if (key !== 'source') collectDvrSources(nested, out)
  }
  return out
}

function collectDvrMessages(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectDvrMessages(item, out)
    return out
  }
  if (value === null || typeof value !== 'object') return out
  if (
    typeof value.id === 'string' &&
    value.id.startsWith('vision-router-') &&
    typeof value.role === 'string' &&
    Array.isArray(value.content)
  ) {
    out.push({
      id: value.id,
      role: value.role,
      source: value.source ?? null,
    })
  }
  for (const nested of Object.values(value)) collectDvrMessages(nested, out)
  return out
}

${installFixtureGenerationRelay.toString()}

// Test-fixture-only observer of the exact Host catalog reads. No extra
// model discovery, credential access, model calls or retry of the user click.
// Return the original values/Promise unchanged; never mask a Host failure.
function installModelAdmissionAudit(scope) {
  const llm = scope.llm
  const source = 'desktop-e2e'
  const twin = 'desktop-e2e-vision'
  const model = 'desktop-text'
  const trace = []
  const restores = []
  const observed = new WeakSet()
  let sequence = 0
  let previousTopology
  const observeTwinLifecycle = process.env.DVR_SETTINGS_017_TRACE === '1'
  if (observeTwinLifecycle) {
    const relay = installFixtureGenerationRelay(console, line => process.stdout.write(line + '\n'))
    if (relay) {
      restores.push(relay)
      try { process.stdout.write('DVR_DESKTOP_TWIN_RELAY_READY\n') } catch {}
    }
  }
  const record = (event) => {
    trace.push({ seq: ++sequence, ms: Date.now(), ...event })
    if (trace.length > 160) trace.splice(0, trace.length - 160)
  }
  const safeCode = error => {
    const code = error?.code
    return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code)
      ? code : 'UNCLASSIFIED'
  }
  const shape = rows => ({
    count: Array.isArray(rows) ? rows.length : null,
    hasModel: Array.isArray(rows) && rows.some(row => row?.id === model),
  })
  const wrap = (object, key, make) => {
    const descriptor = Object.getOwnPropertyDescriptor(object, key)
    const original = object[key]
    if (typeof original !== 'function') throw new Error('missing catalog observer target')
    const wrapped = make(original)
    Object.defineProperty(object, key, { configurable: true, writable: true, value: wrapped })
    restores.push(() => {
      if (object[key] !== wrapped) return
      if (descriptor) Object.defineProperty(object, key, descriptor)
      else delete object[key]
    })
  }
  const observeModels = (original, layer) => function(provider, ...args) {
    if (provider !== source && provider !== twin) return Reflect.apply(original, this, [provider, ...args])
    const call = sequence + 1
    record({ kind: 'models-start', layer, provider, call })
    let value
    try { value = Reflect.apply(original, this, [provider, ...args]) }
    catch (error) {
      record({ kind: 'models-error', layer, provider, call, code: safeCode(error) })
      throw error
    }
    const success = rows => record({ kind: 'models-end', layer, provider, call, ...shape(rows) })
    const failed = error => record({ kind: 'models-error', layer, provider, call, code: safeCode(error) })
    if (value && typeof value.then === 'function') void Promise.resolve(value).then(success, failed).catch(() => {})
    else success(value)
    return value
  }
  const rawListProviders = llm.listProviders
  const snapshotTopology = kind => {
    try {
      const rows = Reflect.apply(rawListProviders, llm, [])
      const topology = {
        kind, source: rows.some(row => row.id === source), twin: rows.some(row => row.id === twin),
        dvrHttp: rows.some(row => row.id === 'vision-http'),
      }
      record(topology)
      const key = [topology.source, topology.twin, topology.dvrHttp].join('/')
      if (observeTwinLifecycle && previousTopology !== key) {
        previousTopology = key
        process.stdout.write('DVR_DESKTOP_TWIN_TOPOLOGY ' + JSON.stringify({ seq: sequence, ...topology }) + '\n')
      }
      // Capture errors that the DVR twin's listModels catch would otherwise
      // turn into []; never call the source catalog independently.
      const adapter = rows.some(row => row.id === source) ? llm.registration(source).adapter : undefined
      if (adapter && !observed.has(adapter)) {
        wrap(adapter, 'listModels', original => observeModels(original, 'source-adapter'))
        observed.add(adapter)
        record({ kind: 'source-observer-installed' })
      }
    } catch (error) {
      record({ kind: 'observer-error', code: safeCode(error) })
    }
  }
  try {
    wrap(llm, 'listProviders', original => function(...args) {
      const rows = Reflect.apply(original, this, args)
      record({ kind: 'providers-read', source: rows.some(row => row.id === source),
        twin: rows.some(row => row.id === twin) })
      return rows
    })
    wrap(llm, 'listModels', original => observeModels(original, 'host'))
    // selectModel also validates exact model metadata/reasoning before
    // committing. Its catch maps those failures to the same remote code.
    if (typeof llm.resolveCallConfig === 'function') {
      wrap(llm, 'resolveCallConfig', original => function(config, ...args) {
        const provider = config?.provider
        if (provider !== source && provider !== twin) return Reflect.apply(original, this, [config, ...args])
        const call = sequence + 1
        record({ kind: 'resolve-start', provider, call, exactModel: config?.model === model,
          explicitEffort: config?.reasoningEffort !== undefined })
        let value
        try { value = Reflect.apply(original, this, [config, ...args]) }
        catch (error) { record({ kind: 'resolve-error', provider, call, code: safeCode(error) }); throw error }
        const success = () => record({ kind: 'resolve-end', provider, call })
        const failed = error => record({ kind: 'resolve-error', provider, call, code: safeCode(error) })
        if (value && typeof value.then === 'function') void Promise.resolve(value).then(success, failed).catch(() => {})
        else success()
        return value
      })
    }
    snapshotTopology('initial-topology')
    scope.on('llm/adapters-updated', () => snapshotTopology('topology-change'), { global: true })
    scope.effect(() => () => {
      for (const restore of restores.reverse()) {
        try { restore() } catch {}
      }
    }, 'desktop-e2e: restore catalog observer')
  } catch (error) {
    record({ kind: 'observer-error', code: safeCode(error) })
  }
  return () => trace.slice()
}

export function apply(ctx) {
  let unknownStreamAttempts=0
  let policyWrites=0
  if (phaseE) ctx.inject(['storageDomain'], scope => {
    // Observe only the disposable DVR sidecar writes. Preserve exact objects,
    // receivers and exceptions. Native ON/OFF provides the positive witness.
    const facility=scope.storageDomain
    const originalOpen=facility.open
    const wrappedDomains=new WeakSet(), wrappedTables=new WeakSet(), restorers=[]
    const replace=(target,key,value)=>{
      const descriptor=Object.getOwnPropertyDescriptor(target,key)
      Object.defineProperty(target,key,{configurable:true,writable:true,value})
      restorers.push(()=>{
        if(target[key]!==value)return
        if(descriptor)Object.defineProperty(target,key,descriptor)
        else delete target[key]
      })
    }
    replace(facility,'open',async function(spec,...args){
      const domain=await Reflect.apply(originalOpen,this,[spec,...args])
      if(spec?.name!=='vision_router_session_policy'||wrappedDomains.has(domain))return domain
      wrappedDomains.add(domain)
      const originalTable=domain.table
      replace(domain,'table',function(name,...rest){
        const table=Reflect.apply(originalTable,this,[name,...rest])
        if(name!=='policies'||wrappedTables.has(table))return table
        wrappedTables.add(table)
        const originalPut=table.put
        replace(table,'put',function(...params){
          policyWrites++
          return Reflect.apply(originalPut,this,params)
        })
        return table
      })
      return domain
    })
    scope.effect(()=>()=>{for(const restore of restorers.reverse())restore()},'Phase E fixture: restore policy counters')
  })
  if (phaseE) ctx.inject(['llm', 'loader'], async scope => {
    const { LlmAdapter } = await scope.loader.import('@deepseek-ai/dsh-llm')
    if (typeof LlmAdapter !== 'function') throw new Error('Phase E fixture requires the public LlmAdapter')
    class Omitted extends LlmAdapter {
      async listModels(provider) { return [await this.resolveModel(provider, phaseE.unknown.model)] }
      async resolveModel(provider, model) {
        if (provider !== phaseE.unknown.provider || model !== phaseE.unknown.model) throw new Error('unexpected Phase E fixture identity')
        return {provider,id:model,name:'Phase E Metadata Omitted',context:{contextWindow:131072},defaultMaxTokens:128}
      }
      async *stream() { unknownStreamAttempts++; throw new Error('Phase E unknown catalog control has no inference') }
    }
    scope.llm.registerAdapter([phaseE.unknown.provider], new Omitted())
  })
  if (phaseE?.replay) ctx.inject(['tools', 'loader'], async scope => {
    const { defineTool } = await scope.loader.import('@deepseek-ai/dsh-tools')
    scope.tools.register(defineTool({
      name:'phase_e_fixture_echo',description:'Fixture ordinary echo tool, no files or network',
      parameters:{word:{type:'string',required:true}},
      output:{schema:{type:'string'},render:(_arguments,value)=>[{type:'text',text:value}]},
      execute:async ({word})=>word,
    }))
  })
  ctx.inject(['webServer', 'llm'], (scope) => {
    const admission = installModelAdmissionAudit(scope)
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dvr-e2e-model-admission',
      handler(_request, response) {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        response.end(JSON.stringify({ trace: admission() }))
      },
    }), 'desktop-e2e: exact model admission diagnostics')
  })
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dvr-e2e-core-status',
      async handler(_request, response) {
        const services = Object.fromEntries(SERVICE_NAMES.map((name) => [name, serviceState(scope, name)]))
        const fibers = []
        for (const runtime of scope.registry.values()) {
          for (const fiber of runtime.fibers) {
            const state = STATES[fiber.state] ?? String(fiber.state)
            const name = runtime.name ?? fiber.runtime?.name ?? fiber.runtime?.callback?.name ?? '<anonymous>'
            if (state === 'ACTIVE' && !/storage|session|workspace/i.test(name)) continue
            fibers.push({
              name,
              uid: fiber.uid,
              state,
              inject: Object.keys(fiber.inject ?? {}),
              store: Object.keys(fiber.store ?? {}),
              error: fiberError(fiber),
            })
          }
        }
        const loaderEntries = []
        try {
          for (const entry of scope.loader.entries()) {
            if (!/session-persistence|workspace-controller|session-controller|(?:^|:)workspace$/i.test(entry.id)
              && !/session-persistence|workspace-controller|session-controller|dsh-workspace$/i.test(entry.options?.name ?? '')) continue
            loaderEntries.push({
              id: entry.id,
              name: entry.options?.name ?? null,
              disabled: entry.disabled,
              hasFiber: Boolean(entry.fiber),
              fiberState: entry.fiber ? (STATES[entry.fiber.state] ?? String(entry.fiber.state)) : null,
              initializing: Boolean(entry._initTask),
            })
          }
        } catch (error) {
          loaderEntries.push({ inspectError: String(error?.stack || error).slice(0, 12000) })
        }
        let persistenceImport
        try {
          const imported = await scope.loader.import('@deepseek-ai/dsh-session-persistence-jsonl')
          persistenceImport = {
            ok: true,
            keys: Object.keys(imported ?? {}).slice(0, 40),
          }
        } catch (error) {
          persistenceImport = { ok: false, error: String(error?.stack || error).slice(0, 12000) }
        }
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        response.end(JSON.stringify({ services, fibers, loaderEntries, persistenceImport }))
      },
    }), 'desktop-e2e: core service diagnostics')
  })
  if (phaseE) ctx.inject(['webServer','llm'], scope => {
    scope.effect(() => scope.webServer.register({
      kind:'exact',path:'/dvr-e2e-phase-e-catalog',
      async handler(_request,response) {
        const rows = []
        for (const [provider,model] of phaseE.catalog) {
          const row = (await scope.llm.listModels(provider)).find(row=>row.id===model)
          const resolved = await scope.llm.resolveModelInfo(provider,model)
          if (!row) throw new Error('Phase E exact fixture absent from catalog')
          const listed = row.inputModalities ?? null
          const modalities = resolved.inputModalities ?? null
          if (JSON.stringify(listed) !== JSON.stringify(modalities)) throw new Error('Phase E catalog and exact metadata differ')
          rows.push({provider,model,modalities})
        }
        response.writeHead(200, {'content-type':'application/json','cache-control':'no-store'})
        response.end(JSON.stringify({rows,unknownStreamAttempts,policyWrites}))
      },
    }), 'desktop-e2e: bounded synthetic Phase E catalog evidence')
  })
  ctx.inject(['webServer', 'sessions'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dvr-e2e-session-sources',
      handler(_request, response) {
        const payload = scope.sessions.list().map((session) => {
          const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
          return {
            id: session.header?.id ?? null,
            version: session.header?.version ?? null,
            sources: collectDvrSources(events),
            messages: collectDvrMessages(events),
          }
        })
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        response.end(JSON.stringify({ sessions: payload }))
      },
    }), 'desktop-e2e: Session source diagnostics')
    // Separate test-only Host event probe: snapshots the accepted model
    // selection events without session IDs, prompts, tokens or credentials.
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dvr-e2e-model-selections',
      handler(_request, response) {
        let projections
        let defaultSelection
        try { projections = scope.get('sessionProjections') } catch {}
        try { defaultSelection = modelSelectionSummary(scope.get('agentDefaultModel')?.currentSelection()) } catch {}
        // Keep even the Host response bounded before transferring it to the browser.
        const sessions = scope.sessions.list().slice(-8).map((session) => {
          const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
          const selections = events.filter((event) => event?.type === 'model/selection')
            .map((event) => modelSelectionSummary(event.data))
          let projected
          try {
            const state = projections?.stateOf(session, 'modelSelection')
            if (state) projected = {
              // This is the authoritative selection consumed by ModelDirectory.syncInputs().
              next: modelSelectionSummary(state.pending ?? state.lastUsed),
              pending: modelSelectionSummary(state.pending),
              lastUsed: modelSelectionSummary(state.lastUsed),
            }
          } catch {}
          const sessionId = phaseE ? session.id ?? session.header?.id : undefined
          const sessionTag = typeof sessionId === 'string' && sessionId
            ? createHash('sha256').update(phaseE.salt + ':' + sessionId).digest('hex') : undefined
          const originalPrompt = phaseE?.replay && typeof session.deriveMessages === 'function'
            ? session.deriveMessages().find(message=>message.role==='user'&&Array.isArray(message.content)
                && message.content.some(block=>block.type==='text'&&block.text.includes('PHASE_E_SEED_IMAGE'))) : undefined
          const originalImage = originalPrompt?.content.find(block=>block.type==='image')
          const imageHandle = originalImage?.attachment?.attachmentId
          const imageHandleDigest = typeof imageHandle==='string'&&imageHandle
            ? createHash('sha256').update(imageHandle).digest('hex') : undefined
          const lastTerminal = phaseE?.replay ? events.findLast(event=>event.type==='turn/end') : undefined
          const completedTurns = phaseE?.replay
            ? events.filter(event=>event.type==='turn/end'&&event.data?.reason?.kind==='completed').length : undefined
          return { count: selections.length, latest: selections.slice(-8), projected: projected ?? null,
            ...(sessionTag ? {sessionTag} : {}),
            ...(imageHandleDigest ? {imageHandleDigest} : {}),
            ...(lastTerminal ? {lastTerminalKind:lastTerminal.data?.reason?.kind??null,completedTurns} : {}) }
        }).filter((session) => session.count > 0)
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        response.end(JSON.stringify({ sessions, defaultSelection: defaultSelection ?? null,
          ...(phaseE?.replay ? {hostProcessId:process.pid} : {}) }))
      },
    }), 'desktop-e2e: accepted model selection evidence')
  })
}
`)
  return { name, directory }
}

async function waitForCdp(port, deadlineMs = 30_000) {
  const deadline = Date.now() + deadlineMs
  let lastError
  while (Date.now() < deadline) {
    try { return await chromium.connectOverCDP(`http://127.0.0.1:${port}`) }
    catch (error) { lastError = error; await new Promise((accept) => setTimeout(accept, 250)) }
  }
  throw lastError ?? new Error(`Desktop CDP did not start on port ${port}`)
}

async function waitForAppPage(browser, deadlineMs = 30_000) {
  const deadline = Date.now() + deadlineMs
  while (Date.now() < deadline) {
    const page = browser.contexts().flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('dsh-app://app/'))
    if (page) return page
    await new Promise((accept) => setTimeout(accept, 250))
  }
  throw new Error('Desktop never opened dsh-app://app/')
}

async function exerciseVisionOnboardingSettingsPath(page) {
  const onboarding = page.locator('.vr-onboarding-backdrop')
  await onboarding.waitFor({ state: 'visible', timeout: 15_000 })
  for (let index = 1; index <= 3; index++) {
    await page.waitForFunction(expected => document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-page') === String(expected), index)
    if(index===1) assert.equal(await onboarding.locator('.vr-onboarding-steps button').count(),0)
    if(index===2) await onboarding.locator('.vr-onboarding-steps button').nth(1).click()
    if(index===3) {
      await onboarding.locator('.vr-onboarding-steps button').nth(1).click()
      assert.equal(await onboarding.locator('.vr-onboarding-next').count(),0,'configuration begins directly from service choice')
    } else await onboarding.locator('.vr-onboarding-next').click()
  }
  await page.waitForFunction(() => document.querySelector('.vr-onboarding-dialog')?.getAttribute('data-vr-onboarding-final') === '1')
  assert.equal(await onboarding.locator('.vr-onboarding-primary').count(),1)
  assert.equal(await onboarding.locator('.vr-onboarding-setup').count(),0)
  await onboarding.locator('.vr-onboarding-primary').click()
  await onboarding.waitFor({ state: 'hidden', timeout: 10_000 })

  const prompt = page.locator('.vr-guide-prompt')
  await prompt.waitFor({ state: 'visible', timeout: 10_000 })
  async function assertGuideRing(phase, selector) {
    await page.waitForFunction(({phase,selector})=>{
      const prompt=document.querySelector('.vr-guide-prompt');
      if(prompt?.dataset.vrPhase!==phase)return false;
      const ring=document.querySelector('.vr-guide-spot-ring');
      if(!ring||!ring.getClientRects().length)return false;
      const r=ring.getBoundingClientRect();
      return [...document.querySelectorAll(selector)].some(el=>{
        const a=el.getBoundingClientRect();
        return a.width>0&&a.height>0&&Math.abs(r.left-Math.max(0,a.left-3))<=2&&Math.abs(r.top-Math.max(0,a.top-3))<=2&&Math.abs(r.right-Math.min(innerWidth,a.right+3))<=2&&Math.abs(r.bottom-Math.min(innerHeight,a.bottom+3))<=2;
      });
    },{phase,selector},{timeout:10000});
    const style=await page.evaluate(()=>{const ring=document.querySelector('.vr-guide-spot-ring'),p=document.querySelector('.vr-guide-prompt'),r=ring.getBoundingClientRect(),b=p.getBoundingClientRect(),s=getComputedStyle(ring);return {ringCount:document.querySelectorAll('.vr-guide-spot-ring').length,arrowCount:document.querySelectorAll('.vr-guide-arrow,.vr-guide-spot-hole').length,shadow:s.boxShadow,animation:s.animationName,border:parseFloat(s.borderTopWidth),overlap:Math.max(0,Math.min(r.right,b.right)-Math.max(r.left,b.left))*Math.max(0,Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top))}})
    assert.equal(style.ringCount,1);assert.equal(style.arrowCount,0);assert.equal(style.shadow,'none');assert.equal(style.animation,'none');assert.ok(style.border>0&&style.border<=2);assert.equal(style.overlap,0,'guide cannot cover its target on Desktop')
    if(process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH)await page.screenshot({path:process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH.replace(/\.png$/i,'')+'-live-guide-'+phase+'.png',animations:'disabled'})
    console.log('Live guide visual evidence',JSON.stringify({phase,...style}))
  }
  await page.waitForFunction(() => {
    const guide = document.querySelector('.vr-guide-prompt')
    return guide?.dataset.vrStep === 'step2' && guide?.dataset.vrPhase === 'launcher'
  })

  await assertGuideRing('launcher','[data-slot="sidebar.settings"] button[aria-haspopup="menu"], [data-slot="sidebar.settings"] button[aria-haspopup="dialog"], button[aria-haspopup="menu"][data-collapsed][data-signed-out], button[aria-haspopup="dialog"][aria-label="Settings"], button[aria-haspopup="dialog"][aria-label="设置"]')
  assert.match(await prompt.locator('.vr-btn-save').innerText(),/^(Open menu|打开菜单|Open Settings|打开设置)$/)
  // Desktop replaces the direct Settings gear with the account-owned launcher
  // (avatar/More menu). Drive the guide itself so this E2E fails if its “Next”
  // action cannot traverse launcher -> Settings menu -> Settings panel.
  await prompt.locator('.vr-btn-save').click()
  await page.waitForFunction(() => {
    const phase = document.querySelector('.vr-guide-prompt')?.dataset.vrPhase
    return phase === 'menu' || phase === 'nav'
  })
  let phase = await prompt.getAttribute('data-vr-phase')
  if (phase === 'menu') {
    await page.getByRole('menuitem', { name: /设置|Settings/i }).first().waitFor({ state: 'visible', timeout: 10_000 })
    await assertGuideRing('menu','[role="menu"] button[role="menuitem"][aria-keyshortcuts]')
    assert.match(await prompt.locator('.vr-btn-save').innerText(),/^(Open Settings|打开设置)$/)
    await prompt.locator('.vr-btn-save').click()
    await page.waitForFunction(() => document.querySelector('.vr-guide-prompt')?.dataset.vrPhase === 'nav')
    phase = 'nav'
  }
  if (phase !== 'nav') throw new Error(`Vision onboarding did not reach Settings navigation (phase=${phase})`)

  await page.getByText('Vision Router', { exact: true }).last().waitFor({ state: 'visible', timeout: 10_000 })
  await assertGuideRing('nav','[role="dialog"] nav button')
  assert.match(await prompt.locator('.vr-btn-save').innerText(),/^(Open Vision Router|进入 Vision Router)$/)
  await prompt.locator('.vr-btn-save').click()
  await page.locator('[data-vr-guide-target="vision-backend"]').waitFor({ state: 'visible', timeout: 10_000 })
  const picker=page.locator('[data-vr-model-picker]')
  await picker.waitFor({state:'visible',timeout:10000})
  if(process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH)await page.screenshot({path:process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH.replace(/\.png$/i,'')+'-live-guide-setup.png',animations:'disabled'})
  await picker.getByRole('button',{name:/^(Close|关闭)$/}).click()
  const deep = page.locator('[data-vr-vision-mode-choice="structured"]')
  await deep.waitFor({state:'visible'})
  assert.equal(await deep.isChecked(),true,'wizard mode must be persisted and reflected in Settings')
  assert.equal(await page.locator('[data-vr-settings-ia]').getAttribute('data-vr-dirty'),'0','wizard must not leave an uncommitted strategy draft')
  const done = page.locator('.vr-guide-callout .vr-btn-save')
  await done.waitFor({ state: 'visible', timeout: 10_000 })
  await done.click()
  await page.locator('.vr-guide-callout').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForFunction(() => document.querySelector('.vr-guide-prompt')?.dataset.vrStep === 'step3')
  await assertGuideRing('try-image','[data-vision-router-mode-toggle="true"]')
  const guideToggle=page.locator('[data-vision-router-mode-toggle="true"]')
  const awaitGuideState=async state=>page.waitForFunction(state=>{
    const toggle=document.querySelector('[data-vision-router-mode-toggle="true"]')
    const prompt=document.querySelector('.vr-guide-prompt')
    return toggle?.getAttribute('aria-busy')==='false'&&toggle?.getAttribute('aria-disabled')==='false'&&prompt?.dataset.vrGuideState===state
  },state,{timeout:30000})
  await page.waitForFunction(()=>{const el=document.querySelector('[data-vision-router-mode-toggle="true"]');return el?.getAttribute('aria-disabled')==='false'&&el?.getAttribute('aria-busy')==='false'})
  const originalOn=await guideToggle.getAttribute('aria-pressed')==='true'
  await awaitGuideState(originalOn?'on':'off')
  await guideToggle.click()
  await awaitGuideState(originalOn?'off':'on')
  if(process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH)await page.screenshot({path:process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH.replace(/\.png$/i,'')+'-live-guide-'+(originalOn?'off':'on')+'.png',animations:'disabled'})
  await guideToggle.click()
  await awaitGuideState(originalOn?'on':'off')
  await page.locator('.vr-guide-prompt[data-vr-step="step3"] .vr-btn-save').click()
  await page.locator('.vr-guide-prompt').waitFor({ state: 'hidden', timeout: 10_000 })
}

const fetchHostProbe = (url, init = {}, timeoutMs = 8_000) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })

async function exchangeHostCookie(authenticatedUrl) {
  const response = await fetchHostProbe(authenticatedUrl, { redirect: 'manual' })
  const setCookie = response.headers.get('set-cookie')
  await response.body?.cancel()
  if (response.status !== 303 || !setCookie) {
    throw new Error(`Desktop Host authentication exchange failed (${response.status})`)
  }
  return setCookie.split(';', 1)[0]
}

async function readHostCoreProbe(authenticatedUrl) {
  const target = new URL(authenticatedUrl)
  const cookie = await exchangeHostCookie(authenticatedUrl)
  target.pathname = '/dvr-e2e-core-status'
  target.search = ''
  const response = await fetchHostProbe(target, { headers: { cookie }, redirect: 'manual' })
  const body = await response.json()
  if (!response.ok) throw new Error(`Desktop Host core probe failed (${response.status}): ${JSON.stringify(body)}`)
  return body
}

async function readHostSessionSources(authenticatedUrl) {
  const target = new URL(authenticatedUrl)
  const cookie = await exchangeHostCookie(authenticatedUrl)
  target.pathname = '/dvr-e2e-session-sources'
  target.search = ''
  const response = await fetchHostProbe(target, { headers: { cookie }, redirect: 'manual' })
  const text = await response.text()
  if (!response.ok || text.length === 0) {
    throw new Error(`Desktop Host Session source probe failed (${response.status}): ${text || '<empty body>'}`)
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(
      `Desktop Host Session source probe returned invalid JSON (${response.status}): ${text.slice(0, 4000)}`,
      { cause: error },
    )
  }
}

async function readHostModelAdmission(authenticatedUrl) {
  const target = new URL(authenticatedUrl)
  const cookie = await exchangeHostCookie(authenticatedUrl)
  target.pathname = '/dvr-e2e-model-admission'
  target.search = ''
  const response = await fetchHostProbe(target, { headers: { cookie }, redirect: 'manual' })
  if (!response.ok) throw new Error('model admission probe HTTP ' + response.status)
  const body = await response.json()
  if (!Array.isArray(body?.trace)) throw new Error('model admission probe invalid shape')
  return body.trace.slice(-160)
}

async function readHostModelSelections(authenticatedUrl) {
  const target = new URL(authenticatedUrl)
  const cookie = await exchangeHostCookie(authenticatedUrl)
  target.pathname = '/dvr-e2e-model-selections'
  target.search = ''
  const response = await fetchHostProbe(target, { headers: { cookie }, redirect: 'manual' })
  if (!response.ok) throw new Error(`model selection probe returned HTTP ${response.status}`)
  const payload = await response.json()
  if (!Array.isArray(payload?.sessions)) throw new Error('model selection probe returned an invalid shape')
  return {
    sessions: payload.sessions.slice(0, 8),
    defaultSelection: payload.defaultSelection ?? null,
    ...(Number.isSafeInteger(payload.hostProcessId) ? {hostProcessId:payload.hostProcessId} : {}),
  }
}

// Test-only, read-only snapshot of the directory attached to this React toggle.
// The React DOM fiber is not a Host API. If unavailable, report an explicit
// diagnostic gap; never make a model selection or infer success from this probe.
async function readClientModelDirectory(page) {
  return await page.evaluate(() => {
    const button = document.querySelector('[data-vision-router-mode-toggle="true"]')
    if (!button) return { available: false, reason: 'toggle-missing' }
    const fiberKey = Object.getOwnPropertyNames(button).find((key) => key.startsWith('__reactFiber$'))
    if (!fiberKey) return { available: false, reason: 'react-fiber-unavailable' }
    const selection = (value) => !value || typeof value !== 'object' ? null : {
      provider: typeof value.provider === 'string' ? value.provider.slice(0, 120) : null,
      model: typeof value.model === 'string' ? value.model.slice(0, 120) : null,
      reasoningEffort: typeof value.reasoningEffort === 'string' ? value.reasoningEffort.slice(0, 80) : null,
    }
    let fiber = button[fiberKey]
    for (let depth = 0; fiber && depth < 64; depth++, fiber = fiber.return) {
      const directory = fiber.memoizedProps?.directory
      if (typeof directory?.store?.getSnapshot !== 'function') continue
      const state = directory.store.getSnapshot()
      return {
        available: true,
        status: ['idle', 'loading', 'ready', 'selecting', 'error'].includes(state?.status)
          ? state.status : 'unknown',
        current: selection(state?.current),
        pending: selection(state?.pending),
        routable: typeof state?.routable === 'boolean' ? state.routable : null,
        groupCount: Array.isArray(state?.groups) ? Math.min(state.groups.length, 256) : null,
        hasError: typeof state?.error === 'string' && state.error.length > 0,
      }
    }
    return { available: false, reason: 'directory-fiber-unavailable' }
  })
}

async function callHostRemote(authenticatedUrl, method, args = {}, deadlineMs = 20_000) {
  const target = new URL(authenticatedUrl)
  const cookie = await exchangeHostCookie(authenticatedUrl)
  target.pathname = `/api/${method}`
  target.search = ''
  const deadline = Date.now() + deadlineMs
  let lastFailure
  while (Date.now() < deadline) {
    const rpcId = `desktop-e2e-${randomUUID()}`
    try {
      const response = await fetchHostProbe(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args } }),
      }, Math.max(1, Math.min(8_000, deadline - Date.now())))
      const body = await response.json()
      if (response.ok && body?.type === 'server-response' && body?.rpcId === rpcId && body?.result?.ok === true) {
        return body.result.value
      }
      lastFailure = new Error(`Host Remote ${method} rejected: HTTP ${response.status} ${JSON.stringify(body)}`)
    } catch (error) {
      lastFailure = error
    }
    await new Promise((accept) => setTimeout(accept, 250))
  }
  throw lastFailure ?? new Error(`Host Remote ${method} did not become available`)
}

// Diagnostics only: keep the primary one-shot exact registry assertion. If
// it fails, independently observe whether the fixture actually remounts.
async function probeDesktopTwinGap(authenticatedUrl, proof) {
  const bits = (rows) => ({
    source: rows.includes('desktop-e2e'),
    twin: rows.includes('desktop-e2e-vision'),
  })
  const diagnostic = {
    initial: bits(proof.live),
    settings: {
      readable: proof.dvrSettings.enabled === true,
      writable: proof.dvrSettings.writable === true,
      validRevision: Number.isSafeInteger(proof.dvrSettings.revision) && proof.dvrSettings.revision >= 0,
    },
    after: [],
  }
  const deadline = Date.now() + 1500
  do {
    try {
      const rows = await callHostRemote(authenticatedUrl, 'llm/listProviders', {},
        Math.max(1, deadline - Date.now()))
      const snapshot = { elapsedMs: Date.now() - proof.registryObservedAt, ...bits(rows.map(row => row.id)) }
      diagnostic.after.push(snapshot)
      if (snapshot.twin) break
    } catch {
      diagnostic.after.push({ elapsedMs: Date.now() - proof.registryObservedAt, unavailable: true })
      break
    }
    await new Promise(accept => setTimeout(accept, 100))
  } while (Date.now() < deadline)
  const trace = await readHostModelAdmission(authenticatedUrl).catch(() => undefined)
  if (trace) {
    diagnostic.topology = trace.filter(row => row.kind === 'topology-change').slice(-24)
      .map(row => ({ seq: row.seq, elapsedMs: row.ms - proof.registryObservedAt,
        source: row.source === true, twin: row.twin === true }))
  }
  return diagnostic
}

async function waitForVisionToggle(page, authenticatedUrl) {
  const toggle = page.locator('[data-vision-router-mode-toggle="true"]')
  try {
    await toggle.waitFor({ state: 'visible', timeout: 15_000 })
    return toggle
  } catch (error) {
    const bodyText = await page.locator('body').innerText().catch(() => '')
    const workspaceTriggerVisible = await page.getByRole('button', { name: /Choose workspace|选择工作区/i })
      .first().isVisible().catch(() => false)
    const defaultWorkspaceFailed = workspaceTriggerVisible
      || /Choose a workspace to start|选择(?:一个)?工作区.*开始/i.test(bodyText)
    if (!defaultWorkspaceFailed) throw error

    lastCoreProbe = await readHostCoreProbe(authenticatedUrl).catch((probeError) => ({
      probeError: String(probeError?.stack || probeError),
    }))
    if (lastCoreProbe?.services?.workspaceController?.active !== true
      || lastCoreProbe?.services?.sessionController?.active !== true) {
      console.error(`[desktop-e2e] Host core probe: ${JSON.stringify(lastCoreProbe)}`)
      throw new Error('Desktop Host core control plane is unavailable')
    }

    // DSH deliberately does not retry a failed first-use initializeDefault() in
    // the same navigation. Once the Host control plane is healthy, recover through
    // DSH's authenticated public Workspace Remote instead of automating the
    // OS-native directory picker (which is an upstream Desktop surface, not a DVR one).
    await callHostRemote(authenticatedUrl, 'workspace/initializeDefault')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.evaluate(async () => await window.dshDesktopBoot.ready())
    await toggle.waitFor({ state: 'visible', timeout: 30_000 })
    return toggle
  }
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
    return
  }
  try { child.kill('SIGTERM') } catch {}
  await new Promise((accept) => setTimeout(accept, 500))
  if (child.exitCode === null) try { child.kill('SIGKILL') } catch {}
}

const root = mkdtempSync(join(tmpdir(), 'dvr-017-desktop-renderer-'))
const home = join(root, 'home')
const project = join(root, 'project')
const documentsDirectory = join(root, 'documents')
const workspace = join(documentsDirectory, 'deepseek-harness', 'default-workspace')
const userData = join(root, 'user-data')
const runtimeRoot = join(root, 'runtime')
const primaryRuntime = join(runtimeRoot, 'primary-runtime')
const diagnosticPath = process.env.SMOKE_DIAGNOSTIC_PATH
const progressPath = process.env.DVR_DESKTOP_E2E_PROGRESS_PATH
const reportPhase = (phase) => {
  // Fixed, allowlisted phase names only; no Host URL, auth cookie, model reply
  // or user/session path is copied to CI diagnostics.
  if (!/^[a-z][a-z0-9-]{0,79}$/.test(phase)) throw new Error('invalid desktop E2E phase')
  console.log(`[desktop-e2e] phase=${phase}`)
  if (progressPath) {
    try { writeFileSync(progressPath, JSON.stringify({ phase }) + '\n') } catch {}
  }
}
const screenshotPath = process.env.SMOKE_SCREENSHOT_PATH
let child
let browser
let page
let textServer
let visionServer
let resolveAuthenticatedHostUrl
let rejectAuthenticatedHostUrl
const authenticatedHostUrlPromise = new Promise((resolve, reject) => {
  resolveAuthenticatedHostUrl = resolve
  rejectAuthenticatedHostUrl = reject
})
let desktopOutputBuffer = ''
let lastCoreProbe
let runtimePackageEvidence
let settingsOwnerEvidence
const diagnoseMinimumMacTwin = process.platform === 'darwin' && dshVersion === '0.2.1-rc.5'
const twinTrace = createDesktopTwinTrace()
let providerDirectoryFailure
let exactNativeOcr
let exactNativeOcrModule
let exactNativeRecognition
let exactNativeToolPhase = false
let exactNativeToolCalls = 0
let exactNativeToolResult
let exactNativeToolError
const checkWholeTurnRouting = process.env.DVR_DESKTOP_CHECK_WHOLE_TURN_ROUTING === '1'
// The reviewed current Host, unlike the supported old floor, has Agent.model.current.
const checkNativePolicy = (dshVersion === readCurrentHostPin().version || dshVersion === '0.2.2-rc.5') && !checkWholeTurnRouting
const checkPhaseE = process.env.DVR_DESKTOP_PHASE_E_PICKER === '1'
const checkPhaseEReplay = process.env.DVR_DESKTOP_PHASE_E_COLD_REPLAY === '1'
if (checkPhaseEReplay) assert.ok(checkPhaseE,'cold replay requires the isolated mixed-picker fixture')
if (checkPhaseE) {
  assert.ok(checkNativePolicy && !process.env.DVR_NATIVE_OCR_STAGE,
    'Phase E picker fixture requires isolated current Host tool-only Desktop without OCR mode')
}
const textEvidence = { requests: 0, toolCalls: 0, attachmentId: undefined, sawVisionResult: false }
const visionEvidence = { requests: 0, httpRequests: 0, nativeRequests: 0, sawImage: false }
const rendererErrors = []
const PHASE_E_IMAGE = 'PHASE_E_SEED_IMAGE'
const PHASE_E_NATIVE_AFTER = 'PHASE_E_NATIVE_AFTER_COLD'
const PHASE_E_TWIN_AFTER = 'PHASE_E_TEXT_TWIN_AFTER_COLD'
const PHASE_E_TOOL_ID = 'phase_e_ordinary_tool_seed'
const PHASE_E_TOOL_MARKER = 'PHASE_E_ORDINARY_RESULT'
const phaseEWire = { stage:null, seed:null, native:null, twin:null, ordinaryInvocations:0, error:null }


try {
  reportPhase('initialize-fixture')
  mkdirSync(home)
  mkdirSync(userData)
  if (process.env.DVR_NATIVE_OCR_STAGE) {
    exactNativeOcrModule = await import('../quality/native-ocr-desktop-acceptance.mjs')
    assert.ok(process.env.DVR_NATIVE_OCR_DESKTOP_REPORT, 'exact OCR report path required')
    assert.equal(checkWholeTurnRouting, false, 'exact native OCR requires tool-only routing')
    exactNativeOcr = exactNativeOcrModule.prepareExactDesktopOcr({
      source: dvrRoot, root, home,
      stage: process.env.DVR_NATIVE_OCR_STAGE,
      bmp: process.env.DVR_NATIVE_OCR_BMP,
      expected: process.env.DVR_NATIVE_OCR_EXPECTED,
    })
  }

  textServer = await listenHttp(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404); res.end(); return
    }
    const body = await readJsonBody(req)
    textEvidence.requests += 1
    const serialized = JSON.stringify(body)
    if (phaseEWire.stage !== null) {
      const answer = marker => sendSse(res, [
        { choices: [{ delta: { content: marker } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      // Broad Host auxiliary traffic (e.g. title) is not counted as a Session
      // continuation, and can never satisfy the exact fixture assertions.
      const marked = [...(body.messages ?? [])].reverse().find(row=>row?.role==='user'
        && [PHASE_E_IMAGE, PHASE_E_NATIVE_AFTER, PHASE_E_TWIN_AFTER].some(marker=>JSON.stringify(row.content).includes(marker)))
      const expected = { seed:PHASE_E_IMAGE,native:PHASE_E_NATIVE_AFTER,twin:PHASE_E_TWIN_AFTER }[phaseEWire.stage]
      if (!marked || !JSON.stringify(marked.content).includes(expected)) return answer('PHASE_E_AUXILIARY_ONLY')
      try {
        const snapshot=structuredClone(body)
        const slot=phaseEWire.stage
        const oldResult=(body.messages??[]).filter(row=>row.role==='tool'&&row.tool_call_id===PHASE_E_TOOL_ID)
        if (slot==='seed' && oldResult.length===0) {
          assert.equal(phaseEWire.ordinaryInvocations,0,'no duplicate ordinary fixture tool request')
          assert.equal(body.model,MIXED.native)
          assert.ok(body.tools?.some(tool=>tool.function?.name==='phase_e_fixture_echo'))
          phaseEWire.ordinaryInvocations++
          assert.equal(phaseEWire.seed,null);phaseEWire.seed=snapshot
          sendSse(res,[
            {choices:[{delta:{tool_calls:[{index:0,id:PHASE_E_TOOL_ID,type:'function',function:{name:'phase_e_fixture_echo'}}]}}]},
            {choices:[{delta:{tool_calls:[{index:0,function:{arguments:JSON.stringify({word:PHASE_E_TOOL_MARKER})}}]}}]},
            {choices:[{finish_reason:'tool_calls',delta:{}}]},
          ])
          return
        }
        assert.equal(oldResult.length,1,'the ordinary tool result must survive on the real provider wire')
        assert.ok(JSON.stringify(oldResult[0].content).includes(PHASE_E_TOOL_MARKER))
        if(slot!=='seed'){assert.equal(phaseEWire[slot],null,'unexpected duplicate continuation');phaseEWire[slot]=snapshot}
        return answer('PHASE_E_DONE_' + slot.toUpperCase())
      } catch(error) {
        phaseEWire.error=String(error?.message??error).slice(0,180)
        return answer('PHASE_E_FIXTURE_ERROR')
      }
    }
    if (exactNativeToolPhase) {
      const { OCR_TOOL_CALL_ID, OCR_PROMPT_MARKER, OCR_RENDERED_MARKER, readNativeOcrToolResult } = exactNativeOcrModule
      try {
        assert.ok(Array.isArray(body.messages), 'missing real Agent message history')
        const previous = readNativeOcrToolResult(body.messages, exactNativeOcr.expected)
        if (previous) {
          assert.equal(exactNativeToolCalls, 1, 'duplicate or unsolicited native OCR result')
          exactNativeToolResult = previous
          sendSse(res, [
            { choices: [{ delta: { content: OCR_RENDERED_MARKER } }] },
            { choices: [{ finish_reason: 'stop', delta: {} }] },
          ])
          return
        }
        assert.equal(exactNativeToolCalls, 0, 'expected actual tool response after OCR call')
        const promptRows = body.messages.filter(row => row?.role === 'user'
          && JSON.stringify(row).includes(OCR_PROMPT_MARKER))
        assert.equal(promptRows.length, 1, 'unique OCR user message required')
        const userText = JSON.stringify(promptRows[0])
        const attachment = /\[attached image:\s*([^\]]+)\]/i.exec(userText)?.[1]
          ?? /\bsha256:[a-f0-9]{64}\b/i.exec(userText)?.[0]
        assert.ok(attachment && attachment !== textEvidence.attachmentId, 'new actual image attachment required')
        assert.ok(body.tools?.some(row => row?.function?.name === 'vision_ocr'), 'Host did not admit vision_ocr')
        exactNativeToolCalls++
        const args = JSON.stringify({ image: attachment })
        sendSse(res, [
          { choices: [{ delta: { tool_calls: [{ index: 0, id: OCR_TOOL_CALL_ID, type: 'function', function: { name: 'vision_ocr' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args } }] } }] },
          { choices: [{ finish_reason: 'tool_calls', delta: {} }] },
        ])
        return
      } catch (error) {
        exactNativeToolError = String(error?.message ?? error)
        sendSse(res, [
          { choices: [{ delta: { content: 'DESKTOP_NATIVE_OCR_E2E_FAILED' } }] },
          { choices: [{ finish_reason: 'stop', delta: {} }] },
        ])
        return
      }
    }
    if (checkWholeTurnRouting && serialized.includes('TEXT_FOLLOWUP_AFTER_IMAGE')) {
      sendSse(res, [
        { choices: [{ delta: { content: 'DESKTOP_TEXT_REVERSE_E2E_OK' } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      return
    }
    // The native-policy fixture registers an additional real image-capable
    // Host model on the text server. DVR may auto-discover that model for a
    // detached vision_describe request; it is not a main text-loop request.
    // Require the exact model, exact synthetic image/question and no schemas.
    if (checkNativePolicy && body.model === 'desktop-native'
        && body.messages?.length === 1 && body.messages[0]?.role === 'user'
        && serialized.includes('Describe this test image and report the visible content.')) {
      assert.equal(body.tools?.length ?? 0, 0, 'detached native visual request must not declare tools')
      assert.ok(serialized.includes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
        'native auto-discovered vision route must receive the exact attachment')
      textEvidence.requests -= 1
      visionEvidence.requests += 1
      visionEvidence.nativeRequests += 1
      visionEvidence.sawImage = true
      sendSse(res, [
        { choices: [{ delta: { content: 'DESKTOP_VISUAL_E2E_OK' } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      return
    }
    if ((body.messages ?? []).some(row => row?.role === 'tool'
        && row.tool_call_id === 'desktop-e2e-vision-call'
        && JSON.stringify(row.content).includes('DESKTOP_VISUAL_E2E_OK'))) {
      assert.equal(body.model, 'desktop-text', 'the outer continuation must restore its text-model owner')
      textEvidence.sawVisionResult = true
      sendSse(res, [
        { choices: [{ delta: { content: 'DESKTOP_VISION_E2E_OK' } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      return
    }
    // A failed or absent response must not make the test server manufacture
    // repeated synthetic calls. Diagnostic is limited to the exact fixture ID.
    const ownResult = (body.messages ?? []).find(row => row?.role === 'tool'
      && row.tool_call_id === 'desktop-e2e-vision-call')
    const ownCall = (body.messages ?? []).some(row => row?.role === 'assistant'
      && row.tool_calls?.some(call => call?.id === 'desktop-e2e-vision-call'))
    if (ownCall || ownResult) {
      textEvidence.failedToolResult = ownResult
        ? String(JSON.stringify(ownResult.content)).slice(0, 600)
        : 'exact tool result absent from model history'
      sendSse(res, [
        { choices: [{ delta: { content: 'DESKTOP_E2E_TOOL_RESULT_FAILED' } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      return
    }
    const attachment =
      /\[attached image:\s*([^\]]+)\]/i.exec(serialized)?.[1]
      ?? /\bsha256:[a-f0-9]{64}\b/i.exec(serialized)?.[0]
    const toolNames = Array.isArray(body.tools) ? body.tools.map((tool) => tool?.function?.name).filter(Boolean) : []
    if (!attachment || !toolNames.includes('vision_describe')) {
      sendSse(res, [
        { choices: [{ delta: { content: `DESKTOP_E2E_MISSING_VISION_TOOL:${toolNames.join(',')}` } }] },
        { choices: [{ finish_reason: 'stop', delta: {} }] },
      ])
      return
    }
    textEvidence.toolCalls += 1
    textEvidence.attachmentId = attachment
    const args = JSON.stringify({ attachmentIds: [attachment], question: 'Describe this test image and report the visible content.' })
    sendSse(res, [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'desktop-e2e-vision-call', type: 'function', function: { name: 'vision_describe' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args } }] } }] },
      { choices: [{ finish_reason: 'tool_calls', delta: {} }] },
    ])
  })

  visionServer = await listenHttp(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404); res.end(); return
    }
    const body = await readJsonBody(req)
    visionEvidence.requests += 1
    visionEvidence.httpRequests += 1
    const serialized = JSON.stringify(body)
    if (visionEvidence.requests === 1) {
      assert.ok(serialized.includes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
        'HTTP vision backend must receive the exact initial attachment')
    }
    visionEvidence.sawImage = /data:image\//i.test(serialized) || /image_url/i.test(serialized)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: checkWholeTurnRouting ? 'DESKTOP_DYNAMIC_IMAGE_E2E_OK' : 'DESKTOP_VISUAL_E2E_OK' } }] }))
  })

  reportPhase('mock-providers-ready')
  const pnpmVersion = readJson(join(dshRoot, 'apps/desktop/node_modules/pnpm/package.json')).version
  const electronNode = execFileSync(electron, ['-p', 'process.versions.node'], {
    encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  }).trim()

  prepareDevelopmentProject({
    projectDir: project,
    cliDir: join(dshRoot, 'apps/cli'),
    hostDir: join(dshRoot, 'apps/desktop-host'),
    dependencyDir: join(dshRoot, 'node_modules/.pnpm/node_modules'),
    release: {
      schemaVersion: 1,
      version: dshVersion,
      pnpmVersion,
      nodeVersion: electronNode,
      hostProtocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
    },
    target,
  })

  const persistencePackage = '@deepseek-ai/dsh-session-persistence-jsonl'
  runtimePackageEvidence = {
    source: inspectRuntimePackage(dshRoot, persistencePackage),
    developmentProject: inspectRuntimePackage(project, persistencePackage),
  }
  if (!runtimePackageEvidence.developmentProject.packageJsonExists
    || !runtimePackageEvidence.developmentProject.mainExists
    || !runtimePackageEvidence.developmentProject.resolved) {
    throw new Error(`Desktop development runtime is missing ${persistencePackage}: ${JSON.stringify(runtimePackageEvidence)}`)
  }

  cpSync(join(dshRoot, 'packages/skill/skill-office/assets'), join(runtimeRoot, 'office-skills'), { recursive: true })
  const nodeDir = join(primaryRuntime, 'dependencies/node/bin')
  mkdirSync(nodeDir, { recursive: true })
  cpSync(process.execPath, join(nodeDir, process.platform === 'win32' ? 'node.exe' : 'node'))

  const paths = resolveDesktopPaths(home)
  const manager = new DesktopProjectManager(paths, { dsh: project })
  await manager.applyRelease()

  const phaseEConfig = checkPhaseE ? { salt: randomUUID(), unknown: UNKNOWN, replay:checkPhaseEReplay, catalog: [
    [MIXED.provider,MIXED.native],[MIXED.provider,MIXED.text],
    [MIXED.provider + '-vision',MIXED.text],[UNKNOWN.provider,UNKNOWN.model],
  ] } : null
  const coreProbeFixture = writeHostCoreProbeFixture(join(root, 'core-probe-fixture'), phaseEConfig)
  const manifestPath = join(paths.profile, 'package.json')
  const manifest = readJson(manifestPath)
  manifest.dependencies['dsh-vision-router'] = `file:${exactNativeOcr?.copied ?? dvrRoot}`
  manifest.dependencies[coreProbeFixture.name] = `file:${coreProbeFixture.directory}`
  if (!manifest.dsh.profile.bundles.includes('dsh-vision-router')) manifest.dsh.profile.bundles.push('dsh-vision-router')
  manifest.dsh.profile.bundles.push(coreProbeFixture.name)
  writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`)
  // Exercise the exact public configuration surfaces: a local OpenAI-compatible
  // text route drives the real Agent loop, while DVR's vision-http route drives
  // the real image tool. Neither side can accidentally pass by reaching the network.
  writeFileSync(join(paths.profile, 'cordis.patch.yml'), [
    '- id: webserver',
    '  config:',
    '    host: 127.0.0.1',
    '    port: 0',
    '- id: workspace-controller',
    '  config:',
    `    documentsDirectory: ${JSON.stringify(documentsDirectory)}`,
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      desktop-e2e:',
    '        displayName: Desktop E2E',
    '        api: openai-completions',
    '        apiKeyEnv: DVR_DESKTOP_E2E_API_KEY',
    `        baseURL: ${textServer.url}/v1`,
    '        models:',
    '          - id: desktop-text',
    '            input: [text]',
    // RC1 default model-switch compaction reserves 65,536 headroom tokens.
    // This synthetic dynamic-routing fixture must declare enough capacity.
    // Real small-window deployments should use the Host's per-model policy,
    // never a fabricated context-window size in their adapter manifest.
    checkWholeTurnRouting ? '            contextWindow: 131072' : '            contextWindow: 32768',
    '            maxTokens: 2048',
    ...(checkNativePolicy ? [
      // A different provider is intentional. The existing picker preserves
      // Vision ON when changing a model within its visible wrapper group (#284).
      // A distinct native provider exercises an actual ordinary route, rather
      // than accidentally testing the twin under its presentation label.
      '      desktop-native-e2e:',
      '        displayName: Desktop Native E2E',
      '        api: openai-completions',
      '        apiKeyEnv: DVR_DESKTOP_E2E_API_KEY',
      `        baseURL: ${textServer.url}/v1`,
      '        models:',
      '          - id: desktop-native',
      '            input: [text, image]',
      '            contextWindow: 131072',
      '            maxTokens: 2048',
    ] : []),
    ...(checkPhaseE ? mixedProviderPatchLines(textServer.url + '/v1') : []),
    '- id: agent-default-model',
    '  config:',
    '    provider: desktop-e2e',
    '    model: desktop-text',
    '- id: vision-router',
    '  config:',
    ...(exactNativeOcr ? ['    progressiveTools: false', '    ocrEngine: auto', '    freeFallback: false'] : []),
    ...checkWholeTurnRouting
      ? [
          '    routing: true',
          '    reverseRouting: true',
          '    providers:',
          '      - provider: vision-http',
          '        model: desktop-e2e/desktop-vision',
          '        fallbacks: []',
        ]
      : [],
    '    provider: vision-http',
    '    model: desktop-vision',
    '    httpProviders:',
    '      - name: desktop-e2e',
    `        baseURL: ${visionServer.url}/v1`,
    '        model: desktop-vision',
    '',
  ].join('\n'))

  const pnpmEntry = join(dshRoot, 'apps/desktop/node_modules/pnpm/bin/pnpm.mjs')
  const install = spawnSync(process.execPath, [pnpmEntry, 'install', '--dir', paths.profile, '--ignore-scripts'], {
    env: process.env, encoding: 'utf8', stdio: 'pipe',
  })
  if (install.status !== 0) {
    throw new Error(`Desktop profile install failed (${String(install.status)})\n${install.stdout}\n${install.stderr}`)
  }

  reportPhase('desktop-profile-installed')
  const rendererPort = await freePort()
  const mainPort = await freePort()
  const hostPort = await freePort()
  const environment = {
    ...process.env,
    ...exactNativeOcr?.isolatedEnv,
    ...(exactNativeOcr ? { DVR_NCNN_OCR_CANARY: '', DVR_NCNN_OCR_EXECUTABLE: '', DVR_NCNN_OCR_MODELS: '' } : {}),
    DSH_HOME: home,
    DSH_DESKTOP_DEV_APP: '1',
    DSH_DESKTOP_DSH_DIR: project,
    DSH_DESKTOP_PNPM_ENTRY: pnpmEntry,
    DSH_DESKTOP_PRIMARY_RUNTIME_DIR: primaryRuntime,
    DSH_DESKTOP_HOST_INSPECT_PORT: String(hostPort),
    DSH_DESKTOP_OPEN_DEVTOOLS: '0',
    DSH_TELEMETRY_MODE: 'DISABLED',
    ...(diagnoseMinimumMacTwin ? { DVR_SETTINGS_017_TRACE: '1' } : {}),
    // The public pi-ai custom-provider contract requires a credential. Generate
    // an ephemeral per-run value instead of storing any test secret in source.
    DVR_DESKTOP_E2E_API_KEY: randomUUID(),
    ELECTRON_ENABLE_LOGGING: '1',
  }

  let executable = electron
  let args = [`--inspect=127.0.0.1:${mainPort}`, `--remote-debugging-port=${rendererPort}`,
    `--user-data-dir=${userData}`, join(dshRoot, 'apps/desktop')]
  if (process.platform === 'darwin') {
    executable = prepareDevelopmentApp({
      electron,
      appRoot: join(dshRoot, 'apps/desktop'),
      directory: join(root, 'development-app'),
      home,
      userData,
      mainPort,
      rendererPort,
      hostPort,
      openDevtools: '0',
    })
    args = []
  }

  child = spawn(executable, args, {
    cwd: join(dshRoot, 'apps/desktop'), env: environment, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const observeDesktopOutput = (chunk, target) => {
    const text = String(chunk)
    if (diagnoseMinimumMacTwin) {
      twinTrace.feed(target === process.stderr ? 'stderr' : 'stdout', text,
        line => target.write(`[desktop] ${line}\n`))
    } else target.write(`[desktop] ${text}`)
    desktopOutputBuffer = (desktopOutputBuffer + text).slice(-16_384)
    const match = /dsh web:\s*(https?:\/\/[^\s]+)/i.exec(desktopOutputBuffer)
    if (match) resolveAuthenticatedHostUrl(match[1])
  }
  child.stdout?.on('data', (chunk) => observeDesktopOutput(chunk, process.stdout))
  child.stderr?.on('data', (chunk) => observeDesktopOutput(chunk, process.stderr))
  child.once('exit', (code, signal) => {
    rejectAuthenticatedHostUrl(new Error(`Desktop exited before Host URL became available (${String(code ?? signal)})`))
  })

  reportPhase('electron-started')
  browser = await waitForCdp(rendererPort)
  page = await waitForAppPage(browser)
  reportPhase('desktop-cdp-ready')
  page.on('pageerror', (error) => rendererErrors.push(String(error?.stack || error)))
  // Issue #792: a reporter's Windows Desktop showed the Host's boot JS and
  // CSS *as visible page text*. A boot payload or zero renderer exceptions
  // alone cannot prove the Document parser actually treated index as HTML.
  // Probe both the initial shell and the settled UI; keep forensic output
  // bounded and never log the page URL, Host cookie or message contents.
  const assertDesktopHtmlRendering = async (phase) => {
    const state = await page.evaluate(() => {
      // A broken CSS reset can make <head>/<script>/<style> visible while
      // body.innerText stays clean. The reporter's screenshot began with a
      // head bootstrap script, so inspect the rendered document root too.
      const visible = document.documentElement?.innerText ?? ''
      return {
        contentType: document.contentType,
        scripts: document.querySelectorAll('script').length,
        styles: document.querySelectorAll('style').length,
        headVisible: !!document.head && getComputedStyle(document.head).display !== 'none',
        rawBoot: visible.includes('globalThis.__DSH_BOOT_READY__'),
        rawLoader: visible.includes('client-modules: HTML did not preload'),
        rawCss: /:root\s*\{\s*color-scheme\s*:/i.test(visible),
      }
    })
    assert.equal(state.contentType, 'text/html',
      `Desktop ${phase}: document MIME was not parsed as HTML: ${JSON.stringify(state)}`)
    // The first Desktop frame is intentionally a shell with only its two
    // bootstrap scripts; Host-provided <style> rows arrive later. Assert the
    // real style nodes only after the application has actually settled.
    assert.ok(state.scripts > 0,
      `Desktop ${phase}: missing document script nodes: ${JSON.stringify(state)}`)
    if (phase !== 'boot') {
      assert.ok(state.styles > 0,
        `Desktop ${phase}: missing settled style injection nodes: ${JSON.stringify(state)}`)
    }
    assert.equal(state.rawBoot || state.rawLoader || state.rawCss || state.headVisible, false,
      `Desktop ${phase}: boot JS/CSS leaked into visible text: ${JSON.stringify(state)}`)
  }
  await assertDesktopHtmlRendering('boot')
  const boot = await page.evaluate(async () => await window.dshDesktopBoot.ready())
  for (const [index, row] of boot.injections.entries()) {
    if (row?.kind === 'script' && typeof row.text === 'string') {
      assert.doesNotMatch(row.text, /<\/script/i,
        `Desktop structured script row ${index} illegally closes its element`)
    }
    if (row?.kind === 'style' && typeof row.text === 'string') {
      assert.doesNotMatch(row.text, /<\/style/i,
        `Desktop structured style row ${index} illegally closes its element`)
    }
  }
  reportPhase('desktop-boot-ready')
  const authenticatedHostUrl = await Promise.race([
    authenticatedHostUrlPromise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Desktop Host URL was not reported')), 30_000)),
  ])
  const markers = boot.injections.filter((row) => row?.kind === 'script' && typeof row.text === 'string')
    .map((row) => (row.text.match(/data-vision-router-[a-z0-9-]+(?::structured)?/i) || [])[0])
    .filter(Boolean)
  if (!markers.includes('data-vision-router-settings-017-compat:structured')) {
    throw new Error('Desktop boot is missing its supported settings transport')
  }
  for (const retired of [
    'data-vision-router-settings-factory-lifecycle',
    'data-vision-router-settings-ia',
    'data-vision-router-v2-settings-ia',
    'data-vision-router-live-models',
    'data-vision-router-capability-benchmark',
    'data-vision-router-routing-settings',
    'data-vision-router-exact-check',
  ]) {
    assert.ok(!markers.some(marker=>marker===retired||marker===retired+':structured'), `Desktop boot still installs retired UI owner ${retired}`)
  }

  // Pin the Host-owned default workspace inside this test's temporary world.
  // Desktop prefers the native OS directory picker over the browser fallback,
  // so driving a DOM dialog here would test the wrong surface on fresh profiles.
  // The workspace-controller owns first-use creation; wait for the Session slot
  // below to prove that initialization completed before exercising Vision mode.
  const toggle = await waitForVisionToggle(page, authenticatedHostUrl)
  if (!existsSync(workspace)) throw new Error(`Desktop did not initialize the pinned default workspace: ${workspace}`)
  reportPhase('vision-toggle-ready')
  await exerciseVisionOnboardingSettingsPath(page)
  assert.equal(await page.locator('style[data-vision-router-settings-direct-style]').count(), 1,
    'Desktop must mount one lifecycle-owned native Settings stylesheet')
  reportPhase('onboarding-complete')

  const initialPressed = await toggle.getAttribute('aria-pressed')
  if (initialPressed !== 'true' && initialPressed !== 'false') {
    throw new Error(`Vision toggle began without an authoritative pressed state: ${String(initialPressed)}`)
  }
  const toggledPressed = initialPressed === 'true' ? 'false' : 'true'
  const inspectToggleState = async () => await page.evaluate(() => {
    const node = document.querySelector('[data-vision-router-mode-toggle="true"]')
    if (!node) return { present: false }
    return {
      present: true,
      pressed: node.getAttribute('aria-pressed'),
      busy: node.getAttribute('aria-busy'),
      disabled: node.disabled === true,
      ariaDisabled: node.getAttribute('aria-disabled'),
      label: node.getAttribute('aria-label'),
      title: node.title,
      nativeState: node.getAttribute('data-native-vision-state'),
    }
  })
  // Observe every relevant mutation, not only the state at two timestamps.
  await page.evaluate(installDesktopVisionToggleAudit)
  const waitForSettledVisionState = async (expected, direction, minimumMs = 300) => {
    const deadline = Date.now() + 30_000
    try {
      // A real continuous UI-ready window: MutationObserver invalidates any
      // interval interrupted by busy/loading, disabling or node replacement.
      // Preserve the one original 30s deadline and exactly two user clicks.
      await page.waitForFunction(({ target, minimumMs }) =>
        window.__dvrDesktopToggleAudit?.stableFor(target, minimumMs) === true,
        { target: expected, minimumMs },
        { timeout: Math.max(1, deadline - Date.now()) })
    } catch (error) {
      const observed = await inspectToggleState().catch(() => ({ unavailable: true }))
      const buttonHistory = await page.evaluate(() =>
        window.__dvrDesktopToggleAudit?.history?.slice(-48) ?? [],
      ).catch(() => [])
      const interactionEvidence = await page.evaluate(() => ({
        domClicks: window.__dvrDesktopToggleAudit?.domClicks?.slice(-8) ?? [],
        // Capture-phase pointer target continuity distinguishes missing DOM
        // dispatch from a press/release retargeted outside a replaced button.
        pointerHistory: window.__dvrDesktopToggleAudit?.pointerHistory?.slice(-32) ?? [],
        alertEvents: window.__dvrDesktopToggleAudit?.alertHistory?.slice(-32) ?? [],
      })).catch(() => ({ unavailable: true }))
      const stability = await page.evaluate(() =>
        window.__dvrDesktopToggleAudit?.stabilitySummary() ?? null,
      ).catch(() => null)
      // A missing second model/selection event means that the OFF click was
      // not accepted by the Host. Two accepted events with the UI still ON
      // point to a client projection or later Host reset instead. Keep the
      // probe read-only and protect the original timeout as the root error.
      const hostSelections = await readHostModelSelections(authenticatedHostUrl)
        .catch((failure) => ({ unavailable: String(failure?.message ?? failure).slice(0, 200) }))
      const admissionTrace = await readHostModelAdmission(authenticatedHostUrl)
        .catch(() => [{ kind: 'admission-observer-unavailable' }])
      console.error(JSON.stringify({ scenario: 'Desktop exact Host model admission trace', direction, admissionTrace }))
      const clientDirectory = await readClientModelDirectory(page)
        .catch(() => ({ available: false, reason: 'browser-evaluate-failed' }))
      const clientTransitions = await page.evaluate(() => ({
        available: window.__dvrDesktopModelTrace?.available === true,
        changed: window.__dvrDesktopModelTrace?.directoryChanged?.() ?? null,
        history: window.__dvrDesktopModelTrace?.history?.slice(-64) ?? [],
      })).catch(() => ({ available: false, history: [] }))
      throw new Error(
        `Desktop Vision toggle did not settle (${direction}, expected=${expected}, observed=${JSON.stringify(observed)}, buttonHistory=${JSON.stringify(buttonHistory)}, interactionEvidence=${JSON.stringify(interactionEvidence)}, stability=${JSON.stringify(stability)}, hostSelections=${JSON.stringify(hostSelections)}, clientDirectory=${JSON.stringify(clientDirectory)}, clientTransitions=${JSON.stringify(clientTransitions)})`,
        { cause: error },
      )
    }
  }
  // Do not start an adversarial double-toggle during the Host's initial
  // model-catalog hydration. The initial state must be stably actionable too.
  // The guide has just committed settings and performed its own two clicks.
  // Separate the steady-state acceptance from the asynchronous Host remount;
  // never replay a click that the Host refused during that remount.
  await waitForSettledVisionState(initialPressed, 'initial ready baseline', 1000)
  const beforeToggleSelections = await readHostModelSelections(authenticatedHostUrl)
  console.log(JSON.stringify({ scenario: 'Desktop post-guide selection baseline', at: Date.now(), selections: beforeToggleSelections }))
  await page.evaluate(installDesktopModelSelectionTrace)
  const traceReady = await page.evaluate(() => window.__dvrDesktopModelTrace?.available === true)
  assert.equal(traceReady, true, 'Desktop selection transition trace was not attached to Host ModelDirectory')
  await page.evaluate(() => window.__dvrDesktopToggleAudit?.record('first click'))
  await toggle.click()
  await waitForSettledVisionState(toggledPressed, 'first transition')
  await page.evaluate(() => window.__dvrDesktopToggleAudit?.record('return click'))
  await toggle.click()
  await waitForSettledVisionState(initialPressed, 'return transition')
  const admissionTrace = await readHostModelAdmission(authenticatedHostUrl)
  assert.ok(admissionTrace.some(row => row.kind === 'models-end' && row.layer === 'host'
    && row.provider === 'desktop-e2e-vision' && row.hasModel === true),
    'positive control: observer captured actual Host twin catalog result')
  assert.ok(admissionTrace.some(row => row.kind === 'models-end' && row.layer === 'source-adapter'
    && row.provider === 'desktop-e2e' && row.hasModel === true),
    'positive control: observer captured actual source adapter catalog result')
  console.log(JSON.stringify({ scenario: 'Desktop model admission observation positive control', admissionTrace }))
  const domClickEvidence = await page.evaluate(() =>
    window.__dvrDesktopToggleAudit?.domClicks?.slice(-8) ?? [])
  assert.equal(domClickEvidence.length, 2,
    'Real Desktop positive control must receive exactly two Vision DOM clicks')
  // Positive control for the diagnostic itself: this real Desktop session
  // must have committed both opposite selections to the Host event log.
  // Otherwise the timeout-only forensic probe could silently report no events
  // even when the UI transitions, making a later failure uninterpretable.
  const selectionProbe = await readHostModelSelections(authenticatedHostUrl)
  const totalSelections = probe => probe.sessions.reduce((sum, session) => sum + session.count, 0)
  assert.equal(totalSelections(selectionProbe) - totalSelections(beforeToggleSelections), 2,
    'steady-state clicks must append exactly two NEW Host selections, excluding guide history')
  const expectedProviders = initialPressed === 'true'
    ? ['desktop-e2e', 'desktop-e2e-vision']
    : ['desktop-e2e-vision', 'desktop-e2e']
  const committedSession = selectionProbe.sessions.find((session) => {
    const latest = session.latest
    if (!Array.isArray(latest) || latest.length < 2) return false
    const lastTwo = latest.slice(-2)
    return lastTwo.every((event, index) =>
      event?.provider === expectedProviders[index] && event.model === 'desktop-text')
  })
  assert.ok(committedSession,
    `Desktop Host selection forensic probe missed the accepted two-way toggle: ${JSON.stringify(selectionProbe)}`)
  // alpha.2 exposes the raw state (pending/lastUsed) here, not the wire's
  // computed next. Positive-control our derived next against the settled mode.
  if (dshVersion === '0.2.1-alpha.2') {
    assert.equal(committedSession.projected?.next?.provider,
      initialPressed === 'true' ? 'desktop-e2e-vision' : 'desktop-e2e',
      `Host model-selection projection next disagrees with settled toggle: ${JSON.stringify(committedSession.projected)}`)
    assert.equal(committedSession.projected?.next?.model, 'desktop-text')
  }
  // Verify that the optional browser probe actually resolves a successful
  // authoritative directory; a fiber-shaped but wrong component is not proof.
  const clientDirectory = await readClientModelDirectory(page)
  assert.equal(clientDirectory.available, true,
    `Desktop browser directory probe unavailable: ${JSON.stringify(clientDirectory)}`)
  assert.equal(clientDirectory.current?.provider, initialPressed === 'true'
    ? 'desktop-e2e-vision' : 'desktop-e2e')
  assert.equal(clientDirectory.current?.model, 'desktop-text')
  // Positive-control the trace against the real two-way Desktop transition.
  const clientTransitions = await page.evaluate(() =>
    window.__dvrDesktopModelTrace?.history?.slice(-64) ?? [])
  assert.ok(expectedProviders.every((provider) => clientTransitions.some((row) =>
    row.current?.provider === provider && row.current.model === 'desktop-text')),
    `Desktop selection transition trace did not observe both models: ${JSON.stringify(clientTransitions)}`)

  reportPhase('two-way-toggle-passed')
  const accountMenu = page.getByRole('button', { name: /账号菜单|Account menu/i })
  await accountMenu.click()
  await page.getByRole('menuitem', { name: /设置|Settings/i }).click()
  await page.getByText('Vision Router', { exact: true }).last().click()
  await page.waitForTimeout(250)
  let settingsText = await page.locator('body').innerText()
  if (/远程设置未启用|Remote settings (?:are )?disabled/i.test(settingsText)) {
    throw new Error('official dsh-app://app entered the remote-settings permission gate')
  }

  const strategyCard = page.locator('[data-vr-settings-card="strategy"]')
  async function exposeDepthCap(card) {
    const header = card.locator('.vr-ia-plugin-card-header')
    if (await header.getAttribute('aria-expanded') !== 'true') await header.click()
    const expert = card.locator('[data-vr-strategy-expert]')
    if (await expert.count() && await expert.getAttribute('open') === null) await expert.locator('summary').click()
  }
  await exposeDepthCap(strategyCard)
  const depthToggle = strategyCard.locator('[data-vr-depth-cap-toggle="1"]')
  await depthToggle.waitFor({ state: 'visible', timeout: 5000 })
  const originalChecked = await depthToggle.isChecked()
  const proofStart = Date.now()
  settingsOwnerEvidence = { observations: [],
    ...(diagnoseMinimumMacTwin ? { nativeTwinLifecycle: twinTrace.rows } : {}) }
  const observe = (phase, facts) => {
    if (settingsOwnerEvidence.observations.length < 48) {
      settingsOwnerEvidence.observations.push({ phase, elapsedMs: Date.now() - proofStart, ...facts })
    }
  }
  const readOwner = (timeoutMs = 3000) => page.evaluate(async ({ path, timeoutMs }) => {
    const response = await fetch(path, {
      method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(timeoutMs),
    })
    const body = await response.json().catch(() => undefined)
    // Do not bring credentials, full settings or the raw error across the browser boundary.
    return { status: response.status, body: {
      ok: body?.ok === true,
      error: body?.error?.code === 'settings-unavailable' ? { code: 'settings-unavailable' } : undefined,
      value: { revision: body?.value?.revision, writable: body?.value?.writable === true,
        value: { visionDepthMaxCalls: body?.value?.value?.visionDepthMaxCalls } },
    } }
  }, { path: LOCAL_SETTINGS_PATH, timeoutMs })
  const readback = (phase, expectation, timeoutMs) =>
    waitForDepthCapOwner(readOwner, expectation, view => observe(phase, view), timeoutMs)
  const originalOwner = await readback('initial')
  assert.equal(originalChecked, originalOwner.cap > 0, 'Desktop cap must agree with the owner before editing')
  const save = page.locator('[data-vr-settings-ia] [data-vr-save-page="strategy"] .vr-ia-save')
  const saveCap = async (phase, before, expectedCap) => {
    // One real UI save. Poll only the authenticated Settings owner for
    // the intended cap on a strictly newer revision, not the provider list.
    // Do not rely on CDP surfacing custom-scheme POST bodies.
    assert.equal(await page.evaluate(strategySaveTransition, 'before'), true,
      'Desktop strategy save must start with a real dirty edit and an enabled save action')
    await save.click()
    // The document-wide revision is not a receipt for this click. Wait for
    // the card's actual accepted write/readback before the independent proof.
    await page.waitForFunction(strategySaveTransition, 'after', { timeout: 10_000 })
    observe(phase + '-card-settled', {})
    return readback(phase, { afterRevision: before.revision, previousCap: before.cap, cap: expectedCap }, 10_000)
  }
  await depthToggle.click()
  const expectedChecked = !originalChecked
  // Prove the floor Windows React draft is committed to the Settings form
  // before the sole trusted Save. A native owner revision is still required.
  if (process.platform === 'win32' && dshVersion === '0.2.1-rc.5') {
    await page.waitForFunction((expected) => {
      const root = document.querySelector('[data-vr-settings-ia="1"]')
      const strategy = root?.querySelector('[data-vr-settings-card="strategy"]')
      const toggle = strategy?.querySelector('[data-vr-depth-cap-toggle="1"]')
      const numeric = strategy?.querySelector('[data-vr-depth-cap-value="1"]')
      return root?.getAttribute('data-vr-dirty') === '1' &&
        toggle?.checked === expected && (expected ? numeric?.value === '4' : !numeric)
    }, expectedChecked, { timeout: 3000 })
    await save.locator('xpath=self::button[not(@disabled) and not(@aria-disabled="true")]')
      .waitFor({ state: 'visible', timeout: 3000 })
    observe('pre-save-draft-ready', { checked: expectedChecked, cap: expectedChecked ? 4 : 0 })
  }
  const savedOwner = await saveCap('save-committed', originalOwner, expectedChecked ? 4 : 0)
  // A successful ConfigEditor-owned commit must reject a write using the old revision.
  const staleOwnerWrite = await page.evaluate(async ({ path, expectedRevision, cap }) => {
    const response = await fetch(path, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000),
      body: JSON.stringify({ expectedRevision, ops: [{ op: 'set', path: ['visionDepthMaxCalls'], value: cap }] }),
    })
    const body = await response.json().catch(() => undefined)
    return { status: response.status, ok: body?.ok, code: body?.error?.code,
      expected: body?.error?.details?.expected, actual: body?.error?.details?.actual }
  }, { path: LOCAL_SETTINGS_PATH, expectedRevision: originalOwner.revision,
    cap: savedOwner.cap === 5 ? 6 : 5 })
  assert.deepEqual(staleOwnerWrite, {
    status: 409, ok: false, code: 'settings-conflict',
    expected: originalOwner.revision, actual: savedOwner.revision,
  })
  assertSameDepthCapCommit(depthCapOwnerView(await readOwner()), savedOwner)
  observe('stale-owner-write-rejected', staleOwnerWrite)
  await strategyCard.locator('.vr-ia-plugin-card-header').waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelector('[data-vr-settings-ia="1"]')?.getAttribute('data-vr-dirty') === '0')

  await page.getByRole('button', { name: /关闭|Close/i }).first().click()
  await accountMenu.click()
  await page.getByRole('menuitem', { name: /设置|Settings/i }).click()
  await page.getByText('Vision Router', { exact: true }).last().click()
  await page.waitForTimeout(250)
  settingsText = await page.locator('body').innerText()
  if (/远程设置未启用|Remote settings (?:are )?disabled/i.test(settingsText)) {
    throw new Error('Desktop Settings regressed to remote permission warning after reopen')
  }
  const reopenedCard = page.locator('[data-vr-settings-card="strategy"]')
  await exposeDepthCap(reopenedCard)
  const reopenedToggle = reopenedCard.locator('[data-vr-depth-cap-toggle="1"]')
  await reopenedToggle.waitFor({ state: 'visible', timeout: 5000 })
  if (await reopenedToggle.isChecked() !== expectedChecked) throw new Error('Desktop Settings save did not survive reopen')
  await readback('save-readback', savedOwner)

  // Restore the exact numeric cap, not just the checked state. Re-enabling an
  // originally enabled non-default cap pre-fills four in the UI.
  await reopenedToggle.click()
  if (originalChecked && originalOwner.cap !== 4) {
    await reopenedCard.locator('[data-vr-depth-cap-value="1"]').fill(String(originalOwner.cap))
  }
  const restoredOwner = await saveCap('restore-committed', savedOwner, originalOwner.cap)
  await page.waitForFunction(() => document.querySelector('[data-vr-settings-ia="1"]')?.getAttribute('data-vr-dirty') === '0')
  // Re-open once more to verify the restoration survived the same save path.
  await exposeDepthCap(reopenedCard)
  const restoredToggle = reopenedCard.locator('[data-vr-depth-cap-toggle="1"]')
  await restoredToggle.waitFor({ state: 'visible', timeout: 5000 })
  if (await restoredToggle.isChecked() !== originalChecked) throw new Error('Desktop Settings restore did not survive save readback')
  // Prove the written revision at the owner before checking the actual
  // registry. This does not wait for the twin to appear.
  await readback('before-registry', restoredOwner)
  // Check the actual Host registry and settings RPC, independently of UI
  // projection. A provider alias must not be registered just to expose a
  // settings namespace. Keep the source provider and actual wrapper routes.
  const providerDirectoryProof = await page.evaluate(async () => {
    const invoke = async (method, path = '/api/' + method, payload = { args: {} }) => {
      const rpcId = crypto.randomUUID()
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId, method, payload }),
      })
      const envelope = await response.json()
      if (!response.ok || envelope.type !== 'server-response' || envelope.rpcId !== rpcId || envelope.result?.ok !== true) {
        throw new Error('Host RPC failed: ' + path)
      }
      return envelope.result.value
    }
    // Native SettingsForms exposes volatile Host form fields, not every
    // ConfigEditor-owned plugin profile. DVR's authenticated owner channel
    // uses its actual settings facade; it must remain readable independently
    // of the LLM directory. Do not require a synthetic native form.
    const [directory, registry, settings, dvrSettings] = await Promise.all([
      invoke('llm/listConfigurableProviders'),
      invoke('llm/listProviders').then(providers => ({ providers, at: Date.now() })),
      invoke('settings/describe'), invoke('describe', '/vision-router-settings/describe', {}),
    ])
    return {
      declared: directory.map(row => row.provider),
      live: registry.providers.map(row => row.id),
      registryObservedAt: registry.at,
      namespaces: settings.namespaces.map(row => row.ns),
      sourceNamespace: directory.find(row => row.provider === 'desktop-e2e')?.settingsNs,
      dvrSettings: {
        enabled: dvrSettings?.enabled,
        writable: dvrSettings?.writable,
        reason: dvrSettings?.reason,
        revision: dvrSettings?.view?.revision,
        cap: dvrSettings?.view?.value?.visionDepthMaxCalls,
        depth: dvrSettings?.view?.value?.visionDepth,
      },
    }
  })
  settingsOwnerEvidence.registry = {
    sourceDeclared: providerDirectoryProof.declared.includes('desktop-e2e'),
    sourceLive: providerDirectoryProof.live.includes('desktop-e2e'),
    twinLive: providerDirectoryProof.live.includes('desktop-e2e-vision'),
    revision: Number.isSafeInteger(providerDirectoryProof.dvrSettings.revision) ? providerDirectoryProof.dvrSettings.revision : null,
    cap: Number.isSafeInteger(providerDirectoryProof.dvrSettings.cap) ? providerDirectoryProof.dvrSettings.cap : null,
  }
  const afterRegistry = depthCapOwnerView(await readOwner())
  observe('after-registry', afterRegistry)
  assertSameDepthCapCommit(afterRegistry, restoredOwner)
  assertSameDepthCapCommit(providerDirectoryProof.dvrSettings, restoredOwner)
  assert.ok(providerDirectoryProof.declared.includes('desktop-e2e'), 'source configuration must remain discoverable')
  assert.ok(!providerDirectoryProof.declared.includes('deepseek-vision'), 'obsolete DeepSeek settings alias must be absent')
  assert.ok(!providerDirectoryProof.declared.includes('vision-router'), 'obsolete plugin provider declaration must be absent')
  if (!providerDirectoryProof.live.includes('desktop-e2e-vision')) {
    providerDirectoryFailure = await probeDesktopTwinGap(authenticatedHostUrl, providerDirectoryProof)
      .catch(() => ({ unavailable: true }))
  }
  assert.ok(providerDirectoryProof.live.includes('desktop-e2e-vision'), 'real twin must remain registered')
  assert.ok(providerDirectoryProof.sourceNamespace && providerDirectoryProof.namespaces.includes(providerDirectoryProof.sourceNamespace), 'source provider native settings must remain exposed')
  assert.equal(providerDirectoryProof.dvrSettings.enabled, true, 'authenticated DVR settings must be readable')
  assert.equal(providerDirectoryProof.dvrSettings.writable, true, 'DVR settings must remain writable')
  assert.ok(Number.isSafeInteger(providerDirectoryProof.dvrSettings.revision) && providerDirectoryProof.dvrSettings.revision >= 0, 'DVR settings must retain revision authority')
  assert.ok(['fast', 'standard', 'deep', 'custom'].includes(providerDirectoryProof.dvrSettings.depth), 'DVR settings must expose actual product config')
  reportPhase('internal-provider-directory-retirement')
  if (process.env.DVR_SETTINGS_SCROLL_EVIDENCE_PATH) {
    const reopenForScroll=async () => {
      if (!await page.getByRole('dialog', { name: /^(Settings|设置)$/ }).isVisible()) {
        await accountMenu.click()
        await page.getByRole('menuitem', { name: /设置|Settings/i }).click()
      }
      await page.getByText('Vision Router', { exact: true }).last().click()
      await page.locator('[data-vr-settings-ia="1"]').waitFor({ state: 'visible' })
    }
    await captureSettingsScroll(page, process.env.DVR_SETTINGS_SCROLL_EVIDENCE_PATH, 'current-clean', reopenForScroll)
    await captureSettingsScroll(page, process.env.DVR_SETTINGS_SCROLL_EVIDENCE_PATH, 'current-dirty', reopenForScroll, async()=>{}, {dirty:true})
    // The same actual Host shell is also the navigation integration test.
    const root=page.locator('[data-vr-settings-ia="1"]')
    await root.locator('[data-vr-home-add-model]').click()
    await root.locator('[data-vr-home-add-dsh]').click()
    await root.locator('[data-vr-picker-host-models]').click()
    await root.waitFor({state:'hidden'})
    const modelsNav=page.getByRole('dialog',{name:/^(Settings|设置)$/}).locator('nav').getByRole('button',{name:/^(Models|模型)$/})
    await modelsNav.waitFor({state:'visible'})
    if(await modelsNav.getAttribute('aria-current')!=='true')throw new Error('Host Models navigation must select the actual Models section')
    const settingsDialog = page.getByRole('dialog', { name: /^(Settings|设置)$/ })
    await settingsDialog.getByText('Desktop E2E', { exact: true }).first().waitFor({ state: 'visible' })
    assert.equal(await settingsDialog.getByText(/^(DeepSeek(?: API)? \+ 自动识图|视觉路由（自动识图）)$/).count(), 0, 'no legacy DVR configuration row in native Models')
    await page.getByText('Vision Router',{exact:true}).last().click()
    await root.waitFor({state:'visible'})
    if(await root.getAttribute('data-vr-dirty')!=='0')throw new Error('Native Models navigation must not mutate DVR settings')
  }
  if (process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH) {
    await captureProductUxReview(page, process.env.DVR_PRODUCT_UX_SCREENSHOT_PATH, async () => {
      if (!await page.getByRole('dialog', { name: /^(Settings|设置)$/ }).isVisible()) {
        await accountMenu.click()
        await page.getByRole('menuitem', { name: /设置|Settings/i }).click()
      }
      await page.getByText('Vision Router', { exact: true }).last().click()
      await page.locator('[data-vr-settings-ia="1"]').waitFor({ state: 'visible' })
    })
  }
  // The wizard intentionally persisted deep inspection. Verify its durable
  // readback on this later mount, then explicitly select on-demand for the
  // pre-existing vision_describe / native OCR functional scenarios. This is
  // a real user settings transaction, not a test-only config mutation.
  const modeRoot = page.locator('[data-vr-settings-ia="1"]')
  const structuredMode = modeRoot.locator('[data-vr-vision-mode-choice="structured"]')
  await structuredMode.waitFor({state:'visible'})
  assert.equal(await structuredMode.isChecked(),true,'onboarding strategy must survive later settings mounts')
  const onDemandMode = modeRoot.locator('[data-vr-vision-mode-choice="on-demand"]')
  await onDemandMode.check()
  await modeRoot.locator('[data-vr-save-page="strategy"] .vr-ia-save').click()
  await page.waitForFunction(()=>document.querySelector('[data-vr-settings-ia="1"]')?.getAttribute('data-vr-dirty')==='0')
  assert.equal(await onDemandMode.isChecked(),true)
  reportPhase('onboarding-strategy-readback-and-tool-fixture-reset')
  // Read only bounded facts from the authenticated live Settings owner.
  // This detects provider configuration loss during the real settings roundtrip
  // without altering the user's selection or leaking full settings.
  settingsOwnerEvidence.beforeImage = await page.evaluate(async ({ path, expectedURL }) => {
    const response = await fetch(path, {
      method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(3000),
    })
    const body = await response.json().catch(() => undefined)
    const config = body?.value?.value
    return { status: response.status, ok: body?.ok === true,
      routing: config?.routing === true, tool: config?.tool === true,
      structuredBootstrap: config?.structuredVisionBootstrap === true,
      localOnlyVision: config?.localOnlyVision === true,
      expectedProvider: Array.isArray(config?.httpProviders) && config.httpProviders.some(row =>
        row?.name === 'desktop-e2e' && row?.baseURL === expectedURL && row?.model === 'desktop-vision'),
    }
  }, { path: LOCAL_SETTINGS_PATH, expectedURL: visionServer.url + '/v1' })
  if (exactNativeOcr) {
    exactNativeRecognition = await exactNativeOcrModule.exerciseExactDesktopOcr(page, exactNativeOcr)
    reportPhase('exact-native-ocr-gui-installed')
  }
  await page.getByRole('button', { name: /关闭|Close/i }).first().click()

  reportPhase('settings-roundtrip-passed')
  // A true product smoke ends at the rendered answer, not at an injected DOM node.
  // Reuse the exact live Session whose composer and Vision slot were exercised
  // above. Do not couple the smoke to a version-specific “new session” chrome.
  const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
  await composer.waitFor({ state: 'visible', timeout: 30_000 })
  const fileInput = page.locator('[data-composer-card] input[type="file"]').first()
  await fileInput.setInputFiles({
    name: 'desktop-e2e.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  })
  await page.locator('img[alt="desktop-e2e.png"]').waitFor({ state: 'visible', timeout: 30_000 })
  await composer.fill('Inspect the attached image with the vision tool, then answer with the observed result.')
  const functionalToggle = page.locator('[data-vision-router-mode-toggle="true"]')
  await functionalToggle.waitFor({ state: 'visible', timeout: 30_000 })
  if (await functionalToggle.getAttribute('aria-pressed') !== 'true') await functionalToggle.click()
  await page.waitForFunction(() => document.querySelector('[data-vision-router-mode-toggle="true"]')?.getAttribute('aria-pressed') === 'true')
  // The earlier two-way toggle probe precedes the functional Vision-ON
  // action above. Read the accepted Host selection AFTER Vision is ON, not
  // the now-obsolete pre-toggle text route. Correlate this live Session with
  // the accepted two-way toggle trace; never use the first arbitrary Session.
  const beforeDynamicImage = checkWholeTurnRouting
    ? await readHostModelSelections(authenticatedHostUrl) : undefined
  const originals = (beforeDynamicImage?.sessions ?? []).filter((session) =>
    session.projected?.next?.provider === 'desktop-e2e-vision'
    && session.projected?.next?.model === 'desktop-text'
    && session.latest?.some((event) => event.provider === 'desktop-e2e'
      && event.model === 'desktop-text'))
  if (checkWholeTurnRouting && originals.length !== 1) {
    throw new Error('RC1 pre-image Host selection must reflect settled Vision ON in one Session: '
      + JSON.stringify(beforeDynamicImage))
  }
  const originalModelSelection = originals[0]?.projected?.next
  // The primary action changes its accessible name when a running turn can be
  // queued or steered. Waiting for actionability also waits out attachment upload.
  const send = page.getByRole('button', {
    name: /^(?:Send message|Queue message|Steer message|发送消息|排队发送|插话发送)$/i,
  }).last()
  await send.waitFor({ state: 'visible', timeout: 30_000 })
  await send.click({ timeout: 30_000 })
  if (checkWholeTurnRouting) {
    // RC1 route authority must be decided before the step's tools/prompt.
    // The first image goes directly through DVR's chain adapter, and a later
    // text-only turn returns to the original text model. A fake Settings
    // mount cannot satisfy either real HTTP backend or rendered response.
    await page.getByRole('paragraph').filter({ hasText: /^DESKTOP_DYNAMIC_IMAGE_E2E_OK$/ })
      .last().waitFor({ state: 'visible', timeout: 30_000 })
    if (visionEvidence.requests < 1 || !visionEvidence.sawImage) {
      throw new Error('RC1 dynamic route did not deliver canonical image to the vision adapter: ' + JSON.stringify(visionEvidence))
    }
    const imageModels = await readHostModelSelections(authenticatedHostUrl)
    // The Host may route through the configured chain or directly to the
    // first vision-http adapter when chain registration is unavailable. Both
    // are real visual providers; the test proves the accepted route and image
    // bytes, not a hard-coded internal implementation detail.
    const visualSelection = imageModels.sessions
      .flatMap((session) => session.latest ?? [])
      .findLast((item) => (item?.provider === 'vision-http'
        && item.model === 'desktop-e2e/desktop-vision')
        || (item?.provider === 'vision-chain'
          && item.model === 'vision-http/desktop-e2e/desktop-vision'))
    if (!visualSelection || (visualSelection.provider === originalModelSelection.provider
        && visualSelection.model === originalModelSelection.model)) {
      throw new Error('RC1 image turn did not commit an independent visual adapter route: '
        + JSON.stringify({ originalModelSelection, imageModels }))
    }

    await composer.fill('TEXT_FOLLOWUP_AFTER_IMAGE')
    await send.waitFor({ state: 'visible', timeout: 30_000 })
    await send.click({ timeout: 30_000 })
    await page.getByRole('paragraph').filter({ hasText: /^DESKTOP_TEXT_REVERSE_E2E_OK$/ })
      .last().waitFor({ state: 'visible', timeout: 30_000 })
    if (textEvidence.requests < 1) {
      throw new Error('RC1 text followup never reached the original text adapter')
    }
    const textModels = await readHostModelSelections(authenticatedHostUrl)
    if (!textModels.sessions.some((session) => session.latest?.some((item) => item.provider === visualSelection.provider
        && item.model === visualSelection.model)
      && session.projected?.lastUsed?.provider === originalModelSelection.provider
      && session.projected?.lastUsed?.model === originalModelSelection.model)) {
      throw new Error('RC1 text followup did not restore its original Session route: '
        + JSON.stringify({originalModelSelection, textModels}))
    }
  } else {
    const rendered = page.getByRole('paragraph').filter({ hasText: /^(?:DESKTOP_VISION_E2E_OK|DESKTOP_E2E_TOOL_RESULT_FAILED)$/ }).last()
    await rendered.waitFor({ state: 'visible', timeout: 15_000 })
    assert.equal(await rendered.innerText(), 'DESKTOP_VISION_E2E_OK',
      'real Desktop vision tool result did not complete: ' + JSON.stringify(textEvidence))
    if (textEvidence.toolCalls < 1 || !textEvidence.attachmentId || !textEvidence.sawVisionResult) {
      throw new Error(`Desktop text model did not complete the real vision tool loop: ${JSON.stringify(textEvidence)}`)
    }
    if (visionEvidence.requests < 1 || !visionEvidence.sawImage) {
      throw new Error(`Desktop vision backend did not receive canonical image content: ${JSON.stringify(visionEvidence)}`)
    }
    assert.equal(visionEvidence.requests, visionEvidence.httpRequests + visionEvidence.nativeRequests)
    if (checkNativePolicy && dshVersion === readCurrentHostPin().version) {
      assert.equal(visionEvidence.nativeRequests, 1, 'the discovered native visual backend must answer exactly once')
      assert.equal(visionEvidence.httpRequests, 0, 'the healthy discovered native backend must not invoke HTTP fallback')
    } else if (!checkNativePolicy) {
      assert.ok(visionEvidence.httpRequests >= 1, 'HTTP fixture must receive actual image bytes')
      assert.equal(visionEvidence.nativeRequests, 0)
    }
  }

  reportPhase('vision-answer-rendered')
  if (exactNativeOcr) {
    const { OCR_PROMPT_MARKER, OCR_RENDERED_MARKER } = exactNativeOcrModule
    const sharpModule = createRequire(join(dvrRoot, 'package.json'))('sharp')
    const sharp = sharpModule.default ?? sharpModule
    const { decodeBmp } = await import('../quality/native-ocr-staged-acceptance.mjs')
    const { rgb, width, height } = decodeBmp(readFileSync(exactNativeOcr.bmp))
    const png = await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer()
    const beforeVisionRequests = visionEvidence.requests
    exactNativeToolPhase = true
    await fileInput.setInputFiles({ name: 'native-ocr-e2e.png', mimeType: 'image/png', buffer: png })
    await page.locator('img[alt="native-ocr-e2e.png"]').waitFor({ state: 'visible', timeout: 30000 })
    await composer.fill(OCR_PROMPT_MARKER + ': transcribe the attached image exactly using vision_ocr.')
    await send.click({ timeout: 30000 })
    try {
      await page.getByRole('paragraph')
        .filter({ hasText: new RegExp('^(?:' + OCR_RENDERED_MARKER + '|DESKTOP_NATIVE_OCR_E2E_FAILED)$') })
        .last().waitFor({ state: 'visible', timeout: 90000 })
      assert.ok(exactNativeToolResult, exactNativeToolError ?? 'actual native OCR result did not arrive')
      assert.equal(visionEvidence.requests - beforeVisionRequests, 0, 'native OCR unexpectedly called visual model')
      assert.equal(exactNativeToolCalls, 1)
      assert.equal(await page.getByRole('paragraph')
        .filter({ hasText: new RegExp('^' + OCR_RENDERED_MARKER + '$') }).last().isVisible(), true)
    } finally {
      exactNativeToolPhase = false
    }
    await accountMenu.click()
    await page.getByRole('menuitem', { name: /设置|Settings/i }).click()
    await page.getByText('Vision Router', { exact: true }).last().click()
    await exactNativeOcrModule.finishExactDesktopOcr(page, exactNativeOcr, exactNativeRecognition, {
      ...exactNativeToolResult,
      toolCalls: exactNativeToolCalls,
      visionRequestsDuringOcr: visionEvidence.requests - beforeVisionRequests,
      dshVersion,
    })
    await page.getByRole('button', { name: /关闭|Close/i }).first().click()
    reportPhase('exact-native-ocr-agent-and-gui-passed')
  }
  const sessionSourceProbe = await readHostSessionSources(authenticatedHostUrl)
  const v4Sessions = (sessionSourceProbe.sessions ?? []).filter((session) => session.version === 4)
  assert.ok(v4Sessions.length > 0, 'Desktop E2E must exercise at least one Session format v4 conversation')
  const dvrSources = v4Sessions.flatMap((session) => session.sources ?? [])
  // Tool-driven vision produces DVR-authored notices/tool evidence. In the
  // optional whole-turn route, the vision adapter handles the image directly
  // and does not need to author a synthetic DVR message. Both paths already
  // proved their real model requests above; require producer attribution only
  // when DVR actually authored a durable Session message.
  if (!checkWholeTurnRouting) {
    assert.ok(
      dvrSources.some((source) => source?.kind === 'plugin:dsh-vision-router'),
      `real tool-only Session v4 log must contain a producer-owned DVR source: ${JSON.stringify(sessionSourceProbe)}`,
    )
  }
  assert.equal(
    dvrSources.some((source) => source?.kind === 'plugin' && source?.plugin === 'dsh-vision-router'),
    false,
    `real Session v4 log must never persist DVR's legacy shared plugin source: ${JSON.stringify(sessionSourceProbe)}`,
  )
  const dvrMessages = v4Sessions.flatMap((session) => session.messages ?? [])
  if (!checkWholeTurnRouting) {
    assert.ok(
      dvrMessages.length > 0,
      `real tool-only Session v4 log must expose a DVR-authored durable message: ${JSON.stringify(sessionSourceProbe)}`,
    )
  }
  for (const message of dvrMessages) {
    assert.equal(
      message.source?.kind,
      'plugin:dsh-vision-router',
      `every DVR-authored Session v4 message must carry the producer-owned source: ${JSON.stringify(message)}`,
    )
    assert.equal(
      message.source?.plugin,
      undefined,
      `DVR-authored Session v4 messages must not retain the legacy plugin field: ${JSON.stringify(message)}`,
    )
  }

  reportPhase('session-source-verified')
  let nativePolicyToggle
  if (checkNativePolicy) {
    const nativeToggle = page.locator('[data-vision-router-mode-toggle="true"]')
    // Drive the official model picker and the actual DVR button, not a test
    // command or direct mutation of the model directory. The chat already
    // contains an image, so select a genuinely image-capable fixture model.
    const modelTrigger = page.getByRole('button', { name: /^(?:Select model|选择模型)/i }).last()
    await modelTrigger.click()
    await page.getByRole('menuitem', { name: /^(?:Model|模型)/i }).first().click()
    await page.locator('button[role="menuitemradio"]').filter({
      has: page.locator('[data-provider-id="desktop-native-e2e"][data-model-id="desktop-native"]'),
    }).click()
    reportPhase('native-model-selected')
    const waitNative = async (pressed) => {
      try {
        await page.waitForFunction((expected) => {
          const node = document.querySelector('[data-vision-router-mode-toggle="true"]')
          return node?.getAttribute('data-native-vision-state') === 'native'
            && node.getAttribute('aria-pressed') === expected
            && node.getAttribute('aria-busy') !== 'true' && !node.disabled
        }, pressed, { timeout: 30_000 })
        await waitForSettledVisionState(pressed, 'native policy ' + pressed)
      } catch (error) {
        const observed = await inspectToggleState()
        const selected = await readClientModelDirectory(page)
        const host = await readHostModelSelections(authenticatedHostUrl)
        throw Error('Native Desktop policy did not settle: expected=' + pressed +
          '; observed=' + JSON.stringify(observed) + '; directory=' + JSON.stringify(selected) +
          '; host=' + JSON.stringify(host), { cause: error })
      }
    }
    const readNativeSelection = async () => {
      const snapshot = await readHostModelSelections(authenticatedHostUrl)
      const matching = snapshot.sessions.filter(session =>
        session.projected?.next?.provider === 'desktop-native-e2e'
        && session.projected?.next?.model === 'desktop-native')
      assert.equal(matching.length, 1, 'expected exactly one native fixture Session')
      return matching[0]
    }
    await waitNative('false')
    const before = await readNativeSelection()
    assert.equal(before.latest.at(-1)?.model, 'desktop-native')
    const requestsBefore = textEvidence.requests
    const nativeClicksBefore = await page.evaluate(() => window.__dvrDesktopToggleAudit?.domClicks?.length ?? 0)
    await nativeToggle.click()
    await waitNative('true')
    const enabled = await readNativeSelection()
    assert.deepEqual(enabled, before, 'native ON may not append a model/selection event')
    await nativeToggle.click()
    await waitNative('false')
    const disabled = await readNativeSelection()
    assert.deepEqual(disabled, before, 'native OFF may not append a model/selection event')
    const nativeDirectory = await readClientModelDirectory(page)
    assert.equal(nativeDirectory.current?.provider, 'desktop-native-e2e')
    assert.equal(nativeDirectory.current?.model, 'desktop-native')
    assert.equal(textEvidence.requests, requestsBefore, 'policy changes must not call the LLM')
    const nativeClicksAfter = await page.evaluate(() => window.__dvrDesktopToggleAudit?.domClicks?.length ?? 0)
    assert.equal(nativeClicksAfter - nativeClicksBefore, 2, 'native positive control has exactly two actual DOM clicks')
    nativePolicyToggle = { actualDesktopClicks: nativeClicksAfter - nativeClicksBefore, modelIdentityUnchanged: true,
      selectionEventsAdded: 0, modelRequestsAdded: 0, restored: true }
    reportPhase('native-policy-toggle-verified')
  }
  let phaseEPicker
  let phaseEReplay
  if (checkPhaseE) {
    const hostRows = await readHostModelSelections(authenticatedHostUrl)
    const selected = (row,provider,model) => row.projected?.next?.provider===provider
      && row.projected?.next?.model===model
    const starting = hostRows.sessions.filter(row=>selected(row,'desktop-native-e2e','desktop-native'))
    assert.equal(starting.length,1,'initial real native positive control is unambiguous')
    const initial=starting[0]
    const readPhaseECatalog=async hostUrl=>{
      const target = new URL(hostUrl)
      const cookie = await exchangeHostCookie(hostUrl)
      target.pathname = '/dvr-e2e-phase-e-catalog'
      target.search = ''
      const response = await fetchHostProbe(target,{headers:{cookie},redirect:'manual'})
      assert.ok(response.ok,'synthetic Phase E catalog probe did not complete')
      return response.json()
    }
    const baseline=await readPhaseECatalog(authenticatedHostUrl)
    const {rows:catalog}=baseline
    assert.equal(baseline.unknownStreamAttempts,0,'inert custom route must not be called during setup')
    assert.ok(baseline.policyWrites>=2,'positive control: observe the earlier real native ON/OFF policy writes')
    const exact=(provider,model)=>catalog.find(row=>row.provider===provider&&row.model===model)
    assert.deepEqual(exact(MIXED.provider,MIXED.native)?.modalities,['text','image'])
    assert.deepEqual(exact(MIXED.provider,MIXED.text)?.modalities,['text'])
    const dispatchBefore = textEvidence.requests + visionEvidence.requests
    const selectedRows=[]
    const mixedTwinProvider=MIXED.provider+'-vision'
    const phaseEVisionToggle='[data-vision-router-mode-toggle="true"]'
    const visiblePhaseEModelRow=(provider,model)=>page.locator('button[role="menuitemradio"]').filter({
      has:page.locator('[data-provider-id="' + provider + '"][data-model-id="' + model + '"]'),
    })
    const selectPhaseEVisibleModel=async(provider,model)=>{
      const trigger=page.getByRole('button',{name:/^(?:Select model|选择模型)/i}).last()
      await trigger.click()
      await page.getByRole('menuitem',{name:/^(?:Model|模型)/i}).first().click()
      const row=visiblePhaseEModelRow(provider,model)
      await row.waitFor({state:'visible',timeout:30_000})
      if(provider===MIXED.provider&&model===MIXED.text){
        // The stock picker projects the generated twin back onto its real text
        // source. Do not bypass that intentional UI contract with an internal
        // provider ID: switch through the actual public composer affordance.
        assert.equal(await visiblePhaseEModelRow(mixedTwinProvider,model).count(),0,
          'the annotated twin must not leak a duplicate public picker item')
      }
      await row.click({timeout:30_000})
    }
    const waitPhaseECommitted=async(hostUrl, previous, expected)=>{
      const deadline=Date.now()+30_000
      do{
        const snapshot=await readHostModelSelections(hostUrl)
        const row=snapshot.sessions.find(candidate=>candidate.sessionTag===previous.sessionTag &&
          candidate.count>previous.count&&selected(candidate,expected.provider,expected.model))
        const toggleState=await inspectToggleState()
        if(row && toggleState.nativeState===expected.state &&
          (expected.pressed===undefined||toggleState.pressed===expected.pressed) &&
          (expected.ariaDisabled===undefined||toggleState.ariaDisabled===expected.ariaDisabled) &&
          toggleState.busy==='false')return {row,toggleState}
        await new Promise(accept=>setTimeout(accept,250))
      }while(Date.now()<deadline)
      assert.fail('Phase E did not freshly commit '+expected.provider+'/'+expected.model+
        ' in the same Host Session and settle as '+expected.state)
    }
    const textSelection={provider:MIXED.provider,model:MIXED.text,state:'text-only',pressed:'false',ariaDisabled:'false',action:'picker'}
    const twinSelection={provider:mixedTwinProvider,model:MIXED.text,state:'dvr-wrapper',pressed:'true',ariaDisabled:'false',action:'vision-toggle'}
    const nativeSelection={provider:MIXED.provider,model:MIXED.native,state:'native',action:'picker'}
    const unknownSelection={provider:UNKNOWN.provider,model:UNKNOWN.model,state:'metadata-unavailable',pressed:'false',ariaDisabled:'true',action:'picker'}
    const drivePhaseESelection=async(hostUrl,previous,expected)=>{
      if(expected.action==='vision-toggle')await page.locator(phaseEVisionToggle).click({timeout:30_000})
      else await selectPhaseEVisibleModel(expected.provider,expected.model)
      return waitPhaseECommitted(hostUrl,previous,expected)
    }
    let unknownMutationRejected=false
    let previousSelection=initial
    for(const expected of [nativeSelection,textSelection,twinSelection,unknownSelection,nativeSelection]){
      const {provider,model,action}=expected
      const {row,toggleState}=await drivePhaseESelection(authenticatedHostUrl,previousSelection,expected)
      previousSelection=row
      if(provider===UNKNOWN.provider){
        assert.equal(toggleState.ariaDisabled,'true','unavailable controls remain focusable but cannot grant')
        const sidebar=page.locator('[role="treeitem"][aria-selected="true"][data-row-key^="session:"]')
        assert.equal(await sidebar.count(),1)
        const agentId=(await sidebar.getAttribute('data-row-key'))?.slice('session:'.length)
        assert.match(agentId??'',/^[0-9A-Za-z_-]{1,100}$/)
        assert.equal(createHash('sha256').update(phaseEConfig.salt+':'+agentId).digest('hex'),initial.sessionTag)
        const before=await readPhaseECatalog(authenticatedHostUrl)
        const target=new URL(authenticatedHostUrl)
        const method='dvrNativeVision/set', rpcId='phase-e-'+randomUUID()
        target.pathname='/api/'+method;target.search=''
        const cookie=await exchangeHostCookie(authenticatedHostUrl)
        const response=await fetchHostProbe(target,{method:'POST',headers:{'content-type':'application/json',cookie},
          body:JSON.stringify({type:'client-request',rpcId,method,payload:{args:{agentId,request:{enabled:true,selection:{provider,model}}}}})})
        const message=await response.json()
        assert.ok(response.ok&&message.type==='server-response'&&message.rpcId===rpcId&&message.result?.ok===true,
          'one-shot invocation must reach the actual policy owner, not fail in transport')
        assert.equal(message.result?.value?.kind,'error')
        assert.match(message.result?.value?.text??'',/Cannot validate the current native model/i)
        const after=await readPhaseECatalog(authenticatedHostUrl)
        assert.equal(after.policyWrites,before.policyWrites,'unsupported metadata caused a durable policy write')
        assert.equal(after.unknownStreamAttempts,0)
        unknownMutationRejected=true
      }
      selectedRows.push({provider,model,action,sessionTag:row.sessionTag,count:row.count,
        modalities:exact(provider,model)?.modalities,nativeState:toggleState.nativeState,pressed:toggleState.pressed,
        ariaDisabled:toggleState.ariaDisabled})
    }
    assert.equal(textEvidence.requests + visionEvidence.requests,dispatchBefore,'picker may not launch external fixture inference')
    assert.equal((await readPhaseECatalog(authenticatedHostUrl)).unknownStreamAttempts,0)
    assert.equal(unknownMutationRejected,true)
    phaseEPicker={...assertMixedPhaseESelections(selectedRows,initial),unknownGrantRejected:true,unknownPolicyWrites:0,unknownStreamAttempts:0}
    reportPhase('phase-e-same-session-mixed-and-unknown-picker')
    if(checkPhaseEReplay){
      const sessionTag=initial.sessionTag
      const sendPrompt=async (targetPage, phrase, phase, png)=>{
        const input=targetPage.locator('[data-composer-input][contenteditable="true"]').first()
        await input.waitFor({state:'visible',timeout:30_000})
        if(png) {
          const upload=targetPage.locator('[data-composer-card] input[type="file"]').first()
          await upload.setInputFiles({name:'phase-e-synthetic.png',mimeType:'image/png',buffer:png})
          await targetPage.locator('img[alt="phase-e-synthetic.png"]').waitFor({state:'visible',timeout:30_000})
        }
        await input.fill(phrase)
        const button=targetPage.getByRole('button',{name:/^(?:Send message|发送消息)$/i}).last()
        phaseEWire.stage=phase
        await button.click({timeout:30_000})
        await targetPage.getByRole('paragraph').filter({hasText:new RegExp('^PHASE_E_DONE_'+phase.toUpperCase()+'$')})
          .last().waitFor({state:'visible',timeout:45_000})
        await targetPage.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(
          node=>/^(?:Stop generating|停止生成)$/i.test(node.getAttribute('aria-label')??'')&&!node.disabled
        ),{},{timeout:30_000})
        assert.equal(phaseEWire.error,null,'Phase E replay transport must complete correctly')
      }
      const selectedRow=page.locator('[role="treeitem"][aria-selected="true"][data-row-key^="session:"]')
      assert.equal(await selectedRow.count(),1,'exact active synthetic Desktop sidebar row required')
      const rowKey=await selectedRow.getAttribute('data-row-key')
      const rawSessionId=rowKey?.slice('session:'.length)
      assert.match(rawSessionId??'',/^[0-9A-Za-z_-]{1,100}$/)
      assert.equal(createHash('sha256').update(phaseEConfig.salt+':'+rawSessionId).digest('hex'),sessionTag,
        'the sidebar row must come from the same independently witnessed Host Session')
      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')
      await sendPrompt(page,PHASE_E_IMAGE,'seed',png)
      assert.equal(phaseEWire.ordinaryInvocations,1)
      const seedBody=phaseEWire.seed
      const sourceImage=seedBody?.messages?.find(row=>row.role==='user'&&JSON.stringify(row.content).includes(PHASE_E_IMAGE))
        ?.content?.find(block=>block.type==='image_url')?.image_url?.url
      assert.match(sourceImage??'',/^data:image\/png;base64,/,'seed must contain the actual original admitted PNG')
      // Snapshot the wire's canonical image, not a guess at original file bytes:
      // Host can legitimately normalize the initial upload before the first request.
      const expectedPng=Buffer.from(sourceImage.slice(sourceImage.indexOf(',')+1),'base64')
      assert.ok(expectedPng.length>0)
      const bootA=await readHostModelSelections(authenticatedHostUrl)
      assert.ok(Number.isSafeInteger(bootA.hostProcessId))
      const seedSession=bootA.sessions.find(row=>row.sessionTag===sessionTag)
      assert.equal(seedSession?.lastTerminalKind,'completed')
      assert.match(seedSession?.imageHandleDigest??'',/^[a-f0-9]{64}$/)
      assert.ok(Number.isSafeInteger(seedSession?.completedTurns)&&seedSession.completedTurns>0)
      const firstProcess=child
      const firstPid=firstProcess.pid
      await browser.close()
      await stopProcess(firstProcess)
      const exitedAt=Date.now()+10_000
      while(firstProcess.exitCode===null&&firstProcess.signalCode===null&&Date.now()<exitedAt)
        await new Promise(accept=>setTimeout(accept,100))
      assert.ok(firstProcess.exitCode!==null||firstProcess.signalCode!==null,'first Electron never exited')
      phaseEWire.stage=null
      // Reuse only this exact disposable profile; obtain new loopback credentials
      // directly from the new Host process and never expose them in diagnostics.
      child=spawn(executable,args,{cwd:join(dshRoot,'apps/desktop'),env:environment,stdio:['ignore','pipe','pipe']})
      assert.ok(child.pid && child.pid!==firstPid,'expected a second Electron process')
      const coldUrl=new Promise((accept,reject)=>{
        let buffer=''
        const receipt=(chunk)=>{
          buffer=(buffer+String(chunk)).slice(-16384)
          const found=/dsh web:\s*(https?:\/\/[^\s]+)/i.exec(buffer)
          if(found)accept(found[1])
        }
        child.stdout.on('data',receipt);child.stderr.on('data',receipt)
        child.once('exit',()=>reject(new Error('cold Desktop exited before its Host URL')))
        child.once('error',reject)
      })
      void coldUrl.catch(()=>{})
      browser=await waitForCdp(rendererPort)
      page=await waitForAppPage(browser)
      page.on('pageerror',error=>rendererErrors.push(String(error?.stack||error)))
      await page.evaluate(async()=>await window.dshDesktopBoot.ready())
      const coldHost=await Promise.race([coldUrl,new Promise((_,reject)=>setTimeout(()=>reject(new Error('cold Host URL was not reported')),30_000))])
      const currentRow=page.locator('[data-row-key="'+rowKey+'"]')
      if(!await currentRow.isVisible()){
        const sidebar=page.locator('[data-sidebar-opener]').first()
        if(await sidebar.isVisible())await sidebar.click()
      }
      await currentRow.click({timeout:30_000})
      await page.getByRole('paragraph').filter({hasText:/^PHASE_E_DONE_SEED$/}).last().waitFor({state:'visible',timeout:30_000})
      const selectedCold=async(provider,model)=>{
        const until=Date.now()+30_000
        do{
          const state=await readHostModelSelections(coldHost)
          assert.ok(Number.isSafeInteger(state.hostProcessId)&&state.hostProcessId!==bootA.hostProcessId,'requires a distinct Host process')
          const exactRow=state.sessions.find(row=>row.sessionTag===sessionTag&&selected(row,provider,model))
          if(exactRow)return exactRow
          await new Promise(accept=>setTimeout(accept,250))
        }while(Date.now()<until)
        assert.fail('cold renderer did not reopen the original Host Session and route')
      }
      const restored=await selectedCold(MIXED.provider,MIXED.native)
      assert.equal(restored.imageHandleDigest,seedSession.imageHandleDigest)
      assert.equal(restored.completedTurns,seedSession.completedTurns,'opening a cold Session must not infer or fabricate replay')
      await sendPrompt(page,PHASE_E_NATIVE_AFTER,'native')
      const afterNative=await selectedCold(MIXED.provider,MIXED.native)
      assert.equal(afterNative.lastTerminalKind,'completed')
      assert.equal(afterNative.completedTurns,seedSession.completedTurns+1)
      const {row:coldText}=await drivePhaseESelection(coldHost,afterNative,textSelection)
      await drivePhaseESelection(coldHost,coldText,twinSelection)
      await sendPrompt(page,PHASE_E_TWIN_AFTER,'twin')
      const afterTwin=await selectedCold(MIXED.provider+'-vision',MIXED.text)
      assert.equal(afterTwin.lastTerminalKind,'completed')
      assert.equal(afterTwin.completedTurns,seedSession.completedTurns+2)
      assert.equal(afterTwin.imageHandleDigest,seedSession.imageHandleDigest)
      // The OpenAI-compatible fixture body has no Session identity contract.
      // Do not graft an identity onto captured wire: the separately obtained
      // sidebar + live Host snapshots prove the same saved Session and reopen.
      phaseEReplay={
        wire:assertMixedPhaseEWire({seed:seedBody,native:phaseEWire.native,
          twin:phaseEWire.twin,expectedPng,expectedImageHandleDigest:seedSession.imageHandleDigest,userMarker:PHASE_E_IMAGE,
          toolId:PHASE_E_TOOL_ID,toolMarker:PHASE_E_TOOL_MARKER}),
        hostAndRenderer:{distinctElectronAndHost:true,sameSavedSession:true,secondUpload:false},
      }
      reportPhase('phase-e-cold-native-image-and-ordinary-tool-replay')
    }
  }
  await assertDesktopHtmlRendering('after vision turn')
  if (rendererErrors.length > 0) throw new Error(`Desktop renderer errors:\n${rendererErrors.join('\n---\n')}`)
  const result = {
    ok: true,
    dsh: dshVersion,
    platform: process.platform,
    arch: process.arch,
    electronNode,
    structuredMarkers: markers.length,
    toggle: { initial: initialPressed, exercised: true, restored: true },
    ...(nativePolicyToggle ? { nativePolicyToggle } : {}),
    ...(phaseEPicker ? {phaseEPicker} : {}),
    ...(phaseEReplay ? {phaseEReplay} : {}),
    onboarding: { settingsPath: true },
    settings: { remoteWarning: false, saved: expectedChecked, reloadReadback: expectedChecked, restored: originalChecked },
    settingsOwnerEvidence,
    functionalVisionTurn: {
      mode: checkWholeTurnRouting ? 'whole-turn' : 'tool-only',
      textEvidence, visionEvidence,
      rendered: checkWholeTurnRouting ? 'DESKTOP_DYNAMIC_IMAGE_E2E_OK + DESKTOP_TEXT_REVERSE_E2E_OK' : 'DESKTOP_VISION_E2E_OK',
      durableDvrMessages: dvrMessages.length,
    },
  }
  reportPhase('all-assertions-passed')
  console.log(JSON.stringify(result))
  if (diagnosticPath) {
    const fileResult = {
      ok: true,
      dsh: dshVersion,
      platform: process.platform,
      arch: process.arch,
      structuredMarkers: markers.length,
      toggle: result.toggle,
      ...(nativePolicyToggle ? { nativePolicyToggle } : {}),
      ...(phaseEPicker ? {phaseEPicker} : {}),
      ...(phaseEReplay ? {phaseEReplay} : {}),
      settings: result.settings,
      settingsOwnerEvidence,
      functionalVisionTurn: { ...fileSafeTurnEvidence(textEvidence, visionEvidence), rendered: 'DESKTOP_VISION_E2E_OK' },
    }
    writeFileSync(diagnosticPath, `${JSON.stringify(fileResult, undefined, 2)}\n`)
  }
} catch (error) {
  if (page && screenshotPath) {
    try { await page.screenshot({ path: screenshotPath, fullPage: true }) } catch {}
  }
  const failureState = page ? await page.evaluate(() => ({
    bodyText: (document.body?.innerText || '').slice(-12000),
    composer: document.querySelector('[data-composer-card]')?.textContent || '',
    composerButtons: [...document.querySelectorAll('[data-composer-card] button')].map((button) => ({
      label: button.getAttribute('aria-label') || '', disabled: Boolean(button.disabled), hidden: Boolean(button.hidden),
    })),
    url: location.href,
  })).catch(() => undefined) : undefined
  const failure = {
    ok: false,
    error: String(error?.stack || error),
    rendererErrors,
    textEvidence,
    visionEvidence,
    coreProbe: lastCoreProbe,
    runtimePackageEvidence,
    settingsOwnerEvidence,
    providerDirectoryFailure,
    failureState,
  }
  console.error(JSON.stringify(failure, undefined, 2))
  if (diagnosticPath) {
    const fileFailure = {
      ok: false,
      failureKind: lastCoreProbe !== undefined
        && (lastCoreProbe?.services?.workspaceController?.active !== true
          || lastCoreProbe?.services?.sessionController?.active !== true)
        ? 'host-control-plane-unavailable'
        : 'desktop-e2e-failed',
      rendererErrorCount: rendererErrors.length,
      functionalVisionTurn: fileSafeTurnEvidence(textEvidence, visionEvidence),
      coreProbe: fileSafeCoreProbe(lastCoreProbe),
      runtimePackageEvidence: fileSafeRuntimePackageEvidence(runtimePackageEvidence),
      settingsOwnerEvidence,
      providerDirectoryFailure,
      failureState: fileSafeFailureState(failureState),
    }
    try { writeFileSync(diagnosticPath, `${JSON.stringify(fileFailure, undefined, 2)}\n`) } catch {}
  }
  throw error
} finally {
  try { await browser?.close() } catch {}
  await stopProcess(child)
  await closeServer(textServer?.server)
  await closeServer(visionServer?.server)
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try { rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); break }
    catch { await new Promise((accept) => setTimeout(accept, 250)) }
  }
}
