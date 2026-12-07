# CI convergence stage 5: protected active scheduling

This is a stacked candidate on stages 1–4 (#976). Do not merge it ahead of the prerequisite. No release, publication, branch-protection or repository settings change is authorized by this PR.

## Routing

The always-run CI job reads immutable base metadata through the existing read-only GitHub API classifier. New exemptions require the reviewed policy from the main base SHA, a matching Git blob hash, a complete bounded path list, and a valid versioned decision. A stacked PR or a base that predates this policy runs the full new lanes. Renames and incomplete change sets retain full verification; classifier errors fail the existing required checks.

The required contract (24.9.0) and contract (24.21.0) retain the existing core and three exact Host acceptance obligations. They now additionally require the actual selected Preview and OCR workflow outcomes. A selected lane must succeed, and an exempt lane must be skipped; missing, failed, cancelled or inconsistent results fail closed. No synthetic successful check is emitted.

| Change | Pinned Preview | OCR |
| --- | --- | --- |
| Non-runtime Markdown | skipped | skipped |
| Only the exact reviewed native downloader path (with optional OCR test files) | skipped | full real Desktop + native audit |
| Only the two exact OCR runtime test files (with optional Markdown) | skipped | runtime |
| OCR engines/routes, archive, quality or existing audit inputs | runs | full |
| Other production changes | runs | retains existing OCR applicability |
| CI/config/dependency changes or incomplete/invalid classification | runs | full |

The initial policy intentionally does not implement speculative import-graph exemptions. The existing broad Host-impact classifier remains unchanged. Other independent security and product workflows retain their current triggers. The prior standalone six-job exact-source workflow becomes manually replayable; its source contracts are already in the protected minimum/recommended Host matrix, with the missing RC1 modules overlay and eight release-family unit tests explicitly migrated to both exact-source matrices.

## Full qualification and release

The CI manual dispatch runs all newly routed lanes with verification-only OCR authority. This does not create any tag, package publication, public release or native resource export. Existing explicit owner export authorization remains separate and unchanged. Automatic main push keeps the previous protected Host behavior. The native audit continues to run actual public Desktop installation and the staged fixture when production OCR source changes; it is not safe to exempt these cases until equivalent real-machine acceptance is extracted.

## Rollout and verification

First accept #976, then review and rebase/retarget this PR. The initial stacked run deliberately cannot authorize skips from its own candidate. After an authorized merge, use exact-head ordinary PR observations to verify scoped routing and measure actual runner seconds. Check the repository ruleset against retired standalone job names before merging; existing required contract names remain unchanged. No observed overall speedup is asserted before CI measurements.
