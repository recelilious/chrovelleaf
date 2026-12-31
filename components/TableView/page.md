# TableView · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/TableView/

Organize records into rows and columns or expand branches in a hierarchy.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TableView/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TableView } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `columns` | `[TableColumnData]` | in |
| `rows` | `[TableRowData]` | in |
| `footer-rows` | `[TableRowData]` | in |
| `row-header-column` | `int` | in |
| `density` | `TableDensity` | in |
| `overflow-mode` | `TableOverflow` | in |
| `quiet` | `bool` | in |
| `tab-navigation` | `bool` | in |
| `all-selected` | `bool` | in |
| `partially-selected` | `bool` | in |
| `accessible-name` | `string` | in |
| `empty-text` | `string` | in |
| `loading-label` | `string` | in |
| `loading-more-label` | `string` | in |
| `loading` | `bool` | in |
| `loading-more` | `bool` | in |
| `measured-rows` | `bool` | in |
| `notify-on-fine-escape` | `bool` | in |
| `has-more` | `bool` | in |
| `load-generation` | `int` | in |
| `sort` | `TableSort` | in |
| `row-height` | `length` | in |
| `header-height` | `length` | in |
| `focused-column` | `int` | in-out |
| `focus-header` | `bool` | in-out |
| `realized-rows` | `int` | out |
| `realized-columns` | `int` | out |
| `scroll-x` | `length` | out |
| `scroll-y` | `length` | out |
| `editing` | `bool` | out |
| `column-at-offset` | `(length) -> int` | callback |
| `row-at-offset` | `(length) -> int` | callback |
| `locate-row` | `(string) -> int` | callback |
| `locate-column` | `(string) -> int` | callback |
| `sort-request` | `(TableSort)` | callback |
| `resize-start` | `(string, length)` | callback |
| `resize-change` | `(string, length)` | callback |
| `resize-end` | `(string, length, bool)` | callback |
| `edit-opened` | `(string, string)` | callback |
| `edit-submitted` | `(string, string, string)` | callback |
| `edit-canceled` | `(string, string)` | callback |
| `focus-row-request` | `(string)` | callback |
| `load-more` | `()` | callback |
| `selection-mode` | `CollectionSelectionMode` | in |
| `selection-style` | `CollectionSelectionStyle` | in |
| `enabled` | `bool` | in |
| `use-meta-key` | `bool` | in |
| `focused-index` | `int` | in |
| `selection-revision` | `int` | in |
| `page-size` | `int` | in |
| `drag-enabled` | `bool` | in |
| `drop-operation` | `DropOperation` | in |
| `content-focused` | `bool` | in |
| `focusable-content` | `bool` | in |
| `focused` | `bool` | out |
| `keyboard-focus-visible` | `bool` | out |
| `drag-source-key` | `string` | out |
| `drag-target-key` | `string` | out |
| `drag-position` | `TableDropPosition` | out |
| `dragging` | `bool` | out |
| `is-selected` | `(string, int) -> bool` | callback |
| `row-key` | `(int) -> string` | callback |
| `item-event` | `(CollectionEvent) -> bool` | callback |
| `special-key` | `(KeyEvent) -> bool` | callback |
| `drag-event` | `(TableDrag)` | callback |
| `reveal-focused` | `()` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/table-view.slint)

Set `notify-on-fine-escape: false` to dismiss a fine-pointer edit without calling `edit-canceled`. The default preserves existing handlers. [Table editing rules](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-contract.md#model-and-input)

On Windows, the extended TableView exposes realized headers through UI Automation Table and TableItem. Query the current cells again after scrolling. Stock uses visible labels. Neither TableView profile exposes the AT-SPI Table interface. [Table accessibility limits](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-accessibility.md#adapter-limits)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/tables/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L104)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-verification.md#known-differences)

## Related imports

- [Cell](https://recelilious.github.io/chrovelleaf/components/Cell/)
- [Column](https://recelilious.github.io/chrovelleaf/components/Column/)
- [EditableCell](https://recelilious.github.io/chrovelleaf/components/EditableCell/)
- [Row](https://recelilious.github.io/chrovelleaf/components/Row/)
- [TableBody](https://recelilious.github.io/chrovelleaf/components/TableBody/)
- [TableFooter](https://recelilious.github.io/chrovelleaf/components/TableFooter/)
- [TableHeader](https://recelilious.github.io/chrovelleaf/components/TableHeader/)
- [TreeView](https://recelilious.github.io/chrovelleaf/components/TreeView/)
- [TreeViewItem](https://recelilious.github.io/chrovelleaf/components/TreeViewItem/)
- [TreeViewItemContent](https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/)
- [TreeViewLoadMoreItem](https://recelilious.github.io/chrovelleaf/components/TreeViewLoadMoreItem/)
