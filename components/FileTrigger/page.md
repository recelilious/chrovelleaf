# FileTrigger · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/FileTrigger/

Let people pick a file or transfer content by dragging it between views.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/FileTrigger/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { FileTrigger } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/transfer/ui/transfer.slint#L281-L287).

Slint example excerpt

```slint
FileTrigger {
    x: 252px;
    y: 400px;
    width: 176px;
    height: 24px;
    Rectangle { background: #496570; }
}
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `enabled` | `bool` | in |
| `accepted-file-types` | `[string]` | in |
| `allows-multiple` | `bool` | in |
| `accept-directory` | `bool` | in |
| `pending` | `bool` | out |
| `choose` | `(int)` | callback |
| `restore-focus` | `()` | callback |
| `selected` | `([string])` | callback |
| `cancelled` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/transfer-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/transfer.slint)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/transfer/Cargo.toml --features chooser
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/transfer/ui/transfer.slint#L129)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/transfer.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/transfer.md#known-differences)

## Related imports

- [DragPreview](https://recelilious.github.io/chrovelleaf/components/DragPreview/)
- [DropZone](https://recelilious.github.io/chrovelleaf/components/DropZone/)
