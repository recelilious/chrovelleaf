# SelectBox · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/SelectBox/

Display a set of choices with a title, preview and supporting details.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/SelectBox/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { SelectBox } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L116-L120).

Slint example excerpt

```slint
SelectBox {
    x: 270px; y: 330px; width: 170px; height: 170px; settings: root.settings;
    label: "Standalone option"; illustration: root.pictures[2].source;
    activated => { root.open-sample(); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `orientation` | `SelectBoxOrientation` | in |
| `label` | `string` | in |
| `description` | `string` | in |
| `label-override` | `string` | in |
| `illustration` | `image` | in |
| `custom-illustration` | `bool` | in |
| `enabled` | `bool` | in |
| `selected` | `bool` | in |
| `multiple` | `bool` | in |
| `managed` | `bool` | in |
| `item-index` | `int` | in |
| `focus-visible` | `bool` | in |
| `hovered` | `bool` | out |
| `pressed` | `bool` | out |
| `activated` | `()` | callback |
| `item-pointer` | `(PointerEvent, bool)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/select-box.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/cards/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L116)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards.md#platform-results) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards.md#known-differences)

## Related imports

- [AssetCard](https://recelilious.github.io/chrovelleaf/components/AssetCard/)
- [Card](https://recelilious.github.io/chrovelleaf/components/Card/)
- [CardPreview](https://recelilious.github.io/chrovelleaf/components/CardPreview/)
- [CardView](https://recelilious.github.io/chrovelleaf/components/CardView/)
- [CollectionCardPreview](https://recelilious.github.io/chrovelleaf/components/CollectionCardPreview/)
- [ProductCard](https://recelilious.github.io/chrovelleaf/components/ProductCard/)
- [SelectBoxGroup](https://recelilious.github.io/chrovelleaf/components/SelectBoxGroup/)
- [UserCard](https://recelilious.github.io/chrovelleaf/components/UserCard/)
