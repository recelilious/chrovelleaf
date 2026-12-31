# Menu verification

## Inline focus interruptions

An independent Windows x64 client used the public 0.1.2 archive, Slint 1.19.1, winit/software and scale 1. F1 opened a Dialog with an inline Autocomplete. The host synchronously replaced the row model after every character in `zen`. Without an interruption, the single matching key survived a 230 ms wait and a software snapshot. Enter fired once. With `WindowActiveChanged(false)` and then `true` on separate turns, 0.1.2 restored the editor but left the key empty. Enter did nothing. This demonstrates a focus recovery defect. The original application's intermittent failure did not record editor focus, so its cause remains unconfirmed.

With the fix the key cleared on blur and returned on reactivation and after a round trip to another focus target in the dialog. Enter fired once. With automatic first focus disabled, the same query stayed unhighlighted until Down. The separate regression below filters 2,048 options to one. Unchanged results required zero source row reads during deactivation and return. Disabling or replacing the option, changing the query or hiding the panel prevented restoration and activation.

Run on Windows at scale 1. The event sequence uses Slint dispatch. Native task switching, IME, Linux and macOS were outside this check.

```powershell
$env:CARGO_TARGET_DIR = "$PWD/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
cargo build --locked --manifest-path examples/menus-consumer/Cargo.toml
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @('--inline-refocus')
```

## Reproduce

Use the locked Chromium dependencies from `reference/package-lock.json` and Slint 1.19.1 with the winit software renderer. The fixtures use synthetic English labels, a 640 × 470 logical-pixel surface, scale 1, and fine and coarse input in each theme. The browser handles events in a dedicated headless page and the app uses directed `WindowEvent` dispatch. The native fixture's `composing` flag exercises the navigation guard without invoking a system IME.

```powershell
$project = 'E:/Dev/chrovelleaf'
$artifacts = "$project/.project-local/picker-popup-geometry"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
node tools/quota/quota.mjs gate $project
node tools/generate-menus-tokens.mjs --check "$project/.project-local"
cargo test --lib --locked
cargo build --locked --manifest-path examples/menus-consumer/Cargo.toml
node reference/menus.mjs "$project/reference" "$artifacts/reference"
& "$project/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @("$artifacts/windows")
node tools/compare-menus.mjs "$artifacts/reference" "$artifacts/windows"
```

The same executable accepts an artifact directory followed by `--offscreen` for software-renderer traces without opening a desktop window. The results identify this backend as `minimal/software` and the desktop run as `winit/software`.

Build each Linux protocol through the shared Fedora queue. Each build retains a separate binary. Acquire the desktop mutex only for the window run. The Wayland variant uses a frameless window. Both runs write artifacts in the main checkout's ignored storage.

```powershell
$linux = Join-Path $project 'tools/with-linux.ps1'
$menus = git rev-parse --show-toplevel
& $linux -Worktree $menus -BuildOnly -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh build wayland && bash tools/check-menus-wslg.sh build x11'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run wayland /mnt/e/Dev/chrovelleaf/.project-local/picker-popup-geometry/wslg-wayland'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run x11 /mnt/e/Dev/chrovelleaf/.project-local/picker-popup-geometry/wslg-xwayland'
node tools/compare-menus.mjs "$artifacts/reference" "$artifacts/wslg-wayland"
node tools/compare-menus.mjs "$artifacts/reference" "$artifacts/wslg-xwayland"
```

## Browser reference

Chromium 141.0.7390.37 on Windows 11 build 26200 passed all four profiles. It exercised keyboard opening, disabled-row skipping, two descendant menus, Escape through each level, ActionMenu pointer action and restoration, Picker pointer choice, ComboBox substring filtering and virtual-focus selection with Enter. The report captures root menu, submenu, picker and filtered combobox bounds and representative surface pixels.

All four profiles passed the review traces for ComboBox query edits, single-Tab traversal and arrow press/release, and for Menu typeahead starting from the focused row and extending through Space.

## Popup geometry and paint

The fixture samples the actual ancestor surface with `data-placement` after its entrance has settled and checks its screenshot pixel against the computed background. The earlier RGB 17 result for the dark ComboBox came from an entering frame that exposed the page surface. The pinned `src/Popover.tsx` selects layer 2 by default. In the new dark fixture the sampled page is RGB 17/17/17 and each popup is RGB 34/34/34. The light fixture samples RGB 255/255/255 on both surfaces.

| Standard M popup | Fine y / height (px) | Coarse y / height (px) |
| --- | ---: | ---: |
| Picker with two sections | 79 / 220 | 94 / 271 |
| ComboBox filtered to one section | 79 / 80 | 94 / 96 |

The labeled control frames begin at y=41 and y=48 px. The fixed 6 px offset follows their 32 and 40 px heights. The additional placement cases use a 232 px popup on a 192 px frame and both text directions. A preferred top popup at y=16 flips to the bottom. A preferred bottom popup at y=378 flips to the top. In RTL the popup's right edge aligns with its anchor's right edge.

The grouped fixtures put an ungrouped option before the first header, include a disabled option and verify the divider against the settled popup surface. The 12 and 15 px gaps occur between the two groups. The filtered one-section ComboBox omits the divider. Escape restores the Picker trigger and leaves actual focus on the ComboBox editor after it held virtual option focus. The native regression also uses a 120 px viewport to move past the divider to the last enabled option and click its newly revealed top edge.

A separate native fixture clicks 1 px below the reported `Menu.item-bounds` top in the second and third groups, after scrolling, and after filtering removes the earlier groups. It also opens a submenu anchored to a branch below two dividers and checks the configured cross offset from that laid-out row. The original fine-density review probe reports y=186 px for item B and activates it at y=187 px.

## Context menu and long-press traces

The fixture uses the pinned S2 ActionButton and MenuTrigger and the public native MenuTrigger with matching 128 px anchors and 160 px panels. Under Chromium on Windows, secondary down focuses the button, secondary release produces the context-menu event, and the menu opens at the release coordinates. In the interior case, down occurs at (133, 70) and release at (141, 73). Shift+F10 and the Menu key use (160, 72) at fine density and (160, 76) at coarse density. The edge case flips above (605, 437) and clamps its left edge to x=468. The first unmodified Down after opening moves from the menu container to the first enabled item.

The boundary test presses the secondary button outside at (490, 145) and releases inside at (133, 70). The menu opens at the release point. Reversing the sequence leaves the application's menu closed. The hold trace releases the secondary button 200 ms into a primary hold while leaving the primary button down past 600 ms. The popup opens with its first enabled item focused.

The hold cases check early release, the 500 ms opening path, leaving and reentering with a fresh timer, Escape and disabled state. The keyboard shortcuts start with real Tab navigation into the trigger. Alt+Down, Alt+Enter and Alt+Space focus the first enabled item, and Alt+Up focuses the last. Pointer hold placement compares against S2's perspective-scaled anchor with a one-pixel position tolerance. Bounds and focus for the keyboard and context-menu cases are exact at scale 1.

The native fixture switches an armed ordinary trigger to long-press before key release. The canceled activation leaves the menu closed. A fresh key press opens the menu after switching back to ordinary mode.

The disabled browser cases use only the public ActionButton `isDisabled` prop and assert a real HTML disabled button. The pinned public MenuTrigger types expose no independent disabled prop. In context mode the disabled button cannot take focus, and secondary release opens at (140, 177) in both fixtures. Dismissal leaves the trigger unfocused. Both fixtures exclude the disabled buttons from Tab navigation and reject an ordinary disabled press and long-press keyboard opening. A pointer hold on a disabled long-press trigger opens at the unscaled frame and focuses the first option. Mouse down clears the previous focus and dismissal leaves the window focused. Touch leaves the previous button focused until opening, and dismissal returns to that button. The native fixture supplies that return target using `restore-fallback`.

Chromium's CDP sends touch start, end and cancellation for the hold trace. The native fixture sends synthetic nonzero touch IDs through Slint's pinned backend event interface and tests touch hold and cancellation. Its point mode also handles synthetic touch hold at the contact point. Desktop Chromium's CDP touch emulation did not produce a context-menu event for that case. Physical touch, browser context menus outside the app, macOS shortcuts and screen-reader activation of the new modes are outside this run.

Windows winit/software, Fedora WSLg Wayland and Fedora WSLg XWayland each passed all 30 paired cases, including the disabled mouse and touch holds and the focus assertions after dismissal. The preceding ordinary menu comparison passed on all three paths in its four theme and density profiles.

```powershell
$out = "$project/.project-local/menu-trigger-modes"
node reference/menus.mjs "$project/reference" "$out/browser" --trigger-modes
& "$project/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @("$out/windows", '--trigger-modes')
node tools/compare-menu-trigger-modes.mjs "$out/browser" "$out/windows"
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run wayland /mnt/e/Dev/chrovelleaf/.project-local/menu-trigger-modes/wayland --trigger-modes'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run x11 /mnt/e/Dev/chrovelleaf/.project-local/menu-trigger-modes/xwayland --trigger-modes'
node tools/compare-menu-trigger-modes.mjs "$out/browser" "$out/wayland"
node tools/compare-menu-trigger-modes.mjs "$out/browser" "$out/xwayland"
```

## Deep submenu comparison

The locked S2 fixture renders the root and five descendants using its public `SubmenuTrigger` and `Menu` components. Each panel starts with a disabled row. The keyboard trace skips it, opens the next panel with the logical forward arrow, and alternates Escape with the logical back arrow. Every step restores the owning row, and the final Escape restores the trigger. The pointer trace opens all five descendants by hover, then clicks the final leaf and checks one action and trigger focus restoration. [Submenu source and contract](menus-contract.md#submenu-paths)

At scale 1 in a 640 × 470 viewport, the matching native trace compares all six panel rectangles in LTR and RTL at fine and coarse density. Menus are 104 px wide. In this case each descendant is 94 px farther along the inline direction, and 32 px lower at fine density or 40 px lower at coarse density. Panels are 80 px and 96 px tall, respectively. The trace checks each keyboard focus key and verifies that only the focused leaf has a keyboard outline with all panels open. Open ancestors retain their expanded-row background. Both paths have settled captures.

The native consumer uses the public `MenuTrigger`, `MenuRow` and `MenuLogic` installer. Its additional checks open a sixth descendant by pointer and a ninth by keyboard, exercise a sibling branch, and update the model while deep panels are open. Reordering a retained row moves its descendant anchor while preserving focus. Disabling, removing or reparenting a branch closes its suffix and focuses the first surviving enabled row in the owning panel without dispatching an action. These model updates are native checks.

The same fixture edits the existing `VecModel` while the ninth descendant is open. Enter after disabling or removing its active leaf emits no action and leaves the popup open. In-place branch disable and removal update the active path, and repeated Down and Enter can only reach eligible rows. Removing the root branch restores the eligible root row. A second standalone `Menu` has its own model and focus, with some labels and a key shared with the cascade. It retains its stable focus when a preceding row is removed and suppresses Enter after its active row is disabled.

Use the same build and desktop guard as above. The Fedora build uses the regular session queue and acquires the desktop only for the window run.

```powershell
$out = "$project/.project-local/nested-menus"
node reference/menus.mjs "$project/reference" "$out/browser" --nested
& "$project/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @("$out/windows", '--nested')
node tools/compare-nested-menus.mjs "$out/browser" "$out/windows"
& $linux -Worktree $menus -Command 'export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh build wayland && bash tools/check-menus-wslg.sh build x11'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-menus-wslg.sh run wayland /mnt/e/Dev/chrovelleaf/.project-local/nested-menus/wayland --nested && bash tools/check-menus-wslg.sh run x11 /mnt/e/Dev/chrovelleaf/.project-local/nested-menus/x11 --nested'
node tools/compare-nested-menus.mjs "$out/browser" "$out/wayland"
node tools/compare-nested-menus.mjs "$out/browser" "$out/x11"
```

### In-place Picker and ComboBox updates

The external trace opens a Picker and a ComboBox with Alpha active, then disables or removes it in the same `VecModel`. It checks no action, selection or accepted callback for the invalid option on Enter or Tab. Picker stays open after Enter with no eligible option. Tab dismisses Picker without selecting, including when Alpha is eligible. ComboBox restores the empty committed value when the active option disappears. Tab reaches the next text field.

### Results by client

| Client | Four deep submenu profiles | In-place menu and option updates | Existing menu trace |
| --- | --- | --- | --- |
| Windows 11 build 26200, winit/software, standalone consumer from the audited Cargo archive | Passed | 7 menu and 9 option cases passed | 4 profiles passed |
| Fedora 44 WSLg, Wayland-only winit/software | Passed | 7 menu and 9 option cases passed | 4 profiles passed |
| Fedora 44 WSLg, XWayland-only winit/software | Passed | 7 menu and 9 option cases passed | 4 profiles passed |

The two WSLg receipts confirm the protocol socket, a drawable window, a software-rendered frame and a clean fixture exit. The window traces use directed input. Physical touch, screen-reader traversal at depth, macOS and Linux desktop sessions outside WSLg remain untested for this comparison.

## Windows NVDA traversal through five submenus

[#514](https://github.com/recelilious/chrovelleaf/issues/514) replayed the same 27-step keyboard route in locked S2 1.8.2 with Chromium 141.0.7390.37 and in external stock and extended consumers of the same audited Chrovelleaf Cargo archive. All three ran on Windows 11 25H2 (26200.8655) with portable NVDA 2026.3.2, eSpeak en-US, and a fresh fixture-scoped profile. Native used Slint 1.19.1 with winit and software rendering. The capture verified speech submissions at the synthesizer boundary with volume set to zero.

Chromium in NVDA's initial browse mode intercepted ArrowDown on the trigger. The matched route uses the normal NVDA+Space command to enter focus mode on that trigger and asserts that mode before sending application input. The driver uses dedicated cursor keys with extended scans. The first harness attempt sent keypad-style arrows, and the first native run reproduced the base fixture's intentionally blank trigger name. The reader fixture uses the visible trigger label as its accessible name. Both initial observations are retained locally.

In all three profiles Down opened the root, Right entered five descendants, Down skipped the disabled `Off` row, Left and Escape restored their branch focus, and root Escape restored the `Nested` trigger. Each `Done` row produced its own action key once before root close. The comparison checks focused names, expanded ancestor states, disabled rows, provider focus and a name submitted to the synth on focus changes.

| Client | Observed focus roles | Submitted speech during the route |
| --- | --- | --- |
| Chromium | Button, MenuItem via NVDA's Chromium UIA route | Opening and descending submitted dialog context, row names and positions such as `Done, 2 of 2`. |
| Stock Slint | Button, ListItem via NVDA's Windows UIA route | Opening and descending could submit expanded state, a named list and the focused row name. |
| Extended Slint | Button, MenuItem via NVDA's Windows UIA route | Opening and descending submitted expanded state and the focused row name. |

The baseline stock and extended archives submitted five and six false `unavailable` utterances, respectively, for enabled commands during Left, Escape and Enter. Chromium submitted none. On both native configurations, an actual UIA Invoke pattern retained from E's `Done` invoked F's `Done` after the branch switched. The two rows reused one provider ID in the same submenu slot even though keyboard activation emitted different stable keys.

The first candidate replaced the row subtree when a pane changed branches and kept the outgoing rows semantically enabled at nonzero opacity. Extended still submitted `unavailable` twice at the final exit frame. The final change keeps the outgoing enabled commands semantically available until they leave the accessibility tree while ending input at logical close.

The final comparison passed all 27 steps in each of the three profiles with zero false `unavailable` submissions. Rows named `Off` stayed disabled. Both native providers published distinct IDs for the two `Done` rows. Each rejected the retained Invoke without emitting an action or closing the sibling. A fresh Invoke then activated F's command once. Stock returned `ElementNotEnabledException` for the stale reference in this run, and extended returned `ElementNotAvailableException`. The comparator verifies the absence of a stale side effect and the fresh activation. The same native binaries passed all four `--nested` keyboard and pointer profiles in LTR and RTL at fine and coarse density.

### Reproduce the Windows reader route

Use the stock and extended Windows staging commands in [Native menu accessibility](menus-accessibility.md#windows-ui-automation) with an audited archive and fresh directories. Use the project desktop guard for each isolated reader run. Set `$out` to a private directory in the main checkout, `$nvda` to the pinned portable executable, and `$reference` to the existing pinned reference dependency directory. Save the staged binaries as `stock-client.exe` and `extended-client.exe` under `$out`.

```powershell
$runner = (Resolve-Path tools/button-pending-reader/run-isolated.ps1).Path
foreach ($profile in @('browser', 'stock', 'extended')) {
    $mode = if ($profile -eq 'browser') { 'browser' } else { 'native' }
    $argsForReader = @('-NoProfile', '-File', $runner, '-NvdaExe', $nvda,
        '-SessionDir', "$out/$profile", '-Mode', $mode, '-DeepMenu')
    $argsForReader += if ($profile -eq 'browser') {
        @('-ReferenceDependencies', $reference)
    } else {
        @('-NativeExe', "$out/$profile-client.exe")
    }
    & ./tools/with-desktop.ps1 -RequireQuotaGate -Program (Get-Command pwsh).Source -ArgumentList $argsForReader
    if ($LASTEXITCODE) { throw "Reader profile $profile failed." }
}
foreach ($profile in @('stock', 'extended')) {
    & ./tools/with-desktop.ps1 -RequireQuotaGate -Program (Get-Command pwsh).Source -ArgumentList @(
        '-NoProfile', '-File', $runner, '-NvdaExe', $nvda, '-SessionDir', "$out/$profile-retained",
        '-Mode', 'native', '-DeepMenu', '-MenuRetainedUia', '-NativeExe', "$out/$profile-client.exe")
    if ($LASTEXITCODE) { throw "Retained UIA profile $profile failed." }
}
node tools/menu-depth-reader/compare.mjs "$out/browser" "$out/stock" "$out/extended" "$out/stock-retained" "$out/extended-retained"
node --test tools/menu-depth-reader/compare.test.mjs
```

Add `-MenuBrowseMode` to a separate Chromium session to preserve the initial browse-mode behavior. The baseline archive was built at `64ed5655` (SHA-256 `f8e52e212b1057b8e014d4e32308b292dfac3263a9a8bd169f3cf6291de8753f`) and the first candidate at `663220df` (SHA-256 `3fa1de410d31b355312305202aa516b8c5a8598fe558d62c46d55769a175969f`). Both final native clients used the audited `7a9af4ec54b0b707b365df4bfb3265df2494d93a` archive (SHA-256 `2e3aceafc244ceec56c31735c2ef37fa920d477a456db9a1a976f38d601b02a9`). The observer and comparator are development tools outside that archive. Audible output, braille, other languages and readers, non-Windows reader sessions, and other Slint backends remain unmeasured.

## Localized option matching

Pinned Chromium 141.0.7390.37 exercised 28 cases each through the public S2 ComboBox and an Autocomplete configured with the pinned search matcher. They cover NFC in the option and query, supplementary characters and literal U+FFFD, accents, English and Turkish I, Swedish Å, Arabic alef, Czech and Lithuanian carons, fixed-length German expansion behavior, Thai punctuation, and custom filtering. The S2 ComboBox uses controlled `items` for its custom case, and S2 Autocomplete uses its `filter` prop. A separate unconfigured Autocomplete retains the candidate for an unrelated query. [Source contract](menus-contract.md#localized-option-matching)

The shared cases check input focus and the stable key sent on Enter. The native run also changes `MenuLogic.locale` with the same query and rows while each control has focus. The default filter refreshes in place. The ComboBox custom callback is registered before default installation, and the Autocomplete callback is registered after installation. The Windows directed input path composed the decomposed query; the Rust regression passes the raw decomposed query to the matcher as well.

Windows 11 winit/software, Fedora 44 WSLg Wayland-only, and Fedora 44 WSLg XWayland-only each matched the 56 paired cases and passed both native locale changes. The independent Windows consumer compiled against the audited Cargo archive and repeated the same comparison. The archived no-default dependency graph resolved only Chrovelleaf. The WSLg receipts confirm the selected protocol, a drawable top-level window, a software frame and a clean exit. A separate replay of the review corpus compared 83,616 candidate matches across 1,248 locale and query combinations with the same Chromium release and found no differences.

A separate locale-resolution probe found 10 differing query cases across 27,132 candidate comparisons. In this Chromium installation `Intl.Collator.supportedLocalesOf()` returned no locale for `az` or `und-u-kn-true`, and the search collator resolved both to the default `zh-CN` with `numeric: false`. Native ICU4X applies Azerbaijani I tailoring for `az` (`I` matches `ı`) and honors numeric collation for `und-u-kn-true` (`2` and `²` are distinct). The comparison results depend on locale resolution and the collator data available to each client.

The existing menu comparison passed in all four profiles on each client. The first XWayland run lost editor focus in its existing Autocomplete step. A fresh run passed all four profiles. These fixtures use directed input. Physical typing and IME, macOS, native Linux outside WSLg and additional locales remain untested in this comparison.

```powershell
$out = "$project/.project-local/menu-locale-filter"
node reference/menus.mjs "$project/reference" "$out/chromium-final" --locale-filter
& "$project/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @("$out/windows", '--locale-filter')
node tools/compare-menu-locale-filter.mjs "$out/chromium-final" "$out/windows"
& $linux -Worktree $menus -Command 'export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; cargo fetch --locked --target x86_64-unknown-linux-gnu --manifest-path examples/menus-consumer/Cargo.toml && bash tools/check-menus-wslg.sh build wayland && bash tools/check-menus-wslg.sh build x11'
& $linux -Worktree $menus -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; out=/mnt/e/Dev/chrovelleaf/.project-local/menu-locale-filter; bash tools/check-menus-wslg.sh run wayland "$out/wayland" --locale-filter && bash tools/check-menus-wslg.sh run x11 "$out/x11" --locale-filter'
node tools/compare-menu-locale-filter.mjs "$out/chromium-final" "$out/wayland"
node tools/compare-menu-locale-filter.mjs "$out/chromium-final" "$out/x11"
```

### Reproduce the data

The search data is generated with `icu4x-datagen` 2.4.0 from CLDR 49.0.0 and ICU release 79.1rc. The generator checks the three input digests, the reviewed raw digest of the 975,852-byte blob, and the license notices. Download the pinned files into the ignored input directory. Use the `file` value for the ICU license and the archive basenames for the two ZIP files. [Input pins](../research/upstreams.json) · [Bundled notices](../data/menu-search-collation.LICENSE)

```powershell
$inputs = "$project/.project-local/menu-collation-inputs"
cargo install --locked --version 2.4.0 --no-default-features --features provider,blob_exporter --root "$inputs/datagen" icu4x-datagen
node tools/generate-menu-collation.mjs --check "$inputs/datagen/bin/icu4x-datagen.exe" $inputs
```

## In-flow menu controls

The #172 external probe exercised five imports in both `VerticalLayout` and `HorizontalLayout`. Slint 1.19.1 failed on the inherited `y` and `x` bindings respectively before the change. The same probe compiled with the layout implementation. The independent layout example imports the library and runs with synthetic input directed to the Slint window.

The Windows 11, Fedora WSLg Wayland and Fedora WSLg XWayland winit/software reports matched pinned S2 Chromium 141.0.7390.37 at scale 1 in a 640 × 390 viewport. Each report measures the same 192 × 32 Picker and ComboBox frames at x=56 and x=264. At y=24 the 192 × 112 panels open at y=62. At y=324 they flip to y=206. Both sides retain a 6 px gap. Each report repeats the cases using a nested layout and a positioned viewport.

The traces cover opening the Picker by keyboard, pointer selection on a popup row above a following control, outside dismissal and Escape restoration. They also cover ComboBox editing while the popup is open, virtual focus on a matching row and Enter commitment. The native-only assertions cover inline Autocomplete height and opening an overflow ActionMenu inside the layout. The fixtures compare geometry and input outcomes. They do not compare paint colors for the layout cases.

```powershell
$out = 'E:/Dev/chrovelleaf/.project-local/menu-layouts'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
node reference/menus.mjs E:/Dev/chrovelleaf/reference "$out/browser" --layout
cargo build --locked --manifest-path examples/menus-consumer/Cargo.toml --example layout
& E:/Dev/chrovelleaf/tools/with-desktop.ps1 -Program "$env:CARGO_TARGET_DIR/debug/examples/layout.exe" -ArgumentList @("$out/windows")
node tools/compare-menu-layouts.mjs "$out/browser/observed.json" "$out/windows/observed.json"
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
node tools/check-consumer-package.mjs --fixture menus-consumer --example layout --archive "$out/archive/chrovelleaf-0.1.0.crate"
```

On Fedora 44, both window runs used the standalone fixture with its Rust and Slint build dependencies pointing at the audited archive of implementation revision `a6b3f8a5bb6a8797a08737cbdb9b3949af6f152b`. The Wayland client committed a shared-memory buffer to a configured `xdg_toplevel`. The XWayland client mapped its own viewable X11 window. Both clients completed the assertions and exited with code 0.

For Wayland, build the layout example with `--no-default-features --features wayland`. The dual-feature build is suitable for XWayland. Slint 1.19.1 selects X11 on WSL when both features are enabled, as shown in `i-slint-backend-winit`'s `lib.rs` event-loop defaults. The first dual-feature Wayland attempt exited before opening a window because the harness had removed `DISPLAY`. Run `tools/linux/smoke.py --require-exit` on each binary with a distinct report directory, using `--frameless` for Wayland. Pass both native `observed.json` reports to `tools/compare-menu-layouts.mjs` with the browser report. Use the serialized desktop wrapper for the window runs. [WSLg host setup](linux-wslg.md) · [Consumer layout setup](menus.md#row-models-and-layout)

The combined Windows archive at `e97e7f6d3a56a3a178acf59e3cff6b210d8f7759` also passed the layout and async reference comparisons. A nested ComboBox probe hid its pane, supplied a new page generation and reflowed the layout. The request count stayed fixed while hidden and after showing the closed ComboBox. Keyboard reopening requested the new generation once, flipped the menu above its new anchor and kept the active row. The reopened list committed the selected option by pointer.

## Command menu loading and pagination

The reference mounts the public S2 Menu both inside MenuTrigger and in a standalone scroll container. The same interaction matrix runs at 640 × 470 logical pixels and scale 1 in pinned Chromium 141.0.7390.37. The fine profile uses English and ordinary motion. The coarse profile uses French, reduced motion and Playwright touchscreen contacts. The unmodified Spectrum font stack and the forced Arial pass record the computed menu font independently. The native consumer uses Arial and applies the host's density, labels and motion properties. [Loading contract](menus-contract.md#command-menu-loading-and-pagination)

An independent run of the unchanged archive at `4cfa3b64`, SHA-256 `19b82382bf8bfbb17b0f68f7dfb96eac10fa621450ca7bfba1c5b345512e41c4`, reproduced both original gaps on Windows. UI Automation exposed empty initial loading as Text named Loading… and exposed zero menu progress nodes during pagination. A separately mounted ProgressCircle provided a positive role check. The pinned S2 menu exposed indeterminate named progress during both phases. Loading with existing rows kept the rows in both clients.

The short trace keeps the same mounted menu through initial loading, live refresh, `idle`, `loadingMore`, `error`, a host retry, append and empty. Enter on the initial status dispatches no command. After append, Down skips Disabled, Enter commits Beta, and a separate pointer press commits Gamma. The triggered menu restores the trigger's focus after each activation. Each size and density profile includes an in-place replacement of the focused command in the native VecModel. The long trace captures an actual directed wheel and independently brackets the sentinel using equivalent scroll offsets. It leaves and re-enters the threshold and delivers another page while the scroll offset and active key are preserved. A fixed 220 px width stays in force through the short profiles.

Raw intents can occur during loading and error, when collection data is published, or on threshold re-entry. The fixture holds the host opt-in open during the raw trace and disables it during its explicit retry and completed page. An application can gate requests by cursor, pending request or user retry without changing the menu view. A separate native run checks hidden, visible, disabled, re-enabled and explicit generation changes.

The common native archive was built at `e20dd7c9` with SHA-256 `2df62d908e00c3d83a31607fa08660e3c81cc7d1ae1a301b3a7f988f29a114dc`. Windows 11 25H2 (26200.8655), Fedora 44 WSLg Wayland and Fedora 44 WSLg XWayland each passed four short profiles, 16 size profiles, two scrolling and two visibility traces. The native matched Arial progress geometry agreed within 1 px. The 250 px standalone viewport requested its first page at offset 2,060 px on Windows and 2,061 px in Chromium. The triggered 362 px viewport reached the threshold at 1,844 px in both. The append footer fit at the end of the scroll range on both hosts. Windowed Windows UI Automation and each AT-SPI path passed 16 states with a named, nonfocusable progress node and the expected focus owner. AT-SPI exposed the list-box role and the indeterminate progress state. Windows exposed ControlType.List and ProgressBar. The first AT-SPI harness used the wrong container role and was corrected against the actual provider tree. Wayland committed a shared-memory software buffer. XWayland mapped a viewable X window. All three comparisons rejected six deliberate receipt corruptions. The Windows package also repeated the intrinsic width fixture, including loading-label isolation from intrinsic panel width.

Reproduce from the public fixture in `examples/menus-consumer` and the same audited archive on every native path. The behavior binary accepts `--command-menu-loading`. UI Automation and AT-SPI consume the stage handshake from a fresh invocation of that executable. The Wayland run uses a frameless client. Runtime captures stay in an ignored output directory.


```powershell
$project = 'E:/Dev/chrovelleaf'
$out = Join-Path $project '.project-local/command-menu-loading'
node reference/menus.mjs "$project/reference" "$out/chromium-default" --command-menu-loading
node reference/menus.mjs "$project/reference" "$out/chromium-arial" --command-menu-loading --command-arial
node tools/check-consumer-package.mjs --audit --archive $archive
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows", '--command-menu-loading')
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program pwsh -ArgumentList @(
  '-NoProfile', '-File', "$PWD/tools/menu-async-loading/check-uia.ps1", '-Client', $client, '-Output', "$out/uia", '-CommandMenu')
node tools/compare-command-menu-loading.mjs windows "$out/chromium-arial/observed.json" "$out/windows" "$out/uia/uia.json"
```

On WSLg, build the staged consumer with `--no-default-features --features wayland` or `--no-default-features --features x11`. Run the following sequence under `tools/with-linux.ps1 -Desktop`, using `frames=(--frameless)` for Wayland and `frames=()` for XWayland.

```sh
python3 tools/linux/smoke.py --timeout 60 --require-exit --logs "$out/frame-$protocol" \
  "$protocol" -- "$client" "$out/$protocol" --command-menu-loading "${frames[@]}"
python3 tools/menu-async-loading/check-command-menu-atspi.py "$protocol" "$client" "$out/ax-$protocol"
node tools/compare-command-menu-loading.mjs "$protocol" "$out/chromium-arial/observed.json" \
  "$out/$protocol" "$out/ax-$protocol/atspi.json"
```

Native pointer and wheel events for this comparison are directed to Slint. Chromium uses Playwright mouse, keyboard and touchscreen input. Windows UI Automation and WSLg AT-SPI inspect actual provider roles and focus. Physical input, screen-reader speech, macOS and native Linux compositor sessions remain outside this comparison. The #542 archive tied a stationary command ring to popup reduced motion. The current default and the explicit stationary option are covered in the [motion comparison](#motion-under-system-preferences). The DOM progress wrapper and the directly named native progress node differ in tree shape.


### Motion under system preferences

The reference runs the public S2 Menu inside a standalone scroll container and a MenuTrigger, with the same matched Arial stack and light theme as the loading comparison. The size is M. Each host runs an empty initial request and an append request with a menu already open, at fine and coarse density and with each initial system motion preference. Chromium uses an emulated media preference. The native fixture changes the application snapshot in `ChrovelleafTheme.system-preferences`. This isolates the menu policy from the operating system's preference bridge.

The pinned browser pauses and seeks both SVG animations to 0, 100, 220, 300, 440, 650, 800, 999, 1000 and 1250 ms. The controlled Slint renderer advances to the same ticks. Both comparisons inspect actual colored pixels at 72 positions on the ring, including the arc's clockwise movement, its widening and narrowing, and the cycle boundary. The live native clients record elapsed winit driver ticks immediately before software snapshots and compare each captured arc at its recorded time. These are renderer timings. Physical refresh and presentation latency require separate measurements.

The lifecycle trace toggles the system preference during a request, applies and clears the explicit stationary property, then hides and reopens the standalone menu or closes and reopens the trigger popup. It checks that progress carries the same accessible name and that preference changes preserve focus and emit no new page intent or command action. The fixture additionally checks that a normal trigger exit retains its progress while it paints and that a reduced trigger exit clears it. The dedicated native provider run verifies indeterminate progress with the explicit stationary option exercised in the coarse profile. [Motion policy](menus-contract.md#motion-policy)

The audited native archive came from `22732e55`, SHA-256 `4254b4ee97d346798f188880e2b7e11362db47579b714d93f79c489801dc5b48`. The controlled renderer compared all 160 exact-phase frames with Chromium and differed by at most two angular samples out of 72 per frame.

| Live profile | Pixel frames | Pairs within 5 ms | Largest sample delay | Largest arc midpoint error |
| --- | ---: | ---: | ---: | ---: |
| Windows 11 25H2 (26200.8655) | 160 | 144 | 29 ms | 5.35° |
| Fedora 44 WSLg Wayland | 160 | 142 | 33 ms | 6.12° |
| Fedora 44 WSLg XWayland | 160 | 143 | 41 ms | 7.65° |

Every paired live frame differed by at most two angular samples. The other live frames matched the pinned curves at their recorded times. Rounded stroke caps and raster sampling influence extent measurements, with a largest observed deviation from the centerline model of 23.69°. The Wayland client committed a shared-memory software buffer, and the XWayland client mapped a viewable window. All three native providers passed 16 stages. The Windows client also repeated the earlier command pagination, ordinary Picker and editable-menu loading comparisons. Each motion comparison rejected five deliberate changes to the receipt or frame selection.

To reproduce, audit and stage `examples/menus-consumer` against one archive as described above. Keep capture directories outside the source tree. Windows runs the controlled-clock executable without a display and the live executable under the desktop lease.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --command-menu-loading-motion
& $client "$out/clock" --command-menu-loading-motion-clock
node tools/compare-command-menu-loading-motion.mjs clock "$project/reference" "$out/chromium" "$out/clock"
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows-motion", '--command-menu-loading-motion')
node tools/compare-command-menu-loading-motion.mjs windows "$project/reference" "$out/chromium" "$out/windows-motion"
```

On Fedora, use `tools/with-linux.ps1 -Desktop` for the following commands with `frame=--frameless` on Wayland or an empty `frame` on XWayland. The same provider commands in the preceding section verify the stationary accessibility state.

```sh
python3 tools/linux/smoke.py --timeout 120 --require-exit --logs "$out/frames-$protocol" \
  "$protocol" -- "$client" "$out/$protocol-motion" --command-menu-loading-motion $frame
node tools/compare-command-menu-loading-motion.mjs "$protocol" "$project/reference" \
  "$out/chromium" "$out/$protocol-motion"
```


## Ordinary Picker loading and pagination

The stock `de4099ad` package reproduces the missing ordinary Picker feedback. In the same standalone client, the Picker reports no field indicator during `loading` and emits zero intents after the short list opens. ComboBox reports the delayed field indicator and emits one intent. The fixture uses only public `@chrovelleaf` imports and the crate's menu installer.

Two pinned Chromium 141 runs use React Stately `useAsyncList` plus a separate raw `onLoadMore` case. The initial indicator appears while the trigger is closed. Pointer or keyboard activation with zero choices leaves it closed. A pending continuation exposes an indeterminate `Loading more…` node inside the open list. Closing and reopening during the request keeps the same accepted fetch. Completion while closed makes the appended option available on reopening. The second accepted page clears progress when no cursor remains. With 80 options, measured offsets of 1,800 and 1,900 px bracket the first continuation in a 371 px browser viewport. Chromium's CSS spinner animates under both motion preferences. Native reduced motion uses a stationary arc. [Picker loading contract](menus-contract.md#picker-loading-and-pagination)

On Windows, the winit/software client from archive `44e52b32` matched both Chromium reports for the supported interactions. The archive SHA-256 is `79d75bdea46d6c1363dfd51e61c988dd6351c7017da7ca80537b89d6a96f3245`. Its long-list viewport was 320 px and the first acceptance fell between 1,900 and 2,000 px, consistent with the smaller viewport. For M/fine, the closed 18 × 18 px indicator matched the browser bounds within 1 px. The centered append indicator differed by 1 px vertically from Chromium after the popup settled. Two native frames 115 ms apart changed 129 pixels in the normal-motion indicator and zero pixels in reduced motion. Windows UI Automation verified six stages with the named nonfocusable progress role, trigger description, and focus on the trigger or selected option. The same binary also ran the editable loading and command-menu Tab regressions. The initial replay reported an apparent duplicate after the fixture switched hosts with a stale generation. Resetting the fixture's initial generation removed that artifact and confirmed the existing pagination deduplication.

The same archive was built with separate winit/software profiles on Fedora WSLg. Both clients matched the two Chromium reports. The frameless Wayland client configured a toplevel, committed a shared-memory buffer and received a frame callback. The XWayland client was viewable. Both clients exited zero and passed six AT-SPI states. All three native reports measured a 320 px long-list viewport and a first acceptance between 1,900 and 2,000 px. The two WSLg clients changed 136 pixels on Wayland and 131 on XWayland in the consecutive normal-motion indicator crops, and zero on both in reduced motion. These are software-frame changes over a 115 ms sample interval.

The editable controls also passed their browser behavior comparison on both WSLg clients. The existing editable AT-SPI observer passed 11 states per profile in isolated runs. A separate Wayland run that switched from Picker to the editable provider probe timed out at the existing Autocomplete initial stage. The raw failure is retained. The Picker uses a separate AT-SPI observer, and the editable observer is unchanged from the base revision.

Run the reference from the worktree with the main checkout's installed lock. To recreate the stock fixture, obtain a Cargo archive at `de4099ad`, extract it into the stock evidence directory and stage the current example against that extraction. Use a fresh evidence directory for each provider run.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --picker-async-pagination
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
tar -xzf "$out/package/chrovelleaf-0.1.0.crate" -C "$out/package"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "menus-consumer", process.argv[1], "chrovelleaf-0.1.0");' "$out/package"
cargo build -j2 --offline --locked --manifest-path "$out/package/fixture/Cargo.toml" --target-dir "$out/windows-target"
$client = "$out/windows-target/debug/chrovelleaf-menus-consumer.exe"
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows", '--picker-async-pagination')
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program (Get-Command pwsh).Source -ArgumentList @(
  '-NoProfile', '-File', "$PWD/tools/menu-async-loading/check-uia.ps1", '-Client', $client, '-Output', "$out/uia", '-Picker')
node tools/compare-picker-async-pagination.mjs "$out/chromium/observed.json" "$out/windows/picker-pagination.json"
```

Pass `--picker-pagination-stock` to the staged baseline client alongside `--picker-async-pagination`. The same baseline run must produce the ordinary Picker negative and ComboBox positive under the same backend.

For WSLg, use the Fedora build guard and build the staged fixture with `--no-default-features --features wayland` and `--no-default-features --features x11` separately. Copy each binary after its build. Run these inside the guarded desktop session, using `--frameless` on Wayland.

```sh
if [ "$protocol" = wayland ]; then frame_args=(--frameless); else frame_args=(); fi
python3 tools/linux/smoke.py --require-live-frame --require-exit --timeout 40 \
  --logs "$out/receipts-$protocol" "$protocol" "$client" "$out/behavior-$protocol" --picker-async-pagination "${frame_args[@]}"
python3 tools/menu-async-loading/check-picker-atspi.py "$protocol" "$client" "$out/ax-$protocol"
node tools/compare-picker-async-pagination.mjs "$out/chromium/observed.json" \
  "$out/behavior-$protocol/picker-pagination.json"
```

The comparison checks the actual scrollable viewport, no early continuation, the selected option, pending indicators, stale completion and suppression while hidden or disabled. It rejects changes to captured progress, focus, scroll threshold, hidden requests and requests after the last page. The fixture captures real software frames and directed input to the native window. Input-device latency, spoken announcements, native Linux outside WSLg and macOS are separate measurements.

## Editable menu loading comparison

The Chromium 141.0.7390.37 reference uses the locked S2 `ComboBox` and an `Autocomplete` composed from `SearchField` and an S2 `Menu` in a scroll container. Both controls use React Stately `useAsyncList`. The external Slint consumer publishes results from independently releasable requests with host-owned generations. Both traces resolve `ab` before the superseded `a`, check that removing the previously active result clears its focus, and then check that the stale completion changes neither the text nor the active key. Enter commits the expected key once. The same trace delivers a completed empty response and appends a page without disturbing the retained active row. [Loading contract](menus-contract.md#editable-menu-loading)

The timing trace opens an empty ComboBox before its 500 ms threshold, sees the loading label, closes the popup, and observes the delayed field indicator while closed. A new query starts 300 ms after an earlier query and the indicator is still absent 265 ms after the second query. The visible indicator then appears within the timed bracket, with 590–591 ms observed in Chromium and 506 ms in the Windows software client. Autocomplete shows an immediate collection progress indicator during initial load and stays free of a field indicator throughout filtering. Chromium exposed named progress and the ComboBox editor description in its accessibility tree. With the ComboBox open, its editor kept the description and the field indicator was absent as a separate node.

The Windows winit/software consumer compiled against the audited Cargo archive and passed both paired traces. It also passed the 56 existing localized-filter scenarios and all four nesting profiles. UI Automation matched the 11 expected stages on the worktree consumer for the editor description, named nonfocusable progress, empty text and editor focus. The archived UI Automation repeat did not acquire foreground focus at its first observation. Its directed-input trace verified editor focus inside Slint.

Fedora 44 WSLg built the extracted `5d7098c` archive consumer offline from its lockfile in separate Wayland-only and X11-only profiles. Each passed both editable-menu traces, including the hidden cursor and re-show cases. The restarted field spinner appeared at 509 ms on Wayland and 508 ms on XWayland. The Wayland receipt records a configured toplevel that committed a shared-memory buffer. The XWayland receipt records a viewable window on the WSLg X socket. Both used winit/software and exited with status 0.

AT-SPI passed all 11 loading and completed stages on both profiles using the same archive executables. The editor retained focus and exposed the loading description where applicable. The named progress indicators were nonfocusable, and completed empty states exposed `No results`. The first Wayland probe raced the replacement of a temporary stage file. The probe now tolerates its absence between stages, and both clients passed with that change. Physical input, spoken announcements, notification timing, macOS and native Linux outside WSLg remain untested.

The paging regression hides either the control or its parent before publishing a cursor, then shows it again. Chromium requested zero pages while each viewport was hidden and one page after showing it. The browser trace waits for a hidden ComboBox popup and its observer to settle before publishing the cursor. An exploratory run that published during the transition saw one request from the browser portal. The Windows external fixture also held the ComboBox open under a hidden control, advanced the generation while hidden, and tried showing a hidden nested layout in stages. Its `presented` binding follows the containing panes. Both native controls deferred the request while hidden or disabled, resumed the pending generation when shown or enabled, and deduplicated a page that had already been requested.

The scoped trace checks replacement of all current options and retention of a stable row during append. React Stately `dist/private/list/useListState.mjs` can prefer a surviving neighbor from the earlier collection after an active option disappears. The native editable menu clears its invalid active key. Spinner phase and pixel parity are outside this timed comparison. [Large result lists](#editable-result-realization-comparison), [source contract](menus-contract.md#editable-menu-loading)

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --async-loading
cargo build --locked --manifest-path examples/menus-consumer/Cargo.toml
& "$project/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList @(
  '-NoProfile', '-File', "$menus/tools/menu-async-loading/check-uia.ps1", '-Client',
  "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe", '-Output', "$out/windows-uia")
node tools/compare-menu-async-loading.mjs "$out/chromium" "$out/windows-uia"
```

Use the audited Cargo archive to stage `menus-consumer` with `stageFixture` from `tools/distribution/consumer.mjs`. Build the staged fixture with `--locked --no-default-features --features wayland` and `--features x11`. Copy each built executable before changing features. Run each profile through the guarded Linux queue with `protocol` set to `wayland` or `x11` and `client` set to its executable. Use fresh report directories for each run.

```sh
export SLINT_SCALE_FACTOR=1
frame_args=()
if [[ $protocol == wayland ]]; then frame_args+=(--frameless); fi
python3 tools/linux/smoke.py --require-exit --logs "$out/protocol-$protocol" \
  "$protocol" "$client" "$out/behavior-$protocol" --async-loading "${frame_args[@]}"
python3 tools/menu-async-loading/check-atspi.py "$protocol" "$client" "$out/ax-$protocol"
node tools/compare-menu-async-loading.mjs "$out/chromium" "$out/behavior-wayland" "$out/behavior-x11"
```

## Package and generated files

All 27 Rust library tests and six coverage tests passed. The menu token generator reproduced the committed Slint and Markdown files from the two pinned archives. The unified package runner audited the archive and built an isolated external consumer against the extracted crate. The archive retained the Slint imports and Spectrum license. The JavaScript browser fixture remains in the checkout.

```powershell
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture menus-consumer
```

## Windows winit

The Windows 11 build 26200 winit/software run passed all four profiles. It opened the root menu, skipped a disabled row, traversed both descendant levels, restored focus on Escape, activated the overflow menu by pointer, committed Maple in Picker and ComboBox, and activated an inline Autocomplete option. It also verified the composition guard and moved focus to the first enabled root row after the host disabled an open branch. The exact popup geometry and sampled colors matched Chromium. The separate Microsoft Pinyin run exercised real candidates, commit, cancellation and insertion anchoring. [Native input method verification](native-ime-verification.md#windows-microsoft-pinyin)

The review regression run verifies that entering `a`, moving to Apple, then entering `p` clears the active option. Enter restores the empty value without emitting a selection, and one Tab reaches the following input. The ComboBox arrow closes the popup on pointer down and it remains closed on release. Typing `a` from Apple keeps that row focused. Typing `save ` focuses Save as and leaves the menu open without emitting an action. A separate 20-row model fixture moves its focused final row to the front and checks that the row is visible at the top of the viewport.

## Offscreen software renderer

The Windows offscreen run passed all four profiles. It exercised inline Autocomplete keyboard traversal and activation, the synthetic composition guard, and host-driven disabling of an open submenu. Disabling the branch closed its child overlay and focused the first enabled root row without dispatching an action. The trace used directed input to the software renderer.

The settled comparison checks exact root Menu, Picker and ComboBox bounds and sampled colors, including the popup divider and the separate backdrop in the placement cases.

## Fedora WSLg

Fedora 44 built and ran the dedicated Wayland and X11 consumers with winit/software. All four profiles passed in a frameless Wayland window and a decorated XWayland window. Both matched Chromium's exact popup bounds and sampled popup, divider and backdrop colors. The runs include focus restoration, the constrained scroll test and the existing keyboard and model-reorder regressions. The Wayland build excludes X11 and runs without `DISPLAY`. The X11 build excludes Wayland and runs without `WAYLAND_DISPLAY`. An earlier decorated Wayland window disconnected with `Broken pipe`. [Host and compositor](linux-wslg.md)

The stock UI Automation probe on Windows and stock AT-SPI probes on both WSLg protocols passed again with this revision. They checked the role, name, activation, selection, value and focus of the native controls. This rerun covered the stock adapter. [Native accessibility reproduction](menus-accessibility.md)

## Editable result realization comparison

The [editable viewport contract](menus-contract.md#editable-result-realization) follows the locked S2 ComboBox's `Virtualizer` with `ListLayout`. The browser fixture uses the exact S2 1.8.2 lock and Chromium 141.0.7390.37 on Windows. The model has 64 options per section and a disabled first option in each section. The native model applies the workload to both ComboBox and inline Autocomplete.

The native baseline was the audited Cargo archive from `3bfe994` (SHA-256 `81315e9d0aa3f1d05084f60196ba7cac9e5eaa913d0783c1cdfe4c3b4f12160c`). The standalone fixture renders a 640 × 470 software frame and traverses the live Slint item tree under the active results list. This counts instantiated native rows, including section headings. All four archived baseline counts fail the viewport bound of 64. Both baseline sizes were observed offscreen after the large real-window attempt exceeded its observation window. Consumers built from the audited `e6e828a` archive (SHA-256 `5e097aeb88d678131f1fb350f30bd02b639191958cbfb7277e80286b3469179a`) repeated all six viewport cases and reproduced the offscreen counts below on Windows winit and on both Fedora 44 WSLg protocols. The Wayland client committed a shared-memory buffer and the XWayland client mapped a viewable window. Both smoke receipts recorded status 0.

| Options | Logical native rows | Archived rows at open, both controls | Viewport rows at open, ComboBox / Autocomplete | Viewport rows after wheel, ComboBox / Autocomplete |
| ---: | ---: | ---: | ---: | ---: |
| 512 | 520 | 520 | 11 / 12 | 13 / 13 |
| 2,048 | 2,080 | 2,080 | 11 / 12 | 13 / 13 |
| 16,384 | 16,640 | Unmeasured | 11 / 12 | 13 / 13 |

The native viewport was 192 × 320 logical pixels. Down skipped the heading and disabled row. A directly scrolled test retained the active option outside the viewport. A directed wheel event moved the first visible row without reading the source model again. Up from a cleared active key reached the last option, scrolled its item-tree node fully into view, and preserved the logical index exposed by that node through recycling. Reaching the end requested one page and exposed the named append indicator. Enter committed at 512 and 2,048 options. A directed primary press and release committed at 16,384 options. Both controls then narrowed the list to one heading and the matching option. The established [loading trace](#editable-menu-loading-comparison) covers asynchronous replacement and the named empty state through separate platform provider probes.

The pinned ComboBox mounted 15 option nodes at open and after wheel, and 16 after distant keyboard navigation, at both 2,048 and 16,384 options. This DOM count excludes headings. It committed `row-2047` and `row-16383`, the same stable keys as native. Its active descendant was present but clipped during the measured Up/Enter sequence. The browser filtered to one option at 2,048. The 16,384-option grouped filter reproducibly produced React error #185. The S2 Autocomplete export delegates virtualization to the supplied collection. The browser's large-list trace exercises its built-in virtualized ComboBox.

These are single-run native offscreen debug measurements in milliseconds. Open, wheel and filter run from dispatch or model publication to a completed software snapshot, before the tree count. Wheel includes a 205 ms settling wait. Selection runs from directed input through the synchronous action callback. The open samples include model installation and filtering.

| Options | Baseline open, ComboBox / Autocomplete | Viewport open | Wheel | Filter | Select |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 512 | 1,194 / 1,359 | 101 / 137 | 248 / 248 | 58 / 49 | 15 / 6 |
| 2,048 | 17,265 / 17,987 | 305 / 431 | 287 / 315 | 174 / 244 | 56 / 40 |
| 16,384 | Unmeasured | 2,755 / 3,000 | 884 / 783 | 2,093 / 1,261 | 806 / 530 |

The extracted winit/software debug clients reported the following milliseconds at 16,384 options. Each cell lists ComboBox / Autocomplete.

| Client | Open | Wheel | Filter | Select |
| --- | ---: | ---: | ---: | ---: |
| Windows | 4,620 / 4,558 | 2,803 / 3,006 | 1,289 / 1,522 | 616 / 432 |
| WSLg Wayland | 5,119 / 4,257 | 2,714 / 2,696 | 1,169 / 1,339 | 528 / 369 |
| WSLg XWayland | 5,100 / 4,275 | 2,762 / 2,670 | 1,229 / 1,408 | 534 / 367 |

The browser used DOM readiness after scripted input. At 2,048 options it observed 64 ms for open, 9 ms for wheel, 41 ms for filter and 8 ms for select. At 16,384 it observed 44 ms for open, 7 ms for wheel and 20 ms for select. These endpoints establish workload and row counts independently of display presentation.

The source model read counters distinguish realization from filtering. At 16,384 options the open workload read 166,400 source rows across its binding and input steps, wheel read zero, and filtering read 33,280. Larger models still increase host-model work when the collection or query changes.

The later [release model comparison](#editable-model-work-comparison) measures publication and opening as separate steps.

All three archived clients repeated the independent async completions, hidden and restored paging, disabled gating, and the existing loading comparison. UI Automation on Windows and AT-SPI on each WSLg protocol passed all 11 loading and completed states, including editor focus, named progress and the empty text. The Windows probe uses the exact JSON key spelling for PowerShell's ordered hashtable. Windows also passed the four regular menu profiles, four nested menu profiles, both trigger densities and all 56 localized-filter cases. Physical input, physical presentation timing, screen-reader speech, macOS, and Linux outside WSLg remain unmeasured.

Stage `menus-consumer` against the extracted audited Cargo archive with `stageFixture` from `tools/distribution/consumer.mjs` and build from its lockfile. The baseline counting mode also works against the parent archive. Use a fresh directory for each run.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --virtual-rows
& $baseline "$out/baseline" --virtual-baseline-offscreen
& $client "$out/software" --virtual-offscreen
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows", '--virtual-rows')
node tools/compare-menu-virtual-rows.mjs "$out/baseline" "$out/chromium" "$out/software" "$out/windows"
```

On WSLg, use the protocol-specific archive executables and guarded desktop queue described for the loading trace. Run each profile with the same software renderer and scale.

```sh
export SLINT_SCALE_FACTOR=1
frame_args=()
if [[ $protocol == wayland ]]; then frame_args+=(--frameless); fi
python3 tools/linux/smoke.py --timeout 120 --require-exit --logs "$out/virtual-$protocol-receipt" \
  "$protocol" "$client" "$out/virtual-$protocol" --virtual-rows "${frame_args[@]}"
```

## Editable model work comparison

The [model invalidation contract](menus-contract.md#editable-model-invalidation) follows the pinned React Stately ComboBox and React Aria Autocomplete filter dependencies. The external fixture binds its instrumented Slint model to one public control at a time. It records `row_data` and `row_count` calls at the host model and calls to the custom `MenuLogic.visible-rows` override. The fixture uses group headings every 64 options, a disabled option per group, and a named distant option. Each release client uses winit/software at scale 1.

The previous release archive is `e6e828a` (SHA-256 `5e097aeb88d678131f1fb350f30bd02b639191958cbfb7277e80286b3469179a`), with the same menu runtime as the issue's base `62548d5`. The candidate archive is `ad67a64` (SHA-256 `32458fb20ad2146784bb4554fee3be82bb67c7165fb1fd282fc1b97b9f1fc916`). Both extracted packages use the same staged standalone fixture and release lockfile. This trace measures model publication separately from opening the popup. The earlier debug capture combined those operations and bound the same model to both test controls.

At publication the previous Windows client made three matcher calls with the instrumented host callback. The popup, inline list and initial unused submenu slot all received the source model. Empty-key label lookups also walked the source. The candidate forwards the source and query to the active editable presentation, creates submenu slots on demand and skips label lookup for an empty selection. The default projection indexes its stable keys and resolves navigation against indexed rows. Host-provided result models keep observable lookup and on-demand navigation.

| Options | Logical rows | Publish reads, old → new | Query reads, old → new | Same-length disable reads, old → new | Model replacement reads, old → new |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,048 | 2,080 | 10,400 → 2,080 | 4,160 → 2,080 | 10,400 → 2,080 | 10,400 → 2,080 |
| 16,384 | 16,640 | 83,200 → 16,640 | 33,280 → 16,640 | 83,200 → 16,640 | 83,200 → 16,640 |

The same counts apply to both controls, with default and host matching. The comparison rejects the old archive on the single-pass publication bound. Opening and repeated arrow navigation after publication read zero source rows in both revisions. At 16,384 options, accepting the distant option in Autocomplete went from 16,641 source reads to zero. For ComboBox it went from 66,562 to 33,281, including its source label lookup and the resulting query change. A locale change now makes one pass through the model. Query and source changes still rebuild the filtered projection. A custom result model may require a linear lookup for a distant key.

The probe disables a focused row with a write to the same model and checks that Return emits no action. It then renames and reenables the row, replaces the model, and changes the old model while the replacement remains focused. Only the replacement commits. The trace also checks in-place selected-label changes while the ComboBox is closed, a locale change for `ISPARTA`, and a host matcher dependency that can remove the active result without changing the source or query.

The timings run from model publication or directed input to a completed software snapshot, including a 12 ms focus-timer settling interval. Selection also records synchronous dispatch through the action callback. The table shows single release runs in milliseconds at 16,384 options with default matching.

| Client | Control | Publish, old → new | Open, old → new | Four arrows, old → new | Filter, old → new | Action dispatch, old → new |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Windows | ComboBox | 294.0 → 14.2 | 220.9 → 15.2 | 135.4 → 14.8 | 250.3 → 25.1 | 64.7 → 5.8 |
| Windows | Autocomplete | 281.5 → 14.4 | 50.2 → 14.3 | 135.4 → 14.3 | 363.0 → 24.9 | 22.5 → <0.1 |
| WSLg Wayland | ComboBox | 412.6 → 15.4 | 202.0 → 17.3 | 98.3 → 17.4 | 227.7 → 23.8 | 54.7 → 3.9 |
| WSLg Wayland | Autocomplete | 180.7 → 14.6 | 45.8 → 14.5 | 109.5 → 14.5 | 296.3 → 22.8 | 17.0 → <0.1 |
| WSLg XWayland | ComboBox | 396.1 → 14.7 | 195.5 → 15.0 | 101.7 → 14.8 | 228.7 → 23.9 | 55.8 → 4.0 |
| WSLg XWayland | Autocomplete | 182.0 → 14.4 | 41.8 → 14.4 | 107.6 → 14.3 | 282.2 → 22.9 | 17.1 → <0.1 |

All eight cases passed on both archives for each client. The Wayland smoke receipts report a configured toplevel and a committed shared-memory buffer. The XWayland receipts report a viewable X window. Both protocols report status 0. The candidate also repeated the scoped async loading and viewport regressions on all three clients. The stock UI Automation and both stock AT-SPI probes verified native disclosure, item activation, editor input and focus restoration. On Windows the candidate repeated the four regular and four nested menu profiles, both trigger densities and 56 localized-filter cases. Physical display presentation, real-device input latency, screen-reader speech, macOS and native Linux outside WSLg remain unmeasured.

```powershell
# Stage the same menus-consumer fixture with each extracted archive.
cargo build --release --locked --offline --manifest-path "$stage/fixture/Cargo.toml"
& "$project/tools/with-desktop.ps1" -Program $before -ArgumentList @("$out/before", '--model-work')
& "$project/tools/with-desktop.ps1" -Program $after -ArgumentList @("$out/after", '--model-work')
node tools/compare-menu-model-work.mjs "$out/before" "$out/after"
```

For WSLg, build each extracted fixture with the same release options, `--no-default-features` and `--features wayland` or `--features x11`. Use the guarded desktop queue and `tools/linux/smoke.py --require-exit` for each client and the same `--model-work` argument. Use `--frameless` on Wayland. Run the comparison on each pair of fresh report directories.

## Distant option commit lookup

The standalone `--model-work` probe measures source publication, typing and commit separately. It uses the public ComboBox and Autocomplete with 2,048 and 16,384 options, one section heading per 64 options, and the same fixture on both extracted archives. A forwarding probe attributes `row_data` reads to the source key lookup and to filtering. The remaining direct read fetches the current source label. Use the [editable model selection contract](menus-contract.md#editable-model-invalidation) for the pinned S2 and React Stately source.

The base archive is `0eade53` (SHA-256 `b405b8c4471ad945cf775633f54c5445208534fab9697ce892d1da908d64caef`). The candidate archive is `8dec69d` (SHA-256 `7381a4617e12294458d8a395020e215b7da72f4153dc69d16d36f5df4121681b`).

An extracted Windows consumer also compiled the public installer with Rust edition 2018 and Cargo resolver 2, keeping the same Slint 1.19.1 features.

The default filter records source key positions during its existing source read. Each live default projection keeps its index available for lookup. A source notification invalidates the index, and a lookup that precedes the next filter rebuild reads the observed source directly. If the last projection is discarded, the label binding can resume observing the source directly. The index carries positions, while the commit reads the selected row's current source label. An independent custom matcher continues to receive the original live source model and keeps the existing lookup fallback if no default projection indexed it.

The paired behavior trace covers a disabled focused result, a model replacement followed by a notification from the superseded model, and a locale change. Separate selection cases check silent controlled key and text writes, a late selected label after removing the projection, retention of a focused key across a same-length reorder, and dismissal after removal. A host matcher reverses and relabels its visible result rows. The action callback reorders the source and renames the activated option again before acceptance. ComboBox emits selection, action, edit and acceptance in order with the latest source label. Autocomplete emits action and acceptance with its typed query. A Windows build with the lookup index and without its disposal notification retained the empty label for the previously missing selection. The final build picked up the source's `Ordered late` label.

The Windows, WSLg Wayland and WSLg XWayland release pairs observed these source row reads at 16,384 options (16,640 logical rows). Publication and an ordinary query use one pass each for both widgets and matchers. The comparison rejects the old archive on the default ComboBox commit lookup bound.

| Control and matcher | Commit lookup reads, old → new | Commit filter reads, old → new | Direct label reads, old → new | Total commit reads, old → new |
| --- | ---: | ---: | ---: | ---: |
| ComboBox, default | 16,640 → 0 | 16,640 → 16,640 | 1 → 1 | 33,281 → 16,641 |
| ComboBox, independent host matcher | 16,640 → 16,640 | 16,640 → 16,640 | 1 → 1 | 33,281 → 33,281 |
| Autocomplete, either matcher | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |

These single release runs measure the default ComboBox at 16,384 options. The software snapshot endpoint for publication and typing includes the same 12 ms settle in both archives. Return uses synchronous dispatch through the action callback.

| Client | Publication, old → new (ms) | Query, old → new (ms) | Return dispatch, old → new (ms) |
| --- | ---: | ---: | ---: |
| Windows | 14.65 → 14.81 | 25.35 → 25.75 | 5.91 → 4.82 |
| WSLg Wayland | 16.67 → 14.62 | 23.61 → 23.64 | 4.14 → 3.12 |
| WSLg XWayland | 14.54 → 14.37 | 23.89 → 22.84 | 3.88 → 2.53 |

The hardened comparator accepted all three exact archive pairs. Both WSLg protocol receipts recorded status 0, a committed software buffer on Wayland and a viewable window on XWayland. All three candidate clients repeated the bounded viewport and pinned Chromium locale and async traces. The Windows archive also repeated the nested menu profiles. Physical input latency, compositor presentation timing, macOS and Linux outside WSLg remain unmeasured.

```powershell
# Use the same menus-consumer fixture with each extracted Cargo archive.
cargo build --release --locked --offline --manifest-path "$stage/fixture/Cargo.toml"
& "$project/tools/with-desktop.ps1" -Program $before -ArgumentList @("$out/before", '--model-work')
& "$project/tools/with-desktop.ps1" -Program $after -ArgumentList @("$out/after", '--model-work')
node tools/compare-menu-commit-lookup.mjs "$out/before" "$out/after"
node --test tools/compare-menu-commit-lookup.test.mjs
```

The comparison checks both reports against the fixed control, matcher and size matrix. Every phase and finite timing sample is required, along with the exact callback sequence and removed key for each selection scenario.

For WSLg, use the protocol-specific release builds and guarded smoke command from [editable model work](#editable-model-work-comparison). Run both archives with `--model-work` in fresh output directories. Compare each pair using the same script.

## Submenu pointer trajectory comparison

The [pointer travel contract](menus-contract.md#pointer-travel-between-panels) follows the locked S2 and React Aria menu hooks. The browser and standalone fixture share the named input steps in `examples/menus-consumer/src/trajectory-cases.json`. They start positions from the active panel and item rectangles, so the mouse path crosses the same rows with each client's measured placement. The workload uses scale 1, fine input, reduced motion and a 640 × 470 viewport. The 72 ms movement spacing exceeds the reference's 50 ms sample throttle. The idle observations bracket the expiry and delayed hover replay.

The root contains a travel branch, an adjacent action, an alternate branch and a disabled branch. The first submenu contains the distant target. Four profiles exercise an ordinary right placement, an ordinary left placement and a collision flip from either logical direction. Each profile covers diagonal entry and activation, direct sibling movement, a branch switch after entering the child, reversal, exit and re-entry, idle expiry, entering a disabled row and keyboard takeover. The reference samples DOM focus and branch expansion. The candidate samples the native menu's accessible focus delegate, the visible child and action callbacks.

At the first sample after activation, Chromium still reported `Target`, `Alternate` or `Adjacent` as the active element in all 12 activation cases. The native trigger already had focus at that sample. After every browser menu left the DOM and focus held for at least 100 ms across animation frames, `document.activeElement` was the original `Trajectory` button in all 12 cases. The fixture records its DOM identity as `trajectory-trigger` and verifies node identity. The 100 ms threshold defines the settled sample.

Chromium 141.0.7390.37 kept the travel branch across the adjacent row and activated the child target once in all four profiles. An archived Windows consumer from `c0bece4` (SHA-256 `4d0352246905309221539088054e0ec996721ddf50a77a04a7d726c1f0fa8e08`) closed the original branch upon crossing in all four profiles, and the subsequent click produced no target action. Chromium preserved the branch on the first reversing movement and changed focus on the next movement. Crossing the parent and hovering the disabled branch delivered no action.

The standalone consumer used the audited archive at `ca78b90` (SHA-256 `ecf261852c073186908e2129b07815c56ae27a2368520d788363ebdb8bcdb208`). Each profile compared branch, focus and action state through the 32 Chromium sequences and checked trigger restoration after every commit. The comparator rejects an early branch close, incorrect focus, duplicate action, an incomplete settled browser sample and focus on a different element.

| Environment | Observed result |
| --- | --- |
| Windows winit/software | All 32 sequences matched. The five-descendant, trigger-mode, editable virtualization and stock keyboard and pointer suites also passed. |
| WSLg Wayland winit/software | All 32 sequences matched. The five-descendant suite also passed. Both clients presented `wl_shm` buffers in configured Wayland windows and exited with code 0. |
| WSLg XWayland winit/software | All 32 sequences matched. The five-descendant suite also passed. Both X11 windows became viewable through WSLg and exited with code 0. |

Stage the same downstream fixture against the audited package with `stageFixture` from `tools/distribution/consumer.mjs`. Use the prior archive for the baseline and fresh report paths for each run.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --pointer-trajectory
cargo build --offline --locked --manifest-path "$stage/fixture/Cargo.toml"
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows", '--pointer-trajectory')
node tools/compare-menu-pointer-trajectory.mjs "$out/chromium" "$out/baseline" "$out/windows"
```

For WSLg, build the staged consumer twice with `--no-default-features --features wayland` and `--no-default-features --features x11`. Save each binary separately. Run the corresponding client through the guarded Linux desktop launcher, using `protocol` set to `wayland` or `x11`.

```sh
export SLINT_SCALE_FACTOR=1
frame_args=()
if [[ $protocol == wayland ]]; then frame_args+=(--frameless); fi
python3 tools/linux/smoke.py --require-exit --logs "$out/receipt-$protocol" \
  "$protocol" "$client" "$out/$protocol" --pointer-trajectory "${frame_args[@]}"
```

Pass both WSLg reports and the Windows report to the same comparator. The fixture uses directed pointer and key events in actual windows with reduced motion.

## Animated submenu routing comparison

The [animated input contract](menus-contract.md#animated-entry-exit-and-input) uses S2 and React Aria under the same dependency lock as the reduced-motion comparison. The 640 × 470 windows use scale 1 and enabled motion. Four placements cover both physical sides and both collision flips. A fresh native window for each placement tests the first submenu mount without reusing a panel from a previous placement. Each profile crosses to the target during entry, leaves and re-enters during entry, takes over with the keyboard, reopens the child during its exit, clicks at the position of an exiting child, and reopens the root after an action interrupts its exit.

Chromium records frame-time DOM bounds, computed opacity, the hit at the pointer, dispatched input targets and actual active element identity. The native consumer records the positioned surface bounds, cumulative opacity of the visible item-tree layer, enabled row hover, action timestamps and the window's actual focus owner and delegate. Screenshots from one representative re-entry and the corresponding stable frame are written after all input for that path. The input sequence waits for observed presentation and observes trajectory sampling over the hook's 50 ms interval. A separate 100 ms observation verifies that the settled focus holds after restoration or an interrupted close.

The archived Windows baseline has the runtime of `74803fd`, packaged at contract commit `e2df1cc` (SHA-256 `233b81f46611e0f217f2e8b74fdd2eed7c95e683a90b659208310dc69e245fa4`). It opened each newly mounted submenu at full opacity, returned focus to the trigger during the first action sample while exit paint was still visible, and reopened a closing child at its first row. The browser showed partial entry opacity, kept the original focused child row at an interrupted close, and returned to the original trigger after the panels left the DOM. The exiting child remained painted while rejecting clicks. The browser had focus on the document body after a pointer reopened the root during exit. That native build focused the first row. See [root menu reopening](#root-menu-reopening-and-focus-ownership) for the subsequent change and recovery tests.

The updated archived consumer uses `5c8dfb8` (SHA-256 `899b8369907817f45b51adaef2b69de40c2391f5e7c64967843fceb327a2b5a5`). The trajectory uses the ordinary press trigger. Windows also passed the separate trigger-mode suite. This run measured the ordinary trigger only. The [later focus tests](#root-menu-reopening-and-focus-ownership) also exercise context menus and long presses. Sample offsets use each client's monotonic clock, from its action callback to its first sample of a fully closed menu with trigger focus. The software windows were driven with directed input. Physical latency and per-frame timing equivalence remain unmeasured.

| Client | Animated cases | Reduced-motion cases | Action to fully closed trigger sample |
| --- | ---: | ---: | ---: |
| Chromium 141.0.7390.37 | 24 reference traces | 32 reference traces | 222–254 ms |
| Windows winit/software | 24 passed | 32 passed | 200–211 ms |
| WSLg Wayland winit/software | 24 passed | 32 passed | 206–214 ms |
| WSLg XWayland winit/software | 24 passed | 32 passed | 206–215 ms |

Both Wayland runs committed shared-memory buffers in configured windows. Both XWayland runs reported viewable windows. All four WSLg runs exited with code 0. The Windows archive additionally passed stock input and five-descendant menus. The comparator rejected ten modified reports, including missing paths, full opacity on mount, moved panel geometry, a hit on an exiting child, a duplicate action and premature or stale trigger focus.

Run the browser fixture and the same archived downstream consumer with `--motion-routing`, using fresh report directories. Stage `menus-consumer` from the audited Cargo package as described in the [trajectory comparison](#submenu-pointer-trajectory-comparison).

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium-motion" --motion-routing
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows-motion", '--motion-routing')
node tools/compare-menu-motion-routing.mjs "$out/chromium-motion" "$out/windows-baseline" "$out/windows-motion" "$out/wayland-motion" "$out/x11-motion"
node --test tools/compare-menu-motion-routing.test.mjs
```

For Wayland or XWayland, build the staged consumer with the corresponding Cargo feature as in the reduced-motion fixture. Run it through the guarded Linux desktop launcher using `tools/linux/smoke.py --require-exit` and the `--motion-routing` fixture argument. Add `--frameless` on Wayland. Keep both display receipts. Run `--pointer-trajectory` separately to verify the original reduced-motion paths.

## Root menu reopening and focus ownership

The [root reopening contract](menus-contract.md#root-menu-focus-on-reopening) uses a four-row command menu with a disabled row and focusable controls before and after the trigger. The scale-1 viewport is 640 × 420 with motion enabled. `--reopen-focus` exercises 66 traces. Each trigger reopens after a fully finished exit and begins a second activation while an actual exit is partially painted. Ten paths cover arrow navigation, activation, dismissal, direct Enter and Escape, Tab recovery with follow-up navigation, hover recovery, a direct row click and an F2 shortcut. Two host paths move focus in the action callback and after logical close. The browser records active element, highlighted item and row tab stop separately. The native window records its real focus owner, accessibility delegate, public active key and key events reaching the host scope. Both record callbacks and 100 ms of settled focus observations.

| Scenario | Locked Chromium 141.0.7390.37 | Native behavior |
| --- | --- | --- |
| Ordinary or context reopen during exit | Document body owns focus and Bravo is the old row tab stop. Arrows, Enter, Escape and F2 leave the menu unchanged. Tab moves to Bravo. Hover Alpha and a direct click also recover row input. | The menu panel owns focus with no active row and consumes keys before they can reach the host. The ignored keys, Tab recovery, hover and click have the same menu and action outcomes. |
| Ordinary or context reopen after exit | The new panel starts without an active row. Directional navigation and Escape work immediately. Direct Enter leaves the menu open. | The panel and keys have the same initial states and actions. |
| Long press, begun during exit or after exit | The outgoing panel is gone by the end of the hold. Alpha owns focus, Down skips the disabled row to Bravo, and Up wraps to Charlie. | The new presentation has the same row focus and actions. |
| Tab from a fresh menu | The menu retains focus on its panel or initial row. | At `4f5876b`, Tab closed the popup and focused the following host control. The [command popup Tab comparison](#command-popup-tab-comparison) covers the correction. |
| Host focus while the menu closes | Focus directed to the host from the action callback is blocked while the menu is still active. After logical close, an actual transfer to the host survives the exit. | Programmatic host focus succeeds in both paths and stays there after exit, without another callback. |

The baseline runtime at `8c3ed45` selected Alpha on an ordinary pointer reopen, so direct Enter committed Alpha. The baseline context and long-press modes gave trigger focus back while the exit was still visible and overrode host focus from the action callback. The updated native menu keeps its actual row focus during the animated action exit when it still owns focus. Reopening releases the pending restoration. The comparator checks the baseline failures, the retained row and all demonstrated recovery paths, action order, actual native focus and sustained ownership. It also checks that an ignored key press or release during the interrupted reopen does not reach the fixture's ancestor shortcut handler.

The baseline archive was packaged at `03e42b4` with the runtime from `8c3ed45` (SHA-256 `4d642c777a94334cc54032111ed272dd4d8eedbf05732b42cd91015ee87be6c8`). The updated archive was built at `4f5876b` (SHA-256 `b417e7e466468c95f8542fd2c2241530740b2f73954d81a05990c6b4e53f28e3`). Two independent Chromium runs reproduced the same recovery outcomes. The comparator rejected 13 damaged copies of the Windows archive report, including an ignored key that navigates, a wrong retained row, a host shortcut leak and an unexpected action.

| Archived consumer | Reopen and host focus | Animated submenu routing | Reduced-motion trajectory |
| --- | ---: | ---: | ---: |
| Windows winit/software | 66 passed | 24 passed | 32 passed |
| WSLg Wayland winit/software | 66 passed | 24 passed | 32 passed |
| WSLg XWayland winit/software | 66 passed | 24 passed | 32 passed |

The three Wayland runs committed shared-memory buffers in configured windows. The three XWayland runs reported viewable windows. All six exited with code 0. The archive also passed the Windows five-descendant, trigger-mode and stock consumer checks. The original interrupted recovery assertions cover forward Tab. The comparison below adds reverse Tab. System shortcuts outside the application event path remain unmeasured.

Stage `menus-consumer` from the audited Cargo archive in a clean directory. Run both clients with `--reopen-focus`, and use the same guarded Windows and WSLg launchers as in the [animated comparison](#animated-submenu-routing-comparison). Replay the historical archive with the comparator at `4f5876b`. The current comparator uses the Tab outcomes described below.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium-reopen" --reopen-focus
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows-reopen", '--reopen-focus')
node tools/compare-menu-reopen-focus.mjs "$out/chromium-reopen" "$out/windows-baseline" "$out/windows-reopen" "$out/wayland-reopen" "$out/x11-reopen"
node --test tools/compare-menu-reopen-focus.test.mjs
```

For WSLg, build the Wayland and X11 fixture executables from the same extracted archive, then use the matching display receipt from `tools/linux/smoke.py --require-exit`. The input probe directs mouse and keyboard events to the Windows or WSLg window. Physical touch, pen and platform timing outside these software windows remain unmeasured.

## Command popup Tab comparison

The [Tab contract](menus-contract.md#tab-within-a-command-popup) follows the locked S2 1.8.2 menu and React Aria 3.53.1 `useSelectableCollection.mjs` and `FocusScope.mjs`. The scale-1, 640 × 420 fixture runs with motion enabled in Chromium 141.0.7390.37. It exercises ordinary pointer, secondary context, pointer long press and Arrow Down from a focused trigger. For each opening it tests the initial focus, a focused root row, a focused child row, all-disabled rows, an empty collection and a transfer to the host during exit. For ordinary and context activation it also tests a genuine partially painted exit followed by a reopen, separately for each Tab direction. The 28 traces record the actual active element or native focus item, logical open and child visibility, paint progress, actions and host key dispatch. The Chromium capture also records root row tab stops and the order and flags of document key events.

| Situation | Locked Chromium and updated native behavior |
| --- | --- |
| Fresh command popup | Ordinary and context activation focus the panel. Long press and keyboard activation focus Alpha when a row is available. Empty and all-disabled menus focus the panel. Tab, Shift+Tab and both repeats keep the same focus and emit no action. |
| Focused row or child popup | The current row and open panels survive both Tab directions and repeats. Escape returns from the child to Branch, then from the root to the trigger. |
| Ordinary or context reopen while exiting | The first Tab in either direction restores the prior Bravo row, its repeat leaves Bravo focused, and Down reaches Charlie. Escape restores the trigger. Only the original Bravo selection emits an action. Before recovery the browser focuses the document body and the native window focuses its panel without an active key. |
| Host focus during exit | After keeps focus while the popup finishes closing. Shift+Tab then reaches the trigger through host traversal. The host receives the key and the only action is the earlier Bravo selection. |

The browser Tab events reach the document listener without a prevented default. They do not reach either adjacent host control while the menu owns focus. The native popup consumes both directions to prevent its window focus traversal from taking over while it owns focus. The comparator checks the host transfer separately. The original Windows archive at `fc0cc1c` (SHA-256 `974de5c948b8f293abdcce74ccc89d06b3bab3b6d6ff2efdce168c8322149389`) closed each of the four fresh openings on Tab, focused After and dispatched the key to the host. In both interrupted modes Shift+Tab left the original recovery waiting and Down still did nothing.

Both clients return to the trigger after Escape finishes. In the two Chromium runs the sample after two animation frames still showed the closing panel with focus on its previous panel or row. In the historical `faa0658` archive the native window returned focus to the trigger at logical close. The current comparator checks the retained focus described in the [Escape focus comparison](#command-popup-escape-focus-comparison). Use the comparator at `e220b75` to replay the historical archive.

The external consumer used the audited archive built at `faa0658` (SHA-256 `2e6e963bb1eb4b176359fbe7932f51edfe7cdecc6175e002827f6025d73b2fc0`). Every native client passed the Tab and reopen comparisons against both respective Chromium captures.

| Archived consumer | Tab paths | Reopen and host focus | Animated submenu routing | Reduced-motion trajectory |
| --- | ---: | ---: | ---: | ---: |
| Windows winit/software | 28 passed | 66 passed | 24 passed | 32 passed |
| WSLg Wayland winit/software | 28 passed | 66 passed | 24 passed | 32 passed |
| WSLg XWayland winit/software | 28 passed | 66 passed | 24 passed | 32 passed |

The Wayland receipts show configured windows with committed shared-memory software buffers. The XWayland receipts show viewable software windows. Both sets record exit code 0. All three clients also passed the five-descendant and stock consumer runs. These checks include Picker dismissal on Tab and traversal from the ComboBox editor to Autocomplete. The Windows trigger-mode and offscreen runs passed as well.

Run the fixture with the same clean archive staging and desktop guards as the root reopening comparison.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium-tab" --tab-cycle
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows-tab", '--tab-cycle')
node tools/compare-menu-tab-cycle.mjs "$out/chromium-tab" "$out/windows-baseline-tab" "$out/windows-tab" "$out/wayland-tab" "$out/x11-tab"
node --test tools/compare-menu-tab-cycle.test.mjs
```

The Linux smoke launcher uses the matching Cargo feature and `--require-exit` with `--tab-cycle` passed to the consumer. Add `--frameless` for Wayland. Tests reject a focus jump, an extra action, host dispatch while the popup holds focus, a missing browser repeat, a missing state and an unknown trigger mode. The comparator also rejected eight damaged copies of the actual native and browser reports. Input is directed to the displayed application window. Physical keyboard autorepeat, system shortcuts and physical touch remain untested for this comparison.

## Command popup Escape focus comparison

The [Escape contract](menus-contract.md#escape-and-root-focus-restoration) uses S2 1.8.2, React Aria 3.53.1 and React Aria Components 1.22.1. The 640 × 420, scale-1 fixture records 26 paths in Chromium 141.0.7390.37 and in the external native consumer. It opens commands by ordinary press, secondary release, pointer hold and Arrow Down from the focused trigger. An early keydown is captured only while the popup actually holds focus and has opacity between zero and one. The settled entry cases observe full opacity after entry. The fixture records logical open changes, actual focus, child presentation, applied opacity and repeated input. Browser samples include animation frames and focus events. Native samples inspect the real winit focus item and visible surface while the event loop advances.

| Situation | Observed behavior |
| --- | --- |
| Escape during entry or from a settled menu | One close callback, no action. The native popup and Chromium retain the focused row or panel as long as the exit is visible. The trigger receives focus when the exit finishes. |
| Held Escape | The repeat leaves the same dismissal pending. With a child open, the first press restores focus to Branch and the repeat leaves the root open. A new press closes the root. |
| Focus change from the close callback | Chromium's focus scope retains Bravo when the callback requests After. On native the callback starts with Bravo focused and the native host successfully moves to After. After remains focused when the exit ends. |
| Host focus during exit | Both clients keep After after a successful move during a partially visible exit. |
| Ordinary or context reopen during exit | The reopen invalidates the old return. In the browser the document owns focus before recovery. Native assigns focus to the panel while gating navigation. Escape leaves the reopened presentation intact until Tab recovers Bravo. The next Escape runs its own close and returns focus after its own exit. |
| Reduced motion | Chromium with `prefers-reduced-motion: reduce` still painted the exit in this S2 fixture. Native with `reduced-motion: true` restored focus at logical close and hid immediately. |

The Windows baseline uses the menu runtime from `e13aa2b` (archive SHA-256 `a9b0ef5ea173fc2b2c0a5855a39c94d75066e55138b8a78d471177a1e7dbb2cb`). All four trigger modes focused the trigger immediately after Escape during entry and after entry, with the outgoing popup still visible. The native close callback began after that premature return. The audited candidate archive is from `8d7b79d6` (SHA-256 `1610d01867f99470dc01b5b5597064c34df4ea999bea4dc99e9c11d42370db1e`). The external fixture at `648ff60` supplies the same actual-focus condition for the baseline and candidate reduced-motion probes. The external fixture is a development tool.

S2 `src/Popover.tsx` specifies 200 ms CSS transitions for opacity and translation. In the early-entry Chromium traces the close reverses the active transition from an opacity near 0.071, and the first trigger-focus sample comes about 13–19 ms after Escape. The earlier native archive at `8d7b79d6` still ran a full 200 ms transition. Its first trigger-focus sample came 201–210 ms after early Escape except for one Wayland pointer sample at 286 ms. Use the [earlier comparator](https://github.com/recelilious/chrovelleaf/blob/d87970e181d858f7a6cf5438f97f90136f69c82e/tools/compare-menu-escape-focus.mjs) for those historical reports.

The preliminary browser runs could hit a warm-up frame and leave a transparent DOM panel in the capture. The final stable-entry probe checks the preceding animation as well as full opacity. The preliminary native reduced-motion probe also exposed the gap between immediate visibility and focus assignment. The final path observes actual popup focus before sending Escape.

| Archived consumer | Escape paths | Tab paths | Reopen and host focus | Animated submenu routing | Reduced-motion trajectory |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows winit/software | 26 passed | 28 passed | 66 passed | 24 passed | 32 passed |
| WSLg Wayland winit/software | 26 passed | 28 passed | 66 passed | 24 passed | 32 passed |
| WSLg XWayland winit/software | 26 passed | 28 passed | 66 passed | 24 passed | 32 passed |

Both Chromium Escape runs yield the same compared outcomes. The comparator rejected ten altered copies of the observed reports, including early restoration, transient and persistent focus changes after host transfer, an unexpected action, missing repeat evidence and a missing second dismissal. Wayland reports configured windows with shared-memory software commits. XWayland reports viewable software windows. All 14 WSLg runs exited successfully. The five-descendant and stock fixtures passed on all three clients. The Windows trigger-mode checks also passed.

### Escape during entry

With the [shortened reversal](overlays.md#reversing-an-anchored-transition) in archive `665ef2f8`, all three clients passed 26 Escape and 28 Tab paths against two Chromium recordings. The following ranges cover four ways of opening a command menu in an already running window. The starting opacity depends on the instant of keydown.

| Client | Opacity at Escape | Escape to first trigger focus |
| --- | --- | --- |
| Windows 11 | 0.013–0.137 | 10.4–32.5 ms |
| WSLg Wayland, frameless | 0.028–0.156 | 10.8–45.7 ms |
| WSLg XWayland | 0.010–0.146 | 10.7–31.2 ms |

For each early keydown the comparator checks the first hidden frame against 200 ms times the observed opacity, allowing 50 ms for dispatch and sampling. It rejects the previous full-duration Windows trace. The separate controlled clock checks the transition endpoint within 2 ms.

The native fixture also records the first press in a new window as `startupPress` and checks its focus and callback order separately. The first hidden sample came after 11.3 ms on Windows, 168.4 ms on Wayland and 38.0 ms on XWayland. The [first-frame comparison](#when-escape-precedes-the-first-wayland-frame) separates this startup interval from a reversal in an already mapped window.

Stage the external `menus-consumer` fixture from the archived crate. Use the guarded desktop runners and software rendering at scale 1.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium-escape" --escape-focus
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @("$out/windows-escape", '--escape-focus')
node tools/compare-menu-escape-focus.mjs "$out/chromium-escape" "$out/windows-baseline-escape" "$out/windows-escape" "$out/wayland-escape" "$out/x11-escape"
node --test tools/compare-menu-escape-focus.test.mjs tools/compare-menu-tab-cycle.test.mjs
```

For the WSLg runs, pass `--escape-focus` to the client under `tools/linux/smoke.py --require-exit`. Use `--frameless` on Wayland. The comparator exercises actual focus throughout visible exit, the callback order, repeat flags and host ownership. The input path uses window-directed events. Physical autorepeat, platform shortcuts, screen reader announcements during exit and touchscreen dismissal remain unmeasured in this fixture.

### When Escape precedes the first Wayland frame

The test can send a key before the operating system could deliver one to the window. The diagnostic sends the same pointer press and Escape twice. It sends the first Escape as soon as the menu has focus and nonzero opacity. The second press must follow the first compositor callback, and the second Escape must interrupt entry. The diagnostic records the first hidden sample with focus back on the trigger.

On Fedora 44, the packaged winit/software client used a 640 × 420 logical window at 1×. The [archive revision](https://github.com/recelilious/chrovelleaf/commit/e890067098f33a838d760e2cead52a997c792667) had SHA-256 `ce5cbd76d1ab9b872f2440efc83d08793d0857c12249b65a50329d0e042bbfa5`. Each run started a fresh debug process. The table reports elapsed time from Escape to the first hidden sample, in milliseconds.

| Wayland environment | Runs | Startup opacity at Escape | Startup | After first callback |
| --- | ---: | ---: | ---: | ---: |
| WSLg, frameless | 5 | 0.060–0.080 | 182.0–216.1 | 10.5–14.2 |
| Weston 15.0.1 headless, frameless | 3 | 0.999–1 | 201.0–209.8 | 12.5–13.2 |
| Weston 15.0.1 headless, decorated | 3 | 1.000 rounded | 199.9–207.7 | 10.8–15.5 |

In all five WSLg runs the startup Escape preceded creation of the top-level surface. The first hidden sample followed the first buffer commit and preceded its callback. A single 180–215 ms sampling gap covered almost the entire interval. On private Weston the initial **press** also preceded surface creation, but Escape arrived at nearly full opacity. In five cases it came after the first buffer commit, and in one it came just before that commit. The first hidden sample always followed the callback. Similar elapsed times therefore describe different starting states.

The 26-path Escape suite also passed on Windows, frameless WSLg Wayland and decorated private Weston against both Chromium recordings. Its four early-entry paths still require partial opacity. Only the additional first-focus diagnostic admits a fully opened menu. A callback confirms compositor progress. Physical presentation, system input latency and decorated WSLg remain unmeasured here.

Build the staged menu consumer with `--locked --no-default-features --features wayland`. Run the following in Fedora through the [desktop guard](desktop-tests.md), with `client` set to its executable and `out` to a fresh absolute directory outside `/tmp`. The shared WSLg session uses a frameless window. Only the isolated server runs the decorated case.

```bash
export SLINT_SCALE_FACTOR=1
python3 -B tools/linux/smoke.py --require-exit --require-live-frame --timeout 35 \
  --logs "$out/projected/trace" wayland -- "$client" "$out/projected" --escape-startup --frameless
python3 -B tools/linux/isolated.py --require-exit --record-receipt --timeout 35 \
  --logs "$out/private/trace" wayland -- "$client" "$out/private" --escape-startup --frameless
python3 -B tools/linux/isolated.py --require-exit --record-receipt --timeout 35 \
  --logs "$out/decorated/trace" wayland -- "$client" "$out/decorated" --escape-startup
node tools/compare-menu-startup.mjs "$client" "$out/projected" "$out/private" "$out/decorated"
```

The verifier matches the executable hash, connection, configured surface, first shared-memory buffer and callback to the client log. It orders protocol events and fixture markers on the same stream. Elapsed times come solely from the application's monotonic clock. Redraws after the comparison allow the smoke harness to confirm a live renderer.

## Outside presses and drag releases

The [boundary contract](menus-contract.md#outside-presses-and-drag-releases) covers one open command menu in a 640 × 420 host at scale 1. The fixture opens with a click, a key, a context click or a long press. It records focus, popup visibility, opacity, actions, close callbacks and host button activations separately at press, release, partial exit and rest.

| Gesture | Measured outcome |
| --- | --- |
| Press outside, release over Alpha | Alpha fires once before close. Bravo keeps focus through the exit. |
| Press Alpha, release outside | No action fires. The popup stays open on Alpha. |
| Release on padding or a disabled row after pressing outside | The popup closes without an action. Pressing and releasing on the disabled row keeps it open. |
| Click outside or on the covered trigger | The shield consumes the click. A second click on After during exit activates it once and keeps its focus. |
| Right-click outside | The context menu closes on button down. The other three modes stay open. |
| Click outside a submenu | The whole chain closes. Chromium left focus on the document body in both runs. Native focus moved from the child to Branch during exit and then to the trigger. |

Chromium also moved focus to the document body during an ordinary outside press. The native window kept its focused row. An explicit native host focus transfer before dismissal or in the close callback survived exit. Chromium's modal scope blocked those two transfer attempts. The comparator checks the observed owner on each client.

The Windows baseline at `e8900670` failed 22 of 30 paths, including all four missing drag-in actions and early focus restoration. The consumer at `83b76f50` used the audited archive with SHA-256 `ac5e814f8de39f7b48d92ed5f77d5438a6bbbd275256a35bbf9c9d245472d90f`. Two independent reference runs used S2 1.8.2 in Chromium 141.0.7390.37.

| Archived winit/software client | Boundary paths | Escape | Tab |
| --- | ---: | ---: | ---: |
| Windows | 30 passed | 26 passed | 28 passed |
| WSLg Wayland, frameless | 30 passed | 26 passed | 28 passed |
| WSLg XWayland | 30 passed | 26 passed | 28 passed |

All six Linux receipts matched their client binary and recorded exit code zero. Wayland committed shared-memory buffers and received frame callbacks. XWayland reported viewable windows owned by the client process. Windows also passed the 66 reopen traces, both trigger densities and four five-level navigation profiles.

### Reproduce the boundary comparison

Use the staged external `menus-consumer` executable as `$client`, the checkout as `$project` and a fresh output directory as `$out`. Run from the checkout with the pinned reference dependencies installed.

```powershell
$env:SLINT_SCALE_FACTOR = '1'
node reference/menus.mjs "$project/reference" "$out/chromium" --outside
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows", '--outside')
node tools/compare-menu-outside.mjs "$out/chromium" "$out/windows"
node --test tools/compare-menu-outside.test.mjs
```

For WSLg run the Wayland and X11 builds in turn under the [desktop guard](desktop-tests.md) through `tools/linux/smoke.py --require-live-frame --require-exit`. Pass the output directory and `--outside` to each client, plus `--frameless` on Wayland. Append those two output directories to the comparison command. The probes direct events to the window. Physical touch, pen input, dragging into a child surface and cancellation across windows remain untested here.

## Captured mouse releases into an open child

The [submenu release contract](menus-contract.md#captured-mouse-releases-with-an-open-submenu) uses the locked S2 1.8.2 MenuTrigger and SubmenuTrigger with React Aria 3.53.1. The Chromium 141.0.7390.37 fixture uses the same 640 × 420 window and scale-1 fine-input profiles as the outside-press comparison. Open the root by press, Arrow Down, secondary release or a pointer hold. Enter Branch by keyboard and wait for its child to finish entering. The fixture measures each panel before directing a press and release. It records both logical open states, both painted surfaces, actual focus, host clicks and callback order. Chromium records the pointer event targets and intervening animation frames.

| Gesture with the child already open | Locked Chromium outcome |
| --- | --- |
| Shield press to an enabled child or parent row | The child remains open while held. The released key fires once before the root close callback. Child first retains focus through the painted exit and the trigger regains focus after it. |
| Shield press to a disabled row, either panel's padding or the gap | The whole chain closes without an action. The child keeps focus through exit after focus containment has resumed. |
| Shield press to the already open Branch | Both panels stay open on Child first. The release produces no command action. |
| Child last press to the shield | Both panels remain open on Child last. The release cancels activation. |
| Quick stationary shield click | Both panels close. Browser focus remains on the document body. Native retains the established Branch-to-trigger fallback for that case. |
| Shield press held for 320 ms or dragged to a different outside point | The browser recovers the child focus before dismissal. The child keeps focus through exit and ultimately returns to the trigger. |

Two independent Chromium runs reproduced all 45 paths, including the held and reverse-held cases. The stationary quick releases occurred 3.3–4.4 ms after down. The stationary held samples occurred 326–340 ms after down and had already regained child focus before release. The comparator checks the actual focus at pointerup in addition to the sampled interval. These are directed software measurements.

In the Windows baseline, an enabled destination in the child or parent emitted no action, and release onto the expanded Branch closed the chain. That archive used the runtime state at `853c6064` with SHA-256 `4925d03e2b5a12a88cde951e8c850ba0c8fe7c000b126b3e9ace7c1771abe9f3`. The audited candidate was built at `b2ee2404` with SHA-256 `3a7559b290feab9b0cdc618bfd482f291eb7a9694171ccd47947ba6fc2140749`. The native fixture additionally checks a command with the never-close policy, a multiple-selection command with selection dispatched before action, and a parent action whose callback successfully transfers focus to the host.

| Archived consumer | Submenu release | Native policy | Outside | Escape | Tab | Five-descendant fixture |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Windows winit/software | 45 | 3 | 30 | 26 | 28 | 4 profiles |
| WSLg Wayland winit/software | 45 | 3 | 30 | 26 | 28 | 4 profiles |
| WSLg XWayland winit/software | 45 | 3 | 30 | 26 | 28 | 4 profiles |

The Wayland receipts record configured frameless windows, shared-memory software buffers and compositor frame callbacks. The XWayland receipts record viewable software windows. The comparator rejected ten altered real reports, including an early child close, a substituted action, a disabled action, loss of focus and an unexpected host click.

Stage `menus-consumer` from the archive and run each displayed client using the desktop guard.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --child-release
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows", '--child-release')
node tools/compare-menu-child-release.mjs "$out/chromium" "$out/windows-baseline" "$out/windows" "$out/wayland" "$out/x11"
node --test tools/compare-menu-child-release.test.mjs
```

On Fedora use the existing WSLg launcher and `tools/linux/smoke.py --require-live-frame --require-exit`. Pass `--frameless` to the Wayland fixture. Use the same archive for each build. The traced input is directed within the displayed window. Physical mouse capture across top-level windows, touch, pen, macOS and native Linux compositor sessions remain unmeasured in this comparison.

The displayed input sequence opens one child level. A separate offscreen run of the extracted Windows package calls the installed native `MenuLogic` callback with three overlapping pane bounds and a retained fourth slot. All nine cases passed. They check that the deepest open pane receives an overlap, that closed slots drop out of the search, that shared right and bottom edges fall through to an underlying pane, that left and top edges are included, and that an empty depth produces no child hit. This probe verifies the pane lookup in isolation.

An additional `--motion-routing` diagnostic exercised an ordinary click on a child before its entry settled. Both Windows archives missed the final trigger focus in `cross-commit` for all four placements. Focus became empty while the root was still visibly exiting after the child disappeared. The keyboard-takeover case restored the trigger in all four placements on both archives. The captured-release comparison above begins with a fully painted child.

```powershell
& $client "$out/pane-hit-test" --child-release-hit-test
```

## Focus after an interrupted child action

Click **Target** while the submenu is still opening. Its shorter return trip can leave the parent visible after the child disappears. In the [pinned S2 reference](../README.md#adobe-spectrum-2-sources), Chromium 141.0.7390.37 briefly focused the document body in all four placements. It returned focus to the trigger after the parent closed. Some runs also visited the parent row in between.

The previous archive at `b2ee2404` lost the trigger return in all four placements on Windows, WSLg Wayland and WSLg XWayland. The target action still fired once. A native cascade now holds focus without an active row for the rest of the exit. If a host field takes focus or the menu reopens, the pending return is canceled.

Use the [animated routing commands](#animated-submenu-routing-comparison) with the consumer in this checkout. The archive at `5e6a8e48` has SHA-256 `aeb601b336cf79887e70ad28fb02a04a5b764cff2154621b75e40fd22c03a871`. Keep the reference and stock baseline directories separate from the new candidate reports.

| Check per client | Windows 11, WSLg Wayland and WSLg XWayland with winit/software |
| --- | --- |
| 24 animated routes | All matched the reference assertions. Each interrupted child click left at least one sample with just the parent visible. Focus returned after it disappeared. |
| 8 native host transfers | The test focused **Next field** while both levels were fading or while just the parent remained. The field kept focus through dismissal and for at least 100 ms afterwards. |
| Other input paths | 45 paired child releases, three native policies, 30 root boundaries, 26 Escape paths, 28 Tab paths and five levels of keyboard and pointer navigation passed. |

Each Fedora 44 client ran all six suites from its own executable. The 12 WSLg records matched the two executable digests and verified exit code 0. The frameless Wayland windows committed shared-memory buffers and received compositor frame callbacks. The XWayland windows were viewable.

The host transfers use a programmatic focus request. They do not establish physical input latency or browser focus equivalence during the exit. The comparator rejected 12 altered Windows reports, including early trigger focus, a missing parent-only interval and a changed host field.

## Held mouse drag through three panels

Two independent runs of locked Chromium 141.0.7390.37 exercised 30 paths at 640 × 420 with motion enabled. Each path moves across the root, child and grandchild bounds, with rightward and leftward cascades and a right-edge collision that flips the first submenu. The fixture records the actual pointer-up receiver and the active element on both sides of release. It waits for a real hit on Inner when the safety corridor temporarily puts the branch behind the underlay. The quick root-to-leaf path uses the pre-close row coordinates when the descendants disappear.

The unchanged Windows archive from the runtime at `d6906af3` (SHA-256 `601176d954c8b15ca35524af13fc22b1437ee4bbfe7db6b8bb61d13c0804ea70`) disagreed in 18 paths. A held mouse starting on the shield or ordinary trigger could not grow the two descendant panels. Moving from a pressed grandchild to Alpha failed to commit Alpha. The old path retained Grand first focus when it released over the enabled grandchild, and delayed trimming the descendants until the ancestor command closed the root.

Both growth origins reach the leaf and commit `grand-last` once before the root close. With motion enabled, an enabled release on the preopened stack keeps the command focused through the first exit sample and restores the trigger when the popup finishes. Growth exits end with the browser document body or the native window without a focused Slint item. A disabled leaf and outside release from the underlay close without an action. Releasing over the expanded branch and leaving from a pressed leaf without hitting another command retain the open stack. A separate native path checks a host field that takes focus in the action callback and retains it during exit.

The corrected source archive was built at `c3a879b9` with SHA-256 `5fb88e82a957c4474ae39c7d7e132a7435dfaa11a6c4bbf3b33e45688a65f42d`.

Native focus stays on the current menu surface at the initial underlay press, where Chromium temporarily reports the body. The native ordinary trigger transfers focus on the next update, while Chromium's first returned sample already focuses the popup. On the rapid root-to-leaf path, native hover reaches Alpha and trims the descendants before mouse down. Chromium trims on mouse down. Both have the same remaining path, keep Branch focused and emit no action on release. The comparator records the latter distinction explicitly.

The reduced-motion run asserts Chromium's `prefers-reduced-motion: reduce` media query and explicitly sets native `MenuTrigger.reduced-motion`. The 21 paths that close the root keep their exit paint and menu focus in the pinned browser. The native override clears the paint at release and immediately moves focus to the trigger or clears the focused Slint item, according to the path. The surviving levels, callbacks and settled focus agree in all 30 paths. The native host transfer still leaves focus on After. The comparator checks each immediate paint and focus policy separately.

| Standalone client | Normal motion | Reduced motion |
| --- | ---: | ---: |
| Windows winit/software | 30 paths + host transfer | 30 paths + host transfer |
| WSLg Wayland, frameless winit/software | 30 paths + host transfer | 30 paths + host transfer |
| WSLg XWayland winit/software | 30 paths + host transfer | 30 paths + host transfer |

All three clients also passed 45 one-child comparisons and three native selection and focus cases, 30 outside paths, 26 Escape paths, 28 Tab paths, four five-descendant keyboard and pointer profiles, and 24 animated routing paths with eight host focus transfers. The Wayland logs include a configured toplevel, a committed software buffer and a compositor frame callback. The XWayland logs confirm a viewable X window.

One XWayland rerun failed to obtain grandchild focus during its first keyboard setup, before the drag began. The fixture now waits for native window activation before preparing menus and records that state. The rejected run is retained with the local evidence.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --deep-drag
node tools/check-consumer-package.mjs --audit --save-archive "$out/candidate"
tar -xf "$out/candidate/chrovelleaf-0.1.0.crate" -C "$out/candidate"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "menus-consumer", process.argv[1], "chrovelleaf-0.1.0");' "$out/candidate"
cargo build -j2 --offline --locked --manifest-path "$out/candidate/fixture/Cargo.toml" --target-dir "$out/candidate/target-windows"
$client = "$out/candidate/target-windows/debug/chrovelleaf-menus-consumer.exe"
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows", '--deep-drag')
node tools/compare-menu-deep-drag.mjs "$out/chromium" "$out/windows" "$out/wayland" "$out/x11"
node reference/menus.mjs "$project/reference" "$out/chromium-reduced" --deep-drag-reduced
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $client -ArgumentList @("$out/windows-reduced", '--deep-drag-reduced')
node tools/compare-menu-deep-drag.mjs --reduced-motion "$out/chromium-reduced" "$out/windows-reduced" "$out/wayland-reduced" "$out/x11-reduced"
node --test tools/compare-menu-deep-drag.test.mjs
```

Build the staged consumer from the extracted Cargo archive. Use the project Linux guard and run `tools/linux/smoke.py --require-live-frame --require-exit` for the Wayland-only and X11-only clients. Pass `--frameless` to the Wayland fixture. Chromium uses Playwright mouse input. These native traces use directed in-window Slint events in real displayed windows. Physical mouse input, cross-window cancellation, pen, touch, macOS and Linux outside WSLg remain unmeasured here.

## Windows mouse queue and capture

### Single-window runner after Preview 8

The [startup helper](menus.md#windows-host-capture-integration) was exercised from the stock crate built at `533377c8` (SHA-256 `cc8d6bbce61d7d14f34c98950ab5cf9c72ba77c42f62d02dc37b8f2bb43ee19f`). Windows 11 x64 build 26200, winit/software, scale 1, 640 × 420. The consumer ran the 12 queue paths twice with the capture feature. Both interrupted returns emitted zero commands. Each normal leaf and ancestor release emitted one action. The peer accepted independent installation, drop and reinstall, and destruction during dispatch. The driver restored the foreground window, cursor, buttons, keys and DPI context. Earlier interrupted attempts lost foreground ownership and are excluded.

Use `tools/check-menu-windows-capture.ps1` with `-BridgeCaptureLoss -Repeats 2` and the archive under test. The comparison reads `open` and `child` for logical state. The `levels` array measures enabled providers, which follow mounted paint on the current command surface through exit. The comparator checks their removal and trigger focus after settling. The capture adapter still uses the same [Win32 and React Aria rules](menus-contract.md#windows-capture-and-cancellation). This rerun covered the new runner in one process. Existing stock, Chromium and separate-process results below refer to their own revisions.

For the startup error path, build the `windows-menu-startup` example in the staged menus consumer with `--features windows-menu-capture-integration`. Run it with `SLINT_BACKEND=winit-software` through the [desktop guard](desktop-tests.md). It preinstalls a registration, then checks that the runner returns `AlreadyExists` and hides the window. This check passed with the same archive.

### Earlier per-window registration checks

Two locked Chromium 141.0.7390.37 runs revisit the 640 × 420 three-panel command menu. The real DOM release lands on Grand last, Alpha, Grand disabled, Inner, the Inner panel's padding or the document body. Grand last and Alpha emit a single action before close. A disabled or padding release and a release on the body after pressing the underlay dismiss without an action. Inner and a drag from a command onto the body retain the path. The comparison checks action order, immediate and settled focus and actual release target.

The initial stock run imports the audited, unmodified `b7284bd0` archive containing #444. Its SHA-256 is `ff2f7dc4e29c0d486594f5e241c237dc76e6ba2faa6139660f50a6393f818a6e`. The initial paired external runs used the `6bd58272` archive with SHA-256 `dba8a0b984d5f65857d791b25151e74b0cac0e25103377eda99b128bea5c06a7`. The final paired runs use the integrated `8afeca69` archive with SHA-256 `ae9ae4d6558e2f0c0ad39c2855e83dc112c3fbfbe821b2c6dc6bf2b35ad6d5da`. One uses the stock configuration and the other installs the optional integration from that archive. The scale-1 driver uses Win32 `SendInput` and the actual winit window event stream. Both windows are owned by the fixture process. The driver records screen coordinates and the window under the pointer. The consumer independently records actual Win32 capture, `WM_CAPTURECHANGED`, winit's recipient and client-relative coordinates and the menu's focus and callbacks.

| Windows gesture | Actual release recipient | Observed endpoint |
| --- | --- | --- |
| Seven in-window releases | Main menu window | Same actions, logical paths and focus endpoints as Chromium |
| Underlay to sibling window or to desktop gap under capture | Main menu window | Closes without action and restores the trigger |
| Grandchild command to sibling window under capture | Main menu window | Keeps all three panels and Grand last focus |
| Host transfers capture to the sibling before release | Sibling window | Keeps all three panels without action |
| Host drops capture, then pointer returns to Grand last before release | Main menu window | Stock winit leaves a stale press that emits `grand-last` and closes. Forwarding the interruption preserves all three panels and Grand last focus without an action. |

The last row exercises an application-owned capture interruption without moving foreground focus. winit 0.30.13 resets capture inside its Win32 message handler, while its public window event stream carries the later release without the interruption. The packaged `WindowsMenuCapture` registration handles the interruption through Slint's `WindowEvent::PointerExited`. The external consumer calls `WindowsMenuCapture::install(&ui)` and observes the OS events. Its fixture contains no cancellation forwarding. The registration excludes the capture notification nested inside a normal button-up. Each host policy repeats all 12 paths twice. The integration run checks duplicate registration, dropping and reinstalling, and a reentrant native destruction from the downstream subclass. The stock default dependency graph matches the earlier archive. [Host opt-in](menus.md#windows-host-capture-integration)

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --windows-held-capture
node reference/menus.mjs "$project/reference" "$out/chromium-repeat" --windows-held-capture
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
& tools/check-menu-windows-capture.ps1 -Archive "$out/package/chrovelleaf-0.1.0.crate" -OutputDirectory "$out/stock"
& tools/check-menu-windows-capture.ps1 -Archive "$out/package/chrovelleaf-0.1.0.crate" -OutputDirectory "$out/bridged" -BridgeCaptureLoss
node tools/compare-menu-windows-capture.mjs "$out/chromium" "$out/chromium-repeat" "$out/stock" "$out/bridged"
```

The Windows script compiles outside the desktop lock. The lock covers the whole window interaction and restoration sequence. A passing comparison requires successful cursor, foreground, key and DPI restoration. It records the package, lockfile and executable digests and retains raw startup and run failures. Chromium's in-document body path supplies the comparable reference. The Windows top-level capture and host transfer checks are separate platform measurements. These tests use queued synthetic mouse events in the Windows desktop session. Hardware mouse, touch, pen and capture on other window systems remain open. [Separate Windows processes](#windows-menu-capture-across-processes)

The final archive also includes the #457 Unicode OLE drop support. A separate Windows consumer imported `MenuTrigger` from the extracted archive and linked `WindowsMenuCapture::install(&ui)` and `WindowsDropTarget::attach` with both optional features enabled. The pre-fix consumer exited with `0xc0000139` because the system Common Controls DLL exports `GetWindowSubclass` only as ordinal 411 without a version 6 manifest. The corrected consumer started and exited zero without that manifest. The isolated Windows test retains the installer import on its own so winit's ordinal imports cannot hide a regression. [Common Controls manifest requirement](https://learn.microsoft.com/en-us/windows/win32/api/commctrl/nf-commctrl-getwindowsubclass)

```powershell
cargo test -j2 --offline --locked --target x86_64-pc-windows-msvc --lib --test windows-menu-capture-link --features windows-menu-capture,windows-drop-target
```

An ordinary external winit/software window returned `NotFound` after `show()` and before entering the event loop. The documented `upgrade_in_event_loop` call installed the guard successfully. The visible window rejected a duplicate, then allowed another install after the original guard was dropped. The client used Slint's stable API and exited zero.

Both options resolved with Slint 1.19.1 and Windows bindings 0.62.2. The combined run passed 38 library tests and one isolated launcher test. The combined consumer checks package import, link and startup. The Windows menu queue cases exercise the menu runtime, and the #457 desktop evidence covers OLE drag delivery.

One initial Windows reversal missed its sampling window. The child was at opacity 0.137 when Escape arrived and was gone 26.9 ms later when the next key arrived. The Chromium reference closed at about 0.39. The external fixture now waits for **Target** focus and an entering opacity of at least 0.35 before Escape in the reopen and exit-hit cases. It still requires a visible, partially transparent child on the next input. The library timing is unchanged.

## Windows menu capture across processes

The #479 run launches the menu and its peer in separate instances of the archived consumer, with distinct process IDs and GUI thread IDs. The outer Win32 driver verifies those identities, places both windows, and keeps every injected press and movement within their owned hit targets. It records `GetGUIThreadInfo` capture and focus, the geometric window under the pointer, both native and winit input queues, and the component's open path, selected keys and callbacks. The menu instance uses the public `MenuTrigger` import and the installed mode calls `WindowsMenuCapture::install(&ui)`. The neighbor observes input without forwarding it. [Windows contract](menus-contract.md#separate-windows-application-windows)

| Gesture | Windows queue observation | Menu outcome |
| --- | --- | --- |
| Hold on the trigger or an enabled grandchild, cross the peer and release there | The menu receives the release while it still owns capture | No action; the root or the three preopened levels remain |
| Cross the peer, then return and release without losing capture | The menu receives button-up and releases capture normally | One Alpha or Grand last action, then close and trigger focus |
| Release capture explicitly or hand foreground to the peer, then release over the peer | Both fixture queues recorded no native button-up within the observation window | No action; three open levels survive |
| Release capture explicitly or hand foreground to the peer, then return and release over Grand last | The menu receives a delayed button-up with capture gone | Stock emits the known stale Grand last action. The installed registration prevents it and keeps the three levels open. |

Both configurations recover the next independent click. With a surviving popup the driver clicks the available command. After a close it first clicks the trigger, then Alpha. Both phases record actual fresh native down and up messages. One new action commits and the next close settles on the trigger. During a foreground switch the peer owns native focus. The background menu's item-tree focus is recorded separately.

Two Chromium 141.0.7390.37 runs reproduce the four ordinary gesture and independent-click endpoints using the document outside area as the application-level reference. A separate untrusted DOM `pointercancel` followed by a real pointer-up over Grand last produced two browser actions in the test. That synthetic sequence does not reproduce loss of Win32 capture or moving foreground to another process. Windows uses guarded `SendInput` and real foreground or capture APIs on the fixture windows.

```powershell
node reference/menus.mjs "$project/reference" "$out/chromium" --windows-cross-process
node reference/menus.mjs "$project/reference" "$out/chromium-repeat" --windows-cross-process
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
& tools/check-menu-windows-capture.ps1 -Archive "$out/package/chrovelleaf-0.1.0.crate" -OutputDirectory "$out/stock" -CrossProcess
& tools/check-menu-windows-capture.ps1 -Archive "$out/package/chrovelleaf-0.1.0.crate" -OutputDirectory "$out/installed" -CrossProcess -BridgeCaptureLoss
node tools/compare-menu-cross-process.mjs "$out/chromium" "$out/chromium-repeat" "$out/stock" "$out/installed"
```

The compared runtime was the audited `d8a27e07` archive with SHA-256 `be72d1f705639b646f23cf29203ceec57b5ac224dc3a9e4c499585d7017aff9c`. Both standalone configurations used identical staged fixture files and ran two repetitions of eight paths. Across the two interruption-and-return paths, stock emitted four stale actions and the installed registration emitted zero. Releases over the peer after capture loss produced no native up in either fixture during the bounded 220 ms observation after both queues acknowledged a state sample. Both processes exited zero and the desktop was restored in each run. The cross-process finding required no change to the packaged capture runtime.

Each process and build receipt remains local. The comparator requires both sets of OS routing events, two repetitions of each path in each capture mode, archive and executable digests, independent-click recovery, and successful restoration of cursor, foreground, input state and DPI context. Physical devices, other window systems and other Windows display scales remain outside this measurement.

## Narrow touch viewports

Chromium 141.0.7390.37 mounted the public S2 1.8.2 MenuTrigger and ActionMenu at 320 × 480, 390 × 844 and 820 × 600 CSS pixels with a coarse primary pointer, touch emulation, a device-width viewport and scale 1. Each trigger was 24 px from the left edge and 24 px from the top or bottom. The two-row root measured 113.48 × 96 px and opened 8 px below the top trigger or 8 px above the bottom trigger. The child opened beside More only on release, including when the contact exceeded the 200 ms mouse hover delay. The root retained focus through the disabled SVG tap and through contact on PDF. Release on PDF or Export dispatched that command once before close. An outside release closed without dispatching a command. Settled focus returned to the trigger in each case. [#517](https://github.com/recelilious/chrovelleaf/issues/517)

The stock baseline native archive (`e0491e7e`, SHA-256 `91dbd492b0ee4c51e0b3d5206cbc135502ea32ec409a8020e2c2f947237e1f79`) opened More during the contact in all 12 Windows profiles and transferred focus to the child during contact on PDF. Slint's TouchArea sets its hover flag during touch. The command rows now reserve hover navigation for mouse input, and child activation still restores trigger focus when the root panel owns focus.

Windows 11 25H2 (26200.8655) and Fedora 44 WSLg ran external consumers from audited `f7c1b1cd7f78e37cee9d1949cced074af72107fe`, SHA-256 `7088a0e4e75dbb24262cee2a74c0417ea80cf1ae313def9f4bc03f473e6bbd66`. All 12 profiles and 96 contacts passed on Windows at scale 1. The fixture observed 192 injected Win32 pointer edges and 192 winit touch edges, with zero promoted mouse button edges. The comparison pairs each down and up from the same winit contact and checks action order, disabled availability and actual Slint focus separately. The same archive passed the four Windows deep-menu keyboard and pointer profiles and the 32 mouse trajectory scenarios. [Win32 touch injection](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-injecttouchinput)

Each WSLg client passed the same 12 profiles and 96 Slint-directed contacts. The Wayland client acknowledged its top-level configuration and committed a shared-memory software frame to the projected Wayland socket. The XWayland client connected to the projected X server and mapped a viewable window with the Xlib handle. Both clients reported the software renderer and exited zero. [WSLg transport receipts](linux-wslg.md#keep-a-receipt-beside-an-interaction-trace)

Both native panels were configured to 114 px with the public `menu-width` property, and the text trigger was configured to 90.5 px. The browser child fitted its contents at 73.58 px. The [intrinsic width comparison](#intrinsic-command-menu-widths-issue-523) covers omitted trigger and panel widths. After a held contact, the browser positioned the child from the branch's pressed scale frame. In the 320 × 480 top profile the browser child began at (125, 112.94) and the native child began at (128, 112). The compare checks each branch offset against that client's measured anchor. On initial trigger contact the native FocusScope already takes focus. Chromium can leave focus on the document until release, after which both focus the root menu. [#523](https://github.com/recelilious/chrovelleaf/issues/523)

### Reproduce the narrow touch comparison

Use a fresh output directory in the main checkout's ignored `.project-local`. Build Windows stock with the fixture's `windows-touch-observer` feature, then run the external executable under the Windows desktop guard. Windows injections use fixed client positions derived from the real bounds and verify the foreground and the window under each point.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/menu-coarse-popover-replay"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
node reference/menus.mjs "$project/reference" "$out/chromium" --coarse-popover
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
$archive = "$out/package/chrovelleaf-0.1.0.crate"
node tools/native-semantics/prepare.mjs stock $archive "$out/windows-stage" --menus
cargo build --offline --locked -j2 --manifest-path "$out/windows-stage/consumer/Cargo.toml" --features windows-touch-observer
$env:SLINT_SCALE_FACTOR = '1'
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @(
    "$out/windows", '--coarse-popover', '--system-touch'
)
```

The report identifies the actual native window handle through Slint's raw window handle feature. Keep the Windows-only winit observer disabled for the Linux builds. Its feature enables both winit transports, which made the first Wayland attempt select X11 under WSL. The WSLg Wayland seat in this environment has no touch capability and none of the eight queried XI2 devices exposed a touch class. The fixture directs touch phases into Slint in the mapped WSLg windows. Physical touch, pen, projected `wl_touch` and XInput2 touch input remain unmeasured.

```powershell
node tools/native-semantics/prepare.mjs stock $archive "$out/linux-stage" --menus
$checkout = (Get-Location).Path
& "$project/tools/with-linux.ps1" -Worktree $checkout -Command '
    set -e
    out=/mnt/e/Dev/chrovelleaf/.project-local/menu-coarse-popover-replay
    export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
    for protocol in wayland x11; do
        cargo build --offline --locked -j2 --manifest-path "$out/linux-stage/consumer/Cargo.toml" \
            --no-default-features --features "$protocol,coarse-popover-observer"
        cp "$CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer" "$out/client-$protocol"
    done
'
& "$project/tools/with-linux.ps1" -Worktree $checkout -Desktop -Command '
    set -e
    out=/mnt/e/Dev/chrovelleaf/.project-local/menu-coarse-popover-replay
    export SLINT_SCALE_FACTOR=1
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/wayland-smoke" --require-exit \
        --timeout 75 wayland -- "$out/client-wayland" "$out/wayland" --coarse-popover
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/xwayland-smoke" --require-exit \
        --timeout 75 x11 -- "$out/client-x11" "$out/xwayland" --coarse-popover
'
node tools/compare-menu-coarse-popover.mjs "$out/chromium" "$out/windows" "$out/wayland" "$out/xwayland"
node --test tools/compare-menu-coarse-popover.test.mjs
```

## Known differences

- Nested outside dismissal and programmatic host focus can produce different focus owners.
- The geometry fixture uses directed input. Separate UI Automation and AT-SPI fixtures cover native roles and actions. [Native menu accessibility](menus-accessibility.md)
- The full filtered model is materialized even though editable result delegates are bounded by their viewport. The command menu loading comparison covers logical progress geometry and movement. Per-pixel antialiasing, animation phase and physical presentation timing remain unmeasured. The public localized matching comparison covers `en-US`, `tr-TR`, `sv-SE`, `de-DE`, `ar`, `cs`, `lt` and `th-TH`. Broader locale tailoring across ICU data versions remains unmeasured.
- Option rows use a fixed height per size. Command menu rows can grow to fit wrapped labels and descriptions. The M option popup comparison uses synthetic labels at scale 1. The [intrinsic width comparison](#intrinsic-command-menu-widths-issue-523) also exercises command menu sizes S through XL. Rich slots, quiet layouts, press-scale motion, physical touch, pen input, interruptions outside the animated submenu fixture and additional scale factors have limited coverage.
- macOS and native Linux compositor sessions were untested. The WSLg desktop tests use the winit software backend without physical timing or latency measurement.

## Intrinsic command menu widths (issue #523)

The pinned Chromium 141.0.7390.37 run exercises 46 mounted S2 profiles. It varies 390 × 844 and 820 × 844 px viewports, fine and coarse input, text and glyph triggers, S through XL, placement on either side and live labels. Eight additional profiles keep a description on Save and add, remove and restore a keyboard shortcut on Export in LTR and RTL, then reset both rows to their initial contents. Each profile runs in the default Spectrum font stack and with Arial matched to the native client, for 56 measured phases per font run. The shared-column samples wait for 12 identical Chromium frames. Chromium DevTools reports Microsoft YaHei UI for the default glyphs and Arial for the matched glyphs. The native fixture uses Arial. The native fixture compares equivalent profiles and adds two Picker controls to verify that the popup still follows the 210 px field. Explicit command-menu requests of 128 px for the trigger and 160 px for the panels stay fixed during a live update. [Intrinsic sizing contract](menus-contract.md#command-menu-intrinsic-width)

The earlier Windows archive measured 192 px at both menu depths in all 16 coarse default cases. The new comparison checks the actual text layout boxes of the native Text items, row bounds, the branch offset and chosen side, the activation sequence and focus. For the M long-label case, the root cap is 320 px fine, 366 px coarse at a 390 px viewport, and 400 px coarse at an 820 px viewport. A short child on the narrow route has 56 px fine or 40 px coarse available. The minimum-width coarse child can extend beyond the client edge. The test inserts its press within the visible client. The input source record separates Windows injected touch from directed Slint input. The Fedora WSLg seats in this environment expose no projected touch device. The fine-density fixed-width update with the mouse at the old center of More leaves the root open and closes the child. The row under the cursor becomes Export, which receives focus and dispatches once on the next click. The other three live combinations preserve the branch and the renamed child still dispatches its original key. In the two coarse live routes, Chromium keeps the menu focused without a focused item. Slint keeps the native menu scope focused and delegates its accessibility focus to More. The comparison checks the two observations separately.

The audited integrated runtime archive is `28126b4aea51f9a3ebf5dd5b5bec5f4d14691624`, SHA-256 `94e79997c8e572ba607b064228dd0cf54383ee8d54b50f1db92b00351e4941d7`. It includes main at `17415f91`. The Windows 11 consumer's 56 matched-font phases agree on the Save row height, including all four 95 px coarse rows, with a maximum panel-width difference of 0.922 px. The final reset returns every row and panel to its initial bounds. The Windows run also exercised 71 Win32-injected contacts in the intrinsic comparison, the 12 earlier fixed-width touch profiles and the four five-level keyboard and pointer profiles. Fine-density pointer sequences in the sizing matrix are directed into Slint. A separate stationary suite uses Win32 mouse injection and directed Slint input. It records each window's accessible focus delegate, the absolute checkpoint, whether the descendant is open, and the callback sequence before and after a one-pixel motion. The Windows probe uses the independently observed click targets at 20%, 50% and 85% of More's original height. It includes both widths and a keyboard takeover check. The integrated baseline at `0b8a5987` retained the old branch under both Windows input paths until the next move. The corrected Windows cases close the branch before the first measurement at 22.7–26.3 ms without a new move or action. In the Chromium frame trace the focus transfer is visible at 36.7–38.8 ms, with the old descendant still mounted and marked as exiting until 238.5–256.7 ms. Native reduced motion removes the descendant at close, and the comparison checks the settled depth as well as the transition frames. The later click dispatches Export once. Keyboard takeover keeps focus on the child and Return dispatches its original PDF key after the rename.

The additional fixed-width cases place a disabled row or a sibling submenu under the same point. A disabled row leaves More focused and keeps its child open. A sibling branch receives focus, closes More's child and opens its own after the existing hover delay. Chromium can mount the sibling while More is still exiting. The native reduced-motion trace records an empty descendant slot before the sibling opens. The layout, the next movement and the next click dispatch no command in either case. All three row types keep More at the 85% checkpoint.

The two empty-menu profiles open the default `No results` state. At 390 px the measured S2 panels are 132.05 px fine and 152.64 px coarse. The Windows values are 128 and 147 px. The native fixture also changes the host's empty and loading labels while the same popup stays open, clears the loading state, and closes with Escape. It verifies that the restored label restores the starting bounds and that no command dispatches. The earlier archive painted the localized loading label as text. The current fixture verifies the label as the progress node name and the indicator fits independently of the label length.

Windows 11, Fedora WSLg Wayland and Fedora WSLg XWayland each passed the 46 command configurations, two Picker controls, two empty-status controls, 56 matched-font phases and 13 deliberate receipt corruptions. The stationary matrix covered 18 Windows routes and 12 routes per WSLg client, plus one keyboard takeover per client. Each client also passed the 12 earlier fixed-width touch routes. The Windows archive passed all four deep-menu profiles and all 32 existing pointer-trajectory routes. The Wayland receipt verifies a committed software-rendered buffer. The XWayland receipt verifies a viewable window and an Xlib handle. WSLg pointers and touch contacts were directed into Slint. Windows also exercised touch injection and mouse delivery through Win32 and winit.

Independent review of [PR #526](https://github.com/recelilious/chrovelleaf/pull/526) replayed all three archived profiles and compared 18 additional Win32-injected mouse routes with pinned Chromium. Both clients clicked the original stationary point without a nudge. Every pair agreed on the settled focused row, visible child, popup depth and callbacks. The review-head archive at `51f772c5` matched all 184 non-VCS members of the tested archive. PR #526 merged at `8e5c09fb`. The [explicit-width touch matrix](#narrow-touch-viewports) remains the source for held-contact behavior.

### Reproduce the intrinsic width comparison

Use a new ignored output directory in the main checkout. Run the reference and package audit from this checkout at the revision under review. Use the same audited archive for every external consumer.

```powershell
$checkout = (Get-Location).Path
$project = Split-Path -Parent (git -C $checkout rev-parse --path-format=absolute --git-common-dir)
$out = "$project/.project-local/menu-intrinsic-width-replay"
$linuxOut = '/mnt/' + $out[0].ToString().ToLowerInvariant() + $out.Substring(2).Replace('\','/')
$linuxOutput = "out='" + $linuxOut.Replace("'","'\''") + "'" + [Environment]::NewLine
$archive = "$out/package/chrovelleaf-0.1.0.crate"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
$env:SLINT_BACKEND = 'winit-software'
node reference/menus.mjs "$project/reference" "$out/chromium" --intrinsic-width
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
node tools/native-semantics/prepare.mjs stock $archive "$out/windows-stage" --menus
cargo build --offline --locked -j2 --manifest-path "$out/windows-stage/consumer/Cargo.toml" --features windows-touch-observer
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @(
    "$out/windows", '--intrinsic-width', '--system-touch'
)
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -ArgumentList @(
    "$out/windows-pointer", '--intrinsic-pointer', '--system-touch'
)
```

Build the Linux transports in the project queue. The Windows-only observer feature must be disabled to exercise separate Linux transport builds. Run the two frameless projected clients through the same guarded desktop, then replay the comparison and its corrupted-input checks.

```powershell
node tools/native-semantics/prepare.mjs stock $archive "$out/linux-stage" --menus
& "$project/tools/with-linux.ps1" -Worktree $checkout -Command ($linuxOutput + @'
    set -e
    mkdir -p "$out/linux-target" "$out/linux-tmp"
    export CARGO_TARGET_DIR="$out/linux-target" TMPDIR="$out/linux-tmp"
    export CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0
    for protocol in wayland x11; do
        cargo build --offline --locked -j2 --manifest-path "$out/linux-stage/consumer/Cargo.toml" \
            --no-default-features --features "$protocol,coarse-popover-observer"
        cp "$CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer" "$out/client-$protocol"
    done
'@)
& "$project/tools/with-linux.ps1" -Worktree $checkout -Desktop -Command ($linuxOutput + @'
    set -e
    export SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/wayland-smoke" --require-exit \
        --timeout 110 wayland -- "$out/client-wayland" "$out/wayland" --intrinsic-width
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/xwayland-smoke" --require-exit \
        --timeout 110 x11 -- "$out/client-x11" "$out/xwayland" --intrinsic-width
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/wayland-pointer-smoke" --require-exit \
        --timeout 75 wayland -- "$out/client-wayland" "$out/wayland-pointer" --intrinsic-pointer
    /usr/bin/python3 -B tools/linux/smoke.py --logs "$out/xwayland-pointer-smoke" --require-exit \
        --timeout 75 x11 -- "$out/client-x11" "$out/xwayland-pointer" --intrinsic-pointer
'@)
node tools/compare-menu-intrinsic-width.mjs "$out/chromium" "$out/windows" "$out/wayland" "$out/xwayland" `
    "$out/windows-pointer" "$out/wayland-pointer" "$out/xwayland-pointer"
```
