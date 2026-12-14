# DVR settings design contract

Status: maintainer-approved composition, native-density refinement; visual acceptance pending.
This is a project-specific review rubric, not a claim that an external CLI has run.

## Sources and priority
1. DSH native SettingsRoot, GeneralSection and ModelsSection CSS are authoritative for the host shell, typography, theme and native affordances.
2. The maintainer-approved settings mockup defines the composition: mode, model management, privacy, disclosure rows. Example model identities are not defaults.
3. [Impeccable typeset](https://github.com/pbakaus/impeccable/blob/main/.agent/skills/impeccable/reference/typeset.md) and [layout](https://github.com/pbakaus/impeccable/blob/main/.agent/skills/impeccable/reference/layout.md): inspect rendered hierarchy, grouping, rhythm and localization before scanning code.
4. [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines): optical alignment, content extremes, responsive and accessible interaction.
5. [Carbon spacing](https://www.carbondesignsystem.com/building-blocks/foundations/spacing/overview): use a deliberate shared scale rather than arbitrary margins.
6. [Apple typography](https://developer.apple.com/design/human-interface-guidelines/typography): maintain readability and platform fit.

## Native role scale (CSS px)
- Page title: 18/28, 500.
- Section heading: 14/22, 600; body/model identity: 14/22, 400–500.
- Caption, metadata and compact actions: 12/18. Compact controls: 28px minimum.
- Spacing: 4, 8, 12, 16; use 2 only for optical or tiny inner adjustments. Related elements 4–8; groups 12–16. No uniform compression.
- Icons: 16px for rows, 18px for page identity; consistent stroke and optical alignment. Use native surface tokens, approved blue for selected controls.
- Keep model actions aligned. Avoid duplicating explanatory copy; preserve warnings, real measured data and explicit save behavior. Advanced depth and reset controls belong in the strategy disclosure.

## Screenshot-first review of 7383635 (Web, dark, English)
The title and section labels were visually close; gaps and baseline rhythm were inconsistent; depth tuning and separate override row consumed space; long option copy wrapped unnecessarily. Model list had little visual prominence. Review latest commit independently, not this obsolete capture.

## Acceptance
Capture actual Host settings in light/dark and zh/en, with free-only, configured DSH/local, long model IDs, pending drafts, both vision modes and expanded disclosures. Compare to approved composition and native settings at the same viewport. Measure title/body/metadata roles, row heights, column alignment, overflow, visible panel height and diagnostics bottom. Verify default sparse state fits typical native window where possible; report any clipping and scroll distance, never crop or globally zoom the Host. Many models or smaller windows may require scrolling. Do not claim success from syntax or CI alone. Check keyboard focus, contrast, status and saved behavior separately. Retain screenshots and measured JSON with commit identity. No third-party skill or detector was installed or executed; these references were used as a manual rubric.

## Model grid follow-up
Use explicit shared tracks in both wide and narrow layouts; `auto` tracks computed independently per row produce misaligned columns. Keep model names bounded to two lines and provider metadata to one, with full identity available in hover text and the editor. Use a short unverified/paused state with complete explanation in its tooltip; never imply a successful connection. Align the free switch to the start of the actions column. Measure horizontal overflow and edit action alignment in real Host captures. Preserve row-level actions, model capability measurement consent and configuration transactions.

## Batched presentation finish
Evidence: b1500b0 Windows dark/light home and guide screenshots showed stacked section margins on the lower disclosure rows, oversized onboarding titles, and editor/chooser spacing that did not follow the shared scale. Both real Web failure artifacts identify an outdated smoke interaction that expected the depth selector to be visible before opening advanced settings. Keep the advanced disclosure and update the real smoke action to open it and verify actual persistence. Align onboarding titles, selection cards, modal chooser, editor fields, switches and save controls to the shared native text roles. Capture home and geometry before asserting layout, retain the geometry artifacts, and measure the collapsed disclosure rows. No change to routing or save semantics. Inspect final screenshots on exact committed HEAD; this source review and syntax validation alone are not final acceptance.

## Chinese optical alignment pass
The real f25865c Chinese light Web screenshot exposed non-centered add-control typography and inconsistent disclosure alignment. Render a separate centered vector plus and label, use flex centering for compact controls and consistent disclosure markers. Verify actual icon/label and collapsed arrow center offsets within 1.5 CSS px in both locales. Reuse the already-built real Host to capture Chinese after English, reopening Settings through the Host after onboarding closes it; no DOM text substitutions. Keep prior in-flight review evidence rather than canceling it. Visual judgment remains required on the new artifacts.

## CI scope and iteration cadence

The unified `development-validation.yml` workflow handles the existing Product UX branches. Normal pushes to `feature/product-ux-refinement` run the complete DVR test suite (now including the former extra UI/Host contracts) and Chromium interaction. They do not rebuild four DSH hosts. To inspect actual screenshots, push the exact candidate to a new `review/product-ux-stage/<sha>` ref (RC5 Web, both languages and palettes). For final visual evidence push the exact candidate to `review/product-ux-final/<sha>` (both Web versions and both Desktop OSes, both languages and palettes). Manual dispatch may also choose scope once the workflow is available on the default branch. A skipped Host job in the quick lane is not a passed Host qualification. Keep all existing final real Host assertions, security boundaries and screenshot evidence; these are opt-in development/review lanes, not a substitute for main's protected CI. Do not share upstream build caches. The existing UI defects at 0bef616 are not addressed by this scheduling-only change.

## Desktop screenshot refinement

Maintainer feedback: the full-width blue-gray disclosure hover and the expanded OCR panel feel crowded. Keep the flat home hierarchy; use a neutral 5% foreground mix for hover, 9% for pressed, a distinct visible keyboard focus ring, and no selected fill for an expanded disclosure. Use 24px between major groups, 12–16px within groups, and 44px minimum disclosure/model rows. Do not enlarge the entire Host. Present OCR engines as compact status rows; omit unavailable actions, show system reuse without redundant installation buttons, and place offline archive selection inside a closed native disclosure. The damaged-file action remains explicit removal rather than promising an atomic repair API. Retain local-only authorization, operation tokens, confirmation, size limits, cloud fallback warning, and staged settings save. Verify actual Host light/dark and zh/en screenshots, expanded OCR, hover/focus, narrow layout and real interactions before acceptance.
