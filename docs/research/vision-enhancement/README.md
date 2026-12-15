# Vision Enhancement Research — 历史成果档案与研究章程

Archive date: 2026-12-15 | Baseline: `1b30f47e0d4c7a7e42e4089dd14af0129c0d1082` (main at branch creation).

## 研究主入口：恢复原 Vision Lab（2026-12-15 更新）

**本分支不是新研究立项。** 原独立研究库已经发展到 Batch 023 / VL-C073，历史 Batch 024 已准备本地模型测试包。下面的 H01–H15 仅作为 DVR 工程成果附录，不替代原研究记录。原研究的状态、负结果、批次编号和对照方案优先于本页的初步路线。

- [原始 Vision Lab 研究索引（73 项）](vision-lab/INDEX.md)
- [恢复检查点、Batch 024 接续与新增论文核验](vision-lab/CONTINUATION.md)
- [历史出处审查](vision-lab/registry/source_audit_012.json)

## 0. Scope and evidence discipline

Vision Enablement bridges image input for text-only models. Vision Enhancement asks whether a model that can already see can observe and reason more effectively through controlled changes in visual representation, active evidence acquisition, specialized tools and adaptive compute. The broader Adaptive Cognitive Augmentation direction is a working research framing, not an established result or claim of novelty.

This inventory covers recoverable DVR vision-related historical work, not every compatibility PR. It distinguishes **case observation**, **engineering validation**, **evaluation infrastructure**, **hypothesis**, and **unrecovered evidence**. A merged PR or green test is not a demonstration of improved model accuracy. A closed PR is not automatically a merged PR. All historical PR descriptions are dated snapshots; read later corrections and current source before implementing. No new model calls or benchmark runs were conducted for this archive. No credentials, private screenshots, sessions or unpublished binary/model files are included.

## 1. Historical evidence ledger

| ID | Historical result | Evidence and limitation | Sources |
| --- | --- | --- | --- |
| H01 | Early tool-driven vision and original attachment preservation | #2 reports 58/58 tests, model input uses a tool-hint marker while the Session retains original image blocks; model-driven tools replace automatic visual calls in that wrapper path. This is enablement/architecture evidence, not native-VLM uplift. | [#2](https://github.com/ysr666/dsh-vision-router/pull/2), [README](https://github.com/ysr666/dsh-vision-router/blob/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/README.md) |
| H02 | Pixel-loop visual verification | Reference → HTML screenshot → pixel diff → repair. Final case 32,939 / 1,296,000 differing pixels = 2.54%, threshold 16/channel. No baseline/delta or aggregate sample count recovered; do not claim zero error or superiority. PNG re-encoding did not change pixels. | [#25](https://github.com/ysr666/dsh-vision-router/pull/25), [#30](https://github.com/ysr666/dsh-vision-router/pull/30), [showcase](https://github.com/ysr666/dsh-vision-router/blob/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/assets/pixel-loop.png) |
| H03 | Structured bootstrap 1+x | Historical opt-in bootstrap + follow-up tools; final product contract requires genuine post-bootstrap evidence in Structured mode. Do not apply a mandatory 1+x gate to the proposed native-VLM research policy by default. | [#136](https://github.com/ysr666/dsh-vision-router/pull/136), [#178](https://github.com/ysr666/dsh-vision-router/pull/178), [#401](https://github.com/ysr666/dsh-vision-router/pull/401) |
| H04 | Capability-aware routing | Authority → Evidence → Planner → Execution; explicit opt-in Auto; measurement consent independent from execution. Historical 2026-08-23 conversation reported GLM-4.6V OCR 0.9071 and general 0.75, but insufficient comparable runtime latency meant Balanced ranking unchanged. Raw measurement rows not recovered; these values are historical leads, not new or cross-model claims. | [#142](https://github.com/ysr666/dsh-vision-router/pull/142) |
| H05 | Coordinate correctness | Exact 1000×1000 letterbox, inverse mapping to source coordinates; avoids guessing coordinate spaces. Later #819 describes trusted content bounds, bounded near-JSON repair and rejecting padding/source-space output. Historical conversation reports 5/5 adversarial cases, raw run not recovered. This validates coordinate handling, not auxiliary-line accuracy gains. | [#369](https://github.com/ysr666/dsh-vision-router/pull/369), [#819](https://github.com/ysr666/dsh-vision-router/pull/819) |
| H06 | Vision Agent Quality Round 1 | Single hard evidence authority; mixed branch quotas removed; tool-specific evidence semantics; post-bootstrap evidence must actually follow bootstrap; invalid detection cannot become an edge box. #391's OCR semantic drift was corrected by #399. | [#384](https://github.com/ysr666/dsh-vision-router/pull/384), [#390](https://github.com/ysr666/dsh-vision-router/pull/390), [#391](https://github.com/ysr666/dsh-vision-router/pull/391), [#399](https://github.com/ysr666/dsh-vision-router/pull/399), [#401](https://github.com/ysr666/dsh-vision-router/pull/401), [#402](https://github.com/ysr666/dsh-vision-router/pull/402), [#405](https://github.com/ysr666/dsh-vision-router/pull/405) |
| H07 | Task-conditioned guidance | #403/#404 remove nonexistent tools and fixed soft routing sequences; bootstrap suggestions advisory, inspect only evidence relevant to the question, stop when sufficient. A foundation for active perception, not proof of an optimal policy. | [#403](https://github.com/ysr666/dsh-vision-router/pull/403), [#404](https://github.com/ysr666/dsh-vision-router/pull/404) |
| H08 | Vision Quality Round 2 evaluation | 36 deterministic PNG cases in six categories; exact case-sensitive answer scoring; no LLM judge or synthetic weighted score; isolated real-Host runner. Revision 2 fixes ambiguous multi-ID prompt, not pixels or expected answers. Aggregate baseline and final accuracy JSONL were not recovered. | [#484](https://github.com/ysr666/dsh-vision-router/pull/484), [#505](https://github.com/ysr666/dsh-vision-router/pull/505), [#507](https://github.com/ysr666/dsh-vision-router/pull/507), [lab](https://github.com/ysr666/dsh-vision-router/tree/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/quality/vision-round2), [v2.2.0 notes](https://github.com/ysr666/dsh-vision-router/blob/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/docs/releases/v2.2.0.md) |
| H09 | Adaptive local OCR | Bounded alternate Tesseract layouts (PSM 6 → 3 → 11), confidence/uncertainty and canonical macOS temp staging. #494 reports 44/44 targeted Node 24 tests; not OCR accuracy over a held-out dataset. #853 later addresses low-confidence garbage and local transport; recheck current auto semantics before comparing. | [#486](https://github.com/ysr666/dsh-vision-router/pull/486), [#494](https://github.com/ysr666/dsh-vision-router/pull/494), [#853](https://github.com/ysr666/dsh-vision-router/pull/853) |
| H10 | Evidence convergence | #501 reports 10–20+ calls after cloud 429 in adversarial traces; source/turn-scoped degraded-evidence bound. #509 fixes real path-copy failure with content-addressed handoff, #510 stops redundant successful evidence through advisory context without changing canonical outputs. Failure modes observed, quantitative general savings unmeasured. | [#501](https://github.com/ysr666/dsh-vision-router/pull/501), [#509](https://github.com/ysr666/dsh-vision-router/pull/509), [#510](https://github.com/ysr666/dsh-vision-router/pull/510) |
| H11 | Pixel-region consistency | Correct uniform 8×8 grid cell bounds, including nonmultiple extents and tiny images. It is a measurement-grid fix, not a VLM grid-overlay experiment. | [#521](https://github.com/ysr666/dsh-vision-router/pull/521) |
| H12 | Native OCR research/staging | Development record 2026-11-19: exact Mac ARM64 and Windows x64 staged workers passed real Electron/Agent smoke OCR (TEST 123 and HELLO 123 respectively) without vision fallback. Evidence only, not broad OCR accuracy nor current distribution/license clearance; consult subsequent release history independently. | [staging record](https://github.com/ysr666/dsh-vision-router/blob/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/quality/native-ocr-release-stage.md), [acceptance run](https://github.com/ysr666/dsh-vision-router/actions/runs/44451773187) |
| H13 | Native visual input and independent policy | Native enhancement command for image-capable models (#872); #882 explicitly checks real delegate model capability and preserves original image blocks when supported. This is an engineering foundation for a clean native baseline, not enhancement accuracy evidence. | [#872](https://github.com/ysr666/dsh-vision-router/pull/872), [#882](https://github.com/ysr666/dsh-vision-router/pull/882) |
| H14 | Prefix/cache and cost forensics | #865 user aggregation: about 22k input/33 calls vs 715k/3 calls on different named routes. Not cache-miss tokens or actual invoice. Local final-wire characterization, usage attribution, stable history and replay constraints are separate from provider cache-hit evidence. The archived #878 contract labels itself experimental; do not infer release status from it. | [#865](https://github.com/ysr666/dsh-vision-router/issues/865), [cost contract](https://github.com/ysr666/dsh-vision-router/blob/1b30f47e0d4c7a7e42e4089dd14af0129c0d1082/docs/architecture/issue-865-final-cost-compat-contract.md), [#866](https://github.com/ysr666/dsh-vision-router/pull/866) |
| H15 | Resource and reuse engineering | Bounded per-Session resources and authorized attachment reuse, preparation reuse across fallback attempts. These affect cost/latency and safety; do not label them accuracy improvements. | [#211](https://github.com/ysr666/dsh-vision-router/pull/211), [#968](https://github.com/ysr666/dsh-vision-router/pull/968), [#969](https://github.com/ysr666/dsh-vision-router/pull/969) |

### Design lineage and credit

The project already credits Anionex vision toolkit for intent-driven selection, progressive exposure, pixel-diff verification loop and parts of tool decomposition/naming ([#760](https://github.com/ysr666/dsh-vision-router/pull/760)). Scene-aware routing/tier concepts were proposed by shaoqiuyuavailable and ported in [#178](https://github.com/ysr666/dsh-vision-router/pull/178). Preserve these attributions. Prior-art literature search for overlays, visual prompts, active perception and inference-time visual reasoning is an open research task; no novelty or priority claim is made here.

## 2. What already exists in this branch

The branch inherits production source and the historical quality lab from its pinned main baseline. README lists fourteen default deep tools: bootstrap, describe, materialize, ground, detect, crop, present, pixel_diff, colors, ocr, trace, extract_foreground, html_screenshot, long_screenshot_ocr. The optional desktop screenshot tool is privacy-gated and not part of the default fourteen. Reuse these where they match a research experiment; avoid treating all tools as necessary for every query. The long-screenshot OCR already uses overlapping chunks; it is not proof that generic grid splitting enhances native VLMs.

## 3. Unverified historical ideas / research hypotheses

The prior conversation proposed image division, a horizontal line, grids, multiple scales, selective re-observation, evidence fusion, and adaptive visual compute. Original dated chat transcripts, raw overlay experiment data and paper identifiers were not recovered in this archive. The following are hypotheses, not completed studies:

- R01 Representation: original pixels plus a horizontal/vertical line or coordinate grid may aid spatial reasoning; the overlay can also obscure visual detail, introduce false edges or alter perception.
- R02 Tiling: fixed 2×2/overlapping tiles and selected crops may improve small-object/exact-text recognition; losses may occur in global context and multi-image identity.
- R03 Active perception: global view → question-conditioned evidence → local re-observation → stop/answer may outperform one-shot or fixed multi-call policies at matched budgets.
- R04 Specialized tools: OCR, grounding, pixel diff or local deterministic operators may improve task-specific evidence; compare against native VLM alone and test misleading/conflicting evidence.
- R05 Cost-aware adaptation: adaptive allocation may shift the accuracy–cost–latency Pareto frontier; no guarantee of token or monetary savings.
- R06 Evidence fidelity: immutable original image and explicit source-space transforms may reduce attribution mistakes; separately measure correctness of coordinates and task answers.

## 4. Proposed first experimental round (not executed)

Research question: can simple visual representation interventions improve native VLM performance without changing weights?

Freeze dataset revision, source images, model/provider/version, system prompt, user prompt, decoding parameters, pixel limits, and model call budget. Initial paired groups:
A original only (native VLM, no DVR visual tool calls);
B original plus sham line-free transform matched to intervention resolution (controls preprocessing);
C horizontal line / grid (separate arms, same image count as A/B);
D 2×2 tiles (with and without original; separate arms);
E matched-budget repeated original views (controls extra image tokens/calls);
F task-conditioned crop/zoom or tools (separate later active-policy experiment).
For arms with multiple images, compare both budget-matched and unconstrained variants; record actual consumed image tokens where available and image dimensions as proxy only when unavailable. Do not conflate added information with better representations. Keep original images unchanged, generate derived images deterministically with provenance, avoid answer leakage through labels or crop selection. Report adverse effects (occlusion, global-context degradation, ambiguous glyphs).

Use existing 36-case lab for regression and exploratory diagnostics; add a separately held-out licensed/synthetic corpus with spatial relations, counting, small targets, OCR and UI tasks. Split by source image/template family, not derived image, to prevent leakage. Choose sample size after pilot variance or power calculation; pre-register primary outcome, fixed repeat count, randomization, budgets and exclusions before confirmatory evaluation. For stochastic APIs, use repeated paired trials and record unsupported seeds. Treat timeout/infrastructure failures explicitly; report task completion and both intent-to-treat and conditional-on-completion results. Do not tune on holdout.

Primary: paired exact-task accuracy and delta with confidence intervals (paired bootstrap by source or exact paired test where applicable); secondary: localization IoU/source-coordinate error, character error rate, tool calls, image count, token usage, billed cost when available, latency, abstention/unsupported claims and completion. Report per-category raw counts, sample sizes and individual failures. No synthetic composite score or cherry-picked examples. Separate model-native no-tool baseline, pure-text bridge, and enhancement comparisons.

Record each run as JSONL with run_id, experiment_id, case_id, source_hash, transform_hash/params, corpus_revision, arm, model_id/provider/version, DSH/DVR commit, prompt_hash, seed/decoding, call budget, image dimensions, raw response, scored answer, completed, error_class, latency_ms, tool_calls, available input/output/cache usage and billing provenance. Keep raw private traces local; public results must be scrubbed and authorized. Preserve failed and null results. If raw historical logs become available, import without rewriting or normalizing them beyond the documented scorer.

## 5. Reuse and runbook

Pinned Round 2 lab paths: `quality/vision-round2/{README.md,corpus.mjs,scorer.mjs,render-fixtures.mjs,run-host-api.mjs,report-results.mjs,make-run-template.mjs}`. The historical README specifies:
- `pnpm quality:round2:render`
- `pnpm quality:round2:run -- --runtime-template /path/to/disposable-round2-runtime --dsh-spec @deepseek-ai/dsh@0.1.5-rc.1 --provider deepseek-vision --model deepseek-flash --expect-vision-tools 14 --overwrite` (historical reference setup, not a native no-tool control and not a claim that this old Host is supported now).
- `pnpm quality:round2:report -- .artifacts/vision-quality-round2/results-host-api.jsonl`
Verify current compatibility and use an explicitly pinned supported Host for new runs. The research native baseline requires a separate no-tool runner arm; do not reuse a wrapped model as native baseline. Use a fresh runtime/workspace/session per case; strip development corpus and expected answers from the Agent runtime, keep results outside the workspace, never commit templates/credentials. The runner supports selectors and resume. Its exact scorer trims only outer whitespace and does not judge semantics.

## 6. Research governance and next steps

Long-lived research branch; subsequent experiments use reviewable branches/commits/PRs targeting this research branch, not main. No automatic product merges, tag, release, npm publication or private asset export. Actions are for CI/testing only, never a temporary code-writing bot workflow. No research code is shipped in product until independently reviewed, reproducible, safe and explicitly approved.

Next: recover historical result JSONL and dated overlay notes if available; pin native model(s) and current Host; implement deterministic transformations and coordinate manifest with unit tests; add paired native/no-tool evaluation runner and pilot protocol; execute pilot only with an authorized API/quota; preregister held-out evaluation; report positive, null and adverse results; then evaluate adaptive policy. Review licensing and external literature before paper or novelty claims.

This initial archive is documentation only. It does not implement transforms, claim a new empirical result, or assert exhaustive access to all prior conversations, local artifacts, deleted branches or private logs.
