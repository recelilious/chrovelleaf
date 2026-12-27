# DragPreview · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/DragPreview/

Let people pick a file or transfer content by dragging it between views.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DragPreview/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DragPreview } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/transfer/ui/transfer.slint#L248-L252).

Slint example excerpt

```slint
DragPreview {
    x: 16px;
    y: 72px;
    items: [{ key: "one", label: "Transfer sample.txt" }];
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[DragPreviewItem]` | in |
| `label` | `string` | in |
| `description` | `string` | in |
| `overflow` | `DragPreviewOverflow` | in |
| `has-graphic` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `right-to-left` | `bool` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/transfer-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/transfer.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features chooser
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/transfer/ui/preview-geometry.slint#L16)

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

- [DropZone](https://recelilious.github.io/chrovelleaf/components/DropZone/)
- [FileTrigger](https://recelilious.github.io/chrovelleaf/components/FileTrigger/)
