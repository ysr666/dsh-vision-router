# #1000: two configured Core HTTP names sharing one wire model

Evidence only on DVR `bfc85f2c8beeacb4da4828c7762f102c3cb8c8fc`. The built
public entry mounts two ordinary OpenAI-compatible records through
`httpProviders`. Both declare the same model `fixture-publisher/fixture-vision`
and different fixed endpoint prefixes and caps. There are no active built-in
local backends, credentials, Chain or tool calls.

A real Host Agent starts on the first configured direct ID. The fixture uses
`agent.model.select` to choose the second and then the first again, each before
a normal follow-up in the same Session. Choice itself sends nothing and does
not change the already recorded request. These configured direct IDs are
valid Runtime selections, not picker catalog results.

| Captured route | Observed endpoint path | Caller cap | Wire cap |
|---|---|---:|---:|
| `vision-http/fixture-alpha/fixture-publisher/fixture-vision` | `/alpha/v1/chat/completions` | 768 | 512 |
| `vision-http/fixture-beta/fixture-publisher/fixture-vision` | `/beta/v1/chat/completions` | 768 | 768 |
| `vision-http/fixture-alpha/fixture-publisher/fixture-vision` | `/alpha/v1/chat/completions` | 768 | 512 |

Each call keeps the full namespaced model on the wire, not the qualified DVR
route ID. The real attachment service reads the original fixture PNG once
per request; the model-visible ordinary assistant history remains ordered.
The old durable assistant events are unchanged, and each new result records
the exact captured route and the scripted usage. There is no implicit
fallback, changed backend policy, or rewritten history.

Observed on pinned source 0.2.2-rc.5 and shipped macOS 0.3.0-rc.2 in Node-only
mode. Per Host: three in-process requests, three attachment reads, zero
credential lookups, no auth headers, and zero socket connect/listen or other
fetch attempts. Use the source/packaged commands in
[public image route parity](host-native-public-image-route-parity.md) with
`scripts/issue-1000-core-named-alias-host.mjs`.

This qualifies static generic OpenAI-compatible aliases only. It does not
qualify runtime endpoint edits, keyed credentials, arbitrary custom protocol
selection, native same-instance replay, tool history, real billing or UI.
