# SelectBoxGroup · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/SelectBoxGroup/

Display a set of choices with a title, preview and supporting details.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/SelectBoxGroup/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { SelectBoxGroup } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `enabled` | `bool` | in |
| `use-meta-key` | `bool` | in |
| `label` | `string` | in |
| `visible-items` | `[CardPlacement]` | in |
| `item-count` | `int` | in |
| `content-height` | `length` | in |
| `requested-size` | `CardSize` | in |
| `effective-size` | `CardSize` | in |
| `density` | `CardDensity` | in |
| `variant` | `CardVariant` | in |
| `layout` | `CardLayout` | in |
| `selection-mode` | `CollectionSelectionMode` | in |
| `selection-style` | `CollectionSelectionStyle` | in |
| `orientation` | `SelectBoxOrientation` | in |
| `focused-index` | `int` | in |
| `selection-revision` | `int` | in |
| `page-size` | `int` | in |
| `loading` | `bool` | in |
| `loading-more` | `bool` | in |
| `has-more` | `bool` | in |
| `load-generation` | `int` | in |
| `empty-label` | `string` | in |
| `loading-label` | `string` | in |
| `custom-status` | `bool` | in |
| `coordinated-reveal` | `bool` | in |
| `tile-options` | `bool` | in |
| `measure-items` | `bool` | in |
| `scroll-offset` | `length` | out |
| `realized-count` | `int` | out |
| `keyboard-focused` | `bool` | out |
| `viewport-changed` | `(CardViewport)` | callback |
| `item-measured` | `(CardMeasurement)` | callback |
| `item-event` | `(CardViewEvent) -> bool` | callback |
| `selected` | `(string, int) -> bool` | callback |
| `secondary-action` | `(string)` | callback |
| `load-more` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/cards-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/card-view.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/cards/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/cards/ui/main.slint#L145)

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
- [SelectBox](https://recelilious.github.io/chrovelleaf/components/SelectBox/)
- [UserCard](https://recelilious.github.io/chrovelleaf/components/UserCard/)
