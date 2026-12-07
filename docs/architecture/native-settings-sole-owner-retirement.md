# Native Settings sole-owner retirement

The minimum supported Host (DSH 0.2.1-rc.5, b830ec950faba0a46dda564be3e2d854afed94f1) and recommended Host (0.2.2-rc.1, 66491b05e3f05ad35bcdd4f6cd7ed26041d9e3db) both install require.async on the package-local loader in packages/client/modules/src/client/system.ts. The presentation prelude preserves that method. The removed card was reached only when the method was absent, outside the supported Host floor. Retain the optional legacy ImageGallery for supported Host chat presentation, historical settings fields and Session persistence/migration. No version or support-floor change.

The retired source-shape assertions are mapped to the active Settings implementation and generated tests. Existing native semantic/lazy-data, race-safety, browser and exact Host gates stay enabled. #970 restores partial catalog errors and invalid update response handling. Capacity now uses actual reported models and RPM, not a guessed default. The old two-select capability-label editor and per-model fallback arrays were already replaced in the active UI by string-array labels and explicit ordered model rows; preserve public settings semantics, not the obsolete DOM shape.

| Historical assertion group | Current verification |
|---|---|
| Verified save, partial readback, reset | client.test.js, settings-native-historical-regressions.test.js, settings-card-race-safety.test.js, issue-307-regression.test.js |
| Guide and Settings mount | client.test.js, settings-guide-replay-safety.test.js, alpha1-browser-lifecycle-integration.test.js, real Host/browser gates |
| Catalog generation and option bounds | settings-native-card-lazy-data.test.js, settings-native-card-semantics.test.js, client.test.js |
| Local settings, privacy, maintenance | client.test.js, logging-ui.test.js, settings-native-card-semantics.test.js |
| Provider fallbacks and capability labels | providers-persistence.test.js, client.test.js, existing routing tests |
| Unsupported loader | explicit no-async refusal test |

All supported Host gates remain required. Full CI is the qualification authority, not this source reachability argument alone.
