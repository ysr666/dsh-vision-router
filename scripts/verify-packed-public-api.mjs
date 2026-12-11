import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const TSC = require.resolve('typescript/bin/tsc')
const tarball = process.argv[2]

if (!tarball) throw new TypeError('usage: verify-packed-public-api.mjs <package.tgz>')

const archive = path.resolve(tarball)
await access(archive)

const expectedNames = [
  'Config',
  'SETTINGS_CONTRACT_REVISION',
  'apply',
  'ensureVisionAttachmentAdmissionPolicy',
  'hasBatchAttachmentContract',
  'hostOwnsOfficialDeepSeekProvider',
  'inject',
  'installHostSettingsCompatibility',
  'installVisionAttachmentAdmissionPolicy',
  'name',
  'protectHostProviderOwnership',
  'sessionSurfaceReplacementIntent',
]

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    stdio: 'inherit',
    ...options,
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with status ${String(result.status)}`)
  }
}

const temporary = await mkdtemp(path.join(os.tmpdir(), 'dvr-packed-api-'))
try {
  run('tar', ['-xzf', archive, '-C', temporary])

  const packageRoot = path.join(temporary, 'package')
  const manifest = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'))

  if (manifest.main !== 'lib/public-entry.js') {
    throw new Error(`packed main drifted: ${String(manifest.main)}`)
  }
  if (manifest.types !== 'lib/public-entry.d.ts') {
    throw new Error(`packed types drifted: ${String(manifest.types)}`)
  }
  const rootExport = manifest.exports?.['.']
  if (
    rootExport?.types !== './lib/public-entry.d.ts'
    || rootExport?.default !== './lib/public-entry.js'
  ) {
    throw new Error('packed package root exports do not match the R7 public contract')
  }
  if (manifest.exports?.['./client'] !== './lib/client.js') {
    throw new Error('packed ./client loader contract drifted')
  }

  await Promise.all([
    access(path.join(packageRoot, 'lib', 'public-entry.js')),
    access(path.join(packageRoot, 'lib', 'public-entry.d.ts')),
    access(path.join(packageRoot, 'lib', 'client.js')),
    access(path.join(packageRoot, 'entry.js')),
    access(path.join(packageRoot, 'index.js')),
  ])

  try {
    await access(path.join(packageRoot, 'src'))
    throw new Error('canonical src/ must not be shipped in the npm package')
  } catch (error) {
    if (error?.message === 'canonical src/ must not be shipped in the npm package') throw error
  }

  await symlink(path.join(ROOT, 'node_modules'), path.join(packageRoot, 'node_modules'), 'junction')

  // Exercise the actual package bin, not merely an imported source helper.
  if (manifest.bin?.['dsh-vision-router'] !== './lib/repair-cli.js') {
    throw new Error('packed recovery binary drifted')
  }
  for (const retired of ['doctor-cli.js', 'doctor-cli-p0.js', 'doctor-runtime.js', 'doctor-vision-limits.js', 'dsh-support-window.js', 'doctor.js', 'dsh-host-capabilities.js']) {
    try {
      await access(path.join(packageRoot, 'lib', retired))
      throw new Error('retired diagnostic implementation shipped: ' + retired)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  // Settings has one runtime owner. Historical browser adapters remain only
  // in the development tree for regression archaeology, never in a release.
  await access(path.join(packageRoot, 'lib', 'client.settings.js'))
  for (const retired of [
      "settings-ia-client-prelude.js",
      "settings-limit-client-prelude.js",
      "settings-native-card-layout.js",
      "settings-factory-lifecycle.js",
      "v2-settings-ia-integration.js",
      "vision-routing-settings-prelude.js",
      "vision-capability-benchmark-client.js",
      "vision-exact-check-client.js",
      "live-model-client-prelude.js",
      "strict-live-model-client-prelude.js",
      "web/settings-controller.js",
      "web/benchmark-panel.js",
      "web/routing-section.js"
  ]) {
    try {
      await access(path.join(packageRoot, 'lib', retired))
      throw new Error('retired Settings presentation shipped: ' + retired)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  const recoveryHome = path.join(temporary, 'recovery-home')
  await mkdir(recoveryHome)
  const cliPath = path.resolve(packageRoot, manifest.bin['dsh-vision-router'])
  const cli = args => spawnSync(process.execPath, [cliPath, ...args], {
    cwd: temporary, encoding: 'utf8',
    env: { ...process.env, DSH_HOME: recoveryHome },
    timeout: 10000,
  })
  const help = cli(['--help'])
  if (help.status !== 0 || !/repair-sessions/.test(help.stdout) || !/downgrade-preflight/.test(help.stdout)) {
    throw new Error('packed recovery help unavailable')
  }
  for (const args of [[], ['doctor'], ['doctor', '--fix']]) {
    const retired = cli(args)
    if (retired.status !== 2) throw new Error('packed legacy/default CLI did not refuse invocation')
  }
  const unknown = cli(['downgrade-preflight', 'stable-v2', '--json'])
  if (unknown.status !== 1 || JSON.parse(unknown.stdout).downgradePreflight.decision !== 'unknown') {
    throw new Error('packed downgrade preflight did not fail closed for absent history')
  }
  console.log('packed recovery CLI smoke passed (old entries absent; retired commands refuse; downgrade unknown blocks)')

  const runtime = await import(pathToFileURL(path.join(packageRoot, 'lib', 'public-entry.js')).href)
  const runtimeNames = Object.keys(runtime).sort()
  if (JSON.stringify(runtimeNames) !== JSON.stringify(expectedNames)) {
    throw new Error(
      `packed runtime exports drifted:\nexpected=${JSON.stringify(expectedNames)}\nactual=${JSON.stringify(runtimeNames)}`,
    )
  }

  // Declaration-versus-runtime execution check. The consumer program below only
  // type-checks the sample, so behaviour that types cannot express (a required
  // Cordis fiber, a parameter domain narrower than `number`) must be asserted
  // here or it ships unverified.
  const isCordisLifecycleContext = (value) => {
    try {
      return typeof value?.effect === 'function'
    } catch {
      return false
    }
  }
  const contextWithoutEffect = new Proxy({}, {
    get(target, property) {
      if (property === 'effect') return undefined
      if (property === 'inject') return () => {}
      if (property === 'on') return () => () => {}
      if (property === 'get') return () => undefined
      return Reflect.get(target, property)
    },
  })
  if (isCordisLifecycleContext(contextWithoutEffect)) {
    throw new Error('packed public API probe is not a lifecycle-less context')
  }
  try {
    runtime.apply(contextWithoutEffect, {})
    throw new Error('packed apply() accepted a context without Cordis effect(); the declared lifecycle precondition is not enforced')
  } catch (error) {
    if (!/Cordis lifecycle context/.test(String(error?.message))) throw error
  }
  if (typeof runtime.sessionSurfaceReplacementIntent !== 'function') {
    throw new Error('packed sessionSurfaceReplacementIntent missing')
  }
  try {
    runtime.sessionSurfaceReplacementIntent({ header: { version: 4 } }, -1)
    throw new Error('packed sessionSurfaceReplacementIntent accepted a negative seq')
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
  }
  // Version 4 is a supported format: it must always yield the replacement shape
  // for a non-negative seq (returning undefined here would make the Session index
  // log a bogus "unsupported Session format version=4" warning and skip repair).
  // Only an unsupported/absent format produces no intent.
  const version4Intent = runtime.sessionSurfaceReplacementIntent({ header: { version: 4 } }, 0)
  const expectedVersion4Intent = {
    surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 },
    sourceEventSeqs: [0],
  }
  if (JSON.stringify(version4Intent) !== JSON.stringify(expectedVersion4Intent)) {
    throw new Error(`packed sessionSurfaceReplacementIntent({header:{version:4}}, 0) drifted: ${JSON.stringify(version4Intent)}`)
  }
  const unsupportedIntent = runtime.sessionSurfaceReplacementIntent({ header: { version: 5 } }, 0)
  if (unsupportedIntent !== undefined) {
    throw new Error(`packed sessionSurfaceReplacementIntent({header:{version:5}}, 0) should not produce an intent: ${JSON.stringify(unsupportedIntent)}`)
  }
  try {
    runtime.installHostSettingsCompatibility({}, {}, {
      Config: runtime.Config,
      namespace: 'vision-router',
    })
    throw new Error('packed installHostSettingsCompatibility accepted a context without inject()')
  } catch (error) {
    if (!(error instanceof TypeError) || !/inject/.test(String(error?.message))) throw error
  }

  if (runtime.apply.length !== 1 || runtime.sessionSurfaceReplacementIntent.length !== 2) {
    throw new Error('packed public function arity drifted from the published declaration')
  }

  const consumer = path.join(temporary, 'consumer')
  await mkdir(path.join(consumer, 'node_modules'), { recursive: true })
  await symlink(packageRoot, path.join(consumer, 'node_modules', 'dsh-vision-router'), 'junction')

  await writeFile(
    path.join(consumer, 'consumer.ts'),
    `import * as dvr from 'dsh-vision-router'
import {
  Config,
  SETTINGS_CONTRACT_REVISION,
  apply,
  ensureVisionAttachmentAdmissionPolicy,
  hasBatchAttachmentContract,
  hostOwnsOfficialDeepSeekProvider,
  inject,
  installHostSettingsCompatibility,
  installVisionAttachmentAdmissionPolicy,
  name,
  protectHostProviderOwnership,
  sessionSurfaceReplacementIntent,
  type SessionSurfaceReplacementIntent,
} from 'dsh-vision-router'

const exactName: 'vision-router' = name
const exactRevision: 9 = SETTINGS_CONTRACT_REVISION
const exactInject: readonly ['tools', 'llm'] = inject
const config: Record<string, unknown> = Config({})
const batch: boolean = hasBatchAttachmentContract({})
const owned: boolean = hostOwnsOfficialDeepSeekProvider({})
const admission = ensureVisionAttachmentAdmissionPolicy({})
const installedAdmission = installVisionAttachmentAdmissionPolicy({})
const protectedCtx = protectHostProviderOwnership({ llm: {} })
const settingsCtx = installHostSettingsCompatibility(
  { inject: () => {} },
  {},
  { Config, namespace: 'vision-router' },
)
const intent: SessionSurfaceReplacementIntent | undefined =
  sessionSurfaceReplacementIntent({ header: { version: 4 } }, 1)
// The plugin root requires a Cordis lifecycle context; a plain object is
// rejected at runtime, so the sample must carry the declared precondition.
const applied: unknown = apply({ effect: () => () => {} }, config)

void exactName
void exactRevision
void exactInject
void batch
void owned
void admission
void installedAdmission
void protectedCtx
void settingsCtx
void intent
void applied

// @ts-expect-error a lifecycle-less context is not a CordisLifecycleContext
apply({}, config)
// @ts-expect-error package root owns provider transport; runtime injection is internal
apply({ effect: () => () => {} }, config, { providerTransport: {} })
// @ts-expect-error settings compatibility requires an explicit namespace and Config
installHostSettingsCompatibility({ inject: () => {} }, {}, {})
// The declared context keeps inject optional and enforces it at runtime, so this
// is a *valid* declarative match; the runtime contract is asserted below.
const settingsCtxWithoutInject = installHostSettingsCompatibility(
  {},
  {},
  { Config, namespace: 'vision-router' },
)
void settingsCtxWithoutInject
// @ts-expect-error Session surface replacement requires an explicit sequence
sessionSurfaceReplacementIntent({ header: { version: 4 } })
// @ts-expect-error mature Core helpers are not package-root API
void dvr.createCache
`,
  )

  await writeFile(
    path.join(consumer, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2024',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        noUncheckedIndexedAccess: true,
        exactOptionalPropertyTypes: true,
        noEmit: true,
        skipLibCheck: false,
      },
      include: ['consumer.ts'],
    }, null, 2) + '\n',
  )

  run(process.execPath, [TSC, '-p', 'tsconfig.json'], { cwd: consumer })

  console.log(
    `packed public API smoke passed (${runtimeNames.length} runtime exports; NodeNext declarations resolved)`,
  )
} finally {
  await rm(temporary, { recursive: true, force: true })
}
