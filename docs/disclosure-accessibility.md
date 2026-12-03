# Native Disclosure actions and panel relationships

Issue [#151](https://github.com/recelilious/chrovelleaf/issues/151) exercises the public `Disclosure` and keyed `AccordionItem` parts through the existing optional Slint overlay. Both modes use one winit/AccessKit tree generated from actual Slint items. The fixture is an external consumer of the Chrovelleaf Cargo archive.

The [Disclosure contract](disclosure-contract.md) records the locked Spectrum 2 and React Aria sources. The Chromium reference checks the default H3, matching `aria-controls` and `aria-labelledby`, and the panel's hidden state before opening and after dismissal. Chromium retains the DOM ID of a closed panel. The native relation instead points only to the exposed panel. [Pinned Spectrum 2 source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Disclosure.tsx) · [Pinned React Aria source](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/%40react-aria/disclosure/src/useDisclosure.ts)

The extended adapter uses the actual title button and its heading wrapper. Each Disclosure or inherited AccordionItem scopes its own relationships. The lookup stops when it encounters a nested instance. An incomplete or ambiguous title/panel pair has no link. The title and panel may have the same name as other items, and a supplied title ID remains on the actionable button. An open region uses the content node as the region. A closing panel is excluded from the extended tree while it finishes painting.

## Windows UI Automation

On Windows 11 build 26200.8655, the existing `Settings` fixture exposed a button and its name, the expanded state and the `Inside` child of the expanded panel. `Expand()` opened the panel. `Collapse()` returned `S_OK` and left it expanded. The archive consumer reproduced this with the standalone `Network` title. It also verified the absence of Heading, ControllerFor and LabeledBy in stock UIA. The stand-alone region retained its separate native group around the body.

Extended UIA exposed the headings with levels 2, 3, 4 and 5 while preserving each actionable button and its author ID. Native Expand and Collapse changed state and committed once per action. `ControllerFor` returned the body’s own panel and `LabeledBy` returned the exact title button. The nested panel had its own pair. Two identically named Accordion titles controlled their own keyed panels. Opening the second retired the first panel and its relation. The disabled trigger stayed closed. The existing Divider, Heading, Meter and Checkbox UIA probes passed in both modes. The archived extended menus consumer also passed its UIA regression.

The dynamic UIA checks reordered the two identically named titles with Beta expanded. The Beta relationship still pointed to its own panel after reorder. Removing the open panel removed the relation and left the title expanded without a commit. A separate Disclosure with two titles and one visible panel exposed zero relationships for the ambiguous pair. Stock exposed the same state and content changes with empty native relationships throughout.

## Fedora WSLg AT-SPI

On Fedora 44 with AT-SPI 2.60.6, both modes opened and closed via the native default Action on Wayland and XWayland. Stock exposed the title button and content group. Its expandability states and native relationships were absent. Extended exposed named headings, their levels, expanded state, the requested region and native ControllerFor and LabelledBy. Nested disclosures and the duplicate Accordion title names resolved to separate targets in the extended tree. Disabled activation left the panel closed.

All four native runs also passed the dynamic checks. Reordering the duplicate titles retained the active Beta key. In extended mode its ControllerFor and its panel's LabelledBy still named the correct objects after reorder. Removing that open panel cleared the relationship without a commit in either mode. The ambiguous panel exposed no link to either of its titles.

## Reproduce from the archive

On Windows, use a Visual Studio x64 Developer PowerShell and the [overlay prerequisites](native-semantics.md). Run from the project checkout with fresh output directories.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$out = 'E:/Dev/chrovelleaf/.project-local/disclosure-accessibility-check'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
New-Item -ItemType Directory -Path $out -Force | Out-Null
cargo package --locked --no-verify
Copy-Item "$env:CARGO_TARGET_DIR/package/chrovelleaf-0.1.0.crate" "$out/source.crate"
cl /nologo /std:c++17 /EHsc /W4 tools/native-semantics/uia.cpp "/Fo$out/uia.obj" "/Fe$out/uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
foreach ($mode in @('stock', 'extended')) {
    $dir = Join-Path $out "win-$mode"
    node tools/native-semantics/prepare.mjs $mode "$out/source.crate" $dir
    cargo build --offline --manifest-path "$dir/consumer/Cargo.toml"
    Copy-Item "$env:CARGO_TARGET_DIR/debug/chrovelleaf-native-semantics.exe" "$out/$mode-client.exe"
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/native-semantics/probe-uia.ps1',
        '-Client', "$out/$mode-client.exe", '-Probe', "$out/uia.exe", '-Mode', $mode, '-Disclosure'
    )
}
```

On Fedora WSLg, use the ordinary project queue. Compile each feature configuration and save its binary before starting the next one. Use the system Python and [isolated AT-SPI bus](linux-accessibility.md) for the graphical tests.

```powershell
$checkout = (Get-Location).Path
$helper = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
& $helper -Worktree $checkout -Command '
    set -e
    export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
    archive=/mnt/e/Dev/chrovelleaf/.project-local/disclosure-accessibility-check/source.crate
    for mode in stock extended; do
        dir="$HOME/.cache/chrovelleaf/disclosure-a11y-check-$mode"
        node tools/native-semantics/prepare.mjs "$mode" "$archive" "$dir"
        for protocol in wayland x11; do
            cargo build -j2 --offline --no-default-features --features "$protocol" --manifest-path "$dir/consumer/Cargo.toml"
            cp -- "$CARGO_TARGET_DIR/debug/chrovelleaf-native-semantics" "$dir/client-$protocol"
        done
    done'
& $helper -Worktree $checkout -Desktop -Command '
    set -e
    for mode in stock extended; do
        for protocol in wayland x11; do
            /usr/bin/python3 tools/native-semantics/probe-disclosure-atspi.py "$mode" "$protocol" "$HOME/.cache/chrovelleaf/disclosure-a11y-check-$mode/client-$protocol"
        done
    done'
```

Replay the upstream DOM checks with `node reference/capture-disclosure.mjs <output>` after installing the locked reference dependencies. Read `disclosureSemantics` in the resulting `browser.json`.

## Verify overlay composition

Run `node --test tools/native-semantics/composition.test.mjs` with the locked Cargo source archives in the local cache. The test creates a fresh Chrovelleaf archive, runs the standard extended table and tree preparer, and checks that the staged Slint and AccessKit sources contain the Disclosure, table and tree additions together. A failed exact patch anchor fails the preparation step.

The Windows composition check used the external consumer prepared by `tools/table-accessibility/prepare.mjs`. The augmented test window exposed the Inventory table, Folders tree and a Disclosure in one UIA tree. UIA Expand and Collapse changed the Disclosure's state, with both relationships verified while open. The same window passed the existing table and tree checks for cell coordinates, levels, navigation, selection, sort and scrolling.

## Scope of the probes

The external native fixture uses a 420 × 610 logical-pixel frameless window, winit with software rendering, system fonts and reduced motion. The archive audit verified 160 member files. Screen-reader announcements, braille, desktop focus requests, focus transitions during animated exits, macOS and Linux outside WSLg remain unverified. AT-SPI uses its default Action for the trigger. The pinned bridge does not publish Slint author IDs, and the probe checks keyed ownership through native target objects, author descriptions, title order and distinct panel content.
