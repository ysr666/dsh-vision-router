# Historical property mapping: Model catalog and provider registry

Reviewed subset of the fixed 2,577-commit inventory, not complete closure. Exact historical diffs were fetched for the following commits; properties are on the current native production owner, not the retired DOM wrapper.

| historical commit | failure cause / retained behavior | current property |
|---|---|---|
| 538a27fb917669c74a0bf6e4eae0dc3fbf52fdff (#15) | Successful RPC envelope read as raw groups produced an empty catalog; failed envelopes must not silently become empty | tests/settings-native-card-lazy-data.test.js, seed 9545, 100 generated sequences including raw, wrapped, refused and malformed results |
| 04b7bc4aac6464643b559c07d559721997d2e94f | Partial model enumeration hid active providers; synthetic manual-entry sentinel must not become a saved model | tests/model-catalog-policy.test.js seed 9421, migrated tests/provider-directory-fallback.test.js, native manual-entry property seed 9543 (80) |
| 52f882fc9f5e38213c29551d06e8385e857fa5c8 | DSH registration success can return undefined; activity is structural and unknown routes fail loud | tests/vision-model-registry.test.js seed 9546 (100); the historical predicate returns false on successful undefined registration |
| d1f50bb72fdb04ee529207c8c908014ff509d830 | Last Settings consumer leaving must cancel full discovery, not leave a poll or send more provider I/O | tests/live-model-client-stability.test.js seed 9544 (80), plus noncooperative-flight generation tests in tests/settings-native-card-lazy-data.test.js |
| 9c7251ff2609082bf1ef5bcf2c0f84dcc41cfa02 | Host Remote catalog authority is pinned, but service instances may change; refusal or withdrawal must not trigger another authority | tests/settings-native-card-lazy-data.test.js seed 9545, 100 generated sequences |

Other reviewed diffs not yet fully property-mapped: 7df62a0868d55c353f5e1760a6bb7b6182273705 (React state reference stability, distinct from transport notification batching); b043ee359fcf4f314c7e6c766d5181e17c8e2e24 (route-bound persisted discovery evidence). Existing example tests do not count as completed property migration. The native #893 retry test covers client demand persistence during a mounted generation; retired generations intentionally no longer preserve full demand. The old parser injector and DOM select implementation are not active product contracts.

#953 registry merge properties: seed 9531 (350) and 9532 (100), independent scan oracle and admission scope. #954 additional native catalog properties: 9541 (100), 9542 (60), 9543 (80), 9544 (80), 9545 (100), 9546 (100). Actual generated isolated test bodies were executed with simulated Host/timers/generator; CI runs the checked-in fast-check tests. Full Node/real Host results are pending, not declared passed. SMT checks in model-registry-index.smt2 and native-catalog-lifecycle.smt2 are abstractions, not mechanical proofs of the full JavaScript runtime.
