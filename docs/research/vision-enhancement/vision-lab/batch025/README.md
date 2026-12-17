# Vision Lab 025 — architecture research scaffold

Independent continuation of Batch 024. Research-only, not DVR product changes. First implementation milestone on 2026-12-17. See ../BATCH_025_ARCHITECTURE_PROTOCOL.md.

## Frozen experimental unit
24 new synthetic source cases (4 each: dense UI, calibrated geometry, repeated-row anomaly, composition, ordinary visual, ambiguity). Seven arms A0–A6, randomized per case using seed 20261217, 168 planned task runs (not model requests). Frozen PNGs, questions, plan, answer key and manifest are committed together; verify hashes before execution. Do not regenerate frozen assets, change scorer, or use truth.json for routing/planning. The fixture generator records font hash rather than distributing a font. Synthetic development cases are not independent real-scene confirmation.

## Implemented and tested
- Typed DAG of bounded local operations: Tesseract OCR, anchor matching, source-pixel row crop, connected components, axis span, interval calibration, relative position count, peer comparison. Region/color algorithms are deliberately limited to the synthetic fixture domain. No arbitrary file/network/shell operator; OCR subprocess uses fixed executable and arguments, timeout and bounded input/output.
- Immutable source bytes, scope + source hash + operation/version/parameter/dependency keyed in-memory cache, lazy evaluation, provenance and output projection. Whole-source hash change conservatively invalidates all derived nodes; fine-grained region invalidation is NOT implemented. The original image is always retained for live native requests; crops are extra source-pixel views. OCR numeric-suffix candidate matching is a development improvement made after a recorded failure, never normalizes final answer strings, rejects ambiguous localization and labels approximate matches.
- Question-only deterministic router, and small character-trigram centroid classifier trained on 24 separate handcrafted text examples, with provisional thresholds and typed parameter validation. It is not a trained general VLM router. Both hit the same categories in these template-heavy fixtures; no generalization result.
- Phase-A orchestration, per-request intents, budgets, strict grading, model usage and local CPU / wall / process peak RSS, failures and blocked arms. Mock has no model tokens or accuracy. Live native DSH adapter checks actual provider/model/effort, single header and assistant message, no tools/title calls, completed turn and logged content ordering. It does not prove provider-wire pixel identity. Uses isolated existing research profile, normal loopback launch exchange, no credential extraction.
- Pareto analysis: matched sources, baseline-relative accuracy pp / token %, actual 2D and latency-inclusive 3D fronts; fixes/regressions, all planned task success, missing usage, p50/p95 wall, source-group bootstrap when >=8 distinct sources, HTML and CSV. Host CPU/GPU/energy/billing, evidence precision/recall, stale and unseen-composition success not yet measured; explicit null. Separate setup costs; process peak RSS is cumulative, not independent per-task memory. No arbitrary mixed unit cost.

## Execution state
| Arm | Implemented execution path | Real model status |
|---|---|---|
| A0 native | DSHNative | 1/24 smoke |
| A1 actual stock DVR | adapter contract, fail-closed gate | 0/24 blocked until real stock DVR driver |
| A2 individual operators | sequential planning contract, offline mock | 0/24, native tool adapter pending |
| A3 program full | typed DAG + full executed trace, offline mock | 0/24, native program tool adapter pending |
| A4 program reduced | same DAG + selected outputs, offline mock | 0/24, native program tool adapter pending |
| A5 deterministic preflight | local program + one native answer | 1/24 smoke, unfamiliar tasks still require real program adapter |
| A6 lightweight learned preflight | local centroid router + program + one native answer | 1/24 smoke, unfamiliar tasks still require real program adapter |

Actual native tool registration and stock DVR/parallel-tool baseline must be implemented and qualified before primary comparison. No mock or text-prompt simulation may masquerade as native tool calling. Phase B local cold/warm and output-reduction diagnostic is implemented; speculative execution, plan retrieval, region-level invalidation and value-of-information policy remain separate planned ablations. Phase C real-scene confirmation not started.

## Local acceptance
- 12/12 unit tests passed after preserving the initial OCR anchor failure and fixing candidate matching.
- 168/168 mock task slots recorded: 144 simulated, 24 deliberately blocked actual-stock baseline, 259 mock invocation records, zero actual model usage. No real Pareto front for mock.
- Local runtime ablation: 19 question-selected programs, 57 local runs; selected evidence unchanged between modes. See runtime-ablation.json. Text bytes are not tokens, order is fixed, local timings descriptive.
- Real DSH Account smoke: geometry-00, answer ABOVE, A0/A5/A6 all correct and one model request each. 3/168 primary task slots have real results, not a full primary paired group. 3 successful calls, 3276 reported tokens, zero failures. A0 954 total tokens / 2319.4 ms, A5 1162 / 2817.3 ms, A6 1160 / 3542.4 ms. Same model deepseek-account/deepseek-flash High, App 0.3.0-rc.2. Cached-read mix differs; no speed or benefit conclusion from one easy case. Original plus evidence increased input cost. Results in results/live-native-smoke; raw Host session pages stay local, no account/credential details published.
- 024 unchanged. No production profile changes, no CI workflow added, no main or release changes.

## Run
Python 3.8+ with Pillow and NumPy; local Tesseract (English model). No auto install. Use exact committed frozen fixtures.

    python3 -m unittest -v test_025
    python3 benchmark.py --mode mock --out mock-new --budget 1024
    python3 evaluate.py mock-new
    python3 report.py mock-new
    python3 runtime_ablation.py

Live native smoke on the owner's configured research Mac only, explicitly authorized, with request limit:

    python3 benchmark.py --mode live --out live-new --budget 3 --case geometry-00 --arms A0 A5 A6 --authorize-account-calls
    python3 evaluate.py live-new
    python3 report.py live-new

Do not rerun the recorded smoke unless a new repeat is predeclared. Use unique output directories; current runner fails closed on existing directory, not an automated resume. Remaining 165 live task slots require explicit implementation/qualification and a frozen adapter/run identity before expansion. Request count can exceed task count; 168 is not a quota. No autonomous background task.
