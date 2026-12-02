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
| `SegmentedControl` · `src/SegmentedControl.tsx#SegmentedControl` | Horizontal M geometry, keyed `items`, `selected-key`, `selection-changed(key)`, enabled and justification. When the first nonempty model arrives with no selected key, registers its first item and emits the same change event once, including when that item is disabled. An explicit initial key suppresses registration. Activated selected items retain selection. The indicator follows measured horizontal bounds. |
| `SegmentedControlItem` · `src/SegmentedControl.tsx#SegmentedControlItem` | Named radio-style segment part, with standalone `text`, `icon`, `accessible-name`, `enabled`, `selected`, and `activated()`. In a group, the host describes each part in the keyed model and the group owns selection and indicator placement. |
| `ButtonGroup` · `src/ButtonGroup.tsx` | `items: [ButtonGroupItem]` for Button and LinkButton presentations, `size: ControlSize`, orientation, alignment (start), enabled and theme. A horizontal group switches to a vertical layout when the natural row exceeds the available width. Button rows emit `activated(key)` and link rows emit `navigate(href, target, modifiers)`. Standard Tab traversal visits each enabled child. |
| `ActionBar` · `src/ActionBar.tsx` | `selected-count` (zero hides), `all-selected`, localizable `count-text` and clear label, emphasis and keyed action model. Escape inside the bar or a press on Close emits `clear-selection()`. The host owns selection and receives `restore-focus()` after hiding a bar that held focus so it can focus a surviving trigger or collection fallback. |

The model-based groups let the Slint library own keyboard focus, disabled skips, accessible children and layout when rows change. Bulk selection owners also provide localized count text and choose the ActionBar's placement in their scroll container. Form submission, rich React slots, browser context menus and browser tab/window management belong to their respective host. The native routing callback supplies modifier flags and leaves all destination policy to the embedding application.

## Input and platform contract

- A primary pointer or touch release inside the armed control commits. Release outside, cancellation, loss of focus and disabled transitions disarm. Enter and Space arm buttons once and commit on release. Links accept Enter only and route once per committed press. A modified Enter still fires the reference link press, but does not change the original browser location in the Control case. The native callback carries the modifiers so the host can choose a disposition. Accessibility default actions use the same commit route.
- The grouped focus source is `react-aria/src/toolbar/useToolbar.ts`, also used by `react-aria/src/button/useToggleButtonGroup.ts`. Arrow movement follows the group axis, reverses horizontally in RTL, skips disabled rows and stops at either end. Movement changes focus only. Tab exits the group and subsequent entry restores the last enabled key. If a host update disables or removes the focused row, an enabled fallback takes focus and handles the next arrow. React Aria starts reverse first entry from the last item. Slint 1.19.1 exposes the tab-navigation reason without its direction, so initial native entry uses the first enabled item in either direction.
- `react-aria/src/button/useToggleButtonGroup.ts` exposes single groups as radios in a radiogroup. Native single selection exposes radio items and their checked state. SegmentedControl exposes the radiogroup role. ToggleButtonGroup uses a Groupbox container across selection modes because Slint 1.19.1 requires a constant role. Other toggles expose the checkable button state. Groupbox is the native grouping role for an action toolbar. Slint 1.19.1 has no link role. The native link exposes an operable, named Button fallback while retaining link input and routing. A visible text or artwork child is excluded from the accessibility tree when the parent already provides its name.
- Single selection and disallow-empty behavior follow `react-stately/src/toggle/useToggleGroupState.ts` and the first registered item behavior follows `DefaultSelectionTracker` in `src/SegmentedControl.tsx`. Programmatic selection is silent. Repeated activation that leaves selection unchanged emits no native semantic change. ActionBar leaves focus on its trigger when it appears and delegates restoration on close.
- The fine-input action sizes are 20/24/32/40/48 logical px with radii 6/7/8/9/10 px. ButtonGroup uses an 8 px gap at S and 12 px at M–XL. ActionButtonGroup uses a 2 px compact gap and a 4 px regular gap at XS/S or 8 px at M–XL. Segments have a 4 px gap. Standard focus rings have a 2 px stroke and 2 px offset. Button press scale follows `src/pressScale.ts` and the default S2 transition from `style/spectrum-theme.ts`. Segment indicator movement spans 200 ms with the S2 ease-out, with no motion under reduced motion. The web ActionBar scroll-container entrance and exit use a 200 ms transform. Native placement and container transition are host-managed.

## Pinned browser observations

Run `node reference/actions.mjs` after installing the locked reference dependencies. The capture exercises all eleven controls in headless Chromium 141.0.7390.37 on Windows, at 1000×680 CSS px, DPR 2, sRGB, Arial override, English with a separate Arabic RTL check, fine pointer and light/dark settings. Its JSON records CSS geometry, colors, DOM roles and event boundaries. The capture uses an isolated browser page and does not send system input.

The observed Space and Enter button events were press-start on down, press-end on up, then activation. For a toggle, state change occurred between press-end and activation. Space generated no link events. Enter emitted link press on release and navigated; Control+Enter emitted press without moving the original location. In both themes the disabled first segment registered as the initial selection. ArrowRight skipped the disabled toolbar item, a second ArrowRight stayed on the last item, and Shift+Tab restored that last item. Arabic ArrowLeft from the first item also reached the last. ButtonGroup moved from a horizontal placement at 240 px to a vertical placement at 120 px. Escape cleared ActionBar and restored focus to the opening trigger.

Each native platform needs its own evidence before a comparison claim. See [the platform record](https://github.com/recelilious/chrovelleaf/blob/main/research/actions-platforms.json).

## External example and verification

`cargo run --locked --manifest-path examples/actions/Cargo.toml` opens the action example. The program prints keyed activations, selection events and route requests. The distribution runner audits the file inventory and compiles the example against the extracted crate. Pass `--self-test` to the example through the runner to exercise both schemes offscreen. The crate carries the generated styles and the existing Spectrum license files. The browser and native verification fixtures stay in the repository.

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

## Known differences

- Locally matched states use Arial where available. Glyph antialiasing, fractional label positions, ActionBar's layered web shadow, forced colors, coarse input and interrupted segment motion have no parity claim from these probes.
- ActionBar embedding owns scroll placement, entrance and exit, and focus references. The browser-only live announcement and automatic DOM focus history have no matching portable implementation. The restore callback lets the host choose a fallback when a trigger has been removed.
- Link and LinkButton rely on the host for target disposition, browser-style context menus, navigation history and middle-button behavior. Single and multiple ToggleButtonGroup containers share Slint's Groupbox grouping. The runnable example uses keyed item models and image slots. Arbitrary rich React children, nested toolbars and independent avatar and badge slots have no native equivalent here.
- macOS, physical Linux, screen-reader speech and physical input timing remain untested. The native fixture directs input to the test window through Slint.
