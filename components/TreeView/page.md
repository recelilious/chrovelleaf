# TreeView · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/TreeView/

Organize records into rows and columns or expand branches in a hierarchy.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TreeView/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TreeView } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[TreeRowData]` | in |
| `accessible-name` | `string` | in |
| `empty-text` | `string` | in |
| `loading-label` | `string` | in |
| `loading` | `bool` | in |
| `row-height` | `length` | in |
| `show-scroll-indicator` | `bool` | in |
| `max-indent` | `length` | in |
| `realized-items` | `int` | out |
| `scroll-offset` | `length` | out |
| `locate-item` | `(string) -> int` | callback |
| `decoration-for` | `(string) -> TreeRowDecoration` | callback |
| `expand-request` | `(string, bool)` | callback |
| `focus-request` | `(string)` | callback |
| `load-more` | `(string, int)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/tree-view.slint)

Use `decoration-for` to show file state by key. Keep the real hierarchy and bound visual indentation with `max-indent`. [Two-file editor](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/two-files/README.md) · [Resize a pane](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/splitter.md)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/tables/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L148)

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
- [TableView](https://recelilious.github.io/chrovelleaf/components/TableView/)
- [TreeViewItem](https://recelilious.github.io/chrovelleaf/components/TreeViewItem/)
- [TreeViewItemContent](https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/)
- [TreeViewLoadMoreItem](https://recelilious.github.io/chrovelleaf/components/TreeViewLoadMoreItem/)
