# Native routing Settings retirement

The old routing settings decorator was excluded from npm and no longer installed by the active web integration. The native Settings component owns routing fields and the manual test modal. This change removes the old source, not the user-facing routing or measurement features.

Replaced legacy DOM/source-shape assertions with generated native component checks: 9561 covers choices, saved-vs-draft authority, progress display and manual test availability; 9562 covers staged writes and explicit General Save. Old parser/MutationObserver mechanics are deliberately retired; remote Settings scope lifecycle belongs to the shared native owner and existing lifecycle tests. Full Node and real Host CI are still required. No change is made to the native product chunk in this PR, avoiding a new UI overlap with already-merged #948.

Historical observer-loop fix 8cfad5965774fffbe47bba0db702bbed8617eb02 needs actual diff review before claiming that defect is closed by these tests.
