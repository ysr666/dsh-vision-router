# #1000: retained image and ordinary native tool continuation

**Passed on exact DVR `38868a0905ec3be4a7b150ab90c573db1bf4f42b` for a single
ordinary warm Session.** This checks the previously separate native image and
native tool cases in the same sequence. It uses one registered, explicitly
selected, image-capable DeepSeek Messages adapter and its exact model. The DVR
public entry is present, but whole-turn routing and DVR visual helper tools
are off. The one local echo is an ordinary Host-registered tool.

| Normal step | Same-owner evidence |
|---|---|
| Send one small retained fixture image and ask for one echo | The real AttachmentLocal service admits the reference. The in-process Files boundary receives bytes matching the actual Host-normalized representation. The native Messages request has exactly that one image reference and the active echo schema. |
| Accept the native tool call and its normal continuation | The Host's scoped executor invokes the harmless echo once. The second Messages wire retains the image reference, matching call/result IDs and the native tool-step marker. The native owner settles the first user's turn. |
| Send a later text-only follow-up with no new image or tool call | The third Messages wire still carries the retained image reference, completed echo pair and native tool/stop markers. All three requests use the same Session and adapter/model. Earlier assistant records and attribution are unchanged. |

Both the [pinned source Host][pin] and the shipped macOS 0.3.0-rc.2 backend
in Electron Node-only mode gave the same result: three Messages requests,
one fixture Files event, one local echo, no socket connect/listen or
non-fixture fetch. The Files event and its ID are **synthetic reference
continuity**, not an actual vendor upload, cache, retention, cost or
availability claim. The synthetic native responses go through the genuine
parser; no replay envelope is supplied or rewritten by the fixture.

## Re-run and boundary

Use the source/packaged setup in [public image route parity][setup] with
`scripts/issue-1000-native-retained-image-echo-host.mjs` as the entry.
Temporary HOME/DSH_HOME only. No account, credentials, personal profile,
external service, GUI or alternate route is needed.

This is independent of the [same-instance alias control][alias]. It does not
qualify named real models, cold restart, incremental tool-update-plus-image
projection, changed model/provider/connection, capped output, or heterogeneous
Chain. The [Host gate][host] and [native image preparation][prepare] are
still in force. No production behavior, deployment defaults or GitHub state
is changed by this evidence.

## Ordinary registry addition after a settled visual turn

Append `--registry-addition` to the same fixture command. On exact DVR
`bfc85f2c8beeacb4da4828c7762f102c3cb8c8fc`, with the first receipt's test
layer, both pinned rc.5 and shipped rc.2 reproduced the original default
result unchanged and passed this distinct optional row.

After the first visual turn settles completely, register one harmless
uppercase tool through the normal Host registry. Registration itself makes
no request. On the next user turn the Host records one matching developer
update. The actual Messages request and tool continuation both carry the
new tool's deferred definition and matching `tool_addition`. Exactly one
new scoped execution occurs; its paired result arrives on the fourth
Messages request. The first echo is not re-executed. The prior echo pair,
original retained file reference, exact owner and Session history all stay
intact across four Messages and one entirely in-process Files event.

This confirms a normal incremental addition on one pinned native Messages
lane, not tool removal, another provider, retry after tool execution,
production transport, a changed connection or cold restore.

[pin]: https://github.com/ysr666/dsh-vision-router/blob/38868a0905ec3be4a7b150ab90c573db1bf4f42b/config/dsh-current-host-pin.json#L1-L4
[setup]: host-native-public-image-route-parity.md
[alias]: host-native-same-instance-alias.md
[host]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts#L572-L603
[prepare]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/images.ts#L38-L60
