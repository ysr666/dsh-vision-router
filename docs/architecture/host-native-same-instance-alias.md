# #1000: a documented same-instance native alias

**Qualified on DVR `d375915b4cf3d821ef62418958f2897dc9ddf026` for this ordinary
warm flow only.** This is a single fixed native owner, not a generated DVR
twin, a profile relabel, or heterogeneous Chain fallback.

The Host's [public registration][registration] supports multiple route IDs on
one owner object. The fixture uses the exported [native DeepSeek adapter][adapter]
through that API: two advertised route IDs, one exact model, one actual native
Messages parser/serializer and one fixed synthetic connection. It loads DVR's
published entry with legacy whole-turn routing off. The normal profile and
installed app are untouched.

| Ordinary Host steps | Asserted result |
|---|---|
| First selection, a normal echo request | Only the first route runs; the native tool processor executes the harmless fixture echo once. |
| Native follow-up to the completed echo | Same first route; a matching call/result pair and the first native replay marker arrive on the real subsequent Messages wire. |
| Explicit Session selection of the other route, then a normal next request | Selection itself dispatches nothing. The third Messages request is the newly captured alias, with the same existing call/result and both parsed synthetic tool/stop replay markers. No second tool execution. |

The two earlier assistant sources keep their original route, and only the new
assistant source is recorded as the second route. The Session ID, exact model and
transport are unchanged. No record is rewritten or backfilled. The producer is
the actual native parser of canned in-process Messages replies; this is not
asserting cryptographic validity of fixture strings or a production provider
signature.

Measured on [pinned source 0.2.2-rc.5][pin] and shipped macOS 0.3.0-rc.2 (Electron
Node-only), same results in both: three in-process Messages requests and zero
outbound, socket-connect or listen attempts. There was only a process-local
startup-update stub, no live provider, real account, browser, Desktop GUI,
foreign adapter or replay override.

Use the source/packaged setup in [public image route parity][setup] with
`scripts/issue-1000-native-same-instance-alias-host.mjs`. This evidence does not
cover other native adapters, different models/profiles/connections, a
multi-candidate fallback, owner replacement, resume/restart, unsupported
Host versions, or GUI. The Host's [instance filter][filter] and the adapter's
[private replay check][replay] each still apply. The [heterogeneous Chain
no-go][chain] does not change.

[registration]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/docs/user/develop/practice/llm-adapter.md#L118-L124
[adapter]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/index.ts#L18-L19
[pin]: https://github.com/ysr666/dsh-vision-router/blob/d375915b4cf3d821ef62418958f2897dc9ddf026/config/dsh-current-host-pin.json#L1-L4
[setup]: host-native-public-image-route-parity.md
[filter]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L1042-L1055
[replay]: https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm-deepseek/src/replay.ts#L39-L64
[chain]: host-native-chain-replay-authority.md#decision
