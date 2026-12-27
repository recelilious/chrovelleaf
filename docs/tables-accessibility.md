# Native accessibility for TableView and TreeView

Issue [#129](https://github.com/recelilious/chrovelleaf/issues/129) uses the public table example as a standalone consumer of the Cargo archive. Stock and extended builds use the same named `@chrovelleaf` imports and one winit accessibility tree. The [table and tree contract](tables-contract.md) records the pinned React Aria source and the logical coordinate convention.

The extended preparation command uses the reviewed [native semantics installer](native-semantics.md). It retains the exact Slint 1.19.1 and AccessKit source pins and upstream notices. The standard preparer applies the table and tree patches with the other widget and adapter changes and records all touched files in the modification notices. The table-specific command selects the table demonstration. The standard Cargo archive continues to use stock Slint.

Resizable headers supply sorting and resize commands through the column menu. The probes invoke those menu items and verify the resulting width through UIA RangeValue or AT-SPI Value. The default Windows wrapper uses the shared fixture-window helper to acquire foreground ownership and restore the pointer after any activation click. Use `-ColumnsOnly` for `probe-uia.ps1` and `--columns-only` for `atspi-probe.py` to run the provider action subset without requesting foreground focus. [Column resize observations](table-column-resize.md#native-observations)

The full probes also check focus on header and data cells, including a row and a cell with the same name. The extended Windows provider offers Grid and GridItem, and the extended AT-SPI tree supplies coordinates for projected lookups. See the [cell focus and lookup contract](table-cell-accessibility.md) for coordinates, behavior, and platform evidence.

## Reproduce

In a Windows x64 Developer PowerShell, run from this checkout using a new output directory.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$out = 'E:/Dev/chrovelleaf/.project-local/table-accessibility'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
New-Item -ItemType Directory -Path $out | Out-Null
node tools/check-consumer-package.mjs --audit --save-archive $out > "$out/audit.json"
$archive = Join-Path $out 'chrovelleaf-0.1.0.crate'
cl /nologo /std:c++17 /EHsc /W4 tools/table-accessibility/uia.cpp "/Fo$out/uia.obj" "/Fe$out/uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
foreach ($mode in 'stock','extended') {
    $dir = "$out/windows-$mode"
    node tools/table-accessibility/prepare.mjs $mode $archive $dir
    cargo build --offline --manifest-path "$dir/consumer/Cargo.toml"
    Copy-Item "$env:CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer.exe" "$dir/client.exe"
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/table-accessibility/probe-uia.ps1',
        '-Client', "$dir/client.exe", '-Probe', "$out/uia.exe", '-Mode', $mode
    )
    if ($LASTEXITCODE) { throw "$mode UIA probe failed" }
}
```

On WSLg, use the system Python and the private bus prerequisites in [Linux accessibility](linux-accessibility.md). Build both protocol variants in the Fedora build queue. Take the desktop lease for the native probe.

```powershell
$checkout = (Get-Location).Path
& E:/Dev/chrovelleaf/tools/with-linux.ps1 -Worktree $checkout -BuildOnly -Command '
    set -e
    export PATH="$HOME/.cargo/bin:$PATH"
    archive=/mnt/e/Dev/chrovelleaf/.project-local/table-accessibility/chrovelleaf-0.1.0.crate
    target="${CARGO_TARGET_DIR:?}"
    for mode in stock extended; do
        stage="$HOME/.cache/chrovelleaf/table-accessibility-$mode"
        node tools/table-accessibility/prepare.mjs "$mode" "$archive" "$stage"
        lock=()
        if test "$mode" = stock; then lock=(--locked); fi
        for protocol in wayland x11; do
            cargo build -j2 --offline "${lock[@]}" --no-default-features --features "$protocol" --target-dir "$target" --manifest-path "$stage/consumer/Cargo.toml"
            cp "$target/debug/chrovelleaf-tables-consumer" "$stage/client-$protocol"
            lock=(--locked)
        done
    done
'
& E:/Dev/chrovelleaf/tools/with-linux.ps1 -Worktree $checkout -Desktop -Command '
    set -e
    export SLINT_SCALE_FACTOR=1
    for mode in stock extended; do
        for protocol in wayland x11; do
            /usr/bin/python3 -B tools/table-accessibility/atspi-probe.py "$mode" "$protocol" "$HOME/.cache/chrovelleaf/table-accessibility-$mode/client-$protocol"
        done
    done
'
```

Both probes attach to the actual native provider for their own child PID. They invoke provider actions through UIA or AT-SPI. Directional input and scrolling use commands dispatched to the fixture window, with no system keyboard or pointer injection. The fixture uses a frameless 740 × 470 logical pixel window at scale 1, winit software rendering, reduced motion, system fonts and synthetic English data.

## Observed behavior

On December 2, 2026, both modes passed on Windows 11 25H2 build 26200.8655 and on Fedora 44 WSLg Wayland and XWayland. The standalone applications used the audited 157-member archive for `d69d43244e019ab13070d2fb616555bfee4a6724`, SHA-256 `a88ccae3ba20432f0c69812509f1d660fefe20ee255e2b0bd03793a5cab43ee1`.

| Probe | Stock | Extended |
| --- | --- | --- |
| Windows UIA tree | `Tree` with `ListItem` rows. Branches supported native Expand. The named expander button provided Collapse. The leaf had no ExpandCollapse pattern. | `TreeItem` rows with UIA level and one-based ARIA level. The probe observed Documents at 1, Reports at 2 and Year 2026 at 3. The leaf reported LeafNode. The branch supported native Expand and Collapse. |
| WSLg AT-SPI tree | `tree` with `list-item` rows. Native expander actions updated the description between Expanded and Collapsed. | `tree-item` rows with `level=1`, `level=2` and `level=3` and actual expandable and expanded states. The same native buttons drove expansion and collapse. |
| Selection and focus | Native checkbox actions selected rows. Directional input moved focus from Reports to Year 2026, from the leaf to its parent and from Alpha past disabled Bravo to Charlie. Focus changes retained selection. Collapsing Reports while Year 2026 was focused moved native focus to Reports. Reopening restored the child's selection. | Both UIA and AT-SPI passed those sequences. UIA SelectionItem added and removed selection on the table row and tree item. AT-SPI Selection added and removed selection on the tree item. Direct selection also succeeded with an empty selection. |
| Table structure | `Table` or `table` with list-item rows, text labels and a Name sort button. | Header, row, row header and cell roles exposed their relationship in the platform tree. Windows maps these roles to DataItem control types and distinguishes them with ARIA roles. AT-SPI distinguishes table rows, column headers, row headers and table cells. Both reported 10 logical rows and 4 data columns. Alpha's quantity belonged to Alpha's row and had row 2, column 2. |
| Sort and scroll | Native header actions committed ascending and descending, and the description updated after each action. Scrolling exposed Summary and removed Hotel from the realized tree. | Ascending and descending also updated the native sort property. Descending moved Hotel to logical row 2. After scrolling, Summary appeared at logical row 10 and Hotel left the realized tree. |

Windows rejected a disabled branch's native Expand operation. The disabled AT-SPI branch stayed closed and its child remained absent. The prepared Windows and AT-SPI AccessKit source trees retained the exact Apache, MIT and Chromium license notices and recorded the additional patched files for this issue.

## Standard consumer verification

The 3 December run used the 160-file archive from `329c773`. A separate application linked its own table fixture to the widget and vendor directories generated by the standard extended preparer. Windows UI Automation and both WSLg AT-SPI clients exercised expansion, levels, selection, row focus, headers, sorting and scrolling to the footer. Windows ran the native input sequence after verifying that the fixture owned foreground focus. An earlier Windows run had focus outside the application. On Wayland the first navigation run lost the focused-row state at the switch from the tree to the table. A second guarded run with the same binary completed. XWayland completed on its first navigation run. The seven-role mixed-family example and its reproduction commands are in the [native semantics guide](native-semantics.md#consumer-contract).

## Adapter limits

- Only realized rows and columns, including overscan, appear in the tree. Native provider identities belong to those delegates and can be reused for new data. Query the updated tree after a move.
- Extended Windows clients can use UIA Grid and GridItem for coordinates and Table and TableItem for [realized headers](table-cell-accessibility.md#windows-header-relationships). For a focused check, add `-HeadersOnly` to the extended Windows probe above. It verifies that the row and column headers for `10 units` match the Grid providers for `Alpha` and `Quantity`. It also checks column order, self-references and offscreen lookup.
- Stock Windows clients can query labels. Extended AT-SPI clients can read coordinate attributes. Neither TableView profile exposes the AT-SPI Table interface.
- A table row or the table container represents focus when no data cell or header is active. The tree projection exposes levels in extended mode. The flat tree projection's index does not encode sibling position and size or a nested provider ancestry.
- UIA sorting exposes the committed direction in the extended header's ARIA properties. AT-SPI exposes it as the header's `sort` object attribute. Sort activation and the updated description are available in stock. Unsorted headers omit the extended sort attribute.
- The AT-SPI Action interface exposes click. The named expand and collapse buttons remain actionable in both modes. Extended AT-SPI exposes the corresponding expandable and expanded states on the tree item.
- The table's AT-SPI role does not provide a container Selection interface. Use the named checkbox there. The verified Windows UIA SelectionItem operations are additive selection and removal. They do not clear unrelated selected rows.
- Screen-reader speech, braille, macOS, native Linux desktops outside WSLg, other Slint backends and physical input remain untested.
