# ProductCard · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ProductCard/

Display a set of choices with a title, preview and supporting details.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ProductCard/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ProductCard } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L95-L98).

Slint example excerpt

```slint
product := ProductCard {
    x: 496px; y: 0px; width: 240px; height: 296px; settings: root.settings;
    title: "Product"; footer: "Metadata"; media: root.pictures[2]; thumbnail: root.pictures[3].source;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `size` | `CardSize` | in |
| `density` | `CardDensity` | in |
| `variant` | `CardVariant` | in |
| `layout` | `CardLayout` | in |
| `recipe` | `CardRecipe` | in |
| `title` | `string` | in |
| `description` | `string` | in |
| `footer` | `string` | in |
| `label` | `string` | in |
| `media` | `CardImage` | in |
| `media-tiles` | `[CardImage]` | in |
| `illustration` | `image` | in |
| `thumbnail` | `image` | in |
| `thumbnail-alt` | `string` | in |
| `0` | `bool> preview-visible: media.source.width > 0 \|\| media-tiles.length > 0 \|\| illustration.width ` | in |
| `coordinated-reveal` | `bool` | in |
| `enabled` | `bool` | in |
| `skeleton` | `bool` | in |
| `has-action` | `bool` | in |
| `managed` | `bool` | in |
| `item-index` | `int` | in |
| `selectable` | `bool` | in |
| `checkbox-selection` | `bool` | in |
| `selected` | `bool` | in |
| `focus-visible` | `bool` | in |
| `action-width` | `length` | in |
| `action-height` | `length` | in |
| `action-in-footer` | `bool` | in |
| `preview-height` | `length` | out |
| `supporting-image-size` | `length` | out |
| `hovered` | `bool` | out |
| `pressed` | `bool` | out |
| `activated` | `()` | callback |
| `item-pointer` | `(PointerEvent, bool)` | callback |
| `checked` | `()` | callback |
| `double-clicked` | `()` | callback |
| `natural-height` | `length` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/card.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/cards/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L95)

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
- [SelectBox](https://recelilious.github.io/chrovelleaf/components/SelectBox/)
- [SelectBoxGroup](https://recelilious.github.io/chrovelleaf/components/SelectBoxGroup/)
- [UserCard](https://recelilious.github.io/chrovelleaf/components/UserCard/)
