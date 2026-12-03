# Complete selection rows

The development fixture uses the S2 sources pinned in `research/upstreams.json`. The stand-alone checkbox, switch and radio use a fixed indicator track and a text column in a two-column grid. Their wrappers align the indicator to the first label baseline. The group variants use field labels above the options and group help or error text below them. Option descriptions in a checkbox group use the smaller control font and start at the option's text column. Group validation replaces the group description with the field error. The existing native contract supplies the description as a fallback when the host marks a field invalid without providing an error. [Checkbox source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Checkbox.tsx) · [Switch source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [Radio and RadioGroup source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx) · [CheckboxGroup source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/CheckboxGroup.tsx) · [Shared field and help source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Field.tsx)

The fixture constrains M controls to the same logical widths at both scale factors. It compares full rows and distinguishes pointer density from display scale. Visible wrap must expand the control or caption height, mirror the indicator and text lanes in RTL and leave subordinate help outside the activating row. The accessible name remains the full label. Group selection and focus still follow stable keys.

The native control sizes its label from the available text column. The indicator stays on the first line and the activating row includes later label lines. Caption and help rectangles size vertically from their wrapped text. Checkbox labels reserve both measured gaps around the text column. At 144 px in the fine-pointer fixture this leaves 108 px for the label, with the same gaps mirrored in RTL. Option descriptions start in the label column at the smaller control font. Group help stays at the group edge. Its text is also appended to the option's accessible description.

## Reproduce

Use the pinned browser dependencies and a local output directory. Run the native consumer against the same crate archive in both modes. The extended preparation applies the project's existing opt-in Slint and AccessKit patches to the staged copy. [Native provider preparation](native-semantics.md)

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

The browser takes each complete row screenshot at the emulated scale factor. The native fixture reads each complete row from the winit software renderer after dispatching the matching scale and resize events. The report records each row's height, painted extent, pixel coverage and full-crop RGB error. Verification requires all 160 keys, catches collapsed rows by height and coverage, and checks that the top and bottom text stay in the crop. Font rasterization and differing line breaks affect the RGB comparisons.

In a Visual Studio C++ shell, build `tools/native-semantics/uia.cpp` with the Windows SDK and link `Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib`. Run the probe against each mode through the desktop lock. In Fedora, run the AT-SPI probe in the desktop queue for each protocol and each mode. It creates its own accessibility bus and closes the client after checking the initial and changed states.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh.exe -ArgumentList @(
    '-NoProfile','-File','tools/native-semantics/probe-uia.ps1',
    '-Client',$client,'-Probe',$uia,'-Mode',$mode,'-SelectionRows'
)
```

```bash
python3 -B tools/linux/selection-rows-atspi.py "$protocol" "$client"
```

The probes query the complete group names, group and combined option descriptions, the disabled option, and the starting checked or selected values. They invoke the checkbox and the other radio through the native provider and verify the resulting values.
