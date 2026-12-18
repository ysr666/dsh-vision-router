# #1000: configured LM Studio compatibility formats on the Host route

This fixture covers two settings of the same `vision-http` local backend on
DVR `38868a0905ec3be4a7b150ab90c573db1bf4f42b`. It mounts the built public
entry and uses real Host `prepareCall` against
`vision-http/local-lmstudio/fixture-publisher/fixture-vision`. Both dispatches
retain the complete `fixture-publisher/fixture-vision` model ID without
treating its namespace as another DVR route. The direct id is not a picker
catalog entry.

| Fixture configuration | Observed path below the configured server prefix |
|---|---|
| LM Studio format omitted | [`/v1/chat/completions`][openai] |
| LM Studio format `anthropic` | [`/v1/messages`][messages] |

Both keep the ordinary user/assistant/user history and retained PNG. Each
request reads the attachment once and only sends to the selected format.
The one-shot system text goes before recorded system text. With a caller
limit of 17, zero temperature and two ordered stops, the actual wire
carries those values unchanged. With caller limit 1,024 and omitted
sampling/stop overrides, the configured 512-token ceiling, 0.375 temperature
and 0.8 top-p are used, without a fabricated stop list. Configured top-p
also remains 0.8 in the first request.

The Host returns the expected `stop` or `max-tokens` with visible text
and the reported counters. The OpenAI-compatible reply includes a measured
total and that total is retained; the fixture Messages reply has only input
and output counts and no total is invented. Neither path switches to
[`/api/v1/chat`][native], which has separate history and outcome evidence.

Verified on pinned source 0.2.2-rc.5 and shipped macOS 0.3.0-rc.2 in
Electron Node-only mode. Per Host: four in-process requests, four attachment
reads, no credential lookup or auth header, zero socket connect/listen or
other fetch attempts. The configured loopback address never resolves a
live server. Use the source and shipped commands in
[public image route parity][setup], substituting
`scripts/issue-1000-lmstudio-compatible-host.mjs`.

This qualifies the configured keyless local-only path on these Hosts, not
live LM Studio or model behavior, tools/replay, UI settings, dynamic route
changes, account authentication, or actual usage/cache economics.

[openai]: https://lmstudio.ai/docs/developer/openai-compat/chat-completions
[messages]: https://lmstudio.ai/docs/developer/anthropic-compat/messages
[native]: https://lmstudio.ai/docs/developer/rest#inference-endpoint-comparison
[setup]: host-native-public-image-route-parity.md
