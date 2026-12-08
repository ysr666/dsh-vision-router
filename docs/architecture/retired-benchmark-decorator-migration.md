# Retire the unshipped benchmark DOM decorator

The release exclusion in package.json and packed API guard remain. The retired source had no runtime import on the cumulative native Settings branch; old tests were its only remaining consumers. Delete its 45,292-byte source, not the native owner.

Migrate direct behavior to the actual React chunk: status/Host presentation, poll delay, manual job deployment, confirmation identity, coverage and provenance, exact vs full test, local restriction, diagnostics. Historical DOM-injector-specific idempotence/sibling observer rules are replaced by native owner lifecycle; other injector adversarial tests remain. The three previous Chromium tests now run actual native benchmark callbacks and polling via a test-only hook/DOM adapter, exercising remount cleanup, stale confirmation and no fabricated axes. This adapter does not claim to implement React reconciliation, which remains covered by real Host gates. Keep test names/scripts where possible; retain all real Host/browser workflows.

Four new randomized properties (710 runs) check the live projection rather than old source strings. Full CI and real Chromium are required before declaring this migration safe.
