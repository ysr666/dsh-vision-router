# Historical property mapping: Session budget and ownership

This is a reviewed subset of the 863 candidate commits in the historical inventory, not a whole-history closure.

| historical commit | cause / invariant | current evidence | status |
|---|---|---|---|
| 6f4c434392a3f3d9dda935ec203988f7e177f960 (#295) | Aggregate turn cap opt-in; text-only delay must not consume it; actual visual work starts a positive cap | tests/vision-budget-activation.test.js, seed 2951, 150 randomized combinations of opt-in value, pre-vision delay, boundary offset, and next turn | new property pending CI |
| 8b9cfab2d538975e888bbd8e7a6163394fe096f9 (#294, fixes #293) | Historical 180s default was superseded by #295; preserve first-call activation and cap boundary, do not resurrect the superseded default | same property, including explicit 120s and 600s caps; existing #295 example regressions | new property pending CI |
| 908e7c0ffe599935ac6d20fd0a748dfd69cdc034 (#398, issue 307 regression suite) | Public and runtime per-task default must agree on 120s; aggregate deadline remains separate | existing tests/issue-307-regression.test.js; native numeric boundary migration #946 | original default-coherence regression retained; full default parity property not yet implemented |

The historical diffs were inspected at their exact commit IDs. The property is not a claim that every historical defect has been independently reproduced. #949 also verifies a separate stable Session TTL/LRU equivalence against a full-scan model, including clock rewind and timestamp edits. The SMT file session-ttl-bound.smt2 validates the abstract lower-bound induction; it does not prove JavaScript integration or Host scheduling.
