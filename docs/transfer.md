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

Run `python3 -B tools/linux/check-transfer-chooser.py <wayland|x11> <output> <binary>` to dismiss the actual GTK portal picker with AT-SPI. The test starts a private D-Bus session, enables accessibility there, and reads only the fixture windows. It verifies the `restore-focus` callback precedes cancellation.

## Local platform evidence

The managed trace dispatches scoped Slint keyboard events to real winit windows. Its assertions cover copy negotiation when the source also allows move, delivery of both text and a Unicode path, destination focus after commit, type rejection, wrapping to the source, Escape and focus reuse. The pointer trace dispatches scoped Slint pointer events and verifies rejected and accepted offers, the bitmap preview input, one committed batch and exit, and the final source action. The chooser trace uses scoped Enter and Space, a stale completion, repeated activation while pending, two selections of the same name, and cancellation. On all three backends, scoped tests verify that disabled controls reject activation and delivery. Disabling an active zone produces exactly one exit. Dismissing a request after disabling its trigger produces exactly one cancellation and leaves focus with the host.

The example built from a locally generated crate archive on Windows and on both WSLg backends. The WSLg archive check also confirmed real rendered windows through each projected socket.

| Environment | Window and transfer checks | Chooser checks |
| --- | --- | --- |
| Windows 11 build 26200, winit/software | Foreground Enter and Escape reached the managed source and destination, with focus returning to the source on cancel. An independent WinForms OLE source sent two real drags. Leaving the target caused one cancellation, and releasing over the target committed two paths in one copy batch. Scoped pointer negotiation passed. | The real system picker selected the same Unicode filename twice, returned two files in one result, selected a Unicode directory root and canceled. Each completion requested focus restoration once before selection or cancellation. Dismissal closed the dialog and re-enabled the parent window. |
| Fedora 44 WSLg Wayland, winit/software | The projected `wayland-0` socket exposed two `xdg_toplevel` objects and `wl_shm` buffer attachment. Scoped keyboard and pointer traces passed. The fixture used frameless windows after a compositor disconnect with client decorations. | Real GTK portal cancellation with scoped AT-SPI. Scoped repeated selection passed with fixture completions. The portal warned that it could not associate the chooser window with its Wayland parent. |
| Fedora 44 WSLg XWayland, winit/software | The projected X0 socket exposed XWAYLAND and a client-owned mapped window. Scoped keyboard and pointer traces passed. XDND rejected a plain-text offer, canceled a URI-list offer, then received two paths in one copy batch. | Real GTK portal cancellation with scoped AT-SPI. Scoped repeated selection passed with fixture completions. |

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

The winit 0.30.13 window event bridge uses window-wide incoming copy-only paths on Windows and X11. Hit testing for that bridge uses the destination center. The separate Slint pointer bridge supports in-window drags, including the live drag image and logical coordinates. Applications need additional integration for outgoing system drag images, external text and non-file URIs, external Wayland drops, desktop clipboard paste into the zone and drag announcements. The standalone trace uses a visible status for announcements.

The native renderer uses generated corner radii and approximates Chromium's dash placement. Font rasterization and the fit-content banner may produce measurable pixel differences. Forced colors, coarse-input rendering, RTL, native macOS and physical Linux remain untested. The chooser uses extension hints and a set of mapped MIME hints. Unrecognized entries keep all requested files reachable. Directory mode returns directory paths and leaves enumeration to the host. An empty OS response represents dismissal or backend failure.

The Windows chooser trace establishes a logical focus-restoration request and parent re-enablement after dismissal. Foreground focus after chooser dismissal remains unmeasured. WSLg chooser evidence covers native cancellation and the logical restoration callback. File and directory selection in the WSLg picker remain unmeasured.
