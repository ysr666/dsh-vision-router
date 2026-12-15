# Vision Lab Batch 024 — recovered original history and guide ablation checkpoint

2026-12-15. The owner supplied both original archives. The independent research repository has been restored locally; this public branch remains a reviewed documentation mirror, not a publication of private raw research assets.

## Verified recovery
- Original bundle HEAD d4b71e3e9c1bb36c58cb83168120da204b18fda7; 13 commits, 4,887 tracked files; git bundle verify and git fsck --full passed.
- Original bundle SHA-256: d86f99e25788d755be46c270854c32cd7b6168d9bd71a3c4c56ec9916ca433f2.
- Original 024 ZIP SHA-256: 96611725e87340fc4330392ee02363932ff58a1c0eb1ae33b5c469d594668341. CRC passed; all 236 archive file entries were checked byte-for-byte in the continuation repository.
- Complete historical registry: 73 candidates, 23 batches and 18 hashed dataset manifests. All registered evidence paths and relations passed validation.
- Original 144 unit tests passed. Original local runner 8 tests and 15-request MOCK smoke passed. Original frozen plan: 504 jobs, 223 assets; smoke/pilot/expanded 13/79/504 jobs, at most 15/81/511 requests excluding manual retries.
- No real RESULT.zip in the supplied test archive. The restored historical DeepSeek count-000 pair reported correct answers in both baseline and Echo, 978 versus 559 total tokens, one pair only (transcribed prior run). VISER returned HTTP 429. Historical Qwen count-000 pair was baseline wrong and Echo correct; VISER 429. No general model improvement established.

## New executed offline study — existing candidate IDs only

The original 024 plan lacks complete guide/prompt factorial comparisons. Preserve it unchanged, add a separate development-only guide ablation plan. On all 120 original development images, evaluate 3 horizontal lines, 3 vertical lines, 3 lines per axis (4x4 cells), original blank-row avoidance, and blank-row/column avoidance. All use 1 px neutral gray marks. Avoidance uses observed edge-dominant color and clean row/column checks, not answer labels. Known synthetic background is only an evaluation criterion.

| Geometry | Images with foreground overwrite / 120 | Changed non-background pixels | Changed total pixels |
|---|---:|---:|---:|
| Fixed horizontal | 80 | 3171 | 230400 |
| Fixed vertical | 81 | 4155 | 172800 |
| Fixed grid | 107 | 7312 | 402120 |
| Avoiding horizontal | 0 | 0 | 225920 |
| Avoiding grid | 0 | 0 | 374751 |

600 offline records, not model accuracy. Fixed grid has more marks; not matched perturbation intensity. Avoidance may omit lines; flat-background synthetic result does not generalize to real photographs, nor establish model benefit. Development set has prior exposure; held-out confirmation must be independent.

## Frozen model supplement — not yet executed
20 development images (four per original task, excluding historical count-000), fixed seed 20261215, 16 arms, 320 single-image single-call jobs, 107 hash-verified assets. Smoke/core/all 16/80/320 calls. Arms: baseline, question_first, echo, lines_only, scan_only, viser, echo_viser, blank_guides, blank_viser, vertical_only, grid_only, region_scan_only, horizontal_region_scan, grid_region_scan, blank_grid_only, blank_grid_region_scan. Region-scan arms share a matched neutral instruction. Historical arms preserve original semantics. No new candidate numbers assigned; registry remains 001–073 and formal historical batches 001–023. Pixel audit and supplement preparation do not establish model efficacy.

New offline tests: 4 ablation tests plus all 144 historical tests = 148 passing; 8 separate supplement runner tests passing; 16-request MOCK smoke passed. Original runner bytes unchanged.

## Continued independent research history
Local continuation HEAD af282e6a4f53978e1d8d03a5e9c9ff588d953e9a; original HEAD is its parent. Complete new bundle verified, SHA-256 162f8584e6a52f7c0202ec37a41fea44b363791fd65e4d50c587a74d6b278c57. Separate guide package SHA-256 ea0e43969261c615296d376b163911943ed96d122a59c763b76db8521477227a. Full research records ZIP SHA-256 a89520aa4a1cdc15d749cdbd04149d094abc90ba265af5645f4ba145f4e9b396. Delivered locally in the owner conversation; binary bundles, model logs, and original research dataset are not published on this public branch. The full registry is included in the local bundle and records ZIP; this branch's earlier 47-item snapshot is not the authoritative registry.

## Remaining gate
Neither official nor historical OVH endpoint resolves in this execution environment; no DeepSeek API key configured. No new live calls, no API cost. Verify provider and model/image compatibility via the existing small smoke plan on an authorized networked machine, then original core and supplement core; preserve failures and actual usage. Real model results, not additional synthetic scores, decide next research batch. No main change, npm, release, tag, public raw archive upload, or production integration.
