# Host-owned native model selection before capture (#1000)

A Session can select an exact native model **before the next Host step**
without replacing its log, options or prepared request. That selection alone
does **not** outrank DVR's opt-in legacy image-routing policy. This note and
fixture establish the transition boundary; they do not add a migration,
change the picker, or qualify a live model.

## Source contract

- On [pinned Host 0.2.2-rc.5](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/api/session-controller/src/commands.ts#L161-L190),
  `session/selectModel` delegates to the Session command owner. It requires a
  currently advertised exact provider/model and validates request controls
  with `LlmRuntime.resolveCallConfig` before `agent.model.select`. It records
  the original requested effort (or omission); it does not persist a
  resolved adapter default as an explicit effort. The command returns the
  recorded selection without waiting for its **separate default-model save**.
  Do not use the picker Remote as a hidden Session-only mutation.
- The [Host selection projection](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent/src/model-selection.ts#L52-L120)
  reads pending selection before last used, then launcher options. A
  matching request header retires pending. `Agent.model.select` appends an
  event synchronously and has no default-settings side effect or catalog
  validation of its own. Repeating the same recorded selection can be a
  no-op: absence of a new event does not prove there was no user click.
- The [Host image-admission chain](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/api/session-controller/src/agent.ts#L245-L254)
  orders image prompt admission and selection for that Agent. An ordinary
  text prompt does not share that chain. Pick first, await the selection,
  then deliver the prompt; don't rely on the order of two concurrent
  requests. This isn't a lock against already-admitted/queued work or
  another actor selecting a model. Acceptance is an in-memory Session-log
  commit, not a disk durability or successful inference receipt; the
  fixture explicitly flushes before reopen.
- [AgentLoop](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts#L289-L310)
  claims the inbox batch and captures `agent.model.current()` before
  resolving the scoped ToolSet or assembling its prompt. The
  `agent/pre-step` waterfall is already too late to replace that captured
  choice, and `agent/request` refuses substitutions for provider, model or
  reasoning effort. Retrying a frozen step is not a new choice. Do not
  mutate in `session/event` either: it is inside non-reentrant publication.
  A subsequent prepared call binds the then-current adapter generation;
  metadata validation during selection does not pin that later dispatch.
- Source-only cross-check:
  [0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/blob/3c8592f5417a5cb74e52832ac656260f3a3b58ee/packages/core/agent-loop/src/agent.ts#L286-L305)
  maintains the same capture order and late-switch refusal; its
  [selection command](https://github.com/deepseek-ai/deepseek-harness/blob/3c8592f5417a5cb74e52832ac656260f3a3b58ee/packages/api/session-controller/src/commands.ts#L161-L188)
  shares the image-admission chain and default-save behavior. This fixture
  does not execute the 0.3.0-rc.2, support floor, or moving-master Hosts.

## Measured transitions

The pinned Host command implementation behind the Remote, AgentLoop,
AttachmentLocal, Host Storage/StorageDomain, JSONL writer and DVR public
plugin are real. Inference uses a synthetic registered native image adapter
with two selectable efforts. The default saver is a held fixture, unused
file receipts are stubbed, and all real network is blocked. This is a
same-process writer close/reopen, not a crash-recovery test or UI test.

1. Begin with a recorded legacy Chain choice; an invalid native effort is
   refused without a new event or any default write. Select a listed native
   model and its exact valid effort. Even while the default-save promise is
   pending, the Session has a new pending model choice and no request.
   Flush and close; reopen with the wrong legacy launcher default and the
   native choice is recovered, before any inference.
2. **Default / routing OFF:** a real admitted fixture image captures native
   provider/model/effort. Agent header, native request and durable assistant
   source agree. A late selection in `agent/pre-step` changes only the next
   request. Changing the current model in `agent/request` fails before
   inference.
3. **Explicit legacy routing ON:** the same recovered native choice has
   another durable Chain event appended after the image is admitted and
   before Host capture. The fallback's underlying native model in this
   fixture happens to be the same one, but its default effort is applied
   and the Host attributes the assistant to the Chain composite instead.
   The public catalog/selection receipt therefore isn't proof of the
   execution route. No history was edited.

## Concrete safe transition

Keep the ordinary user-controlled native selection on the existing Host
selection surface. Offer a qualified exact target, and commit it only for
the intended Session after explicit choice and before delivering the next
input. Before describing this as a move off legacy whole-turn routing,
confirm that its policy is off or supply an explicit, separately scoped
Session opt-out; a picker change alone under legacy routing is not that
opt-out. Do not automatically change global defaults or DVR settings, and
do not reinterpret choosing any image model as consent to change the
user's selected tool policy.

A future Session-only transition should run on the owned live Agent, only
for an explicitly authorized route, after exact adapter/model/capability
validation. Fence re-entrant/active steps and reject a superseded selection,
cancelled operation, disposed Agent, or replaced adapter rather than
overwriting a newer choice. Use existing Host model selection to record the
change, leaving old assistant sources/replay untouched. An explicit
request to switch is not the same as passively discovering an eligible
fallback: the assembled tool schema appears only after route capture.
Keep the previously verified independent visual-tool path and don't route
full-history conversations by guessing from tool names, provider IDs,
`toolUpdate`, or the first catalog row.

Acceptance for a production transition should additionally cover concurrent
selectors/queue delivery, disabled or stale target, readback/failure of
pending durability, already selected/idempotent choice, storage/preset and
generation replacement, and tool-executor/continuation behavior through the
exact native route. Do not drop or rename the historical Chain or HTTP
route IDs based on this evidence.

## Reproduce

Use the exact Host SHA from `config/dsh-current-host-pin.json`, with Host
workspace dependencies and the platform's matching Host native System addon
for JSONL locks installed/built in its workspace. Build the DVR runtime and
run from its checkout:

```sh
node scripts/build-source-artifacts.mjs
H=/path/to/pinned/deepseek-harness
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-host-native-selection-transition.mjs
```
