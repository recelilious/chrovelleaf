# NumberField after the editor loses focus

A stock Slint 1.19.1 host can now keep the NumberField border and keyboard outline in sync with the [Spectrum 2 reference](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2). This is an opt-in integration for a development build. The published Preview 7 and frozen Preview 8 archives predate it.

[Host contract](numbers-contract.md#stock-host-input-after-implicit-blur) · [Runnable winit example](../examples/numeric-window-input) · [Original comparison](numbers-verification.md#blank-pointer-input-after-numberfield-editor-blur)

## Which signal to send

The [Tab traversal adapter](numberfield-stock-tab.md) handles the next keyboard destination separately. Changing an outline alone never moves focus.

When focus moves from a stepper to its editor and the editor becomes disabled, the field can retain its focus styling even after the window has no focused item. Disabling the editor after direct entry provides a control with no retained styling.

| Input after the transfer and blur | Expected result | Integration |
| --- | --- | --- |
| Hover over the background | The 2 px outline and focused border stay visible. | Forward motion to the window observer. |
| Press the left mouse button on the background | The outline disappears on press. The border stays focused through hold and release. | Forward the observer's `Some(false)` to `set-retained-focus-outline(false)`. |
| Press an eligible key such as Left or Escape | The outline returns. Actual focus stays on the document. | Forward `Some(true)` to the same setter. |
| An unrelated host control accepts focus | Both the outline and the focused border clear. | Call `clear-retained-focus-paint()` before any synchronous redirect or clear. |

Call `observe_retained_outline` **after** `observe` on every window event. Set `allowed` to false for a host shortcut or an inline overlay. The observer checks actual Slint focus and popup ownership. The setter cannot create retained styling. Chrovelleaf controls using `PressCore`, Slider and RangeSlider publish accepted focus in the same window automatically.

## Windows results

**52 of 52 observations matched** on Windows 11 x64 with winit, software rendering and scale 1. Each theme used the same trusted 26 Chromium observations as the [earlier comparison](https://github.com/recelilious/chrovelleaf/pull/565). The stock host now also clears the styling when Before accepts focus. Win32 UI Automation, the Slint focus item and the software pixels were checked separately.

An additional **20 of 20 observations matched** in fresh Chromium 141.0.7390.37 and native windows. Both themes gave the following outline widths in pixels. The document kept focus throughout, the border kept its focused color, the draft and value stayed at 3, and no change callback fired.

| Release order after Ctrl+Left | Blur | Blank click | Both keys down | First release | Last release |
| --- | ---: | ---: | ---: | ---: | ---: |
| Left, then Ctrl | 2 | 0 | 0 | 0 | 0 |
| Ctrl, then Left | 2 | 0 | 0 | 0 | 2 |

React Aria evaluates modifiers at each key edge. A release can restore the outline only when the corresponding press started on the eligible background. This also prevents an Escape release from reaching the background after an overlay handled the press.

The isolated stock and extended consumers each matched 16 archived Chromium observations for focus redirects and clears. The numeric regressions also check accepted Button focus, disabled-target fallback to another actual owner, and clearing focus without a new owner. These checks do not exercise a live IME or physical devices.

## Reproduce on Windows

Use the [desktop lock](desktop-tests.md). Prepare an external consumer from the audited crate with `node tools/native-semantics/prepare.mjs stock $archive $stage --numbers`. Build its `consumer/Cargo.toml` with `cargo build --locked --features fixture,window-input`. Set `$exe` to the resulting `chrovelleaf-numbers.exe` and choose fresh private directories for `$capture` and `$order`.

```powershell
$common = @('-NoProfile', '-File', 'tools/check-numberfield-windows-focus.ps1',
    '-Executable', $exe, '-Profile', 'stock', '-WindowInput',
    '-BlankPointerOnly', '-RetainedOutline')
$blank = $common + @('-Output', $capture, '-ReuseChromium', $previousBlankCapture)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $blank
node reference/compare-numberfield-blank-pointer.mjs stock-integrated $capture

$keys = $common + @('-Output', $order, '-ModifierReleaseOnly',
    '-ReferenceDependencies', (Resolve-Path reference).Path)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $keys
node reference/compare-numberfield-modifier-release.mjs $order
```

Use a full, completed `-BlankPointerOnly` recording in `$previousBlankCapture`. For a first run replace `'-ReuseChromium', $previousBlankCapture` with `'-ReferenceDependencies', (Resolve-Path reference).Path`. The modifier check always needs a new browser run. Both replay commands require the opt-in marker from the observed native process and the expected native event order.

## WSLg results

**72 of 72 observations matched** across Fedora 44 WSLg Wayland and XWayland. Each client ran 18 checks in each theme at scale 1. The [stock baseline](numbers-verification.md#blank-presses-through-the-wslg-projection) differed on press, hold, release and accepted focus on Before in every run. With both stock signals connected, all four differences disappeared. The WSLg sequence covers Escape and Tab. The Ctrl+Left release comparison above is specific to Windows.

The tests used Windows RAIL input with a separate socket trace for each client. Each press required a foreground window hit **and** a corresponding winit move over the native blank area. Only completed runs with both checks counted. When the projected title included `[WARN:COPY MODE]`, Windows hit a different window during setup. The WSLg log reported a shared memory error and `use_gfxredir = 0`. After an idle restart, the successful runs reported `use_gfxredir = 1`. Treat this as a host observation. Keep both input checks enabled.

### Reproduce on Fedora

Follow the [external consumer build](numberfield-wslg-hold.md#reproduce-the-comparison) in stock mode. Run each combination of `wayland` or `x11` and `light` or `dark` separately under `tools/with-linux.ps1 -Desktop`. Use a new directory for `out`. Point `win32_capture` to the completed full Chromium blank-pointer capture above.

```sh
set -eu
mkdir -p "$out"
binary_hash=$(sha256sum "$exe" | cut -d' ' -f1)
archive_hash=$(sha256sum "$archive" | cut -d' ' -f1)
strace -f -e trace=connect -s 160 -o "$out/socket.connect" \
  python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$out/capture" \
  --archive "$archive" --blank-pointer "$theme" --retained-outline
PYTHONPATH=tools/linux python3 -B - "$out" "$binary_hash" "$archive_hash" <<'PY'
import json, sys
from pathlib import Path
from numberfield_hold_check import verify_identity
folder = Path(sys.argv[1])
receipt = json.loads((folder / "capture/protocol-input.json").read_text())
verify_identity(folder, receipt, sys.argv[2], sys.argv[3])
assert receipt["completed"]
assert b"Backend: software" in (folder / "capture/native-wire.log").read_bytes()
PY
node reference/compare-numberfield-blank-pointer.mjs stock-integrated \
  "$out/capture" --browser "$win32_capture"
```

## Recorded build

The archive came from [`dee51edf`](https://github.com/recelilious/chrovelleaf/commit/dee51edf0f5d9859b3df6cfab992728ac8e00af0). The subsequent verifier adds a Windows input sequence without changing the client. The results cover this development build. Standalone Linux, macOS, physical pointer input and presentation latency remain unverified here.

| Artifact | SHA-256 |
| --- | --- |
| Cargo package | `0b93ea1ced3658e966b01ced0856ce307293d80095019ecb9f659f44d9161e2c` |
| Stock Windows | `cb028f9aaa735d4130bb9f373b41562a7133446c5ba351e38b2da8bb4e2f7263` |
| Extended Windows, isolated checks | `02919906df69797066a32f3ae6c59f9db170c8c55ca2e81b3f412db12ff89d11` |
| Stock WSLg Wayland | `83c8424c4f0caa174d2f1062ea3d563f0858f53ddfad1ada77bdae4c0bf5a5d0` |
| Stock WSLg XWayland | `8440cc1db2432f76d9f00f1b87be1342d31488b68c08c738f3477c53821b6ee2` |
