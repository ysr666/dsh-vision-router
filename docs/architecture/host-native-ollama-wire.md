# #1000: configured Ollama on the public Host boundary

This opt-in fixture uses an ephemeral loopback server, not Ollama, a provider
account, or a model. DVR's built public entry, the Host's `prepareCall`,
AttachmentLocal, and the outgoing HTTP paths are real. The server fixtures
cover Ollama's two configured inference protocols:
[OpenAI Chat Completions](https://docs.ollama.com/api/openai-compatibility)
and [Anthropic Messages](https://docs.ollama.com/api/anthropic-compatibility).
Ollama's native [running-model query](https://docs.ollama.com/api/ps) and
[generate endpoint](https://docs.ollama.com/api/generate) are separate
residency requests in this path, not a third inference serialization.

## Observed

At DVR `c12f2736573b6922c867a66dbd0bfbb6a3626cc2`, both modes passed on
pinned source DSH 0.2.2-rc.5 (`9c2670d3bce5275e0d1610272958121af87787bb`,
Node 24.9.0) and shipped macOS arm64 0.3.0-rc.2 (Electron Node-only mode).
These were direct prepared calls on the configured `vision-http/local-ollama`
model identity, not a picker selection or an AgentLoop probe.

- Both modes use the exact configured model under the chosen compatibility
  endpoint and send neither key nor Authorization. One-shot system text
  precedes recorded system text; caller temperature zero, ordered stop
  sequences, the tighter of the caller/backend output limits, and exact
  retained PNG bytes are preserved. An offloaded occurrence remains a
  placeholder and causes no image read. A declaration-only request still
  reaches the text/image endpoint; that does not advertise tool execution.
- The Host returns stop or visible max-tokens output with the provider's
  observed counters. It does not synthesize an Anthropic total from absent
  cache fields. The configured OpenAI wire effort `none` does not create a
  selectable Host effort, and this fixture does not promise any Ollama
  model will interpret that value uniformly.
- After plugin startup, the fixture observes a native `GET /api/ps` and
  `POST /api/generate` preload before it starts the first prepared call.
  A successful completion renews residency using the native endpoints after
  compatibility inference. Both native generation bodies are empty prompts
  with a configured model and a 30-minute keep-alive, not model-turn input.
- A real paired assistant tool call and tool result in a subsequent prepared
  request returns `UNSUPPORTED_CONTENT` before any attachment read,
  credential lookup, or backend request. Running the same guard assertion
  against preceding DVR `4c4ee07` on pinned Host reproduced a normal stop,
  one retained-image read, and one compatibility request on OpenAI.

This does not test a live Ollama version/model, UI, dynamic declaration
updates, generic tool protocol, or any additional Host versions. No account,
Desktop GUI, browsing context, or provider outside the fixture is used.
The separate Chain and Agent checks below also use synthetic loopback.

## Reproduce

Build DVR with its dependencies installed. Use the immutable source commit
from `config/dsh-current-host-pin.json`; the fixture checks the package
release version, not the checkout's Git identity.

```sh
node scripts/build-source-artifacts.mjs
H=/path/to/the/pinned/deepseek-harness
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" DSH_SOURCE_ROOT="$H" \
  TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-ollama-public-host.mjs
```

For packaged mode, set `DSH_DESKTOP_EXECUTABLE` to the exact rc.2 executable
and `DSH_PACKAGED_ANCHOR` to its `dsh-desktop-host/package.json` inside
`app.asar`. Invoke in Node mode, not by launching the Desktop application:

```sh
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" ELECTRON_RUN_AS_NODE=1 \
  DSH_PACKAGED_ANCHOR="$DSH_PACKAGED_ANCHOR" \
  "$DSH_DESKTOP_EXECUTABLE" --expose-internals scripts/issue-1000-ollama-public-host.mjs
```

## Agent pre-step cancellation

The warmup flight is shared, but the Agent pre-step wait belongs to the
current turn. DVR uses the Host's pre-step payload signal to stop waiting
on cancellation without aborting the shared load. This does not change
inference cancellation or the lifetime of shared background residency work.

A separate synthetic two-Agent check on both Hosts held one loopback
preload open. Before the fix, cancelling one turn did not finish it until
the preload completed. After the fix it finished as aborted while the
preload remained open; the other waiter then completed and made the only
inference call. The focused automated test covers shared waiting, the
original cancellation reason, and already-cancelled turns.

On both Hosts, an independent registered native model selected for a turn
with whole-turn routing and vision tools both off now completes while the
same synthetic Ollama preload body is held open. The native adapter gets
the retained image and is the only inference call. The earlier background
prewarm remained active even with both global routing and tools off. In the
subsequent #1004 Session-scoped refinement, the frozen Session authority
suppresses image-step prewarm for OFF without an explicitly selected owned
Ollama chat route, while an exact independent native-image step with Vision
ON keeps background-only prewarm. Global startup and Settings prewarming,
actual local inference and success renewal keep their existing contract.
This is not a promise of GPU/model residency isolation. The focused suite
and real Host fixture exercise these boundaries:

```sh
pnpm build
node --test tests/ollama-cold-start.test.js
```

## Accepted Chain stop and residency

At `9c3d1fc`, a Chain caller received a normal Ollama answer but never made
the residency renewal: it consumed the candidate's terminal frame and
closed the iterator instead of draining it. A successful direct prepared
call did renew. Do not drain an arbitrary provider after the terminal or
wait on native residency I/O to repair this discrepancy.

The local dispatcher now identifies its actual compatible Ollama stop in
process, without adding fields to Host chunks. Chain acknowledges that same
frame after publishing the accepted terminal instead of using a candidate
drain as proof. The caller's cancellation and the still-configured
model/endpoint/protocol are checked before the one-shot background renewal.
The normal direct drain and the independent startup and pre-step work are
unchanged for the configured route. A similar model name, or a foreign
adapter forwarding the exact tagged frame, does not confer ownership.
The accepted pair must also be the DVR HTTP route and the exact marked
local model.

The replay above covers both compatible endpoints on pinned source and
packaged rc.2. The Chain answer and usage finish while the renewal body is
held open. There is one `/api/ps` plus empty `/api/generate` after the
accepted stop and none after max-tokens, abandoned staged text, cancellation
before acknowledgement, empty/HTTP-failed candidates, or a foreign stop
(including one forwarding the actual marked frame for the same model ID).
Fallback text remains from the selected foreign route.
