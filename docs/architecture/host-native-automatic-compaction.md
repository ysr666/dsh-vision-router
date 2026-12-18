# #1000 Phase B: Host-produced automatic pressure compaction

The real Host `BasicCompactionEngine` and `TokenMeter` run in an isolated
Agent context with DVR's public entry and native DeepSeek Messages adapter.
No code in the fixture calls the summarizer, inserts Session events, or sets
`GenerateOptions.purpose`. A large ordinary turn creates history; the real
token estimate is 1,868 against the 1,536 pressure threshold, still below the
model's available context. The next ordinary turn triggers a single Host
pre-step transaction. After the checkpoint and the next response the meter
estimates 168 tokens; these are fixture estimates, not provider usage.

| Host compaction policy | Conversation route, before and after | Route recorded for summary |
|---|---|---|
| Summary pair omitted | `deepseek-vision/fixture-chat` | `deepseek-vision/fixture-chat` |
| Exact conversation model policy with explicit summary pair | `deepseek-vision/fixture-chat` | `deepseek-official/fixture-summarizer` |

Both policies generate one Messages sequence: **chat → summary → chat**.
The native request extension sees `compaction` only for the summary, and
native transport sets the compact header only for that request. Both extension
and wire identify the exact same fixture Session. The per-model summary cap
(48) beats the generic summary cap (64), without changing the ordinary
chat cap (256), chat effort, or logged conversation route.

The real Session's `compaction/start` precedes the summary fetch, and
`compaction/summary` and `compaction/end` commit before the next chat fetch.
They share one transaction ID and retain the exact summary route and cap. The
next chat sees the replacement checkpoint, not a resend of the shadowed input.
The fixture classifies the summary via that open transaction, independently
of the expected transport header and the different producer prompt wording
across the two tested Hosts.

Verified at DVR `175e3a2ed089edac10a92631880cbfebad978464`, pinned Host
0.2.2-rc.5, and shipped Host 0.3.0-rc.2 in Node-only mode. All response bodies
were synthetic; no user profile, account, GUI, external network, or paid model
was used. This qualifies automatic **pressure** only, not context-overflow
recovery, model-switch triggering, image/tool history, persisted restart,
provider cache value, or summary quality.

## Run

After `node scripts/build-source-artifacts.mjs`:

```sh
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-automatic-compaction-host.mjs
ELECTRON_RUN_AS_NODE=1 DSH_PACKAGED_ANCHOR="$ANCHOR" \
  "$DESKTOP_EXECUTABLE" scripts/issue-1000-automatic-compaction-host.mjs
```

`$H` is the immutable current source pin with installed dependencies.
`$ANCHOR` is the shipped `dsh-desktop-host/package.json` inside rc.2
`app.asar`, used only with the executable in Node mode.

## Cold reopen after pressure compaction

On DVR `2c490c47c515dace2574bee0c81a1a157a9d7aef`, a separate opt-in fixture
seeds the logged-route case above and calls the Host's `sessions.flush`.
The seed process exits before the test checks the nonempty store on disk
and starts a second OS process. The second process mounts the same public
DVR/Host composition and calls `agents.resume({resumeSessionId})` without
any model or reasoning fallback override.

- Pinned 0.2.2-rc.5: real uncompressed JSONL persistence and POSIX flock.
- Shipped 0.3.0-rc.2: real packaged SQLite persistence in Node-only mode.
- Both restored the same checkpoint fingerprint, original wrapper route,
  and meter estimate of 168. Opening while idle made zero inference calls.
  The next follow-up made exactly one ordinary native Messages call,
  carrying the checkpoint and recent inputs, no compact header and no
  shadowed original input. The original user event stayed in the durable
  log; it was excluded from the model-visible surface rather than deleted.

This is same-version reopening of one synthetic text conversation through
the logged-route summary policy, not a JSONL-to-SQLite migration, manual or
overflow compaction proof, Desktop restart, or live-cache/performance claim.

```sh
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-cold-compaction-host.mjs
ELECTRON_RUN_AS_NODE=1 DSH_PACKAGED_ANCHOR="$ANCHOR" \
  "$DESKTOP_EXECUTABLE" --expose-internals scripts/issue-1000-cold-compaction-host.mjs
```

The pinned source Host must have its real platform-native flock addon
(`pnpm run build:native-system` in the Host source checkout). For this
read-only source archive the addon and an identical entry module were
staged in scratch from the exact pin's C/build sources; only that one test
resolution path changed. No locking or persistence method was stubbed.

## Explicit owner model switch after pressure compaction

On DVR `885b0dc98f12fef489ada1c6ea9cbf1b15c94941`, the opt-in
`--model-switch` case starts with the same real logged-route checkpoint.
The compacted surface estimates 168 tokens against the new model's pressure
threshold of 512. The fixture validates the advertised exact target and calls
the [Host Session-only selector](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent/README.md#model-selection),
`agent.model.select`. It does not use the Web command, which also attempts to
save a default outside the Session.

- The selector records one choice; selecting it again is a no-op. At idle no
  model is called, the committed request remains
  `deepseek-vision/fixture-chat`, and the Host `modelSelection` projection
  keeps that `lastUsed` while exposing `deepseek-official/fixture-switched`
  as `next`.
- The next ordinary turn commits that explicit native route and uses it once.
  The same Session ID reaches the native extension and Messages request.
  The selected low effort and native model's 128-token cap replace the old
  high effort and 256-token cap. The ordinary call has no purpose or compact
  header; the earlier summary alone had them.
- The Host's scoped switch notice and the accepted checkpoint reach the new
  request, but the shadowed original input does not. The checkpoint
  fingerprint and old assistant sources stay unchanged. Only the new
  assistant is attributed to the newly committed native model.

Verified on pinned 0.2.2-rc.5 and shipped 0.3.0-rc.2 in Node-only mode, using
synthetic text and process-local fetch. This is a below-pressure transition
with legacy routing disabled, not switch-triggered compaction, context
overflow, cross-process migration, or tool replay. Append `--model-switch`
to either warm fixture command above; the cold runner remains separate.

## Explicit switch that requires destination-pressure compaction

The opt-in `--switch-pressure` case at DVR
`f0d17cdefadf1677e50ccfa52ab14c3a4e0f51cc` starts with one ordinary turn,
not a pre-existing checkpoint. The Host estimates 713 tokens: below the
previous model's 1,536-token threshold, above the destination's 512-token
threshold, and below the destination's hard limit after output reservation.
The fixture chooses the exact advertised native target through
`agent.model.select` and sends a normal follow-up. It does not call the
compaction service or change the already prepared route.

- Recording the choice makes no request. The Host's
  [model-switch preflight](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/compaction/compaction-basic/src/index.ts#L181-L202)
  then opens a real compaction transaction. The previous
  `deepseek-vision/fixture-chat` request remains committed during the
  one native Messages summary: purpose `compaction`, compact header, cap 48.
- The checkpoint commits before the new prompt and switch notice are
  admitted and before the new request header. The summary sees the old input
  but not the new prompt. The new `deepseek-official/fixture-switched` request
  sees the checkpoint, notice and new prompt, not the shadowed old input.
  It is one ordinary request with low effort and cap 128, no present purpose
  or compact header, and no retry or fallback. The session identity and old
  assistant attribution are preserved. The final meter estimates 223.

Verified on pinned source 0.2.2-rc.5 and shipped 0.3.0-rc.2 in Node-only
mode. Use the warm fixture commands above with `--switch-pressure`. This
concerns successful switch-triggered pressure, not switch failure,
provider-confirmed overflow, persisted reopen, image/tool history, live model
behavior or cache economics. Inference and credentials are synthetic; there is
no GUI or external inference.

## Ordinary provider context-limit recovery through the official wrapper

At DVR `d375915b4cf3d821ef62418958f2897dc9ddf026`, the opt-in
`--overflow-recovery` case sends two ordinary synthetic turns through
`deepseek-vision/fixture-chat`. The pre-step estimate (713) is below its
1,536-token threshold, so there is no proactive summary. For the second
request the in-process fixture returns the ordinary Messages HTTP 400
`context_length_exceeded` error. The real native adapter records a Host
`CONTEXT_WINDOW_EXCEEDED` finish on one assistant attempt, without output
or usage. The initial two request bodies are identical under either policy.

| Host overflow budget | Actual Messages calls | Second turn |
|---|---|---|
| 0 | First chat, rejected chat | Original error; no compaction or retry |
| 1 | First chat, rejected chat, one summary, one rebuilt chat | Completed in the same step |

With recovery allowed, only the summary has native purpose `compaction`,
the compact header and cap 48. It uses the same committed wrapper model.
After the replacement is recorded, the rebuilt ordinary request uses the
same Session, model, high effort and cap 256, sees the checkpoint and the
one already-admitted user follow-up, and excludes the shadowed history. The
Host does not add a second step or duplicate the user's input. The meter
drops to 160. No routing fallback or manually created Host error is involved.

Verified on pinned 0.2.2-rc.5 and shipped 0.3.0-rc.2 in Node-only mode.
Append `--overflow-recovery` to either warm fixture command above. This
only qualifies pre-output ordinary context-error recovery for this wrapper,
not partial-output retry, provider backoff or live context capacity, generic
Chain, images/tools, persistent restart, or cost/cache behavior. No GUI,
credentials, or real provider requests are used.
