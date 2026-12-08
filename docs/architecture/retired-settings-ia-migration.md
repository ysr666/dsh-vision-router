# Retired Settings IA migration

The old script was excluded from the npm package and its runtime installation retired. Delete it from tracked source, not from the historical package exclusion guard. Preserve the wrapper-scope tombstone for older consumers.

Migrate tests to the actual native Settings React chunk, not a copy of its production logic. The shared harness runs the chunk in a separate VM with mocked React hooks and Host scope. It exercises saved vs draft privacy, remote/local accessibility, Host capability readiness, depth and proxy controls, OCR token refresh, readback retries, partial landing, desktop permission, local editor validation, structural model filtering, provider fallback isolation, diagnostics and migration conflict handling. Old DOM-injection mechanics and outdated exact copy are no longer live product requirements. The current real Host/browser gates still apply; mocked VM tests do not replace them.

Historical tests are retained in git history. Five randomized properties cover privacy, readiness, OCR retry, partial landing and provider replacement. Existing source checks follow the native owner. The full legacy behavior inventory is not a claim of formal equivalence across all DSH versions.
