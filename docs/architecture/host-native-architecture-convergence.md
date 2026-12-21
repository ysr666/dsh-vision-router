# Host-native architecture convergence — Phase A

## Scope and baselines

DVR `f7537429e49cef8f4e8038e3502756633d211e9e` (3.6.2), DSH master `d87fa15ef2c744cab21b4684eb7bd3d882c36a39`, source reference `dsh-v0.3.0-rc.2`, floor `b830ec950faba0a46dda564be3e2d854afed94f1` (0.2.1-rc.5), recommended 0.2.2-rc.1, current CI pin 0.2.2-rc.5 (`9c2670d3bce5275e0d1610272958121af87787bb`). These are distinct qualification targets. #999 is merged; #1000 tracks the DVR integration boundary, not an established upstream bug.

DSH's [readiness ADR](https://github.com/deepseek-ai/deepseek-harness/blob/d87fa15ef2c744cab21b4684eb7bd3d882c36a39/.agents/notes/archived/bug-fix/2026-08-12-onboarding-reads-every-provider.md) and [tests](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/packages/client/ui-settings-models/tests/readiness.client.spec.ts) intentionally accept registered routes with provider-native authentication; catalog discovery is advisory and may be transient. Desktop welcome uses named credential references and account state, not this projection. No global filtering, synthetic credentials, or upstream changes.

## Contract ledger (static audit; execution pending unless CI provides evidence)

| Contract | vision-http | vision-chain | official wrapper / twin |
|---|---|---|---|
| exact provider/model, catalog | exact HTTP model lookup; empty catalog | composite identity; resolver currently accepts arbitrary model id | official catalog admission / source resolver; dormant fails closed |
| messages / system | text/image serialization, lossy tool history; top-level system not forwarded | forwards to native path; corrected direct path needs audit | delegated source; inspect replay and system prefix |
| tools / toolHistory | no full tool protocol, silent loss candidate | fallback must preserve or reject original semantics | source authority, check replay and tool history |
| maxTokens / temperature / stop | caller controls not forwarded in core HTTP adapter | candidate-specific budget and controls | exact source model authority |
| reasoningEffort | no advertised selectable reasoning; HTTP backend config can set wire effort | clears caller effort across candidates; determine default vs explicit | preserve explicit valid effort, delegated defaults |
| signal / sessionId | propagated; image-read failure must fail closed | combined deadlines and isolated candidate events | cancellation and prepared generation pinning |
| replay / attribution | no native replay claim; verify request egress attribution | validate cross-provider replay and fallback | preserve native ownership and exact route |
| purpose | minimum supports only compaction/session-title; rc.2 supports extension | ordinary whole-turn must not be marked auxiliary | transparent requests preserve caller purpose |

Evidence paths: `src/index.js` (1011–1181 HTTP, 1233–1365 wrapper, 1432–1625 twins, 2080–2440 chain, 1900 auxiliary dispatch), `vision-tool-runtime-boundary.js`, `local-vision-stabilizer.js`, `adapter-update-coalescer.js`, `agent-prestep-model-routing.js`, `replay-delegation.js`. DSH [adapter guide](https://github.com/deepseek-ai/deepseek-harness/blob/d87fa15ef2c744cab21b4684eb7bd3d882c36a39/docs/user/develop/practice/llm-adapter.md), `GenerateOptions`, actual `LlmRuntime.prepareCall`, and provider wire rules are authoritative. The actual stop field is `stop`.

## Route identity and lifecycle ledger

- HTTP/backend IDs in current default provider settings, local vision, diagnostics, benchmark evidence and execution order do not alone require global registration. Direct HTTP fallback already uses existing transport. Host-visible HTTP selection and chain-disabled whole-turn routing do need a real route today.
- Chain only mounts for explicit whole-turn routing; pre-step uses native Agent selection and persists it. Historical selection/replay and current default profile references cannot be deleted based on today's settings alone.
- Official wrapper and generated twins bridge text-only image admission. Native Session vision policy (#865) may make some automatic twins unnecessary, but mixed catalogs and unknown modality require model-level decisions. Explicit and historical routes must survive #983 startup/reload.
- Audit register-time endpoint aliases, local stability, prepareCall fallback, proxy, ownership, settings and audit side effects before moving execution. Reuse existing VisionProviderTransport, backend runtime policy, registry, planner and Session authority. No new parallel service hierarchy.
- Do not rely on global name suffixes as ownership evidence; retain generation-specific ownership. Foreign route collisions and already prepared calls need adversarial tests.

## Phase A executable evidence

- `tests/core.test.js`: actual Core HTTP adapter with synthetic intercepted fetch, six requests for plain/system/token/temperature/stop/tools, records the known negative wire baseline; also disabled backend registration + dormant identity. Phase B must replace negative observations with forward-or-reject contracts, not preserve bugs.
- `scripts/issue-865-native-policy-real-plugin-host.mjs`: existing real pinned Host + production plugin apply, actual HTTP registration/catalog, upstream join and readiness with a missing-key fixture. This is real registry + client-function characterization, not full Web UI onboarding and not real external inference.
- Existing Host renderer/Session gates already exercise native policy, tools-first, whole-turn, settings, cold replay and ownership; they are retained, not substitutes for the new missing-key browser fixture.
- Outstanding: full fresh-profile no-credential Web/Models baseline with and without DVR, exact rc.2 Desktop qualification, complete per-adapter captured wire matrix (local protocols, toolHistory, reasoning, cancellation, replay, attribution), persisted route inventory, paid quality/performance pairing. Do not claim these completed until measured.

## Phase B: vision-http sampling wire

- Core and the public local-registration wrapper honor an explicit caller `temperature` (including zero). The local dispatcher still uses configured `temperature` if no caller value is present and keeps its configured `top_p`; undispatched fields are not synthesized.
- Preserve the exact nonempty caller stop list, names and order: Chat Completions writes `stop` ([OpenAI](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Ollama](https://docs.ollama.com/api/openai-compatibility), [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/chat-completions)); Anthropic Messages writes `stop_sequences` ([Anthropic](https://platform.claude.com/docs/en/api/messages/create), [Ollama](https://docs.ollama.com/api/anthropic-compatibility)). An empty list is a no-op.
- [LM Studio native chat](https://lmstudio.ai/docs/developer/rest/chat) documents `temperature` but no stop option. An explicit nonempty stop list returns `UNSUPPORTED_OPTION` before attachment processing or provider dispatch, without changing the configured protocol.
- Before egress, malformed sampling inputs return `INVALID_REQUEST`. Valid values are not silently clamped, filtered or translated across models; provider/model restrictions may still reject them (e.g. [new Claude models/versions](https://platform.claude.com/docs/en/api/migration-2026-10-21)). Captured fixture wire is not proof of live model compliance. Corrected-direct Chain policy, tool semantics and complete real Host qualification remain pending.

## Execution gates (separate PRs)

A: baseline evidence, no production behavior change. B: correct each adapter's lossless forwarding or explicit pre-I/O rejection; preserve supported old whole-turn scenarios with real Host acceptance, not blanket rejection of tool schemas. C: converge internal dispatch into existing execution/transport, retain registrations until equivalence. D: remove only registrations with proven no Host selection/replay/deployment consumers, preserve IDs and #983. E: model-level native/twin policy, explicit/unknown/historical compatibility. F: version-gated purpose, retire obsolete code with deletion proof, paired quality/performance and full Host matrix.

Per-PR CI and log evidence; no merge/release/version bump from this plan alone. No production changes in A. No scheduled automation or CI-authored commits.
