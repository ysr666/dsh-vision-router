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

## Deliberately retained pending separate equivalence review

Issue #881 exact Alpha.2 still exercises a different immutable Host; fetch wrapper uses a distinct verified native pnpm bootstrap; HOL/Scorecard/Dependency Review remain independent. Browser, resource stress, adversarial platform checks, upstream canaries, development/UX and exact Host/preview/OCR workflows remain. The shadow classifier is retained until its complete diagnostic output is migrated or proven unnecessary. Further consolidation must preserve platform/Host identities and verify trigger and permission parity, not merely hit a file-count target.
