# Trunk-based development and CI qualification

Main is the sole long-lived development and release-ready branch. Short-lived candidate branches and PRs are not an alternate release line. Formal release still requires separate owner authorization.

| Stage | Scope |
| --- | --- |
| Local / push to dev/** | Complete DVR regression, client artifacts, typecheck, lint and Chromium interaction on Node 24.9 |
| Optional review/web/** | One exact reviewed Current Host build, bundle recompose, cold Vision toggle, mixed attachment and Settings lifecycle |
| Optional review/host/** | Full Current Host qualification |
| PR | Existing protected two-Node tests, all applicable exact Host gates, cross-platform, package and specialist security checks |
| main / release | Existing main and explicitly authorized release policy |

Use the same short-lived development branch as the PR head; review refs are disposable and may be deleted after evidence is retained. A development success never substitutes for a required PR check. During active editing before a PR is opened, use the dev branch quick lane. After a PR opens, the protected PR gate remains authoritative.

## Changes in this PR

- Remove nine redundant default-suite file executions (one direct duplicate, eight compatibility imports). The closed-world test manifest counts the exact unconditional regression-closure invocation, still rejects missing and duplicate tests, and retains remaining compatibility imports.
- The three heavy exact Host calls wait for both core Node test jobs to succeed. The required contract jobs use always() and explicitly reject non-success core results, even on documentation-only PRs. A skipped heavy Host lane after a failed core is not qualification. All existing job names, Host versions, OS matrices, test commands and release/security gates are retained. This shifts failure detection earlier; a green PR may wait an additional core-test interval.
- Optional single-Host Web stage retains all four real lifecycle checks. The Chromium helper uses the exact pinned Playwright and only skips apt after an explicit successful dependency-readiness signal; the actual tested runner used the original full-install fallback. No savings are claimed for that helper.
- Keep formal Host browser setup unchanged. No shared Host build cache, no artifact-only upstream build in this PR. The isolated cache pilot saved outputs but missed after the hosted image changed; artifact-only cold build showed no clear overall improvement. These are experiments, not delivery gates.
- The quick and Web lanes were observed on the previous candidate (67s and 5m03s respectively; later variants also passed). Re-run on this exact candidate. No guaranteed timings.

## Security and merge policy

No change to branch protection configuration, required status names, upstream pins, PR permissions, release authorization, or existing native OCR/security gates. Read-only token, immutable action pins, no shared build cache on the new lane. Existing classifier uses trusted base source and fails closed. See ci-risk-posture.md.
