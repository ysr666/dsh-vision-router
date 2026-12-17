# Phase B / #1000: whole-turn HTTP tool admission

This is characterization, not a capability or admission change. It runs DVR's public plugin, actual Host AgentLoop, Session, native tool executor and DeepSeek Messages adapter, and the OpenAI-compatible DVR wire against synthetic responses. No account, outside model, or user data is used. The Chain cases use a text turn with an explicitly selected legacy Chain route and place HTTP first through DVR's existing execution-order scope; native remains in the eligible configured candidate list. The default tools-first fixture has an actual stored image.

## Pinned reproduction

Build the current DVR candidate and check out and install dependencies for the exact Host SHA in `config/dsh-current-host-pin.json` (0.2.2-rc.5). Run from the DVR root:

```sh
node scripts/build-source-artifacts.mjs
H=/path/to/pinned/deepseek-harness
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-vision-http-tool-admission-host.mjs
```

| Scenario | Host and captured wire evidence |
|---|---|
| Default routing OFF, text twin's Vision enabled | Native chat gets callable `vision_describe`; actual native executor runs it. The independent HTTP visual request receives image bytes and no conversation tool schema/history. Native resumes with paired `tool_use` / `tool_result` and the selected public identity is stable. |
| Legacy Chain, healthy HTTP first, native configured | Even a normal text request where no tool runs contains current Host declarations. HTTP silently drops them, returns text, and shadows the native candidate. |
| Legacy Chain, HTTP fails before publishing any visible answer | Exact native adapter receives active schemas and executes a real tool. But the native wire lacks the recorded update frame (the schema is immediate, not deferred), and the next HTTP attempt emits `role: tool` without its call ID or a corresponding `tool_calls` frame. Native continuation sees the call/result but not its signed replay. The durable message still has the original opaque envelope and the outer Chain's provider/model, not the winning backend identity. |
| Direct exact native control | Same tool registry and provider wire, but the native adapter receives the deferred definition plus `tool_addition` after a tool is registered. Its next call has the native signature and correlated result. |
| Direct/persisted `vision-http` selection with native candidate also configured | It is not a Chain request and does not invoke the native candidate. The Host declares tools, HTTP omits them, and the saved source is still the explicit HTTP route. |

On the inspected DVR baseline `b0061ed`, one separate twin replay edge is visible: signed **stop** replay reaches the twin's next native request; signed **tool-calls** replay remains in the durable log but does not reach the native continuation. `stampDelegatedDeepSeekReplayChunk` on that baseline stamps only `stop`. The scoped repair for the exact owned twin restores signed tool-calls on that same native continuation (fixture rerun on the same Host); the separate Chain fallback still lacks native sender/replay provenance. The fixture does not qualify a live provider, image-bearing whole-turn fallback, every protocol, UI, or cold replay.

## What the Host actually knows

- [AgentLoop's pre-step and request builder](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts) capture the selected route **before** resolving the scoped tool set, assemble its schemas even when an ordinary user message does not request a tool, and attach `session.toolHistory()` to each loop request. The documented process-local AgentLoop marker identifies a loop-owned request at the initial stream waterfall, not intent to use tools or evidence that a candidate can process them.
- [LlmRuntime's prepared dispatch](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts) freezes config/adapter identity. It projects tools and filters foreign replay **before** handing the request to each adapter. [Tool projection](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/content.ts) removes developer updates for a target without an update mode, and cannot reconstruct native updates on nested dispatch if the matching developer messages were already discarded. The runtime's [exact model info](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/types.ts) declares incremental `toolUpdate`, not general tool-call capability. An absent update mode can still support complete current tool declarations. The fact that a model is native, image-capable, or listed does not establish tool support.
- AgentLoop stamps the durable sender with the **prepared outer selection**. A legacy Chain's selected composite is a public route ID, not a guarantee about the winning backend or a basis for reconstructing replay. Native fallback currently performs a second Host projection, not transparent native delegation. Hand-building an empty tools list or removing only schema fields at egress is not a valid way to authorize tool-free inference.

## Admission gate to implement next

1. Keep independent vision-tool jobs on their own bounded prompt/image contract, with no conversational tool schemas, updates, calls, or results. Test their actual path, not an inferred guard keyed on missing `purpose` (ordinary and some auxiliary calls have no purpose). Keep the already selected exact tool-capable native chat/twin as the default conversation route.
2. For legacy whole-turn admission, check the Host-shaped request for active declarations **and** actual protocol-bearing history (assistant call IDs, tool results, current declaration updates). A folded historical baseline alone is not a new tool request; do not strip or infer permissions from arbitrary prompt text. For allowed native fallback, require explicit existing route policy plus real satisfaction of the tool protocol for the exact prepared model, not a name heuristic or provider-agnostic `toolUpdate` check. Skip known incapable candidates before attachment reads, credentials, and model I/O; classify a request incompatibility separately from backend health. Until scope and provenance are preserved, do not make an implicit native selection for a persisted direct HTTP route. Expose an actionable incompatibility or migrate via explicit supported selection, not an unconfigured transport or hidden model switch.
3. Preserve the original Host projection input and exact provider/model identity for native continuations. A safe design either selects an authorized exact native route **before** Host step preparation/attribution, or adds a generation-bound, owned nested-dispatch solution that can prove both pre-projection input provenance and successful exact native response ownership. Never rebind by composite ID, suffix, arbitrary replay payload, or current candidate order; do not edit durable history or erase schemas. Once any tool has run, do not replay its invocation against a second adapter. The minimal next acceptance case should include incremental schema update, real native call/result, signed same-candidate continuation, different-candidate state rejection, explicit direct route, and a no-eligible-native case. Extend to cold resume, image-bearing Chain and every supported Host version before replacing the baseline.

The known corrected-direct Chain tool guard is already narrowly scoped; the observations above are why copying it verbatim to all HTTP or declaring fallback equivalent would be premature.

## Direct adapter admission follow-up

Explicit direct `vision-http` now returns `UNSUPPORTED_CONTENT` for
actual Host tool call or result frames it cannot represent, before
attachment reads, credential lookup, or provider dispatch. This covers
both HTTP Core and the local registered adapter. It never changes the
selected route or edits history. Merely offered declarations, stale
declaration baselines, and a removal update without a call remain
eligible, as does an ordinary prompt containing tool-shaped text.

Synthetic real AgentLoop and prepared-request controls on pinned rc.5
and shipped rc.2 backend confirmed the boundary, including no successful
assistant publication on rejection and a healthy subsequent request.
Separate pinned local OpenAI/Messages controls and the automated Core
and local-stabilizer tests cover the same narrow rejection. Run the
checked-in focused tests after building DVR:

```sh
pnpm build
node --test tests/core.test.js tests/local-vision-stabilizer.test.js
```

The existing tools-first auxiliary lane and DVR-owned nested Chain
route are unchanged. This does not repair the Chain's lossy tool history
or authorize it to replay another adapter's private state. See the
[separate replay authority evidence](host-native-chain-replay-authority.md).
