# ListView · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ListView/

Present a scrolling list of records and use stable keys to track selection.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ListView/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ListView } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/collections/ui/grid-semantics.slint#L41-L55).

Slint example excerpt

```slint
items := ListView {
    x: 12px;
    y: 52px;
    width: 320px;
    height: 176px;
    accessible-name: "Items";
    collection: root.collection;
    selection-mode: root.selection-mode;
    selection-style: root.selection-style;
    handles-native-row-focus: root.handles-native-row-focus;
    focused-index: root.focused-index;
    selection-revision: root.selection-revision;
    is-selected(key, revision) => { return root.is-selected(key, revision); }
    item-event(event) => { return root.dispatch(event); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `collection` | `Collection` | in |
| `selection-mode` | `CollectionSelectionMode` | in |
| `selection-style` | `CollectionSelectionStyle` | in |
| `overflow-mode` | `ListViewOverflow` | in |
| `quiet` | `bool` | in |
| `enabled` | `bool` | in |
| `presented` | `bool` | in |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `right-to-left` | `bool` | in |
| `font-family` | `string` | in |
| `use-meta-key` | `bool` | in |
| `accessible-name` | `string` | in |
| `empty-text` | `string` | in |
| `loading-text` | `string` | in |
| `loading-more-text` | `string` | in |
| `loading` | `bool` | in |
| `loading-more` | `bool` | in |
| `has-more` | `bool` | in |
| `load-generation` | `int` | in |
| `custom-empty-content` | `bool` | in |
| `focused-index` | `int` | in |
| `handles-native-row-focus` | `bool` | in |
| `selection-revision` | `int` | in |
| `row-height` | `length` | in |
| `row-layout-count` | `int` | in |
| `row-layout-revision` | `int` | in |
| `content-bottom-inset` | `length` | in |
| `row-offset` | `(int, int) -> length` | callback |
| `row-index-at` | `(length, int) -> int` | callback |
| `is-selected` | `(string, int) -> bool` | callback |
| `item-event` | `(CollectionEvent) -> bool` | callback |
| `load-more` | `()` | callback |
| `focused` | `bool` | out |
| `keyboard-focus-visible` | `bool` | out |
| `scroll-offset` | `length` | out |
| `realized-count` | `int` | out |
| `first-realized` | `int` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/collections.md#native-api) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/list-view.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/collections/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/collections/ui/collections.slint#L77)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/collections.md#comparison) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/collections.md#known-differences)

## Related imports

- [Collection](https://recelilious.github.io/chrovelleaf/components/Collection/)
- [ListViewItem](https://recelilious.github.io/chrovelleaf/components/ListViewItem/)
