# #1000: retained and offloaded images on three public routes

Evidence only at DVR `a3e82fa438df0862dd320b7005b743eecc969aa3`: pinned
DSH `0.2.2-rc.5` (`9c2670d3bce5275e0d1610272958121af87787bb`,
Node 24.9.0) and shipped macOS `0.3.0-rc.2` (Node 24.22.3, Electron
Node-only). Both use the built DVR public entry, real Host `prepareCall`
and a temporary AttachmentLocal store. Transport is intercepted in memory,
including the version check. No account, Desktop UI or live provider ran.

| Requested route | Healthy retained input | Host-offloaded input | Mixed same attachment | Failed retained read |
| --- | --- | --- | --- | --- |
| `vision-http/local-lmstudio/<model>`, native chat | One original image read; stored PNG bytes on `/api/v1/chat` | Placeholder, no image read | One image and one placeholder, one read | `VISION_IMAGE_DELIVERY_UNAVAILABLE`, no request |
| Actual multimodal DeepSeek Messages source and its DVR-generated `<source>-vision` twin | Native request-image normalization, identical source/twin Messages body | Same native placeholder on both, no image read or Files call | One native normalized image and one placeholder, identical body | Both return native `TRANSPORT` for the fixture read exception, no upload, inference, or fallback |
| Active catalog-corrected Chain, separate [corrected-route fixture](host-native-corrected-retained-image.md) | One read; exact stored PNG bytes on Messages | Placeholder, no image read | One image and one placeholder, one read | No incomplete corrected request. Existing eligible native fallback receives original input |

The latter two rows use different adapters: the generated twin delegates
to the same registered native DeepSeek Messages source; the correction is
the existing configured Anthropic-compatible Chain leg. Neither is a
protocol fallback for LM Studio. The native source/twin fixture returns
a synthetic Files API failure to exercise inline serialization after
native normalization. It proves neither real file-upload acceptance nor
model image handling.

LM Studio keeps its documented [native text/image input](https://lmstudio.ai/docs/developer/rest/chat),
with `store: false`, no prior response ID, and exact caller cap and zero
temperature in the test. Nonempty stop returns `UNSUPPORTED_OPTION`, and
explicit assistant history returns `UNSUPPORTED_CONTENT`, both before
image reads or dispatch. This matches the [native endpoint's role limit](https://lmstudio.ai/docs/developer/rest#inference-endpoint-comparison);
the test does not enable server-side state or change compatibility formats.
Its sampled JSON response has visible output at the cap but no trustworthy
terminal discriminator, so the adapter does not synthesize `max-tokens`
or usage. This is a characterization of DVR's conservative parser, not a
claim that the LM Studio endpoint lacks statistics.

On the separately registered native source and generated twin, ordinary
assistant history and ordered stop sequences do reach the native Messages
request. Both preserve its measured usage. This qualified comparison uses
one exact image-capable model and a single source; it makes no claim about
mixed-provider routing, text-only aliases, tool replay, arbitrary fields,
other Host builds, or providers' model support. A healthy post-failure
request reaches its original route again. No runtime changes are needed
for the measured image boundary.

## Reproduce

Build DVR with its existing dependencies. Use the exact checked-out Host
commit in `config/dsh-current-host-pin.json` for source mode (the fixture
checks the version, not the workspace Git identity):

```sh
node scripts/build-source-artifacts.mjs
H=/path/to/pinned/deepseek-harness
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" DSH_SOURCE_ROOT="$H" \
  TSX_TSCONFIG_PATH="$H/tsconfig.json" \
  "$H/node_modules/.bin/tsx" scripts/issue-1000-public-image-route-parity-host.mjs
```

For packaged mode, set `DSH_DESKTOP_EXECUTABLE` to the shipped rc.2
executable and `DSH_PACKAGED_ANCHOR` to its `dsh-desktop-host/package.json`
inside `app.asar`. Do not launch the Desktop UI:

```sh
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
env -i HOME="$scratch" PATH="$PATH" ELECTRON_RUN_AS_NODE=1 \
  DSH_PACKAGED_ANCHOR="$DSH_PACKAGED_ANCHOR" \
  "$DSH_DESKTOP_EXECUTABLE" --expose-internals scripts/issue-1000-public-image-route-parity-host.mjs
```
