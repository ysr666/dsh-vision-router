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

## Ordinary model defaults, explicit controls and native counters

On DVR `38868a0905ec3be4a7b150ab90c573db1bf4f42b`, the separate
`--native-controls` mode compares the real native registration with
`deepseek-vision` for ordinary prepared text calls. Each row makes one
Messages request per route with identical parsed bodies.

| Controls | Maximum output | Reasoning effort | Prepared context window |
|---|---:|---|---:|
| Connection defaults (model with no overrides) | 512 | low | 32,768 |
| Exact model default | 97 | low | 16,384 |
| Caller controls on the second model | 31 | high | 16,384 |

The Host marks the omitted cap and effort as adapter defaults and leaves
the explicit controls unmarked. The recorded one-shot system text precedes
the saved system text; user, assistant and user stay in order. Explicit zero
temperature and both ordered stop strings reach the native wire. Omitted
sampling fields are not synthesized. The ordinary Session ID reaches both
native extension and wire, without a purpose or compact header.

Both routes retain the exact model’s context and update-mode metadata and
the nondefault configured retry policy when prepared. The wrapper’s extra
advertised image admission is intentional, not a native capability change.
The same native parser reports one usage record per text response: without
cache fields, total 5 and no cache fields; with the supplied cache read 11
and write 5, total 21. These are fixture counters, not a measured cache hit
or billing check.

Append `--native-controls` to either command above. Both exact Hosts
passed, with six in-process requests and no socket connect or listen
attempts. There was no real provider, GUI or credential. This does not
qualify dynamic update behavior, actual retries, tools/images, generated
twins, source replacement, or live provider cost/cache behavior.
