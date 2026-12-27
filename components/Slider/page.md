# Slider · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Slider/

Let people edit a numeric value or choose a range.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Slider/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Slider } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/numbers/ui/main.slint#L71-L75).

Slint example excerpt

```slint
Slider {
    label: "Gain";
    orientation: Orientation.vertical;
    value: 60;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `value` | `float` | in-out |
| `fill-offset` | `float` | in |
| `changed` | `(float)` | callback |
| `change-ended` | `(float)` | callback |
| `label` | `string` | in |
| `size` | `ControlSize` | in |
| `enabled` | `bool` | in |
| `dark` | `bool` | in |
| `font-family` | `string` | in |
| `rtl` | `bool` | in |
| `label-position` | `NumericLabelPosition` | in |
| `locale` | `string` | in |
| `format-options` | `NumericFormat` | in |
| `grouping-mode` | `NumericGroupingMode` | in |
| `display-text` | `string` | out |
| `minimum` | `float` | in |
| `maximum` | `float` | in |
| `step` | `float` | in |
| `orientation` | `Orientation` | in |
| `track-style` | `SliderTrackStyle` | in |
| `thumb-style` | `SliderThumbStyle` | in |
| `emphasized` | `bool` | in |
| `offset` | `float` | in |
| `model` | `NumericRange` | in |
| `interval` | `bool` | in |
| `first-name` | `string` | in |
| `second-name` | `string` | in |
| `update` | `(NumericRange)` | callback |
| `end` | `(NumericRange)` | callback |
| `format-number` | `(float) -> string` | callback |
| `format-range` | `(NumericRange) -> string` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/numbers-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/sliders.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/numbers/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/numbers/ui/currency.slint#L53)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/numbers-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/numbers-verification.md#known-differences)

## Related imports

- [NumberField](https://recelilious.github.io/chrovelleaf/components/NumberField/)
- [RangeSlider](https://recelilious.github.io/chrovelleaf/components/RangeSlider/)
