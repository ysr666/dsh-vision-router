# CI convergence: stages 6–7 (first qualified migration)

Base: published v3.6.2, 62c0025cbf35c998a75ee39b825ab999869d3e2c. Continues #976 and #977; does not change runtime, release, native export, branch protection or upstream pins.

## Ownership migration

Retire 9 workflow files. The five automatic semantic/history workflows have no special runner, test environment or native platform obligations: both Linux Node versions already run the required default test. Move these 24 previously excluded tests into that suite, retaining every already-listed #865 test, existing default imports, and the closed-world manifest audit. Only browser and Linux screenshot environmental exclusions remain. The old independent matrix results are replaced by the existing protected two-Node test checks; the protected contract jobs still verify Host outcomes. Every PR remains unfiltered. On main, code changes retain CI; Markdown-only merges need not repeat a tested PR. Do not ignore non-Markdown files merely because they are in docs/. Full manual CI and Release remain independent. No claim of reduced wall clock until measured.

- tests/architecture-contract-baseline.test.js
- tests/capability-shadow-retirement.test.js
- tests/compat-inventory-completeness.test.js
- tests/core-vision-surface-parity.test.js
- tests/final-architecture-closure.test.js
- tests/presentation-convergence-parity.test.js
- tests/presentation-switch.test.js
- tests/session-runtime-core-wiring.test.js
- tests/session-vision-runtime-parity.test.js
- tests/vision-execution-order-apply.test.js
- tests/vision-execution-order-core-wiring.test.js
- tests/vision-execution-order-plan-parity.test.js
- tests/vision-execution-order.test.js
- tests/vision-routing-evidence-parity.test.js
- tests/vision-routing-runtime-parity.test.js
- tests/legacy-global-proxy-boundary.test.js
- tests/p2-exit-gate.test.js
- tests/session-surface-policy.test.js
- tests/session-vision-index.test.js
- tests/vision-artifact-store.test.js
- tests/vision-provider-transport.test.js
- tests/dsh-support-window.test.js
- tests/p3-entry-composition.test.js
- tests/p3-web-modularization.test.js

Four manual exact Alpha.3 entries are redundant with the existing callable/manual dsh-pinned-preview-contracts workflow: same immutable SHA, Provider/default vision, native lock and PTC, Subagent, three-platform workspace, and all three Chromium assertions. The historical workflow files remain at the immutable v3.6.2 commit for evidence. The active combined replay remains. No new permissions.

## Narrow version-only scheduling

The trusted base policy may skip Preview/OCR only when the complete changed path set is package.json plus non-runtime Markdown, both immutable API manifests parse, and their complete serialized contents differ only by a valid numeric version transition. The trusted Host classifier independently verifies its light verdict. Missing or invalid metadata, other package changes, lockfiles, unknown/control-plane paths, renames, stale refs, and manual full CI retain the existing conservative behavior. The first policy PR executes the prior main policy, so it cannot exempt itself. Required test and contract names, pack, sharp, dependency/security scans, and release verification remain unchanged.

## Second migration: historical entrypoints and one classifier

Retire six additional active entries (39 to 24 total). Four pre-floor manual workflows were already formally retired by the support-window policy (DSH 0.1.x / Node 22). Their exact definitions and evidence remain in [published v3.6.2 source](https://github.com/ysr666/dsh-vision-router/tree/62c0025cbf35c998a75ee39b825ab999869d3e2c/.github/workflows). The duplicate exact minimum/recommended replay is replaced by manual dispatch of those two existing Host gates, which retain the same immutable source pins, all three OSes, five source assertions and compatibility unit tests. Active cache integrity assertions now inspect the real minimum Host cache instead of retired browser workflows. The single trusted-base CI classifier reports the active schedule and semantic diagnostic plan in its step summary; the redundant read-only pull_request_target shadow entry is removed. No diagnostic becomes scheduling authority beyond the existing versioned policy.

- `ci-impact-shadow.yml`
- `dsh-alpha-source-contract.yml`
- `dsh-contract.yml`
- `alpha-browser-cold-toggle-smoke.yml`
- `dsh-preview-browser-smoke.yml`
- `native-multimodal-cold-resume.yml`

## Third migration: historical Issue and temporary development entrypoints

Move #881's exact Alpha.2 Settings jobs unchanged in substance into pinned Preview qualification. The trusted base scheduler selects the former exact trigger paths (root transport, its cases, Chromium setup, and Ubuntu archive helper); unknown/control-plane changes and old-base policy fallbacks keep the complete Preview lanes. Full manual CI retains both OSes. The exact upstream pin, Node version, authenticated Settings persistence, Windows injection and failure diagnostics are preserved. The protected contracts reject missing or inconsistent Alpha.2 scheduling evidence.

Merge the temporary Product UX workflow into Development validation. Preserve every legacy branch trigger and stage/final selection, exact Host pins, real Web/Desktop captures, Chinese font setup, screenshot retention, and independent dev/web/host tiers. The common quick lane retains all former extra tests through the required default suite, including the settings session cases imported by remote-settings-v2-contract.test.js. No UI capture is silently replaced by a synthetic test.

The candidate now contains 22 active workflow definitions (39 at v3.6.2). Remaining files represent active independent trigger schedules, security/publish authority boundaries, or distinct Host/platform environments; further changes require measured benefit, not an arbitrary count.

## Deliberately retained pending separate equivalence review

Fetch wrapper uses a distinct verified native pnpm bootstrap; HOL/Scorecard/Dependency Review remain independent. Browser, resource stress, adversarial platform checks, upstream canaries, unified development/UX and exact Host/preview/OCR workflows remain. Further consolidation must preserve platform/Host identities and verify trigger and permission parity, not merely hit a file-count target.

## Real UX qualification follow-up

The first unified visual review (49273377975) passed the complete development regression and both Desktop jobs, but the two Web jobs failed at the legacy Chinese exact-success fixture. The script is identical to published v3.6.2 (blob 98b9df89c2e6dd692749e3ffc08e39286fac31d3). The current client correctly suppresses unfingerprinted success for a known deployment. Read the actual selected candidate fingerprint from the authenticated read-only benchmark catalog and include it in the synthetic success response. Keep the existing visible verified-state assertion and all three intercepted provider POSTs, without changing the product or suppressing failures. The first convergence candidate's protected CI passed 39 jobs (one mutually exclusive OCR-runtime lane skipped), and all 12 PR workflows passed before this fixture correction; the corrected candidate still requires its own final CI and visual review.
