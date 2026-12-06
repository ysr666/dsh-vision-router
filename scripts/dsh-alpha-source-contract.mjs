import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dvrRoot = path.resolve(here, '..')
const dshRoot = path.resolve(process.env.DSH_SOURCE_ROOT || '')
if (!process.env.DSH_SOURCE_ROOT) throw new Error('DSH_SOURCE_ROOT is required')

const expectedVersion = String(process.env.DSH_EXPECTED_VERSION || '').trim()
const expectedCommit = String(process.env.DSH_EXPECTED_COMMIT || '').trim()
if (!expectedVersion) throw new Error('DSH_EXPECTED_VERSION is required')
if (!expectedCommit) throw new Error('DSH_EXPECTED_COMMIT is required')

const MiB = 1024 * 1024
const DVR_POLICY = Object.freeze({
  maxImageBytes: 20 * MiB,
  maxImagePixels: 100_000_000,
  maxImageDimension: 10_000,
  normalizedImageMaxBytes: 20 * MiB,
  normalizedImageMaxPixels: 100_000_000,
  normalizedImageMaxDimension: 10_000,
})

const importSource = (relative) => import(pathToFileURL(path.join(dshRoot, relative)).href)
const [attachmentLocal, compat, adapterCompat, v4Admission, sourceCompat] = await Promise.all([
  importSource('packages/attachment/attachment-local/src/index.ts'),
  import(pathToFileURL(path.join(dvrRoot, 'lib/dsh-contract-compat.js')).href),
  import(pathToFileURL(path.join(dvrRoot, 'lib/adapter-update-coalescer.js')).href),
  existsSync(path.join(dshRoot, 'packages/session/session-format-v3-to-v4/src/codec.ts'))
    ? importSource('packages/session/session-format-v3-to-v4/src/codec.ts')
    : Promise.resolve(undefined),
  import(pathToFileURL(path.join(dvrRoot, 'lib/session-message-source-compat.js')).href),
])

const actualCommit = execFileSync('git', ['-C', dshRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
assert.match(expectedCommit, /^[0-9a-f]{40}$/, 'DSH_EXPECTED_COMMIT must be a full Git commit SHA')
assert.equal(actualCommit, expectedCommit, `expected DSH source commit ${expectedCommit}`)

const rootManifest = JSON.parse(await readFile(path.join(dshRoot, 'package.json'), 'utf8'))
assert.equal(rootManifest.version, expectedVersion, `expected DSH ${expectedVersion}`)
// Runtime qualification follows the exact upstream manifest, not the Node
// version of DVR's own support floor or an earlier alpha.
const semver = createRequire(path.join(dvrRoot, 'package.json'))('semver')
assert.ok(typeof rootManifest.engines?.node === 'string', 'Host must declare its Node runtime contract')
assert.ok(semver.satisfies(process.versions.node, rootManifest.engines.node),
  `Host ${expectedVersion} requires Node ${rootManifest.engines.node}; actual ${process.version}`)
const expectedPnpm = String(process.env.DSH_EXPECTED_PNPM || '11.7.0').trim()
assert.match(expectedPnpm, /^\d+\.\d+\.\d+$/, 'DSH_EXPECTED_PNPM must be an exact semver release')
assert.equal(rootManifest.packageManager, `pnpm@${expectedPnpm}`)

// 1. The exact canary Host schema must retain every bundle field. This also
// protects the field names from drifting under us in a later source canary.
const resolved = attachmentLocal.LocalAttachmentStore.Config(DVR_POLICY)
for (const [key, value] of Object.entries(DVR_POLICY)) {
  assert.equal(resolved[key], value, `canary Host did not retain ${key}`)
}

// 2. Reproduce a real stale pre-alpha profile row. Because Cordis patch rows
// replace a whole config object, omitted alpha fields materialize as Host
// defaults instead of inheriting the newer bundle row.
const staleResolved = attachmentLocal.LocalAttachmentStore.Config({
  maxImageBytes: DVR_POLICY.maxImageBytes,
  maxImagePixels: DVR_POLICY.maxImagePixels,
})
assert.equal(staleResolved.maxImageDimension, attachmentLocal.DEFAULT_MAX_IMAGE_DIMENSION)
assert.equal(staleResolved.normalizedImageMaxPixels, attachmentLocal.DEFAULT_NORMALIZED_IMAGE_MAX_PIXELS)
assert.equal(staleResolved.normalizedImageMaxDimension, attachmentLocal.DEFAULT_NORMALIZED_IMAGE_MAX_DIMENSION)
assert.equal(staleResolved.normalizedImageMaxBytes, attachmentLocal.DEFAULT_NORMALIZED_IMAGE_MAX_BYTES)

const staleNormalization = Object.freeze({
  maxPixels: staleResolved.normalizedImageMaxPixels,
  maxDimension: staleResolved.normalizedImageMaxDimension,
  maxBytes: staleResolved.normalizedImageMaxBytes,
})
const staleStore = Object.create(attachmentLocal.LocalAttachmentStore.prototype)
staleStore.imageLimits = Object.freeze({
  maxImageBytes: staleResolved.maxImageBytes,
  maxImagesPerMessage: staleResolved.maxImagesPerMessage,
  maxMessageImageBytes: staleResolved.maxMessageImageBytes,
  maxImagePixels: staleResolved.maxImagePixels,
  maxImageDimension: staleResolved.maxImageDimension,
  mediaTypes: Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
})
staleStore.normalizationPolicy = staleNormalization

const migrated = compat.ensureVisionAttachmentAdmissionPolicy({
  get(name) { return name === 'attachments' ? staleStore : undefined },
})
assert.equal(migrated.changed, true)
assert.equal(migrated.reason, 'legacy-alpha-policy-repaired')
assert.equal(staleStore.imageLimits.maxImageDimension, DVR_POLICY.maxImageDimension)
assert.deepEqual(staleStore.normalizationPolicy, {
  maxPixels: DVR_POLICY.normalizedImageMaxPixels,
  maxDimension: DVR_POLICY.normalizedImageMaxDimension,
  maxBytes: DVR_POLICY.normalizedImageMaxBytes,
})

// 3. Exercise the canary's actual normalization pipeline, not a hand-written
// size comparison. A clean 4096x2048 image exceeds the stale 4.2MP policy;
// the stale policy must shrink it, while the migrated DVR policy must retain
// its canonical pixel dimensions and byte-identical clean source.
const alphaRequire = createRequire(path.join(dshRoot, 'package.json'))
const sharpModule = alphaRequire('sharp')
const sharp = sharpModule.default ?? sharpModule
const source = new Uint8Array(await sharp({
  create: {
    width: 4096,
    height: 2048,
    channels: 4,
    background: { r: 17, g: 31, b: 47, alpha: 1 },
  },
}).png().toBuffer())

const stalePrepared = await attachmentLocal.prepareImageFile(
  { data: source, mediaType: 'image/png', name: 'alpha-contract.png' },
  staleStore.imageLimits,
  staleNormalization,
)
assert.ok(stalePrepared.ref.width < 4096 || stalePrepared.ref.height < 2048)
assert.deepEqual(stalePrepared.ref.originalDimensions, { width: 4096, height: 2048 })

const migratedPrepared = await attachmentLocal.prepareImageFile(
  { data: source, mediaType: 'image/png', name: 'alpha-contract.png' },
  staleStore.imageLimits,
  staleStore.normalizationPolicy,
)
assert.equal(migratedPrepared.ref.width, 4096)
assert.equal(migratedPrepared.ref.height, 2048)
assert.equal(migratedPrepared.ref.originalDimensions, undefined)
assert.equal(Buffer.compare(Buffer.from(migratedPrepared.data), Buffer.from(source)), 0)

// 4. The exact canary LLM runtime calls adapter.imageRequestPricing()
// synchronously without optional-chaining the method itself. Reproduce that
// call shape through DVR's private registration boundary so every duck-typed
// adapter receives LlmAdapter's `undefined` default before registration.
const [llmSource, cordisReflectSource, cordisFiberSource, webServerSource] = await Promise.all([
  readFile(path.join(dshRoot, 'packages/llm/llm/src/index.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'vendor/cordis/src/reflect.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'vendor/cordis/src/fiber.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'packages/host/webserver/src/index.ts'), 'utf8'),
])

// Host ownership ledger: pin the three cross-cutting contracts DVR relies on
// across every exact source generation in this workflow.
assert.match(cordisReflectSource, /Read a service from the store without the inject requirement/)
assert.match(
  cordisFiberSource,
  /effect\(execute: \(\) => SyncEffect, label\?: string\): Disposable<Promise<void>>/,
  'Cordis effect() must remain a required plugin-fiber lifecycle primitive',
)
const adapterRegisterAt = llmSource.indexOf('registerAdapter(providers: string[], adapter: LlmAdapter)')
assert.ok(adapterRegisterAt >= 0, 'Host LLM must expose registerAdapter()')
const adapterRegisterEnd = llmSource.indexOf('\n  /**', adapterRegisterAt + 1)
const adapterRegisterBlock = llmSource.slice(adapterRegisterAt, adapterRegisterEnd)
assert.match(adapterRegisterBlock, /this\.ctx\.effect/, 'LLM adapter registration must remain self-fiber-owned')
const directoryRegisterAt = llmSource.indexOf('registerConfigurableProviders(entries: readonly LlmConfigurableProvider[])')
assert.ok(directoryRegisterAt >= 0, 'Host LLM must expose registerConfigurableProviders()')
const directoryRegisterEnd = llmSource.indexOf('\n  /**', directoryRegisterAt + 1)
const directoryRegisterBlock = llmSource.slice(directoryRegisterAt, directoryRegisterEnd)
assert.match(directoryRegisterBlock, /this\.ctx\.effect/, 'LLM directory registration must remain self-fiber-owned')
// Alpha.2 adds resource routes to the same caller-owned register() seam.
// Accept the additive type union without weakening the ownership assertions below.
const webRegisterAt = webServerSource.search(/register\(route: WebRoute(?: \| WebResourceRoute)?\)/)
assert.ok(webRegisterAt >= 0, 'Host WebServer must expose register()')
const webRegisterEnd = webServerSource.indexOf('\n  /**', webRegisterAt + 1)
const webRegisterBlock = webServerSource.slice(webRegisterAt, webRegisterEnd)
assert.match(webRegisterBlock, /table\.set\(route\.path, route\)/)
assert.match(webRegisterBlock, /return \(\) => \{ table\.delete\(route\.path\) \}/)
assert.doesNotMatch(webRegisterBlock, /ctx\.effect/, 'WebServer routes remain caller-owned')

assert.match(
  llmSource,
  /listProviders\(\): LlmProviderInfo\[\]/,
  'supported 0.1.5 Hosts must expose the live provider registry used by Vision twin reconciliation',
)
assert.match(
  llmSource,
  /imageRequestPricing\(_provider: string, _model: string\): LlmImageRequestPricing \| undefined \{\s*return undefined/,
)
assert.match(
  llmSource,
  /this\.adapters\.get\(provider\)\?\.adapter\.imageRequestPricing\(provider, model\)/,
)
const alphaRegistrations = new Map()
const alphaLikeLlm = {
  registerAdapter(providers, adapter) {
    for (const provider of providers) alphaRegistrations.set(provider, adapter)
    return () => {}
  },
  imageRequestPricing(provider, model) {
    return alphaRegistrations.get(provider)?.imageRequestPricing(provider, model)
  },
}
const alphaCompatCtx = adapterCompat.contextWithCoalescedAdapterUpdates({
  llm: alphaLikeLlm,
  on() { return () => {} },
})
for (const provider of [
  'deepseek-official-native',
  'deepseek-official',
  'vision-http',
  'deepseek-vision',
  'third-party-vision',
  'vision-chain',
]) {
  alphaCompatCtx.llm.registerAdapter([provider], { async *stream() {} })
  assert.equal(alphaLikeLlm.imageRequestPricing(provider, 'model'), undefined)
}

// 5. The two client/Web bridges must point at exact public canary seams. Keep
// this source-level evidence next to the runtime behavioral tests in DVR.
const [
  sessionControllerSource,
  remoteEventsSource,
  connectionRpcSource,
  sessionCoreSource,
] = await Promise.all([
  readFile(path.join(dshRoot, 'packages/api/session-controller/src/index.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'packages/api/remotes/src/remote-events.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'packages/client/connection/src/rpc.ts'), 'utf8'),
  readFile(path.join(dshRoot, 'packages/core/session/src/index.ts'), 'utf8'),
])
if (/@Remote\(['"]modelCatalog['"]\)/.test(sessionControllerSource)) {
  assert.match(sessionControllerSource, /modelCatalog\(\): Promise<ModelCatalog>/)
} else {
  const modelsControllerSource = await readFile(path.join(dshRoot, 'packages/api/settings-controller/src/models.ts'), 'utf8')
  assert.match(modelsControllerSource, /namespace:\s*['"]models['"]/)
  assert.match(modelsControllerSource, /@Remote\s+catalog\(\): Promise<ModelCatalog>/)
}
assert.match(remoteEventsSource, /['"]credentials\/reference-updated['"]/)
// Authentication ownership moved from Connection's legacy rejection check
// to WebServer admission. Recognize either reviewed contract; never infer
// authenticated access from the absence of the older method.
const legacyRejection = /requestRejection\(request: ConnectionTrustRequest\): ConnectionRequestRejection/
if (!legacyRejection.test(connectionRpcSource)) {
  assert.match(connectionRpcSource, /admit\(request: ConnectionTrustRequest\): PeerAdmission/)
  assert.match(webServerSource, /export type WebAuthPolicy = 'anonymous' \| 'required' \| 'deny'/)
  assert.match(webServerSource, /auth\(request\) : auth \?\? 'required'/)
  assert.match(webServerSource, /if \(policy === 'required' && admission\.peer === undefined\) return \{ kind: 'deny', status: 503 \}/)
}

// 6. Session Vision policy materialization consumes the public post-commit
// session/event firehose. Pin only the cross-version contract DVR relies on:
// listener arguments are (session, event), and observers run after the event
// has entered the Session log. Do not couple this gate to private helper names
// beyond the existing Session publication boundary.
assert.match(
  sessionCoreSource,
  /['"]session\/event['"]\(this: Scoped<Session>, session: Session, event: SessionEvent\): void/,
  'supported Hosts must expose the post-commit session/event(session, event) seam',
)
const sessionStorePath = path.join(dshRoot, 'packages/core/session-store/src/index.ts')
const splitSessionStore = existsSync(sessionStorePath)
const sessionImplementationSource = splitSessionStore
  ? await readFile(sessionStorePath, 'utf8')
  : sessionCoreSource
const sessionLogCommitAt = sessionImplementationSource.search(/this\.log\.push\(event(?: as SessionEvent)?\)/)
const sessionObserverPublishAt = sessionImplementationSource.indexOf(
  "invokeContainedSessionObservers(entry.emitCtx, 'session/event'",
)
assert.ok(sessionLogCommitAt >= 0, 'supported Hosts must commit Session events before publication')
assert.ok(
  sessionObserverPublishAt > sessionLogCommitAt,
  'session/event observers must run after the exact event is committed to the Session log',
)

if (splitSessionStore) {
  // Split Hosts publish both single events and batches only after the
  // SessionData commit, not merely the in-memory log push.
  assert.match(sessionImplementationSource, /this\.log\.push\(event\)\s+this\.data\.append\(\[event\]\)\s+if \(entry !== undefined && callbacks !== undefined\) \{\s+invokeContainedSessionObservers\(entry\.emitCtx, 'session\/event'/)
  assert.match(sessionImplementationSource, /for \(const event of events\) this\.log\.push\(event\)\s+this\.data\.append\(events\)\s+acceptSurface\(\)\s+if \(entry !== undefined\) \{\s+for \(const \{ event, args, callbacks \} of publications\) \{\s+this\.batchPublication = event\s+invokeContainedSessionObservers\(entry\.emitCtx, 'session\/event'/)
}

// 7. Do not stop at proving DVR's source selector returns the intended shape.
// Feed an actual DVR-authored durable row into the exact upstream V4 admission
// code so a future Host tightening fails this contract before a user turn does.
// Older supported sources predate this V4 migration package, so they keep their
// own exact-source contracts while V4-capable trains run this admission gate.
if (expectedVersion.startsWith('0.2.')) {
  assert.ok(v4Admission, 'DSH 0.2 train must expose the Session v4 admission source')
}
if (v4Admission) {
  const dvrV4Message = Object.freeze({
    role: 'user',
    id: 'vision-router-v4-admission-contract',
    content: Object.freeze([{ type: 'text', text: 'DVR Session v4 admission contract' }]),
    source: Object.freeze(sourceCompat.visionRouterMessageSource({ header: { version: 4 } })),
  })
  const dvrV4Row = Object.freeze({
    type: 'user/message',
    seq: 0,
    time: 0,
    data: dvrV4Message,
    surfaceOp: 'append',
  })
  assert.doesNotThrow(
    () => v4Admission.assertV4RowAdmission(dvrV4Row),
    'exact upstream Session v4 admission must accept DVR producer-owned durable messages',
  )
  assert.throws(
    () => v4Admission.assertV4RowAdmission({
      ...dvrV4Row,
      data: {
        ...dvrV4Message,
        source: { kind: 'plugin', plugin: 'dsh-vision-router' },
      },
    }),
    /format v4 message requires a producer-owned source kind/,
    'exact upstream Session v4 admission must reject DVR legacy shared plugin sources',
  )
}

// 8. Alpha.5 / RC1 preserve the non-interactive model-label Slot alongside (not in
// replacement of) the existing composer model seat. DVR's Vision toggle is
// registered on conversation.input.right; preserve both owner-managed seams.
// The new skill cache invalidation must also listen to plugin-manager changes.
// These are exact upstream source assertions, not substitutes for real Chromium.
if (expectedVersion === '0.2.1-alpha.5' || expectedVersion === '0.2.1-rc.1') {
  const [labelSlot, modelSelect, skillsClient, terminalInventory] = await Promise.all([
    readFile(path.join(dshRoot, 'packages/client/ui-model-selection/src/client/slots.ts'), 'utf8'),
    readFile(path.join(dshRoot, 'packages/client/ui-model-selection/src/client/ModelSelect.tsx'), 'utf8'),
    readFile(path.join(dshRoot, 'packages/client/ui-skill/src/client/index.ts'), 'utf8'),
    readFile(path.join(dshRoot, 'packages/api/terminal-controller/src/client/inventory.ts'), 'utf8'),
  ])
  assert.match(labelSlot, /'conversation\.input\.model\.label':\s*\{[\s\S]*?kind:\s*'single'[\s\S]*?scope:\s*'session'[\s\S]*?inline:\s*true/)
  assert.match(modelSelect, /renderSlot\('conversation\.input\.model\.label',\s*\{/)
  assert.match(skillsClient, /ctx\.remote\.\$on\('plugin-manager\/changed',\s*clearAll\)/)
  assert.match(terminalInventory, /class TerminalInventory/)
}

console.log(JSON.stringify({
  ok: true,
  dsh: expectedVersion,
  canaryCommit: actualCommit,
  platform: process.platform,
  node: process.version,
  staleCanonical: [stalePrepared.ref.width, stalePrepared.ref.height],
  migratedCanonical: [migratedPrepared.ref.width, migratedPrepared.ref.height],
}))
