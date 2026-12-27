# CardPreview · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/CardPreview/

Display a set of choices with a title, preview and supporting details.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/CardPreview/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { CardPreview } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L111-L115).

Slint example excerpt

```slint
preview := CardPreview {
    x: 0px; y: 330px; width: 240px; height: self.preferred-height;
    settings: root.settings; media: root.changing-preview;
    Text { text: "Image unavailable"; color: root.dark ? white : black; horizontal-alignment: center; }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `media` | `CardImage` | in |
| `aspect-ratio` | `float` | in |
| `image-fit` | `ImageFit` | in |
| `coordinated-reveal` | `bool` | in |
| `skeleton` | `bool` | in |
| `custom-content` | `bool` | in |
| `fallback-image` | `image` | in |
| `illustration-fallback` | `bool` | in |
| `image-failed` | `bool` | out |
| `settings` | `ContentSettings` | in |
| `size` | `CardSize` | in |
| `variant` | `CardVariant` | in |
| `selected` | `bool` | in |
| `hovered` | `bool` | in |
| `pressed` | `bool` | in |
| `focus-visible` | `bool` | in |
| `checkbox-selection` | `bool` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/card-preview.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/cards/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L111)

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
- [CardView](https://recelilious.github.io/chrovelleaf/components/CardView/)
- [CollectionCardPreview](https://recelilious.github.io/chrovelleaf/components/CollectionCardPreview/)
- [ProductCard](https://recelilious.github.io/chrovelleaf/components/ProductCard/)
- [SelectBox](https://recelilious.github.io/chrovelleaf/components/SelectBox/)
- [SelectBoxGroup](https://recelilious.github.io/chrovelleaf/components/SelectBoxGroup/)
- [UserCard](https://recelilious.github.io/chrovelleaf/components/UserCard/)
