# Retire legacy configurable-provider aliases

DVR main baseline `1b30f47e0d4c7a7e42e4089dd14af0129c0d1082`. Host sources reviewed: 0.2.1-rc.5 (`b830ec950faba0a46dda564be3e2d854afed94f1`), `dsh-v0.2.2-rc.1`, `dsh-v0.3.0-rc.2`.

- Remove the #185-era DeepSeek configuration alias and the pre-settings-controller pseudo-provider declaration for DVR itself. Neither is an independent configurable model provider.
- Preserve actual adapter registrations, model catalog, ownership, image admission, session selection/replay, and the registered `vision-router` SettingsProvider namespace. Supported Host SettingsController.describe/write use the SettingsProvider directly, not the LLM configurable-provider directory. No upstream mutation, DOM hiding or profile migration.
- Historical alias-specific tests are retired, not silently skipped: the core apply regression asserts no DVR declarations, preserved source directory, real settings registration and exact image metadata. Composition tests retain post-core ordering; Desktop E2E checks actual Host RPC and settings save/readback.
- Existing upstream readiness limitation: `joinProviderDirectory` includes live undeclared routes and `providerUsable` assumes an active route with no named API-key reference is usable. DVR's unconditionally registered `vision-http` advertises an empty chat catalog yet already triggers that predicate; dormant twins can do so too. Three Host versions, seven simulated input cases each, gave identical function-level before/after results. In an isolated fixture without HTTP, removing the wrapper alias changes missing-key to provider-ready; in the existing normal topology with HTTP, aggregate readiness was already provider-ready. This is not a full Host reproduction or a claim that the defect is fixed. Track separately; do not globally filter provider lists or fake credentials.
- Desktop native welcome and account default selection use actual configured credential references in the directory; the source provider remains declared. Keep source credentials authoritative.

No release, tag, version change or merge is part of this change. Real Host CI must qualify the candidate.
