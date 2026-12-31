# Collection · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/Collection/

Pass rows to a list with this data model.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Collection/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Collection } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `rows` | `[ListViewRow]` | field |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/collections.md#native-api) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/list-view.slint)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/collections/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d/examples/collections)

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

- [ListView](https://recelilious.github.io/chrovelleaf/components/ListView/)
- [ListViewItem](https://recelilious.github.io/chrovelleaf/components/ListViewItem/)
