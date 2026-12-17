# #1000 Phase B: official DeepSeek wrapper purpose and cancellation

The exact `deepseek-vision` special wrapper keeps the live
`deepseek-official` registration untouched and delegates prepared text
requests to that native adapter. This test is independent of generated-twin
reasoning/length/cache tests. It changes no runtime behavior or purpose.

| Caller purpose | Native extension observation (direct and wrapped) | Native compact header |
|---|---|---|
| Omitted | Property absent | Absent |
| `compaction` | `compaction` | `1` |
| `session-title` | `session-title` | Absent |
| Omitted again, same Session | Property absent | Absent |

The native and wrapped Messages requests have identical parsed bodies across
these calls. Both native extension and native wire retain the fixture Session
ID. Purpose is not added to the prompt or a top-level body field.
When fake fetch holds the response to a compaction request, caller cancellation
reaches the native transport and produces exactly one Host `aborted` finish
and one attempted request, without fallback or retry. No partial output had
been published at that observation point.

Verified on DVR `615581e74debbcfc1011b12b21754d12843556af`, pinned
0.2.2-rc.5 source, and shipped 0.3.0-rc.2 backend in Node-only mode. The fixture
uses the actual registry, `prepareCall`, public DVR entry and native DeepSeek
Messages adapter with synthetic endpoints, catalog, request extensions and
responses. No external network, credentials, user profile, GUI or paid request.
It does not measure real account authentication, a minimum-support Host,
purpose-producing services' routing, image-bearing official turns, Desktop
Welcome or generation binding across source replacement.

## Run

Build DVR with `node scripts/build-source-artifacts.mjs`, then:

```sh
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-official-wrapper-purpose-host.mjs
ELECTRON_RUN_AS_NODE=1 DSH_PACKAGED_ANCHOR="$ANCHOR" \
  "$DESKTOP_EXECUTABLE" scripts/issue-1000-official-wrapper-purpose-host.mjs
```

`$H` is the dependency-installed immutable current Host source pin.
`$ANCHOR` is the shipped `dsh-desktop-host/package.json` in rc.2 `app.asar`;
the executable must run in Node mode, not as a Desktop app.
