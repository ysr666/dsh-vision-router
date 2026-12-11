import { closeSync, existsSync, fstatSync, openSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { resolveDshHome } from './dsh-home.js'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const PLUGIN_NAME = 'dsh-vision-router'
const HOST_PATTERN = /^@deepseek-ai\/.+/
const WORKSPACE_FILENAME = 'pnpm-workspace.yaml'
const PROFILE_PATCH_FILENAME = 'cordis.patch.yml'
const PROFILE_INPUT_MAX_BYTES = 1024 * 1024
const INSTALLED_MANIFEST_MAX_BYTES = 256 * 1024

export function hasUtf8Bom(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= UTF8_BOM.length
    && buffer[0] === UTF8_BOM[0]
    && buffer[1] === UTF8_BOM[1]
    && buffer[2] === UTF8_BOM[2]
}

function readFileBounded(filePath, maxBytes = PROFILE_INPUT_MAX_BYTES) {
  let fd
  try {
    fd = openSync(filePath, 'r')
    const stat = fstatSync(fd)
    if (stat.size > maxBytes) {
      const error = new Error(`file exceeds the ${maxBytes}-byte profile recovery safety limit`)
      error.code = 'PROFILE_INPUT_TOO_LARGE'
      throw error
    }
    return readFileSync(fd)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function dependencySpecKind(value) {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const spec = value.trim()
  if (/^(?:file|link):/i.test(spec) || /^[./\\]/.test(spec)) return 'local-path'
  if (/^(?:https?|git(?:\+https?)?|ssh):/i.test(spec) || spec.startsWith('git@')) return 'remote-vcs'
  if (/^(?:github|gitlab|bitbucket):/i.test(spec)) return 'hosted-vcs'
  if (/^(?:workspace:|npm:)/i.test(spec)) return 'npm-alias'
  return 'registry'
}

// Use npm SemVer semantics for installed DVR package versions; unlike DSH
// Host admission, registry dependencies do not opt into all prereleases.
export function registrySpecSatisfiesVersion(spec, version) {
  if (dependencySpecKind(spec) !== 'registry' || !semver.valid(version)) return undefined
  const range = semver.validRange(spec)
  return range === null ? undefined : semver.satisfies(version, range)
}

export function inspectProfileManifest(manifestPath, { fix = false } = {}) {
  let original
  try {
    original = readFileBounded(manifestPath)
  } catch (error) {
    return {
      path: manifestPath,
      hasBom: false,
      repaired: false,
      validJson: false,
      jsonError: error instanceof Error ? error.message : String(error),
      oversized: error?.code === 'PROFILE_INPUT_TOO_LARGE',
      pluginBundleCount: 0,
      pluginBundle: false,
    }
  }
  const bom = hasUtf8Bom(original)
  const bytes = bom ? original.subarray(UTF8_BOM.length) : original
  let repaired = false

  if (bom && fix) {
    writeFileSync(manifestPath, bytes)
    repaired = true
  }

  let manifest
  let jsonError
  try {
    manifest = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    jsonError = error instanceof Error ? error.message : String(error)
  }

  const dependencies = manifest && typeof manifest === 'object' && !Array.isArray(manifest)
    ? manifest.dependencies ?? {}
    : {}
  const bundles = manifest && typeof manifest === 'object' && !Array.isArray(manifest)
    ? manifest.dsh?.profile?.bundles ?? []
    : []

  return {
    path: manifestPath,
    hasBom: bom,
    repaired,
    validJson: jsonError === undefined,
    jsonError,
    manifest,
    pluginDependency: typeof dependencies?.[PLUGIN_NAME] === 'string'
      ? dependencies[PLUGIN_NAME]
      : undefined,
    pluginBundle: Array.isArray(bundles) && bundles.includes(PLUGIN_NAME),
    pluginBundleCount: Array.isArray(bundles) ? bundles.filter((name) => name === PLUGIN_NAME).length : 0,
  }
}

export function inspectProfileWorkspace(workspacePath, { fix = false } = {}) {
  let original
  try {
    original = readFileBounded(workspacePath).toString('utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { path: workspacePath, exists: false, pinned: [], rewritten: false }
    return { path: workspacePath, exists: true, pinned: [], rewritten: false, error: error instanceof Error ? error.message : String(error), oversized: error?.code === 'PROFILE_INPUT_TOO_LARGE' }
  }
  const lines = original.split('\n')
  const items = []
  let blockIndent = -1
  let inBlock = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const keyMatch = /^(\s*)minimumReleaseAgeExclude\s*:\s*$/.exec(line)
    if (keyMatch) {
      blockIndent = keyMatch[1].length
      inBlock = true
      continue
    }
    if (!inBlock) continue
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue
    if (/^(\s*)/.exec(line)[1].length <= blockIndent) {
      inBlock = false
      continue
    }
    const itemMatch = /^(\s*)-\s+(.+?)\s*$/.exec(line)
    if (!itemMatch) continue
    const raw = itemMatch[2].replace(/\s+#.*$/, '')
    const value = raw.replace(/^(['"])(.*)\1$/, '$2').trim()
    const spec = /^(@?[^@\s]+)(?:@(.+))?$/.exec(value)
    items.push({
      line: index,
      indent: itemMatch[1],
      raw,
      name: spec?.[1],
      version: spec?.[2],
    })
  }

  const targetFor = (name) => {
    if (name === PLUGIN_NAME) return PLUGIN_NAME
    if (HOST_PATTERN.test(name)) return '@deepseek-ai/*'
    return undefined
  }
  const pinned = items.filter((item) =>
    item.version !== undefined && targetFor(item.name) !== undefined)
  const existingTargets = new Set(items
    .filter((item) => item.version === undefined)
    .map((item) => targetFor(item.name))
    .filter((target) => target !== undefined))

  let rewritten = false
  if (fix && pinned.length > 0) {
    const claimed = new Set(existingTargets)
    const removals = new Set()
    for (const item of pinned) {
      const target = targetFor(item.name)
      if (claimed.has(target)) {
        removals.add(item.line)
      } else {
        claimed.add(target)
        const quote = /^(['"])/.test(item.raw) ? item.raw[0] : ''
        lines[item.line] = `${item.indent}- ${quote}${target}${quote}`
      }
    }
    if (removals.size > 0 || claimed.size > existingTargets.size) {
      writeFileSync(workspacePath, lines
        .filter((_, index) => !removals.has(index))
        .join('\n'))
      rewritten = true
    }
  }

  return {
    path: workspacePath,
    exists: true,
    pinned: pinned.map((item) => item.name && item.version !== undefined
      ? `${item.name}@${item.version}`
      : String(item.raw)).filter((value) => value !== undefined),
    rewritten,
  }
}

function stripYamlComment(line) {
  let quote
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if ((char === '"' || char === "'") && line[index - 1] !== '\\') {
      quote = quote === char ? undefined : quote ?? char
      continue
    }
    if (char === '#' && quote === undefined) return line.slice(0, index)
  }
  return line
}

function yamlIndent(line) {
  return /^(\s*)/.exec(line)?.[1].length ?? 0
}

function rowIsInsideInsert(lines, rowIndex, rowIndent) {
  for (let cursor = rowIndex - 1; cursor >= 0; cursor -= 1) {
    const candidate = lines[cursor]
    if (/^\s*$/.test(candidate)) continue
    const indent = yamlIndent(candidate)
    if (indent >= rowIndent) continue
    return /^\s*-?\s*insert\s*:\s*$/.test(candidate)
  }
  return false
}

function inspectVisionRouterPatchRows(lines) {
  let mountRows = 0
  let overrideRows = 0

  for (let index = 0; index < lines.length; index += 1) {
    const idMatch = /^(\s*)-\s+id\s*:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(lines[index])
    if (!idMatch) continue
    const rowIndent = idMatch[1].length
    let pluginName
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const candidate = lines[cursor]
      if (/^\s*$/.test(candidate)) continue
      const indent = yamlIndent(candidate)
      if (indent <= rowIndent) break
      const nameMatch = /^\s*name\s*:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(candidate)
      if (nameMatch) pluginName = nameMatch[1]
    }
    if (idMatch[2] !== 'vision-router' && pluginName !== PLUGIN_NAME) continue
    if (rowIsInsideInsert(lines, index, rowIndent)) mountRows += 1
    else overrideRows += 1
  }

  return { mountRows, overrideRows }
}

/**
 * Read-only advisory for profile-owned DSH Connection overrides.
 * The supported DSH 0.2.1+ Web Host owns this row; a user patch is applied
 * after bundle patches and can silently resurrect the retired dependency.
 * This deliberately reads only structure, not trust values or secrets.
 */
function inspectRetiredConnectionPatchRows(lines) {
  let connectionOverrideRows = 0
  let retiredReadyBridgeRows = 0
  let retiredReadyInjectionRows = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const id = /^\s*-\s+id\s*:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line)?.[1]
    if (id === 'connection') connectionOverrideRows += 1
    if (id === 'vision-router-web-connection-ready') retiredReadyBridgeRows += 1
    const name = /^\s*name\s*:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line)?.[1]
    if (name === './presets/web-connection-ready/index.mjs'
      || name === 'vision-router-web-connection-ready') {
      // Count named bridge rows even if an alias id is used, but not twice.
      const previous = lines.slice(Math.max(0, index - 5), index)
      if (!previous.some((item) => /^\s*-\s+id:\s*['"]?vision-router-web-connection-ready['"]?\s*$/.test(item))) {
        retiredReadyBridgeRows += 1
      }
    }
    const inject = /^(\s*)inject\s*:\s*(.*)$/.exec(line)
    if (!inject) continue
    const matchService = (value) => /(?:^|[^A-Za-z0-9_])visionRouterWebConnectionReady(?:$|[^A-Za-z0-9_])/.test(value)
    if (matchService(inject[2])) {
      retiredReadyInjectionRows += 1
    } else if (inject[2].trim() === '') {
      const indent = inject[1].length
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        const row = lines[cursor]
        if (!row.trim()) continue
        if (yamlIndent(row) <= indent) break
        if (/^\s*-\s+visionRouterWebConnectionReady\s*$/.test(row)) {
          retiredReadyInjectionRows += 1
          break
        }
      }
    }
  }
  return { connectionOverrideRows, retiredReadyBridgeRows, retiredReadyInjectionRows }
}

export function inspectProfilePatch(patchPath) {
  if (!existsSync(patchPath)) {
    return {
      path: patchPath,
      exists: false,
      visionRouterRows: 0,
      visionRouterOverrideRows: 0,
      connectionOverrideRows: 0,
      retiredReadyBridgeRows: 0,
      retiredReadyInjectionRows: 0,
      manualVisionRouter: false,
      disablesOfficialDeepSeek: false,
    }
  }
  let text
  try {
    text = readFileBounded(patchPath).toString('utf8')
  } catch (error) {
    return { path: patchPath, exists: true, visionRouterRows: 0, visionRouterOverrideRows: 0, connectionOverrideRows: 0, retiredReadyBridgeRows: 0, retiredReadyInjectionRows: 0, manualVisionRouter: false, disablesOfficialDeepSeek: false, error: error instanceof Error ? error.message : String(error), oversized: error?.code === 'PROFILE_INPUT_TOO_LARGE' }
  }
  const lines = text.split(/\r?\n/).map(stripYamlComment)
  const { mountRows: visionRouterRows, overrideRows: visionRouterOverrideRows } = inspectVisionRouterPatchRows(lines)
  const retiredConnection = inspectRetiredConnectionPatchRows(lines)
  let disablesOfficialDeepSeek = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!/^\s*-?\s*id\s*:\s*['"]?llm-deepseek['"]?\s*$/.test(line)) continue
    for (let cursor = index + 1; cursor < Math.min(lines.length, index + 12); cursor += 1) {
      if (/^\s*-\s+id\s*:/.test(lines[cursor])) break
      if (/^\s*disabled\s*:\s*true\s*$/.test(lines[cursor])) {
        disablesOfficialDeepSeek = true
        break
      }
    }
  }
  return {
    path: patchPath,
    exists: true,
    visionRouterRows,
    visionRouterOverrideRows,
    ...retiredConnection,
    manualVisionRouter: visionRouterRows > 0,
    disablesOfficialDeepSeek,
  }
}

function inspectInstalledPackage(profileDir) {
  const packageDir = path.join(profileDir, 'node_modules', PLUGIN_NAME)
  const manifestPath = path.join(packageDir, 'package.json')
  if (!existsSync(packageDir)) return { present: false, packageDir, manifestPath, errors: [] }
  const errors = []
  let manifest
  try {
    manifest = JSON.parse(readFileBounded(manifestPath, INSTALLED_MANIFEST_MAX_BYTES).toString('utf8'))
  } catch (error) {
    errors.push(`installed package manifest is unreadable: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (manifest && manifest.name !== PLUGIN_NAME) errors.push(`installed package identity is ${String(manifest.name ?? 'missing')}, expected ${PLUGIN_NAME}`)
  const version = typeof manifest?.version === 'string' ? manifest.version : undefined
  if (manifest && !version) errors.push('installed package manifest has no version')
  const entry = typeof manifest?.main === 'string' && manifest.main !== '' ? manifest.main : undefined
  if (entry && !existsSync(path.resolve(packageDir, entry))) errors.push(`installed package main target is missing (${entry})`)
  const bundlePatch = typeof manifest?.dsh?.bundle?.patch === 'string' && manifest.dsh.bundle.patch !== ''
    ? manifest.dsh.bundle.patch
    : undefined
  if (bundlePatch && !existsSync(path.resolve(packageDir, bundlePatch))) errors.push(`installed bundle patch target is missing (${bundlePatch})`)
  let realPath
  try { realPath = realpathSync(packageDir) } catch { realPath = packageDir }
  return { present: true, packageDir, manifestPath, realPath, version, name: manifest?.name, entry, bundlePatch, errors }
}

export function classifyProfileInstallation(profile, { requested = false } = {}) {
  const dependency = Boolean(profile?.pluginDependency)
  const bundle = profile?.pluginBundle === true
  const manual = profile?.patch?.manualVisionRouter === true
  const installed = profile?.installedPlugin?.present === true
  const evidence = dependency || bundle || manual || installed
  const applicable = requested || evidence
  const errors = []
  const warnings = []
  let mode = 'not-installed'

  if (!applicable) return { applicable: false, mode, ok: true, errors, warnings }
  if (!profile?.exists) errors.push('profile package.json does not exist')
  else if (!profile?.validJson) errors.push('profile manifest is not usable')
  if (profile?.patch?.error) errors.push(`cordis.patch.yml is not usable: ${profile.patch.error}`)
  if (profile?.workspace?.error) errors.push(`pnpm-workspace.yaml is not usable: ${profile.workspace.error}`)

  if (requested && !evidence) errors.push('Vision Router is not installed or mounted in the requested profile')
  if (bundle && manual) {
    mode = 'duplicate'
    errors.push('Vision Router is registered by both dsh.profile.bundles and cordis.patch.yml; this can activate the plugin twice')
  } else if (bundle) {
    mode = 'bundle'
  } else if (manual) {
    mode = 'manual'
  } else if (dependency || installed) {
    mode = 'unmounted'
    errors.push('Vision Router is installed/declared but is not registered as a bundle or manual cordis.patch.yml row')
  }

  if (bundle && !dependency) errors.push('Vision Router bundle is registered but package.json does not declare the dependency')
  if (manual && !dependency) errors.push('Vision Router has a manual cordis.patch.yml row but package.json does not declare the dependency')
  if (Number(profile?.pluginBundleCount ?? 0) > 1) errors.push(`dsh.profile.bundles contains Vision Router ${profile.pluginBundleCount} times`)
  if (dependency && !installed) errors.push('Vision Router is declared in package.json but node_modules/dsh-vision-router is missing')
  if (profile?.patch?.visionRouterRows > 1) errors.push(`cordis.patch.yml contains ${profile.patch.visionRouterRows} Vision Router rows`)
  for (const error of profile?.installedPlugin?.errors ?? []) errors.push(error)
  if (dependency && installed && profile.installedPlugin?.version) {
    const satisfies = registrySpecSatisfiesVersion(profile.pluginDependency, profile.installedPlugin.version)
    if (satisfies === false) {
      errors.push(`declared Vision Router version ${profile.pluginDependency} does not match installed ${profile.installedPlugin.version}`)
    }
  }
  if (profile?.patch?.disablesOfficialDeepSeek) {
    warnings.push('cordis.patch.yml statically disables llm-deepseek; legacy stealth patches can make the official model disappear when Vision Router is disabled')
  }
  if (profile?.patch?.connectionOverrideRows > 0) {
    warnings.push('Profile-owned Connection override detected: DSH 0.2.1+ owns this Host row. Review/remove the obsolete override manually after backing up your profile; Recovery does not modify authentication or trustedHosts.')
  }
  if (profile?.patch?.retiredReadyBridgeRows > 0 || profile?.patch?.retiredReadyInjectionRows > 0) {
    warnings.push('Profile still references retired visionRouterWebConnectionReady bridge: verify and migrate this custom overlay manually. Current DVR no longer provides that service; Recovery does not rewrite this overlay.')
  }
  return {
    applicable,
    mode,
    ok: errors.length === 0,
    errors,
    warnings,
    declaredSpecKind: dependencySpecKind(profile?.pluginDependency),
    installedVersion: profile?.installedPlugin?.version,
    installTarget: profile?.installedPlugin?.realPath,
  }
}

export function listProfileNames(dshHome, requestedProfile) {
  if (requestedProfile) return [requestedProfile]
  const profilesDir = path.join(dshHome, 'profiles')
  if (!existsSync(profilesDir)) return []
  return readdirSync(profilesDir)
    .filter((name) => name !== 'node_modules')
    .filter((name) => {
      const full = path.join(profilesDir, name)
      try {
        return statSync(full).isDirectory()
      } catch {
        return false
      }
    })
    .sort()
}

/** Inspect first, then repair only explicitly selected or DVR-relevant profiles.
 * This does not scan runtime logs or third-party packages, and does not
 * establish the health of a running Host.
 */
export function recoverProfiles({ dshHome = resolveDshHome(), profile, fix = false } = {}) {
  const profiles = []
  for (const name of listProfileNames(dshHome, profile)) {
    const profileDir = path.join(dshHome, 'profiles', name)
    const manifestPath = path.join(profileDir, 'package.json')
    const workspacePath = path.join(profileDir, WORKSPACE_FILENAME)
    const patch = inspectProfilePatch(path.join(profileDir, PROFILE_PATCH_FILENAME))
    const installedPlugin = inspectInstalledPackage(profileDir)
    const exists = existsSync(manifestPath)
    let manifest = exists ? inspectProfileManifest(manifestPath) : {
      path: manifestPath, validJson: false, jsonError: 'profile package.json does not exist',
      pluginBundleCount: 0, pluginBundle: false,
    }
    const requested = profile === name
    const relevant = requested || Boolean(manifest.pluginDependency || manifest.pluginBundle
      || patch.manualVisionRouter || installedPlugin.present)
    // Scan-all must not write a foreign profile, even if it has a BOM or
    // version-pinned Host release-age exclusions.
    let workspace
    if (relevant) {
      workspace = inspectProfileWorkspace(workspacePath)
      if (fix) {
        if (manifest.hasBom) manifest = inspectProfileManifest(manifestPath, { fix: true })
        if (workspace.pinned.length > 0) workspace = inspectProfileWorkspace(workspacePath, { fix: true })
      }
    }
    const item = { name, profileDir, exists, ...manifest, patch, installedPlugin, workspace }
    item.installation = classifyProfileInstallation(item, { requested })
    profiles.push(item)
  }

  const applicable = profiles.filter(item => item.installation.applicable)
  const profileHealthy = item => item.exists && item.validJson
    && (!item.hasBom || item.repaired)
    && (!item.workspace || (item.workspace.error === undefined
      && (item.workspace.pinned.length === 0 || item.workspace.rewritten)))
    && item.patch.error === undefined
    && item.installation.ok
  return {
    dshHome, requestedProfile: profile, fix, profiles,
    applicableProfiles: applicable.length,
    ok: applicable.length > 0 && applicable.every(profileHealthy),
  }
}
