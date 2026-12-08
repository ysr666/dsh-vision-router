# Historical grounding diagnostic mapping

Reviewed actual diff of 2e1a2372861dc95bce762c2b84e4f18fc19ed3e3 (fix: keep grounding diagnostics with persisted profiles). A stored diagnostic must be represented in the public snapshot even with no active job; active jobs and existing diagnostics must not be overwritten. The new seed 9551 property compares actual projection against independent full-scan oracle, including duplicates, order and idempotence. This preserves the existing *key-based* compatibility behavior; it does not fix possible cross-deployment attribution of historical diagnostic rows. The real store is capped at 512 profiles, so very large stress benchmarks are not representative of ordinary usage.

Other reviewed historical diffs: 9a5025035ba7e023bdeb87efc6a25609c2d49e35 (client persisted diagnostic display); 631b7a3edd71267038af35b924d66b93469fa727 (partial profile repair). Neither is claimed fully property-mapped by this change.


## Per-axis evidence (joint qualification #957)

Actual diffs inspected: d8ae4341db828783e7a6cbf860ebd5a6cda6dddb (preserve richer profile), 631b7a3edd71267038af35b924d66b93469fa727 (merge grounding repair into full profile), and 7a7cdfdb7f4cf94f7d30fed4b727aed6996bc560 (per-axis semantics). The present per-axis contract supersedes the old age-expiration policy; the property does not reintroduce expiry.

A new counterexample in the current production merge: existing OCR at t=200 and first grounding observation at t=100. The old code uses the overall record timestamp as a fallback for missing grounding, dropping it. The fix compares time only for already-observed axes. Seed 9571 verifies a per-deployment union, latest observation per axis (ties last write), axis-local metadata, grounding diagnostic provenance, disk reload, and raw-output redaction. Isolated extracted production merge: 500 generated sequences, old failed 363, new failed 0. Actual store test with memory filesystem is committed; Node CI pending. See axis-coverage-monotonic.smt2 for the abstract counterexample and safety checks.
