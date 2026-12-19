# Phase B / #1000: retained pixels on corrected whole-turn requests

Scope: the catalog-corrected Anthropic Messages leg of whole-turn
`vision-chain`. Before this fix, the shared serializer's best-effort policy
could silently turn a retained image into a text-only request when the Host
reader threw or returned no bytes. Non-byte data could also be encoded as
image content. This was reproduced through the public DVR entry and the
actual pinned Host `prepareCall`, with synthetic HTTP and native adapters.

The corrected whole-turn leg now treats a retained-image delivery failure
as a local input failure. It sends no incomplete Messages request, does not
publish candidate output, and does not penalize provider health. The existing
eligible native fallback receives the original input. Host-offloaded history
still projects a placeholder without reading the attachment, cancellation
remains separate, and the private auxiliary serializer retains its existing
best-effort behavior. This does not confer new tool admission or attribution
capabilities on the legacy Chain.

The focused regression is in `tests/core.test.js`: search for “never
dispatches partially delivered retained images” and “retained-image service
becomes available.” It checks two retained images, throw/empty/non-byte
reads, unmodified fallback input, offload, and recovery on a later request.

In isolated backend fixtures on pinned DSH 0.2.2-rc.5 and shipped macOS arm64
0.3.0-rc.2 (Electron Node mode), the corrected wire contained one real
fixture image on a healthy read. After a single throw, empty read, or
non-byte read there was no corrected request, and the native fallback read
the retained bytes from the original request. A subsequent healthy read
still used the corrected route, an offloaded image used a placeholder with
zero reads, and cancellation produced no request or fallback. At
`a3e82fa438df0862dd320b7005b743eecc969aa3` both Hosts also preserved exact
stored PNG bytes, and a mixed retained/offloaded occurrence of the same
attachment sent one image and one placeholder with only one read.
All inference
responses were synthetic; no account, live provider or Desktop GUI was used.

To rerun, build DVR (`pnpm build`) and use the opt-in fixture
`scripts/issue-1000-corrected-retained-image-host.mjs`. For source mode,
use the exact Host checkout in `config/dsh-current-host-pin.json` with
its dependencies already installed:

```sh
H=/path/to/the/pinned/deepseek-harness
DSH_SOURCE_ROOT="$H" TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-corrected-retained-image-host.mjs
```

For packaged mode, point `DSH_PACKAGED_ANCHOR` at the shipped rc.2
`dsh-desktop-host/package.json` inside `app.asar`. Use the executable in
Electron Node-only mode and a clean environment, not the Desktop GUI:

```sh
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" ELECTRON_RUN_AS_NODE=1 \
  DSH_PACKAGED_ANCHOR="$DSH_PACKAGED_ANCHOR" \
  "$DSH_DESKTOP_EXECUTABLE" --expose-internals scripts/issue-1000-corrected-retained-image-host.mjs
```
