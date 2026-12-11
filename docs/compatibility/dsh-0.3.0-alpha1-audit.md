# DSH 0.3.0-alpha.1 qualification candidate

**Historical #985 candidate record.** Final head `11b1c9619dedb874d49995850d1522f05e078a7d` passed all 16 workflows (main CI 38 success, 1 policy skip; Alpha exact gate 6/6) and was squash-merged as `10c6f93146ecbc20b0ca1f3fa43a0ecd50ae0b62`. No npm publication followed. The text below records the original candidate scope; the live admission policy is in [Host support window](../architecture/dsh-support-window.md). Published DVR 3.6.0 and its recommended Host are unchanged. This candidate permits exactly 0.3.0-alpha.1 to exercise normal Host admission; it does not admit alpha.2, RCs or stable 0.3, or add the candidate to Doctor's verified list. Retain the old Host floor and negative admission checks.

- Release: https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1 (2026-12-11 13:42:33 UTC).
- Exact upstream: 741a7ae1a55f760398cf93ae3fd9dbd97cb07e90; previous alpha pin da0d9842537f4ce472691d53ad9467eaa5a0b0a8 (0.2.3-alpha.4).
- Official comparison: https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.2.3-alpha.4...dsh-v0.3.0-alpha.1 (744 commits; compare API file list capped at 300).
- DVR baseline: b7d98653a34d573e8af60d559f4d3a8d211cf669. Upstream Node: ^24.22.3 || >=26.13.1; pnpm 11.28.5. Existing exact Alpha job uses Node 24.22.3.

## Confirmed source-level incompatibilities and first fixes

1. New AgentLoop.Config rejects every explicit agents value (z.never). All twelve discovered empty-list real-Host fixtures omit it, which also selects the old floor/RC/alpha.4 default empty array. The continuable-subagent fixture uses ctx.agents.create(...).agent, available at the existing minimum Host. The precise new source still has a forwarding agentLoop.create method; migration removes the unnecessary intermediary, not a proven missing method. No production Agent creation behavior is changed.
2. SessionProjectionRegistry still exposes stateOf(session, key) in this exact release but marks it deprecated, delegates registration to SessionData, and recommends awaited registration handles or domain services. The four DVR readers (session-turn-resolver, native-vision-control-state, session-vision-mode-authority, agent-prestep-model-routing) need behavioral qualification; do not eagerly replace a working fallback with private state or mutate the Host-owned projection. Do not claim migration complete.
3. Update all three locked source checkouts, their equality guards and pin-contract tests together. Keep stable/RC source pins unchanged.

## Original required qualification plan

- Exact source and Host-owned Sharp, engine admission including negative controls, egress/sandbox authorization, existing minimum/recommended/current RC real-Host matrices.
- Real Chromium cold Vision and reload; mixed attachments; Settings mount/save/readback and home patch reload; native Windows/macOS renderer; multi-plugin recompose and independent RPC.
- Chat Mode and imported DeepSeek Sessions, model identity and twin registration, SessionData-backed selection/inbox/cold resume and continuable subagent authorization; no test-only bypass of Host policy.
- Anthropic replay/signature, pi-ai image token handling and native text/image parity; Linux Desktop AppImage remains separate evidence.
- Investigate every failure before landing. No release, tag, npm publication, broad 0.3 admission or verified evidence update as part of initial draft.


## Adversarial review follow-up

- Keep the previous published support policy and the source candidate separate. Read the diagnostic admission range from DVR's own manifest; missing or invalid manifest policy cannot produce a successful verdict. The legacy optional peer remains a refusal guard and is checked against the manifest. Do not add a version-specific runtime dispatch branch.
- Do not infer the actual Desktop Host Node version from Doctor's process or installed profile packages. The upstream source gate already validates its real root engines.node. Document both runtime floors separately; no new hard-coded Host-version-to-Node matrix in production.
- Run the existing provider authority, durable Vision/cold resume, PTC and child Gateway authorization contracts on the exact moving Alpha source as well as the old pinned preview. No new workflow or version-specific behavioral clone. The initial head's successful Linux/Windows source, Chromium and Windows Desktop jobs are historical evidence only; rerun on the follow-up head.
- Preserve the existing Session Projection read paths until a concrete authority/behavior mismatch is found. A deprecated but working Host seam is preferable to a speculative replacement that reads released or errored state. Imported synthetic file cards and new chat-mode-specific behavior remain separate unverified paths.

### Published npm and exact-source fixture corrections

On `f675e07d86a2c5e0ba4095af2d73ebe896f36fd9` the npm alpha dist-tag had advanced to 0.3.0-alpha.1. Both Node canaries failed before actual DVR behavior: the Host capability fixture asserted a pending projection service; the packed native lifecycle fixture called DVR before Tools had activated. The exact source now declares SessionProjectionRegistry.inject = ['sessionData']; the official upstream AgentLoop testkit mounts the persisted SessionData provider before projections. Match that actual service topology, without manufacturing a provider or suppressing any assertion. The new Linux source gate passed the pi-ai authority and durable default/cold-resume checks, but the PTC fixture tried to mount the definitions-only session module's missing default. Use the real split SessionStore and persisted provider when that package shape is present. Run independent real-Host behavior checks even if a sibling fails, while preserving failure of the gate.

The import source constructs nonempty seed data with header.isSeeded=false and announces startup. The actual SessionStore computes firstLiveSeq from the replayed log length before any lifecycle markers; DVR already requires firstLiveSeq === 0, inheritedEventCount === 0 and an absent request header for automatic new-session grants. Nonempty imported logs fail that condition. This is source-level evidence, not a complete account-import end-to-end test. No production policy change is warranted merely by this source move.

On `bdd6e8b729aad571cf0b169e2182b8d6a12447b6`, the published alpha canary passed all three real contracts on Node 24.22.3 and 26.13.1 against npm 0.3.0-alpha.1 (including process-restart image continuity). The exact Linux alpha job completed the provider, durable Vision/cold resume, PTC, child Gateway authorization and sandboxed publication steps successfully. The separate three-channel canary passed stable and next but preview failed because its isolated installation omitted the official persisted SessionData provider. Install the provider at the same exact release whenever the split session family is installed, just as the dedicated alpha canary already does. No cross-generation package or fallback state implementation. All results must be repeated on the new head.
