# Client UI lifecycle and onboarding notes

These implementation notes are kept outside the self-contained browser module to preserve the project's 256 KiB review limit. The source comments still point to each section. No runtime behavior was extracted or changed.

## Walkthrough spotlight geometry

    // ── walkthrough spotlight: highlight the real UI targets ────────────────
    // The walkthrough overlays are plain DOM: a dimmed backdrop with a "hole"
    // over the current target (classic box-shadow spotlight), a pulsing ring
    // around it, and the prompt card anchored beside the target with an arrow
    // pointing at it. Everything is pointer-events:none except the prompt, so
    // the real controls stay clickable the whole time.
    //
    // DSH web hashes its CSS-module class names (unstable across builds), so
    // the targets are addressed through the stable surface instead: slot
    // wrappers (data-slot), data-composer-card and aria-haspopup/aria-label
    // attributes. Each step keeps a fallback chain, and when nothing matches
    // the prompt degrades to a corner card with a directional arrow.

## Onboarding step controls

      // Every step that is not the last one gets a Next button, so the two
      // floating prompts stay symmetric. Step 1's Next advances the stored
      // step; step 2's Next performs the current phase's action for the
      // user — opening the settings panel, then entering the Vision Router
      // section — so the walkthrough can be driven entirely from the prompt
      // without touching the real controls.

## Provider-model draft rows

        // Rows persist as { provider, model } objects while editing — an
        // incomplete row (provider picked, model pending) stays visible
        // instead of collapsing, which is what made the provider dropdown
        // feel unselectable before. Like the vision backend chain above, an
        // empty configuration still renders one blank row ready to fill.

## Two-select routing row

        // Same two-select row shape as the vision backend chain above: a
        // provider dropdown (providers that have excluded models) and a model
        // dropdown (that provider's excluded models). A row the user already
        // selected elsewhere stays disabled in the other rows. Option sets
        // come from the memoized top-level hooks (this function is plain
        // render code and must stay hook-free).

## Catalog render-phase bootstrap

      // Render-phase kick: whenever the body is open and the catalog was never
      // fetched (including after a remount that reset the state), start the
      // fetch. React supports setState during render for the same component,
      // and the status flips to 'loading' so this cannot loop. The same kick
      // runs the cheap test-connection probe once so the Host-owned official
      // provider availability notice can render without a button click.

## Onboarding replay

                    // Re-viewing the guide replays it from the beginning:
                    // leave the settings modal first (its panel closes on
                    // Escape), show the overview (steps 1-3), and then walk
                    // through step 1 on the chat page — starting in place
                    // would skip the session/text-model step entirely.

## Lifecycle note 1

```js
      // Browser page authority is the security boundary. DSH 0.1.7 can report
      // Connection.isLoopback=false even for a real 127.0.0.1 page, so letting
      // that hint win would incorrectly force the local Settings page onto the
      // trusted-host RPC path. Conversely, a non-loopback browser URL must not
      // become local merely because a stale Connection says true.
```

## Lifecycle note 2

```js
        // Manual recovery is executable only when an exact target was
        // confirmed by npm metadata or GitHub Releases. If every version source
        // is unavailable, show a non-executable <version> template instead of
        // falling back to @latest / plain update, both of which pnpm 11 may
        // silently withhold while still reporting success.
```

## Lifecycle note 3

```js
      // Re-render on language switches: t() re-reads the active dictionary.
      // The locale face's subscribe/getSnapshot are prototype methods using
      // `this` exactly like the settings binder — bind them before handing
      // them to useSyncExternalStore, or the card crashes with "Cannot read
      // properties of undefined" and gets abdicated.
```

## Lifecycle note 4

```js
        // Silent refresh (after saving/resetting the extraVisionModels
        // override) keeps the current capabilities on screen while the new
        // snapshot is fetched — a visible loading state here blanks the
        // dropdown and the hidden-models panel, which reads as a full page
        // refresh and churns the scroll.
```

## Lifecycle note 5

```js
      // DSH 0.1.7's local compatibility transport is ConfigEditor-backed.
      // ConfigEditor reloads the plugin after a successful edit, so serial POSTs
      // from one Save can cross generations and strand the second mutation.
      // Its private scope seam commits the entire UI plan in one atomic edit.
```

## Lifecycle note 6

```js
    // Skip re-renders when the app re-renders the settings panel for unrelated
    // reasons (tab switches, other cards' stores): the card's props come from
    // a stable inject object, so a shallow memo keeps the heavy field/select
    // DOM untouched until its own state or the settings scope changes.
```

## Lifecycle note 7

```js
      // The binder's getSnapshot/subscribe are prototype methods using `this`:
      // passing them bare to useSyncExternalStore detaches the receiver and
      // crashes with "Cannot read properties of undefined (reading 'store')".
      // Bind them so a crash can never abdicate the card again.
```

## Lifecycle note 8

```js
      // Hooks must live at the component top level — the editor below is a
      // conditionally rendered plain function, so it must NOT call hooks
      // (a changing hook count across renders crashes React and takes the
      // whole settings card down). Derive the editor's option sets here.
```

## Lifecycle note 9

```js
    // Durable onboarding suppression survives DSH Desktop's random Web port
    // (#78). Only the disposition is durable; the active walkthrough step is
    // deliberately session-only so a half-finished guide never resumes from a
    // stale settings snapshot on the next launch.
```

## Lifecycle note 10

```js
      // The model catalog can carry hundreds of models per provider (e.g.
      // openrouter), so the option vnode lists are built once per catalog /
      // selection instead of on every render, and the per-provider model
      // lists are cached by the models-array identity.
```
