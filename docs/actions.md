# Native actions and selection

The action family is imported from `@chrovelleaf`. It uses the S2 1.8.2 and Spectrum Tokens 15.9.1 archives in [the upstream lock](https://github.com/recelilious/chrovelleaf/blob/main/research/upstreams.json). React Aria and React Aria Components behavior below comes from 3.53.1 and 1.22.1 at `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`, as pinned by [the reference lock](https://github.com/recelilious/chrovelleaf/blob/main/reference/package-lock.json).

## Public controls

| Control and pinned S2 source | Native properties and events |
| --- | --- |
| `ActionButton` · `src/ActionButton.tsx` | `text`, host `icon`, `accessible-name`, `enabled`, `quiet`, `pending`, `pending-label`, `size: ActionSize` (XS/S/M/L/XL, M), `static-color`, `container-color`, `right-to-left`, `dark`, `coarse-input`, `font-family`, `reduced-motion` and `activated()`. An icon without text needs a name from the host. Pending uses Button's delay and progress treatment. |
| `ToggleButton` · `src/ToggleButton.tsx` | Action appearance plus `emphasized` and in-out `selected` (false). User activation changes `selected`, calls `toggled(bool)`, then calls `activated()`. A host change updates presentation without emitting either event. |
| `CloseButton` · `src/CloseButton.tsx` | `size: ControlSize` (S–XL, M), `enabled`, `accessible-name` (localizable “Dismiss”), shared theme and static-color inputs, and `activated()`. Its square bounds hold the existing Cross artwork at tier L/XL/XXL/XXXL. |
| `Link` · `src/Link.tsx` | `text`, `href`, `enabled`, `accessible-name`, `variant: LinkVariant` (primary or secondary, primary), `standalone`, `quiet`, shared theme, static-color inputs, `target`, and `navigate(href, target, modifiers)`. Inline text inherits a host-supplied font size and stays underlined. A quiet standalone link shows the underline on hover or keyboard focus. |
| `LinkButton` · `src/Button.tsx#LinkButton` | Button sizes, variants, fills and icon slot with Link's routing and keyboard contract. Defaults are M, primary and fill. This control uses the existing Button appearance. |
| `ActionButtonGroup` · `src/ActionButtonGroup.tsx` | `items: [ActionItem]` with unique nonempty string keys, text, icon, accessible name, disabled and pending. Orientation (horizontal), density (regular), size (M), justification, enabled and common ActionButton style options. Reports `activated(key)`. |
| `ToggleButtonGroup` · `src/ToggleButtonGroup.tsx` | Same item model and group styling plus emphasis, `selection-mode` (single), `disallow-empty-selection` and `selection-changed(key, selected)`. Single selection writes `selected-key` before notifying. In multiple mode the host supplies `selected-keys: [string]` and applies the reported keyed change. Selection identity survives item reorder and removal. |
| `SegmentedControl` · `src/SegmentedControl.tsx#SegmentedControl` | Horizontal M geometry, keyed `items`, `selected-key`, `selection-changed(key)`, enabled and justification. When the first nonempty model arrives with no selected key, registers its first item and emits the same change event once, including when that item is disabled. An explicit initial key suppresses registration. Every committed enabled activation reports its key, including a repeated commit on the selected item. The marker follows the measured item bounds, including when minimum-width children overflow the tray at inline end. |
| `SegmentedControlItem` · `src/SegmentedControl.tsx#SegmentedControlItem` | Named radio-style segment part, with standalone `text`, `icon`, `accessible-name`, `enabled`, `selected`, and `activated()`. In the model-based group, the host describes each part in the keyed model and the group owns selection and indicator placement. A composition of standalone parts binds each item to host selection inside a named radio group. The host supplies the orientation and any arrow navigation. |
| `ButtonGroup` · `src/ButtonGroup.tsx` | `items: [ButtonGroupItem]` for Button and LinkButton presentations, `size: ControlSize`, orientation, alignment (start), enabled and theme. A horizontal group switches to a vertical layout when the natural row exceeds the available width. Button rows emit `activated(key)` and link rows emit `navigate(href, target, modifiers)`. Standard Tab traversal visits each enabled child. |
| `ActionBar` · `src/ActionBar.tsx` | `selected-count`, `all-selected`, localizable `count-text` and clear label, emphasis and keyed action model. Escape inside the bar or a press on Close emits `clear-selection()`. `shown` reports whether there is a selection. For collection placement, opt in with `collection-hosted` and use `presented`, `displayed-count-text` and `collection-bottom-inset` for the retained presentation. The host handles `restore-focus()` after dismissal. |

The model-based groups let the Slint library own keyboard focus, disabled skips, accessible children and layout when rows change. Bulk selection owners also provide localized count text and choose the ActionBar's placement in their scroll container. Form submission, rich React slots, browser context menus and browser tab/window management belong to their respective host. The native routing callback supplies modifier flags and leaves all destination policy to the embedding application.

## Action system palette contract

[Palette rules and verified profiles](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-system-palette.md) cover forced colors, missing roles, pending indicators and moving segment markers. Hosts can provide a shared palette through `ChrovelleafTheme`. The groups supply their own `segment-in-group` and `system-segment-tray` bindings. Leave both at their defaults for standalone items.

By default `CloseButton.system-canvas-present` follows the availability of the theme's Canvas color. If a custom container falls back to an ordinary surface while forced colors are active, bind this input to false so the resting cross also uses ordinary paint. The built-in ActionBar sets it automatically.

The [action palette task](https://github.com/recelilious/chrovelleaf/issues/384) compares each layer with [S2 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src). Use the effective `ChrovelleafTheme` colors. Keep the existing public inputs, geometry and callback order.

| Source and state | Expected forced-color paint |
| --- | --- |
| `ActionButton.tsx` and `ToggleButton.tsx`, unselected | ButtonText over ButtonFace, including quiet and static colors. The icon follows the text. Check the Highlight keyboard outline separately. |
| Selected toggle | HighlightText over Highlight. Emphasis keeps this pair. A disabled toggle uses GrayText over ButtonFace even when selected. |
| `ActionButtonGroup.tsx` and `ToggleButtonGroup.tsx` | Apply the same rules to each child. Check compact shared edges, disabled skips, roving focus and single and multiple selection. |
| `SegmentedControl.tsx` | Unselected items use ButtonText or disabled GrayText. A selected item uses HighlightText on a Highlight marker. A **disabled selected** item keeps HighlightText and uses GrayText for both the marker fill and border. |
| `CloseButton.tsx` | Check the Cross against ButtonText or GrayText, the focus outline against Highlight and the hover background independently. |
| `ActionBar.tsx` | The 1 px outline uses ButtonBorder even on an emphasized bar. Check the surface, count, close affordance and grouped actions during entrance and exit. |

The disabled distinction was observed in Chromium 141 at DPR 2 with the locked `reference/actions-fixture.jsx` in both schemes. Initially the disabled first segment is selected. Selecting **Few** moves the marker and changes the disabled label to GrayText. In the same window the selected disabled toggle keeps GrayText throughout. Check rendered pixels alongside computed styles. Chromium aliases some roles, so supply distinct colors in the native tests.

Test removal of each required color while focused, pressed and pending. Preserve readable ordinary or static paint when the foreground and its backing cannot form a complete pair. Keep the [pending arc fallback](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-pending-arc.md#incomplete-forced-color-palettes) visible. Restoring a palette must preserve the delay, rotation, selection, focus and marker position without firing an action. Include light and dark, both input densities, RTL, reduced motion and a mid-slide reversal. Compare Link and LinkButton as unchanged controls.

## Link system palette contract

The pinned `src/Link.tsx` specifies LinkText for the foreground and Highlight for the focus outline in forced colors. Compare both the computed styles and painted text, underline and outline with Chromium. Check inline and standalone links, both variants, static colors and both color schemes. Inline links keep their underline. A quiet standalone link reveals it on hover or visible keyboard focus.

Separate a live mode switch from a page that starts in forced colors. In Chromium 141, changing an existing inline link from ordinary to forced colors starts a 150 ms CSS color transition. With the transition paused at 149 ms, the action-only `span` still reports CanvasText while the `a` with an href reports LinkText. At 150 ms both report LinkText. This boundary held for both variants in light and dark with reduced motion requested. Pair controls with the same text and styling, sample both sides of the boundary, and check the settled pixels independently.

Use the effective `ChrovelleafTheme` roles. Distinguish LinkText and Highlight with an injected palette. Check the native disabled extension separately from the public S2 states. When forced colors are inactive or a required role is transparent, preserve readable ordinary or static paint. Verify missing roles separately and restore the palette with the link focused and while pressed. Keep the focus owner, geometry, modifier keys, accessible name and navigation count unchanged. A palette update must never invoke navigation.

The [Link comparison task](https://github.com/recelilious/chrovelleaf/issues/370) includes both directions, fine and coarse input, href and action-only links and an ordinary-mode regression. Use LinkButton as a separate Button-style control. Report host-injected colors separately from browser emulation and live system preferences.

### Paired Link cases

The pinned [Link source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Link.tsx) declares an underline by default. The [paired Chromium 141 replay](https://github.com/recelilious/chrovelleaf/issues/378) distinguishes the two standalone elements. The native Link follows the same decoration rules based on its presentation, href, hover and visible keyboard focus.

| Presentation | Anchor with an href | Action-only span |
| --- | --- | --- |
| Inline | Underlined | Underlined |
| Standalone, non-quiet | Underlined at rest, on hover, while pressed and on keyboard focus | Plain at rest, on hover, while pressed and on keyboard focus |
| Standalone, quiet | Underline on hover or visible keyboard focus | Underline on hover or visible keyboard focus |

In Chromium, a held mouse press carries the quiet standalone hover treatment. A held touch without visible keyboard focus keeps the quiet standalone text plain. Keep the label, callback, scheme, variant and static color identical within each pair. Compare decoration pixels separately from text and focus ring in ordinary and forced colors. Reverse the color transition at its midpoint and measure the new duration before sampling again. A palette update preserves focus and emits no action. Releasing a held activation delivers the original modifiers exactly once.

### Link pointer routing

An enabled `Link` or `LinkButton` commits a primary mouse click on release inside after a press inside. With a nonempty `href`, it calls `navigate(href, target, modifiers)` once, then `activated()`. The callback receives the configured target (empty when omitted) and the modifier flags at release. An empty `href` leaves only `activated()`. Inline and standalone Link use the same sequence. A release outside, middle or secondary click, or input on a disabled control emits neither callback.

The application uses the route arguments to choose where and how to open the destination. It owns navigation history and any middle-button or context-menu policy. Use the route callback as the navigation entry point when also handling `activated()` for local UI state. The pinned Chromium comparison reports Spectrum's press separately from React Aria's router and the browser's own navigation. [Pointer routing comparison and reproduction](https://github.com/recelilious/chrovelleaf/blob/main/docs/link-pointer-route.md#results)

## Input and platform contract

- A primary pointer or touch release inside the armed control commits. Release outside, cancellation, loss of focus and disabled transitions disarm. Enter and Space arm buttons once and commit on release. Links accept Enter only and route once per committed press. A modified Enter still fires the reference link press, but does not change the original browser location in the Control case. The native callback carries the modifiers so the host can choose a disposition. Accessibility default actions use the same commit route.
- Arrow movement follows the group axis, reverses horizontally in RTL, skips disabled rows and stops at either end. Movement changes focus only. With no eligible remembered child, Tab enters on the first eligible model item, and Shift+Tab enters on the last. This order applies to RTL and to preselected controls. Tab exits the group, and reentry restores the remembered child when eligible. If a host update disables or removes the actively focused item, the first eligible fallback takes focus and handles the next arrow. [Pinned toolbar sources and paired replay](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-group-tab-entry.md#results)
- `react-aria/src/button/useToggleButtonGroup.ts` exposes single groups as radios in a radiogroup. Native single ToggleButtonGroup exposes a named radio-group parent with checked radio children and a query for the selected member. The active parent follows the selection mode and its orientation. Multiple mode exposes checkable buttons in a named Groupbox. SegmentedControl exposes its horizontal radio-group role and returns its selected radio through the parent. [Toggle group provider contract](https://github.com/recelilious/chrovelleaf/blob/main/docs/toggle-group-selection-parent.md) · [Segment provider contract](https://github.com/recelilious/chrovelleaf/blob/main/docs/segment-parent-selection.md) Slint 1.19.1 has no link role. The native link exposes an operable, named Button fallback while retaining link input and routing. A visible text or artwork child is excluded from the accessibility tree when the parent already provides its name. A downstream radio group composed of standalone segment items also returns its checked member on the stock providers. [Stand-alone segment provider contract](https://github.com/recelilious/chrovelleaf/blob/main/docs/standalone-segment-selection.md)
- Single selection and disallow-empty behavior follow `react-stately/src/toggle/useToggleGroupState.ts` and the first registered item behavior follows `DefaultSelectionTracker` in `src/SegmentedControl.tsx`. Programmatic selection is silent. ToggleButtonGroup suppresses an unchanged selection proposal. SegmentedControl reports repeat commits without changing the selected key. [Segment commit behavior and provider checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/segment-selection-commit.md) ActionBar leaves focus on its trigger when it appears and delegates restoration on close.
- The fine-input action sizes are 20/24/32/40/48 logical px with radii 6/7/8/9/10 px. ButtonGroup uses an 8 px gap at S and 12 px at M–XL. ActionButtonGroup uses a 2 px compact gap and a 4 px regular gap at XS/S or 8 px at M–XL. Segments have a 4 px gap. Standard focus rings have a 2 px stroke and 2 px offset. Button press scale follows `src/pressScale.ts` and the default S2 transition from `style/spectrum-theme.ts`. The segment marker mounts in place and moves from its current position and width over 200 ms with the S2 ease-out, including on interruption or reversal. Enabling reduced motion completes any active movement immediately. [Segment geometry and motion checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/segment-indicator-geometry.md)

### Collection-hosted ActionBar

S2 `src/ActionBar.tsx` (`ActionBar` and `useActionBarContainer`), `src/ListView.tsx` (the scroll area and `renderActionBar`), and `dist/private/ActionBar.css` supply the placement, retention and motion. React Aria `packages/react-aria/src/utils/animation.ts` retains a closing scope until its CSS transition finishes and cancels dismissal on reentry. Its `packages/react-aria/src/focus/FocusScope.tsx` remembers the previously focused node and restores only when focus needs repair after unmount. It looks for a connected origin in the scope tree before trying an enclosing scope.

The host overlays the collection bar at the bottom of a clipping viewport, with 8 logical px on the inline sides, room for any overlapping scrollbar, and a maximum width of 960. Align the bar’s untransformed bottom with the viewport bottom. In both standalone and collection placement the contents rest 8 px above that edge, with the outer layout box staying at its host position. The standalone bar appears and disappears immediately. With `collection-hosted: true`, the contents travel between one bar height below the host edge and the resting position. Entry and exit use 200 ms and the S2 cubic Bézier `(0.45, 0, 0.4, 1)`. A reversal starts at the sampled position and shortens the time by the CSS reversing factor. The bar maintains full opacity. Bind the ListView’s `content-bottom-inset` to `collection-bottom-inset` to reserve the measured bar height plus 16 px in the scroll content and the keyboard reveal area. The viewport height stays fixed. The inset is zero once the exit completes.

First selection leaves keyboard focus where it was. Positive selection changes and select-all update `displayed-count-text` without restarting motion or emitting events. Clear sets `shown` false and retains the last displayed string, controls and scroll inset until exit ends. By default the bar remains enabled while `presented` is true. Only the exposed portion receives pointer hits. A child that still holds keyboard focus can activate after its pointer hit region slides below the clip. Action items stay host-controlled throughout. Reselection sets the label immediately, reverses any running exit in place and cancels focus restoration. When the exit finishes with focus still inside the bar, `restore-focus()` lets the host focus the original trigger if it survives or choose a collection fallback. A move to another control during exit leaves focus there. Each distinct Escape or Clear button activation requests clearing while the bar is presented and enabled. Key repeat does not emit another request.

To follow the browser's keyboard sequence when the trigger is gone, the collection example focuses a neutral `FocusScope` after the viewport. The next Tab advances to the following control, Shift+Tab enters the collection, and ArrowDown leaves the collection alone. The scope takes focus programmatically and is skipped during ordinary traversal. The host still chooses its fallback in `restore-focus()`. [Keyboard and provider replay](https://github.com/recelilious/chrovelleaf/blob/74f37814903c28db148a48f4f9492ff51a10c6ce/docs/action-bar-restoration-anchor.md)

ActionBar’s `reduced-motion` defaults to false, matching the pinned collection transition under both browser media preferences. A host can set it to true or bind it to its own motion policy, including `provider.settings.reduced-motion`. An explicit opt-out makes visibility, inset and dismissal focus update immediately and keeps the same 8 px resting placement. The contained buttons use the same explicit motion input.

The native control keeps its buttons in a fixed, noninteractive Flickable that clips their paint and pointer hit regions at the host edge. Slint 1.19.1 keeps the actual focused item when a Flickable clips it. This lets the focused action handle its ordinary keyboard events until dismissal. The host still clips the moving surface and shadow to its viewport. [Slint item visibility](https://github.com/slint-ui/slint/blob/v1.19.1/internal/core/item_tree.rs)

#### ActionBar behind a modal

In the [overlay host example](overlays.md), place the ActionBar inside `OverlayFocusBackground` and bind it to that window's `OverlayFocusHost`. For a bar inside a modal covered by a nested modal, use the parent layer's `interactive` output as its eligibility signal.

```slint
selection-actions := ActionBar {
    enabled: self.presented && focus-host.background-enabled;
    selected-count: root.selected-count;
    items: [{ key: "copy", text: "Copy" }];
    activated(key) => { root.run-selection-command(key); }
    clear-selection => { root.clear-selection(); }
}
```

While disabled, the bar's commands and Clear button use their disabled states, and Escape in the bar cannot emit `clear-selection()`. The binding covers pointer, keyboard and provider requests during the entire retained exit. Selection, count, layout and transition timing follow their own inputs. When the host enables a still-presented bar again, its eligible actions can resume immediately. A separate window supplies its own eligibility. Direct calls to the host's command functions or callbacks remain under host control.

The pinned Spectrum 2 ActionBar retains its exit while React Aria's open modal uses `ariaHideOutside` with `shouldUseInert: true`. In stock Slint, covered ActionBar nodes can remain discoverable as disabled or readable content, and a provider can retain an action handle. The binding guards widget activation locally. Full window-tree isolation is available with the extended workspace. [Pinned ActionBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [Pinned React Aria modal overlay](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/overlays/useModalOverlay.ts) · [Provider isolation](https://github.com/recelilious/chrovelleaf/blob/main/docs/modal-provider-isolation.md)

## Pinned browser observations

Run `node reference/actions.mjs` after installing the locked reference dependencies. The capture exercises all eleven controls in headless Chromium 141.0.7390.37 on Windows, at 1000×680 CSS px, DPR 2, sRGB, Arial override, English with a separate Arabic RTL check, fine pointer and light/dark settings. Its JSON records CSS geometry, colors, DOM roles and event boundaries. The capture uses an isolated browser page and does not send system input.

The observed Space and Enter button events were press-start on down, press-end on up, then activation. For a toggle, state change occurred between press-end and activation. Space generated no link events. Enter emitted link press on release and navigated; Control+Enter emitted press without moving the original location. In both themes the disabled first segment registered as the initial selection. ArrowRight skipped the disabled toolbar item, a second ArrowRight stayed on the last item, and Shift+Tab restored that last item. Arabic ArrowLeft from the first item also reached the last. ButtonGroup moved from a horizontal placement at 240 px to a vertical placement at 120 px. Escape cleared ActionBar and restored focus to the opening trigger.

Run `node reference/action-bar-lifecycle.mjs <artifact-directory>` with the locked npm dependencies. `ACTIONBAR_REFERENCE_DIR` can point at their existing installation. This separate Chromium 141.0.7390.37 trace uses 700×540 CSS px, DPR 1, light English, Arial, a 384 px-wide host and a 220 px-high ListView with 16 items. The 56 px bar retained 72 px of scroll padding, the final label and both accessible buttons through exit. At 90 ms into exit the bar’s bottom was 24.84 px below the viewport edge, its Copy button took both Enter and a real pointer hit, and Tab moved focus within the retained scope. Activating Clear or pressing Escape again during exit emitted a fresh empty selection change. A repeated keydown did not emit one. At 150 ms, Copy was entirely below the clip, and Chromium still exposed Copy, Clear selection and the retained label in its accessibility tree. Reselecting at 90 ms reused the element and focus, updated its label and reversed over 102.62 ms. A second dismissal restored the trigger. Moving focus outside during exit preserved that focus. Removing the original trigger in the top-level browser example left focus on the document body after exit. Chromium reported the same transition even with `prefers-reduced-motion: reduce`.

The standalone browser replay uses a 384 × 220 CSS px clipping host with bottom-aligned normal flow. The 384 × 56 bar sits 8 px above the host edge and has no entrance transition. With the same host dimensions the collection replay retains Copy focus at about 133 ms into an unpaused 200 ms exit under both media preferences. Its center misses pointer hit-testing at that sample and Enter still activates Copy before dismissal restores the origin.

Each native platform needs its own evidence before a comparison claim. See [the platform record](https://github.com/recelilious/chrovelleaf/blob/main/research/actions-platforms.json).

The pending ActionButton arc uses its line height for the diameter and retains a 2 px stroke across densities. A complete host ButtonText and Canvas pair supplies its forced-color outline, foreground and track. If either role is unavailable, the progress arc uses the ordinary light, dark or static palette. [Pending arc comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-pending-arc.md)

## External example and verification

`cargo run --locked --manifest-path examples/actions/Cargo.toml` opens the action example. The program prints keyed activations, selection events and route requests. The distribution runner audits the file inventory and compiles the example against the extracted crate. Pass `--self-test` to the example through the runner to exercise both schemes offscreen. The crate carries the generated styles and the existing Spectrum license files. The browser and native verification fixtures stay in the repository.

The [collection fixture](https://github.com/recelilious/chrovelleaf/blob/main/examples/actions/ui/collection-lifecycle.slint) composes the public ListView and ActionBar. Its `--collection-lifecycle <directory>` mode opens a native window and dispatches events to that window. It captures entry, open labels, exit, reversal and dismissal, checks the rendered label and clipping, and exercises focus, keyboard and pointer activation while the bar moves. `--self-test` also runs the lifecycle assertions offscreen. Use `tools/with-desktop.ps1` for the Windows window run. On WSLg, build before taking the desktop lock and invoke `python3 -B tools/linux/capture-actions.py <wayland|x11> <directory> <executable> --collection-lifecycle` through the Fedora launcher with `-Desktop`. The [platform record](https://github.com/recelilious/chrovelleaf/blob/main/research/actions-platforms.json) includes the collection runs.

Use `--collection-offscreen <directory>` to save the same 16 samples without a desktop. During this sequence, Slint and the dismissal check share a clock that advances only between scripted steps. Entry is sampled at 80 ms, exit at 78 ms and keyboard activation at 133 ms into a second dismissal. To reproduce [the slow-host regression](https://github.com/recelilious/chrovelleaf/issues/375), compare the frame hashes before and after inserting a 250 ms sleep immediately after the `entry-start` capture in a disposable copy of the fixture. All 16 files should match on the same host. Use the native window mode to measure elapsed time on a real display.

Build the actions fixture with `--features native-preferences` to exercise the system preference bridge. On Windows, run `tools/check-action-bar-system-motion.ps1 -Fixture <executable> -OutputDirectory <directory>` through the desktop wrapper. It reads the original Animation effects setting, temporarily disables it for the session, and restores it after the run. The WSLg counterpart runs `uv run --no-project --with dbus-next==0.2.3 python3 -B tools/linux/preferences-portal.py <executable> --action-bar <wayland|x11> --output <directory>` through the Fedora desktop launcher with `-Desktop`. The fixture receives reduced motion through the Settings portal on a disposable session bus. Each run checks the full-speed default exit and the separate explicit opt-out in the same Provider.

Run the browser reference and regenerate or check the styles from the two locked archives. `ACTIONS_REFERENCE_DIR` can point at an existing locked dependency installation. The generator verifies both archive SHA-512 digests and reads S2 control sources, compiled CSS and Spectrum Tokens aliases.

```powershell
$projectRoot = 'E:/Dev/chrovelleaf'
$env:ACTIONS_REFERENCE_DIR = "$projectRoot/reference"
$env:ACTIONS_OUTPUT_DIR = "$projectRoot/.project-local/actions/browser"
node reference/actions.mjs
node tools/generate-action-styles.mjs --check "$projectRoot/.project-local"
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture actions --run -- --self-test
```

The native fixture dispatches actions to its own Slint window. It exercises keyboard repeats, pointer release outside, pending and disabled activation, both link presentations, grouped focus with RTL, vertical orientation, reorder and removal, multiple selection, segment registration and selection, ButtonGroup reflow, and ActionBar dismissal and focus restoration. The comparison samples flat fills, one focus ring and control foregrounds across light and dark schemes. The comparison allows a maximum error of three byte values per channel. Cross foreground checks use the packaged Cross art and verify an opaque foreground pixel in each expected glyph region.

All 132 probes passed on December 2, 2026 at the focus-fix implementation commit `58f8bcd`. Each backend contributed 44 probes across its two schemes, with a maximum observed channel delta of 1. The same native runs confirmed that the next arrow works immediately after disabling or removing the focused row, and that refreshing a group preserves focus elsewhere.

```powershell
$projectRoot = 'E:/Dev/chrovelleaf'
$env:CARGO_TARGET_DIR = "$projectRoot/.project-local/cargo-target"
$artifacts = "$projectRoot/.project-local/actions"
cargo build --locked --manifest-path examples/actions/Cargo.toml
& "$projectRoot/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
  '-NoProfile','-File','tools/check-actions-windows.ps1',
  '-Fixture',"$env:CARGO_TARGET_DIR/debug/chrovelleaf-actions.exe",
  '-OutputDirectory',"$artifacts/windows"
)
```

Use the Windows Fedora launcher to build separately for Wayland and X11 with two Cargo jobs. Take the desktop lock only for capture. The capture script saves the successful endpoint connection, verifies the Wayland toplevel framebuffer or mapped XWayland window, and checks the Slint software renderer and action assertions.

```powershell
$launcher = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
$worktree = (Get-Location).Path
& $launcher -Worktree $worktree -Command 'set -e; export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; for protocol in wayland x11; do cargo build --locked -j2 --manifest-path examples/actions/Cargo.toml --no-default-features --features "$protocol"; ln -f "$CARGO_TARGET_DIR/debug/chrovelleaf-actions" "$CARGO_TARGET_DIR/debug/actions-$protocol"; done'
& $launcher -Worktree $worktree -Desktop -Command 'set -e; export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; actions_artifacts=/mnt/e/Dev/chrovelleaf/.project-local/actions; for protocol in wayland x11; do python3 -B tools/linux/capture-actions.py "$protocol" "$actions_artifacts/$protocol" "$CARGO_TARGET_DIR/debug/actions-$protocol"; done'
```

```powershell
node tools/compare-actions.mjs "$artifacts/browser/browser.json" "$artifacts/windows" "$artifacts/wayland" "$artifacts/x11"
```

### Windows

Windows 11 build 26200 ran both schemes in the Slint 1.19.1 winit software renderer, with a 710×395 logical client and DPR 2. The Windows UI Automation probe observed one Tools group, one View group, a radio item, four named Dismiss buttons, two enabled Route buttons and one disabled Route button. Both Pin controls exposed TogglePattern. Invoking the inline Route through InvokePattern issued the expected host route. Run `tools/check-actions-uia.ps1` via the same desktop wrapper with the fixture and output-directory arguments to reproduce.

### WSLg

Fedora 44 on WSL2 kernel 6.6.114.1 and WSLg 1.0.73 ran the real Slint 1.19.1 winit software client on each projected socket. Wayland configured an xdg toplevel and committed a shared-memory buffer through `/run/user/1000/wayland-0`. XWayland exposed a mapped window owned by the fixture PID through `/tmp/.X11-unix/X0`. Both used the same 710×395 logical viewport, DPR 2, Arial, and light and dark probes as Windows.

In the baseline run, the isolated AT-SPI probe passed seven name, role, count and enabled-state assertions on each protocol. The adapter exposed the Tools and View groups as panels, the disabled initial Off segment as a checked radio, and both Pin controls as toggle buttons. The selected Pin reported the pressed state. Link and LinkButton used the button fallback and the disabled Route node lacked the enabled state. The focus-fix follow-up covered native interaction and pixels. To reproduce the tree probe, run `/usr/bin/python3 -B tools/linux/atspi.py "$protocol" tools/linux/atspi/actions.json -- "$executable" --accessibility` through the launcher with `-Desktop` and the matching protocol binary.

### Collection exit accessibility

The archived stock `--collection-accessibility` fixture opens the bar immediately for provider discovery, then uses the real collection exit at a 24× slowdown so external clients can query it at known phases. UI Automation on Windows and AT-SPI on WSLg Wayland and XWayland all found the retained `1 selected` label and the enabled Copy button just after Clear. Invoking Copy via each provider delivered one callback while the bar was still exiting. At the 151–153 ms sample, all three providers omitted the fully clipped buttons and still exposed the count label. Playwright’s `locator.ariaSnapshot()` for Chromium still included both buttons at the equivalent 150 ms clip. The directed keyboard probe separately verified that the native button can keep its actual focus through clipping. This discovery difference remains in stock Slint 1.19.1. [Stock clipping and direct Chromium UI Automation comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-bar-stock-clipping.md)

The extended source kit retains clipped exiting nodes with their original provider identity and actions. Windows UI Automation uses a separate offscreen state. AT-SPI keeps the nodes visible and clears their showing state while fully clipped. [Extended runtime and native reproduction](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-bar-offscreen.md) The Windows reader replay checked muted NVDA synthesis and the held Copy action through exit, reversal and removal. [Windows NVDA comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-bar-nvda.md)

Once the bar reported closed, fresh provider queries found no action buttons, count label or Actions group. A cached UI Automation Invoke call raised `ElementNotEnabledException`. Both AT-SPI clients reported “The application no longer exists” for the cached action while fresh queries still found the fixture window. Each callback count stayed at one.

Run `tools/check-action-bar-uia.ps1 -Fixture <executable> -OutputDirectory <directory>` through the Windows desktop wrapper. On WSLg, use `/usr/bin/python3 -B tools/linux/action-bar-atspi.py <wayland|x11> <executable> <directory>` through the Fedora launcher with `-Desktop` and the matching protocol build. The [platform record](https://github.com/recelilious/chrovelleaf/blob/main/research/actions-platforms.json) captures the archived source and each provider result.

## Known differences

- In pinned Chromium on Windows, a middle click on an enabled anchor opens a separate browsing target without a Spectrum press or React Aria route callback. Native Link and LinkButton emit neither `navigate()` nor `activated()` on a middle click. The application supplies any middle-button behavior. [Pointer routing evidence](https://github.com/recelilious/chrovelleaf/blob/main/docs/link-pointer-route.md#results)
- Locally matched states use Arial where available. Glyph antialiasing, fractional label positions, ActionBar's layered web shadow, forced colors, coarse input and interrupted segment motion have no parity claim from these probes.
- ActionBar embedding owns viewport placement and focus references. The browser-only live announcement and automatic DOM focus history have no matching portable implementation. The host can explicitly skip the slide and select a focus fallback when a trigger has been removed.
- Stock multiple ToggleButtonGroup uses the Groupbox fallback for the browser toolbar. The runnable example uses keyed item models and image slots. Arbitrary rich React children, nested toolbars and independent avatar and badge slots have no native equivalent here.
- macOS, physical Linux, screen-reader speech and physical input timing remain untested. The native fixture directs input to the test window through Slint.
