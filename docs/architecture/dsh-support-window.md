# DVR 3.2 DSH Host support window

**Status: current DVR source support policy; this document is not a release or npm publication assertion.** The previous DVR 3.1.x support policy remains available in [historical support window](dsh-support-window-3.1-historical.md).

| Policy | Current source |
|---|---|
| Minimum DSH Host | 0.2.1-rc.5 |
| Current recommended Host | 0.2.2-rc.1 (an RC, not a stable release) |
| Historical v3.6.0 admission | >=0.2.1-rc.5 <0.3.0-0 |
| Current source admission | `>=0.2.1-rc.5 <0.3.1-0 \|\| >=0.4.0-alpha.1 <0.4.1-0` (0.3.0 train plus bounded 0.4.0 train from alpha.1; no 0.3.1 or 0.4.1+) |
| Minimum Node.js | 24.9.0 |
| Retired | DSH 0.1.x, 0.2.0, 0.2.1-rc.4 or earlier; Node 22 |

The prior DVR 3.1.4 release retains its historic support contract. The new support floor is a breaking compatibility-policy change, never a silent patch update.

The source manifest is the single admission authority: supported DSH Hosts use `engines.dsh` with prereleases included. The 0.3.0 release train remains admitted as a bounded policy decision. The additional 0.4.0 disjunct admits the bounded release train from 0.4.0-alpha.1 through final 0.4.0; 0.3.1, 0.4.1 and later remain excluded. Admission is not a certification or an npm publication assertion. Historical 0.4.0-alpha.1 qualification remains recorded. The exact Alpha gate targets 0.4.0-alpha.2, is pinned to immutable commit `22f5e5ba5fe4990824a6d5101e75d752763d9ac0`, checks the source tree and actual Host behavior, and is distinct from the current RC gate. Published package/desktop compatibility additionally requires actual official artifacts and successful corresponding acceptance checks. This does not certify future versions. A passing moving-channel canary needs no manifest change or DVR release unless a concrete incompatibility requires one. The minimum and recommended Host remain unchanged. DVR's minimum Node runtime remains 24.9.0; DSH 0.3.0-alpha.1, 0.3.0-rc.5, 0.4.0-alpha.1 and 0.4.0-alpha.2 themselves require `^24.22.3 || >=26.13.1`. Neither profile inventory nor the local recovery CLI establishes the runtime of a separately launched Desktop Host.

### Per-session Vision and managed-child inheritance

Host admission does not imply every optional capability exists. DVR retains automatic managed-child Vision snapshots only when the runtime exposes both `AgentRegistry.currentInitiator()` and `AgentRegistry.isOwnedBy(childId, owner)` and exact ownership is proven. Official source tags 0.2.1-rc.5 and 0.2.2-rc.1 expose both; 0.2.2-rc.2, 0.2.3-alpha.3, 0.3.0-rc.4/rc.5 and 0.4.0-alpha.1 do not expose `isOwnedBy`. This is capability detection, not a version-based grant or a new compatibility floor. Without that contract DVR must not automatically propagate a parent's choice. Authorized child-local Vision selection and ordinary route policy remain independent; explicit selections can be retained across cold resume. Native image capability and Host permissions are not changed. The real Host fixture checks the absence of implicit propagation separately from authorized child-local ON/OFF and cold resume, without treating an unavailable automatic inheritance capability as a positive inheritance test.

The legacy Doctor command, runtime probes, support report, duplicate runtime support verdict and unused private Host-capabilities HTTP route are retired. The read-only Host seam observer is CI-only; the actual production compatibility gates still exercise the packed plugin and official Host. Recovery and preflight retain only their actual offline profile and Session responsibilities. Exact acceptance evidence remains in CI and audit history, not a second hard-coded runtime table. The earlier exact-source gates verified 0.2.1-rc.5, 0.2.2-rc.1, 0.2.2-rc.2, 0.2.2-rc.3 and 0.2.2-rc.4 on the exercised Node 24 matrix. [PR #985](https://github.com/ysr666/dsh-vision-router/pull/985) passed all 16 workflows, including six exact 0.3.0-alpha.1 gate jobs, on commit `11b1c9619dedb874d49995850d1522f05e078a7d`; this is historical exact-head evidence, not proof for untested future Hosts or every published package. Chat Mode and account import did not receive separate end-to-end qualification.

The active compatibility CI is organized by responsibility: the **minimum Host**
(`0.2.1-rc.5`), the **recommended Host** (`0.2.2-rc.1`) and the **latest
RC candidate** (`0.3.0-rc.5`, immutable commit `42235f1263a2e7bd2e07617d27f498dcbb77a261`) retain normal automated gates. This pin selects the newest officially published RC, not a claim that its exact-source gate has already passed. The prior `0.2.2-rc.5` gate remains reproducible in its historical checkout. On 2026-12-23 npm `next` was `0.3.0-rc.5` and `latest` was `0.3.0-rc.4`; the separate moving-channel canary tests both, so advancing this pin does not remove surveillance of the published latest channel. The new RC gate uses the Host-supported Node 24.22.3 and Windows 26.13.1 lane; the lower DVR Node floor and older Host lanes remain unchanged. RC2, RC3 and RC4 exact gates, pins and regression evidence remain reproducible at [the historical DVR commit](https://github.com/ysr666/dsh-vision-router/tree/e278b7ca1f305d27b11cb987c004d0632bf43633), not as permanent duplicate workflow/test suites. Historical replay reconstructs the historical checkout, not qualification of the new candidate on those versions. The shared Agent order and Session batch integration remain in the current gate.
All three Host gates now run as reusable workflows inside the branch-protected
`CI` for **Host-impacting changes**: minimum 0.2.1-rc.5, recommended 0.2.2-rc.1, and the current RC candidate.
Both mandatory `contract` checks wait for their aggregate results and explicitly
reject failure, cancellation, skipped Host verification, or failed classification.
A reviewed trusted-base classifier alone can exempt Markdown-only documentation
or a version-only package change, and in that case all three heavy gates must be
skipped, never faked as passed. An unexpected/unknown path fails closed to heavy.
The recommended/current Host concurrency groups are distinct from CI to prevent self-cancellation.
This is a CI scheduling policy, not a withdrawal of RC2, RC3 or RC4 historical compatibility evidence. No retired Doctor verdict is required.
When the latest RC advances, first inspect the immutable release and published npm channels, evaluate its version against the existing manifest admission range, and review the Host Node and package-manager requirements. If the version lies inside the admitted range, leave that range unchanged unless evidence requires a policy correction. Update the immutable pin and reuse the existing current Host gate and its existing tests; only successful exact-source qualification supports a tested-compatibility claim. Do not add version-specific gates or tests solely because upstream released a new version. Add a regression only when a new DVR-owned contract or a reproduced defect requires it.

The retired pre-floor Host and obsolete 2.3 branch qualification workflows are preserved in [the historical checkout](https://github.com/ysr666/dsh-vision-router/tree/e278b7ca1f305d27b11cb987c004d0632bf43633). They are not maintained or tested as live DVR 3.2 gates; historical replay targets the historical source, not current HEAD. The remaining pre-floor and redundant exact-source replay entries are preserved at [v3.6.2](https://github.com/ysr666/dsh-vision-router/tree/62c0025cbf35c998a75ee39b825ab999869d3e2c/.github/workflows); current minimum/recommended gates remain manually callable. Current minimum, recommended, current Host, Alpha, and runtime/security contracts remain active.

## Core Host ownership

The verified DSH 0.2.1-rc.5 and DSH 0.2.2 release candidates own webStartup trustedHosts and all Connection authorization. DVR 3.2 retires the cross-generation Connection config override and private readiness provider. However, a real Windows six-order foreign-plugin test caught HTTP 405 from generic connection.rpc.handle() when the Connection provider Fiber omitted a webServer injection. Thus DVR retains one **minimal ordering-only patch**: Connection inject: [webStartup, webServer], with **no config/trustedHosts override**. DSH still exclusively owns cookies, /api, WebSocket, trust authority and all other Connection config. Never extend, guess or bypass the official trust list.

Keep the independent modules/webServer activation dependency and DVR disabled:false recompose guard until each replacement is independently proven; their root causes are not fixed merely by raising the Host floor.

DSH 0.2.1-rc.5+ uses `engines.dsh` as its sole native plugin-admission authority. **DSH 0.2.0-rc.2 still ignores engines.dsh** and only inspects DSH peers, so DVR retains exactly one optional `@deepseek-ai/dsh-llm-deepseek` peer with the same minimum as a defensive *old-Host rejection guard*. DVR retires the redundant anonymous-user-id and storage-domain peers, which can produce strict pnpm conflicts; no actual Host runtime service or type-only import is removed. The `sharp` optional peer remains.

## Acceptance and safety

The initial unmodified Windows DSH 0.2.2-rc.1 Electron experiment on DVR 3.1.3 verified native Connection after disabling the bundle, preserving token 303, unauthenticated 401 and core-probe 200. One transient /connect timeout was observed. The initial zero-Connection-overrides design was later found to return HTTP 405 for third-party RPC endpoints
despite passing DVR's own Vision end-to-end tests. On Windows 0.2.2-rc.1, reproducing with identical
multi-plugin fixtures proved HTTP 405 before the minimal ordering patch and HTTP 200 after it for
all six plugin load orders. These observations are not proof of all cross-platform requirements.
The minimal patch must preserve the exact Host-owned trustedHosts config in both supported versions.

The new release requires both exact Host boundaries, Node 24.9 and newer 24 LTS, three OSes, cold/reenable/restart, authenticated and unauthenticated transport, trusted/untrusted LAN checks, real image-tool E2E, Settings persistence and historical-data readback.

Old profile-owned Connection overrides may still exist after package upgrade because profile patches take precedence; The recovery profile check identifies them without rewriting user files. Historical session formats, replay envelopes, attachment pixels and settings migrations remain supported independently of which Host produced them.

[Retirement execution and rollback](dvr32-host-retirement.md).
