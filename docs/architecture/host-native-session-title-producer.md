# #1000 Phase B: Host-produced first-prompt title

The Host's real `session-title` service and
`session-title-first-prompt-llm` provider can use the registered DVR official
wrapper for an automatic title. This fixture does **not** manually set
`GenerateOptions.purpose`: the first human message and authentic
`request/header` cause the Host producer to construct the auxiliary request.

| Title-provider configuration | Main request route | Logged title request route | Native title wire model |
|---|---|---|---|
| Pair omitted, use the main request log | `deepseek-vision/fixture-chat` | `deepseek-vision/fixture-chat` | `fixture-chat` |
| Explicit provider/model override | `deepseek-vision/fixture-chat` | `deepseek-official/fixture-title` | `fixture-title` |

For each case a real Agent completes two ordinary turns and produces exactly
one automatic title. The Host's `session/title-llm-request` event predates
the native Messages fetch, records the exact first human message seq and
contains the same prompt, input, cap (48), and least-supported reasoning
effort (off) seen by the native adapter. The accepted title event keeps that
same requested route and input seq. It is not an assistant chat message.

The native request extension receives `session-title` only on the auxiliary
call. Both ordinary calls omit purpose and preserve their configured
conversation route, cap (384), and effort (high). No compaction header is
present on either kind of request. The native `deepseek-official` registration
remains untouched.

Verified on DVR `a3e82fa438df0862dd320b7005b743eecc969aa3`, exact pinned
Host 0.2.2-rc.5, and shipped Host 0.3.0-rc.2 in Node-only mode. All app
services run in disposable fixture scopes with captured fake fetch, in-memory
conversation inputs, and no account, credentials or GUI. This is the selected
first-prompt producer only: it is not a claim about the installed Desktop's
default title provider, other title plugins, compaction triggering, changing
unrelated Host config, output quality, or actual provider cost.

## Run

After `node scripts/build-source-artifacts.mjs`:

```sh
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-session-title-producer-host.mjs
ELECTRON_RUN_AS_NODE=1 DSH_PACKAGED_ANCHOR="$ANCHOR" \
  "$DESKTOP_EXECUTABLE" scripts/issue-1000-session-title-producer-host.mjs
```

`$H` is the exact current source pin with installed dependencies. `$ANCHOR`
is the shipped `dsh-desktop-host/package.json` inside rc.2 `app.asar`.
