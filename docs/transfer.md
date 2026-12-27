# Drag preview, drop zones and file triggers

Import `DragPreview`, `DropZone` and `FileTrigger` from `@chrovelleaf` with the [consumer build helper](build.md). The [transfer contract](transfer-contract.md) identifies the pinned sources, public properties and event order.

Run the [standalone two-window example](https://github.com/recelilious/chrovelleaf/tree/2f3e0533ebea3dc15edef81a57f2bb1e3fef6de5/examples/transfer) with the `chooser` feature for native picking. Enter activates the source and selects the first compatible destination. Tab and Shift+Tab navigate compatible drop zones and wrap through the source. Enter drops and Escape cancels. If the compositor denies window activation, switch windows manually. The first destination accepts text and paths. The second accepts plain text. The chooser controls select files, multiple files or directory roots. The same program can demonstrate pointer negotiation within a window. Drag the two-item card into the drop zone to see the bitmap captured from `DragPreview`.

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features chooser
cargo run --locked --manifest-path examples/transfer/Cargo.toml -- --pointer
```

## Connect an application

- Build `DragPreviewItem` rows from the stable keys in the selection. Set `has-graphic` to reserve a leading graphic slot, or pass a description and let the preview grow in wrap mode. The view can provide pixels for a transport drag image.
- Use `chrovelleaf::transfer::DragSession` for a managed source offer and `DropPolicy` to resolve compatible types and operations. The host calls `enter-drop`, `move-drop`, `leave-drop` and `commit-drop`. Handle `dropped` and transfer ownership only if the host's move policy requires it. Configure `filled` and `replace-message` from the destination model.
- For Slint `DragArea` pointer drags, enable `pointer-drop-enabled` and implement `pointer-operation(data, proposed)` and `pointer-items(data)`. The first callback reads offer metadata and returns a `DropOperation`. The bridge uses Slint's clamped action for the active state. The second reads the commit payload. The in-window example passes a typed `Offer` through `DataTransfer::user_data()` and adds plain text and file path representations.
- Connect a pressable child's committed activation to `FileTrigger.open()`. Use the child as the focus destination in `restore-focus`. Snapshot the request in `choose(id)` and call `finish(id, paths)` on the Slint event loop. To use the shipped OS picker, enable the Rust library's `file-dialog` feature and pass the live parent window and `FileDialogOptions` to `choose_paths`. A host can instead use its own asynchronous picker with the same Slint callbacks.

### DragPreview geometry comparison

Use a repository source checkout and the locked Chromium setup in the [browser reference instructions](https://github.com/recelilious/chrovelleaf/blob/536239af900bc6775fefb1b64fd7c326e8abbe61/docs/reference.md). From the checkout, run `node reference/dragpreview-geometry.mjs <new-browser-dir>`. The browser fixture verifies the installed S2 source revision, pointer and hover media queries, and computed direction. It waits for the system Arial font and two animation frames before measuring the DOM and saving screenshots.

Use the same transfer example source for both archives. Extract the stock archive prepared from `536239af` and your candidate archive into separate empty staging directories. In each clean revision, use the [package audit](build.md#verify-the-package-archive) to save its archive with `--audit --save-archive <new-archive-dir>`. From the source checkout, stage and build each extracted copy using the following commands. Set `<staging-directory>` to the parent of the extracted folder. Pass `chrovelleaf-0.1.0` as `<archive-root>` for the historical build and `chrovelleaf-0.1.0-rc.2` for this candidate.

```sh
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "transfer", process.argv[1], process.argv[2])' <staging-directory> <archive-root>
cargo build --locked --manifest-path <staging-directory>/fixture/Cargo.toml
```

For Fedora, build explicitly with `--no-default-features --features wayland` or `--no-default-features --features x11`, and use the corresponding WSLg socket. Keep each resulting executable before switching builds. Use Arial on every host for a comparable text layout. The tests use an existing host font installation.

From the source checkout, pass the two binaries to the capture script. Use the [desktop guard](https://github.com/recelilious/chrovelleaf/blob/536239af900bc6775fefb1b64fd7c326e8abbe61/docs/desktop-tests.md) for foreground Windows runs and the Fedora launcher with `-Desktop` for projected WSLg runs. The native script requests software-rendered windows and records the window render scale, its wrapper allocations and its painted RGBA image.

```sh
node reference/capture-dragpreview-native.mjs <stock-executable> <new-stock-dir>
node reference/capture-dragpreview-native.mjs <candidate-executable> <new-candidate-dir>
node reference/compare-dragpreview-geometry.mjs <browser-dir> <stock-dir> <candidate-dir> <report.json>
```

Each comparison checks 96 cases across single, multiple, graphic, allocated stack, wrap and truncate examples, both themes and text directions, fine and coarse input, and render scales 1 and 1.25. The browser uses emulated pointer media and device scale. The native window sets the public `coarse-input` property and requests the two Slint render scales. Physical touch and monitor DPI transitions were outside these captures.

Chromium measures the coarse minimum as 62.5 CSS px. The three software-rendered native paths produced the same sampled front bounds with Arial.

| Case | Render scale | Chromium painted rows | Native stock rows | Native corrected rows |
| --- | ---: | ---: | ---: | ---: |
| Single coarse | 1 | 63 | 50 | 63 |
| Short stacked coarse | 1 | 63 | 58 | 63 |
| Single coarse | 1.25 | 79 | 63 | 78 |
| Short stacked coarse | 1.25 | 79 | 73 | 78 |

Windows (Win32), Fedora 44 on the WSLg Wayland socket, and Fedora 44 on projected XWayland each passed 96 paired cases. All 48 fine-input crops per backend are pixel-identical across native archives. Chromium includes partially covered pixels at scale 1.25.

The graphic measures 18 logical px in Chromium at both densities. The comparison checks its painted bounds and the mirrored badge against the DOM coordinates with a two-physical-pixel tolerance, and checks the six-logical-pixel intrinsic rear overhang on the right and bottom.

The height comparison aligns crops to the front card so its raster can be compared independently of the allocation. Across all three native Arial runs the three-line wrapped fronts paint 70 rows in fine mode and 83 rows in coarse mode at scale 1, compared with 72 and 84 browser rows. The report includes pixel deltas to expose text shaping and raster differences. [Issue and original platform evidence](https://github.com/recelilious/chrovelleaf/issues/563)

### Absolute placement in an allocated DragPreview

In RTL the front card aligns to the right edge of its allocation. It extends past the left edge if the allocation is narrower than the card. In LTR the front stays at the left edge. The rear keeps its physical offset of 4 logical px down and right. The natural allocation uses the front width at both densities, and the rear extends beyond it. If a Slint Rectangle directly contains the preview, omitting the width gives the preview the parent width. Bind `width: self.preferred-width` for an intrinsic preview within a wider parent.

When cropping a preview into a drag image, use the union of the painted cards. For a stack, the left edge is the lesser of the front's x and 4. The right edge is the greater of the front's x plus its width and its width plus 6. The top is zero, and the rear extends 6 logical px below the front. Let surrounding content leave room for these overhangs or apply clipping intentionally.

Use the same external archive staging procedure described above, starting with the stock runtime from #566 and the correction from #572. The absolute placement comparison uses these commands after building both external applications.

```sh
node reference/dragpreview-geometry.mjs <new-browser-dir> --allocation
node reference/capture-dragpreview-native.mjs <stock-executable> <new-stock-dir> --allocation
node reference/capture-dragpreview-native.mjs <candidate-executable> <new-candidate-dir> --allocation
node reference/compare-dragpreview-allocation.mjs <browser-dir> <stock-dir> <candidate-dir> <report.json>
```

Windows and Fedora 44 on projected WSLg Wayland and XWayland each passed 288 cases across both densities and directions, light and dark, and scales 1 and 1.25. Each backend kept 268 whole-physical-pixel front interior comparisons pixel-identical. The cases exercise intrinsic width, direct placement, explicit widths and widths assigned by the host layout. The output stores the tile's absolute raster origin, the browser wrapper and both card boxes, the native wrapper and the painted bands and union. The detector uses the foremost painted rows of the front and the rearmost rows of the back, which remain visible when most of the stack overlaps. It also compares the front interior pixel-for-pixel for whole-physical-pixel translations.

| RTL allocation | Fine front x | Coarse front x | Rear x |
| --- | ---: | ---: | ---: |
| Natural or equal to the front | 0 | 0 | 4 |
| Directly placed inside a 312 px host | 112 | 62 | 4 |
| 32 px narrower than the front | −32 | −32 | 4 |
| 6 px wider than the front | 6 | 6 | 4 |
| 288 px wide | 88 | 38 | 4 |

All coordinates in the table are logical pixels from the wrapper's left edge. The candidate keeps the 40 and 62.5 px fine and coarse front minimums. At fractional scale, raster extents can differ by one or two physical pixels. The captures use English text, browser pointer media emulation, and a Slint render-scale override. Physical touch, operating system DPI transitions, and rendering outside the tested Windows and WSLg configurations remain unmeasured. [Allocated alignment issue](https://github.com/recelilious/chrovelleaf/issues/572)

### DragPreview height in vertical flow

The preview reports the front card's height as its preferred height. A zero-spacing vertical layout places the next sibling at the front bottom, even when the rear paints six logical pixels farther down. A directly constrained host reserves its assigned height before that sibling. The cards keep their content heights and paint outside a shorter host unless the host clips them. A native drag-image crop still includes the full rear. The transfer example keeps the bitmap capture in its own surface. On Windows, the archived example presented a 206 × 46 px system OLE drag image. The separate target window measured card and badge pixels beyond the pointer glyph. Scripted desktop input verified Copy, Link, target rejection and Escape. The previous 288-case horizontal allocation comparison also passed with the corrected archive.

Use the archive staging procedure above, starting with the final #576 archive as the stock input. Once the external executables are built, use the same font for the browser and native app.

```sh
node reference/dragpreview-geometry.mjs <new-browser-dir> --stack-flow
node reference/capture-dragpreview-native.mjs <stock-executable> <new-stock-dir> --stack-flow
node reference/capture-dragpreview-native.mjs <candidate-executable> <new-candidate-dir> --stack-flow
node reference/compare-dragpreview-stack-flow.mjs <browser-dir> <stock-dir> <candidate-dir> <report.json>
```

The fixture runs 256 paired cases per backend. It covers short and wrapped descriptions with single and stacked previews, both directions and densities, light and dark, at scales 1 and 1.25. It measures the following sibling in natural and explicitly preferred vertical layouts and in 32 px and 136 px directly constrained hosts. A one-pixel marker on the actual sibling sits alongside the preview paint. This leaves both the absolute painted bounds and the independently measured sibling visible. [Stack flow issue](https://github.com/recelilious/chrovelleaf/issues/577)

| Natural-flow case | Density | Chromium sibling | Stock Slint sibling | Corrected Slint sibling |
| --- | --- | ---: | ---: | ---: |
| Short single | Fine | 40 | 40 | 40 |
| Short single | Coarse | 62.5 | 62.5 | 62.5 |
| Short stack | Fine | 52 | 58 | 52 |
| Short stack | Coarse | 62.5 | 68.5 | 62.5 |
| Wrapped stack | Fine | 100 | 106 | 100 |
| Wrapped stack | Coarse | 112 | 115 | 109 |

These logical-pixel offsets record the #577 archive comparison from the host top. Windows and Fedora 44 clients on both projected WSLg paths each passed 256 archive pairs. Each backend matched 224 browser sibling positions exactly. The remaining 32 cases used natural-height coarse wrapped Arial descriptions, with the native sibling three logical pixels above Chromium in both directions and with either one or two items. The stock renderer had the same text-height difference. The front and rear raster crops are identical between native archives in all cases.

The projected X11 witness connected to the WSLg XWayland server on `DISPLAY=:0` through `/tmp/.X11-unix/X0`. The same executable used in the matrix presented a viewable window, reported a software-rendered frame and exited zero. The projected Wayland witness committed a shared-memory buffer, received a compositor frame callback and exited zero. Independent review replayed all three raw matrices and matched each projected executable's digest to its protocol receipt. Browser pointer media and native render scale were set by the fixture. Physical touch and operating system DPI changes were outside this run.

### DragPreview wrapped text advance

The wrapped label and description use the resolved font's natural advance, including leading, to calibrate the renderer's line-height factor. The measurement stays at the actual font size. The hidden measuring elements live in a fixed zero-size container so their amplified measurements stay outside the preview's implicit layout constraints. For the pinned English Arial reference, the label advances are 18 and 22 logical px at fine and coarse density. The description advances are 16 and 18 logical px.

Stage the transfer example twice with the archive procedure above. Use the final #579 archive as stock and an audited #583 archive as the candidate. The example's data includes the repeated Stone text from the independent baseline and Ågyp cases with equal line counts and a two-to-three-line description threshold.

```sh
node reference/dragpreview-geometry.mjs <new-browser-dir> --multiline
node reference/capture-dragpreview-native.mjs <stock-executable> <new-stock-dir> --multiline
node reference/capture-dragpreview-native.mjs <candidate-executable> <new-candidate-dir> --multiline
node reference/compare-dragpreview-multiline.mjs <browser-dir> <stock-dir> <candidate-dir> <report.json> <stock-executable> <candidate-executable> --self-test
```

The comparison checks preferred heights, the physical marker belonging to the next sibling, and each label and description line's median painted row, horizontal ink coverage and foreground pixel count. Both capture manifests must match the browser font and the supplied executable digests. Each phase requires the complete configuration matrix and distinct rasters. Median ink rows keep detached accents and descenders in the line measurement. The report stores absolute ink row offsets and accumulated advance from the first line. It also checks every short single-line front byte for byte against stock. The self-test rejects repeated captures and cases, mismatched font and executable manifests, and raster mutations that erase the ID label, clip a trailing word or replace a text line with a thin stroke. Run the earlier flow comparator with `--calibrated` and the final #579 archive as its baseline to verify the automatic and constrained layout sizes and the rear paint bounds. [Wrapped line-height issue](https://github.com/recelilious/chrovelleaf/issues/583)

Windows 11 and Fedora 44 on both projected WSLg paths each matched all 256 logical preferred heights. On each backend, 48 front crops for single-line previews were byte-identical to stock. Across 880 measured lines per backend, the absolute median ink row and accumulated advance from the first line varied by at most two physical pixels from Chromium. Of the 256 next-sibling markers, 200 matched exactly and the others differed by one physical pixel. The independent Windows Stone replay matched all 48 preferred heights. The separate Windows calibrated flow test matched all 256 logical sibling positions and preserved the rear paint bounds and 128 short crops. The four-line coarse description now measures 112 logical px in natural flow.

The projected Wayland executable committed a 1120×752 shared-memory buffer to WSLg Weston and received a compositor frame callback. The projected XWayland executable reached `IsViewable` on `DISPLAY=:0` and reported a software-rendered frame. Both exited zero and their saved rasters matched the corresponding matrix frames byte for byte. Both passed the managed pointer fixture, which checks the dragged bitmap, accepted and rejected drops, and disabled-zone behavior using input directed to Slint. The comparisons use locally installed Arial, emulated browser pointer media, the native `coarse-input` property, and render scales 1 and 1.25. Physical touch, monitor DPI transitions, other fonts, non-WSLg compositors and macOS were outside this run.

The Windows OLE source fixture used the same archived consumer and a separate native target. At 96 DPI, Escape and target rejection canceled, then Copy and Link delivered both paths and the exact text. The 206×46 drag image contained both the card and the badge beyond the system pointer glyph. The input driver used DPI-aware screen coordinates and verified both fixture windows' hit points. See [the native source fixture](#outgoing-windows-drag) for the desktop guard and replay command.

### Paste into a focused DropZone

Enable `clipboard-paste-enabled` and implement `clipboard-items(mode)` in the application. Return `ClipboardContent { available: true, items }` after a successful clipboard read. For `ClipboardPasteMode.standard` (Ctrl+V or Shift+Insert), reuse the item key for alternate formats such as plain text and HTML. For `ClipboardPasteMode.plain-text` (Ctrl+Shift+V), return only the exact plain-text representation. If the host knows the clipboard is HTML-only, plain-text paste returns an available empty batch. An empty string is one plain-text item. An unavailable snapshot signals a failed or unavailable read.

The normal `dropped` callback receives Copy for paste. Read `delivery-x` and `delivery-y` for that callback's local coordinates. The current drag position stays available through `drop-x` and `drop-y`. A host menu command can call `paste()` on the focused zone. See [the clipboard contract](transfer-contract.md#clipboard-paste) for focus, key handling and callback order.

For native plain text, enable the Rust library's optional `clipboard-paste` feature and call `chrovelleaf::transfer::read_clipboard_text` with the live Slint window inside the provider. Map a returned string to one `TransferItem` of kind `text` and MIME `text/plain`. The example wires this helper to a zone with its own child editor and a sibling editor. The helper reflects the backend's result. A backend without a clipboard can supply an empty fallback string.

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features clipboard-paste -- --clipboard-paste
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features clipboard-fixture -- --clipboard-paste-isolated
```

The isolated check seeds a Slint test backend's in-process default clipboard. The `--clipboard-paste-probe` mode uses a real winit window, directed key events and injected fixture snapshots without accessing the desktop clipboard. The normal graphical example reads the application's system clipboard on a focused paste and shows the representation count.

On Windows, run the native fixture under the desktop guard. The helper creates a new local logon identifier with the current local token, opens a fresh noninteractive window station and seeds only its empty clipboard. An independently launched Slint process reads the known Win32 clipboard text using directed keys. The check verifies that the interactive clipboard sequence stays unchanged. [Win32 window-station clipboard scope](https://learn.microsoft.com/en-us/windows/win32/winstation/window-stations)

```powershell
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-dropzone-clipboard-windows.ps1',
    '-Executable', $consumerExe, '-Output', $newOutput
)
```

On Fedora, build the external example separately with `--no-default-features --features x11,clipboard-paste` and `--no-default-features --features wayland,clipboard-paste`. The native check launches its own Xvfb and starts nested Weston for the Wayland case. The independent GTK source supplies a known clipboard value. The driver sends XTEST to the private server. Use a fresh output path outside `/tmp`.

```sh
python3 -B tools/linux/check-dropzone-clipboard.py x11 "$x11_consumer" "$x11_output"
python3 -B tools/linux/check-dropzone-clipboard.py wayland "$wayland_consumer" "$wayland_output"
```

For guarded WSLg checks, run `tools/linux/smoke.py` with the appropriate projected protocol and append `--clipboard-paste-probe` after the executable. Require a mapped or configured software-rendered window, the shortcut and representation assertions, and clean exit. The projected run uses injected fixtures so the user's clipboard stays untouched.

## Reproduce local checks

Use Node.js, the pinned [browser reference dependencies](https://github.com/recelilious/chrovelleaf/blob/20205c5a343c07cc048b2b54988c4d20e45e5a24/docs/reference.md), Rust and Slint 1.19.1. Captures use the pinned Spectrum S2 1.8.2 package in Chromium, en-US, LTR, fine input, browser DPR 1 and winit/software. Both themes use the same background, font family and logical viewport. The comparison produces native and reference PNGs, exact color probes, changed-pixel percentages and mean absolute RGB channel differences per case. It asserts acceptance, rejection, enter/move/drop/exit ordering, keyboard focus transitions and reselecting a file without traversing the actual browser picker.

```sh
node tools/generate-transfer-tokens.mjs --check
cargo test --locked --features file-dialog
node tools/check-consumer-package.mjs --fixture transfer --features chooser
node reference/transfer.mjs
```

For Windows, set `CARGO_TARGET_DIR` to the local Cargo cache and `TRANSFER_OUTPUT_DIR` to an ignored artifact directory. From the transfer worktree, use the shared [desktop lock](https://github.com/recelilious/chrovelleaf/blob/20205c5a343c07cc048b2b54988c4d20e45e5a24/docs/desktop-tests.md) for both native input and foreground-dependent captures. Use an absolute path in `$exe` to the chooser-enabled build.

```powershell
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-transfer.exe'
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--verify')
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--pointer-verify')
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('reference/transfer.mjs', '--native', $exe)
foreach ($mode in '-OleOnly', '-AcceptOnly', '-CancelOnly') {
    $output = Join-Path $env:TRANSFER_OUTPUT_DIR $mode.TrimStart('-')
    & ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/check-transfer-windows.ps1', '-Executable', $exe, '-Output', $output, $mode)
}
```

Run the desktop script with `-OleOnly` for an external Windows drag, `-AcceptOnly` for scoped selection of one file twice, two files together and a directory, or `-CancelOnly` for scoped dismissal. The OLE check moves the desktop pointer between two fixture processes. The chooser checks use Windows UI Automation or a message sent to the identified dialog and verify the exact callback order.

Use `-FocusOnly` with the same desktop wrapper to run the visible FileTrigger alone. The script checks the parent HWND and the focused UI Automation element after native Escape and after choosing a fixture file. It then sends the first Enter while the parent is in the foreground and verifies that the trigger opens a new system dialog. The script waits on the fixture's own process and never refocuses the parent between completing the dialog and sending that key.

### Outgoing Windows drag

The standalone transfer example enables the Windows-only `windows-drag-source` feature explicitly. Run the two commands in separate terminals. Drag the preview to the blue area of the second window for Copy, or hold Ctrl+Shift for Link. The red area rejects the offer. Escape cancels an active drag. The source shows the Shell's result, and the target prints the received Unicode text and paths from the same OLE data object.

```powershell
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features windows-drag-source -- --native-drag-source
powershell.exe -NoProfile -Sta -File tools/native-drag-target.ps1
```

After building the feature-enabled example, run `tools/check-transfer-windows.ps1` with `-SourceOnly` in `tools/with-desktop.ps1`. The script drives both windows, asserts the two exact drop effects and checks that Escape and the rejecting area deliver zero drops. It compares small target crops with and without the system preview and looks for both the card background and its blue badge beyond the pointer glyph. The source uses `take_snapshot` from Slint's software renderer to crop the `DragPreview` in physical pixels.

### Incoming Windows files

**One fixed destination.** The winit file events carry paths. The example's basic bridge sends them to the first destination and uses its center. That point cannot tell you which zone was under the pointer.

**Several destinations.** Enable `windows-drop-target` on your Chrovelleaf runtime dependency. This works with stock Slint and the extended workspace. From a matching source checkout, run the two-zone example and drag a file from Explorer across both zones. Release over the second zone. Only that zone should receive the batch. Append `--disable-right` to check that dropping there is rejected.

```powershell
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features windows-drop-target -- --windows-drop-target
```

1. **Before window creation**, use `.with_window_attributes_hook(|a| a.with_drag_and_drop(false))` on the winit backend builder. This leaves OLE registration to the recipient. See the [Rust setup and receiver lifetime](https://github.com/recelilious/chrovelleaf/blob/main/examples/transfer/src/windows_drop.rs).
2. **On the owning UI thread**, register `WindowsFileDrop::attach` once for the live HWND. Supply the current Slint scale factor through a callback. Keep the registration until just before the window is destroyed.
3. **For each hit test**, use `point.logical` directly. Reject gaps and disabled zones with `None`. For a hit, return the zone ID and subtract its window-relative origin to get `Hit.local`. For example, a pointer at `(340, 80)` over a zone starting at `(300, 50)` gives `(40, 30)`. The adapter has already applied the scale. See [the Slint hit test](https://github.com/recelilious/chrovelleaf/blob/main/examples/transfer/ui/transfer.slint).
4. **On release**, return whether the destination accepted the batch. The adapter preserves native paths as Rust `PathBuf` values. The example uses UTF-8 strings in its Slint model. For mixed text and file offers, use [WindowsDropTarget](#incoming-windows-unicode-text) in place of the file-only registration.

[Windows incoming file contract](transfer-contract.md#windows-incoming-file-coordinates)

To reproduce the two-process check, build the feature-enabled example and use the desktop lock. The script offers two private files from a WinForms OLE source. It tests movement between adjacent zones, release in either direction and rejection outside or over the disabled zone. It records native window DPI separately from the Slint scale.

```powershell
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-transfer.exe'
foreach ($scale in 1, 2) {
    $output = Join-Path $env:TRANSFER_OUTPUT_DIR "windows-target-$scale"
    & ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/check-transfer-windows.ps1', '-Executable', $exe, '-Output', $output, '-TargetOnly', '-TargetScale', $scale)
}
```

### Incoming Windows Unicode text

With the same `windows-drop-target` feature, add `--accept-text` to the example. The left DropZone accepts `text/plain`. The right DropZone prefers files in a mixed offer and accepts Unicode text when the offer supplies text alone. The receiving host gets the Unicode string as `TransferKind.text` data. The sample writes its exact UTF-8 bytes as hex so that the trace includes line endings and combining marks.

```powershell
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features windows-drop-target -- --windows-drop-target --accept-text
# Run the independent source in a separate terminal.
powershell.exe -NoProfile -Sta -File tools/transfer-ole-source.ps1 -Directory $env:TEMP -Offer Text
```

Use `WindowsDropTarget::attach` for this API. As with `WindowsFileDrop`, turn off the toolkit's OLE registration and retain the HWND until the adapter is dropped. The hit test receives `OfferedFormats` and returns the eligible zone's `TargetHit` and selected `DropFormat`. Reject any location whose zone is disabled or has no compatible representation. On `TargetEvent::Drop`, consume the owned `DropPayload::Text` or `DropPayload::Paths` and return whether the host accepted the drop. A valid empty text string is delivered as one text item. The adapter reports Copy after the callback accepts. The existing `WindowsFileDrop` API continues to offer paths only. [Windows Unicode text contract](transfer-contract.md#incoming-unicode-text-on-windows)

To run the archived comparison, use separate ignored output directories for the merged file-only baseline and the text-enabled candidate. The archive staging recipe under [Outgoing X11 drag](#outgoing-x11-drag) also works on Windows. Use `--features windows-drop-target`, save `archive-audit.json`, and retain each resulting executable as `chrovelleaf-transfer.exe` next to the `.crate`. Run these checks in the desktop guard with fresh `text-run` and `legacy-run` directories for each stage.

```powershell
$check = @('-NoProfile','-ExecutionPolicy','Bypass','-File','tools/check-transfer-windows.ps1')
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList ($check + @('-Executable', "$baseline/chrovelleaf-transfer.exe", '-Output', "$baseline/text-run", '-TextTargetStage', 'Baseline'))
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList ($check + @('-Executable', "$candidate/chrovelleaf-transfer.exe", '-Output', "$candidate/text-run", '-TextTargetStage', 'Candidate'))
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList ($check + @('-Executable', "$baseline/chrovelleaf-transfer.exe", '-Output', "$baseline/legacy-run", '-TargetOnly'))
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList ($check + @('-Executable', "$candidate/chrovelleaf-transfer.exe", '-Output', "$candidate/legacy-run", '-TargetOnly'))
node tools/compare-windows-incoming-text.mjs $baseline $candidate
```

The replay checks the archive and binary hashes, the source and target identities, coordinates and callback ordering from the two raw logs, and the final source effect. It checks an exact text payload with a surrogate pair, a combining mark, a CJK character and CRLF, as well as a separate empty `CF_UNICODETEXT` offer. It also checks that mixed offers select the expected representation and that the legacy file-only API still delivers both private paths. The fixture uses a real OLE loop with desktop-guarded scripted input.

To replay a candidate run with forced render scale 2, add `-TargetScale 2` to its `-TextTargetStage Candidate` command, save it under `$candidate/text-run-scale2`, and pass `--scale2` to the comparison. Record the observed Win32 DPI separately from the forced Slint scale.

### WSLg

On Fedora WSLg, build the example once for each backend, as in the [WSLg guide](https://github.com/recelilious/chrovelleaf/blob/20205c5a343c07cc048b2b54988c4d20e45e5a24/docs/linux-wslg.md). File chooser builds use `wayland-devel` with the RFD default features. A desktop portal or Zenity supplies the Linux picker. Set `TRANSFER_OUTPUT` to the ignored Linux-visible artifacts directory. Run the following from Fedora. For any foreground-dependent run, invoke the Linux command through the Windows desktop lock.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
for protocol in wayland x11; do
  cargo +1.96.0 build --locked --manifest-path examples/transfer/Cargo.toml \
    --no-default-features --features "$protocol,chooser" || exit
  python3 -B tools/linux/capture-transfer.py "$protocol" \
    "$TRANSFER_OUTPUT/$protocol" "$CARGO_TARGET_DIR/debug/chrovelleaf-transfer" || exit
done
```

Compare each pair of Linux captures using `node reference/transfer.mjs --captures <protocol-output>`. Set `TRANSFER_FONT` to `DejaVu Sans` and point `TRANSFER_FONT_FILE` and `TRANSFER_BOLD_FONT_FILE` to matching files from Fedora's `dejavu-sans-fonts` package. The fixture serves them to Chromium from its isolated origin. The crate excludes these development fonts and documents. Windows uses the host-installed Arial.

Run `python3 -B tools/linux/check-transfer-x11.py <x11-binary> <output>` for the cross-client XDND trace. The script uses Python Xlib to create a separate source window, negotiate with the winit destination and serve the actual X selection. It sends scoped X11 protocol events and never moves the system pointer.

### Outgoing X11 drag

Use the optional `x11-drag-source` feature on Linux. Drag the example's preview into an XDND-capable X11 application connected to the same server. The app can request UTF-8 text or a list of local file URIs. It receives both when it requests both. The host attaches `chrovelleaf::transfer::x11_drag::X11DragSource` using its native XID, starts the offer during a real primary-button drag, and polls on the winit UI thread through the terminal result. Escape cancels before the adapter sends the drop.

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml \
  --no-default-features --features x11-drag-source -- --x11-drag-source
```

To build the example from the audited library archive, use an empty ignored output directory as `X11_DRAG_OUTPUT` and an ordinary Fedora build launcher. The staging helper relocates both the example's build dependency and its runtime dependency to the expanded archive. [Cargo archive process](distribution.md)

```sh
: "${X11_DRAG_OUTPUT:?Set an absolute ignored output directory}"
mkdir -p "$X11_DRAG_OUTPUT" "$X11_DRAG_OUTPUT/staged"
node tools/check-consumer-package.mjs --audit --save-archive "$X11_DRAG_OUTPUT" \
  > "$X11_DRAG_OUTPUT/archive-audit.json"
tar -xf "$X11_DRAG_OUTPUT/chrovelleaf-0.1.0-rc.2.crate" -C "$X11_DRAG_OUTPUT/staged"
node --input-type=module -e '
  import {stageFixture} from "./tools/distribution/consumer.mjs";
  stageFixture(process.cwd(), "transfer", process.argv[1], "chrovelleaf-0.1.0-rc.2");
' "$X11_DRAG_OUTPUT/staged"
cargo build --locked --manifest-path "$X11_DRAG_OUTPUT/staged/fixture/Cargo.toml" \
  --no-default-features --features x11-drag-source
```

Run these checks with `binary` set to the archive-built executable. Use the project desktop launcher for the projected WSLg run. For Xvfb the input stays in the private X.Org server. That check requires bubblewrap, Xvfb, Xauth, xdpyinfo and Python Xlib with XTEST. The projected verifier focuses the newly opened source by its Windows RAIL title and its native XID, uses `XWarpPointer` and XTEST for the pointer, and sends Escape to the verified Windows foreground window. The checks start a native recipient in a separate process and require input to reach the actual X11 windows.

```sh
python3 -B tools/linux/check-x11-outgoing.py xvfb "$binary" "$X11_DRAG_OUTPUT/xvfb-standard"
python3 -B tools/linux/check-x11-outgoing.py wslg "$binary" "$X11_DRAG_OUTPUT/wslg-standard"
python3 -B tools/linux/check-x11-outgoing.py --mode rail-cancel wslg "$binary" "$X11_DRAG_OUTPUT/wslg-cancel"
```

Run the extended modes on both servers with the same binary and new output directories. Set `server=xvfb` for private input or `server=wslg` inside the desktop-guarded Linux command. The Move check uses disposable files and a host callback that renames them only after a confirmed Move. The Link target announces support through a proxy while reporting the original target XID. The other modes destroy a peer window or deliberately withhold an acknowledgement.

```sh
for mode in move link-proxy destroy-target status-timeout finish-timeout; do
  python3 -B tools/linux/check-x11-outgoing.py --mode "$mode" "$server" \
    "$binary" "$X11_DRAG_OUTPUT/$server-$mode" || exit
done
```

The file-manager mode opens Thunar on X11 in a private D-Bus session with an empty destination. It validates both copied files and their unchanged originals. Keep the destination on a different file system from the source fixtures so Thunar selects Copy. By default the disposable destination is under `/tmp`. Set `--file-manager-destination-root` to another writable location if needed. An unpacked Thunar can be supplied with `--file-manager` and `--file-manager-root`. [Thunar file action selection at 05a586b](https://github.com/xfce-mirror/thunar/blob/05a586b8a0608b0d855e3153fcb5207b0b091ef5/thunar/thunar-file.c#L1890-L1954)

```sh
python3 -B tools/linux/check-x11-outgoing.py --mode file-manager "$server" \
  "$binary" "$X11_DRAG_OUTPUT/$server-file-manager"
```

To verify Move and Link, use `--file-manager-action Move` and `--file-manager-action Link` with separate output directories. These trials put the generated source files and destination on the same filesystem under the disposable directory selected by `--file-manager-destination-root`. Each trial holds Shift for Move or Control plus Shift for Link, performs an Escape cancellation before releasing the button, and uses a fresh gesture to drop. The archived application's preferred action matches the trial. Confirm the source's terminal action and compare the filesystem separately. The receipt includes X11 modifier masks, source and destination identities, result hashes and any symbolic link targets. The verifier retains only byte snapshots under `destination-bytes/` and deletes the disposable fixture tree.

```sh
for action in Move Link; do
  python3 -B tools/linux/check-x11-outgoing.py --mode file-manager \
    --file-manager-action "$action" "$server" "$binary" "$X11_DRAG_OUTPUT/$server-thunar-$action"
done
```

On projected WSLg, add `--file-manager-rail-pointer` inside the desktop guard. The helper places and verifies the Windows cursor at the drag origin in the focused source projection before sending the XTEST press. The receipt records the verified host cursor point for each gesture. The subsequent pointer motion uses X11, and Escape goes to the verified source projection through Win32.

Replay the earlier seven-mode matrix on Windows or Linux without opening a display. Use the directory with the audited `.crate`, `source-audit.json`, `fedora-build/`, and the live capture directories. Use `xvfb-<mode>` and `wslg-<mode>` for all seven mode names, including `standard` and `file-manager` (Copy). For retries, use `--runs` with a JSON object keyed by `xvfb` and `wslg` whose mode keys supply different capture directories beneath the same root. Use the selected runs' source and peer logs, receipts, original fixtures and retained copies. The replay checks the two server types and independent receiver identities, the recorded terminal cleanup, the peer payloads and the actual files Thunar copied. `--self-test` checks that incomplete and interchanged capture sets are rejected. The replay uses recorded cleanup observations from the live input driver.

```sh
node tools/compare-x11-outgoing.mjs "$X11_DRAG_OUTPUT" \
  "$X11_DRAG_OUTPUT/offline-comparison.json" --self-test
```

The adapter offers Copy, Move and Link when the host includes them. The receiving application may choose Copy when the requested action is unavailable and Copy is allowed. The host decides how to handle a confirmed Move. The drop uses the first sampled root point with the button up, so rapid motion between samples can affect the final coordinates. Custom desktop drag cursors and icons, cross-server or Wayland destinations, Direct Save, modifier-driven selection of actions, touch, and incremental data beyond the single-property limit are outside this transport. The host can keep its DragPreview visible inside the source window. [X11 outgoing file and text contract](transfer-contract.md#x11-outgoing-text-and-files)

### Outgoing Wayland drag

Enable the optional `wayland-drag-source` feature in a native Wayland session. Drag the preview into a separate native Wayland application. The example offers UTF-8 text and two local files, and reports Copy or Move when the recipient finishes. The host can request cancellation before release. Escape depends on whether the compositor handles it or delivers it to the source. [Wayland outgoing contract](transfer-contract.md#wayland-outgoing-text-and-files)

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml \
  --no-default-features --features wayland-drag-source -- --wayland-drag-source
```

A Slint/winit host keeps the native window alive, attaches `chrovelleaf::transfer::wayland_drag::WaylandDragSource` on its UI thread, and calls `begin` from its recognized primary-pointer gesture. Supply the raw Wayland display and surface from the winit window. The transport observes the real button serial on that connection. Continue driving the normal event loop and poll the adapter until it returns the result. The host owns any filesystem changes after a confirmed Move.

Build the standalone application from the audited archive with the `wayland-drag-source` profile and `--backend wayland` on Fedora. The [archive staging recipe](#outgoing-x11-drag) also works with `--no-default-features --features wayland-drag-source`. Set `binary` to the resulting executable and use fresh ignored output directories. The private test uses nested Weston with its own Xvfb display and GTK 3, PyGObject and Cairo. The projected test uses the real WSLg Wayland socket and a separate GTK process. Run the projected command through the project's desktop launcher and leave both projected windows at their compositor-assigned positions. The receipt records the input route, the real pointer serials, the result of sending Escape and the mapped Wayland libraries. It distinguishes an Escape cancellation from the example's explicit host cancellation, exercised before pointer release when Escape has no effect. [Syntax for reproducible license builds](https://github.com/recelilious/chrovelleaf/blob/0ca2f27/docs/release-licenses.md#reproduce-a-binary-inventory)

```sh
python3 -B tools/linux/check-wayland-outgoing.py "$binary" "$TRANSFER_OUTPUT/wayland-private"
python3 -B tools/linux/check-wayland-outgoing.py --wslg "$binary" "$TRANSFER_OUTPUT/wayland-wslg"
```

The native adapter uses the initial single seat and the origin surface's primary pointer. The compositor owns destination tracking. The source reports a confirmed Copy or Move, cancellation or a finish timeout. Touch, pen, desktop drag icons, Link, other seats and transfers above the serialized byte cap are outside this transport.

### Incoming Wayland files

Run `cargo run --locked --manifest-path examples/transfer/Cargo.toml --no-default-features --features wayland,wayland-file-drop -- --wayland-file-drop` in a native Wayland session. The example attaches the recipient to a live Slint/winit surface and routes surface coordinates to a `DropZone`. Keep the native window alive until the adapter stops. Copy an existing file into the zone from a Wayland file manager or another client that offers `text/uri-list` and Copy.

For a repeatable local check, build the feature-enabled example and run `python3 -B tools/linux/check-wayland-file-drop.py <absolute-executable> <new-output-dir>`. The script requires Fedora's Weston X11 backend, Xvfb, Xauth, Xdotool, bubblewrap, Python Xlib, and GTK 3 with PyGObject and Cairo. It creates a private nested Weston/Pixman display, sends input only to its private Xvfb server and uses two distinct native Wayland client processes. Fixture files and input stay in the private session. The logs record the negotiated Wayland events and the native `DropZone` callbacks.

### Incoming Wayland UTF-8 text

Run the same example with `--wayland-drop-target` to receive text or paths. Drop UTF-8 text from a native Wayland application. The left zone accepts plain text and prefers `text/plain;charset=utf-8` when both text names are offered. The right zone chooses files when available and otherwise uses the same text rule. The example emits the text bytes as hex, including line endings and the valid empty string. `--disable-right` disables the second zone. [Wayland Unicode text contract](transfer-contract.md#incoming-utf-8-text-on-wayland)

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml \
  --no-default-features --features wayland,wayland-file-drop -- --wayland-drop-target
```

Attach `WaylandDropTarget` to the live `wl_display` and `wl_surface` of the consumer. Call `poll` on its UI thread while the toolkit continues dispatching its own queue. Use the `OfferedFormats` argument to choose one `DropFormat` and return a `TargetHit` only for an eligible location. The `TargetEvent::Drop` callback receives one owned `DropPayload`. Return `true` after the application accepts it and clears its hover. Return `false` to clear hover without sending `wl_data_offer.finish`. `WaylandFileDrop` remains the file-only adapter.

Use the [archive staging recipe](#outgoing-x11-drag) twice with `--no-default-features --features wayland,wayland-file-drop`. Retain each `archive-audit.json`, `.crate`, and independently built `chrovelleaf-transfer` in its own ignored evidence directory. Use Fedora's ordinary project launcher for private Weston input and add `-Desktop` to the project launcher for the projected WSLg commands. Use fresh output directories.

```sh
python3 -B tools/linux/check-wayland-text-drop.py weston baseline "$baseline/chrovelleaf-transfer" "$baseline/weston-baseline"
python3 -B tools/linux/check-wayland-text-drop.py weston candidate "$candidate/chrovelleaf-transfer" "$candidate/weston-candidate"
python3 -B tools/linux/check-wayland-text-drop.py weston legacy "$candidate/chrovelleaf-transfer" "$candidate/weston-legacy"
```

Repeat on the guarded desktop with `wslg` as the endpoint and in the output names. Replay the binary and archive hashes, native source and destination identities, source terminal events and exact callback and payload logs with `python3 -B tools/linux/compare-wayland-text-drop.py "$baseline" "$candidate"`. Private Weston runs must be complete. The replay distinguishes an incomplete WSLg attempt from a completed projected transfer and retains the observed failure evidence. The projected fixture identifies its two RAIL windows by title, preserves their compositor-assigned positions and verifies the Win32 hit before sending input.

Run `python3 -B tools/linux/check-transfer-chooser.py <wayland|x11> <output> <binary> --mode <cancel|file|directory>` using the foreground Linux desktop wrapper. The test starts a private D-Bus session, enables accessibility there and acts only on the named GTK picker. It checks one `restore-focus` callback before the native outcome, then waits up to three seconds for the parent to regain winit focus and for AT-SPI to report the trigger as focused.

### Incoming X11 UTF-8 text and local files

Enable `x11-drop-target` for an X11-only Slint example. A conforming XDND client can copy text into either zone and files into the right zone. The left zone selects text when both representations are offered. The right zone selects files. Use `--disable-right` to test rejection.

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --no-default-features --features x11-drop-target -- --x11-drop-target
```

An external host passes its live winit X11 window ID to `X11DropTarget::attach` with the same display name used by the backend. Keep the window alive and poll on the UI thread with the current render scale, a logical hit test and a callback for the typed route. On Enter and Move, send zone-local coordinates to the DropZone. Send Leave when directed and commit accepted data on Drop. The callback returns whether the host accepted it. The Rust payload preserves native path bytes. This example accepts paths the Slint string model can represent. The usual Slint imports and stock winit file bridge remain available. A peer sending directly to the host XID bypasses the typed proxy and follows winit's original file route. [Incoming XDND contract](transfer-contract.md#x11-incoming-text-and-files)

The development-host comparison uses the stock and candidate external consumer executables, their original Cargo archives, and a new output directory. Supply absolute paths outside `/tmp`.

```sh
python3 -B tools/linux/check-x11-incoming.py xvfb "$stock" "$candidate" "$stock_archive" "$candidate_archive" "$output"
```

Use `xvfb` for an isolated X.Org server and `wslg` inside the shared desktop guard for the projected WSLg XWayland socket. The independent Python-Xlib peer sends native XDND messages and serves actual X selections on its own connection. The fixture records archive and executable identities, process and window IDs, the coordinates, selected atoms, operations, terminal replies and cleanup. The test covers X11 protocol traffic between native clients. Physical pointer input and the compositor's Wayland-to-X11 bridge are outside its scope.

Use the GTK 3 peer to reproduce the native pointer gestures separately. This check starts its own Xvfb, uses XTEST to move and release the pointer, and needs GTK 3 with Python GObject bindings, Python-Xlib, `xvfb-run`, `xauth` and `xdpyinfo`. It verifies stock and typed results for Unicode, empty text and a mixed text and file offer. Use a fresh caller-owned directory for its logs and receipts.

```sh
python3 -B tools/linux/check-x11-incoming-gtk.py "$stock" "$candidate" "$gtk_output"
```

## Local platform evidence

### Clipboard verification

The [#492 browser comparison](https://github.com/recelilious/chrovelleaf/issues/492) used pinned S2 1.8.2 and trusted headful Chromium 141.0.7390.37 on Win32, Fedora Xvfb/X11 and private Fedora Weston/Wayland. Ctrl+V, Shift+Insert and Ctrl+Shift+V each produced one Copy callback when the zone owned focus. One repeated Ctrl+V key-down and two separate Ctrl+V presses each produced two. Ctrl+Alt+V, Ctrl+Insert, Alt+Insert and Shift+V produced zero. An editor handled its own paste without sending a zone callback. With one plain-plus-HTML item, Ctrl+V and Shift+Insert preserved both representations. Ctrl+Shift+V kept the exact `text/plain` value. When the clipboard held only HTML, Ctrl+Shift+V still produced one Copy callback with zero rows. A separately seeded primary selection on X11 stayed unused. The prior `036ac8a5` Slint archive on Windows received no zone callback for Ctrl+V with the same in-process setup, and the sibling TextInput pasted the seeded value.

The external candidate library was built from the audited `d0985df4` archive with SHA-256 `813203a9f850020f95bc6ecdbddaf20dc22e335f6cb27f4c310aeeb38f5ecb4c`. The Windows in-process fixture and the separate Win32 clipboard source and recipient both matched the browser's shortcut counts. Every native delivery matched the seeded text with Copy at `(0, 0)`. An occupied noninteractive station was left intact. The final check used a fresh local logon and empty station, cleared its owned fixture data and observed an unchanged interactive clipboard sequence. Input was directed to the Slint window. The isolated provider matched the requested representation mode on every shortcut. It preserved HTML in standard paste, kept an empty result distinct from an unavailable read, kept independent child and sibling focus, and delivered a Move drag at `(31, 44)` after a Copy paste without another enter or exit.

On Fedora 44, native GTK 3 clipboard reads passed on private X.Org Xvfb 21.1.26 and Weston 15.0.1 nested on Xvfb. Each run sent Ctrl+V, Shift+Insert and Ctrl+Shift+V to the zone through XTEST, exercised four rejecting chords, then sent Ctrl+V to the sibling. The Slint processes received three exact Copy drops and one ordinary editor paste. The Xvfb fixture focused the identified toplevel explicitly because its private server did not run a window manager. Fedora's in-process fixture also matched the shortcut results. Both external WSLg clients passed the shortcut and lifecycle checks with directed input and supplied fixture content. The Wayland client configured an `xdg_toplevel` and attached a software buffer. The XWayland client mapped its own software-rendered window on the projected X0 socket. These projected checks use isolated provider snapshots. WSLg desktop clipboard transfer, native clipboard HTML and file formats, physical input and macOS remain unverified for this adapter.

The independent executable SHA-256 values were `cd3dd76220908c18a9314d45518d383998dea821000ec12a5f30bc9dcf5af355` on Windows, `3128a57406ec608bbd0ce9195353d608f3aefc09b7237a93d1b91da929aba5d5` for Fedora X11, and `21db06f505988eff906283070db66bac3c333fcc8e4e76a1720835a0d72d1907` for Fedora Wayland.



The private X.Org Xvfb 21.1.26 trial on Fedora 44 used an isolated X display and a separate Python-Xlib source. The Slint 1.19.1 and winit 0.30.13 software applications came from the stock archive at `2f6bbd13` and candidate archive at `f9592b4f`. The candidate archive SHA-256 was `52170d17ac6cb49dfcdfdbf4aaad897436345b378a9c873c83e909a9368e6e85`. Its external example used the lifecycle fix at `f08870bf` and produced executable SHA-256 `4e4c93771a51bce720de9242084596e883c02d073d75c59def246cdba1610644`. The stock executable SHA-256 was `a97a09352ff1d8b28268bb8e37d0a1e1c41d3638671d78eb958e2c9f705da262`.

The stock application rejected offers of each of the three text atoms, canceled a file hover and copied two local paths. The candidate passed 30 typed trials. It copied exact Unicode and CRLF, a true empty property and whitespace, selected text or files in adjacent zones, and cleared the earlier hover before entering the next zone. At render scale 2, a physical release at `(360, 84)` resolved to logical `(180, 42)`. A disabled zone and a zone disabled between Status and Drop both rejected without requesting data. The peer checked the release timestamp, exact selection target, original host XID in the replies, single Finished on repeated Drop, and destruction of the private requestor. It verified the XDND 4 and 5 reply fields, the 256 KiB direct and incremental boundaries, malformed and truncated conversion refusal, and retry after timeout. An incomplete INCR transfer and a silent selection owner ended after 5.022 s and 5.030 s, respectively. A peer targeting winit directly repeated the five stock lifecycle trials without a typed delivery. Clipboard and primary ownership remained unchanged across the runs.



The guarded Fedora WSLg run used XWayland 24.1.6 at `/mnt/wslg/.X11-unix/X0` with the same two archive-built executables. The first attempt started once the candidate reported attachment and received a rejecting Status for the first UTF-8 offer. The fixture now waits for the mapped host's X11 size and origin to remain stable before sending Position. A repeat completed all 30 typed trials, the five stock trials and the five direct-to-winit trials. The stalled INCR and silent owner took 5.033 s and 5.020 s. The scale-2 physical and logical coordinates matched the Xvfb run. Source and target ran in separate processes, requestors were destroyed, and the temporary files were removed. The stock and candidate windows both closed through the X11 window protocol.

An independent private Xvfb check also drove a GTK 3 X11 source and the same archived Slint target with XTEST. The real GTK drags copied multiline Unicode with combining text, copied an empty string, and copied both local paths from a mixed offer across the adjacent zones. GTK reported Copy and recorded one data request per drop. The projected comparison used protocol messages from the native X11 peer. Projected desktop-origin drags, cross-protocol drag from a Wayland client, and physical Linux input remain untested for this adapter.

For [#459](https://github.com/recelilious/chrovelleaf/issues/459), the stock file-only recipient built from `ddbe1f10` rejected `text/plain`, `text/plain;charset=utf-8`, and an empty text offer. It copied a two-path URI list. The `cecf76ec` candidate ran ten native GTK-to-Slint gestures on Fedora's private Weston 15.0.1 and X.Org Xvfb 21.1.26. Both MIME names preserved the exact Unicode bytes and CRLF, LF and CR line endings. The empty text drop emitted one typed item and one Copy finish. Mixed offers selected UTF-8 text on the left and URI list on the right. The source confirmed each of the five accepted gestures. Leaving, release outside, a disabled target, a Move-only offer and an explicit host rejection each produced source cancellation. The host rejection requested the bytes, received the Wayland drop, and destroyed the offer without `finish`. The candidate's legacy API repeated the stock four-case result. Physical Linux desktop input remains unverified.

The WSLg 1.0.73 Weston endpoint at `/mnt/wslg/runtime-dir/wayland-0` showed configured Wayland surfaces and committed software buffers from the GTK source and Slint target in both archive runs. Its Windows projections added a `[WARN:COPY MODE]` caption prefix. After matching those exact fixture windows, Win32 hit testing at the source coordinates returned a different `Chrome_WidgetWin_1` window, including with the fixture in the foreground and raised without repositioning. The guard stopped before pressing the button. Projected text delivery and the projected URI-list regression remain unverified on this desktop.

The outgoing Wayland example was built with Rust and Cargo 1.96.0 on Fedora Linux 44 x86-64 with Slint 1.19.1, winit 0.30.13 and the software renderer. The clean `b17a35c` Cargo archive has SHA-256 `303d3c96d791ebf37328e9eb666764431ce2ce84a776cb41ebcc3f166f6e330e`. The external consumer built from that archive has SHA-256 `a7b08e5e01f0d06d53ad1d776a85100efc78f02e53d5fea8dbf11c1fb32b0a4f`. Both of the consumer's Chrovelleaf dependencies come from the extracted crate. The license inventory recognized 339 compiled packages and retained notice files for `wayland-client` 0.31.15 and `rustix` 1.1.6. The ELF imports were the system dynamic loader, glibc, Fontconfig and libgcc. The Wayland library is loaded at runtime and the native check records its mapped filename. [Distribution and binary licensing](distribution.md)

Private Weston 15.0.1 with Pixman ran on its own X.Org Xvfb 21.1.26 server. XTEST input reached the Slint and GTK 3.24.52 processes through their native Wayland connections. All seven `start_drag` requests used distinct serials from the source surface's primary-button events. The GTK client received exact UTF-8 text and two escaped CRLF-terminated paths in the Copy, Move and subsequent Copy gestures. Rejection, return to the source, explicit host cancellation and destruction of the target before release each produced one `Cancelled`. Each gesture destroyed its source and released its temporary device. Escape during the pointer grab produced no cancellation before release. The explicit host request canceled that gesture before release, and the next Copy succeeded. In an earlier target-loss probe, the button was released without waiting for the peer's display sync. Weston sent `dnd_drop_performed` and no finish. The source returned `TimedOut` after approximately five seconds. The source mapped the host's MIT-licensed `libwayland-client.so.0.26.0` from Fedora's `libwayland-client` 1.26.0 package.

Leaving both windows at their compositor-assigned positions passed all seven gestures on WSLg Weston 9.0.0 through `/mnt/wslg/runtime-dir/wayland-0`. The guarded Win32 driver verified the named projected windows and actual hits. Each `start_drag` serial matched a primary-button press on the Wayland source. The independent GTK client received the exact UTF-8 text and two escaped file URIs in the Copy, Move and subsequent Copy gestures. Rejection, return to the source, explicit host cancellation and synced target destruction each produced one `Cancelled`. Both temporary Wayland objects were released after each gesture. Physical Escape had no effect during the grab in this session. Explicit host cancellation finished before pointer release and the next Copy succeeded. The client traces in this check contained no broken pipe or protocol error.

The first two guarded WSLg attempts positioned both windows through Win32. Both native windows were configured and the RDP RYO seat advertised a pointer. In the second attempt the driver also checked the titles, foreground window, native hit and actual cursor coordinates. Wayland sent keyboard focus but no pointer enter, motion or button event. Keeping the source at its compositor-assigned position in a subsequent attempt restored pointer delivery. The source used the genuine press serial 47 in `start_drag`. Moving into the Win32-positioned GTK window canceled the source before release, and the peer received no offer. The source destroyed its drag source and released its temporary data device.

For outgoing X11, the transfer example built independently from the audited `de2518e` source archive with SHA-256 `1f6a1eb8dc859868adc8297fed302f3f06ed97df17cf9e1bc2699bb625c34128`. Both display servers ran the executable with SHA-256 `2143bbb088951bdd653d624fbc3e8e65a0bec37a62f52241bda105070038de1a`. The private Fedora 44 X.Org Xvfb 21.1.26 server used its own authorized `:93` socket and XTEST pointer and keyboard input. Six successive drags reported Copy, rejected, Copy after a delayed status across A → B → A, left, Escape cancellation, then Copy. The peer verified the four MIME atoms, UTF-8 text, two escaped local URIs, `TARGETS`, `TIMESTAMP` and `MULTIPLE`. Each terminal gesture released selection ownership. The clipboard and primary selection owners retained their initial values.

After the 64 KiB text-boundary correction, the public `x11-drag-source` example was built again from the clean `d6772cb` archive. Its SHA-256 was `983919a024483c26fa21b6324734ccb5a9b66502fcb09ce6540b43582d8f684e`. Both checks used the same external executable, SHA-256 `ef0280561c0cd2ed408d3e03b658256f4669cce8619594766ecb768dd028ca07`. On private X.Org Xvfb 21.1.26 a separate peer received Unicode text and two escaped local paths. The six gestures ended in Copy, rejection, Copy after re-entry, leave, cancellation and a new Copy. Selection ownership cleared after each gesture. On Fedora WSLg XWayland 24.1.6 the first attempt missed the simulated press. The guarded repeat delivered Escape to the projected source window, released selection ownership and completed the next Copy. Use the `standard` and `rail-cancel` checks under [Outgoing X11 drag](#outgoing-x11-drag) to reproduce these two runs. The detailed Move, Link, proxy and timeout observations above remain scoped to `de2518e`.

Separate private Xvfb runs confirmed Move and Link on the wire and in the source result. During Move an extra requestor window was destroyed and the main target still received the payload. The consumer renamed its two disposable files after confirmation. The Link peer used a validated proxy while replies identified the actual target. Destroying the hovered target ended with `Left`. An unanswered status ended after 1.03 s. An unanswered finish ended after 5.04 s, after the peer had received the data.

Earlier Fedora WSLg XWayland 24.1.6 checks at `:0` used `/mnt/wslg/.X11-unix/X0`. The winit/software source and the native peer had separate process IDs and mapped windows. The standard six outcomes, data assertions and selection cleanup checks passed under the desktop guard. Pure XTEST motion initially left the pointer at its prior root position, and projected Escape delivery varied in repeat runs. In that set of runs, Move, Link, proxy, destroyed-window and timeout checks were measured on private Xvfb. Physical input latency remains unmeasured.

The focused `rail-cancel` run identifies the source's new Windows RAIL window before starting the peer. It verifies foreground focus on that window, holds Escape through Win32 and completes a second gesture with Copy. The Windows helper is development-only and input is covered by the same desktop guard.

The [#309 follow-up](https://github.com/recelilious/chrovelleaf/issues/309) used the same independent `d9cb331` archive-built consumer on private X.Org Xvfb 21.1.26 and Fedora WSLg XWayland 24.1.6. The archive has SHA-256 `40e3b8426d2a3da3690b36549a034746f778fcbf79b6f795bff04f65a0686f5d` and the executable has SHA-256 `68ccb7421dc2a5ebbd53484b9e871cb692258ff3839ba2207c1cb5edfce7214b`. Both tested Copy fallback from a Move request, an incompatible target, delayed status across A → B → A, leaving and cancellation. An independent wire peer also confirmed Move with a separate selection requestor disappearing, Link through a validated proxy with the real target identity, and `Left` after destruction of the hovered target. Both peers verified the advertised types and exact Unicode text and two escaped local URIs where delivery occurred. Each terminal result relinquished `XdndSelection` and left the primary button released. The clipboard and primary selection kept their initial owners.

The unanswered Position ended in about 1.03 s on each server. The unanswered Finished ended in about 5.03 s on Xvfb and 5.01 s on XWayland, after the peer received the exact payload. The projected Move first missed its XTEST press and the standard sequence first stopped at a missing XTEST Escape. Focusing the titled RAIL window before the press and using Win32 Escape passed the repeat runs. The adapter behavior and public API stayed the same.

On private Xvfb, a wire capture showed Fedora 44 Thunar 4.20.9 requesting `text/uri-list` at the first pointer position and choosing an operation after the next motion. A same-file-system run requested Copy and received a Move status. The source rejected that action and sent `XdndLeave` before any drop. Across file systems, Thunar sent Copy status and a successful Copy finish. The same archived executable and Thunar package copied the two files on projected XWayland as well. The verifier matched the resulting bytes on both displays and confirmed that the source files were intact. The projected verifier identified the Thunar client beneath its reparented X11 window. These checks cover the managed desktop route on this workstation. Bare-metal X11, other file managers and physical input latency remain unmeasured. [Thunar URI request on hover at 05a586b](https://github.com/xfce-mirror/thunar/blob/05a586b8a0608b0d855e3153fcb5207b0b091ef5/thunar/thunar-standard-view.c#L3225-L3290)

The [#327 follow-up](https://github.com/recelilious/chrovelleaf/issues/327) used that same `d9cb331` archive and Fedora Thunar 4.20.9 in six fresh sessions. Private X.Org Xvfb 21.1.26 on `:93` used XTEST. Fedora WSLg XWayland 24.1.6 on `:0` used the verified Win32 cursor position before the XTEST press and the X11 motion. Early projected Move attempts missed the initial XTEST press or timed out waiting for Thunar to map. An early projected Copy also missed its press. With the verified cursor position, the projected suite completed Move, Link and the cross-filesystem Copy regression.

Both servers recorded Button1 plus Shift (`257`) for Move and Button1 plus Control and Shift (`261`) for Link. Each same-filesystem trial ended once with `Cancelled` before release and once with the requested accepted action on the next gesture. Cancellation preserved the two source files and left the target directory empty. Move removed both original paths and preserved the original bytes, inodes and owners in Thunar's destination. Link created two symbolic links that resolved to intact originals, with matching bytes. Copy preserved the source files and copied the exact bytes across device boundaries. Each gesture cleared `XdndSelection` and released Button1 and the trial's modifiers. The primary selection and clipboard kept their previous owners.

The managed trace dispatches scoped Slint keyboard events to real winit windows. Its assertions cover copy negotiation when the source also allows move, delivery of both text and a Unicode path, destination focus after commit, type rejection, wrapping to the source, Escape and focus reuse. The pointer trace dispatches scoped Slint pointer events and verifies rejected and accepted offers, the bitmap preview input, one committed batch and exit, and the final source action. The chooser trace uses scoped Enter and Space, a stale completion, repeated activation while pending, two selections of the same name, and cancellation. On all three backends, scoped tests verify that disabled controls reject activation and delivery. Disabling an active zone produces exactly one exit. Dismissing a request after disabling its trigger produces exactly one cancellation and leaves focus with the host.

The example built from a locally generated crate archive on Windows and on both WSLg backends. The WSLg archive check also confirmed real rendered windows through each projected socket.

The outgoing source ran on Windows 11 with winit/software at scale 1. A separate WinForms process registered a genuine OLE target and used the Shell drop-target helper to display the source bitmap. The target received exactly one Copy and one Link, each with the Unicode text and two fixture paths. Escape and releasing over the rejecting region each produced cancellation. The 206 × 46 px preview changed the sampled 1,800 target pixels beyond the pointer, including the card and the blue count badge.

The incoming adapter ran on Windows 11 build 26200 with Slint 1.19.1 and winit 0.30.13. At Win32 DPI 96, the right zone received a release at client physical `(210, 70)` with Slint scale 1 and `(420, 140)` with the Slint scale overridden to 2. Both releases resolved to window logical `(210, 70)` and zone-local `(45, 45)`. Each run crossed the adjacent zones in both directions, exited the old zone before entering the new one and copied one batch of two paths per accepted release. Releasing outside the zones or over the disabled right zone delivered no batch. The development peer still reported Copy in those rejecting regions. An instrumented run confirmed that the recipient returned `DROPEFFECT_NONE` from OLE hover and received `DragLeave` on release outside. A COM-level test also checks `DROPEFFECT_NONE` for a rejected point and a Move-only offer. Native DPI above 96, mixed-DPI monitors, and feedback from Explorer remain unverified.

For [#452](https://github.com/recelilious/chrovelleaf/issues/452), trusted Chromium 141.0.7390.37 drags against pinned S2 delivered a single `text/plain` item with Copy for regular text, an empty string, one space and a Unicode multiline string. The `b7284bd0` Windows archive baseline rejected the independent OLE text offers, including empty text, with zero target callbacks and source effect None. The separate consumer built from archived `ca844011` passed eight cases at each of Slint scales 1 and 2 on Windows 11 25H2 build 26200.8655. Win32 DPI was 96 in both runs. The WinForms peer and Slint target ran in separate processes. The empty offer delivered one text item with an empty payload. The other text delivery matched the source's bytes, including `文`, `🧪`, a decomposed `e` plus combining acute accent, and CRLF. Crossing zones emitted exit before the next enter and delivered one batch at the release point. Mixed offers chose text at the left zone and files at the right. Escape, an outside release and a disabled zone delivered no text with source effect None. The baseline and candidate file-only runs reproduced the two accepted releases and two rejections, including the peer's Copy report on rejection without any target delivery. Physical mouse, touch, pen, DPI above 96, mixed-DPI monitors and other Windows drag applications remain unmeasured for this text adapter.

On Fedora 44, Weston 15.0.1 and GTK 3 delivered a genuine external Copy to the Slint receiver. The destination rejected plain text and Move-only URI offers. Leaving the zone within its surface and leaving the surface entirely each cleared the hover and delivered zero drops. The recipient logged an enter at `(35, 36)` and motion to `(59, 44)` before committing one batch of two unique paths. The GTK offer also included one duplicate, a comment, and non-local entries. In the same session, the stock Slint clipboard pasted text from the GTK client with the adapter enabled.

| Environment | Window and transfer checks | Chooser checks |
| --- | --- | --- |
| Windows 11 build 26200, winit/software | Foreground Enter and Escape reached the managed source and destination, with focus returning to the source on cancel. An independent WinForms OLE source sent two real drags. Leaving the target caused one cancellation, and releasing over the target committed two paths in one copy batch. Scoped pointer negotiation passed. | The system picker returned repeated, multiple and directory selections. After foreground Escape and a successful Unicode file selection, the parent HWND was in the foreground and the `Choose files…` UIA button had keyboard focus. The next Enter opened a new system dialog after each result. |
| Fedora 44 WSLg Wayland, winit/software | The projected `wayland-0` socket exposed two `xdg_toplevel` objects and `wl_shm` buffer attachment. Scoped keyboard and pointer traces passed. The fixture used frameless windows after a compositor disconnect with client decorations. The outgoing source negotiated Copy and Move with a distinct native Wayland peer when both windows kept their compositor-assigned positions. | The real GTK portal returned a Unicode file and a Unicode directory in separate runs, and canceled in a third. The parent regained winit focus and its trigger was focused in AT-SPI in all three cases. The portal logged a Wayland parent-association warning. |
| Fedora 44 WSLg XWayland, winit/software | The projected X0 socket exposed XWAYLAND and a client-owned mapped window. Scoped keyboard and pointer traces passed. XDND rejected a plain-text offer, canceled a URI-list offer, then received two paths in one copy batch. | The real GTK portal returned a Unicode file and a Unicode directory in separate runs, and canceled in a third. The parent regained winit focus and its trigger was focused in AT-SPI in all three cases. |

## Per-state pixel comparison

Measured on the development host on 2026-12-02 using Chromium 141.0.7390.37 and the native software renderer at scale 1. Each cell contains the mean absolute RGB channel error on a 0–255 scale for light / dark. The comparison also checks selected colors exactly, checks dash ink stays on the edge, and writes the changed percentage for every state. The trigger row isolates the wrapper and uses the same solid child in both fixtures.

| State | Windows | WSLg Wayland | WSLg XWayland |
| --- | ---: | ---: | ---: |
| Empty preview | 0.16 / 0.18 | 0.16 / 0.18 | 0.16 / 0.18 |
| Single item | 4.46 / 4.57 | 3.91 / 4.16 | 3.91 / 4.16 |
| Multiple items and description | 5.70 / 5.69 | 5.24 / 5.32 | 5.24 / 5.32 |
| Wrapped preview label | 9.40 / 10.02 | 10.78 / 11.36 | 10.78 / 11.36 |
| Truncated preview label | 5.81 / 6.02 | 4.17 / 4.33 | 4.17 / 4.33 |
| Idle zone | 0.83 / 0.83 | 0.83 / 0.83 | 0.83 / 0.83 |
| Accepted zone | 0.07 / 0.08 | 0.07 / 0.08 | 0.07 / 0.08 |
| Focus-visible zone | 2.88 / 3.15 | 2.88 / 3.15 | 2.88 / 3.15 |
| Rejected zone | 0.83 / 0.83 | 0.83 / 0.83 | 0.83 / 0.83 |
| Filled zone with replacement banner | 1.50 / 1.45 | 0.57 / 0.55 | 0.57 / 0.55 |
| Trigger child | 0 / 0 | 0 / 0 | 0 / 0 |

## Known differences

The stock winit 0.30.13 window event bridge uses the destination center when routing incoming files on Windows and X11. Windows and X11 hosts can opt into their native recipients for client coordinates and typed text or local paths. The Slint pointer bridge supports in-window drags, including the live drag image and logical coordinates. The opt-in clipboard route uses a host-supplied provider. The Slint system clipboard exposes plain text. Applications supply richer clipboard formats, unsupported incoming drag formats and drag announcements. The standalone trace uses a visible status for announcements.

Both incoming Wayland APIs receive Copy offers on one surface and the initial seat. `WaylandFileDrop` accepts local file lists. `WaylandDropTarget` also lets the host choose a UTF-8 text representation. Delivery relies on the compositor routing drag events to the adapter's data device alongside Slint's clipboard device. Both APIs completed transfers on private Fedora Weston. The projected WSLg clients displayed their windows, but another Windows window covered the drag origin. Projected data delivery, KWin and seat changes remain unverified. The Rust adapter preserves native path bytes. The Slint sample requires UTF-8 when building its string model. [Native receipts and test conditions](#local-platform-evidence)

The Windows outgoing adapter sends plain text and existing paths. Touch, pen, high-DPI drag previews, cross-integrity targets and desktop Move were unmeasured. The adapter exposes Move as an allowed effect, and the host decides what to do with a successful Move result. A receiving application's Shell integration determines whether it shows the supplied image. Outgoing system drag on other platforms remains outside this adapter.

The native renderer uses generated corner radii and approximates Chromium's dash placement. Font rasterization and the fit-content banner may produce measurable pixel differences. Forced colors, coarse-input rendering, RTL, native macOS and physical Linux remain untested. The chooser uses extension hints and a set of mapped MIME hints. Unrecognized entries keep all requested files reachable. Directory mode returns directory paths and leaves enumeration to the host. An empty OS response represents dismissal or backend failure.

The XWayland focus event arrived after the result callback. An initial probe with a 600 ms observation period sometimes ended before reactivation was visible. The longer observation passed with the existing widget restoration. The WSLg paths were returned from the private GTK portal to a regular host client. The document portal reported an unavailable FUSE mount in that session, so sandboxed document exports remain unverified. Post-picker physical key delivery was exercised on Windows.
