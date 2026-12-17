# Vision Lab 024 — full frozen experiment completion (2026-12-17)

## Acceptance
Both frozen plans were already completed on the owner's Mac when rechecked. No additional inference was launched for this acceptance pass. DSH Account deepseek-account/deepseek-flash, High effort, isolated chat research preset. Recomputed original strict scores for all 824 unique job records; checked plan/asset integrity (320 jobs/107 assets and 504 jobs/223 assets), expected job IDs, phase counts, chronological attempt indices, successful call isolation, logged content order, answers, token sums, ZIP CRC and equality of archived core logs with live files. These checks are at the Host/log level, not a provider-wire pixel audit. All 115 planned groups complete, no research lock present.

| Plan | Jobs | Groups | Correct | Valid format | Attempts | Successful calls | Known total tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| Guide ablation | 320/320 | 20/20 | 275 | 320 | 320 | 320 | 659050 |
| Original expanded | 504/504 | 95/95 | 375 | 503 | 515 | 511 | 1049640 |
| Total | 824/824 | 115/115 | 650 | 823 | 835 | 831 | 1708690 |

The 79-job and 80-job pilots are included, not extra jobs. Do not interpret pooled correctness as general VLM accuracy: heterogeneous arms, related synthetic cases, and oracle/source controls. The original 4 no-answer timeouts (indices 17,66,417,418) were preserved; the latter two were the same anomaly direct job. All three affected jobs ultimately obtained answers. Failed-call usage unknown and excluded, not zero. One completed rules response violated strict JSON format. Billing unverified, external preprocessing/acquisition costs excluded. Historical response observation deadlines changed from 65 to 150 seconds. Sequential continuation and stochastic inference limit causal attribution of latency/token differences.

## Full 16-arm guide ablation
20 matched development cases, four per task. Baseline mean 1118.5 reported tokens. All 320 model calls valid, no failures. These supersede interim 5- and 16-case summaries for the full guide cohort.

| Arm | Correct/20 | Mean total tokens | Delta tokens | Fix/regress |
|---|---:|---:|---:|---:|
| baseline | 19 | 1118.5 | 0% | 0/0 |
| lines_only | 20 | 2029.8 | +81.5% | 1/0 |
| echo | 19 | 1379.5 | +23.3% | 1/1 |
| horizontal_region_scan | 19 | 2511.4 | +124.5% | 1/1 |
| blank_guides | 18 | 1707.5 | +52.7% | 1/2 |
| blank_grid_only | 18 | 2303.2 | +105.9% | 0/1 |
| grid_region_scan | 18 | 3547.9 | +217.2% | 1/2 |
| blank_viser | 17 | 1935.2 | +73.0% | 1/3 |
| echo_viser | 17 | 2279.7 | +103.8% | 0/2 |
| region_scan_only | 17 | 1231.7 | +10.1% | 1/3 |
| viser | 17 | 1571.5 | +40.5% | 0/2 |
| blank_grid_region_scan | 16 | 3504.0 | +213.3% | 1/4 |
| vertical_only | 16 | 2302.9 | +105.9% | 1/4 |
| question_first | 15 | 1227.3 | +9.7% | 0/4 |
| scan_only | 15 | 1519.5 | +35.9% | 0/4 |
| grid_only | 14 | 2782.9 | +148.8% | 1/6 |

Overall empirical accuracy/token frontier and accuracy/token/latency frontier: baseline and lines_only. The latter fixes one baseline error with no regressions but increases mean reported tokens 81.5% and successful Host-turn wall time 105.9%. Echo no longer improves aggregate accuracy or efficiency on the full cohort; the earlier 16-case improvement was not robust to extension. Task-specific 2D frontiers: count and length baseline; angle baseline, echo (+25 pp, +64.7% tokens) and scan_only (lower accuracy); OCR blank_guides (4/4, -3.7% tokens, -18.8% wall) and vertical_only (lower accuracy); spatial blank_grid_only (4/4, -1.2% tokens, +21.6% wall). Four cases per task, not independent confirmation. No blanket guide recommendation.

## Original expanded matched results
| Suite | Baseline correct/n | Candidate | Candidate correct/n | Token delta | Fix/regress |
|---|---:|---|---:|---:|---:|
| 001 prompt | 17/20 | measurement_ledger | 20/20 | +23.3% | 3/0 |
| 011 active | 3/7 | ocr_crop | 6/7 | -50.2% | 3/0 |
| 011 active | 3/7 | active | 4/7 | +166.1% | 2/1 |
| 012 faithfulness | 8/8 | masked | 8/8 | -0.7% | 0/0 |
| 013 logic | 8/8 | direct (baseline) | 8/8 | 0% | 0/0 |
| 014 spatial | 8/8 | reverse | 8/8 | -1.4% | 0/0 |
| 015 metrology | 14/18 | measurement | 18/18 | -82.1% | 4/0 |
| 017 anomaly | 4/6 | peer_hints | 5/6 | -80.9% | 1/0 |
| 018 rules | 4/12 | scope_hint | 6/12 | -23.0% | 2/0 |
| 019 chart | 4/4 | extract | 4/4 | -43.4% | 0/0 |
| 020 bitdepth | 4/12 | raw16_window | 6/12 | +47.3% | 6/4 |
| 021 vector | 4/12 | source | 12/12 | -46.0% | 8/0 |
| 022 temporal | 0/8 | run_log | 8/8 | -75.3% | 8/0 |
| 023 fusion | 10/12 | raw | 11/12 | +74.1% | 1/0 |

016 acquisition: 12/12 correct first-action decisions; single arm, no paired Pareto claim. Other suite totals: 001 82/100, 011 14/28, 012 40/40, 013 40/40 (includes oracle controls), 014 32/32, 015 43/54, 017 14/18, 018 10/24, 019 8/8, 020 13/36, 021 28/36, 022 8/40, 023 31/36. In 022, all four image-only sampling arms score 0/8; run_log supplies structured temporal state not available to those images. In 021, source is an extra information route, not a pixel-only augmentation. Chart extract and measurement evidence depend on extraction quality. Bit-depth enhancement has four regressions despite net gain. Scoped fusion 10/12 with +201.9% tokens, 2 fixes and 2 regressions; raw fusion has a tradeoff, not automatic reliability. Do not infer general gains from source/oracle controls or these small synthetic groups. Independent real scenes, matched information budgets, extraction costs, and repeated trials remain necessary.

## Local artifacts
- Guide final ZIP: dsh024-guide-expanded-continuation-RESULT.zip, 3579999 bytes, SHA256 0462b3b40978a27d022ad5ee24f311e86fcbdcfb215d8e84ede60e7af3539798.
- Original final ZIP: dsh024-original-expanded-continuation-RESULT.zip, 5491069 bytes, SHA256 9f0fcb445e77deb6d41ee40aec482c3c418a663705b9f81fed3f045e24a983f9.
- Final HTML and JSON generated locally under pareto-024-final/ using the existing matched-case analysis implementation. No raw sessions, credentials, or account data published.
- Owner Mac had approximately 1.1 GiB available on the data volume at recheck; further large local experiments should address disk space without deleting user data.

Both frozen Batch 024 plans complete. This does not certify all 73 historical research candidates or authorize integration. No production config, main, release, npm or scheduled task changes in this acceptance pass.
