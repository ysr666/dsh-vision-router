# Combined main qualification after #948

Main: 02a7113c9dbef11a0aef66dcec6cada6e2155647; cumulative: 56293fb89933a1499601315910f9003b06443a86; common base: 8ec1127048607bd8218d85be98cb84c2e1490cf3.

This branch combines the cumulative optimization chain through #956 with the already-merged UI #948. All ten main-changed files are carried forward; five had overlapping branch changes. Three Settings conflicts were resolved explicitly: the new verification copy retains the deployment fingerprint; full test confirmation retains the abort fence and main's image-capability check; submission progress and timeout copy retain the capability refresh on exact failure. The fourth conflict preserves the new HTTP errorClass field and returns host-configuration for stale publication rather than an unsupported-image verdict.

The 250 generated native routing cases passed against combined Settings in an isolated V8 harness. The combined browser source parses. This is not an end-to-end Host result. Full CI required before any merge; no main modification or release has been authorized.
