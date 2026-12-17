# #1000: settled budget replay through a fixed-source twin

**HOLD at DVR `615581e74debbcfc1011b12b21754d12843556af`.** The
mismatch reproduces, but the supported Host interfaces do not attest which
native producer emitted the delegated terminal frame. Do not authenticate
a newly eligible replay by its shape, provider name, or successful body
alone. Keep current `stop` and owned `tool-calls` behavior unchanged.

## Observed scope

The unchanged offline end-to-end probe loaded the built public DVR entry into
real Host AgentLoop and the native DeepSeek Messages adapter: pinned
`0.2.2-rc.5` (Node 24.9.0) and shipped macOS `0.3.0-rc.2` (Node 24.22.3,
Electron Node-only). Each ran with a temporary profile and synthetic
in-memory transport. This was warm continuation only, with no live provider,
personal Session data, actual credentials, or Desktop UI.

| Initial path | Terminal | Reasoning signature retained in Session | Signature on exact same source/model on next wire |
| --- | --- | --- | --- |
| Native | `stop` | yes | yes |
| Native | `max-tokens` | yes | yes |
| Owned fixed-source twin | `stop` | yes | yes |
| Owned fixed-source twin | `max-tokens` | yes | no |

The capped twin retains reasoning and visible text, measured usage, public
provider/model and the actual `max-tokens` outcome. The next request still
carries that visible history. Only opaque signature forwarding differs
from the native control. Same-process continuation is not evidence of
cold restore; the [owned tool-replay restart fixture](host-native-rc2-owned-tool-replay-cold-evidence.md)
covers a different terminal case.

## Why HOLD despite the native parity gap

- The native translator emits capped replay only after `message_stop` with
  settled blocks. The Host assembler drops capped tool calls and their
  metadata, then AgentLoop settles `max-tokens` without executing tools.
  These rules prove lifecycle and alignment, not who returned a frame at
  the DVR twin boundary. A capped text block can be structurally closed
  while the answer is not complete; neither the text nor finish is to be
  upgraded to a normal stop.
  [Translator](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/translate.ts#L151-L178),
  [assembler](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/assembler.ts#L131-L150),
  [settlement](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts#L572-L596).
- DVR's private token proves an **outer** generated twin generation for
  transparent input restoration. The body delegates to `ctx.llm.stream`;
  neither that token nor the fixed route binds the terminal frame to an
  inner native dispatch. The public prepared-call handle pins which
  registration *would* dispatch but still invokes the documented replaceable
  `llm/stream` waterfall. Its return type exposes no terminal producer
  receipt. The existing [in-memory contract fixture](host-native-chain-replay-authority.md#observed-matrix)
  verifies this property independently. A registration lookup, adapter
  class, or duplicated name therefore cannot settle it.
  [Prepared dispatch](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L975-L1038),
  [waterfall](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L1185-L1198),
  [opaque finish shape](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/types.ts#L467-L508).
- The current registration is not a connection-generation receipt either:
  the native adapter resolves request-local connection facts in preparation.
  A request-extension commit observes HTTP 2xx **before** the native SSE
  translator, not the parser's accepted terminal frame. These interfaces
  cannot replace producer and destination checks. Don't invoke an adapter
  directly to sidestep the Host's projections, defaults, failure handling,
  or middleware.
  [Connection](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/adapter.ts#L50-L63),
  [extension acceptance](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/adapter.ts#L157-L170).

## Smallest acceptable follow-up

Ask for a supported Host replay-provenance seam at actual native terminal
settlement, before generic middleware can substitute another result. It
should distinguish the durable public selection from the exact producing
native adapter, model, protocol and connection generation. Rebinding must
be tied to that accepted output and a matching destination under the Host's
own replay gate, not inferred from metadata inside a response. Prefer
warm-only proof first; absent or invalid proof degrades to ordinary history.

First qualify only current, settled reasoning/text with an unchanged
signature and aligned blocks, no tool frames, no abort, refusal, transport
truncation, error, or unfinished block. Verify same-route parity on each
supported Host; different provider/model/protocol or a new registration or
connection generation stays neutral. Preserve public source, visible
content, terminal outcome and usage; no alternate selection, generic
Chain support, historical backfill, or raw signatures in diagnostic traces.
