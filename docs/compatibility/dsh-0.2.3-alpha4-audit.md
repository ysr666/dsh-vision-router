# DSH 0.2.3-alpha.4 qualification notes

Candidate only. The reviewed immutable upstream source is `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`. Support floor, official release and user-data compatibility remain unchanged.

## Boundary invariants

- DVR does not construct Host Sessions in production for this migration. Test fixtures use the official data/store and persistence providers.
- Model catalog calls retain the active Host receiver, resolve service replacement at call time and never retry a withdrawn or refused authority through another RPC.
- The Host owns Web authentication and tool dispatch. DVR preserves admitted handler arguments and narrows local capabilities to owner access; no credentials or trusted-host changes.
- Exact source checks supplement real behavioral checks; fixed RC pins must not depend on the moving Alpha version or runtime matrix.
- Real Chromium runs use the existing dependency bootstrap: skip system package installation only when the exact Playwright CLI positively verifies the dependencies, otherwise require the signed full installation. Browser downloads and lifecycle assertions remain mandatory.
- Environment protocol 1.0 and daemon upgrades belong to DSH. DVR workspace tools have not declared remote execution support: an explicit remote target must be refused by the actual Host before the local body runs. The new fixture checks that refusal on a registered DVR entry. The existing actual Host sandboxed-byte publication fixture also runs on the current exact Alpha source. These checks do not certify SSH read/write, remote rendering, daemon transport or a physical remote machine.
- Provider wire defaults belong to pi-ai, not DVR. The existing OpenCode session-wire and native lifecycle canaries are preserved. Their success does not certify every provider/API mode or server-side cache hit.

## Evidence and blockers

On candidate `a6e500fc63b5c75f15ddb5900ec7edfdf21d5734`, both published Host canaries and Windows Desktop multi-plugin acceptance passed. Three exact-source platforms reached successful source-contract verification. CI failed stale RC tests; two Ubuntu Chromium jobs failed at the official archive network preflight, before browser assertions. The macOS renderer result was not yet available at inspection. Follow-up commits remove the fixed RC/rolling Alpha coupling, reuse the verified Chromium bootstrap and extend environment admission coverage. All follow-up evidence must be regenerated on the final head.

Do not infer full compatibility from a passing subset. SSH filesystem execution is a separate feature requiring the Host's environment-specific file and sandbox contracts; do not fall back to local files or set `environment: 'bound'` just to admit the tool.
