# Vision Lab 024 — original 79-job pilot completed (2026-12-16)

Completed on the owner's Mac using the existing authenticated DSH Account route, formal App runtime 0.3.0-rc.2, deepseek-account/deepseek-flash, high reasoning effort, research-only tool-free chat preset, fresh Session per request. Original plan SHA256 22ce8af6c950b8999debf4847a5b5f9346490dda5d503ba3f1f045d140b0acc5 and preset SHA256 44c7075918fc4949847ed4a892db303d27da7cfedb0b89ac9f08ec7d36c67a41 unchanged. Previous interim report DSH_ACCOUNT_024_20261216.md is preserved; this document supersedes its incomplete original-pilot counts only.

## Completion and acceptance
- 79/79 unique planned jobs, 10/10 complete groups, 67 strict correct, 79 valid format; 83 attempt records, 81 clean responses, 2 historical no-answer timeouts with unknown usage. 174044 known total tokens, including cache reads, excluding unknown failure usage.
- All job IDs matched the frozen plan; original grade recomputed independently for every final answer; phase counts, exact logged input ordering, single header/assistant message per successful call, no tool calls or title-generation calls, attempt indices and total tokens checked. These are Host-level checks, not a provider-wire pixel audit.
- Two timed-out jobs (angle-029/ruler and metrology-023-quantized_above/caution) retried once each at owner's request; original attempts 17 and 66 retained. The response observation deadline was increased from 65 to 150 seconds for the final 11 missing jobs, without changing model, input, preset or scorer. Two recovered jobs have successful-call costs separately from unknown failed-call costs. The successful retry of ruler remained wrong; caution returned the correct UNKNOWN.
- Final local archive dsh024-pilot-7xq2_oal-RESULT.zip, 970859 bytes, 95 entries, SHA256 809edfd666851ac512ed12a5a648a788c8e8aa1a968b7a27e5b6dda0102d4c22. ZIP CRC and byte equality of predictions, calls, attempts, summary, config and continuation logs verified. No active benchmark process or lock remains. v4 local adapter SHA256 ecd63e68776760388028960ccaa3d887b6f76b1c502e269ba787c88cfcb355f7.

## Suite coverage
| Suite | Correct / finished |
|---|---:|
| 001 prompt | 20/25 |
| 011 active | 3/8 |
| 012 faithfulness | 10/10 |
| 013 logic | 10/10 |
| 014 spatial | 8/8 |
| 015 metrology | 16/18 |

Do not interpret 67/79 as a general model accuracy estimate: heterogeneous paired arms, synthetic related examples, prior exposure, and two oracle controls in logic.

## Final paired results
| Suite | Arm | Correct/n | Total reported tokens | Fixes/regressions vs native baseline |
|---|---|---:|---:|---|
| 001 | baseline | 4/5 | 6382 | — |
| 001 | measurement_ledger | 5/5 | 8275 | 1/0 |
| 001 | ruler | 3/5 | 12154 | 0/1 |
| 001 | echo | 4/5 | 8562 | 0/0 |
| 001 | viser | 4/5 | 7263 | 0/0 |
| 011 | native | 0/2 | 4407 | — |
| 011 | overview | 0/2 | 8884 | 0/0 |
| 011 | active | 1/2 | 10774 | 1/0 |
| 011 | ocr_crop | 2/2 | 1256 | 2/0 |
| 015 | native | 5/6 | 43622 | — |
| 015 | caution | 5/6 | 40790 | 1/1 |
| 015 | measurement | 6/6 | 6087 | 1/0 |

001 angle-029 truth 26.04, tolerance 1: baseline 25, Echo 25, ruler 25, VISER 24, measurement ledger 26. Ruler also regressed on length-031. 011 OCR-crop known model tokens 71.5% below native in two related UI questions, OCR preprocessing cost excluded. 015 structured measurement improved 5/6 to 6/6, 86.05% fewer reported tokens (43622 to 6087), 90.16% lower sum of successful turn wall times (186466.84 ms to 18347.66 ms). These are six related synthetic physical-measurement variants, not independent real-world confirmation; four have UNKNOWN truth. Native failed BELOW, caution fixed BELOW but regressed ABOVE to UNKNOWN. Structured measurement got all six right. The explicit measurement input has extra program-derived evidence, not merely a prompt change; preprocessing cost excluded. No generalization or deployment-default claim.

## Scope and limitations
Original 79-job pilot is complete. The 504-job full plan is not complete; separate guide smoke remains 16/320, with the inherited pilot continuation prepared but no additional guide calls in this final completion step. No quota bypass, credentials export, main/release/npm modifications or background scheduled tasks. Billing is not verified; unknown timeout usage not imputed. Longer observation window and sequential nonrandomized continuation are disclosed confounds for timing/comparison. Raw session records and scripts remain on the Mac; only aggregate research record published. Prioritize independent holdout replication of OCR localization and structured pixel measurement, then wider guide ablations, not blanket visual augmentation.
