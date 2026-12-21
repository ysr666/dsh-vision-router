# #1000 follow-up: generic Chain replay authority at Host 0.2.2-rc.5

**No-go on the pinned contract.** The Host transports opaque adapter replay
metadata but does not let a generic composite preserve its durable owner
while separately authorizing replay for the exact nested adapter that won a
fallback. This does not contradict the already-tested fixed-source owned
DeepSeek twin support; that is DVR compatibility with stricter protocol and
ownership checks, not a Host-native generic delegation hook.

## Immutable source evidence

Relevant LlmRuntime, stream types, AgentLoop, DeepSeek and pi-ai source
files were compared byte-for-byte with the immutable pin below.

- [StreamChunk and ReplayEnvelope](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/types.ts#L467-L508):
  finish contains reason and optional lossless replay, not a trusted producer
  identity. Envelope response and per-block entries are opaque.
- [AgentLoop settlement](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts#L547-L588)
  assigns durable provider/model from the frozen outer request; only the
  assembled replay envelope is sourced from the finish. Observational
  assistant-stream callbacks are not a settlement-source override.
- [LlmRuntime replay gate](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L1035-L1055)
  compares the current registration of the stored source provider to the
  target's adapter object. It ignores envelope fields and preserves the
  historical provider/model even when dropping private state. The current
  source-lookup rule is not a portable persisted adapter-generation receipt.
- [Prepared call and stream waterfall](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L183-L215)
  binds config to an adapter generation, but invokes the
  [regular waterfall](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L1189-L1198).
  The [documented callback](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L63-L76)
  can wrap, observe or short-circuit; it cannot attest which adapter ran
  from finish shape alone and must not mutate the loop-owned envelope.
- Shared same-instance registrations only pass the first Host gate.
  [DeepSeek Messages](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/replay.ts#L48-L63)
  still verifies model and aligned block identity;
  [pi-ai](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-pi-ai/src/replay.ts#L193-L205)
  additionally verifies the provider. No adapter should accept a composite
  selection ID or someone's payload claim as proof that it produced state.
- [Session projections](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/session/src/index.ts#L1144-L1169)
  interpret logged, registered content-projection decisions, not
  per-destination adapter authority. Rewriting derived source to native
  before outer dispatch just moves the filter loss outward. The
  [persisted event policy](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/session/src/known-event-types.ts#L8-L22)
  rejects unknown required events and only permits genuinely ignorable
  external events as compatible log data. A required replay sidecar is
  therefore neither a transparent authority mechanism nor a portability fix.

## Observed matrix

Synthetic `scripts/issue-1000-chain-replay-authority-host.mjs` uses the real pinned LlmRuntime,
distinct in-memory Chain/native adapters, no network, and a frozen
assistant history. The earlier DVR Host tool-admission fixture independently
observed the same Chain result on the actual DeepSeek wire.

| History / dispatch | Outer Chain sees replay | Destination sees replay |
|---|---:|---:|
| Chain source and matching nested backend written inside opaque replay | yes | no |
| Native source through Chain, same exact native destination | no | no |
| Direct same-instance native alias | n/a | yes at Host boundary |

A prepared native handle in the same probe can return the same replay
envelope via a synthetic documented waterfall short-circuit while its
native adapter is never called. Original source/replay records stay intact.

Run offline with Node 24 and the pinned, dependency-installed Host:
`DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" "$H/node_modules/.bin/tsx" scripts/issue-1000-chain-replay-authority-host.mjs`.

## Decision

Keep generic Chain neutral replay/degradation as the existing behavior,
without claiming transparent native continuation. Use explicit exact
native selection before Host capture when the route must own tool/replay
fidelity. If generic forwarding is required, address it as a separate
Host design: bind exact per-candidate preparation, publish a typed
provenance receipt only for the successful actually executed candidate,
distinguish durable Session owner from transport replay owner, and allow
replay only on a matching authorized live/cold destination with preserved
request prefix/tool projection. Avoid an inferred composite identity,
payload-driven rebinding, global Host patches, or rewriting historical
source. Acceptance would need same/different provider/model/protocol,
replacement/HMR, synthetic middleware settlement, retries, tool pairs
and real cold restore; the scratch probe does not claim any such design
has landed.
