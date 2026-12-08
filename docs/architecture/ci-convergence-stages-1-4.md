# CI architecture convergence — stages 1–4

Status: staged candidate; **no impact-based skips or branch-protection changes**. Required `test (24.9.0)`, `test (24.21.0)`, `contract (24.9.0)` and `contract (24.21.0)` remain real jobs. The minimum, recommended and current Host contracts retain their full existing acceptance logic.

## Baseline and measurement

PR [#972](https://github.com/ysr666/dsh-vision-router/pull/972), head `b705b290385dddf0ebe068d2d9a1bd6f09c6405d`, had 18 PR workflow runs. The user-provided check panel showed 85 checks (71 successful, 3 in progress, 9 queued, 2 expected), not 85 distinct test cases. Checks that have not yet been created and skipped jobs are not executed runner work.

| Lane | Full job count observed in historical/current run |
| --- | ---: |
| Protected CI (historical #930, run 47688698200) | 28 |
| Exact floor-source replay (47863897325) | 6 |
| Fetch wrapper composition (47863896737) | 6 |
| Alpha.3 Provider, PTC, Subagent, Workspace (47863897006, 47863897528, 47863897567, 47863897313) | 7 |
| Native OCR clean audit (47863897128, partial snapshot) | 5 created, more may follow |
| P2 Data Boundary (47863896998) | 8 |

The protected test and contract jobs each install dependencies and build/check runtime artifacts. The three exact Host workflows each repeat DVR and Host preparation in source, browser and Windows Desktop job definitions (10 common preparation pairs including standalone exact-source replay). The preview Linux Provider, PTC, Subagent and Workspace jobs repeat identical DVR build and Host install steps. Provider, PTC and Subagent also build the same native Session lock separately.

Use raw GitHub Actions metadata to measure latest-attempt runner seconds, completed/skipped/unfinished jobs and named preparation steps for the exact head:

    node scripts/ci-cost-report.mjs ysr666/dsh-vision-router b705b290385dddf0ebe068d2d9a1bd6f09c6405d

Runner seconds sum job execution intervals, exclude waiting for a runner, and are not a billing estimate. The current connector snapshot omitted job timestamps, so no elapsed-time or cost reduction is claimed here.

## Contract inventory and shadow policy

`scripts/ci-impact-classifier.mjs` exports `CI_CONTRACTS` and `classifyContractPlan`. The ten groups express obligations and transitive dependencies; the exact reviewed path allowlist is intentionally narrow. Unknown paths, workflow changes, dependency metadata, malformed inputs and oversized sets require the full plan. Adding paths cannot remove obligations. This is a reviewed dependency map, not yet a generated complete import graph.

The trusted shadow workflow reads only immutable base classifier bytes and complete PR file metadata. Head/base identity changes, renames and incomplete lists cannot authorize a scoped decision. The shadow result never controls actual test dispatch. The first PR necessarily runs the previous base classifier in the trusted shadow; candidate tests verify the new classifier independently. After the candidate lands, compare shadow decisions against actual exact-head outcomes before considering stage 5.

## Migrated preview and OCR obligations

The new `dsh-pinned-preview-contracts.yml` retains the immutable alpha.3 source SHA. Four old automatic preview workflows are now manual historical replay entries. Their commands remain in the new ordinary PR lane: one Linux job for Provider authority, durable new-Session initialization, PTC, Subagent and workspace publication (separate processes); one macOS and one Windows workspace job; one actual Chromium job with all three previous checks and evidence artifacts. 7 previous jobs become 4; no loss of platform or script coverage is intended. A new upstream pin needs its own acceptance; alpha.4 is not asserted to satisfy these exact scripts merely because it is newer.

`native-ocr-runtime-contracts.yml` is independently callable, read-only and checks Windows uninstall, archive handling and Desktop preflight without model reconstruction or resource export. The existing clean audit still calls it at its previously authorized source SHA, and keeps all existing trigger paths, model conversion, CRT and worker reconstruction and owner-only export checks. Stage 5 may schedule the runtime lane independently; this change does not exempt download fixes from the native audit yet.

## Shared preparation and trust boundary

`dsh-host-prepare` extracts identical build/install commands into one local composite action. All current stable Host lanes and the consolidated preview lane use it; pinned Host identities, actual tests, per-platform dependencies and existing cache authority remain. Linux preview contracts reuse the same checked-out/build workspace only within their single job. There is no cross-run or privileged artifact reuse. The required Linux Node 24.9 test job stages the generated runtime tree with a bounded exact file inventory, SHA-256 manifest, checkout SHA, run ID and attempt. Protected Linux Host jobs restore only the same-run artifact and independently install dependencies and execute build:check. Missing download (including failed-jobs-only reruns) falls back to the original full local build; a received artifact with a mismatched identity, file surface or digest fails closed. Windows and macOS retain their original local builds until cross-platform byte parity is measured. No dependency directories, native binaries or publication artifacts are handed off. The protected test/contract commands and all three Host qualification matrices remain unchanged.

## Exit gates

- Protected checks retain names and fail-closed semantics.
- Candidate runs all original assertions and required platform roles; old preview replay remains available.
- No new release, export, publish, permissions or credential authority.
- Compare exact-head CI job counts, runner seconds and results before/after. Do not infer runtime reduction from job count alone.
- Stage 5 is a separate decision: no shadow result may yet skip a required gate.
