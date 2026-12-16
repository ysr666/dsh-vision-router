# Vision Lab 024 — measured Pareto evaluation protocol

The owner confirmed that visual ability and resource cost must be measured jointly, with the earlier quadrant sketch converted to actual baseline-relative coordinates. Use this protocol for the existing 320-job guide ablation and original 504-job expanded plan, not a new research project.

## Primary comparison

For each suite and complete matched case set, use the original strict scorer:
- Accuracy A = correct / matched cases. Vertical coordinate = 100 * (A_method - A_baseline), in percentage points.
- Mean reported total tokens T over the same cases (including every successful stage of active acquisition). Horizontal coordinate = 100 * (T_method / T_baseline - 1), in percent. Report absolute tokens too.
- Report successful Host-turn wall time, input/output/cache-read tokens, paired fixes/regressions and all attempted/failed/unresolved request counts. Failed or unknown usage is not zero. External preprocessing cost and billing are not measured in this DSH cohort.

An eligible method dominates another when accuracy is at least as high and all selected cost dimensions at most as high, with at least one strict improvement. Compute the empirical accuracy/token frontier and separately the accuracy/token/latency frontier. Exclude oracle controls. Include baseline as a candidate. Equal points are not strict dominance. A method on an empirical frontier is not automatically production-ready. Do not draw a common cross-suite frontier for dissimilar cases. For the guide experiment report every task separately and the overall matched subset; an incomplete subset may be unbalanced across task types, so do not generalize its aggregate. Do not infer interpolation along connecting lines.

Report incomplete groups and timeout rates separately, not as visual mistakes, while retaining all failures for service-reliability evaluation. Show attempted denominator; comparisons over incomplete groups are exploratory. Confirmation requires independent held-out and real scenes, repeated paired sampling, end-to-end preprocessing cost, provider-wire/native image fidelity, and a preset/deployment-specific evaluation.

## Implementation

[analysis/pareto_024.py](analysis/pareto_024.py) and [analysis/test_pareto_024.py](analysis/test_pareto_024.py) are the locally exercised implementation and tests. They use Python standard library and run on local experiment files; those private raw records are not included in this public mirror. Place the scripts in the existing DSH Account research workspace next to the original pilot run and guide continuation; the two frozen plan paths are relative to that workspace. Run:

```sh
python3 -m unittest -q test_pareto_024
python3 pareto_024.py
```

The reports are local pareto-024/index.html, metrics.csv and metrics.json. Five tests passed on the owner's Mac: strict/equal dominance, cost tradeoff, additional latency dimension, frozen original pilot, guide smoke. This is a local result, not GitHub CI.

## Initial verified frontier (79-job pilot)

- 001 prompt: baseline and measurement_ledger are the two accuracy/token non-dominated arms. Measurement ledger +20 pp at +29.7% mean tokens; ruler, Echo and VISER are dominated by the baseline on these five cases.
- 011 active: OCR crop is non-dominated, +100 pp, -71.5% tokens on two related UI cases.
- 015 metrology: structured measurement is non-dominated, +16.7 pp, -86.0% tokens on six related synthetic variants.
- 012 faithfulness: masked -2.5% tokens at equal accuracy, only two related cases.
- 013 logic and 014 spatial: direct/native on the 2D front; oracle control excluded.
These small pilot observations are directional only.

## Continuation plan

Original pilot 79/79 retained byte-for-byte, with 83 attempt records (two historical timeouts). Original expanded continuation prepared: 504 jobs, 425 remaining, 430 additional planned calls. Guide expanded continuation inherits 16 validated smoke jobs, 304 remaining, 320 total across 20 cases and 16 arms. Both frozen plan hashes unchanged. Continue the guide experiment first, then original expansion; use bounded request budgets, preserve all records, no production configuration, no main or release changes. DSH host response observation limit for new guide requests is 150 seconds, matching the latest original pilot completion window; this differs from historical 65-second observations and must be disclosed for latency and reliability comparisons.
