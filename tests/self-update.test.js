import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import fc from 'fast-check'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  detectDshSelfUpdatePlan,
  findDshPackageRoot,
  findPluginPackageRoot,
  inferProfileFromPluginPath,
  profileFromArgv,
  profileOwnsPlugin,
  runDshPluginUpdate,
  updateTookEffect,
} from '../lib/self-update.js'

function fixture({ entry = 'bin/dsh.mjs', packageName = '@deepseek-ai/dsh' } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'vision-router-dsh-'))
  mkdirSync(path.join(root, path.dirname(entry)), { recursive: true })
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: packageName, version: '0.1.0-rc.6' }),
  )
  const cliEntry = path.join(root, entry)
  writeFileSync(cliEntry, '#!/usr/bin/env node\n')
  return { root, cliEntry }
}

// A fake $DSH_HOME with a profile whose node_modules already materializes the
// plugin at `installedVersion`, declared by the profile with `dependencySpec`.
function profileFixture({
  profile = 'web',
  installedVersion = '1.4.0',
  dependencySpec = '^1.2.0',
  withInstalledManifest = true,
} = {}) {
  const dshHome = mkdtempSync(path.join(tmpdir(), 'vision-router-home-'))
  const profileDir = path.join(dshHome, 'profiles', profile)
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({ dependencies: { 'dsh-vision-router': dependencySpec } }),
  )
  let pluginRoot
  let moduleEntry
  if (withInstalledManifest) {
    pluginRoot = path.join(profileDir, 'node_modules', 'dsh-vision-router')
    mkdirSync(path.join(pluginRoot, 'lib'), { recursive: true })
    writeFileSync(
      path.join(pluginRoot, 'package.json'),
      JSON.stringify({ name: 'dsh-vision-router', version: installedVersion }),
    )
    moduleEntry = path.join(pluginRoot, 'lib', 'self-update.js')
    writeFileSync(moduleEntry, '// fixture\n')
  }
  return { dshHome, profileDir, pluginRoot, moduleEntry }
}

function planFor(cliEntry, profile = 'web') {
  return {
    available: true,
    method: 'current-dsh-cli',
    execPath: '/opt/node/bin/node',
    cliEntry,
    profile,
  }
}

const exitZero = async (_file, _args, _options) => ({ stdout: 'downloaded 0 / added 0\n', stderr: '' })

test('profileFromArgv honors only explicit profiles and never guesses web', () => {
  assert.equal(profileFromArgv(['node', 'dsh', 'web']), undefined)
  assert.equal(profileFromArgv(['node', 'dsh', '--profile', 'custom-web', 'web']), 'custom-web')
  assert.equal(profileFromArgv(['node', 'dsh', '--profile=lab.1', 'web']), 'lab.1')
  assert.equal(profileFromArgv(['node', 'dsh', '--profile', '../bad', 'web']), undefined)
})

test('findDshPackageRoot only trusts an owning @deepseek-ai/dsh manifest', () => {
  const trusted = fixture()
  // macOS symlinks /var -> /private/var: the walk realpaths the entry, so
  // compare against the realpath'd root (identical on Linux CI).
  assert.equal(findDshPackageRoot(trusted.cliEntry)?.packageRoot, realpathSync(trusted.root))
  const unrelated = fixture({ packageName: 'not-dsh' })
  assert.equal(findDshPackageRoot(unrelated.cliEntry), undefined)
})

test('plugin package ownership identifies Desktop and custom profiles without argv hints', () => {
  const desktop = profileFixture({ profile: 'desktop' })
  assert.equal(findPluginPackageRoot(desktop.moduleEntry)?.packageRoot, realpathSync(desktop.pluginRoot))
  assert.equal(
    profileOwnsPlugin({
      dshHome: desktop.dshHome,
      profile: 'desktop',
      pluginRoot: desktop.pluginRoot,
    }),
    true,
  )
  assert.deepEqual(
    inferProfileFromPluginPath({ dshHome: desktop.dshHome, moduleEntry: desktop.moduleEntry }),
    {
      ok: true,
      profile: 'desktop',
      pluginRoot: realpathSync(desktop.pluginRoot),
      pluginVersion: '1.4.0',
      source: 'plugin-path',
    },
  )
})

test('detectDshSelfUpdatePlan infers the active Desktop profile instead of defaulting to web', () => {
  const { root, cliEntry } = fixture()
  const desktop = profileFixture({ profile: 'desktop' })
  const plan = detectDshSelfUpdatePlan({
    argv: ['/usr/bin/node', cliEntry, 'web'],
    execPath: '/usr/bin/node',
    dshHome: desktop.dshHome,
    moduleEntry: desktop.moduleEntry,
  })
  assert.equal(plan.available, true)
  assert.equal(plan.method, 'current-dsh-cli')
  assert.equal(plan.cliEntry, realpathSync(cliEntry))
  assert.equal(plan.packageRoot, realpathSync(root))
  assert.equal(plan.profile, 'desktop')
  assert.equal(plan.profileSource, 'plugin-path')
  assert.equal(plan.pluginRoot, realpathSync(desktop.pluginRoot))
  assert.equal(plan.dshVersion, '0.1.0-rc.6')
})

test('detectDshSelfUpdatePlan accepts an explicit profile only when it owns this plugin', () => {
  const { cliEntry } = fixture()
  const custom = profileFixture({ profile: 'lab.1' })
  const plan = detectDshSelfUpdatePlan({
    argv: ['/usr/bin/node', cliEntry, '--profile=lab.1', 'web'],
    execPath: '/usr/bin/node',
    dshHome: custom.dshHome,
    moduleEntry: custom.moduleEntry,
  })
  assert.equal(plan.available, true)
  assert.equal(plan.profile, 'lab.1')
  assert.equal(plan.profileSource, 'argv+plugin-path')

  const mismatch = detectDshSelfUpdatePlan({
    argv: ['/usr/bin/node', cliEntry, '--profile', 'web', 'web'],
    execPath: '/usr/bin/node',
    dshHome: custom.dshHome,
    moduleEntry: custom.moduleEntry,
  })
  assert.equal(mismatch.available, false)
  assert.equal(mismatch.reason, 'profile-plugin-mismatch')
  assert.equal(mismatch.profile, 'web')
  assert.equal(mismatch.detectedProfile, 'lab.1')
})

test('detectDshSelfUpdatePlan fails closed when profile ownership cannot be proven', () => {
  const { cliEntry } = fixture()
  const active = profileFixture({ profile: 'desktop' })
  const otherHome = profileFixture({ profile: 'web' })
  const plan = detectDshSelfUpdatePlan({
    argv: ['/usr/bin/node', cliEntry, 'web'],
    execPath: '/usr/bin/node',
    dshHome: otherHome.dshHome,
    moduleEntry: active.moduleEntry,
  })
  assert.equal(plan.available, false)
  assert.equal(plan.reason, 'profile-not-owned')
  // The settings UI will render a non-executable placeholder instead of a
  // dangerously guessed `--profile web` command.
  assert.equal(plan.profile, '<profile>')
})

test('detectDshSelfUpdatePlan preserves verified profiles on other safety failures', () => {
  const unrelated = fixture({ packageName: 'not-dsh' })
  const active = profileFixture({ profile: 'desktop' })
  assert.deepEqual(
    detectDshSelfUpdatePlan({
      argv: ['node', unrelated.cliEntry, 'web'],
      execPath: 'node',
      dshHome: active.dshHome,
      moduleEntry: active.moduleEntry,
    }),
    { available: false, reason: 'unverified-dsh-cli', profile: 'desktop' },
  )

  const source = fixture({ entry: 'src/cli.ts' })
  assert.deepEqual(
    detectDshSelfUpdatePlan({
      argv: ['node', source.cliEntry, 'web'],
      execPath: 'node',
      dshHome: active.dshHome,
      moduleEntry: active.moduleEntry,
    }),
    { available: false, reason: 'source-cli-needs-loader', profile: 'desktop' },
  )
})

test('detectDshSelfUpdatePlan rejects an invalid explicit profile instead of falling back', () => {
  const { cliEntry } = fixture()
  const active = profileFixture({ profile: 'desktop' })
  assert.deepEqual(
    detectDshSelfUpdatePlan({
      argv: ['node', cliEntry, '--profile', '../web', 'web'],
      execPath: 'node',
      dshHome: active.dshHome,
      moduleEntry: active.moduleEntry,
    }),
    { available: false, reason: 'profile-unresolved', profile: '<profile>' },
  )
})

test('updateTookEffect requires the installed version to reach the target', () => {
  assert.equal(updateTookEffect({ installedVersion: '1.4.0', targetVersion: '1.4.0' }).effect, true)
  assert.equal(updateTookEffect({ installedVersion: '1.5.0', targetVersion: '1.4.0' }).effect, true)
  assert.equal(updateTookEffect({ installedVersion: '1.2.0', targetVersion: '1.4.0' }).effect, false)
  assert.equal(updateTookEffect({ installedVersion: undefined, targetVersion: '1.4.0' }).effect, false)
  // Without a target the installed version must be strictly newer than the
  // running bundle: staying equal is exactly the false-success case.
  assert.equal(updateTookEffect({ installedVersion: '1.3.0', currentVersion: '1.2.0' }).effect, true)
  assert.equal(updateTookEffect({ installedVersion: '1.2.0', currentVersion: '1.2.0' }).effect, false)
})

test('runDshPluginUpdate installs the confirmed target explicitly and verifies it', async () => {
  const { cliEntry } = fixture()
  const { dshHome } = profileFixture({ profile: 'custom-web', installedVersion: '1.4.0' })
  const plan = planFor(cliEntry, 'custom-web')
  let invocation
  const result = await runDshPluginUpdate(plan, {
    targetVersion: '1.4.0',
    dshHome,
    env: { TEST_ENV: '1' },
    execFileImpl: async (file, args, options) => {
      invocation = { file, args, options }
      return { stdout: 'added dsh-vision-router@1.4.0\n', stderr: '' }
    },
  })

  assert.equal(invocation.file, '/opt/node/bin/node')
  assert.deepEqual(invocation.args, [
    cliEntry,
    'plugin',
    '--profile',
    'custom-web',
    'add',
    'dsh-vision-router@1.4.0',
  ])
  assert.equal(invocation.options.shell, false)
  assert.equal(invocation.options.windowsHide, true)
  assert.equal(invocation.options.env.TEST_ENV, '1')
  assert.equal(result.ok, true)
  assert.equal(result.profile, 'custom-web')
  assert.equal(result.installedVersion, '1.4.0')
  assert.equal(result.verified, true)
  assert.equal(result.restartRequired, true)
})

test('runDshPluginUpdate re-checks profile ownership immediately before mutation', async () => {
  const { cliEntry } = fixture()
  const active = profileFixture({ profile: 'desktop', installedVersion: '1.4.0' })
  let invoked = false
  await assert.rejects(
    () =>
      runDshPluginUpdate(
        {
          ...planFor(cliEntry, 'desktop'),
          pluginRoot: path.join(active.dshHome, 'not-the-running-plugin'),
        },
        {
          dshHome: active.dshHome,
          targetVersion: '1.4.0',
          execFileImpl: async () => {
            invoked = true
            return { stdout: 'should not run', stderr: '' }
          },
        },
      ),
    /no longer owns the running dsh-vision-router package/,
  )
  assert.equal(invoked, false)
})

test('runDshPluginUpdate keeps update semantics without a target and verifies the move', async () => {
  const { cliEntry } = fixture()
  const { dshHome } = profileFixture({ installedVersion: '1.3.0' })
  let invocation
  const result = await runDshPluginUpdate(planFor(cliEntry), {
    currentVersion: '1.2.0',
    dshHome,
    execFileImpl: async (file, args, options) => {
      invocation = { file, args, options }
      return { stdout: 'updated\n', stderr: '' }
    },
  })

  assert.deepEqual(invocation.args.slice(4), ['update', 'dsh-vision-router'])
  assert.equal(result.ok, true)
  assert.equal(result.installedVersion, '1.3.0')
})

test('runDshPluginUpdate falls back to update for non-registry specs', async () => {
  const { cliEntry } = fixture()
  const { dshHome } = profileFixture({
    installedVersion: '1.4.0',
    dependencySpec: 'github:ysr666/dsh-vision-router',
  })
  let invocation
  const result = await runDshPluginUpdate(planFor(cliEntry), {
    targetVersion: '1.4.0',
    currentVersion: '1.2.0',
    dshHome,
    execFileImpl: async (file, args, options) => {
      invocation = { file, args, options }
      return { stdout: 'updated\n', stderr: '' }
    },
  })

  assert.deepEqual(invocation.args.slice(4), ['update', 'dsh-vision-router'])
  assert.equal(result.ok, true)
  assert.equal(result.installedVersion, '1.4.0')
})

test('runDshPluginUpdate rejects a false-success update that kept the old version', async () => {
  const { cliEntry } = fixture()
  const { dshHome } = profileFixture({ installedVersion: '1.2.0' })
  let message = ''
  try {
    await runDshPluginUpdate(planFor(cliEntry), {
      targetVersion: '1.4.0',
      currentVersion: '1.2.0',
      dshHome,
      execFileImpl: exitZero,
    })
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }

  assert.match(message, /update did not take effect/)
  assert.match(message, /1\.2\.0/)
  assert.match(message, /minimumReleaseAge/)
  assert.match(message, /downloaded 0 \/ added 0/)
  assert.match(message, /add dsh-vision-router@1\.4\.0/)
})

test('runDshPluginUpdate rejects an update that leaves no readable installed manifest', async () => {
  const { cliEntry } = fixture()
  const { dshHome } = profileFixture({ withInstalledManifest: false })
  await assert.rejects(
    () =>
      runDshPluginUpdate(planFor(cliEntry), {
        targetVersion: '1.4.0',
        currentVersion: '1.2.0',
        dshHome,
        execFileImpl: exitZero,
      }),
    /installed version is unreadable/,
  )
})

test('runDshPluginUpdate surfaces bounded updater output on failure', async () => {
  await assert.rejects(
    () =>
      runDshPluginUpdate(
        {
          available: true,
          method: 'current-dsh-cli',
          execPath: 'node',
          cliEntry: '/tmp/dsh.mjs',
          profile: 'web',
        },
        {
          execFileImpl: async () => {
            const error = new Error('exit 1')
            error.stderr = 'package manager failed'
            throw error
          },
        },
      ),
    /package manager failed/,
  )
})

test('property #195: update plans bind to actual package ownership, not argv mode or dot segments',async()=>{
  const cli=fixture()
  try{
    await fc.assert(fc.asyncProperty(fc.constantFrom('web','desktop','custom-lab','lab.1'),fc.constantFrom('none','match','mismatch','dot','dotdot'),fc.boolean(),async(profile,mode,equalsForm)=>{
      const active=profileFixture({profile})
      try{
        const explicit=mode==='match'?profile:mode==='mismatch'?'other-profile':mode==='dot'?'.':'..'
        const argv=['node',cli.cliEntry,...(mode==='none'?[]:equalsForm?['--profile='+explicit]:['--profile',explicit]),'web']
        const plan=detectDshSelfUpdatePlan({argv,execPath:'node',dshHome:active.dshHome,moduleEntry:active.moduleEntry})
        const allowed=mode==='none'||mode==='match'
        assert.equal(plan.available,allowed)
        if(allowed){assert.equal(plan.profile,profile);assert.equal(plan.pluginRoot,realpathSync(active.pluginRoot))}
        if(mode==='dot'||mode==='dotdot'){assert.equal(profileFromArgv(argv),undefined);assert.equal(plan.reason,'profile-unresolved')}
        if(!allowed){let invoked=0;await assert.rejects(()=>runDshPluginUpdate(plan,{dshHome:active.dshHome,execFileImpl:async()=>{invoked++}}),/automatic update unavailable/);assert.equal(invoked,0)}
      }finally{rmSync(active.dshHome,{recursive:true,force:true})}
    }),{numRuns:80,seed:9751})
  }finally{rmSync(cli.root,{recursive:true,force:true})}
})

test('dot-segment profile cannot prove package ownership outside profiles or dispatch a crafted plan',async()=>{
  const cli=fixture(),active=profileFixture({profile:'desktop'})
  try{
    const root=path.join(active.dshHome,'node_modules','dsh-vision-router')
    mkdirSync(root,{recursive:true})
    writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'dsh-vision-router',version:'1.4.0'}))
    assert.equal(profileOwnsPlugin({dshHome:active.dshHome,profile:'..',pluginRoot:root}),false)
    let invoked=0
    await assert.rejects(()=>runDshPluginUpdate({...planFor(cli.cliEntry,'..'),pluginRoot:root},{dshHome:active.dshHome,execFileImpl:async()=>{invoked++}}),/profile is not valid/)
    assert.equal(invoked,0)
  }finally{rmSync(cli.root,{recursive:true,force:true});rmSync(active.dshHome,{recursive:true,force:true})}
})
