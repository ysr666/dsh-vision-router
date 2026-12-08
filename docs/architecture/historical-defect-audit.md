# Historical defect → property audit

Baseline: `8ec1127048607bd8218d85be98cb84c2e1490cf3` (all commits reachable from main at that exact SHA).

## Complete commit enumeration, incomplete defect classification

- 2,577 commits enumerated through 27 paginated API responses (26 non-empty, final page empty); each chunk has distinct commit SHAs.
- 863 subject-based review candidates (case-insensitive whole-word fix/fixes/fixed or regression/bug substring); 330 of these contain a numbered issue/PR mention.
- 1,714 other commits remain reviewable, not declared bug-free.
- Three TSV files contain every enumerated commit, not only the candidate subset: 1,000 + 1,000 + 577 rows. They intentionally do not count a commit as a unique defect or a mention as verified coverage. A fix may be split across commits, squashed, or described without keywords. Merge commits can duplicate discussion. The audit does not include unmerged branches or external issues without a reachable commit.
- Earliest enumerated commit: `24ee75e6388f976353a40576dbeb63c1512c9404` (2026-08-13).
- Do not add the inventory row count to property coverage.

## Existing property work (separate, unmerged Draft PRs)

| Scope | Evidence | Status at audit creation |
|---|---|---|
| Historical image evidence and per-session policy | #935, tests/issue-865-append-only-image-evidence.test.js and tests/session-vision-policy.test.js | 18/18 workflows passed |
| Image tree rewrite, identity and single-flight | #936 | implementation and properties, remaining CI |
| Deployment identity and long key isolation | #937 | implementation and properties, remaining CI |
| Native Settings ownership | #938, #939 | migrated tests and properties, remaining CI |
| Async routing observation publication | #940 | 120 finite scenarios and 200 random samples; core tests passed |
| Projected attachment authority | #941 | 350 random scenarios and operation-count guard, remaining CI |
| Native model catalog ownership | #942 | 150 random scenarios, remaining CI |

## Review protocol

Each candidate must be reviewed against its actual diff and linked issue (when present); identify a behavioral invariant, map it to one or more production-path property tests, confirm the old implementation violates a property or documented minimal counterexample, and confirm the fixed implementation passes. A test may cover multiple defects when their causal invariant is the same. Do not credit old snapshot/regex checks as property tests merely because the title contains “regression”. Keep release, documentation, and CI-only fixes distinguished from runtime behavior. For non-runtime fixes use the relevant configuration/build/lifecycle property rather than inventing a runtime bug. Record a reason for exclusions; deduplicate by invariant and cause rather than by commit subject.

The inventory is a fixed baseline, not a claim that all defects are classified or formally verified.
