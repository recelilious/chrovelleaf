# DropZone · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/DropZone/

Let people pick a file or transfer content by dragging it between views.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DropZone/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DropZone } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/transfer/ui/transfer.slint#L270-L270).

Slint example excerpt

```slint
DropZone { x: 252px; y: 16px; width: 176px; height: 112px; }
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `size` | `DropZoneSize` | in |
| `filled` | `bool` | in |
| `replace-message` | `string` | in |
| `accessible-name` | `string` | in |
| `banner-font-size` | `length` | in |
| `enabled` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `accepted-types` | `[string]` | in |
| `accepted-operations` | `[DropOperation]` | in |
| `pointer-drop-enabled` | `bool` | in |
| `clipboard-paste-enabled` | `bool` | in |
| `operation` | `DropOperation` | out |
| `drop-target` | `bool` | out |
| `focus-visible` | `bool` | out |
| `drop-x` | `length` | out |
| `drop-y` | `length` | out |
| `delivery-x` | `length` | out |
| `delivery-y` | `length` | out |
| `drop-entered` | `(DropOperation, length, length)` | callback |
| `drop-moved` | `(length, length)` | callback |
| `drop-activated` | `(length, length)` | callback |
| `drop-exited` | `()` | callback |
| `dropped` | `([TransferItem], DropOperation)` | callback |
| `drop-requested` | `()` | callback |
| `cancel-requested` | `()` | callback |
| `navigate-drop` | `(bool)` | callback |
| `pointer-operation` | `(data-transfer, DropOperation) -> DropOperation` | callback |
| `pointer-items` | `(data-transfer) -> [TransferItem]` | callback |
| `clipboard-items` | `(ClipboardPasteMode) -> ClipboardContent` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/transfer-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/transfer.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features chooser
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/transfer/ui/clipboard-paste.slint#L39)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/transfer.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/transfer.md#known-differences)

## Related imports

- [DragPreview](https://recelilious.github.io/chrovelleaf/components/DragPreview/)
- [FileTrigger](https://recelilious.github.io/chrovelleaf/components/FileTrigger/)
