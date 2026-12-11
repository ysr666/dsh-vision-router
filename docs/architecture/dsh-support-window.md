# DVR 3.2 DSH Host support window

**Status: DVR 3.2.x support policy; this document is not a release or npm publication assertion.** The previous DVR 3.1.x support policy remains available in [historical support window](dsh-support-window-3.1-historical.md).

| Policy | DVR 3.2 candidate |
|---|---|
| Minimum DSH Host | 0.2.1-rc.5 |
| Current recommended Host | 0.2.2-rc.1 (an RC, not a stable release) |
| Published 0.2.x admission | >=0.2.1-rc.5 <0.3.0-0 |
| Current source candidate admission | >=0.2.1-rc.5 <0.3.0-0 or exactly 0.3.0-alpha.1 (qualification pending) |
| Minimum Node.js | 24.9.0 |
| Retired | DSH 0.1.x, 0.2.0, 0.2.1-rc.4 or earlier; Node 22 |

The prior DVR 3.1.4 release retains its historic support contract. The new support floor is a breaking compatibility-policy change, never a silent patch update.

The current source manifest is the single admission authority; diagnostic code reads its range rather than maintaining another hard-coded copy. The 0.3.0-alpha.1 candidate is not verified or recommended until its own acceptance is established. DVR's minimum Node runtime remains 24.9.0; this is not the Node requirement of every DSH executable. The exact upstream 0.3.0-alpha.1 root manifest requires `^24.22.3 || >=26.13.1`. The exact-source gate verifies the actual upstream manifest; a local Doctor process or profile package inventory alone cannot establish the runtime of a separately launched Desktop Host. Do not create version-specific runtime shims merely to diagnose an unobserved executable.

The published `engines.dsh` train allows later 0.2.x releases, including
prereleases, as a compatibility *admission policy*; it cannot guarantee their
runtime behavior. Doctor distinguishes **admitted**, **exact-release verified** and **recommended** Hosts.
The exact-source/real-Host gates have verified `0.2.1-rc.5`, `0.2.2-rc.1`,
`0.2.2-rc.2`, `0.2.2-rc.3` and `0.2.2-rc.4` on the exercised Node 24 matrix (see [RC4 exact-source evidence](../compatibility/dsh-0.2.2-rc4-audit.md)). The conservative
**recommended** Host remains `0.2.2-rc.1`: verification of a newer prerelease
is not, by itself, a recommendation to upgrade. Future/unpinned 0.2.x Hosts
and Node 25+ are marked `unknown`, not `ok`, until separately validated. This does not rewrite the Host admission range
or block a user whose separately reviewed deployment works.

The active compatibility CI is organized by responsibility: the **minimum Host**
(`0.2.1-rc.5`), the **recommended Host** (`0.2.2-rc.1`) and the **latest
RC candidate** (`0.2.2-rc.5`, qualification pending) retain normal automated gates. RC2, RC3 and RC4 exact gates, pins and regression evidence remain reproducible at [the historical DVR commit](https://github.com/ysr666/dsh-vision-router/tree/e278b7ca1f305d27b11cb987c004d0632bf43633), not as permanent duplicate workflow/test suites. Historical replay reconstructs the historical checkout, not qualification of the new candidate on those versions. The shared Agent order and Session batch integration remain in the current gate.
All three Host gates now run as reusable workflows inside the branch-protected
`CI` for **Host-impacting changes**: minimum 0.2.1-rc.5, recommended 0.2.2-rc.1, and the current RC candidate.
Both mandatory `contract` checks wait for their aggregate results and explicitly
reject failure, cancellation, skipped Host verification, or failed classification.
A reviewed trusted-base classifier alone can exempt Markdown-only documentation
or a version-only package change, and in that case all three heavy gates must be
skipped, never faked as passed. An unexpected/unknown path fails closed to heavy.
The recommended/current Host concurrency groups are distinct from CI to prevent self-cancellation.
This is a CI scheduling policy, not a withdrawal of RC2, RC3 or RC4 compatibility evidence. Doctor's exactVerified list now includes RC4 using the recorded successful candidate evidence; this is not a claim about every published DVR artifact.
When the latest RC advances, update the immutable pin and reuse the existing current Host gate and its existing tests. Do not add version-specific gates or tests solely because upstream released a new version. Add a regression only when a new DVR-owned contract or a reproduced defect requires it.

The retired pre-floor Host and obsolete 2.3 branch qualification workflows are preserved in [the historical checkout](https://github.com/ysr666/dsh-vision-router/tree/e278b7ca1f305d27b11cb987c004d0632bf43633). They are not maintained or tested as live DVR 3.2 gates; historical replay targets the historical source, not current HEAD. Current minimum, recommended, current Host, Alpha, and runtime/security contracts remain active.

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

Old profile-owned Connection overrides may still exist after package upgrade because profile patches take precedence; Doctor should identify them without rewriting user files. Historical session formats, replay envelopes, attachment pixels and settings migrations remain supported independently of which Host produced them.

[Retirement execution and rollback](dvr32-host-retirement.md).
