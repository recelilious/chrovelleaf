# Complete selection rows

The development fixture uses the S2 sources pinned in `research/upstreams.json`. The stand-alone checkbox, switch and radio use a fixed indicator track and a text column in a two-column grid. Their wrappers align the indicator to the first label baseline. The group variants use field labels above the options and group help or error text below them. Option descriptions in a checkbox group use the smaller control font and start at the option's text column. Group validation replaces the group description with the field error. The existing native contract supplies the description as a fallback when the host marks a field invalid without providing an error. [Checkbox source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Checkbox.tsx) · [Switch source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [Radio and RadioGroup source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx) · [CheckboxGroup source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/CheckboxGroup.tsx) · [Shared field and help source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Field.tsx)

The fixture constrains M controls to the same logical widths at both scale factors. It compares full rows and distinguishes pointer density from display scale. Visible wrap must expand the control or caption height, mirror the indicator and text lanes in RTL and leave subordinate help outside the activating row. The accessible name remains the full label. Group selection and focus still follow stable keys.

The native control sizes its label from the available text column. The indicator stays on the first line and the activating row includes later label lines. Caption and help rectangles size vertically from their wrapped text. Checkbox labels reserve both measured gaps around the text column. At 144 px in the fine-pointer fixture this leaves 108 px for the label, with the same gaps mirrored in RTL. Option descriptions start in the label column at the smaller control font. Group help stays at the group edge. Its text is also appended to the option's accessible description.

## Reproduce

Use the pinned browser dependencies and a local output directory. Run the native consumer against the same crate archive in both modes. The extended preparation applies the project's existing opt-in Slint and AccessKit patches to the staged copy. [Native provider preparation](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/native-semantics.md)

```powershell
npm --prefix reference ci --ignore-scripts
node reference/selection-rows.mjs $web
node tools/native-semantics/prepare.mjs stock $archive $stock --selection
node tools/native-semantics/prepare.mjs extended $archive $extended --selection
cargo build --offline --locked -j2 --manifest-path (Join-Path $stock 'consumer/Cargo.toml')
cargo build --offline -j2 --manifest-path (Join-Path $extended 'consumer/Cargo.toml')
```

Save each binary before building the next mode. After the extended path overrides resolve, the same fixture lock supports `--offline --locked`. For Fedora, use the build queue and build separately with `--no-default-features --features wayland` and `--no-default-features --features x11`. Use `--capture-rows` with a different output directory for each binary.

```powershell
& ./tools/with-desktop.ps1 -Program $client -ArgumentList @('--capture-rows', $native)
node reference/selection-rows-comparison.mjs $web $native $report --verify
```

The browser takes each complete row screenshot at the emulated scale factor. The native fixture reads each complete row from the winit software renderer after dispatching the matching scale and resize events. The report records each row's height, painted extent, pixel coverage and full-crop RGB error. Verification requires all 160 keys and checks every expected line in the caption, option labels, individual help and group help. The line bands use the audited native Arial crop geometry and exclude the adjacent indicators and icons. They allow small placement and antialias differences. The browser's independent text rectangles document where its line breaks differ.

```powershell
node --test reference/selection-row-lines.test.mjs
```

In a Visual Studio C++ shell, build `tools/native-semantics/uia.cpp` with the Windows SDK and link `Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib`. Run the probe against each mode through the desktop lock. In Fedora, run the AT-SPI probe in the desktop queue for each protocol and each mode. It creates its own accessibility bus and closes the client after checking the initial and changed states.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh.exe -ArgumentList @(
    '-NoProfile','-File','tools/native-semantics/probe-uia.ps1',
    '-Client',$client,'-Probe',$uia,'-Mode',$mode,'-SelectionRows'
)
```

```bash
python3 -B tools/linux/smoke.py --logs "$receipt" "$protocol" -- "$client" --row-provider
python3 -B tools/linux/selection-rows-atspi.py "$protocol" "$client"
```

The WSLg smoke receipt verifies the protocol socket, drawable window, renderer and loaded executable in a separate launch. The software snapshots measure the client renderer. The provider probes query the complete group names, group and combined option descriptions, the disabled option, and the starting checked or selected values. They invoke the checkbox and the other radio through the native provider and verify the resulting values.

## Observed results

The exact crate was built from `a4a49b2c99cba4c691653dd4866277d5a9aa2797`. Each runtime mode used M controls at 144 and 208 logical px, LTR and RTL, light and dark, fine and coarse pointer profiles, and scale 1 and 2. Chromium 141.0.7390.37 used the pinned S2 release and Arial. The native applications used Slint 1.19.1, winit and software rendering with Arial. Each matrix contains 160 complete rows with all five public controls represented.

### Windows

On Windows 11 x64 build 26200, both the stock and extended consumers passed all 160 full-row cases. Their captured heights ranged from 22 logical px shorter to 14 px taller than Chromium. The 144 px fine-pointer light Checkbox row grew from 65 px in the earlier archive to 117 px. Chromium measured 120 px. Replacing that row in a complete matrix with the earlier crop failed the height assertion. The full-row mean RGB channel error across the paired captures was 12.23 on a 0–255 scale.

The line checks rejected four edited captures from the complete native matrix. The edits erased the first caption line, the individual help, the group help or the middle line of a wrapped option label.

Both variants exposed the CheckboxGroup and RadioGroup as UIA Group controls. Their full descriptions carried the required help and invalid error respectively. The option descriptions included the group text. The provider reported the initially checked Email option, the disabled Text option and the selected Daily radio. UIA Toggle and SelectionItem actions cleared Email and selected Weekly. The existing directed selection behavior and 412 indicator comparisons also passed from the stock archive.

### Projected WSLg Wayland and XWayland

Fedora 44 ran on WSLg 1.0.73, WSL2 kernel `6.6.114.1-microsoft-standard-WSL2` and Rust 1.96.0. Fontconfig selected Arial Regular. Each consumer was built offline from the same crate with a separate single-protocol winit build per mode. Each mode and protocol passed 160 full-row cases. The native height ranges and full-crop RGB error matched the Windows measurements.

| Path | Projected protocol witness | Stock and extended AT-SPI checks |
| --- | --- | --- |
| Wayland | Connected to the WSLg Wayland socket, configured an `xdg_toplevel` and committed a shared-memory buffer. | Two named panels, combined descriptions, disabled option, initial selections and the selections after both provider actions passed. |
| XWayland | Connected to the projected X socket, confirmed the XWAYLAND extension and mapped a viewable window owned by the client. | The same group, description and value assertions passed on the independent X11-only build. |

The protocol harness captured a displayed frame and intentionally stopped its own window after observation. The AT-SPI probe separately invoked the native actions through its private bus. Binary digests, all six comparison reports and the provider receipts are retained locally.

### Remaining differences

Native text layout can break lines at different words from Chromium. The required glyph in a multiline native caption uses a reserved trailing slot; Chromium places its inline glyph immediately after the final word. Chromium includes the required announcement in the group name. Native providers keep the host label as the name and carry the required announcement in the description. Probe coverage here includes vertical group paint, Latin text in both UI directions and simulated pointer density. Horizontal group paint, other scripts, forced colors, physical DPI changes, native Linux outside WSLg and macOS were not tested in this matrix.
