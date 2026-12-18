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
