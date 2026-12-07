# Product UX feature regression ledger

Scope: `feature/product-ux-refinement` only. No integration into main, no release.
Historical fixes are behavioral requirements, not permission to remove tests when
UI labels change. Candidate acceptance requires the product flow and the old
contracts on the same commit.

| Historical report | Requirement | Evidence gate |
| --- | --- | --- |
| #78 | Skip or complete onboarding once per Host profile, including new Desktop origin; manual replay available | browser-p1, client persistence |
| #155 | Identical hidden settings writes at most once; rejected writes do not loop | client.test |
| #207 | No fixed startup delay, no step1 cancellation when Settings closes, no late flash | client.test, guide-scroll-gate, Desktop guide path |
| #290 | Host configured model catalog authoritative; no deleted providers resurrected, custom wrapping scope discoverable | model-catalog-policy, live-model-discovery, settings-section-order |
| #348 | Existing zh/en locale contract | runtime-i18n, settings-ia-fj |
| #569 | Permanent cloud disclosure; local-only is not a claim of fully offline chat | local-only-vision, IA acceptance |
| #576 | No eager settings directory scans or hot scroll observer churn | settings-native-card-lazy-data, settings-scroll-jank-regression |
| #582 / #619 / #827 | Local Desktop and local Web settings must not enter remote permission gate; persisted edits read back | root transport, Desktop injection + renderer, exact Host browser |
| #680 | Host/Origin/Peer admission; no unauthenticated or non-owner settings access; retired DVR opt-out must not gate owner access | remote-settings-bridge, local permission, root transport |
| #881 | Alpha2 root settings without removed Host configForms/requestRejection | root transport, exact 0.2.3-alpha.2 browser |
| #893 | Batch config-editor reads, no eager catalog, 404/hot-reload recovery, deletion fencing | live-model-discovery including #893, lazy-data, exact Host |

The feature workflow exercises the full existing suite and real Web (reviewed
current and alpha2) and current Desktop (Windows/macOS) with isolated synthetic
profiles. Browser fixture checks are not evidence of a real Desktop click-save.
The historical #893 performance baseline cannot be compared with this feature
until an equivalent Windows A/B profile run is performed. No new timing claim
is made from unit tests. Capture successful UI screenshots for maintainer review;
do not count a queued run as success.

Product changes deliberately preserve old settings keys and save/readback
semantics, background benchmark consent, native model permission isolation,
free fallback disclosure and old profile records. OCR engine selection belongs
with Local & device; remote access is governed by DSH alone.

## Audit at 2b97cfda (2026-12-01)

- 424/424 targeted checks passed. Initial full-suite batch: 2065 passed, 2 failed, 6 skipped (2073 total); remaining chained suites had not run. Failures: 256 KiB client file cap and obsolete Ordered-mode visibility assertion. Preserve cap and update only intentionally changed contract.
- Exact Web rc.5/alpha.2 and Windows Desktop passed; macOS still running when checked. Run: https://github.com/ysr666/dsh-vision-router/actions/runs/46644935429
- Bind new-client benchmark consent to authoritative candidate at queue admission and revalidate endpoint and cost at execution; retain old callers.
- Remaining: inspect real screenshots, distinguish saved/draft state, validate first-run with no model and configured models, keyboard/narrow layouts, long model names; repeat #893 Windows A/B before claiming performance non-regression.

## Model-first home

Display saved DSH model names and enabled Ollama/LM Studio connections from the existing profile without eager directory loading. The editor opens on demand on the same page; local connection settings keep their existing keys but move into the model card transaction. The UI does not claim that local and cloud entries can be arbitrarily reordered across the underlying execution paths. Only configured DSH chain rows support reordering. Free fallback disclosure remains adjacent, and local-only privacy is a separate disclosure. Auto is visible when multiple source groups are available or already selected; advanced preferences remain accessible through model editing.

## First-use path

The first overview has two short explanations and three actions: skip persistently, configure own models (existing guided settings path), or try vision directly (composer spotlight without visiting settings). No auto-enable, model call, image upload or benchmark. The existing replay and persisted skip contracts remain. Both DSH and local connection saves can offer explicit capability testing. No new execution order is imposed by the home list.

## Four-page onboarding correction

The previous overview collapsed the product story into two text blocks. Restore a sequential four-page flow: what DVR adds (including native vision enhancement), on-demand vs 1+x, service choices and persistent privacy disclosure, then optional testing and first-image actions. Page navigation is presentation-only; previous/next must not persist onboarding completion or change model, vision permission, benchmark consent or configuration. Skip/close on any page remains durable, direct try and guided model setup are available on the final page, and manual replay begins on page 1. Exact four-page historical wording was not recovered; this is a reconstruction from the confirmed product constraints, pending maintainer visual review. Browser acceptance must navigate forward/back and exercise direct and mid-guide skip; Desktop must advance four pages before the existing real settings path.

## Smart model selection and model-first presentation

Auto is the product default, including profiles with no saved routing mode. Explicit ordered stays ordered; malformed mode values fall back to ordered. Measurement remains independently off by default. Show the toggle even with one or zero sources. Model summaries use DSH-like compact cards with separate edit and test actions; free cloud vision is part of the same list. Direct home benchmarking only mounts a benchmark control after user action, not on initial settings mount. The two vision modes expose separate keyboard/touch-accessible information disclosures and hover titles, without changing the selected mode when inspecting help. Real renderer screenshots and full regression CI are still required.

## Onboarding visual pass

Each page renders localized explanatory visual tiles rather than a single block of prose: text/native model paths, on-demand/deep workflow, three coexisting model sources, and the composer interaction sequence. The progress label precedes the page title. Native settings manual replay returns to the actual overview instead of bypassing it for the settings spotlight. No runtime permission or settings mutation is introduced. Visual tiles are explanatory, not configuration controls.

## Task-oriented home hierarchy

Always show the vision-mode selector before the model area, including after settings replay. Keep the smart-selection switch immediately above model cards; never hide basic controls in a disclosure. The displayed DSH chain is a baseline, not a promise that Auto will always use that order. Make the blocked free-service state explicit without discarding its saved preference. Update the four-page locale regression to verify the intended page-specific content rather than the retired three-page order. Capability testing remains explicit and catalog loading remains lazy.

## Capability profile and composer preview

Render measured model strengths on saved home cards via a single coalesced read-only snapshot when cards mount, without a catalog listing, connection test, or benchmark POST. Exact saved candidates are resolved by the existing service; repeat polling only follows active work. On modal open, the radar uses real coverage: a polygon is permitted only for all five measured axes, partial records show measured points and an explicit missing-data note. Detailed numerical scores remain accessible. Page four uses a localized noninteractive composer preview, highlighting the real Vision control location. Verify with real Chromium, including the missing-axis and no-POST contracts.

## Visual refinement after actual Desktop screenshot review

Previous macOS and Windows screenshots revealed duplicated mode labels, excessive vertical spacing, and screenshots captured with expert disclosure expanded. Compact the top-level layout, use Host palette tokens for progress and switches, keep the add entry unique, focus the exact DSH model row, and open only the selected local backend when editing. Preserve explicit save and provider-order semantics. Do not treat the new implementation as visually accepted until three-platform evidence is available.

## Screenshot-driven correction after e44bff0

Windows and both Web Hosts rendered obsolete onboarding strings even though preview tiles were new. Correct the actual client registration dictionaries, not just the compatibility locale patch; require real Host page-specific text and cloud disclosure in capture. Add a searchable Host-authoritative model picker without creating a second catalog, saving automatically, or removing the manual fallback. Hide redundant routing header and unused status-line space while keeping advanced preferences accessible. Visual acceptance remains pending the new head.

## Independent model picker

DSH model addition now opens a native dialog with the authoritative catalog, initial results, bounded keyword matching, disabled duplicates, explicit cancel and manual fallback. Opening/canceling never changes a chain draft. Selecting a new model appends or fills an empty slot and still requires the existing General save transaction. A stale editor focus must never overwrite a saved model. Real Host captures verify the picker and cancellation in both palettes. Update legacy copy assertions to the new product intent without weakening lifecycle assertions.

## Actual locale ownership failure (931ccc09)

All four real Host tasks failed on page one: the native presentation decorator overwrote the new client dictionary with legacy copy. Preserve first-page copy whenever the registered dictionary carries the four-page composer visual, in both the owner and its generated activation module; retain compatibility for older dictionaries and the actual composer toggle explanation. Add a behavioral regression against both entry paths. Keep the real Host assertion rather than weakening it.

## Positive picker acceptance gate

The previous capture only checked a no-match search, cancellation and manual configuration. Require native modal focus, Escape focus restoration, actual Host catalog selection, staged dirty state, explicit save, Settings remount readback, editing the saved row, removal and persisted cleanup, plus computed foreground/background differences between actual Host palettes. Missing catalog candidates are an explicit acceptance failure. No benchmark is confirmed or model request deliberately initiated. Update remaining stale logging UI copy assertions.


## Maintainer screenshot feedback — composer fidelity and scroll regression (2026-12-02)

The maintainer approved the compact composer reference: attachment and access on the left, a flexible empty middle, Vision/model/mic/send on the right. The preview uses vector icons and compact natural-width controls instead of a stretched model tile. Source selection is interactive; DSH/local choices enter their own editor once, without persistence or automatic model calls. Keep the explicit save and privacy contracts.

The old #576 performance report concerned ConfigEditor/composeEntries startup cost, not an established white-frame root cause. Historical PRs #70 (offscreen paint/options memoization), #170 (idle/rAF guide gate), #174 (250 ms resolution cache), #271 (guide-specific class mutation fence), and #352 (lazy native-card layout and stable document benchmark observer) document distinct scroll-jank regressions. Keep all those behavioral checks. None of those PR records establishes that the present macOS white frame has the identical cause. This branch now also filters irrelevant Host mutations from routing IA reconciliation, avoids repeated identical DOM writes, and suppresses background-status requests while the editor is closed. The new native cards already avoid offscreen paint estimates. These are bounded candidate fixes, not proof of the reported compositor glitch.

The real Host review captures wheel-driven Chromium screencast frames plus a timestamp manifest alongside DOM continuity samples. A compositor-only white flash cannot be excluded by DOM checks alone; inspect the dark/light frame sequences and repeat on the maintainer's macOS profile. Source parsing and the isolated mutation-fence behavior are checked locally in the review harness; full build, CI, actual Desktop rendering and visual acceptance remain separate gates.

## Interactive first and second onboarding pages (2026-12-02)

Page 1 lets users explore either model scenario without replacing the current chat model. Page 2 selects the vision strategy, initialized from saved settings; back/next retain both choices. An explicit changed strategy is carried to the existing Settings draft and must be saved there before continuing; skip/close does not write a strategy or start a model request. Page 3 remains an entry-path selection, not a mutually exclusive provider policy. Real Host acceptance and visual comparison remain required.

## Model list hierarchy pass (2026-12-02)

Keep strategy first and make the model list a single flat group with distinct DSH/local/cloud source icons, compact status, inline add entry and adjacent persistent data-flow disclosure. Do not change routing, model discovery, capability test consent, or settings save contracts. Actual mockup image was not recovered; this pass follows the confirmed layout constraints, not pixel-perfect acceptance. Real Host screenshots are required before approval.

## Maintainer-approved visual target (2026-12-02)

The maintainer approved the rendered dark settings mockup in chat: strategy cards, model/source/capability/actions table, add-model control in the section header, separate always-visible privacy/data-flow section, and lower disclosure sections. Example model names in the artwork are not product defaults. This implementation preserves the actual model catalog, capability controls and save semantics; narrow layouts stack the table rows. Screenshot comparison against the approved mockup on actual Host surfaces remains an independent acceptance gate.

## Approved mockup finishing and real-host acceptance gate

Add the title and bottom disclosure SVG icons, compact the three lower disclosure rows, expose the Local-only control as a labeled switch, and use the actual settings pane width for responsive model-table layout. The existing host configuration-file control remains host-owned. Repair stale string-based assertions while preserving guide and proxy semantics. Real-host captures now also record section ordering, model table containment, responsive header presence, and guide choice counts. No screenshot fidelity or CI success is claimed until artifacts are available.

## Actual macOS screenshot review at 8b57d6e

The real Desktop dark Home/model screenshots showed the new table and separate privacy section, but the add button and switches inherited the white Host brand token, and an outside-benchmark-pool status occupied six lines. Use a legible blue action accent, a compact no-capability-data label with the complete explanation retained, and suppress redundant healthy status on the home page. Keep warning states visible. The screenshot was from the preceding commit, not the latest head. The Host's fixed-height Settings dialog remains scrollable; the approved artwork is a larger viewport reference.

## Host-native information density correction (2026-12-02)

Reviewed official DSH master sources `packages/client/ui-settings-general/src/client/SettingsRoot.module.css` (blob 132864b8), `GeneralSection.module.css` (0b184be7), and `packages/client/ui-settings-models/src/client/ModelsSection.module.css` (cee97185). Host shell width 824px, navigation 212px, options insets 24px; native title 16–18px, group 13px, row 14px, captions 12/18, compact actions 28px. The actual 1024×677 macOS capture at 8b57d6e showed only the start of the model table. Preserve the approved composition but use Host density, 48px nominal two-line strategy cards, 34px nominal table rows, 30px disclosure rows, and shorter privacy-switch helper text (full data-flow disclosure remains). No viewport zoom, global Host styling, clipping, or hidden settings. Capture actual content height, visible panel height, section end and row heights; enforce native title and compact mode bounds. Visual fit remains subject to actual model count, language and window height; latest screenshots required.

## Real Web review of 7383635

Downloaded the actual Web alpha.2 screenshot: native typography and blue controls render correctly. The saved deep-vision strategy still exposes its depth selector above the model table and pushes lower entries beyond the dialog. Move that selector and its existing explanation into Advanced vision settings, preserving the strategy, reset and save behavior. Replace the stale exact-comment assertion with a source assertion for the actual post-clamp overlap check. Re-run real Host captures. The prior artifact does not prove the new commit's visual fit.

## Maintainer Desktop regression follow-up

Page one is informational (no selectable model type). Explicit completion persists the changed strategy through the verified settings write plan and checks effective plus user-layer readback; rejection leaves the wizard open and skip/close before confirmation does not change it. Service choice selects an entry path, not an implicit provider or privacy mutation. Setup proceeds directly to Settings rather than replaying the legacy chat-model step. Settings targeting uses the Host settings-owned launcher, account attributes and dialog marker; no arbitrary dialog fallback or guessed arrow. The old secondary carrier is not installed, eliminating its permanent scroll listener and competing geometry writes. DVR-only stable paint backing and visible content are a candidate mitigation for scroll flashes, not proof of the macOS compositor root cause. Retain actual scroll-frame qualification and inspect Desktop evidence before claiming closure.

The legacy guessed-corner arrow and viewport-sized glow/pulse are removed rather than painted over; the actual target alone receives a restrained outline. Actual Desktop must prove the launcher and Vision button ring bounds match live controls. Keep the existing 256 KiB Store composition-file bound, and do not treat a successful settings Promise as proof of durable write.

RC5 Desktop failure evidence: the account menu did open, but its Settings label included aria-hidden shortcut keycaps. Resolve the accessible label after stripping hidden/decorative descendants rather than accepting a loose prefix. The Chinese review checks the strategy group by accessible name (the text is not necessarily rendered as a heading) and separately asserts visible translated options. The retired onboarding carrier compatibility export is now tested for zero registration.

Real RC5 Desktop evidence at 4b69713d: onboarding and ring geometry, two-way Vision toggle, settings readback and light/dark scroll review succeeded on macOS and Windows (69 and 44 compositor frames respectively, no full-white frame detected; 192 DOM samples, no blank). Both jobs subsequently failed in the legacy tool-only request scenario after the wizard had intentionally persisted deep inspection. Keep that existing functional contract: verify later durable deep-mode readback, then explicitly choose and save on-demand via real Settings before the legacy tool-only smoke. Do not infer deep-inspection runtime success from the UI readback. Chromium acceptance now requires informational page one, skip without mode mutation, unchanged direct completion, and changed direct completion with exactly one confirmed strategy write.

## First-principles follow-up

Use current configuration vs open a DSH model picker vs open the local editor are navigation choices, not a service or privacy mutation. Final overview has one corresponding primary action, back and skip. Remove the obsolete arrow, hole, pulsing target CSS and geometry-changing target decoration; the live guide owns one restrained outline, a neutral compact prompt and minimal action text. The inline model setup guide no longer duplicates model benchmark actions. Reserve action widths for English labels and verify no wrapped/clipped capability action. Real Desktop must capture launcher/menu/navigation/setup/try-image stages and assert one outline, no animation/shadow, no overlap, and actual target geometry. Existing rolling frame and persistence checks remain. Do not claim visual approval from a successful workflow without viewing its screenshots.

Follow-up failure evidence at 5b164323: actual Windows launcher, menu, nav, and try-image all passed single-outline, no shadow/animation/arrow, non-overlap assertions. Two outdated source-copy expectations and a text-height test using parseFloat('normal') caused separate failures. Verify one text line through actual Range rects instead. The earlier ea64539c real Desktop failures after saving the strategy reported stream-ended on an otherwise unchanged Session. Source audit found the observer's finite retry allowance was consumed over its lifetime. Refill only after a stable valid actionable stream, never on empty/invalid/denied/rapid churn; additionally fence/rebind on authoritative settings revision changes without downgrading a previously observed strict endpoint. No automatic mutation or permission fallback. This is a candidate runtime correction pending exact Host rerun, not yet a proven sole cause.

## UI freeze candidate: semantic/state finish

Keep the single outline and layout unchanged. Launcher copy distinguishes an account menu from a direct Settings dialog; menu and navigation have one truthful action each. Final chat hint derives state only from the visible live Vision control's explicit aria-pressed, aria-disabled, aria-busy and disabled attributes; missing/busy/blocked controls cannot imply readiness. Readiness here means the session's Vision control is confirmed enabled, not that a backend was tested. Attribute changes update the hint without an extra subscription or duplicate state store; update text only on actual differences to avoid observer churn. The privacy diagram is derived from the ready saved settings snapshot, never an unsaved checkbox; it distinguishes policy permission from active network transfer and marks opposite drafts. Full free origin is available as a title. Picker uses explicit selection language and stages the existing draft; only Save applies it. No new automatic requests or policy mutations. Verify live toggle on/off and restoration, privacy draft/save readback, and existing visual/functional suites. Freeze styling after acceptance; only correctness, accessibility and compatibility regressions justify further changes.

The disposable real-Host review now exercises privacy draft, discard, save, Settings remount and restoration once per full review. Capture the unsaved and saved privacy presentations. The prior picker acceptance already checks selection creates a draft, explicit Save is required, and the resulting model survives remount. This follow-up adds acceptance evidence only, with no new production UI changes.

## Host surface ownership correction

Maintainer's actual macOS screenshot shows a dark rectangular settings surface against the Host's translucent panel. The earlier scroll mitigation explicitly painted `.vr-settings-ia-root` with the opaque layer-2 token. Remove only that backing, keep visible content, overflow-anchor stabilization, and the prior guide/listener fixes. Floating dialogs, tooltips, and popovers retain their intentional opaque surfaces. Require a transparent root with no background image on actual Host and keep the original compositor-frame scroll gates unchanged. This correction is pending real-Host confirmation; opaque backing was a candidate mitigation, not a proven requirement.

## Camera-confirmed entire Settings overlay dropout

The maintainer's 3-second 30-fps macOS camera video shows two discrete whole-overlay dropouts near 0.40s and 2.13s (not uniform white content). The Host nav and dim/blur layer disappear together, exposing the chat behind the panel. Previous CDP white-only and synthetic scroll root checks cannot qualify this failure. Add a calibrated open/closed Host navigation reference, capture rapid alternating wheel input, check the static nav crop against both references, and track Host dialog/mask/root continuity during actual wheel input. Preserve existing white-frame checks. CDP is still renderer evidence and may not capture native OS composition; this does not close the defect. The Host owns the full-screen mask and panel, including backdrop-filter; no causal attribution to that CSS has been established. Do not introduce unconditional Host opacity/GPU/blur overrides or re-add an opaque DVR root as a cosmetic workaround. Same-device native Settings comparison and OS-level capture remain required to isolate the cause if renderer checks pass.

## Historical scroll regression audit (2026-12-05)

Reopened actual PRs #70, #144, #170, #174, #210, #271 and #352. #271's compatibility fence recognizes exactly three observed attributes (`aria-expanded`, `aria-hidden`, `class`). Semantic finish a2fca317 expanded the real observer to seven attributes, silently bypassing that fence. This is a confirmed regression in active-guide work, not evidence that it caused the camera-recorded whole-overlay dropout (which may occur while idle). Repair the owning observer directly: stop observing class churn, ignore guide-owned mutations and unrelated control-state attributes, retain structural mutations and live target state updates, and do not schedule scroll geometry while the inline VISION_MODEL callout owns the guide. The old fence remains for the legacy three-attribute compatibility contract; current guide correctness no longer depends on it. Test the actual guide's filter and cache behavior, not only the older fence. Keep the native transparent background and whole-overlay capture gate.

Add an explicitly diagnostic native macOS Settings control using the same real Host, palette, window, wheel sequence and closed-dialog reference. Compare the static navigation region against a native-open reference; save every captured frame and report qualification separately. If neither native Models nor General has a scrollable options area, or reference separation/frames are insufficient, report inconclusive rather than pass. Native dropout evidence is not a failure attributable to DVR. Restore DVR Settings and retain the existing functional gates. This does not establish physical-display behavior on the maintainer's Mac.

## Native Settings ownership closure — 2026-12-05

The last qualified baseline is d1f50bb: real RC5 macOS/Windows Desktop, RC5/alpha.2 Web and settings/browser all passed (run 47519275186). Desktop recorded 192 DOM samples and 250 compositor frames, with no missing shell or blank frame. This is a qualified synthetic-renderer result, not physical display proof.

Retire the chat presentation carrier's global MutationObserver replacement without removing its proven chat/attachment controls. Source-level isolated comparison of the historical fence with 30 class-only batches: exact three-attribute filter suppressed all 30; expanded seven-attribute filter suppressed none; the native guide consumer predicate suppresses all 30 and retains aria-expanded/current-target aria-pressed. Each legacy trial used a fresh observer constructor. This establishes the historical filter regression, not the cause of whole-overlay dropouts on a physical Mac.

The native Settings root now contains only one model-table/edit path, one card transaction path, one persistent privacy flow, and no hidden secondary page titles. Remove dead sticky-navigation/savebar CSS and scope DVR palette variables to DVR-owned surfaces. Review the five sections against the recorded approved layout: strategy, unified model table and source picker, persistent data flow, OCR/device, advanced/diagnostics. Advanced provider-wide scope and text fallback remain distinct settings, not another vision-model editor. Actual approved mockup pixels are not available in this context; do not claim pixel-perfect comparison. The original maintainer photo was re-inspected.

Existing behavioral tests now exercise the direct native component instead of the retired IA transform for card transactions, guide replay and lazy reads; 31 component-semantics cases passed in a lightweight JS stub harness. Thirteen retired presentation modules are excluded from npm packaging, with a packed-artifact absence gate. Historical source/test controls remain in the development tree; this is package retirement, not physical source-file deletion. No formal version, release, tag or merge.

The maintainer's physical device remains offline. Do not infer a compositor root cause from a clean CI result. Final native Host verification must be pinned to the latest candidate SHA, not the earlier green baseline.

## Ordered causal investigation and UI completion — 2026-12-05

Maintainer's required order: causal isolation, Settings/chat separation, design review and remaining implementation, then full acceptance. Do not interpret green CI as direct-cause proof.

The diagnostic branch review/product-ux-causal/isolated-matrix pins baseline df9a81d8, DSH RC5 Host 9c2670d3, and comparative candidate 6e7d5dd7. A retains the baseline, B disables guide runtime, C independently disables routing/v2/benchmark/exact DOM reconciliations, D extracts the exact transformed baseline React component and registers it directly after disabling the same C reconcilers, E is the native Host control within A's instance, and F is the pinned composite candidate. All arms use disposable profiles and one macOS runner, matching palette, wheel input, and repeated trials; output distinguishes unqualified trials, DOM discontinuity, and compositor dropouts. Diagnostic run 47527899067 has started; no causal outcome yet. Physical trackpad/OS recording remains unqualified while the maintainer's devices are offline. F predates the subsequent visual and ownership corrections.

For supported async clients, the old chat locale proxy no longer wraps Settings in either the boot carrier or native presentation path. installSettingsOwner registers the settings scope, direct component, catalog, styles and guide lifecycle before installChatToolCards constructs attachment/gallery resources. The historical synchronous compatibility path and required chat controls remain. No global observer constructor replacement.

Reviewed actual macOS screenshots from run 47519275186 (d1f50bb), including Chinese light/dark home, model source picker, DSH edit/readback, local editor, OCR/device and all four guide screens. The privacy label was forced into three short lines by the adjacent override badge/reset control in a 559px pane; move these secondary controls below the nonwrapping primary label. Add informative source hover text, retain saved-policy data flow and prevent testing a stale saved local endpoint when the local draft differs. The prior long inline local connection form is now a native modal sharing the model picker visual language; closing stages edits without saving, and the General card remains the sole commit authority. Actual approved original artwork could not be recovered from conversation/library; review against recorded requirements, not invented pixel comparison. Advanced and diagnostics checked in source; updated actual visual capture still required. No new full acceptance launched from this pass; normal PR workflows may run automatically.

After these edits the existing 31 component cases passed in the lightweight JS stub harness and client syntax parsed. This is not physical or full Host acceptance.
