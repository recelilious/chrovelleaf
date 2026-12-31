# TreeViewItemContent · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/

Organize records into rows and columns or expand branches in a hierarchy.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TreeViewItemContent/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TreeViewItemContent } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L202-L202).

Slint example excerpt

```slint
TreeViewItemContent { text: "Standalone item content"; }
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `text` | `string` | in |
| `icon` | `image` | in |
| `decorative-icon` | `bool` | in |
| `status` | `string` | in |
| `ink` | `color` | in |
| `end-reserve` | `length` | in |
| `custom-content` | `bool` | in |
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

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/tables/ui/main.slint#L202)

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
- [TreeViewItem](https://recelilious.github.io/chrovelleaf/components/TreeViewItem/)
- [TreeViewLoadMoreItem](https://recelilious.github.io/chrovelleaf/components/TreeViewLoadMoreItem/)
