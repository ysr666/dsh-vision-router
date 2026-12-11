# DSH 0.3.0-alpha.1 qualification candidate

**Draft; not certified; do not merge or publish until exact-head acceptance.** Published DVR 3.6.0 and its recommended Host are unchanged. This candidate permits exactly 0.3.0-alpha.1 to exercise normal Host admission; it does not admit alpha.2, RCs or stable 0.3, or add the candidate to Doctor's verified list. Retain the old Host floor and negative admission checks.

- Release: https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1 (2026-12-11 13:42:33 UTC).
- Exact upstream: 741a7ae1a55f760398cf93ae3fd9dbd97cb07e90; previous alpha pin da0d9842537f4ce472691d53ad9467eaa5a0b0a8 (0.2.3-alpha.4).
- Official comparison: https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.2.3-alpha.4...dsh-v0.3.0-alpha.1 (744 commits; compare API file list capped at 300).
- DVR baseline: b7d98653a34d573e8af60d559f4d3a8d211cf669. Upstream Node: ^24.22.3 || >=26.13.1; pnpm 11.28.5. Existing exact Alpha job uses Node 24.22.3.

## Confirmed source-level incompatibilities and first fixes

1. New AgentLoop.Config rejects every explicit agents value (z.never). All twelve discovered empty-list real-Host fixtures omit it, which also selects the old floor/RC/alpha.4 default empty array. The continuable-subagent fixture uses ctx.agents.create(...).agent, available at the existing minimum Host. No production Agent creation behavior is changed.
2. SessionProjectionRegistry still exposes stateOf(session, key) in this exact release but marks it deprecated, delegates registration to SessionData, and recommends awaited registration handles or domain services. The four DVR readers (session-turn-resolver, native-vision-control-state, session-vision-mode-authority, agent-prestep-model-routing) need behavioral qualification; do not eagerly replace a working fallback with private state or mutate the Host-owned projection. Do not claim migration complete.
3. Update all three locked source checkouts, their equality guards and pin-contract tests together. Keep stable/RC source pins unchanged.

## Required qualification (not yet executed)

- Exact source and Host-owned Sharp, engine admission including negative controls, egress/sandbox authorization, existing minimum/recommended/current RC real-Host matrices.
- Real Chromium cold Vision and reload; mixed attachments; Settings mount/save/readback and home patch reload; native Windows/macOS renderer; multi-plugin recompose and independent RPC.
- Chat Mode and imported DeepSeek Sessions, model identity and twin registration, SessionData-backed selection/inbox/cold resume and continuable subagent authorization; no test-only bypass of Host policy.
- Anthropic replay/signature, pi-ai image token handling and native text/image parity; Linux Desktop AppImage remains separate evidence.
- Investigate every failure before landing. No release, tag, npm publication, broad 0.3 admission or verified evidence update as part of initial draft.
