# TreeViewItem · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/TreeViewItem/

Organize records into rows and columns or expand branches in a hierarchy.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TreeViewItem/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TreeViewItem } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L201-L201).

Slint example excerpt

```slint
TreeViewItem { item: {label: "Standalone branch", level: 1, has-children: true}; }
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `item` | `TreeRowData` | in |
| `decoration` | `TreeRowDecoration` | in |
| `max-indent` | `length` | in |
| `checkbox` | `bool` | in |
| `drag-affordance` | `bool` | in |
| `expand-label` | `string` | in |
| `collapse-label` | `string` | in |
| `custom-content` | `bool` | in |
| `toggle-expansion` | `()` | callback |
| `toggle-selection` | `()` | callback |
| `drag` | `()` | callback |
| `move-drag-pointer` | `(length, length)` | callback |
| `release-drag-pointer` | `(bool)` | callback |
| `leading` | `length` | out |
| `handle-width` | `length` | out |
| `check-width` | `length` | out |
| `chevron-width` | `length` | out |
| `chevron-start` | `length` | out |
| `row-data` | `TableRowData` | in |
| `row-index` | `int` | in |
| `selected` | `bool` | in |
| `selectable` | `bool` | in |
| `highlighted` | `bool` | in |
| `hovered` | `bool` | in |
| `pressed` | `bool` | in |
| `focused` | `bool` | in |
| `tint-focus` | `bool` | in |
| `footer` | `bool` | in |
| `enabled` | `bool` | in |
| `drop-target` | `bool` | in |
| `show-rule` | `bool` | in |
| `default-action` | `()` | callback |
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

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/tables/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L201)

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
- [TreeView](https://recelilious.github.io/chrovelleaf/components/TreeView/)
- [TreeViewItemContent](https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/)
- [TreeViewLoadMoreItem](https://recelilious.github.io/chrovelleaf/components/TreeViewLoadMoreItem/)
