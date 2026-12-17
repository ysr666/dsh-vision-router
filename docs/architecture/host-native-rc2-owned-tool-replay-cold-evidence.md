# Shipped rc.2 owned-twin tool replay after restart

This opt-in fixture checks the macOS arm64 **backend**, not the Desktop
window or Web UI. It uses the shipped DeepSeek Harness `0.3.0-rc.2` packages
(Electron 44.11.5, Node 24.22.3): Session SQLite persistence, AgentLoop,
AttachmentLocal, native tool registry, and the DeepSeek Messages adapter.
DVR is loaded through its built public entry. Every inference response is
synthetic, and the fixture rejects non-fixture fetches; it uses no account,
credentials, real model, personal session, or GUI.

One process completes a synthetic vision turn using `vision_describe` and
closes the persisted Session. Three new processes resume the same Session,
each from its untouched on-disk snapshot restored at the original temporary
database path. The route controls assert that the tool use, matching result
ID, and visual evidence are still present on the request wire, so missing
signatures cannot be explained by missing history or a missing request.

| Seed and resume builds | Resumed route | Signed tool-call replay | Signed ordinary-stop replay | Tool-result call ID |
| --- | --- | --- | --- | --- |
| DVR `6af4fc6` → `6af4fc6` | Same owned twin and native source/model | Preserved | Preserved | Preserved |
| Same | Different registered twin/native provider, same model ID | Not sent | Not sent | Preserved |
| Same | Same owned twin/provider, different model ID | Not sent | Not sent | Preserved |
| Pre-fix DVR `c55d659` → `6af4fc6` | Same owned twin and native source/model | Not sent | Preserved | Preserved |

The old record retains its opaque signature in the Session but lacks
delegate provenance for that tool-call finish. The new code does not infer
or backfill that provenance. Durable assistant attribution remains the
original twin in every case. This is evidence of a clean close and resume
after a completed turn, not crash recovery, interrupted tool execution,
other storage backends, other Host versions or generic Chain compatibility.

## Reproduce

Build DVR with `node scripts/build-source-artifacts.mjs` from a checkout
with its dependencies installed. Set `DSH_DESKTOP_EXECUTABLE` to the
**shipped rc.2 executable**, and `DSH_PACKAGED_ANCHOR` to that release's
`dsh-desktop-host/package.json` inside `app.asar`. Run the executable in
Electron's Node-only mode; do not launch the Desktop app.

```sh
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" ELECTRON_RUN_AS_NODE=1 \
  DSH_PACKAGED_ANCHOR="$DSH_PACKAGED_ANCHOR" DVR_SOURCE_ROOT="$PWD" \
  "$DSH_DESKTOP_EXECUTABLE" --expose-internals scripts/issue-1000-rc2-owned-tool-replay-cold.mjs
```

For the historical control, also pass
`DVR_COLD_FIXTURE_SEED_ROOT=/absolute/path/to/built-c55d659` and
`DVR_COLD_FIXTURE_EXPECT_UNSTAMPED=1` inside the `env -i` command. Only the
seed worker uses that old build; all three resumes still use the current
DVR checkout. The fixture deletes its own temporary profiles on exit.
