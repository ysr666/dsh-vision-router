# #1000: ordinary Chain text with only Host-offloaded images

This is the bounded request shape next to the [plaintext case][plaintext].
[DVR bfc85f2][baseline] stages attempts with retained pixels, but treated even
a fully offloaded message as non-text for the post-publication guard. The
attempt was therefore neither staged nor committed after visible text.

The [public Host type][mark] gives an explicit `ImageBlock.offloaded?: true`:
a durable omission renders as placeholder text, without retained pixels.
The [stock recovery plugin][recovery] records that decision and the [durable
projection][owner] applies it only to selected user/tool-result occurrences.
DVR recognizes only a top-level native **user** image with the literal marker
and an attachment reference, on otherwise ordinary text input. Any retained
image anywhere, a file/unknown block, another producer type, tool use or
history, auxiliary purpose or opaque replay leaves this behavior unchanged.
The original pure-text predicate, candidate selection, attachment handling,
credential/transport authority, staged attempts and cancellation rules are
unchanged. A provider permission or provenance decision never uses this
publication predicate.

## Offline receipt

The [runner][runner] uses a stock Host Agent, a small valid synthetic PNG and
a normal positive native image-byte cap. The Host records one `image/offload`
event for the user occurrence; exactly one in-process native Messages request
sees the normal placeholder. A disposable public prepared Chain uses only
that unmodified system/user input, never the first Session, historical
assistant state, or replay. Both candidate model IDs use the same in-process
draft adapter. No accounts, profile, sockets, network requests or GUI.

Both pinned 0.2.2-rc.5 and shipped macOS 0.3.0-rc.2 **backend** in Electron
Node-only mode give the same outcomes:

| Ordinary case | Baseline | With scoped publication fix |
|---|---|---|
| Offloaded-only, first attempt disconnects after visible text | Two raw drafts and usage frames; Host assembles first text with backup usage and stop | One draft, its usage only, one terminal error |
| Offloaded-only, first disconnects before output | Backup only, with its usage and stop | Same |
| Offloaded-only, caller aborts after visible text | One first text, no usage, aborted | Same |
| Real retained image, first attempt disconnects | First draft staged; backup only, with its usage and stop | Same |
| Offloaded-only, supported ordinary tool declaration and successful text | Declaration preserved, first text/usage and stop | Same |

Use the [source/packaged setup][setup] with
`scripts/issue-1000-host-offloaded-ordinary-terminal.mjs`. With no argument it
records the normal cases including the observed late outcome. The
`--require-single-outcome` check is intentionally red on the baseline and
green with the fix. The receipt says nothing about live providers or billing,
tool execution, replay/identity transfer, or desktop rendering.

[plaintext]: host-native-chain-text-terminal.md
[baseline]: https://github.com/ysr666/dsh-vision-router/blob/bfc85f2c8beeacb4da4828c7762f102c3cb8c8fc/src/index.js#L2126-L2141
[mark]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/types.ts#L80-L96
[recovery]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/compaction/compaction-image-offload/src/index.ts#L18-L31
[owner]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/compaction/compaction-image-offload/src/projection.ts#L39-L72
[runner]: ../../scripts/issue-1000-host-offloaded-ordinary-terminal.mjs
[setup]: host-native-public-image-route-parity.md
