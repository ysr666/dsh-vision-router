# Historical grounding diagnostic mapping

Reviewed actual diff of 2e1a2372861dc95bce762c2b84e4f18fc19ed3e3 (fix: keep grounding diagnostics with persisted profiles). A stored diagnostic must be represented in the public snapshot even with no active job; active jobs and existing diagnostics must not be overwritten. The new seed 9551 property compares actual projection against independent full-scan oracle, including duplicates, order and idempotence. This preserves the existing *key-based* compatibility behavior; it does not fix possible cross-deployment attribution of historical diagnostic rows. The real store is capped at 512 profiles, so very large stress benchmarks are not representative of ordinary usage.

Other reviewed historical diffs: 9a5025035ba7e023bdeb87efc6a25609c2d49e35 (client persisted diagnostic display); 631b7a3edd71267038af35b924d66b93469fa727 (partial profile repair). Neither is claimed fully property-mapped by this change.
