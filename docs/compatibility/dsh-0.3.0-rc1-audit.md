# DSH 0.3.0-rc.1 qualification evidence

Upstream release: [dsh-v0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1), published 2026-12-12 12:06 UTC; immutable source `bb6cdc38265d7e445b9ae6e18ff025cc918a9b87`. Prior reviewed alpha: `741a7ae1a55f760398cf93ae3fd9dbd97cb07e90`. The Git trees (not a truncated compare-file response) show 693 changed blob paths, including version and dependency metadata, Cordis/vendor changes, session-panel/subagent UI, removed experimental rewind bundle and CUA work. No direct implementation change was found in the compared core Session/LLM/attachment/boot and selected settings/web source paths. This is not evidence of runtime compatibility.

DVR v3.6.1 already admits the full 0.3.0 train with `>=0.2.1-rc.5 <0.3.1-0`, and upstream retains the `includePrerelease: true` evaluator. The RC requires Node `^24.22.3 || >=26.13.1` and pnpm 11.28.5. Floating stable/next Canaries previously used 24.21.0; align them with the current Host requirement without changing DVR's minimum.

The temporary qualification candidate reused the existing reviewed Alpha Host suite with separately reviewed immutable RC source. It is retained in Git history, not as an additional permanent workflow. The minimum, recommended, Current and Alpha roles remain unchanged; RC.1 is qualified as a candidate without promoting it to the recommended Host or replacing the Current pin in this change. No version bump, package publication or native resource changes.

## Actual evidence

- Exact DVR qualification candidate: `12a1928a786111df5e12560618697d0a16cad791`; all nine workflows completed successfully. The candidate has no product source or dependency changes relative to the published DVR 3.6.1 source.
- [RC Host qualification](https://github.com/ysr666/dsh-vision-router/actions/runs/48979448858): all six jobs succeeded — Linux, macOS and Windows exact source, real Chromium lifecycle, and Windows Desktop on Node 24.22.3 and 26.13.1. The macOS job also includes a real Desktop renderer lifecycle. This covers the suite's recorded Settings, attachment, Session, PTC, provider, child and workspace contracts as applicable to each job.
- [Channel Canary](https://github.com/ysr666/dsh-vision-router/actions/runs/48979448898): stable, next and alpha channels passed. [Main CI](https://github.com/ysr666/dsh-vision-router/actions/runs/48979448948) and the remaining six workflows also passed.
- These runs exercise the repacked source candidate, not a fresh install of the published DVR 3.6.1 registry tarball on RC.1. They do not certify paid provider cache hits, user-specific physical devices, all native OCR resource combinations, Chat Mode or account import separately. The existing OCR Current Host gate remains on its reviewed 0.2.x source.

## Disposition

Retain only the necessary floating-channel Node runner correction and its existing test contract, plus this audit record. Remove the temporary RC-only workflow, pin, loader branch and version-specific assertions from the final PR tree. The existing Current Host Gate is the owner of future deliberate pin promotions; a new upstream release does not independently justify a permanent gate, product change, or DVR release. See `docs/architecture/dsh-support-window.md`.
