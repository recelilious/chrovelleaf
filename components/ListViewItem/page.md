# ListViewItem · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/ListViewItem/

Present a scrolling list of records and use stable keys to track selection.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ListViewItem/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ListViewItem } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/collections/ui/grid-semantics.slint#L64-L68).

Slint example excerpt

```slint
ListViewItem {
    width: 100%;
    height: 100%;
    row-data: { key: "ordinary", label: "Plain item", };
}
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `row-data` | `ListViewRow` | in |
| `row-index` | `int` | in |
| `selected` | `bool` | in |
| `hovered` | `bool` | in |
| `pressed` | `bool` | in |
| `focus-visible` | `bool` | in |
| `checkbox-focused` | `bool` | in |
| `checkbox-pressed` | `bool` | in |
| `previous-selected` | `bool` | in |
| `next-selected` | `bool` | in |
| `last-row` | `bool` | in |
| `quiet` | `bool` | in |
| `selectable` | `bool` | in |
| `grid-row` | `bool` | in |
| `enabled` | `bool` | in |
| `selection-style` | `CollectionSelectionStyle` | in |
| `overflow-mode` | `ListViewOverflow` | in |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `right-to-left` | `bool` | in |
| `font-family` | `string` | in |
| `action-width` | `length` | in |
| `label-line-height-factor` | `float` | in |
| `description-line-height-factor` | `float` | in |
| `highlight-descriptions` | `bool` | in |
| `highlighted-description` | `styled-text` | in |
| `default-action` | `()` | callback |
| `checkbox-action` | `()` | callback |
| `checkbox-left` | `length` | out |
| `action-x` | `length` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/collections.md#native-api) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/list-view.slint)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/collections/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/collections/ui/grid-semantics.slint#L64)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/collections.md#comparison) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/collections.md#known-differences)

## Related imports

- [Collection](https://recelilious.github.io/chrovelleaf/components/Collection/)
- [ListView](https://recelilious.github.io/chrovelleaf/components/ListView/)
