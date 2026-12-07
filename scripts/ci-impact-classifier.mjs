import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const MAX_CI_IMPACT_INPUT_BYTES = 1024 * 1024
export const MAX_CI_IMPACT_PATHS = 5000


/** Reviewable scheduling inventory; shadow only. A group is a semantic
 * obligation, not a particular historical Issue or upstream release. */
export const CI_CONTRACTS = Object.freeze({
  core: { always: true, requires: [], gates: ['CI/test', 'CI/contract', 'Architecture Closure', 'HOL plugin security', 'Dependency Review'] },
  host: { requires: ['core'], gates: ['CI/floor_qualification', 'CI/recommended_qualification', 'CI/host_qualification', 'DVR 3.2 exact DSH Host floor sources'] },
  settings: { requires: ['core', 'host'], gates: ['Browser P1 acceptance', 'Latest DSH Alpha Settings Host Gate'] },
  vision: { requires: ['core', 'host', 'transport', 'session'], gates: ['P1 Routing Parity', 'P3 Compatibility Convergence'] },
  session: { requires: ['core', 'host', 'transport'], gates: ['P2 Data Boundary', 'Alpha provider / PTC / subagent contracts'] },
  transport: { requires: ['core'], gates: ['Fetch wrapper composition', 'Adversarial Fuzz'] },
  resources: { requires: ['core', 'host'], gates: ['DVR 3.2 capture and adversarial image regressions', 'Alpha workspace contract', 'Large image resource stress'] },
  ocrRuntime: { requires: ['core', 'transport', 'settings', 'resources'], gates: ['optional-local-ocr', 'native OCR download/install/recognition'] },
  ocrProvenance: { requires: ['core', 'ocrRuntime', 'package'], gates: ['Native OCR clean candidate audit', 'worker/model provenance and reconstruction'] },
  package: { requires: ['core', 'host'], gates: ['CI/packed public API', 'CI/host sharp'] },
})

const ALL_CONTRACTS = Object.keys(CI_CONTRACTS).sort()
const SCOPED_CONTRACT_PATHS = Object.freeze({
  'src/lib/native-ocr-download.js': ['ocrRuntime'],
  'src/lib/optional-ocr-routes.js': ['ocrRuntime'],
  'src/lib/optional-ocr-engines.js': ['ocrRuntime'],
  'tests/optional-local-ocr.test.js': ['ocrRuntime'],
  'src/lib/native-ocr-tar-reader.js': ['ocrRuntime', 'ocrProvenance'],
  'src/lib/native-ocr-canary.js': ['ocrRuntime', 'ocrProvenance'],
  'src/lib/native-ocr-integrity.js': ['ocrRuntime', 'ocrProvenance'],
  'src/lib/native-ocr-archive.js': ['ocrRuntime', 'ocrProvenance'],
  'src/lib/native-ocr-bundle-metadata.js': ['ocrRuntime', 'ocrProvenance'],
  'src/lib/fetch-wrapper-lifecycle.js': ['transport', 'vision'],
  'src/lib/http-compat.js': ['transport', 'vision'],
  'src/lib/session-turn-resolver.js': ['session', 'vision'],
  'src/lib/client-host-compat-prelude.js': ['settings', 'vision'],
  'src/lib/settings-ia-client-prelude.js': ['settings', 'vision'],
  'src/lib/windows-desktop-capture.js': ['resources', 'ocrRuntime'],
})
const SAFE_DOC = /^(?:README(?:\.zh)?\.md|CHANGELOG\.md|SECURITY\.md|docs\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.md)$/
const allPlan = reason => ({ mode: 'full', contracts: [...ALL_CONTRACTS], reason })

export function classifyContractPlan(paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > MAX_CI_IMPACT_PATHS)
    return allPlan('missing or oversized change set')
  let bytes = 0
  const wanted = new Set(['core'])
  for (const path of paths) {
    if (typeof path !== 'string') return allPlan('non-string path')
    bytes += Buffer.byteLength(path, 'utf8') + 1
    if (bytes > MAX_CI_IMPACT_INPUT_BYTES || !path || /[\u0000-\u001f\u007f\\]/.test(path) ||
        path.startsWith('/') || path.split('/').some(part => part === '.' || part === '..' || !part))
      return allPlan('invalid or oversized path')
    if (SAFE_DOC.test(path)) continue
    // Exact reviewed allowlist; broad src/** guesses are not permission to skip.
    if (!Object.hasOwn(SCOPED_CONTRACT_PATHS, path)) return allPlan('unclassified or control-plane change')
    for (const name of SCOPED_CONTRACT_PATHS[path]) wanted.add(name)
  }
  const pending = [...wanted]
  while (pending.length) {
    for (const name of CI_CONTRACTS[pending.pop()].requires) {
      if (!wanted.has(name)) { wanted.add(name); pending.push(name) }
    }
  }
  return { mode: 'scoped', contracts: [...wanted].sort(), reason: 'reviewed paths and transitive contract dependencies' }
}


/** Stage 5 intentionally activates only reviewed exemptions. Unknown paths
 * never shrink previously applicable lanes. Full Host/security policy is
 * independently enforced by the protected CI classifier. */
export const STAGE5_POLICY_VERSION = 1
const PRIOR_OCR_AUDIT_PATHS = Object.freeze([
  "quality/native-ocr-clean-conversion.py",
  "quality/native-ocr-release-stage.mjs",
  "quality/native-ocr-npm-package.mjs",
  "quality/native-ocr-npm-handoff.mjs",
  "quality/test-native-ocr-npm-handoff.mjs",
  "src/lib/native-ocr-archive.js",
  "quality/native-ocr-canonical-labels.py",
  "quality/test-native-ocr-canonical-labels.py",
  "quality/native-ocr-staged-acceptance.mjs",
  "src/lib/optional-ocr-engines.js",
  "src/lib/native-ocr-canary.js",
  "src/lib/native-ocr-download.js",
  "tests/native-ocr-provenance.test.js",
  "tests/optional-local-ocr.test.js",
  "quality/native-ocr-desktop-acceptance.mjs",
  "quality/native-ocr-desktop-tool-evidence.mjs",
  "quality/test-native-ocr-desktop-acceptance.mjs",
  "scripts/dsh-desktop-renderer-e2e.mjs",
  ".github/actions/native-ocr-desktop-acceptance/action.yml",
  "scripts/dsh-current-host-pin.mjs",
  "config/dsh-current-host-pin.json",
  "quality/native-ocr-delivery-preflight.py",
  "quality/test-native-ocr-delivery-preflight.py",
  "quality/test-native-ocr-staged-acceptance.mjs",
  "quality/test-native-ocr-release-stage.mjs",
  "quality/native-ocr-windows-reproduce-crt.py",
  "quality/native-ocr-final-link-audit.py",
  "quality/test-native-ocr-final-link-audit.py",
  "quality/test-native-ocr-clean-download.py",
  "quality/native-ocr-compiler-header-notices.py",
  "quality/test-native-ocr-compiler-header-notices.py",
  "quality/native-ocr-crt-reconstruct-LAB.py",
  "quality/native-ocr-crt-cross-relink-LAB.py",
  "quality/native-ocr-crt-relink-LAB.py",
  "quality/native-ocr-crt-ci-reconstruction-evidence.json",
  "quality/test-native-ocr-crt-reconstruction.py",
  "quality/native-ocr-mingw-source-evidence.json",
  "quality/native-ocr-candidate-*.py",
  "quality/native-ocr-candidate-models.json",
  "quality/native-ocr-candidate-*.ps1",
  "quality/native-ocr-*-build-LAB.*",
  ".github/workflows/native-ocr-clean-audit.yml",
  ".github/workflows/native-ocr-runtime-contracts.yml",
  "quality/native-ocr-provenance-LAB.json",
  ".gitattributes",
  "scripts/package-native-ocr.mjs",
  "scripts/install-native-ocr.mjs",
  "src/lib/native-ocr-tar-reader.js",
  "tests/native-ocr-tar-reader.test.js",
  "src/lib/native-ocr-bundle-metadata.js"
])
const OCR_TEST_ONLY = new Set(['tests/optional-local-ocr.test.js', 'tests/native-ocr-tar-reader.test.js'])
const PREVIEW_EXEMPT = new Set(['src/lib/native-ocr-download.js', ...OCR_TEST_ONLY])
const matchesPriorOcr = path => PRIOR_OCR_AUDIT_PATHS.some(pattern => {
  // Existing filters contain only literal characters and single-star globs.
  const regex = pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\const matches = (path, patterns)')).join('[^/]*')
  return new RegExp('^' + regex + ' => patterns.some((pattern) => (
  typeof pattern === 'string' ? path === pattern || path.startsWith(`${pattern}/`) : pattern.test(path)
))

const DOCS = [/^README(?:\.[^/]+)?$/i, /^docs\//, /^SECURITY\.md$/, /^LICENSE(?:\.[^/]+)?$/]
const BROWSER = [
  /^src\/lib\/client(?:-|\.)/, /^src\/lib\/web\//, /^src\/lib\/settings(?:-|\.)/, /^src\/lib\/session-affinity/,
  /^src\/lib\/.*-client-prelude\.js$/, /^src\/lib\/vision-model-visibility-boundary(?:-main)?\.js$/,
  'src/lib/guide-vision-toggle-highlight.js', 'src/lib/remote-settings-risk-confirmation.js',
  'src/lib/v2-settings-ia-integration.js', 'src/lib/vision-capability-benchmark-client.js',
  'src/lib/vision-exact-check-client.js', 'src/lib/vision-routing-settings-prelude.js',
  /^scripts\/.*browser.*\.mjs$/, 'scripts/dsh-preview-mixed-attachment-paste-smoke.mjs',
  /^tests\/.*(?:browser|client|settings).*\.test\.js$/,
  'tests/clipboard-image-paste-compat.test.js', 'tests/issue-367-remote-session-inject.test.js',
  /^tests\/issue-284-(?:model-visibility|vision-selection-effort)\.test\.js$/,
]
const HOST = [
  'src/entry.js', 'src/index.js', 'package.json', 'pnpm-lock.yaml', 'cordis.patch.yml',
  /^src\/lib\/dsh-/, /^src\/lib\/runtime-composition\.js$/, /^src\/lib\/public-entry\.js$/,
  /^src\/lib\/vision-provider-transport\.(?:js|ts)$/, /^src\/lib\/http-compat\.js$/, /^src\/lib\/pi-ai-/,
  /^src\/lib\/session-vision-/, /^src\/lib\/session-turn-resolver\.js$/, /^src\/lib\/image-offload-compat\.(?:js|ts)$/, /^src\/lib\/web-capability-boundary\.js$/,
]
const WINDOWS = [
  'src/lib/windows-desktop-capture.js', 'src/lib/tesseract-exec-compat.js',
  'tests/qa-screenshot-runtime.test.js', 'tests/tesseract-node24-boot.test.js',
  '.github/workflows/adversarial-compat-hardening.yml',
]
const RESOURCE = [
  'src/lib/image-resource-governor.ts', 'src/lib/pixel-diff-stream.js', 'src/lib/vision-artifact-store.js',
  /^src\/lib\/artifact-/, /^tests\/large-image-resource-/, /^tests\/image-resource-governor\.test\.js$/,
  'scripts/image-resource-stress.mjs', '.github/workflows/resource-stress.yml',
]
const NATIVE = [
  'src/lib/native-image-coexistence.js', /^tests\/native-image-coexistence\.test\.js$/,
  /^tests\/issue-289-native-nonintervention\.test\.js$/,
]
const ROUTING_META = [
  /^\.github\//, 'package.json', 'pnpm-lock.yaml', 'scripts/ci-impact-classifier.mjs',
  /^tests\/bundle-defaults\.test\.js$/,
]

const failClosedImpact = (reason) => ({
  files: [], docsOnly: false, core: true, browser: true, host: true, windows: true, resource: true, native: true, full: true, reasons: [reason], contractPlan: allPlan(reason), activeSchedule: classifyActiveSchedule([]),
})

function classifyLegacyImpact(paths) {
  const normalized = paths.map((value) => String(value))
  const inputBytes = normalized.reduce((total, value) => total + Buffer.byteLength(value, 'utf8') + 1, 0)
  if (normalized.length > MAX_CI_IMPACT_PATHS || inputBytes > MAX_CI_IMPACT_INPUT_BYTES) {
    return failClosedImpact('change-set exceeds classifier budget: fail closed')
  }
  const files = [...new Set(normalized)].sort()
  if (files.length === 0) return failClosedImpact('empty-change-set: fail closed')
  const unsafe = files.filter((path) => path === '' || /[\u0000-\u001f\u007f]/.test(path)
    || path.startsWith('/') || path.startsWith('./') || path === '..' || path.startsWith('../') || path.includes('/../'))
  if (unsafe.length > 0) return failClosedImpact('unsafe changed path encoding: fail closed')

  const docsOnly = files.every((path) => matches(path, DOCS))
  const result = {
    files,
    docsOnly,
    core: !docsOnly,
    browser: files.some((path) => matches(path, BROWSER)),
    host: files.some((path) => matches(path, HOST)),
    windows: files.some((path) => matches(path, WINDOWS)),
    resource: files.some((path) => matches(path, RESOURCE)),
    native: files.some((path) => matches(path, NATIVE)),
    full: false,
    reasons: [],
  }

  if (docsOnly) {
    result.reasons.push('documentation-only change')
    return result
  }

  const known = (path) => matches(path, [...DOCS, ...BROWSER, ...HOST, ...WINDOWS, ...RESOURCE, ...NATIVE, ...ROUTING_META])
  const unknown = files.filter((path) => !known(path))
  if (files.some((path) => matches(path, ROUTING_META))) result.reasons.push('CI/package routing metadata changed')
  if (unknown.length) result.reasons.push(`unclassified paths fail closed: ${unknown.join(', ')}`)
  result.full = result.reasons.length > 0
  return result
}

export function classifyCiImpact(paths) {
  const legacy = classifyLegacyImpact(paths)
  return { ...legacy, contractPlan: classifyContractPlan(paths), activeSchedule: classifyActiveSchedule(paths) }
}

export function classifyCiImpactJsonLines(input) {
  const text = String(input ?? '')
  if (Buffer.byteLength(text, 'utf8') > MAX_CI_IMPACT_INPUT_BYTES) {
    return failClosedImpact('change-set input exceeds classifier budget: fail closed')
  }
  const lines = text.split(/\r?\n/).filter((line) => line !== '')
  if (lines.length > MAX_CI_IMPACT_PATHS) {
    return failClosedImpact('change-set exceeds classifier path budget: fail closed')
  }
  const paths = []
  try {
    for (const line of lines) {
      const value = JSON.parse(line)
      if (typeof value !== 'string') throw new TypeError('changed-file entry must be a JSON string')
      paths.push(value)
    }
  } catch {
    return failClosedImpact('invalid JSON-lines changed-file input: fail closed')
  }
  return classifyCiImpact(paths)
}

async function main() {
  let stdin = ''
  let inputBytes = 0
  let oversized = false
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    inputBytes += Buffer.byteLength(chunk, 'utf8')
    if (inputBytes > MAX_CI_IMPACT_INPUT_BYTES) {
      oversized = true
      break
    }
    stdin += chunk
  }
  const result = oversized
    ? failClosedImpact('change-set input exceeds classifier budget: fail closed')
    : process.argv.includes('--json-lines')
      ? classifyCiImpactJsonLines(stdin)
      : classifyCiImpact(stdin.split(/\r?\n/).filter((line) => line !== ''))
  process.stdout.write(`${JSON.stringify(result)}\n`)
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) {
    const fs = await import('node:fs/promises')
    const plan = result.contractPlan ?? allPlan('missing plan')
    const flags = ALL_CONTRACTS.map(key => `| ${key} | ${plan.contracts.includes(key) ? 'run' : 'skip candidate'} |`).join('\n')
    await fs.appendFile(summary, `## CI impact classifier (shadow mode)\n\nNo jobs are skipped from this result yet.\n\n| Gate | Shadow decision |\n| --- | --- |\n${flags}\n\nLegacy broad decision: ${result.full ? 'full' : 'scoped'}; proposed mode: ${plan.mode}.\n\nReason: ${plan.reason}\n`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
).test(path)
})
export function classifyActiveSchedule(paths) {
  const full = reason => ({ version: STAGE5_POLICY_VERSION, preview: true, ocr: 'full', reason })
  if (!Array.isArray(paths) || !paths.length || paths.length > 100) return full('unknown or oversized input')
  let bytes = 0
  for (const path of paths) {
    if (typeof path !== 'string') return full('invalid path')
    bytes += Buffer.byteLength(path, 'utf8') + 1
    if (bytes > MAX_CI_IMPACT_INPUT_BYTES || !path || /[\u0000-\u001f\u007f\\]/.test(path) ||
        path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..'))
      return full('invalid path')
  }
  const changed = paths.filter(path => !SAFE_DOC.test(path))
  if (!changed.length) return { version: STAGE5_POLICY_VERSION, preview: false, ocr: 'none', reason: 'non-runtime documentation' }
  if (changed.some(path => path.startsWith('.github/') || path.startsWith('config/') ||
      ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml', '.gitattributes'].includes(path) ||
      path.startsWith('scripts/ci-') || path.startsWith('scripts/build-')))
    return full('control-plane or dependency input changed')
  const ocrTestOnly = changed.every(path => OCR_TEST_ONLY.has(path))
  const preview = !changed.every(path => PREVIEW_EXEMPT.has(path))
  const ocrRelevant = changed.some(path => matchesPriorOcr(path) ||
    /^(?:src\/lib\/(?:native-ocr-|optional-ocr-)|quality\/(?:test-)?native-ocr-|scripts\/[^/]*native-ocr)/.test(path))
  // Changing downloader/runtime code still requires public Desktop install
  // and fixture acceptance, which currently live inside the provenance audit.
  const ocr = ocrTestOnly ? 'runtime' : ocrRelevant ? 'full' : 'none'
  return { version: STAGE5_POLICY_VERSION, preview, ocr,
    reason: ocrTestOnly ? 'OCR tests only; unchanged production worker and installation source' :
      preview ? 'preserve applicable legacy lanes' : 'isolated download boundary; full OCR Desktop acceptance retained' }
}

const matches = (path, patterns) => patterns.some((pattern) => (
  typeof pattern === 'string' ? path === pattern || path.startsWith(`${pattern}/`) : pattern.test(path)
))

const DOCS = [/^README(?:\.[^/]+)?$/i, /^docs\//, /^SECURITY\.md$/, /^LICENSE(?:\.[^/]+)?$/]
const BROWSER = [
  /^src\/lib\/client(?:-|\.)/, /^src\/lib\/web\//, /^src\/lib\/settings(?:-|\.)/, /^src\/lib\/session-affinity/,
  /^src\/lib\/.*-client-prelude\.js$/, /^src\/lib\/vision-model-visibility-boundary(?:-main)?\.js$/,
  'src/lib/guide-vision-toggle-highlight.js', 'src/lib/remote-settings-risk-confirmation.js',
  'src/lib/v2-settings-ia-integration.js', 'src/lib/vision-capability-benchmark-client.js',
  'src/lib/vision-exact-check-client.js', 'src/lib/vision-routing-settings-prelude.js',
  /^scripts\/.*browser.*\.mjs$/, 'scripts/dsh-preview-mixed-attachment-paste-smoke.mjs',
  /^tests\/.*(?:browser|client|settings).*\.test\.js$/,
  'tests/clipboard-image-paste-compat.test.js', 'tests/issue-367-remote-session-inject.test.js',
  /^tests\/issue-284-(?:model-visibility|vision-selection-effort)\.test\.js$/,
]
const HOST = [
  'src/entry.js', 'src/index.js', 'package.json', 'pnpm-lock.yaml', 'cordis.patch.yml',
  /^src\/lib\/dsh-/, /^src\/lib\/runtime-composition\.js$/, /^src\/lib\/public-entry\.js$/,
  /^src\/lib\/vision-provider-transport\.(?:js|ts)$/, /^src\/lib\/http-compat\.js$/, /^src\/lib\/pi-ai-/,
  /^src\/lib\/session-vision-/, /^src\/lib\/session-turn-resolver\.js$/, /^src\/lib\/image-offload-compat\.(?:js|ts)$/, /^src\/lib\/web-capability-boundary\.js$/,
]
const WINDOWS = [
  'src/lib/windows-desktop-capture.js', 'src/lib/tesseract-exec-compat.js',
  'tests/qa-screenshot-runtime.test.js', 'tests/tesseract-node24-boot.test.js',
  '.github/workflows/adversarial-compat-hardening.yml',
]
const RESOURCE = [
  'src/lib/image-resource-governor.ts', 'src/lib/pixel-diff-stream.js', 'src/lib/vision-artifact-store.js',
  /^src\/lib\/artifact-/, /^tests\/large-image-resource-/, /^tests\/image-resource-governor\.test\.js$/,
  'scripts/image-resource-stress.mjs', '.github/workflows/resource-stress.yml',
]
const NATIVE = [
  'src/lib/native-image-coexistence.js', /^tests\/native-image-coexistence\.test\.js$/,
  /^tests\/issue-289-native-nonintervention\.test\.js$/,
]
const ROUTING_META = [
  /^\.github\//, 'package.json', 'pnpm-lock.yaml', 'scripts/ci-impact-classifier.mjs',
  /^tests\/bundle-defaults\.test\.js$/,
]

const failClosedImpact = (reason) => ({
  files: [], docsOnly: false, core: true, browser: true, host: true, windows: true, resource: true, native: true, full: true, reasons: [reason], contractPlan: allPlan(reason),
})

function classifyLegacyImpact(paths) {
  const normalized = paths.map((value) => String(value))
  const inputBytes = normalized.reduce((total, value) => total + Buffer.byteLength(value, 'utf8') + 1, 0)
  if (normalized.length > MAX_CI_IMPACT_PATHS || inputBytes > MAX_CI_IMPACT_INPUT_BYTES) {
    return failClosedImpact('change-set exceeds classifier budget: fail closed')
  }
  const files = [...new Set(normalized)].sort()
  if (files.length === 0) return failClosedImpact('empty-change-set: fail closed')
  const unsafe = files.filter((path) => path === '' || /[\u0000-\u001f\u007f]/.test(path)
    || path.startsWith('/') || path.startsWith('./') || path === '..' || path.startsWith('../') || path.includes('/../'))
  if (unsafe.length > 0) return failClosedImpact('unsafe changed path encoding: fail closed')

  const docsOnly = files.every((path) => matches(path, DOCS))
  const result = {
    files,
    docsOnly,
    core: !docsOnly,
    browser: files.some((path) => matches(path, BROWSER)),
    host: files.some((path) => matches(path, HOST)),
    windows: files.some((path) => matches(path, WINDOWS)),
    resource: files.some((path) => matches(path, RESOURCE)),
    native: files.some((path) => matches(path, NATIVE)),
    full: false,
    reasons: [],
  }

  if (docsOnly) {
    result.reasons.push('documentation-only change')
    return result
  }

  const known = (path) => matches(path, [...DOCS, ...BROWSER, ...HOST, ...WINDOWS, ...RESOURCE, ...NATIVE, ...ROUTING_META])
  const unknown = files.filter((path) => !known(path))
  if (files.some((path) => matches(path, ROUTING_META))) result.reasons.push('CI/package routing metadata changed')
  if (unknown.length) result.reasons.push(`unclassified paths fail closed: ${unknown.join(', ')}`)
  result.full = result.reasons.length > 0
  return result
}

export function classifyCiImpact(paths) {
  const legacy = classifyLegacyImpact(paths)
  return { ...legacy, contractPlan: classifyContractPlan(paths) }
}

export function classifyCiImpactJsonLines(input) {
  const text = String(input ?? '')
  if (Buffer.byteLength(text, 'utf8') > MAX_CI_IMPACT_INPUT_BYTES) {
    return failClosedImpact('change-set input exceeds classifier budget: fail closed')
  }
  const lines = text.split(/\r?\n/).filter((line) => line !== '')
  if (lines.length > MAX_CI_IMPACT_PATHS) {
    return failClosedImpact('change-set exceeds classifier path budget: fail closed')
  }
  const paths = []
  try {
    for (const line of lines) {
      const value = JSON.parse(line)
      if (typeof value !== 'string') throw new TypeError('changed-file entry must be a JSON string')
      paths.push(value)
    }
  } catch {
    return failClosedImpact('invalid JSON-lines changed-file input: fail closed')
  }
  return classifyCiImpact(paths)
}

async function main() {
  let stdin = ''
  let inputBytes = 0
  let oversized = false
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    inputBytes += Buffer.byteLength(chunk, 'utf8')
    if (inputBytes > MAX_CI_IMPACT_INPUT_BYTES) {
      oversized = true
      break
    }
    stdin += chunk
  }
  const result = oversized
    ? failClosedImpact('change-set input exceeds classifier budget: fail closed')
    : process.argv.includes('--json-lines')
      ? classifyCiImpactJsonLines(stdin)
      : classifyCiImpact(stdin.split(/\r?\n/).filter((line) => line !== ''))
  process.stdout.write(`${JSON.stringify(result)}\n`)
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) {
    const fs = await import('node:fs/promises')
    const plan = result.contractPlan ?? allPlan('missing plan')
    const flags = ALL_CONTRACTS.map(key => `| ${key} | ${plan.contracts.includes(key) ? 'run' : 'skip candidate'} |`).join('\n')
    await fs.appendFile(summary, `## CI impact classifier (shadow mode)\n\nNo jobs are skipped from this result yet.\n\n| Gate | Shadow decision |\n| --- | --- |\n${flags}\n\nLegacy broad decision: ${result.full ? 'full' : 'scoped'}; proposed mode: ${plan.mode}.\n\nReason: ${plan.reason}\n`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
