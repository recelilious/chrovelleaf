# ColorSwatchPicker · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ColorSwatchPicker/

Let people choose, preview or edit a color.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ColorSwatchPicker/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ColorSwatchPicker } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/colors-consumer/ui/main.slint#L45-L50).

Slint example excerpt

```slint
ColorSwatchPicker {
    x: 45px;
    settings: provider.settings;
    selected-key: "picked";
    items: [{ key: "picked", value: cell.value, label: parent.host-label }];
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `rtl` | `bool` | in |
| `enabled` | `bool` | in |
| `name` | `string` | in |
| `items` | `[ColorSwatchItem]` | in |
| `size` | `ColorSwatchSize` | in |
| `rounding` | `ColorSwatchRounding` | in |
| `density` | `ColorSwatchDensity` | in |
| `selected-key` | `string` | in-out |
| `focused-key` | `string` | out |
| `selection-changed` | `(string)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/colors-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/color-swatches.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/colors-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/colors-consumer/ui/main.slint#L45)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/colors-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/colors-verification.md#known-differences)

## Related imports

- [ColorArea](https://recelilious.github.io/chrovelleaf/components/ColorArea/)
- [ColorField](https://recelilious.github.io/chrovelleaf/components/ColorField/)
- [ColorSlider](https://recelilious.github.io/chrovelleaf/components/ColorSlider/)
- [ColorSwatch](https://recelilious.github.io/chrovelleaf/components/ColorSwatch/)
- [ColorWheel](https://recelilious.github.io/chrovelleaf/components/ColorWheel/)
