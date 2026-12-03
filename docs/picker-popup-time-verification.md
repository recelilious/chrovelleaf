# Picker popover time fields

The [date control contract](dates-contract.md#time-editors-in-picker-popovers) defines the companion bindings. The [external dates example](../examples/dates-consumer/ui/main.slint) uses the existing `@chrovelleaf` import and routes the popup time callbacks through each picker.

## Reference and paired input

Run `npm ci --prefix reference`, then run `node reference/capture-dates.mjs <browser-directory> --popup-time-fields`. The browser fixture verifies S2 1.8.2 against the pinned npm integrity and Git revision `064154814f6de5cd96968947b982431f8e6ff605`. The 21 Chromium traces use Chromium 141.0.7390.37, Arial, 720 by 650 CSS pixels, DPR 1, light theme, reduced motion and the fixed time February 28, 2024 at 17:00 UTC in America/New_York. Playwright directs input to its dedicated headless page. The native fixture dispatches Slint window events to the consumer client only.

The paired assertions cover the following cases.

- Day omits both clock rows. Hour, minute and second include the corresponding clock segments. Single edits preserve the calendar day and hidden precision. Range edits preserve the other endpoint.
- Edit in the popover, return to the anchor and edit again, reopen, then replace the controlled value while open. A host assignment updates the editor without another value callback.
- Tab from the calendar grid into the time segments. Shift+Tab returns from the first time field to the grid and wraps from the calendar header to the end period in the range. Escape restores the trigger or the original editable segment. A time edit keeps the popover open.
- Start a provisional range and tab or click into the clock row. The default Select behavior commits the previewed dates, preserves both clocks, and emits one value change. With close-on-selection enabled, the close follows the value change. The keep-open path leaves the clock row available.
- In en-GB, type a clock before selecting a date, dismiss and reopen, then commit a date or range. On the keep-open path, select dates first and complete the clocks. Arabic RTL presentation shows localized digits and periods and mirrors the order of the fields.
- Check disabled and read-only behavior. A native-only test feeds the popover a partly populated controlled range, then verifies that the pending edit survives while completing the other endpoint. A second native-only test normalizes a skipped New York hour through the host resolver and verifies that both the field value and accessible hour reflect the resolver.

The comparison command is `node reference/compare-picker-popup-times.mjs <browser-directory> <native-directory> <comparison.json>`. It asserts the paired values, focus destinations and spacing and records crop dimensions and mean absolute RGB difference over the overlapping pixels.

## Run from the audited archive

Run from a clean project worktree. The staging script validates the archive inventory and relocates the example's build dependency to the extracted crate. Build before acquiring the desktop lock. The fixture mode saves the input and callback traces and two software-rendered popover crops.

```powershell
$project = 'E:/Dev/chrovelleaf'
$work = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/picker-popup-time-fields'
$proof = Join-Path $project '.project-local/picker-popup-time-fields/reproduction'
New-Item -ItemType Directory -Path $work,$proof -Force | Out-Null
$env:CARGO_TARGET_DIR = Join-Path $work 'target'
node tools/check-consumer-package.mjs --audit --save-archive $proof
$archive = Join-Path $proof 'chrovelleaf-0.1.0.crate'
$stage = Join-Path $work 'windows-stage'
node tools/stage-packaged-dates.mjs $archive $stage
cargo build --locked -j2 --manifest-path (Join-Path $stage 'fixture/Cargo.toml') --features fixture
$exe = Join-Path $stage 'chrovelleaf-dates-consumer.exe'
Copy-Item (Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-dates-consumer.exe') $exe
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
& "$project/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--popup-times', (Join-Path $work 'windows'))
```

For WSLg, stage the same archive a second time in the proof directory with `node tools/stage-packaged-dates.mjs $archive (Join-Path $proof 'fedora')`. Use `tools/with-linux.ps1` for the build and add `-Desktop` only for the windowed capture. In Fedora, set `CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"` and compile the staged `fixture/Cargo.toml` with `--locked -j2 --no-default-features --features fixture,wayland` or `fixture,x11`. Copy each built executable before building the other protocol. Use `SLINT_BACKEND=winit-software SLINT_SCALE_FACTOR=1` and invoke each copy with `--popup-times <native-directory>`. Use the projected WSLg socket and unset `DISPLAY` for Wayland. Use the projected `DISPLAY` and unset `WAYLAND_DISPLAY` and `WAYLAND_SOCKET` for XWayland. [Linux launcher and desktop serialization](linux-wslg.md)

## Desktop results

The staged archive from `daea184b4bc73dee7b8cf5a491fee16b16a97615` contains 164 files and is 759,297 bytes. Its SHA-256 is `32762602c802fef140e665cdde3ba9daa9712515235e47f9891b3de6178e5cff`. All three desktop runs used consumers built from that same archive.

| Client | Desktop evidence | Paired assertions |
| --- | --- | --- |
| Windows winit | Software snapshots from a real consumer window at scale 1. | Passed |
| Fedora 44 WSLg Wayland | Connected to `/mnt/wslg/runtime-dir/wayland-0` and created a 720 by 650 Wayland shared-memory buffer. | Passed |
| Fedora 44 WSLg XWayland | Connected to `/tmp/.X11-unix/X0`. The server reported the `XWAYLAND` extension. | Passed |

The second-precision crop was 304 by 368 pixels for DatePicker and 304 by 392 for DateRangePicker in all four captures. The browser and native range columns were 144 pixels apart, including a 16-pixel gap. Across the complete crops, mean absolute RGB difference against Chromium was 1.992 for DatePicker and 2.707 for DateRangePicker on each desktop client. The existing six-control date fixture also passed its paired Chromium and Windows isolated regression.

## Known differences and scope

- The pinned Spectrum calendar button is disabled for read-only pickers. Alt+Down from a read-only anchor still opens the dialog, and an hour increment inside it emits a value change. The native picker blocks that entry and protects the editor even when the host forces the popup open. Both disabled triggers block pointer activation.
- Native clock labels use the application's Slint translations. The Arabic comparison checks direction, digits and day periods with English native labels. The native range picker accepts separate endpoint placeholders. Complete bounds and the host's time-zone responsibilities are covered by the [date-time bounds verification](picker-date-time-bounds-verification.md#differences-and-scope).
- Clock entry within a pending range follows the same directed tests for focus and commitment. The comparison covers fine input at scale 1 on one viewport. System-wide focus, external assistive-technology clients, macOS, non-WSLg Linux desktops, touch and other scale factors remain untested for this feature.
