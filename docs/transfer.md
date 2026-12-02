# Drag preview, drop zones and file triggers

Import `DragPreview`, `DropZone` and `FileTrigger` from `@chrovelleaf` with the [consumer build helper](build.md). The [transfer contract](transfer-contract.md) identifies the pinned sources, public properties and event order.

Run the [standalone two-window example](../examples/transfer) with the `chooser` feature for native picking. Enter activates the source and selects the first compatible destination. Tab and Shift+Tab navigate compatible drop zones and wrap through the source. Enter drops and Escape cancels. If the compositor denies window activation, switch windows manually. The first destination accepts text and paths. The second accepts plain text. The chooser controls select files, multiple files or directory roots. The same program can demonstrate pointer negotiation within a window. Drag the two-item card into the drop zone to see the bitmap captured from `DragPreview`.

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

Use Node.js, the pinned [browser reference dependencies](reference.md), Rust and Slint 1.19.1. Captures use the pinned Spectrum S2 1.8.2 package in Chromium, en-US, LTR, fine input, browser DPR 1 and winit/software. Both themes use the same background, font family and logical viewport. The comparison produces native and reference PNGs, exact color probes, changed-pixel percentages and mean absolute RGB channel differences per case. It asserts acceptance, rejection, enter/move/drop/exit ordering, keyboard focus transitions and reselecting a file without traversing the actual browser picker.

```sh
node tools/generate-transfer-tokens.mjs --check
cargo test --locked --features file-dialog
node tools/check-consumer-package.mjs --transfer
node reference/transfer.mjs
```

For Windows, set `CARGO_TARGET_DIR` to the local Cargo cache and `TRANSFER_OUTPUT_DIR` to an ignored artifact directory. From the transfer worktree, use the shared [desktop lock](desktop-tests.md) for both native input and foreground-dependent captures. Use an absolute path in `$exe` to the chooser-enabled build.

```powershell
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-transfer.exe'
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--verify')
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--pointer-verify')
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('reference/transfer.mjs', '--native', $exe)
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/check-transfer-windows.ps1', '-Executable', $exe, '-Output', $env:TRANSFER_OUTPUT_DIR)
```

On Fedora WSLg, build the example once for each backend, as in the [WSLg guide](linux-wslg.md). File chooser builds use `wayland-devel` with the RFD default features. A desktop portal or Zenity supplies the Linux picker. Set `TRANSFER_OUTPUT` to the ignored Linux-visible artifacts directory. Run the following from Fedora. For any foreground-dependent run, invoke the Linux command through the Windows desktop lock.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
for protocol in wayland x11; do
  cargo +1.96.0 build --locked --manifest-path examples/transfer/Cargo.toml \
    --no-default-features --features "$protocol,chooser" || exit
  python3 -B tools/linux/capture-transfer.py "$protocol" \
    "$TRANSFER_OUTPUT/$protocol" "$CARGO_TARGET_DIR/debug/chrovelleaf-transfer" || exit
done
```

Compare each pair of Linux captures using `node reference/transfer.mjs --captures <protocol-output>`. Set `TRANSFER_FONT` to `DejaVu Sans` and point `TRANSFER_FONT_FILE` and `TRANSFER_BOLD_FONT_FILE` to matching files from Fedora's `dejavu-sans-fonts` package. The fixture serves them to Chromium from its isolated origin. No fonts or fixture documents ship in the crate. Windows uses the host-installed Arial. For an XWayland system URI-list attempt, run `tools/linux/check-transfer-x11.py` through the desktop lock with the X11 executable and an ignored output directory. The script requires GTK3, PyGObject and xdotool.

## Local platform evidence

The managed trace dispatches scoped Slint keyboard events to real winit windows. Its assertions cover copy negotiation when the source also allows move, delivery of both text and a Unicode path, destination focus after commit, type rejection, wrapping to the source, Escape and focus reuse. The pointer trace dispatches scoped Slint pointer events and verifies rejected and accepted offers, the bitmap preview input, one committed batch and exit, and the final source action. The chooser trace uses scoped Enter and Space, a stale completion, repeated activation while pending, two selections of the same name, and cancellation.

| Environment | Window and transfer checks | Chooser checks |
| --- | --- | --- |
| Windows 11, winit/software | Real managed source and destination windows. Physical Enter and Escape reached both windows and returned to the source after cancel. | Scoped callback and repeat-selection trace. |
| Fedora 44 WSLg Wayland, winit/software | WSLg projected `wayland-0`, two `xdg_toplevel` objects and a `wl_shm` buffer. Scoped keyboard and pointer traces passed. | Scoped FileTrigger callbacks passed with fixture completions. |
| Fedora 44 WSLg XWayland, winit/software | WSLg projected X0, XWAYLAND extension and a client-owned mapped window. | Scoped FileTrigger callback trace. |

## Known differences

The winit 0.30.13 window event bridge uses window-wide incoming copy-only paths on Windows and X11. Hit testing for that bridge uses the destination center. The separate Slint pointer bridge supports in-window drags, including the live drag image and logical coordinates. Native outgoing drag images, external text and URI negotiation, Wayland external drops, desktop clipboard paste into the zone and drag announcements require additional integration. The standalone trace uses a visible status for announcements.

The native renderer uses generated corner radii and approximates Chromium's dash placement. Font rasterization and the fit-content banner may produce measurable pixel differences. Forced colors, coarse-input rendering, RTL, native macOS and physical Linux remain untested. The chooser uses extension hints and a set of mapped MIME hints. Unrecognized entries keep all requested files reachable. Directory mode returns directory paths and leaves enumeration to the host. An empty OS response represents dismissal or backend failure.
