# Development and qualification lanes

Use this workflow across routing, caching, OCR integration, settings, diagnostics and other feature development. It does not replace the required checks on a PR or the release pipeline.

| Lane | Trigger | Scope |
| --- | --- | --- |
| Quick | push to `dev/**` | build, generated-client check, typecheck, lint, complete DVR regression, real Chromium client interaction, Node 24.9 |
| Stage | push exact candidate to a new `review/host/**` branch | quick plus existing current exact-source Host qualification |
| Final | open/update PR | existing protected CI and all required applicable Host / platform checks |
| Release | existing authorized release process | unchanged |

Example: develop on `dev/<topic>`, batch changes, inspect quick results; once ready, stage the exact candidate on `review/host/<topic>-<sha>` or open the normal PR. Avoid keeping a PR open against the actively edited dev branch if the goal is to avoid duplicate runs. Do not treat a stage run as final release evidence. Use manual dispatch only where the workflow is available on the default branch; the push triggers work on the candidate branch itself.

## Initial audit and safety

- Core CI already has a trusted-base heavy-Host impact classifier and explicit fail-closed required contract checks. Those checks, names, Node versions and three exact Host qualification lanes remain unchanged.
- The original complete test script invoked `tests/release-package-content-identity.test.js` twice, directly and through `test:regression-closure`. Keep the closure's copy; all 234 unique test files remain in the combined suite as of the audited main commit.
- Exact Host gates dominate latency; recent UI run 46841886028 measured about 69s for DVR regression/Chromium, 5–8 minutes Web/Windows, and 17m33s macOS plus queueing. These are observations, not future runtime guarantees.
- Do not add a shared writable Host build cache to the gates that deliberately prohibit it (see ci-risk-posture.md). Any future build reuse must be reviewed separately, keyed by immutable Host source, OS/arch, toolchain and lockfile, isolated from untrusted PRs, and verified against a clean build. Do not change release or branch-protection policy to gain speed.
- No dependency or runtime changes. No changes to existing scheduled canaries, native OCR audit or publishing authorization.

## Closed-world manifest correction

The first quick run caught a genuine manifest-audit limitation: it counted only literal files in scripts.test, not the unconditional standalone closure command. Expand precisely that command in the existing audit and check its shape, duplicates and missing tests. Eight closure files were also imported by the manifest itself; remove those redundant imports because the closure executes each independently. Retain the two other compatibility imports. This preserves the same set of test files while removing nine redundant executions in total. The first new quick run failed before this correction; rerun the actual full suite.

## Current Host Web-only stage and dependency setup

Use `review/web/<topic>-<sha>` for a single exact Current Host Ubuntu build, bundle recompose, cold Vision toggle, mixed attachment and Settings lifecycle; `review/host/**` continues to request the complete Current Host qualification. The protected PR workflows remain the final gate. In Current, RC1 and reviewed Alpha browser jobs, use the pinned Playwright dependency dry-run and skip apt only when the command exits successfully and explicitly confirms all system dependencies are installed. Older CLI versions, missing packages or ambiguous results take the original signed apt install path. Always install the exact pinned Chromium; do not substitute runner Chrome for these formal lanes. Mock tests cover both paths and failure propagation; actual wall-clock benefit depends on the pinned CLI and runner image. The minimum Host's existing cache policy is unchanged. No cross-PR build cache added.

## Branch-isolated build reuse pilot

`review/web-cache/<topic>` is an opt-in stable development branch (push only). A normal `review/web/**`, protected PR, main, scheduled and release workflows never read this cache. Restore is exact-key only, bound to branch ref, exact reviewed Host commit, lockfile, recipe bytes, OS/arch, hosted image version, Node/pnpm, workspace and build environment. Clean source is required. Only generated Host output directories are cached, not npm credentials, Git metadata, node_modules, plugin candidates or installation packages. Verify the upstream client artifact digest/environment and run all four real Web lifecycle tests on every run, including hits. Save only after successful tests and clean-source/client-record recheck. No cache failure is reported as a successful Host test; an incompatible hit requires cold review/new recipe. A warm-run measurement is required before claiming benefit. The pilot is not a cross-PR trusted cache; formal Host gates retain their original no-shared-cache policy. This prototype is limited to Linux Web until demonstrated.

## Independent cold artifact-only benchmark

`review/web-artifacts/**` is an experimental uncached stage, not a protected or final gate. At reviewed DSH 0.2.2-rc.5 (`9c2670d`), the upstream `scripts/build.ts` documents `--scope artifacts` as emitting every runtime artifact, including native, Host, Desktop, Client and Web, with the public client build record. It omits only upstream aggregate test/script typechecking. Check the exact advertised package script before executing it, verify the client record, and run the same four real Web tests with the same pinned Chromium as the normal cold stage. Report measured Host build seconds. Do not use this scope for final validation, and do not mix it with the independent warm-cache experiment.
