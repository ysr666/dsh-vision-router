import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { Config, SETTINGS_CONTRACT_REVISION } from '../entry.js'
import { Config as CoreConfig } from '../index.js'
import {
  GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE,
  injectGuideVisionToggleHighlight,
  unionGuideRects,
} from '../lib/guide-vision-toggle-highlight.js'

const bundlePatch = new URL('../cordis.patch.yml', import.meta.url)

test('installed bundle keeps the full vision tool schema stable by default', async () => {
  const text = await readFile(bundlePatch, 'utf8')
  assert.match(
    text,
    /- id: vision-router[\s\S]*?name: dsh-vision-router[\s\S]*?config:\s*\n\s+progressiveTools: false/,
  )
})

test('bundle re-enables its inserted row after HMR/shared-object mutation', async () => {
  const text = await readFile(bundlePatch, 'utf8')
  assert.match(
    text,
    /- insert:[\s\S]*?- id: vision-router[\s\S]*?name: dsh-vision-router[\s\S]*?progressiveTools: false[\s\S]*?\n- id: vision-router\s+name: dsh-vision-router\s+disabled: false/,
  )
})

test('bundle declares one large-image policy for admission and alpha canonical storage', async () => {
  const text = await readFile(bundlePatch, 'utf8')
  assert.match(
    text,
    /- id: attachment-local[\s\S]*?maxImageBytes: 20971520[\s\S]*?maxImagePixels: 100000000[\s\S]*?maxImageDimension: 10000[\s\S]*?normalizedImageMaxBytes: 20971520[\s\S]*?normalizedImageMaxPixels: 100000000[\s\S]*?normalizedImageMaxDimension: 10000/,
  )
})

test('public docs promise Host-canonical raster rather than uploader source-byte identity', async () => {
  const [en, zh] = await Promise.all([
    readFile(new URL('../README.md', import.meta.url), 'utf8'),
    readFile(new URL('../README.zh.md', import.meta.url), 'utf8'),
  ])

  assert.match(en, /Host-canonical image pixels on the vision model's side/)
  assert.match(en, /Host-persisted canonical image/)
  assert.match(en, /not preservation of the uploader's original encoded bytes/)
  assert.doesNotMatch(en, /original pixels on the vision model's side/)
  assert.doesNotMatch(en, /routing bridge — pixel-faithful/)
  assert.doesNotMatch(en, /adds raw-image routing/)

  assert.match(zh, /Host 规范化后的图像像素留在视觉模型侧/)
  assert.match(zh, /Host 持久化后的 canonical image/)
  assert.match(zh, /不是上传源文件编码字节逐字节不变/)
  assert.doesNotMatch(zh, /原图像素留在视觉模型侧/)
  assert.doesNotMatch(zh, /路由桥，像素保真/)
  assert.doesNotMatch(zh, /提供"原图直看"路由/)
})

test('public Config composition preserves the mature Core schema identity', () => {
  assert.equal(Config, CoreConfig)
})

test('public plugin config defaults progressive tools off', () => {
  assert.equal(Config({}).progressiveTools, false)
  assert.equal(Config({}).stableImageHistory, false)
  assert.equal(Config({}).stableImageHistoryNewSessions, true)
  assert.equal(Config({ stableImageHistoryNewSessions: false }).stableImageHistoryNewSessions, false,
    'an explicit user opt-out stays authoritative')
})

test('issue #865: legacy Core defaults cannot silently re-enable progressive schema changes', async () => {
  const source = await readFile(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /progressiveTools: z\.boolean\(\)\.default\(false\)/)
  assert.match(source, /const progressive = config\.progressiveTools === true/)
  assert.equal(Config({}).progressiveTools, false)
})

test('progressive tools remain an explicit opt-in', () => {
  assert.equal(Config({ progressiveTools: true }).progressiveTools, true)
})

test('entry contract exposes routing product semantics with Auto enabled and measurement disabled by default', () => {
  assert.equal(SETTINGS_CONTRACT_REVISION, 9)
  const defaults = Config({})
  assert.equal(defaults.routingMode, 'auto')
  assert.equal(Config({ routingMode: 'ordered' }).routingMode, 'ordered')
  assert.equal(defaults.routingPreference, 'balanced')
  assert.equal(defaults.backgroundBenchmarking, 'off')
  assert.equal(Config({ routingMode: 'auto', routingPreference: 'local' }).routingMode, 'auto')
  assert.equal(Config({ routingMode: 'auto', routingPreference: 'local' }).routingPreference, 'local')
  assert.equal(Config({ backgroundBenchmarking: 'local-free' }).backgroundBenchmarking, 'local-free')
  assert.equal(Config({ backgroundBenchmarking: 'all' }).backgroundBenchmarking, 'all')
  assert.equal(Config({ backgroundBenchmarking: 'off' }).backgroundBenchmarking, 'off')
  const schema = Config.toJSON()
  const fields = schema.refs[String(schema.uid)].dict
  assert.equal(Object.hasOwn(fields, 'capabilityRoutingShadow'), false)
  assert.equal(Object.hasOwn(fields, 'capabilityRoutingStrategy'), false)
})

test('public plugin config leaves the whole-turn vision budget unlimited by default', () => {
  assert.equal(Config({}).visionTurnBudgetMs, 0)
  assert.equal(Config({ visionTurnBudgetMs: 180000 }).visionTurnBudgetMs, 180000)
})

test('walkthrough step 1 combines the Vision toggle and model selector into one spotlight', () => {
  assert.deepEqual(
    unionGuideRects(
      { x: 100, y: 440, left: 100, top: 440, right: 220, bottom: 500, width: 120, height: 60 },
      { x: 236, y: 430, left: 236, top: 430, right: 760, bottom: 510, width: 524, height: 80 },
    ),
    { x: 100, y: 430, left: 100, top: 430, right: 760, bottom: 510, width: 660, height: 80 },
  )
  assert.match(GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE, /data-vr-step="step1"/)
  assert.match(GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE, /data-vision-router-mode-toggle/)
  assert.match(GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE, /vr-guide-spot-hole/)
  assert.match(GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE, /vr-guide-spot-ring/)

  const html = '<html><head></head><body></body></html>'
  const once = injectGuideVisionToggleHighlight(html)
  assert.equal(injectGuideVisionToggleHighlight(once), once)
  assert.equal((once.match(/data-vision-router-guide-toggle-highlight/g) ?? []).length, 1)
})

test('entry contract always exposes the local remote-settings permission and handshake', () => {
  assert.equal(SETTINGS_CONTRACT_REVISION, 9)
  assert.equal(Config({}).allowRemoteSettings, true)
  assert.equal(Config({ allowRemoteSettings: true }).allowRemoteSettings, true)
  assert.equal(Config({}).settingsContractRevision, 9)
})

test('entry contract exposes the custom depth tier to every settings entry point', () => {
  const defaults = Config({})
  assert.equal(defaults.visionDepth, 'standard')
  assert.equal(defaults.visionDepthMaxCalls, 0)

  const custom = Config({ visionDepth: 'custom', visionDepthMaxCalls: 7 })
  assert.equal(custom.visionDepth, 'custom')
  assert.equal(custom.visionDepthMaxCalls, 7)
})

test('release line stays on a single stable major package identity', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.name, 'dsh-vision-router')
  // One stable major per release line (2.x through v2.3.0, 3.x from v3.0.0 on):
  // a 0.x line or a prerelease-only identity is still refused.
  assert.match(pkg.version, /^(?:2|3)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
})

test('v2.0.0 ships curated release notes and the tag workflow consumes them first', async () => {
  const notes = await readFile(new URL('../docs/releases/v2.0.0.md', import.meta.url), 'utf8')
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')

  assert.match(notes, /^# v2\.0\.0$/m)
  assert.match(notes, /能力感知 Auto 路由 \/ Capability-aware Auto routing/)
  assert.match(notes, /真实验收与发布门禁 \/ Real-machine acceptance & release gates/)
  assert.match(workflow, /CURATED_NOTES="docs\/releases\/\$RELEASE_TAG\.md"/)
  assert.match(workflow, /cat "\$CURATED_NOTES" > release-notes\.md/)
})

test('manual Release workflow creates only the exact current-main package tag before publishing', async () => {
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')

  assert.match(workflow, /workflow_dispatch:/)
  assert.doesNotMatch(workflow, /\npush:\s*\n[\s\S]{0,120}tags:/, 'a pushed tag must never be a release entry point')
  assert.match(workflow, /target_sha:/)
  assert.match(workflow, /RELEASE_TAG: \$\{\{ inputs\.tag \}\}/)
  assert.match(workflow, /RELEASE_SHA: \$\{\{ inputs\.target_sha \}\}/)
  assert.match(workflow, /manual release target must be the exact current origin\/main HEAD/)
  // A released version is immutable and single-use: an existing tag is refused,
  // never "recovered". Re-dispatching a tag from a ref that is not the release
  // commit mints provenance for the wrong SourceRepositoryDigest, which is
  // exactly what the removed recovery branch used to allow.
  assert.match(workflow, /already exists at \$REMOTE_TAG_SHA\. A released version is immutable/)
  assert.doesNotMatch(workflow, /RELEASE_RECOVERY/)
  assert.doesNotMatch(workflow, /permitting recovery after main advanced/)
  assert.match(workflow, /SourceRepositoryDigest/)
  assert.match(workflow, /Run tests[\s\S]*Ensure immutable release tag exists at verified SHA/)
  assert.match(workflow, /Run tests[\s\S]*Verify generated browser source[\s\S]*pnpm client:check/)
  assert.match(workflow, /Verify release Host support policy[\s\S]*tests\/dsh-support-window\.test\.js/)
  assert.match(
    workflow,
    /Preflight exact packed contract before irreversible tag[\s\S]*npm pack --json[\s\S]*verify-packed-public-api\.mjs[\s\S]*release-registry-identity\.mjs inspect[\s\S]*Ensure immutable release tag exists at verified SHA/,
  )
  assert.match(workflow, /gh api[\s\S]*repos\/\$GITHUB_REPOSITORY\/git\/refs[\s\S]*refs\/tags\/\$RELEASE_TAG/)
  assert.match(workflow, /refusing to adopt or republish a pre-existing registry version/)
  assert.match(workflow, /REMOTE_TAG_SHA[\s\S]*\$RELEASE_SHA/)
  assert.match(workflow, /npm publish "\$PACKAGE_TARBALL" --tag "\$RELEASE_DIST_TAG" --provenance --access public/)
})

test('release workflow refuses stale README announcement bars and missing release notes', async () => {
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')
  // Documentation freshness is part of the release contract, not a warning:
  // both README bars must carry the released version and either curated notes
  // or a matching CHANGELOG section must exist.
  assert.ok(
    workflow.includes('^>[[:space:]]*\\[!WARNING\\]'),
    'release workflow must scope the freshness check to the top [!WARNING] announcement bar',
  )
  assert.match(
    workflow,
    /::error::\$f is missing a top \[!WARNING\] announcement bar mentioning \$\{EXPECTED_TAG\}; update the bar before releasing/,
  )
  assert.match(
    workflow,
    /::error::no curated release notes \(\$CURATED_NOTES\) and no CHANGELOG\.md section for \$EXPECTED_TAG/,
  )
  assert.doesNotMatch(workflow, /::warning::\$f does not yet mention/)
  assert.doesNotMatch(workflow, /::warning::no curated release notes/)
})

test('release workflow confines repository and publish write authority to the correct phases', async () => {
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')
  const verifyStart = workflow.indexOf('  verify:')
  const tagStart = workflow.indexOf('  tag:', verifyStart + 1)
  const publishStart = workflow.indexOf('  publish:', tagStart + 1)
  const releaseStart = workflow.indexOf('  github-release:', publishStart + 1)
  assert.ok(verifyStart > 0 && tagStart > verifyStart && publishStart > tagStart && releaseStart > publishStart)

  const verify = workflow.slice(verifyStart, tagStart)
  const tag = workflow.slice(tagStart, publishStart)
  const publish = workflow.slice(publishStart, releaseStart)
  const release = workflow.slice(releaseStart)

  assert.match(workflow, /^permissions: \{\}$/m)
  assert.match(verify, /permissions:[\s\S]*contents: read[\s\S]*artifact-metadata: write/)
  assert.doesNotMatch(verify, /contents: write|id-token: write|attestations: write/)
  assert.match(tag, /needs: verify[\s\S]*permissions:[\s\S]*contents: write/)
  assert.doesNotMatch(tag, /pnpm install|pnpm test|npm pack|npm publish/)
  assert.match(publish, /needs: \[verify, tag\][\s\S]*contents: read[\s\S]*actions: read[\s\S]*id-token: write/)
  assert.match(publish, /attestations: write/)
  assert.match(publish, /artifact-metadata: write/)
  assert.doesNotMatch(publish, /contents: write|pnpm install|pnpm build|npm pack/)
  assert.match(release, /needs: publish[\s\S]*permissions:[\s\S]*contents: write[\s\S]*actions: read/)
  assert.doesNotMatch(release, /id-token: write|attestations: write|artifact-metadata: write/)
  assert.doesNotMatch(workflow, /npm install --global/)
  assert.match(workflow, /NPM_CLI_SHA256: '[0-9a-f]{64}'/)
  assert.match(workflow, /sha256sum --check --strict/)
})

test('real Desktop E2E has bounded official Electron CI-only download recovery', async () => {
  const renderer = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  const retry = await readFile(new URL('../scripts/ci-electron-download-retry.mjs', import.meta.url), 'utf8')
  assert.match(renderer, /import \{ resolveCiElectronBinary \} from '\.\/ci-electron-download-retry\.mjs'/)
  assert.match(renderer, /await resolveCiElectronBinary\(desktopRequire\)/)
  assert.match(retry, /GITHUB_ACTIONS === 'true'/)
  assert.match(retry, /attempts = 6/)
  assert.match(retry, /attempts > 6/)
  assert.match(retry, /timeout: 65_000/)
  assert.match(retry, /official Electron install failed for a nontransient reason/)
  assert.match(retry, /no mirror fallback/)
  const alpha = await readFile(new URL('../.github/workflows/dsh-alpha-settings-host-gate.yml', import.meta.url), 'utf8')
  assert.match(alpha, /run: node \.\.\/dvr\/scripts\/dsh-desktop-e2e-watchdog\.mjs \.\.\/dvr\/scripts\/dsh-desktop-renderer-e2e\.mjs/)
})

test('release provenance binds the exact npm tarball before the write-token phase', async () => {
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')
  const publishStart = workflow.indexOf('  publish:')
  const releaseStart = workflow.indexOf('  github-release:', publishStart + 1)
  assert.ok(publishStart > 0 && releaseStart > publishStart)

  const publish = workflow.slice(publishStart, releaseStart)
  const release = workflow.slice(releaseStart)
  assert.match(workflow, /Preflight exact packed contract before irreversible tag[\s\S]*actions\/upload-artifact@[0-9a-f]{40} # v7\.0\.2[\s\S]*name: release-package-candidate/)
  assert.match(publish, /Rehydrate exact pre-tag package candidate[\s\S]*release-package-candidate[\s\S]*PRETAG_SHA1[\s\S]*PRETAG_SHA256/)
  assert.match(publish, /uses: actions\/attest@[0-9a-f]{40} # v4\.2\.2/)
  assert.match(publish, /subject-path: \$\{\{ steps\.package\.outputs\.tarball \}\}/)
  assert.match(publish, /PROVENANCE_NAME=\"\$\{PACKAGE_TARBALL\}\.intoto\.jsonl\"/)
  assert.match(publish, /gh attestation verify \"\$PACKAGE_TARBALL\"[\s\S]*--signer-workflow[\s\S]*--source-digest \"\$RELEASE_SHA\"[\s\S]*--deny-self-hosted-runners/)
  assert.match(publish, /PROVENANCE_BYTES[\s\S]*131072/)
  assert.match(publish, /uses: actions\/upload-artifact@[0-9a-f]{40} # v7\.0\.2[\s\S]*name: release-provenance[\s\S]*retention-days: 1/)
  assert.doesNotMatch(publish, /bundle_b64|base64 -w0/)
  assert.match(release, /gh run download \"\$GITHUB_RUN_ID\"[\s\S]*--name release-provenance/)
  assert.match(release, /release provenance handoff failed SHA-256 verification/)
  assert.match(release, /gh release create[\s\S]*\"\$PROVENANCE_NAME\"/)
  // Immutability applies the moment a release is published, so every asset must
  // be attached to a draft and verified before the release becomes public.
  assert.match(release, /Create immutable GitHub Release \(draft, attach, publish\)/)
  assert.ok(release.includes('RELEASE_CREATE_FLAGS=(--verify-tag --draft'),
    'a release must be created as draft even when arguments are assembled in an array')
  assert.ok(release.includes('gh release create "$RELEASE_TAG"'),
    'immutable release creation must use the verified tag')
  assert.match(release, /gh release upload "\$RELEASE_TAG"[\s\S]*"\$PACKAGE_TARBALL"[\s\S]*"\$PROVENANCE_NAME"[\s\S]*"SHA256SUMS\.txt"/)
  assert.match(release, /attached release tarball does not match the verified package SHA-256/)
  assert.match(release, /gh release edit "\$RELEASE_TAG" --draft=false --latest/)
  assert.match(release, /is still a draft after publish/)
  const draftIndex = release.indexOf('--draft')
  const uploadIndex = release.indexOf('gh release upload "$RELEASE_TAG"')
  const verifyIndex = release.indexOf('attached release tarball does not match')
  const publishIndex = release.indexOf('--draft=false --latest')
  assert.ok(
    draftIndex > 0 && uploadIndex > draftIndex && verifyIndex > uploadIndex && publishIndex > verifyIndex,
    'release assets must be attached and verified before the immutable release is published',
  )
})

test('PR workflows cancel superseded heads and Windows screenshot avoids pnpm setup', async () => {
  const { readdir } = await import('node:fs/promises')
  const workflowDir = new URL('../.github/workflows/', import.meta.url)
  const names = await readdir(workflowDir)

  for (const name of names.filter((entry) => entry.endsWith('.yml') || entry.endsWith('.yaml'))) {
    const source = await readFile(new URL(name, workflowDir), 'utf8')
    if (!source.includes('\n  pull_request:')) continue
    assert.match(source, /^concurrency:/m, `${name}: PR workflow must define concurrency`)
    assert.match(source, /github\.event\.pull_request\.number\s*\|\|\s*github\.ref/, `${name}: concurrency must be PR-scoped`)
    assert.match(source, /cancel-in-progress:\s*(?:true|\$\{\{\s*github\.event_name\s*==\s*['\"]pull_request['\"]\s*\}\})/, `${name}: superseded PR heads must actually cancel`)
  }

  const hardening = await readFile(new URL('../.github/workflows/adversarial-compat-hardening.yml', import.meta.url), 'utf8')
  const start = hardening.indexOf('  windows-node24-screenshot:')
  const end = hardening.indexOf('\n  linux-desktop-screenshot:', start)
  assert.ok(start >= 0 && end > start, 'Windows screenshot job anchors must remain explicit and ordered')
  const windows = hardening.slice(start, end)
  assert.match(windows, /timeout-minutes: 5/)
  assert.match(windows, /actions\/setup-node@/)
  assert.doesNotMatch(windows, /pnpm\/action-setup|pnpm install|cache: pnpm/)
})

test('workflow path filters follow canonical source ownership instead of generated package artifacts', async () => {
  const { access, readdir } = await import('node:fs/promises')
  const workflowDir = new URL('../.github/workflows/', import.meta.url)
  for (const name of (await readdir(workflowDir)).filter((entry) => entry.endsWith('.yml') || entry.endsWith('.yaml'))) {
    const source = await readFile(new URL(name, workflowDir), 'utf8')
    const triggerRegion = source.slice(0, source.indexOf('\nconcurrency:') >= 0 ? source.indexOf('\nconcurrency:') : source.indexOf('\njobs:'))
    for (const match of triggerRegion.matchAll(/^\s+- '([^']+)'\s*$/gm)) {
      const path = match[1]
      assert.notEqual(path === 'entry.js' || path === 'index.js' || path.startsWith('lib/'), true,
        `${name}: generated package artifact cannot own a workflow trigger: ${path}`)
      if (!path.startsWith('src/') || /[*?[\]]/.test(path)) continue
      await assert.doesNotReject(
        () => access(new URL(`../${path}`, import.meta.url)),
        `${name}: canonical workflow trigger must exist: ${path}`,
      )
    }
  }
})

test('CI impact classifier is bounded and fail-closed for trusted shadow input', async () => {
  const { classifyCiImpact, classifyCiImpactJsonLines, MAX_CI_IMPACT_INPUT_BYTES, MAX_CI_IMPACT_PATHS } = await import('../scripts/ci-impact-classifier.mjs')

  assert.equal(classifyCiImpact(['docs/doctor.md', 'README.md']).docsOnly, true)
  assert.equal(classifyCiImpact(['src/lib/windows-desktop-capture.js']).windows, true)
  assert.equal(classifyCiImpact(['src/lib/windows-desktop-capture.js']).full, false)
  assert.equal(classifyCiImpact(['src/lib/client.js']).browser, true)
  const sessionTurnResolver = classifyCiImpact(['src/lib/session-turn-resolver.js'])
  assert.equal(sessionTurnResolver.host, true)
  assert.equal(sessionTurnResolver.browser, false)
  assert.equal(sessionTurnResolver.full, false)
  assert.deepEqual(sessionTurnResolver.reasons, [])
  const imageOffloadCompat = classifyCiImpact(['src/lib/image-offload-compat.js'])
  assert.equal(imageOffloadCompat.host, true)
  assert.equal(imageOffloadCompat.browser, false)
  assert.equal(imageOffloadCompat.full, false)
  assert.deepEqual(imageOffloadCompat.reasons, [])
  const issue431 = classifyCiImpact([
    'src/lib/client-presentation-boundary-main.js',
    'src/lib/vision-model-visibility-boundary-main.js',
    'tests/issue-284-model-visibility.test.js',
    'tests/issue-284-vision-selection-effort.test.js',
  ])
  assert.equal(issue431.browser, true)
  assert.equal(issue431.host, false)
  assert.equal(issue431.full, false)
  assert.deepEqual(issue431.reasons, [])
  for (const path of [
    'src/lib/live-model-client-prelude.js',
    'src/lib/settings-ia-client-prelude.js',
    'src/lib/settings-limit-client-prelude.js',
    'src/lib/strict-live-model-client-prelude.js',
    'src/lib/vision-turn-budget-client-prelude.js',
    'src/lib/wrapper-scope-client-prelude.js',
    'scripts/dsh-preview-mixed-attachment-paste-smoke.mjs',
    'tests/clipboard-image-paste-compat.test.js',
    'tests/issue-367-remote-session-inject.test.js',
  ]) {
    const browserOnly = classifyCiImpact([path])
    assert.equal(browserOnly.browser, true, `${path}: browser boundary`)
    assert.equal(browserOnly.host, false, `${path}: not a Host boundary`)
    assert.equal(browserOnly.full, false, `${path}: known browser-scoped change`)
  }
  for (const path of [
    'src/lib/client-host-compat-prelude.js',
    'src/lib/guide-vision-toggle-highlight.js',
    'src/lib/remote-settings-risk-confirmation.js',
    'src/lib/settings-client-loader-lifecycle.js',
    'src/lib/settings-factory-lifecycle.js',
    'src/lib/settings-native-card-layout.js',
    'src/lib/v2-settings-ia-integration.js',
    'src/lib/vision-capability-benchmark-client.js',
    'src/lib/vision-exact-check-client.js',
    'src/lib/vision-routing-settings-prelude.js',
  ]) {
    const browserOnly = classifyCiImpact([path])
    assert.equal(browserOnly.browser, true, `${path}: audited browser boundary`)
    assert.equal(browserOnly.host, false, `${path}: not a Host boundary`)
    assert.equal(browserOnly.full, false, `${path}: browser-scoped change`)
  }
  assert.equal(classifyCiImpact(['package.json']).full, true)
  assert.deepEqual(classifyCiImpact(['package.json']).reasons, ['CI/package routing metadata changed'])
  assert.equal(classifyCiImpact(['src/lib/new-unknown-boundary.js']).full, true)
  assert.equal(classifyCiImpact([]).full, true)
  assert.equal(classifyCiImpact(Array(MAX_CI_IMPACT_PATHS + 1).fill('src/lib/client.js')).full, true)
  assert.equal(classifyCiImpact(['x'.repeat(MAX_CI_IMPACT_INPUT_BYTES + 1)]).full, true)

  assert.equal(classifyCiImpactJsonLines('\"docs/doctor.md\"\n\"README.md\"\n').docsOnly, true)
  assert.equal(classifyCiImpactJsonLines('\"docs/ok.md\\nREADME.md\"\n').full, true)
  assert.equal(classifyCiImpactJsonLines('{not-json}\n').full, true)
  assert.equal(classifyCiImpactJsonLines('42\n').full, true)
})

test('CI impact shadow executes only the trusted base classifier', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci-impact-shadow.yml', import.meta.url), 'utf8')

  assert.match(workflow, /pull_request_target:/)
  assert.match(workflow, /contents: read/)
  assert.match(workflow, /pull-requests: read/)
  assert.doesNotMatch(workflow, /contents: write|statuses: write|id-token: write|secrets\./)
  assert.equal(workflow.includes('BASE_SHA: ${{ github.event.pull_request.base.sha }}'), true)
  assert.doesNotMatch(workflow, /actions\/checkout@/)
  assert.doesNotMatch(workflow, /persist-credentials|path: trusted-base/)
  assert.doesNotMatch(workflow, /pull_request\.head/)
  assert.equal(workflow.includes('[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ ]]'), true)
  assert.doesNotMatch(workflow, /application\/vnd\.github\.raw/)
  assert.equal(workflow.includes('contents/scripts/ci-impact-classifier.mjs?ref=$BASE_SHA'), true)
  assert.equal(workflow.includes("test \"$(jq -r '.encoding' \"$RUNNER_TEMP/dvr-ci-impact-classifier.json\")\" = 'base64'"), true)
  assert.match(workflow, /base64 --decode/)
  assert.match(workflow, /CLASSIFIER_BYTES > 0 && CLASSIFIER_BYTES <= 65536/)
  assert.match(workflow, /EXPECTED_BLOB=.*jq -r '\.sha'/)
  assert.match(workflow, /ACTUAL_BLOB=.*git hash-object/)
  assert.equal(workflow.includes('\"$ACTUAL_BLOB\" = \"$EXPECTED_BLOB\"'), true)
  assert.match(workflow, /\.filename \| @json/)
  assert.equal(workflow.includes('node "$RUNNER_TEMP/dvr-ci-impact-classifier.mjs" --json-lines'), true)
  assert.match(workflow, /timeout-minutes: 2/)
})

test('security policy links reporters to enabled private vulnerability reporting', async () => {
  const policy = await readFile(new URL('../SECURITY.md', import.meta.url), 'utf8')
  assert.match(policy, /Private Vulnerability Reporting/)
  const reportingLine = policy.split('\n').find((line) => line.startsWith('Please use [GitHub **Private Vulnerability Reporting**]'))
  assert.equal(reportingLine, 'Please use [GitHub **Private Vulnerability Reporting**](https://github.com/ysr666/dsh-vision-router/security)')
  assert.match(policy, /Do \*\*not\*\* post exploit details/)
})


test('client prelude changes are classified heavy and trigger required rc5 Host gate', async () => {
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const rc5 = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const alpha = await readFile(new URL('../.github/workflows/dsh-alpha-source-contract.yml', import.meta.url), 'utf8')
  const { classifyHeavyHostImpact } = await import('../scripts/ci-heavy-host-impact.mjs')
  assert.match(ci, /uses: \.\/\.github\/workflows\/dsh-021-rc5-validation\.yml/)
  assert.match(rc5, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.match(rc5, /Run cold Vision toggle/)
  assert.match(alpha, /\n  workflow_dispatch:/)
  assert.doesNotMatch(alpha, /^  (?:pull_request|push):/m)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['src/lib/client-host-compat-prelude.js'] }).heavy, true)
})

test('audited client browser modules remain covered by the required rc5 Host gate', async () => {
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const rc5 = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const { classifyHeavyHostImpact } = await import('../scripts/ci-heavy-host-impact.mjs')
  assert.match(ci, /floor_qualification:[\s\S]*uses: \.\/\.github\/workflows\/dsh-021-rc5-validation\.yml/)
  for (const path of [
    'src/lib/client-host-compat-prelude.js',
    'src/lib/guide-vision-toggle-highlight.js',
    'src/lib/remote-settings-risk-confirmation.js',
    'src/lib/settings-client-loader-lifecycle.js',
    'src/lib/settings-factory-lifecycle.js',
    'src/lib/settings-native-card-layout.js',
    'src/lib/v2-settings-ia-integration.js',
    'src/lib/vision-capability-benchmark-client.js',
    'src/lib/vision-exact-check-client.js',
    'src/lib/vision-routing-settings-prelude.js',
    'src/lib/web/benchmark-panel.js',
  ]) assert.equal(classifyHeavyHostImpact({ changedPaths: [path] }).heavy, true, path)
  assert.match(rc5, /alpha-browser-cold-toggle-smoke\.mjs/)
  assert.match(rc5, /Run cold Vision toggle/)
})

test('model visibility changes require minimum Host real browser validation', async () => {
  const source = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const { classifyHeavyHostImpact } = await import('../scripts/ci-heavy-host-impact.mjs')
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['src/lib/client-host-compat-prelude.js'] }).heavy, true)
  assert.match(ci, /needs: \[test, host_impact, floor_qualification, recommended_qualification, host_qualification, preview_qualification, ocr_runtime_qualification, ocr_full_qualification\]/)
  assert.match(source, /Run cold Vision toggle/)
  assert.match(source, /name: real Host \+ Chromium/)
})
test('release runtime exposes one benchmark UI and no production v2 acceptance control surface', async () => {
  const entry = await readFile(new URL('../entry.js', import.meta.url), 'utf8')
  const runtimeComposition = await readFile(new URL('../lib/runtime-composition.js', import.meta.url), 'utf8')
  const settingsClient = await readFile(new URL('../lib/client.settings.js', import.meta.url), 'utf8')
  const webComposition = await readFile(new URL('../lib/web/index.js', import.meta.url), 'utf8')
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

  const releaseSurface = `${entry}\n${runtimeComposition}\n${settingsClient}\n${webComposition}`
  assert.doesNotMatch(releaseSurface, /installExactVisionTestClient/)
  assert.doesNotMatch(releaseSurface, /installV2AcceptanceService/)
  assert.doesNotMatch(releaseSurface, /createV2ExecutionAcceptanceObserver/)
  assert.doesNotMatch(releaseSurface, /installVisionRoutingPreviewService/)
  assert.match(entry, /applyVisionRuntimeComposition/)
  assert.match(runtimeComposition, /installVisionWebIntegration/)
  assert.match(settingsClient, /function BenchmarkDialog\(/)
  assert.match(settingsClient, /function useBenchmarkStore\(/)
  assert.doesNotMatch(webComposition, /benchmarkPanel|routingSection|settingsController/)
  assert.doesNotMatch(settingsClient, /MutationObserver|document\.querySelector\(/)
  assert.equal(pkg.bin['dsh-vision-router'], './lib/repair-cli.js')
  assert.equal(Object.prototype.hasOwnProperty.call(pkg.bin, 'dsh-vision-router-acceptance'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(pkg.scripts, 'test:acceptance:v2'), false)
  for (const path of [
    '../lib/v2-acceptance-cli.js',
    '../lib/v2-acceptance-service.js',
    '../lib/v2-execution-acceptance-observer.js',
    '../lib/vision-backend-smoke-test-client.js',
    '../lib/vision-backend-smoke-test.js',
    '../lib/vision-routing-preview-service.js',
  ]) {
    await assert.rejects(readFile(new URL(path, import.meta.url)), (error) => error?.code === 'ENOENT')
  }
})


test('branch-protected CI qualifies minimum, recommended, and latest real Host boundaries', async () => {
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const rc5 = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const rc1 = await readFile(new URL('../.github/workflows/dsh-022-rc1-host-gate.yml', import.meta.url), 'utf8')
  const alpha = await readFile(new URL('../.github/workflows/dsh-alpha-source-contract.yml', import.meta.url), 'utf8')
  assert.match(ci, /\n  pull_request:/)
  assert.match(ci, /uses: \.\/\.github\/workflows\/dsh-021-rc5-validation\.yml/)
  assert.match(ci, /uses: \.\/\.github\/workflows\/dsh-022-rc1-host-gate\.yml/)
  assert.match(ci, /uses: \.\/\.github\/workflows\/dsh-current-host-gate\.yml/)
  assert.doesNotMatch(ci, /uses: \.\/\.github\/workflows\/dsh-022-rc3-host-gate\.yml/)
  const currentHost = await readFile(new URL('../.github/workflows/dsh-current-host-gate.yml', import.meta.url), 'utf8')
  assert.match(currentHost, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.doesNotMatch(currentHost, /^  (?:pull_request|push):/m)
  assert.match(currentHost, /9c2670d3bce5275e0d1610272958121af87787bb/)
  assert.match(rc5, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.match(rc1, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.doesNotMatch(rc5, /^  (?:pull_request|push):/m)
  assert.doesNotMatch(rc1, /^  (?:pull_request|push):/m)
  assert.match(rc1, /Node 24 Desktop renderer lifecycle/)
  assert.match(alpha, /\n  workflow_dispatch:/)
  assert.doesNotMatch(alpha, /^  (?:pull_request|push):/m)
  assert.match(rc1, /Run cross-platform DVR release-family compatibility unit contracts/)
  assert.match(rc5, /Run cross-platform DVR release-family compatibility unit contracts/)
})

test('rc5 live browser carriers are preserved under protected CI reuse', async () => {
  const source = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(source, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.match(ci, /floor_qualification:[\s\S]*dsh-021-rc5-validation\.yml/)
  assert.match(source, /real Host \+ Chromium/)
  assert.match(source, /Run cold Vision toggle/)
})
test('archived alpha.4 forensic browser job retains immutable build-cache integrity', async () => {
  const cacheSha = '55cc8345863c7cc4c66a329aec7e433d2d1c52a9'
  const cases = [
    ['alpha-browser-cold-toggle-smoke.yml', 'dsh-alpha', 'Build exact alpha web runtime', 'Run cold Vision toggle against real Host and Chromium'],
  ]
  for (const [name, root, buildName, smokeName] of cases) {
    const source = await readFile(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')
    assert.match(source, new RegExp(`actions/cache/restore@${cacheSha}`), `${name}: restore must use pinned cache v6.1.0`)
    assert.match(source, new RegExp(`actions/cache/save@${cacheSha}`), `${name}: save must use the same pinned cache action`)
    assert.doesNotMatch(source, /restore-keys:/, `${name}: build cache must use exact keys only`)
    assert.match(source, /KEY="dsh-web-v4-\$\{RUNNER_OS\}-node24\.9-pnpm11\.7\.0-\$\{DSH_SHA\}-\$\{LOCK_SHA\}-\$\{TREE_SHA\}"/)
    assert.match(source, /DSH_SHA="\$\(git rev-parse HEAD\)"/)
    assert.match(source, /LOCK_SHA="\$\(sha256sum pnpm-lock\.yaml/)
    assert.match(source, /TREE_SHA="\$\(git ls-tree -r --full-tree HEAD/)
    assert.match(source, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && steps\.dsh-build-cache\.outputs\.cache-hit != 'true'/)
    assert.match(source, new RegExp(`- name: ${buildName}\\n\\s+if: steps\\.dsh-build-cache\\.outputs\\.cache-hit != 'true'`))
    assert.match(source, new RegExp(`${root}/lib[\\s\\S]*${root}/packages/\\*/\\*/lib[\\s\\S]*${root}/vendor/\\*/lib[\\s\\S]*${root}/apps/\\*/lib[\\s\\S]*${root}/apps/web/dist[\\s\\S]*${root}/\\.dsh-build`))

    const install = source.indexOf('pnpm install --frozen-lockfile')
    const restore = source.indexOf('Restore trusted DSH web build cache')
    const build = source.indexOf(`- name: ${buildName}`)
    const save = source.indexOf('Save trusted DSH web build cache from main')
    const chromium = source.indexOf('Install Chromium for DSH Playwright')
    const smoke = source.indexOf(smokeName)
    assert.ok(install >= 0 && restore > install && build > restore && save > build && chromium > save && smoke > chromium,
      `${name}: cache may skip only DSH build; dependency install, Chromium, and real Host smoke stay live`)
  }
})

test('DSH build caches retain native JS entrypoints and binaries as one complete build surface', async () => {
  const workflows = [
    'dsh-preview-browser-smoke.yml',
    'alpha-browser-cold-toggle-smoke.yml',
  ]

  for (const name of workflows) {
    const source = await readFile(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')
    const cacheBlocks = [...source.matchAll(/path: \|\n((?:\s{12}[^\n]+\n)+)\s{10}key:/g)]
      .map(([, block]) => block)
      .filter(block => block.includes('/.dsh-build'))
    assert.ok(cacheBlocks.length > 0, `${name}: expected at least one DSH build cache block`)
    for (const block of cacheBlocks) {
      assert.match(block, /native\/system\/packages\/\*\/lib/, `${name}: cache must retain @deepseek-ai/node-addon-system JS entrypoints`)
      assert.match(block, /native\/system\/packages\/\*\/bin/, `${name}: cache must retain platform native binaries`)
    }
  }

})

test('Desktop renderer E2E drives the Vision onboarding through the account-owned Settings launcher', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /exerciseVisionOnboardingSettingsPath\(page\)/)
  assert.match(source, /phase === 'menu' \|\| phase === 'nav'/)
  assert.match(source, /getByRole\('menuitem', \{ name: \/设置\|Settings\/i \}\)/)
  assert.match(source, /\[data-vr-guide-target="vision-backend"\]/)
  assert.doesNotMatch(source, /dismissVisionOnboarding/,
    'real Desktop coverage must exercise the onboarding path instead of skipping it')
})

test('issue #684 Desktop renderer captures bounded Host selection and button state evidence on timeout', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /path: '\/dvr-e2e-model-selections'/)
  assert.match(source, /event\?\.type === 'model\/selection'/)
  assert.match(source, /latest: selections\.slice\(-8\)/)
  const auditSource = await readFile(new URL('../scripts/dsh-desktop-toggle-stability.mjs', import.meta.url), 'utf8')
  assert.match(auditSource, /history\.length > 48/)
  assert.match(source, /window\.__dvrDesktopToggleAudit/)
  assert.match(source, /readHostModelSelections\(authenticatedHostUrl\)/)
  assert.match(source, /hostSelections=\$\{JSON\.stringify\(hostSelections\)\}/)
  assert.match(source, /buttonHistory=\$\{JSON\.stringify\(buttonHistory\)\}/)
  assert.match(source, /const deadline = Date\.now\(\) \+ 30_000/)
  assert.equal((source.match(/await toggle\.click\(\)/g) ?? []).length, 2,
    'diagnostics must not add hidden selection retries or extra toggle clicks')
})

test('issue #684 real Desktop validates its forensic Host event probe on successful two-way toggles', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /const selectionProbe = await readHostModelSelections\(authenticatedHostUrl\)/)
  assert.match(source, /const committedSession = selectionProbe\.sessions\.find/)
  assert.match(source, /event\?\.provider === expectedProviders\[index\]/)
  assert.match(source, /event\.model === 'desktop-text'/)
  assert.match(source, /await waitForSettledVisionState\(initialPressed, 'return transition'\)/)
  assert.equal((source.match(/await toggle\.click\(\)/g) ?? []).length, 2,
    'the positive control must not add extra clicks or retries')
})

test('issue #684 forensics observes Host next and a bounded browser directory snapshot', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /next: modelSelectionSummary\(state\.pending \?\? state\.lastUsed\)/,
    'Host stateOf returns raw pending/lastUsed; derive the wire next instead of reading nonexistent state.next')
  assert.match(source, /assert\.equal\(committedSession\.projected\?\.next\?\.provider/,
    'real alpha.2 Desktop must positive-control the reconstructed wire next')
  assert.match(source, /scope\.sessions\.list\(\)\.slice\(-8\)/)
  assert.match(source, /function readClientModelDirectory\(page\)/)
  assert.match(source, /depth < 64/, 'browser directory lookup must be bounded')
  assert.match(source, /groupCount: Array\.isArray\(state\?\.groups\)/)
  assert.match(source, /hasError: typeof state\?\.error === 'string'/)
  assert.ok(source.includes('clientDirectory=${JSON.stringify(clientDirectory)}'),
    'a failure must carry the sanitized client snapshot alongside Host evidence')
  assert.match(source, /assert\.equal\(clientDirectory\.available, true/,
    'a successful Desktop toggle must positive-control the browser probe')
  assert.doesNotMatch(source, /error: state\?\.error|groups: state\?\.groups|sessionId: directory\.sessionId/,
    'never serialize raw error or directory internals')
})

test('issue #684 Desktop logs bounded client directory transitions without raw errors', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  const tracer = await readFile(new URL('../scripts/dsh-desktop-toggle-stability.mjs', import.meta.url), 'utf8')
  assert.match(source, /page\.evaluate\(installDesktopModelSelectionTrace\)/)
  assert.match(source, /clientTransitions=\$\{JSON\.stringify\(clientTransitions\)\}/)
  assert.match(source, /clientTransitions\.some/)
  assert.match(tracer, /directory\.store\.subscribe\(\(\) => record\('store-update'\)\)/)
  assert.match(tracer, /history\.length > 64/)
  assert.match(tracer, /errorCode/)
  assert.doesNotMatch(tracer, /error: current\?\.error|message: current\?\.error/,
    'model selection trace may retain error code, never full Host error string')
  assert.equal((source.match(/await toggle\.click\(\)/g) ?? []).length, 2)
})

test('Desktop renderer E2E waits for each Vision selection transaction to settle', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /const toggledPressed = initialPressed === 'true' \? 'false' : 'true'/,
    'the real Host check must exercise the opposite state regardless of its persisted initial mode')
  const stabilitySource = await readFile(new URL('../scripts/dsh-desktop-toggle-stability.mjs', import.meta.url), 'utf8')
  assert.match(source, /page\.evaluate\(installDesktopVisionToggleAudit\)/)
  assert.match(source, /waitForSettledVisionState = async \(expected, direction, minimumMs = 300\)/, 'the default continuous readiness interval remains 300ms')
  assert.match(source, /__dvrDesktopToggleAudit\?\.stableFor\(target, minimumMs\)/)
  assert.match(source, /totalSelections\(selectionProbe\) - totalSelections\(beforeToggleSelections\), 2/)
  assert.match(stabilitySource, /new MutationObserver/)
  assert.match(stabilitySource, /attributeFilter: \['aria-pressed', 'aria-busy', 'aria-disabled', 'disabled'\]/)
  assert.match(stabilitySource, /childList: true/)
  assert.doesNotMatch(source, /page\.waitForTimeout\(300\)/, 'two endpoint samples cannot establish uninterrupted readiness')
  const firstToggle = source.indexOf("await waitForSettledVisionState(toggledPressed, 'first transition')")
  const secondClick = source.indexOf('await toggle.click()', firstToggle)
  const restored = source.indexOf("await waitForSettledVisionState(initialPressed, 'return transition')", secondClick)
  assert.match(source, /window\.__dvrDesktopToggleAudit\?\.stableFor\(target, minimumMs\)/,
    'the first toggle must remain continuously actionable before the second click')
  assert.match(source, /const deadline = Date\.now\(\) \+ 30_000/,
    'continuous ready-state checks must have a single bounded deadline')
  assert.match(source, /waitForSettledVisionState\(initialPressed, 'initial ready baseline', 1000\)/,
    'the test must wait for a stable initial model directory before toggling')
  assert.match(source, /observed=\$\{JSON\.stringify\(observed\)\}/,
    'failed transitions must emit bounded button-state evidence')
  assert.ok(firstToggle >= 0 && secondClick > firstToggle && restored > secondClick,
    'the second click must wait for the first Host-owned selection to become interactive')
})

test('Desktop E2E diagnostic files persist only fixed summaries of Host network evidence', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.match(source, /function fileSafeCoreProbe\(probe\)/)
  assert.match(source, /coreProbe: fileSafeCoreProbe\(lastCoreProbe\)/)
  assert.match(source, /runtimePackageEvidence: fileSafeRuntimePackageEvidence\(runtimePackageEvidence\)/)
  assert.match(source, /failureState: fileSafeFailureState\(failureState\)/)
  assert.match(source, /functionalVisionTurn: fileSafeTurnEvidence\(textEvidence, visionEvidence\)/)
  assert.doesNotMatch(source, /writeFileSync\(diagnosticPath,[^\n]*JSON\.stringify\(failure/,
    'raw failure objects may contain Host response bodies and must never be persisted')
  assert.doesNotMatch(source, /writeFileSync\(diagnosticPath,[^\n]*JSON\.stringify\(lastCoreProbe/,
    'raw Host probe responses must remain console-only')
  const fileFailureStart = source.indexOf('const fileFailure = {')
  const fileFailureEnd = source.indexOf('try { writeFileSync(diagnosticPath', fileFailureStart)
  assert.ok(fileFailureStart >= 0 && fileFailureEnd > fileFailureStart)
  const persistedFailureShape = source.slice(fileFailureStart, fileFailureEnd)
  assert.doesNotMatch(persistedFailureShape, /\berror\s*:/,
    'persisted failure diagnostics must not carry arbitrary thrown/network error text')
  assert.doesNotMatch(persistedFailureShape, /\bcoreProbe\s*:\s*lastCoreProbe\b/,
    'persisted failure diagnostics must project rather than copy Host probe data')
})

test('heavy Host classifier skips only version-only curated release metadata', async () => {
  const { classifyHeavyHostImpact } = await import('../scripts/ci-heavy-host-impact.mjs')
  const base = { name: 'dsh-vision-router', version: '2.2.5', peerDependencies: { dsh: '^0.2.0' } }
  const release = { ...base, version: '2.2.6' }

  assert.deepEqual(
    classifyHeavyHostImpact({ changedPaths: ['package.json', 'docs/releases/v2.2.6.md'], basePackage: base, headPackage: release }),
    { heavy: false, reason: 'release metadata only: package version + curated notes' },
  )
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['package.json'], basePackage: base, headPackage: release }).heavy, false)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['docs/releases/v2.2.6.md'], basePackage: base, headPackage: release }).heavy, false)


  // Both skipped and required paths are adversarially characterized.
  for (const path of ['docs/compatibility/dsh-0.2.2-rc3-audit.md', 'docs/architecture/dsh-support-window.md', 'README.md', 'README.zh.md', 'CHANGELOG.md']) {
    assert.equal(classifyHeavyHostImpact({ changedPaths: [path] }).heavy, false, path)
  }
  for (const path of ['docs/generated.js', 'docs/fixtures/settings.yaml', 'src/lib/client.js', 'scripts/ci-heavy-host-impact.mjs', '.github/workflows/ci.yml', 'tests/bundle-defaults.test.js']) {
    assert.equal(classifyHeavyHostImpact({ changedPaths: [path] }).heavy, true, path)
  }
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['README.md', 'src/lib/client.js'] }).heavy, true)
  // A rename out of src/ is a deletion PLUS an addition under --no-renames.
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['src/runtime.js', 'docs/runtime.md'] }).heavy, true)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['package.json', 'docs/compatibility/release.md'], basePackage: base, headPackage: release }).heavy, false)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['package.json', 'README.md'], basePackage: base, headPackage: base }).heavy, true)

  const peerChanged = { ...release, peerDependencies: { dsh: '>=0.2.0-rc.1 <0.3.0-0' } }
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['package.json'], basePackage: base, headPackage: peerChanged }).heavy, true)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['package.json', 'src/lib/dsh-settings-017-compat.js'], basePackage: base, headPackage: release }).heavy, true)
  assert.equal(classifyHeavyHostImpact({ changedPaths: ['.github/workflows/dsh-current-host-gate.yml'], basePackage: base, headPackage: release }).heavy, true)
  assert.equal(classifyHeavyHostImpact({ changedPaths: [], basePackage: base, headPackage: release }).heavy, true)
})

test('active rc5 Host gates rely on protected caller impact; rc1 uses isolated immutable source', async () => {
  const rc5 = await readFile(new URL('../.github/workflows/dsh-021-rc5-validation.yml', import.meta.url), 'utf8')
  const rc1 = await readFile(new URL('../.github/workflows/dsh-022-rc1-host-gate.yml', import.meta.url), 'utf8')
  assert.match(rc5, /\non:\n  workflow_call:\n  workflow_dispatch:/)
  assert.doesNotMatch(rc5, /classify heavy Host impact|needs\.impact\.outputs|git fetch --no-tags origin "\$BASE_SHA"/)
  for (const job of ['exact-source', 'real-host-browser', 'windows-desktop-host'])
    assert.ok(rc5.includes('  ' + job + ':\n'))
  assert.match(rc5, /actions\/cache\/restore@/)
  assert.match(rc5, /actions\/cache\/save@/)
  assert.doesNotMatch(rc5, /restore-keys:/)
  assert.match(rc5, /DSH_EXPECTED_VERSION: 0\.2\.1-rc\.5/)
  assert.match(rc5, /DSH_CONNECTION_ORDERING_EXPECTED: minimal-connection-ordering/)
  assert.match(rc1, /DSH_CONNECTION_ORDERING_EXPECTED: minimal-connection-ordering/)
  assert.match(rc1, /66491b05e3f05ad35bcdd4f6cd7ed26041d9e3db/)
  assert.doesNotMatch(rc1, /actions\/cache\/restore@/)
  assert.doesNotMatch(rc1, /actions\/cache\/save@/)
})

test('issue #865 separates additional native Desktop clicks from frozen legacy toggle diagnostic', async () => {
  const source = await readFile(new URL('../scripts/dsh-desktop-renderer-e2e.mjs', import.meta.url), 'utf8')
  assert.equal((source.match(/await toggle\.click\(\)/g) ?? []).length, 2)
  assert.equal((source.match(/await nativeToggle\.click\(\)/g) ?? []).length, 2)
  assert.match(source, /nativeClicksAfter - nativeClicksBefore, 2/)
  assert.match(source, /assert\.deepEqual\(enabled, before,/)
  assert.match(source, /assert\.deepEqual\(disabled, before,/)
  assert.match(source, /await waitNative\('false'\)/)
})


test('semantic CI shadow plan includes dependency closure and never authorizes unknown skips', async () => {
  const { CI_CONTRACTS, classifyContractPlan, classifyCiImpactJsonLines } = await import('../scripts/ci-impact-classifier.mjs')
  const all = Object.keys(CI_CONTRACTS).sort()
  for (const contract of Object.values(CI_CONTRACTS)) {
    assert.ok(contract.gates.length)
    for (const dependency of contract.requires) assert.ok(Object.hasOwn(CI_CONTRACTS, dependency))
  }
  const ocr = classifyContractPlan(['src/lib/native-ocr-download.js', 'tests/optional-local-ocr.test.js'])
  assert.equal(ocr.mode, 'scoped')
  for (const required of ['core', 'ocrRuntime', 'transport', 'settings', 'host', 'resources']) assert.ok(ocr.contracts.includes(required))
  assert.ok(!ocr.contracts.includes('ocrProvenance'))
  const native = classifyContractPlan(['src/lib/native-ocr-canary.js'])
  assert.ok(native.contracts.includes('ocrRuntime'))
  assert.ok(native.contracts.includes('ocrProvenance'))
  assert.ok(native.contracts.includes('package'))
  assert.deepEqual(classifyContractPlan(['docs/architecture/doctor.md']).contracts, ['core'])
  for (const paths of [[], ['docs/fixture.js'], ['src/index.js'], ['.github/workflows/ci.yml'], ['package.json'], ['src/lib/native-ocr-download.js', 'new-module.js'], ['../unsafe'], ['docs//fake.md'], [null]]) {
    const plan = classifyContractPlan(paths)
    assert.equal(plan.mode, 'full')
    assert.deepEqual(plan.contracts, all)
  }
  assert.deepEqual(classifyCiImpactJsonLines('null\n').contractPlan.contracts, all)
  const scoped = ['src/lib/native-ocr-download.js', 'src/lib/session-turn-resolver.js', 'src/lib/settings-ia-client-prelude.js']
  for (const left of scoped) for (const right of scoped) {
    const one = classifyContractPlan([left])
    const two = classifyContractPlan([left, right])
    assert.ok(one.contracts.every(name => two.contracts.includes(name)), 'adding a changed path cannot remove obligations')
    assert.deepEqual(two.contracts, classifyContractPlan([right, left]).contracts)
    for (const name of two.contracts) {
      assert.ok(CI_CONTRACTS[name].requires.every(dep => two.contracts.includes(dep)))
    }
  }
})

test('preview consolidation retains every old exact contract and the three platform workspace obligations', async () => {
  const directory = new URL('../.github/workflows/', import.meta.url)
  const combined = await readFile(new URL('dsh-pinned-preview-contracts.yml', directory), 'utf8')
  for (const file of ["dsh-023-alpha3-provider-authority.yml","dsh-023-alpha3-tool-registry.yml","dsh-023-alpha3-subagent-vision.yml","dsh-023-alpha3-workspace-artifact.yml"]) {
    await assert.rejects(readFile(new URL(file, directory)), { code: 'ENOENT' })
  }
  for (const command of ['alpha3-provider-authority-host.mjs', 'alpha3-default-vision-host.mjs', 'issue-865-ptc-prefix-host.mjs', 'alpha3-continuable-subagent-vision-host.mjs', 'alpha3-workspace-artifact-host.mjs']) {
    assert.ok(combined.includes('../dvr/scripts/' + command), command)
  }
  assert.match(combined, /workflow_dispatch:/)
  assert.match(combined, /pnpm run build:native-system/)
  for (const contract of ['alpha3-child-vision-browser.e2e.ts', 'client-package-specifiers.e2e.ts', 'alpha-browser-cold-toggle-smoke.mjs']) {
    assert.ok(combined.includes(contract))
  }
  assert.match(combined, /preview-linux-contracts:[\s\S]*runs-on: ubuntu-latest/)
  assert.match(combined, /os: \[macos-latest, windows-latest\]/)
  assert.match(combined, /841f76d3c51966375ebed9b25512ebce4ac02079/)
  assert.match(combined, /steps\.native-lock\.outcome == 'success'/)
  assert.doesNotMatch(combined, /continue-on-error: true/)
})

test('OCR runtime contracts are independently callable and native export authority stays separate', async () => {
  const runtime = await readFile(new URL('../.github/workflows/native-ocr-runtime-contracts.yml', import.meta.url), 'utf8')
  const audit = await readFile(new URL('../.github/workflows/native-ocr-clean-audit.yml', import.meta.url), 'utf8')
  assert.match(runtime, /workflow_call:/)
  assert.match(runtime, /workflow_dispatch:/)
  assert.match(runtime, /runs-on: windows-latest/)
  assert.match(runtime, /tests\/optional-local-ocr\.test\.js/)
  assert.match(runtime, /quality\/test-native-ocr-desktop-acceptance\.mjs/)
  assert.doesNotMatch(runtime, /EXPORT BOTH NPM OCR PACKAGES|npm publish|contents: write|id-token: write/)
  assert.match(audit, /windows-uninstall-probe:[\s\S]*uses: \.\/\.github\/workflows\/native-ocr-runtime-contracts\.yml/)
  assert.match(audit, /EXPORT BOTH NPM OCR PACKAGES/)
  assert.doesNotMatch(audit, /github\.event\.pull_request\.head|ref: \$\{\{ needs\.export-authorization/)
  assert.doesNotMatch(runtime, /ref: \$\{\{ inputs\.source_sha/)
  assert.match(runtime, /OCR_RUNTIME_SOURCE_REF_MISMATCH/)
  assert.match(audit, /cancel-in-progress: true/)
  await assert.rejects(readFile(new URL('../.github/workflows/native-ocr-owner-export.yml', import.meta.url)), {code: 'ENOENT'})
  assert.match(audit, /conversion:[\s\S]*needs: \[export-authorization, windows-uninstall-probe\]/)
  assert.match(audit, /crt-reconstruction:[\s\S]*needs: \[export-authorization, windows-uninstall-probe\]/)
})

test('Host preparation is a shared read-only action with the original build and verification commands', async () => {
  const action = await readFile(new URL('../.github/actions/dsh-host-prepare/action.yml', import.meta.url), 'utf8')
  assert.match(action, /pnpm install --frozen-lockfile --ignore-scripts\s+pnpm build\s+pnpm build:check/)
  assert.match(action, /LEFTHOOK: '0'\s+run: pnpm install --frozen-lockfile/)
  assert.doesNotMatch(action, /actions\/cache|contents: write|npm publish/)
  for (const name of ['dsh-021-rc5-validation.yml', 'dsh-022-rc1-host-gate.yml', 'dsh-current-host-gate.yml', 'dsh-alpha-source-contract.yml', 'dsh-pinned-preview-contracts.yml']) {
    const workflow = await readFile(new URL('../.github/workflows/' + name, import.meta.url), 'utf8')
    assert.match(workflow, /uses: \.\/dvr\/\.github\/actions\/dsh-host-prepare/)
    assert.match(workflow, /kind: dvr/)
    assert.match(workflow, /kind: host/)
  }
})


test('CI cost report distinguishes measured runner time, skipped and unfinished jobs', async () => {
  const { summarizeJobs } = await import('../scripts/ci-cost-report.mjs')
  const report = summarizeJobs([
    { status: 'completed', conclusion: 'success', started_at: '2026-12-01T00:00:00Z', completed_at: '2026-12-01T00:01:30Z',
      steps: [{ name: 'Build candidate', conclusion: 'success' }] },
    { status: 'completed', conclusion: 'skipped' },
    { status: 'queued' },
    { status: 'completed', conclusion: 'failure' },
  ])
  assert.equal(report.jobs, 4)
  assert.equal(report.completed, 2)
  assert.equal(report.runnerSeconds, 90)
  assert.equal(report.missingTiming, 1)
  assert.equal(report.skipped, 1)
  assert.equal(report.unfinished, 1)
  assert.equal(report.prepareSteps, 1)
})


test('same-run runtime artifact handoff rejects wrong identities, extra files and corrupted bytes before restore', async () => {
  const { stageRuntimeArtifact, restoreRuntimeArtifact } = await import('../scripts/ci-dvr-runtime-artifact.mjs')
  const { mkdtemp, mkdir, writeFile, readFile: read, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = await mkdtemp(join(tmpdir(), 'dvr-ci-artifact-'))
  try {
    const repoRoot = join(root, 'repo'), artifactRoot = join(root, 'artifact')
    await mkdir(join(repoRoot, 'src/lib'), { recursive: true })
    await mkdir(join(repoRoot, 'lib'), { recursive: true })
    for (const path of ['entry.js', 'index.js', 'lib/file.ts']) await writeFile(join(repoRoot, 'src', path), 'source')
    for (const path of ['entry.js', 'index.js', 'lib/file.js', 'lib/client.activation.js']) await writeFile(join(repoRoot, path), 'built:' + path)
    const ids = { repoRoot, artifactRoot, sourceSha: 'a'.repeat(40), runId: '1', attempt: '2' }
    assert.equal(await stageRuntimeArtifact(ids), 4)
    await writeFile(join(repoRoot, 'entry.js'), 'local sentinel')
    await assert.rejects(restoreRuntimeArtifact({ ...ids, sourceSha: 'b'.repeat(40) }), /identity/)
    await assert.rejects(restoreRuntimeArtifact({ ...ids, attempt: '3' }), /identity/)
    await writeFile(join(artifactRoot, 'tree/lib/extra.js'), 'extra')
    await assert.rejects(restoreRuntimeArtifact(ids), /surface/)
    await rm(join(artifactRoot, 'tree/lib/extra.js'))
    await rm(join(artifactRoot, 'tree/lib/client.activation.js'))
    await assert.rejects(restoreRuntimeArtifact(ids), /surface/)
    assert.equal(await read(join(repoRoot, 'entry.js'), 'utf8'), 'local sentinel')
    await writeFile(join(artifactRoot, 'tree/lib/client.activation.js'), 'tampered activation')
    await assert.rejects(restoreRuntimeArtifact(ids), /integrity/)
    await writeFile(join(artifactRoot, 'tree/lib/client.activation.js'), 'built:lib/client.activation.js')
    await writeFile(join(artifactRoot, 'tree/index.js'), 'tampered')
    await assert.rejects(restoreRuntimeArtifact(ids), /integrity/)
    assert.equal(await read(join(repoRoot, 'entry.js'), 'utf8'), 'local sentinel')
    await writeFile(join(artifactRoot, 'tree/index.js'), 'built:index.js')
    await writeFile(join(repoRoot, 'lib/obsolete.js'), 'obsolete')
    await rm(join(repoRoot, 'lib/client.activation.js'))
    assert.equal(await restoreRuntimeArtifact(ids), 4)
    assert.equal(await read(join(repoRoot, 'lib/client.activation.js'), 'utf8'), 'built:lib/client.activation.js')
    assert.equal(await read(join(repoRoot, 'entry.js'), 'utf8'), 'built:entry.js')
    await assert.rejects(read(join(repoRoot, 'lib/obsolete.js')), { code: 'ENOENT' })
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('same-run artifact reuse keeps platform checks, original fallback and read-only authority', async () => {
  const action = await readFile(new URL('../.github/actions/dsh-host-prepare/action.yml', import.meta.url), 'utf8')
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(action, /runner\.os == 'Linux'/)
  assert.match(action, /steps\.runtime-artifact\.outcome == 'success'/)
  assert.match(action, /steps\.runtime-artifact\.outcome != 'success'/)
  assert.match(action, /ci-dvr-runtime-artifact\.mjs restore[^\n]+\n\s+pnpm build:check/)
  const artifactName = 'dvr-host-runtime-' + '$' + '{{ github.sha }}-' + '$' + '{{ github.run_attempt }}'
  assert.ok(ci.includes(artifactName))
  assert.ok(action.includes(artifactName))
  assert.doesNotMatch(action, /run-id:|github-token:|actions\/cache/)
  for (const name of ['dsh-021-rc5-validation.yml', 'dsh-022-rc1-host-gate.yml', 'dsh-current-host-gate.yml']) {
    const workflow = await readFile(new URL('../.github/workflows/' + name, import.meta.url), 'utf8')
    assert.equal((workflow.match(/reuse-dvr:/g) ?? []).length, 3)
  }
})


test('active CI schedule retains native Desktop qualification for all production OCR changes', async () => {
  const { classifyActiveSchedule, classifyCiImpactJsonLines } = await import('../scripts/ci-impact-classifier.mjs')
  const verdict = paths => {
    const plan = classifyActiveSchedule(paths)
    assert.equal(plan.version, 1)
    return [plan.preview, plan.ocr]
  }
  assert.deepEqual(verdict(['docs/architecture/doctor.md']), [false, 'none'])
  assert.deepEqual(verdict(['src/lib/native-ocr-download.js']), [false, 'full'])
  assert.deepEqual(verdict(['tests/optional-local-ocr.test.js']), [false, 'runtime'])
  assert.deepEqual(verdict(['tests/native-ocr-tar-reader.test.js', 'docs/doctor.md']), [false, 'runtime'])
  for (const path of ['src/lib/optional-ocr-routes.js', 'src/lib/optional-ocr-engines.js',
    'src/lib/native-ocr-archive.js', 'quality/native-ocr-candidate-build.py',
    'quality/test-native-ocr-clean-download.py', 'scripts/install-native-ocr.mjs',
    'scripts/dsh-desktop-renderer-e2e.mjs', 'tests/native-ocr-provenance.test.js',
    'package.json', 'pnpm-lock.yaml', 'config/dsh-current-host-pin.json',
    '.github/workflows/ci.yml', 'scripts/ci-impact-classifier.mjs', '.gitattributes']) {
    assert.deepEqual(verdict([path]), [true, 'full'], path)
  }
  assert.deepEqual(verdict(['src/lib/client.js']), [true, 'none'])
  assert.deepEqual(verdict(['src/lib/unknown-module.js']), [true, 'none'])
  assert.deepEqual(verdict(['src/lib/native-ocr-download.js', 'src/lib/client.js']), [true, 'full'])
  assert.deepEqual(verdict(['tests/optional-local-ocr.test.js', 'src/lib/client.js']), [true, 'full'])
  for (const paths of [[], [null], ['../unsafe'], ['docs//bad.md'], Array(101).fill('docs/doctor.md')]) {
    assert.deepEqual(verdict(paths), [true, 'full'])
  }
  assert.equal(classifyCiImpactJsonLines('null\n').activeSchedule.ocr, 'full')
  const basePackage = { name: 'dvr', version: '3.6.2', dependencies: { x: '1' } }
  const headPackage = { ...basePackage, version: '3.6.3' }
  const changed = ['package.json', 'README.md', 'docs/releases/v3.6.3.md']
  const metadata = { basePackage, headPackage }
  const plan = classifyCiImpactJsonLines(changed.map(path => JSON.stringify(path)).join('\n'), metadata).activeSchedule
  assert.deepEqual([plan.preview, plan.ocr], [false, 'none'])
  for (const candidate of [undefined, {}, { ...metadata, headPackage: basePackage }, { ...metadata, headPackage: { ...headPackage, dependencies: { x: '2' } } }, { ...metadata, headPackage: { ...headPackage, version: 'bad' } }, { ...metadata, headPackage: [] }]) {
    const result = classifyActiveSchedule(changed, candidate)
    assert.deepEqual([result.preview, result.ocr], [true, 'full'])
  }
  for (const path of ['pnpm-lock.yaml', 'src/index.js', '.github/workflows/ci.yml', 'docs/executable.mjs']) {
    const result = classifyActiveSchedule([...changed, path], metadata)
    assert.deepEqual([result.preview, result.ocr], [true, 'full'])
  }
})

test('protected CI owns active preview and OCR routing without export authorization', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const preview = await readFile(new URL('../.github/workflows/dsh-pinned-preview-contracts.yml', import.meta.url), 'utf8')
  const audit = await readFile(new URL('../.github/workflows/native-ocr-clean-audit.yml', import.meta.url), 'utf8')
  const old = await readFile(new URL('../.github/workflows/dsh-alpha-source-contract.yml', import.meta.url), 'utf8')
  assert.match(preview, /workflow_call:/)
  assert.doesNotMatch(preview, /^  pull_request:/m)
  assert.doesNotMatch(audit, /^  pull_request:/m)
  assert.match(workflow, /preview_qualification:[\s\S]*?uses: \.\/\.github\/workflows\/dsh-pinned-preview-contracts\.yml/)
  assert.match(workflow, /ocr_runtime_qualification:[\s\S]*?uses: \.\/\.github\/workflows\/native-ocr-runtime-contracts\.yml/)
  assert.match(workflow, /ocr_full_qualification:[\s\S]*?uses: \.\/\.github\/workflows\/native-ocr-clean-audit\.yml[\s\S]*?verification_only: true/)
  assert.match(workflow, /contents\/scripts\/ci-impact-classifier\.mjs\?ref=\$BASE_SHA/)
  assert.match(workflow, /git hash-object "\$RUNNER_TEMP\/stage5-policy\.mjs"/)
  assert.match(audit, /if \[\[ "\$VERIFY_ONLY" == true \]\]; then[\s\S]*?authorized=no[\s\S]*?exit 0/)
  assert.match(audit, /EXPORT BOTH NPM OCR PACKAGES/)
  assert.match(old, /workflow_dispatch:/)
  assert.doesNotMatch(old, /^  (?:pull_request|push):/m)
  for (const name of ['dsh-021-rc5-validation.yml', 'dsh-022-rc1-host-gate.yml']) {
    const current = await readFile(new URL('../.github/workflows/' + name, import.meta.url), 'utf8')
    assert.match(current, /scripts\/dsh-alpha-source-contract\.mjs/)
    assert.match(current, /scripts\/dsh-peer-admission-contract\.mjs/)
    assert.match(current, /scripts\/dsh-proxy-egress-contract\.mjs/)
    assert.match(current, /scripts\/dsh-web-modules-overlay-contract\.mjs/)
    assert.match(current, /scripts\/dsh-web-connection-overlay-contract\.mjs/)
    for (const file of ['adapter-prepare-call-compat', 'alpha1-client-host-compat', 'alpha1-settings-factory-lifecycle',
      'alpha1-browser-lifecycle-integration', 'alpha1-web-auth-boundary', 'attachment-admission-policy',
      'clipboard-image-paste-compat', 'client-presentation-boundary']) {
      assert.ok(current.includes('tests/' + file + '.test.js'), name + ': ' + file)
    }
  }
})

test('legacy guide toggle highlighter owns viewport work only during an actual step-1 prompt', () => {
  const listeners = new Map(), frames = new Map()
  let nextFrame = 0, queries = 0, observer
  const prompt = { isConnected:true, matches:selector=>selector.includes('step1') }
  const window = {
    addEventListener(name,fn){listeners.set(name,fn)},
    removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name)},
    requestAnimationFrame(fn){frames.set(++nextFrame,fn);return nextFrame},
    cancelAnimationFrame(id){frames.delete(id)},
  }
  const document = {body:{},querySelector(){queries++;return null}}
  class MutationObserver {constructor(fn){observer=fn} observe(){} disconnect(){}}
  vm.runInNewContext(GUIDE_VISION_TOGGLE_HIGHLIGHT_PRELUDE,{window,document,MutationObserver})
  assert.equal(queries,1)
  assert.equal(listeners.size,0)
  for(let i=0;i<200;i++)observer([{addedNodes:[{matches:()=>false,querySelector:()=>null}]}])
  assert.equal(frames.size,0,'unrelated Settings DOM churn must not request a guide frame')
  assert.equal(queries,1,'idle path must not scan the document')
  observer([{addedNodes:[prompt]}])
  assert.equal(listeners.has('scroll'),true)
  assert.equal(listeners.has('resize'),true)
  assert.equal(frames.size,1)
  listeners.get('scroll')()
  assert.equal(frames.size,1,'active viewport work is frame-coalesced')
  prompt.isConnected=false
  observer([{removedNodes:[prompt],addedNodes:[]}])
  assert.equal(listeners.size,0)
  assert.equal(frames.size,0,'leaving the guide cancels queued work')
})

test('bounded regular-file reads validate the open handle and actual bytes', async () => {
  const { readBoundedRegularFile } = await import('../scripts/read-bounded-regular-file.mjs')
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = await mkdtemp(join(tmpdir(), 'dvr-bounded-read-'))
  try {
    const path = join(root, 'input')
    await writeFile(path, 'hello')
    assert.equal((await readBoundedRegularFile(path, 5)).toString(), 'hello')
    await assert.rejects(readBoundedRegularFile(path, 4), /bound/)
    await assert.rejects(readBoundedRegularFile(root, 10))
    await writeFile(path, '')
    assert.equal((await readBoundedRegularFile(path, 0)).length, 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
