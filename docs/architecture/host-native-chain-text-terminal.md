# #1000: ordinary Chain text after the first visible output

Legacy multi-candidate Chain text is unbuffered. At [DVR 95aa35a][before], if
the first candidate published text and then failed, the next candidate could
reuse the first answer's block indices. Both drafts and both usage frames
reached the public stream; the Host's assembler kept the first closed block
but accepted the backup's usage and successful stop.

For an ordinary unheld plaintext request, the first visible response text now
commits the candidate. A later failure ends that same attempt instead of
switching drafts mid-response. A failure before visible text still permits
fallback. Caller cancellation still wins. The guard excludes tool declarations
and history, tool or unknown output, auxiliary purpose, private replay,
retained/offloaded images, and the corrected-direct completion path. It neither
buffers these requests nor changes provider health or candidate selection
before publication. Retained-image staging is unchanged.

On pinned Host 0.2.2-rc.5 and exact macOS packaged 0.3.0-rc.2 (Electron Node-only),
the [prepared-call fixture][runner] uses two in-process text adapters. Both a
normal terminal error and a thrown disconnect after first visibility now produce
one draft, only its own reported usage, and one error. Normal completion still
uses one candidate. Pre-output failure still selects the backup. Caller abort
after the first delta still emits no backup or extra usage and ends aborted.
No sockets, external providers, personal profiles, or desktop UI are used.

Use the source/packaged fixture commands in [public-image-route-parity][setup]
with `scripts/issue-1000-chain-text-terminal-host.mjs` as the script entry.
The fixture is deliberately scoped; it does not test tool execution, mixed
history, real providers or billing, a rendered chat, or retry authority.

[before]: https://github.com/ysr666/dsh-vision-router/blob/95aa35a8ba6be069981da37d43efdaea4d827cd1/src/index.js#L2343-L2468
[runner]: ../../scripts/issue-1000-chain-text-terminal-host.mjs
[setup]: host-native-public-image-route-parity.md
