# Collection ActionBar accessibility with stock Slint

The collection ActionBar retains the original buttons, count and keyboard focus while it exits. At 150 ms of the pinned 200 ms Spectrum transition, the two buttons are entirely below the collection clip. Windows UI Automation can discover and invoke them in Chromium. Stock Slint 1.19.1 hides them from fresh provider queries. This remains open in [#220](https://github.com/recelilious/chrovelleaf/issues/220).

## Chromium provider result

Run the pinned S2 ListView and ActionBar fixture with the locked Playwright dependencies installed. `ACTIONBAR_REFERENCE_DIR` can name an existing installation. The headful Chromium path uses Windows UI Automation and can be run through the desktop guard.

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
  'reference/action-bar-lifecycle.mjs', '<output-directory>', '--uia'
)
```

Chromium 141.0.7390.37 ran at 700 × 540 CSS pixels, DPR 1 and en-US with `prefers-reduced-motion: no-preference` and `reduce`. Each run paused the real CSS transition at 150 ms. Copy was 7.31 CSS pixels below the host edge at its top and had no pointer hit. Copy, Clear selection and `1 selected` remained discoverable through UI Automation with the same runtime IDs, nonempty bounds and `IsOffscreen` true. Both buttons were enabled and keyboard-focusable, and Copy still had focus. Invoke through the handle acquired before exit delivered one Copy callback. Sending a trusted pointer click at the clipped center delivered none. After the animation finished, fresh queries found none of the three nodes, the held Invoke raised `ElementNotAvailableException`, and focus returned to Select one. The headless fixture separately checks the CDP `Accessibility.getFullAXTree` and Enter activation. [Pinned reference sources and full lifecycle](actions.md#pinned-browser-observations)

## Stock reproducer

The [minimal example](../examples/actions/examples/stock-clipping.rs) uses one stock Slint `Button` under a fixed `Flickable` and a host rectangle with `clip: true`. The same button moves from y = 12 to y = 70 within the 64-pixel viewport. Its dimensions and enabled state are constant, and it stays inside the window.

```powershell
$env:SLINT_BACKEND = 'winit-software'
cargo run --locked --manifest-path examples/actions/Cargo.toml --example stock-clipping
```

In a native provider client, obtain Target and its default action, then invoke Toggle clipping through the provider. A fresh lookup drops Target even though the same Slint item remains mounted. Invoke Toggle clipping again to restore its discoverability without recreating the item. The Windows UI Automation run invoked the original Target once before moving it and again while it was absent from fresh lookups. The original runtime ID and 104 × 32 pixel bounds returned when the clip was reversed. This probe uses the Slint standard widget and has no Chrovelleaf import, selection, animation or modal.

The archived ActionBar fixture exercises the full lifecycle. Build `examples/actions` against the extracted crate by using the named `@chrovelleaf` import. Run `chrovelleaf-actions --self-test` for directed paint, hit testing, keyboard focus, activation and reversal. Run `tools/check-action-bar-uia.ps1 -Fixture <executable> -OutputDirectory <directory> -ExpectStockClip` through the Windows desktop guard. On WSLg, use `/usr/bin/python3 -B tools/linux/action-bar-atspi.py <wayland|x11> <executable> <directory> --expect-stock-clip` through the Fedora launcher with `-Desktop` and the matching executable. The provider probes use the actual collection exit at 24× slowdown. They check fresh early and late exposure, issue a separate late request using the original early-exit handle, and check that no callback arrives from the stale handle after dismissal. The application callback counter distinguishes action delivery from a provider API returning success.

The Windows archive run sampled the still-exiting bar at 3653 ms wall time, about 152.2 ms of animation. Fresh UI Automation queries found the count and omitted the two buttons. The held Invoke still delivered a second Copy callback. After dismissal, the same Invoke raised `ElementNotEnabledException` and delivered no callback.

AT-SPI on WSLg Wayland and XWayland sampled at 3639 and 3660 ms wall time, about 151.6 and 152.5 ms of animation. Both fresh queries found the count and omitted the buttons. The held actions returned “The application no longer exists” at that sample and after dismissal, while fresh queries continued to find the running fixture. Neither request delivered a callback. Windows used a newly staged external build. Both Fedora runs reused the pinned PR #233 executables. The ActionBar, action group, action buttons, Pressable and collection fixture sources are identical across the two archive revisions. [Source, archive and probe results](../research/action-bar-stock-clipping-aa55b17.json)

## Backend boundary and remaining differences

At the pinned Slint revision, winit sets the AccessKit hidden flag directly from `ItemRc::is_visible()`. That check intersects all clipping ancestors, including the application host's own `clip: true` rectangle, and tests the original accessible item's bounds. Stock Slint exposes no semantic override for this flag. Its keyboard focus path already makes a separate exception for Flickable clipping. The stock button reproduces the provider rule independently of Chrovelleaf. [Winit provider](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/accesskit.rs#L776) · [Core clip and focus visibility](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/item_tree.rs#L462)

Keeping the button bounds inside the host would change the reported geometry. Moving the button out of the host's clip would change the item hierarchy and host clipping. Publishing a second accessible element would replace the original provider identity and require separate input and modal gating. A backend change can retain the original item at its measured geometry and keep paint and hit clipping intact.

[PR #247](https://github.com/recelilious/chrovelleaf/pull/247) measured the opt-in adapter with the same retained controls and their original actions on UIA and both WSLg AT-SPI clients. Its UIA `IsOffscreen` was false and its AT-SPI states included showing and visible. The direct Chromium UIA result exposes a remaining offscreen-state difference. [PR #282](https://github.com/recelilious/chrovelleaf/pull/282) separately verified that a modal excludes the retained actions on the extended runtime and that the stock build of that fixture exposes covered controls in the measured early overlap. Both held and fresh stock actions reached the covered control in that earlier Windows run. Provider actionability through clipping and modal isolation are distinct requirements. [Opt-in provider receipt](../research/extended-workspace-875d447.json) · [Modal overlap receipt](../research/modal-collection-action-4afdc7c.json)

The extended runtime's offscreen contract applies only to nodes tagged for retention during ActionBar exit. Fully clipped nodes stay discoverable with the original identity, actual bounds, focus eligibility and action. UI Automation reports `IsOffscreen`; AT-SPI keeps `visible` and clears `showing`. Reverse the exit to clear the state when a retained node re-enters the viewport. Dismissal invalidates the node and any held action. A modal scope still excludes background nodes and their held actions.
