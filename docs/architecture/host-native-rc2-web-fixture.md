# #1000: exact 0.3.0-rc.2 Web onboarding characterization

This opt-in smoke checks a packaged **DSH 0.3.0-rc.2 Web** surface and a built DVR. It uses independent temporary profiles and Chromium contexts; no personal account, configured credential, prompt, or paid endpoint is needed. It tests the official **Get started** prompt after dismissing the DVR and Host first-run UI via their normal buttons. Background vision benchmarks remain off in all DVR cases. Browser requests outside the loopback Host and model-execution browser requests are blocked.

## Reproduce

Build the DVR checkout first with its committed lockfile, Node >=24.9, and `pnpm build`. Use the DSH CLI from the exact packaged runtime and Playwright with Chromium available. The optional `DSH_SOURCE_ROOT` points at a dependency-installed Host checkout **only to find Playwright**, not to select the DSH server version. If omitted, resolve Playwright alongside this script. The browser can be overridden explicitly; otherwise Playwright uses its own Chromium binary.

```sh
DSH_CLI="/path/to/packaged/dsh" \
DSH_SOURCE_ROOT="/path/to/host-with-playwright" \
DVR_SMOKE_CHROMIUM_PATH="/path/to/chromium" \
node scripts/issue-1000-rc2-fresh-web.mjs --run
```

`DSH_CLI` can be omitted if the correct CLI is on PATH. `DVR_SOURCE_ROOT` optionally selects a different built DVR tree. No app/site setting is persisted after the fixture exits. JSON includes the exact Host version, registered route IDs, and counts from the official `/api/models/catalog` response, not an inference about model readiness from a disabled Send button.

For the optional empty-provider control alone, append `--empty-provider-control`
after `--run`. It mounts one synthetic dormant native provider in an otherwise
pure Host. Nothing is inferred and the original five cases are not repeated.

## Observed on 2026-12-17

Packaged macOS 0.3.0-rc.2, Chromium, DVR 3.6.2 Phase B candidate `75b46c6b83d795c6ec4473d28620c609a0e18638`. The two built-in DeepSeek routes were registered in all cases. All pages served HTTP 200 with no renderer exceptions, external browser requests, or model-execution requests.

| Fresh profile | Official Get started | Additional live routes | Selectable models |
|---|---:|---|---:|
| Pure Host, no credentials | Shown | None | 0 |
| DVR, default routing and backends | Not shown | `vision-http`, `deepseek-vision`, `deepseek-account-vision` | 0 |
| DVR, free/custom/local backends disabled, auto-wrap off | Not shown | `vision-http`, `deepseek-vision` | 0 |
| Same, with an explicit twin whose source is absent | Not shown | `vision-http`, `deepseek-vision`, `fixture-absent-source-vision` | 0 |
| Pure Host plus an explicitly mounted keyless catalog fixture | Not shown | `fixture-native-keyless` | 1 synthetic model |

The last case confirms the intentional keyless readiness behavior: it is a **catalog-positive control**, not a real model or a vendor connectivity test. The first four cases reproduce the visible discrepancy in real Web UI without inferring that any one route is necessary or that removing any route is safe. In particular, the disabled-backends case retains both fixed DVR routes. The absence of the official prompt with DVR is a characterization, not a permanent success expectation.

This does not qualify native Desktop Welcome UI, account sign-in or real third-party credentials, model execution, the release-channel matrix, or Phase A/B exit as a whole. It does not authorize a registry filter, onboarding override, production changes, or a release.

### Optional empty-provider control

With the same shipped rc.2 and isolated Chromium, pure Host plus the
`fixture-native-empty` route served HTTP 200 after the Preview Notice. Its
official catalog was still empty, but **Get started** did not appear. There
were zero renderer exceptions, external browser requests, or inference
requests. No DVR bundle was mounted.

This independently reproduces the absent prompt with an unrelated dormant
route. The shipped Models readiness join treats an active non-account route
that names no API-key reference as usable without consulting its model
catalog. That explains the observed distinction from the pure Host baseline.
It does not prove that every additional route has this effect or justify
hiding registered routes, overriding Host onboarding, or declaring a model
usable solely from its registration.
