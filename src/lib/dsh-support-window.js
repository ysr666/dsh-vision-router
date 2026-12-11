import semver from 'semver'
import { readFileSync } from 'node:fs'

// Source and packed lib layouts differ. Read only this plugin's own manifest.
function readOwnManifest() {
  for (const rel of ['../package.json', '../../package.json']) {
    try {
      const pkg = JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))
      if (pkg.name === 'dsh-vision-router') return pkg
    } catch {}
  }
  return undefined
}

const ownManifest = readOwnManifest()
const ownVersion = semver.parse(ownManifest?.version ?? '')
function currentDvrTrain() {
  return ownVersion ? ownVersion.major + '.' + ownVersion.minor + '.x' : 'unknown'
}

export const DSH_SUPPORT_WINDOW = Object.freeze({
  dvrTrain: currentDvrTrain(),
  minimum: '0.2.1-rc.5',
  currentRecommended: '0.2.2-rc.1',
  nodeMinimum: '24.9.0',
})

export const DSH_VERIFICATION_EVIDENCE = Object.freeze({
  exactFloor: '0.2.1-rc.5',
  exactRecommended: '0.2.2-rc.1',
  // Qualified exact-host evidence is distinct from the recommended upgrade target.
  exactVerified: Object.freeze(['0.2.1-rc.5', '0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.4']),
  stableCanaryDistTag: 'latest',
  nextCanaryDistTag: 'next',
  previewCanaryDistTag: 'alpha',
})

// The Host's admission authority is our own manifest, not a second version table.
const declaredRange = ownManifest?.engines?.dsh
export const DSH_SUPPORTED_RANGE =
  typeof declaredRange === 'string' && declaredRange.trim() && semver.validRange(declaredRange)
    ? declaredRange : undefined

/** Version evidence does not replace a required-capability check. */
export function supportWindowUpgradeAdvice(capabilities = {}, {
  nodeVersion = process.versions.node,
  hostVersion,
} = {}) {
  const node = semver.valid(String(nodeVersion).replace(/^v/, ''))
  if (!node) {
    return Object.freeze({
      level: 'unknown', code: 'NODE_VERSION_UNVERIFIED',
      message: 'Node runtime version was not established',
    })
  }
  if (!semver.satisfies(node, '>=24.9.0')) {
    return Object.freeze({
      level: 'required', code: 'NODE_BELOW_CURRENT_FLOOR',
      message: `DVR ${DSH_SUPPORT_WINDOW.dvrTrain} requires Node.js >=${DSH_SUPPORT_WINDOW.nodeMinimum}; current Node is ${node}`,
    })
  }
  if (!DSH_SUPPORTED_RANGE) {
    return Object.freeze({
      level: 'unknown', code: 'HOST_ADMISSION_POLICY_UNVERIFIED',
      message: 'The installed DVR manifest does not establish a valid DSH admission range',
    })
  }
  if (hostVersion !== undefined && hostVersion !== null) {
    const host = semver.valid(String(hostVersion).replace(/^v/, ''))
    if (!host) {
      return Object.freeze({
        level: 'unknown', code: 'HOST_VERSION_UNVERIFIED',
        message: 'DSH Host version could not be validated against the new support window',
      })
    }
    if (!semver.satisfies(host, DSH_SUPPORTED_RANGE, { includePrerelease: true })) {
      return Object.freeze({
        level: 'required', code: 'HOST_BELOW_CURRENT_FLOOR_VERSION',
        message: `DVR ${DSH_SUPPORT_WINDOW.dvrTrain} supports DSH ${DSH_SUPPORTED_RANGE}; detected ${host}`,
      })
    }
  }
  if (capabilities?.batchAttachments === false || capabilities?.maxImageDimension === false) {
    return Object.freeze({
      level: 'required', code: 'HOST_BELOW_CURRENT_FLOOR_CAPABILITIES',
      message: 'Host lacks required attachment capabilities for this DVR release',
    })
  }
  if (!hostVersion) {
    return Object.freeze({
      level: 'unknown', code: 'HOST_VERSION_UNVERIFIED',
      message: `DSH Host version is unverified. DVR ${DSH_SUPPORT_WINDOW.dvrTrain} requires ${DSH_SUPPORTED_RANGE}; attachment capabilities alone cannot prove the version`,
    })
  }
  if (capabilities?.batchAttachments !== true || capabilities?.maxImageDimension !== true) {
    return Object.freeze({
      level: 'unknown', code: 'HOST_CURRENT_FLOOR_UNKNOWN',
      message: 'DSH version is supported, but required runtime attachment capabilities are not proven',
    })
  }
  // Admission covers the 0.2.x train and one exact 0.3 alpha candidate, not blanket evidence.
  // A later Host or Node major is not automatically verified by the exact
  // pinned-release Node 24.9/24.21 matrix; Doctor reports unknown, not green.
  if (semver.major(node) !== 24) {
    return Object.freeze({
      level: 'unknown', code: 'NODE_FORWARD_MAJOR_UNVERIFIED',
      message: `Node ${node} meets the declared >=24.9 floor, but is outside the verified Node 24 test train`,
    })
  }
  const exactHost = semver.valid(String(hostVersion).replace(/^v/, ''))
  if (!DSH_VERIFICATION_EVIDENCE.exactVerified.includes(exactHost)) {
    return Object.freeze({
      level: 'unknown', code: 'HOST_FORWARD_RELEASE_UNVERIFIED',
      message: `DSH ${hostVersion} meets the declared admission range but has no exact-release acceptance evidence`,
    })
  }
  return Object.freeze({
    level: 'ok', code: 'HOST_CURRENT_FLOOR_CAPABLE',
    message: `DSH ${hostVersion} and required attachment capabilities satisfy the current DVR support floor`,
  })
}

export function formatDshSupportWindowLines(capabilities = {}, options = {}) {
  const advice = supportWindowUpgradeAdvice(capabilities, options)
  return Object.freeze([
    'DSH Host support window:',
    `  DVR train: ${DSH_SUPPORT_WINDOW.dvrTrain}`,
    `  minimum supported Host: ${DSH_SUPPORT_WINDOW.minimum}`,
    `  current recommended Host: ${DSH_SUPPORT_WINDOW.currentRecommended}`,
    `  minimum supported Node.js: ${DSH_SUPPORT_WINDOW.nodeMinimum}`,
    `  admission range: DSH ${DSH_SUPPORTED_RANGE ?? 'unknown'}`,
    'DSH compatibility verification evidence:',
    `  exact supported Host floor: ${DSH_VERIFICATION_EVIDENCE.exactFloor}`,
    `  exact recommended Host: ${DSH_VERIFICATION_EVIDENCE.exactRecommended}`,
    `  verified exact Host releases: ${DSH_VERIFICATION_EVIDENCE.exactVerified.join(', ')}`,
    `  scheduled published canary: npm dist-tag ${DSH_VERIFICATION_EVIDENCE.stableCanaryDistTag}`,
    `  scheduled next/rc canary: npm dist-tag ${DSH_VERIFICATION_EVIDENCE.nextCanaryDistTag}`,
    `  scheduled alpha/pre-release canary: npm dist-tag ${DSH_VERIFICATION_EVIDENCE.previewCanaryDistTag}`,
    `  upgrade advice: ${advice.level} (${advice.code}) — ${advice.message}`,
  ])
}
