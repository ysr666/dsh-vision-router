# Vision Lab 024 — 80-job guide ablation pilot and empirical Pareto front

2026-12-16. Continuation of original frozen 320-job guide ablation, not a new experiment. Existing 16 count-012 smoke records inherited without rerunning; 64 additional DSH Account calls complete the five prespecified pilot cases, one per task. Formal App 0.3.0-rc.2, deepseek-account/deepseek-flash, high effort, tool-free chat preset, fresh Session per request. Guide plan SHA256 91f3684f023e8fe39436ec59f1507f20d710e9ddcbaec502b6365691108c7275 unchanged. The first 80 results were independently frozen while expanded run continued. All 80 IDs, original grader, recorded content order, single assistant message/header, zero tools/title calls, usage, attempt indices and archive CRC verified. These are Host-level checks, not direct wire-image validation.

80/80 jobs, 5/5 complete pilot case groups, 75 strict correct, 80 valid format, 80 clean responses, zero failed attempts, 167787 known total tokens. Count, spatial, OCR, angle, length each have one case; every case has 16 arms. Not a general accuracy estimate, not confirmation on independent samples.

## Matched pilot results, baseline = 5/5, 1322.6 mean tokens

| Arm | Correct / 5 | Mean tokens | Token change vs baseline | Fixes / regressions |
|---|---:|---:|---:|---:|
| baseline | 5 | 1322.6 | 0% | 0/0 |
| echo | 5 | 1021.4 | -22.8% | 0/0 |
| scan_only | 3 | 971.0 | -26.6% | 0/2 |
| region_scan_only | 4 | 1180.8 | -10.7% | 0/1 |
| question_first | 4 | 1307.4 | -1.1% | 0/1 |
| vertical_only | 5 | 1375.6 | +4.0% | 0/0 |
| grid_only | 5 | 1692.2 | +27.9% | 0/0 |
| horizontal_region_scan | 5 | 2023.4 | +53.0% | 0/0 |
| viser | 4 | 2186.6 | +65.3% | 0/1 |
| lines_only | 5 | 2236.4 | +69.1% | 0/0 |
| blank_viser | 5 | 2562.8 | +93.8% | 0/0 |
| echo_viser | 5 | 2578.0 | +94.9% | 0/0 |
| blank_grid_only | 5 | 2582.8 | +95.3% | 0/0 |
| blank_guides | 5 | 2891.2 | +118.6% | 0/0 |
| grid_region_scan | 5 | 3495.0 | +164.3% | 0/0 |
| blank_grid_region_scan | 5 | 4130.2 | +212.3% | 0/0 |

Empirical accuracy/token front: echo and scan_only. Only echo retains baseline accuracy. scan_only is a cost/accuracy tradeoff, not lossless enhancement. No arm repairs a baseline error, because all five baseline responses were correct. Echo saved 22.8% mean reported total tokens at equal accuracy in this cohort; previous original five-case pilot showed +34.2% tokens at equal accuracy. Different frozen cases and stochastic inference; do not merge or infer stable benefit. Task-specific 2D fronts (one case each): count baseline; spatial lines_only; OCR blank_grid_only; angle echo; length echo and scan_only. These are exploratory, not deployment selections. Angle echo 958 vs baseline 2103 tokens, correct both. Guide overlay and scan effects are task dependent. No causal attribution from single samples.

## Artifacts and scope
Verified local snapshot: dsh024-guide-pilot-80-verified-RESULT.zip, 923075 bytes, SHA256 15b5c963a1a24e2c2cc60634f4616c81b76a5ad79dd68987bd6761d559702a56. Snapshot includes raw 80 per-call pages, logs, metrics JSON, HTML Pareto and summary; kept on owner Mac only. Analysis implementation and methodology in PARETO_PROTOCOL_024.md, five local unit tests passed; GitHub CI is not claimed.

The expanded guide process was active when the first 80 snapshot was taken; this is not a completed 320-job result. Original 504-job continuation verified and prepared, but no new original-expansion model calls in this checkpoint. Do not duplicate inherited records. New guide calls use 150-second response observation limit vs historical 65-second smoke; no changed model/prompt/score. Billing and external preprocessing cost not verified. No main/release/npm changes, no timer created. Complete remaining paired groups before any broad conclusions.
