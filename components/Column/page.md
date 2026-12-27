# Column · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Column/

Organize records into rows and columns or expand branches in a hierarchy.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Column/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Column } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/tables/ui/main.slint#L182-L182).

Slint example excerpt

```slint
Column { column-data: {title: "Standalone column"}; settings: root.ui-settings; }
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `column-data` | `TableColumnData` | in |
| `sort-direction` | `TableSortDirection` | in |
| `resizing` | `bool` | in |
| `draggable-handle` | `bool` | in |
| `header-menu` | `bool` | in |
| `menu-open` | `bool` | in |
| `sort` | `()` | callback |
| `open-menu` | `()` | callback |
| `make-current` | `()` | callback |
| `resize-begin` | `(length)` | callback |
| `resize-move` | `(length)` | callback |
| `resize-finish` | `(bool)` | callback |
| `cell-data` | `TableCellData` | in |
| `alignment` | `TableAlignment` | in |
| `overflow-mode` | `TableOverflow` | in |
| `divider` | `bool` | in |
| `enabled` | `bool` | in |
| `bold` | `bool` | in |
| `focused` | `bool` | in |
| `subdued-text` | `bool` | in |
| `end-reserve` | `length` | in |
| `custom-content` | `bool` | in |
| `cell-semantics` | `bool` | in |
| `row-header` | `bool` | in |
| `current-cell` | `bool` | in |
| `cell-focus-enabled` | `bool` | in |
| `cell-focus` | `(bool)` | callback |
| `cell-pressed` | `(KeyEvent) -> EventResult` | callback |
| `cell-released` | `(KeyEvent) -> EventResult` | callback |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `right-to-left` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `font-family` | `string` | in |
| `scale` | `float` | out |
| `font-size` | `length` | out |
| `surface-ink` | `color` | out |
| `border-ink` | `color` | out |
| `foreground` | `color` | out |
| `subdued` | `color` | out |
| `disabled-ink` | `color` | out |
| `focus-ink` | `color` | out |
| `drop-ink` | `color` | out |
| `neutral-hover` | `color` | out |
| `neutral-active` | `color` | out |
| `highlight-fill` | `color` | out |
| `highlight-active` | `color` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/tables-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/table-parts.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/tables/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/tables/ui/main.slint#L182)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/tables-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/tables-verification.md#known-differences)

## Related imports

- [Cell](https://recelilious.github.io/chrovelleaf/components/Cell/)
- [EditableCell](https://recelilious.github.io/chrovelleaf/components/EditableCell/)
- [Row](https://recelilious.github.io/chrovelleaf/components/Row/)
- [TableBody](https://recelilious.github.io/chrovelleaf/components/TableBody/)
- [TableFooter](https://recelilious.github.io/chrovelleaf/components/TableFooter/)
- [TableHeader](https://recelilious.github.io/chrovelleaf/components/TableHeader/)
- [TableView](https://recelilious.github.io/chrovelleaf/components/TableView/)
- [TreeView](https://recelilious.github.io/chrovelleaf/components/TreeView/)
- [TreeViewItem](https://recelilious.github.io/chrovelleaf/components/TreeViewItem/)
- [TreeViewItemContent](https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/)
- [TreeViewLoadMoreItem](https://recelilious.github.io/chrovelleaf/components/TreeViewLoadMoreItem/)
