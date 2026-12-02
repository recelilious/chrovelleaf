# Menu verification

## Reproduce

Use the locked Chromium dependencies from `reference/package-lock.json` and Slint 1.19.1 with the winit software renderer. The fixtures use synthetic English labels, a 640 × 470 logical-pixel surface, scale 1, and fine and coarse input in each theme. The browser handles events in a dedicated headless page and the app uses directed `WindowEvent` dispatch. The native fixture's `composing` flag exercises the navigation guard without invoking a system IME.

```powershell
$project = 'E:/Dev/chrovelleaf'
$artifacts = "$project/.project-local/menus"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
node tools/quota/quota.mjs gate $project
node tools/generate-menus-tokens.mjs --check "$project/.project-local"
cargo test --lib --locked
cargo build --locked --manifest-path examples/menus-consumer/Cargo.toml
node reference/menus.mjs "$project/reference" "$artifacts/reference"
& ./tools/with-desktop.ps1 -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @("$artifacts/windows")
node tools/compare-menus.mjs "$artifacts/reference" "$artifacts/windows"
```

The same executable accepts an artifact directory followed by `--offscreen` for software-renderer traces without opening a desktop window. The results identify this backend as `minimal/software` and the desktop run as `winit/software`.

Build each Linux protocol through the shared Fedora queue. Each build retains a separate binary. Acquire the desktop mutex only for the window run. The Wayland variant uses a frameless window. Both runs write artifacts in the main checkout's ignored storage.

```powershell
$linux = Join-Path $project 'tools/with-linux.ps1'
$menus = git rev-parse --show-toplevel
& $linux -Worktree $menus -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh build wayland && bash tools/check-menus-wslg.sh build x11'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run wayland /mnt/e/Dev/chrovelleaf/.project-local/menus/wslg-wayland'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run x11 /mnt/e/Dev/chrovelleaf/.project-local/menus/wslg-xwayland'
```

## Browser reference

Chromium 141.0.7390.37 on Windows 11 build 26200 passed all four profiles. It exercised keyboard opening, disabled-row skipping, two descendant menus, Escape through each level, ActionMenu pointer action and restoration, Picker pointer choice, ComboBox substring filtering and virtual-focus selection with Enter. The report captures root menu, submenu, picker and filtered combobox bounds and representative surface pixels.

All four profiles passed the review traces for ComboBox query edits, single-Tab traversal and arrow press/release, and for Menu typeahead starting from the focused row and extending through Space.

## Package and generated files

Both local Rust model tests, the shared Button press regression and all six coverage tests passed. The menu token generator reproduced the committed Slint and Markdown files from the two pinned archives. The unified package runner audited the archive and built an isolated external consumer against the extracted crate. The archive retained the Slint imports and Spectrum license. The JavaScript browser fixture remains in the checkout.

```powershell
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture menus-consumer
```

## Windows winit

The Windows 11 build 26200 winit/software run passed all four profiles after previewing the latest shared overlay changes. It opened the root menu, skipped a disabled row, traversed both descendant levels, restored focus on Escape, activated the overflow menu by pointer, committed Maple in Picker and ComboBox, and activated an inline Autocomplete option. It also verified the composition guard and moved focus to the first enabled root row after the host disabled an open branch. The comparison matched the corresponding offscreen geometry and color deltas below. The separate Microsoft Pinyin run exercised real candidates, commit, cancellation and insertion anchoring. [Native input method verification](native-ime-verification.md#windows-microsoft-pinyin)

The review regression run verifies that entering `a`, moving to Apple, then entering `p` clears the active option. Enter restores the empty value without emitting a selection, and one Tab reaches the following input. The ComboBox arrow closes the popup on pointer down and it remains closed on release. Typing `a` from Apple keeps that row focused. Typing `save ` focuses Save as and leaves the menu open without emitting an action. A separate 20-row model fixture moves its focused final row to the front and checks that the row is visible at the top of the viewport.

## Offscreen software renderer

The Windows offscreen run passed all four profiles. It exercised inline Autocomplete keyboard traversal and activation, the synthetic composition guard, and host-driven disabling of an open submenu. Disabling the branch closed its child overlay and focused the first enabled root row without dispatching an action. The trace used directed input to the software renderer.

The settled browser-to-offscreen comparison matched the root Menu position, size and sampled surface pixel in all four profiles. Picker and ComboBox matched x and width. Their native popups were 4 px higher at fine density and 8 px higher at coarse density. Picker was 12 px shorter at fine density and 15 px shorter at coarse density, consistent with the pinned `ComboBox.tsx#separatorWrapper` spacing between sections. ComboBox heights matched in the filtered one-section fixture. The dark ComboBox sample was RGB 34/34/34 in Slint and 17/17/17 in Chromium. The other sampled surface pixels matched.

## Fedora WSLg

Fedora 44 built and ran the dedicated Wayland and X11 consumers with winit/software. All four profiles passed in a frameless Wayland window and a decorated XWayland window, including the review traces and model reorder. Each platform matched the Windows geometry and sampled-pixel deltas. The Wayland build excludes X11 and runs without `DISPLAY`. The X11 build excludes Wayland and runs without `WAYLAND_DISPLAY`. An earlier decorated Wayland window disconnected with `Broken pipe`. [Host and compositor](linux-wslg.md)

## Known differences

- The menu is an in-window overlay with two descendant levels. Its outside-pointer shield consumes that click. Context-menu and long-press triggers, pointer-trajectory protection and a native touch tray still need implementation.
- The standalone item and section exports expose visual delegates. The native view exposes list, list item, button, group and text input roles. The exact web menu role variants, active-descendant relationships and equivalent screen-reader operations are unverified. No UI Automation or AT-SPI interaction is claimed for this family.
- Filter matching is case-insensitive substring matching by default. Locale collation and diacritic equivalence depend on the host matcher. The row repeater materializes the filtered rows. Large-model virtualization, async load-more and loader spinner parity are pending.
- Menu and option rows use a fixed height per size. Rich slots, section spacing, long labels, quiet layouts and press-scale motion have limited coverage. The comparison measures settled bounds and samples one interior pixel per captured state. Touch input, interrupted animations and the two-scale collision matrix were untested.
- macOS and native Linux compositor sessions were untested. The WSLg desktop tests use the winit software backend without physical timing or latency measurement.
