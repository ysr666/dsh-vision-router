import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

async function text(path) {
  return readFile(new URL(`../${path}`, import.meta.url), 'utf8')
}

async function packageJson() {
  return JSON.parse(await text('package.json'))
}

test('package root and runtime support contract stay stable during architecture closure', async () => {
  const pkg = await packageJson()
  assert.equal(pkg.name, 'dsh-vision-router')
  assert.equal(pkg.main, 'lib/public-entry.js')
  assert.equal(pkg.types, 'lib/public-entry.d.ts')
  assert.deepEqual(pkg.exports?.['.'], {
    types: './lib/public-entry.d.ts',
    default: './lib/public-entry.js',
  })
  assert.equal(pkg.exports?.['./client'], './lib/client.js')
  assert.equal(pkg.exports?.['./package.json'], './package.json')
  assert.equal(pkg.exports?.['./cordis.patch.yml'], './cordis.patch.yml')
  assert.equal(pkg.engines?.node, '>=24.9.0')
  assert.equal(pkg.engines?.dsh, '>=0.2.1-rc.5 <0.3.0-0 || 0.3.0-alpha.1')
})

test('public entry remains schema/export only and delegates runtime composition once', async () => {
  const source = await text('entry.js')
  const publicConfig = await text('lib/public-config.js')
  assert.match(source, /import \{ applyVisionRuntimeComposition \} from '\.\/lib\/runtime-composition\.js'/)
  assert.match(source, /composePublicVisionConfig/)
  assert.match(source, /export \{ SETTINGS_CONTRACT_REVISION \}/)
  assert.match(publicConfig, /export const SETTINGS_CONTRACT_REVISION = 9/)
  assert.match(source, /export const Config = composePublicVisionConfig\(core\.Config\)/)
  assert.doesNotMatch(source, /Config\.set\(/)
  assert.match(
    source,
    /export function apply\(ctx, config = \{\}, runtime = \{\}\) \{\s*return applyVisionRuntimeComposition\(ctx, config, core, runtime\)\s*\}/,
  )
  assert.equal(
    (source.match(/applyVisionRuntimeComposition\(ctx, config, core, runtime\)/g) ?? []).length,
    1,
    'public entry must have exactly one production composition call',
  )
})

test('2.0.x routing and background-authority defaults stay unchanged', async () => {
  const publicConfig = await text('lib/public-config.js')
  assert.match(publicConfig, /coreConfig\.set\('routingMode', z\.union\(\['ordered', 'auto'\]\)\.default\('auto'\)\)/)
  assert.match(
    publicConfig,
    /z\.union\(\['balanced', 'quality', 'speed', 'local'\]\)\.default\('balanced'\)/,
  )
  assert.match(
    publicConfig,
    /z\.union\(\['local-free', 'all', 'off'\]\)\.default\('off'\)/,
  )
  assert.match(publicConfig, /coreConfig\.set\('allowRemoteSettings', z\.boolean\(\)\.default\(true\)\)/)
})

test('legacy route identity and default provider chain remain compatible', async () => {
  const core = await text('index.js')
  assert.match(core, /export const name = 'vision-router'/)
  assert.match(core, /provider: z\.string\(\)\.default\('vision-http'\)/)
  assert.match(core, /model: z\.string\(\)\.default\('ovh\/Qwen3\.5-397B-A17B'\)/)
  assert.match(core, /wrapperRoute: z\.string\(\)\.default\('deepseek-vision'\)/)
  assert.match(core, /chainRoute: z\.string\(\)\.default\('vision-chain'\)/)
  assert.match(core, /routing: z\.boolean\(\)\.default\(false\)/)
})

test('closure preserves direct Planner-to-ExecutionOrder core consumption', async () => {
  const core = await text('index.js')
  assert.match(
    core,
    /return applyVisionExecutionOrder\(base, currentVisionExecutionOrder\(\)\)/,
    'whole-turn routing must consume the scoped execution order after building its eligible base',
  )
  assert.match(
    core,
    /return applyVisionExecutionOrder\(out, currentVisionExecutionOrder\(\)\)/,
    'tool routing must consume the scoped execution order after capability filtering',
  )
})

test('published support-window docs remain the authority for compatibility retirement', async () => {
  const [support, history, retirement] = await Promise.all([
    text('docs/architecture/dsh-support-window.md'),
    text('docs/architecture/dsh-support-window-3.1-historical.md'),
    text('docs/architecture/p3-compat-retirement.md'),
  ])
  assert.match(support, /DVR 3\.2 DSH Host support window/)
  assert.match(support, /Minimum DSH Host \| 0\.2\.1-rc\.5/)
  assert.match(support, /Minimum Node\.js \| 24\.9\.0/)
  assert.match(support, /DVR retains one \*\*minimal ordering-only patch\*\*/)
  assert.match(history, /2\.0\.x/)
  assert.match(history, /0\.1\.0-rc\.6/)
  assert.match(history, /\| `2\.2\.x` \| `0\.1\.0-rc\.8`/)
  // The frozen contract pins the *current* release line's row and keeps the
  // previous line pinned as history: v3.0.0 moved the current row to `3.0.x`.
  assert.match(
    history,
    /\| `2\.3\.x` \| \*\*DSH `0\.1\.5` train\*\* \| `0\.1\.5-rc\.3` \| historical 2\.3 baseline \|/,
  )
  assert.match(
    history,
    /\| `3\.0\.x` \| \*\*DSH `0\.1\.5` train\*\* \| `0\.1\.5-rc\.3` \| \*\*exact `0\.2\.0-rc\.2`\*\* \|/,
  )
  assert.match(history, /Exact supported 0\.2\.x boundary[^\n]*0\.2\.0-rc\.2/)
  assert.match(history, /Next\/rc drift canary[^\n]*dist-tag `next`/)
  assert.match(history, /Alpha\/pre-release drift canary[^\n]*dist-tag `alpha`/)
  assert.match(history, /peer-admitted supported 0\.2\.x train/i)
  assert.match(history, /Historical release notes[^\n]*not rewritten/i)
  assert.match(retirement, /NO COMPAT DELETION IS CURRENTLY AUTHORIZED/)
})


async function productionRuntimeFiles() {
  const files = ['entry.js', 'index.js']

  async function walk(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        await walk(new URL(`${entry.name}/`, directory), relative)
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        files.push(relative)
      }
    }
  }

  await walk(new URL('../lib/', import.meta.url), 'lib')
  await walk(new URL('../src/', import.meta.url), 'src')
  return files
}

test('3.0 R7 package root exposes only the deliberate plugin and compatibility contract', async () => {
  const [publicEntry, declaration, entry, core, root] = await Promise.all([
    text('lib/public-entry.js'),
    text('lib/public-entry.d.ts'),
    text('entry.js'),
    text('index.js'),
    import(new URL('../lib/public-entry.js', import.meta.url)),
  ])

  assert.match(publicEntry, /export \* from '\.\.\/entry\.js'/)
  assert.doesNotMatch(entry, /export \* from '\.\/index\.js'/)
  assert.match(entry, /export \{ inject, name \} from '\.\/index\.js'/)
  assert.match(core, /export \* from '\.\/lib\/vision-resilience\.js'/)

  const publicNames = [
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
  assert.deepEqual(Object.keys(root).sort(), publicNames)

  for (const name of publicNames) {
    assert.match(
      declaration,
      new RegExp(`\\b(?:const|function) ${name}\\b`),
      `${name} must have one deliberate package-root declaration`,
    )
  }
  assert.doesNotMatch(declaration, /from ['"]\.\/.*['"]/)
  assert.doesNotMatch(declaration, /@deepseek-ai\/[^'"]+\/src\//)
})

test('cross-repository Host workflows materialize canonical DVR artifacts after checkout', async () => {
  const workflows = [
    '.github/workflows/alpha-browser-cold-toggle-smoke.yml',
    '.github/workflows/dsh-alpha-source-contract.yml',
    '.github/workflows/dsh-021-rc5-validation.yml',
    '.github/workflows/dsh-022-rc1-host-gate.yml',
    '.github/workflows/dsh-current-host-gate.yml',
    '.github/workflows/dsh-preview-browser-smoke.yml',
    '.github/workflows/dsh-upstream-web-modules-watch.yml',
  ]

  for (const workflow of workflows) {
    const source = await text(workflow)
    const checkouts = source.match(/^\s+path: dvr$/gm) ?? []
    const materialize = source.match(
      /^\s+- name: Materialize Vision Router package artifacts$/gm,
    ) ?? []

    assert.ok(checkouts.length > 0, `${workflow}: expected at least one DVR checkout`)
    assert.equal(
      materialize.length,
      checkouts.length,
      `${workflow}: every current DVR checkout job must materialize canonical package artifacts`,
    )
    const blocks = [...source.matchAll(/^      - name: Materialize Vision Router package artifacts\n([\s\S]*?)(?=\n      - |\n  [a-z][\w-]*:|(?![\s\S]))/gm)]
    assert.equal(blocks.length, checkouts.length, workflow + ': each checkout must have a materialization step')
    for (const [, block] of blocks) {
      if (block.includes('uses: ./dvr/.github/actions/dsh-host-prepare')) {
        assert.match(block, /root: dvr\s+kind: dvr/)
        const action = await text('.github/actions/dsh-host-prepare/action.yml')
        assert.match(action, /pnpm install --frozen-lockfile --ignore-scripts\s+pnpm build\s+pnpm build:check/,
          workflow + ': shared fallback must explicitly materialize and verify')
        assert.match(action, /pnpm install --frozen-lockfile --ignore-scripts\s+node scripts\/ci-dvr-runtime-artifact\.mjs restore[^\n]+\n\s+pnpm build:check/,
          workflow + ': shared restored tree must independently verify')
        assert.match(action, /steps\.runtime-artifact\.outcome != 'success'/)
      } else {
        assert.match(block, /working-directory: dvr[\s\S]*?pnpm install --frozen-lockfile --ignore-scripts[\s\S]*?pnpm build[\s\S]*?pnpm build:check/,
          workflow + ': inline materialization must remain explicit and lifecycle-script independent')
      }
    }
  }
})

test('production runtime never depends on DSH private source entry points', async () => {
  const forbidden = [
    /@deepseek-ai\/[^'"\s]+\/src\//,
    /deepseek-harness\/packages\/[^'"\s]+\/src\//,
  ]
  for (const path of await productionRuntimeFiles()) {
    const source = await text(path)
    for (const pattern of forbidden) {
      assert.doesNotMatch(
        source,
        pattern,
        `${path} must depend on package-exported DSH contracts, not private source paths`,
      )
    }
  }
})


test('retired DSH 0.1.2-alpha.4 browser forensic is manual and pinned to a known green DVR', async () => {
  const archived = await text('.github/workflows/alpha-browser-cold-toggle-smoke.yml')
  assert.match(archived, /workflow_dispatch:/)
  assert.doesNotMatch(archived, /\bpull_request:/)
  assert.doesNotMatch(archived, /^  push:/m)
  assert.match(archived, /ref: fbe230ca04c2e6c0e6b8f318634f94125326268b/)
  assert.match(archived, /ref: 4e84901e6471b79ec0338099867ebb4606d12bb5/)
  assert.match(archived, /c7c92d25f7c5ced65871db4cb40b00b5d5493ce9/)
  const current = await text('.github/workflows/dsh-021-rc5-validation.yml')
  assert.match(current, /DSH_EXPECTED_VERSION: 0\.2\.1-rc\.5/)
  assert.match(current, /Run cold Vision toggle/)
})
