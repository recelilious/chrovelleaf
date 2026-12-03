# Native accessibility for Menu, Picker and ComboBox

Issue [#96](https://github.com/recelilious/chrovelleaf/issues/96) exercises the published Slint controls in a separate consumer unpacked from the Chrovelleaf Cargo archive. Both modes use a single winit/AccessKit accessibility tree. Each native probe reads the OS tree and invokes actual accessibility operations. For the input synchronization cases, the fixture's command file delivers keyboard and pointer events to its own Slint window and acknowledges each command after dispatch. The probes then read the native tree again.

The [menu contract](menus-contract.md) records the locked S2 and React Aria source paths. Stock Slint 1.19.1 supports options, text input, expanded state and the Expand callback. Its native adapter maps a stock command menu and its command rows to a listbox and listbox options. It has no Collapse callback, no editable ComboBox role and no way to expose an active option outside of the editor's accessibility subtree. AccessKit's stock AT-SPI adapter does not publish expanded state even when a node has it. [Slint winit adapter](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/accesskit.rs) · [AccessKit AT-SPI adapter](https://github.com/AccessKit/accesskit/blob/f3026222559c7f5f46d8f25cb7404de68eb149f0/adapters/atspi-common/src/node.rs)

The [optional source overlay](native-semantics.md) adds command menu roles and popup type hints, an editable ComboBox role on the actual editor, native Collapse, and AT-SPI expandable and expanded states. It delegates accessible focus to the current eligible option inside the ComboBox's own suggestion scope. Real keyboard focus remains on the editor. Moving to another option leaves the committed selection in place. The editor's name, text and text selection still belong to the same editor node. Author labels and IDs keep their normal meaning.

## Windows UI Automation

In PowerShell, use the existing [overlay prerequisites](native-semantics.md). Prepare two fresh directories. Save each binary before building the second mode because both builds use the same Cargo output name.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$out = 'E:/Dev/chrovelleaf/.project-local/menu-accessibility-check'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
New-Item -ItemType Directory -Path $out -Force | Out-Null
cargo package --locked --no-verify
$archive = Join-Path $env:CARGO_TARGET_DIR 'package/chrovelleaf-0.1.0.crate'
Copy-Item -LiteralPath $archive -Destination "$out/source.crate"
foreach ($mode in @('stock', 'extended')) {
    $dir = Join-Path $out "win-$mode"
    node tools/native-semantics/prepare.mjs $mode "$out/source.crate" $dir --menus
    cargo build --offline --manifest-path "$dir/consumer/Cargo.toml"
    Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -Destination "$out/$mode-client.exe"
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/menu-accessibility/uia-probe.ps1',
        '-Client', "$out/$mode-client.exe", '-Mode', $mode
    )
}
```

The UIA probe first finds an ordinary Button by name in the fixture's real window. It then checks Menu expansion, disabled actions, submenu focus and close, native command activation, Picker selection and value, and ComboBox expansion, text, option selection and focus. It uses ExpandCollapse, Invoke, SelectionItem and Value patterns. Stock UIA uses Escape for explicit dismissal because the winit adapter lacks Collapse and the Windows bridge provides no Invoke pattern on expandable triggers. Extended UIA uses Collapse on the Menu and Picker triggers, the submenu branch and the editable ComboBox. Keyboard Down must skip disabled rows without selecting. A pointer selection must update the Picker's native value.

Both modes passed on Windows 11 25H2 build 26200.8655. The stock Menu surfaced as a List whose command rows were ListItems. The extended tree exposed Menu and MenuItem. Stock kept the ComboBox editor's native focus during suggestion navigation. Extended UIA reported focus on the active option, then on the editor after Collapse or commit. The same editor accepted keyboard text in both modes. The packaged menus consumer also passed its offscreen keyboard, directed pointer and software snapshot checks in light and dark modes with both fine and coarse input settings.

## WSLg AT-SPI

Build in the project's Fedora queue with a fresh scratch directory for each mode. Take the Windows desktop lease only for the graphical validation. Use the system Python and isolated bus requirements from [Linux accessibility](linux-accessibility.md).

```powershell
$checkout = (Get-Location).Path
& E:/Dev/chrovelleaf/tools/with-linux.ps1 -Worktree $checkout -BuildOnly -Command '
    set -e
    archive=/mnt/e/Dev/chrovelleaf/.project-local/menu-accessibility-check/source.crate
    bash tools/menu-accessibility/build-wslg.sh stock "$archive" "$HOME/.cache/chrovelleaf/menu-a11y-stock"
    bash tools/menu-accessibility/build-wslg.sh extended "$archive" "$HOME/.cache/chrovelleaf/menu-a11y-extended"
'
& E:/Dev/chrovelleaf/tools/with-linux.ps1 -Worktree $checkout -Desktop -Command '
    set -e
    for mode in stock extended; do
        for protocol in wayland x11; do
            /usr/bin/python3 tools/menu-accessibility/atspi-probe.py "$mode" "$protocol" "$HOME/.cache/chrovelleaf/menu-a11y-$mode/client-$protocol"
        done
    done
'
```

The probe attaches to one application by PID on a private bus. It invokes the menu trigger, submenu, command and Picker and ComboBox options through AT-SPI Action. It checks editor text through AT-SPI Text. Picker selection is visible as the selected option on reopen. The probe reads expanded state in the extended mode. Acknowledging a disabled action at the bridge must have no widget side effect.

Stock and extended passed on Fedora 44 WSLg with AT-SPI 2.60.6 on both Wayland and XWayland. Both modes opened and dismissed Menu, Picker and ComboBox through AT-SPI Action. The submenu restored focus to its branch after Escape, and committing an option left the Picker trigger or ComboBox editor focused. Stock exposed a listbox and list items for command menus and an entry for the ComboBox editor. Extended exposed menu and menu item roles, and the ComboBox editor gained the combo box role and expandable and expanded states. Extended AT-SPI also reported focus moving to the active unselected option and back to the editor. The editor accepted text in both modes.

The fixture uses a 640 × 380 logical-pixel frameless window, reduced motion, winit with the software renderer, system fonts and synthetic English labels. Physical input devices, screen-reader speech, OS IME, macOS, native Linux outside WSLg and other Slint backends remain unverified.

## Provider focus in recycled editable rows

The [large ComboBox probe](https://github.com/recelilious/chrovelleaf/issues/306) uses 16,384 options in 256 sections. It records the fixture's actual Slint editor focus, logical key, selected key and viewport separately from UI Automation or AT-SPI focus, exposed name, role, editor value and selection state. Each observation reacquires nodes from the real native tree. The negative is a nearby, independently named option that must exist in the tree and must not satisfy the focus check.

The stock Slint 1.19.1 focus delegate in `internal/core/accessibility.rs` resolves a requested index through accessible `ItemIndex` metadata. It declines to delegate when indexed children exist but the requested index is missing. In this editable menu, Slint's text input owns focus. The optional adapter projects a distinct focus endpoint through the editor's nearest suggestion scope. It accepts the retained option when clipped by the Flickable and stops at any nested suggestion scope. Closing the popup or removing the active key returns the provider endpoint to the editor. The viewport observation measures clipping separately from provider visibility flags.

Pinned S2 1.8.2 in Chromium uses the real editor as the DOM active element and identifies the logical option through `aria-activedescendant`. The probe checks Home and End, disabled and section gaps, an offscreen option that retains its key while the wheel scrolls away and back, rename, collection replacement and a keyboard commit. On replacement, the reference can move its active descendant to an adjacent valid option. Chrovelleaf clears the removed key and waits for the next focus input. Neither trace commits the removed option. See the [menu contract](menus-contract.md#editable-result-realization) for the collection sources.

Run `node reference/menus.mjs reference <browser-output> --virtual-provider` with the pinned browser dependencies installed. For native probes, package and audit the candidate Cargo archive. Use `prepare.mjs stock <archive> <stock-stage> --menus` for stock. Build the extended bundle from the same archive with `tools/native-semantics/bundle.mjs`, extract it, then run `node tools/menu-accessibility/stage-virtual-workspace.mjs <extracted-bundle> <extended-stage>`. Resolve the member lockfile once with the prepared Cargo overlay, verify the external workspace with the extracted bundle's `workspace.mjs verify`, then build that workspace with its overlay and `--locked --offline`. The extended client always comes from the verified external workspace. Keep separate copies of both resulting `chrovelleaf-menus-consumer` executables.

Pass the saved executable, `stock` or `extended`, and a fresh output directory to `tools/menu-accessibility/virtual-uia.ps1` under the Windows desktop guard. Under the Fedora desktop queue, run `/usr/bin/python3 tools/menu-accessibility/virtual-atspi.py <mode> <wayland|x11> <binary> <output>` with the corresponding binaries built using `--no-default-features --features wayland` or `x11`. The native probe uses directed application input and the actual system providers. It does not measure physical wheel hardware or screen-reader speech.

### Windows focus publication cost

For [#318](https://github.com/recelilious/chrovelleaf/issues/318), the prepared adapter checks membership in its published node cache before projecting focus. The component-ID map only resolves item addresses to IDs. An ID may exist before its item is published. The AccessKit consumer's node index belongs to the receiving tree and is unavailable to Slint's update producer.

Create a disposable prepared workspace from the audited extended bundle using `stage-virtual-workspace.mjs` as above. Resolve its lockfile and run the bundle's `workspace.mjs verify` first. Then add instrumentation and build the two development binaries. Use a target directory in the local build lane.

```powershell
$manifest = "$stage/workspace/Cargo.toml"
$overlay = "$stage/prepared/cargo-overlay.toml"
node tools/menu-accessibility/trace-focus-membership.mjs "$stage/prepared"
cargo build --offline --locked --manifest-path $manifest --config $overlay --package chrovelleaf-menus-consumer --bin chrovelleaf-menus-consumer --example focus-membership -j2
foreach ($rows in @(256, 16384)) {
    $run = "$out/rows-$rows"
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/menu-accessibility/measure-focus-membership.ps1',
        '-Client', "$env:CARGO_TARGET_DIR/debug/examples/focus-membership.exe",
        '-Rows', $rows, '-Output', $run
    )
    node tools/menu-accessibility/trace-focus-membership.mjs --report "$run/focus.csv"
}
```

The synthetic client realizes every filler node and alternates actual focus among three targets across the tree in 120 directed moves. The probe waits for an initial UIA node and verifies final native focus. For the virtual ComboBox and submenu traces, give each run a fresh path in `CHROVELLEAF_FOCUS_TRACE` and pass the instrumented menus-consumer build to `virtual-uia.ps1` or `uia-probe.ps1`, respectively, in extended mode under the same desktop guard. Pass each trace to `trace-focus-membership.mjs --report`.

The lookup duration brackets membership in the cached node list after ID resolution. Unregistered targets, window-root fallbacks and I/O are outside the lookup samples. The report counts focus-only and dirty-node updates separately from full builds and identifies the full builds triggered by a missing focus target. Tree timing starts after item instantiation and ends before focus resolution. These timings are local development-build measurements.

On Windows 11 25H2 build 26200.8655, the 260- and 16,388-node trees had 120 focus-only hits each. Each built the tree once at startup. The 16,384-option virtual ComboBox kept 26 nodes during focus-only updates. The full native menu suite includes the sibling negative and child invocation.

| Trace | Focus-only hit median / p95 | Dirty-node hit p95 | Full builds | Builds due to a missing focus target |
| --- | ---: | ---: | ---: | ---: |
| 260 cached nodes | 1.2 / 1.8 µs | — | 1 | 0 |
| 16,388 cached nodes | 29.6 / 75.7 µs | — | 1 | 0 |
| Virtual ComboBox | 0.6 / 0.6 µs | 0.9 µs | 15 | 0 |
| Full UIA menu suite | 0.4 / 0.9 µs | 0.7 µs | 9 | 2, one focus-only and one dirty-node update |
