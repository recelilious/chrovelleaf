# ColorArea · Chrovelleaf 0.1.0

https://recelilious.github.io/chrovelleaf/components/ColorArea/

Let people choose, preview or edit a color.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ColorArea/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ColorArea } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/colors-consumer/ui/main.slint#L153-L162).

Slint example excerpt

```slint
ColorArea {
    x: 12px;
    y: 12px;
    width: 720px;
    height: 560px;
    x-channel: root.test-case.x-channel;
    y-channel: root.test-case.y-channel;
    value: root.test-case.value;
    reduced-motion: true;
}
```

## API reference

Selected Slint declarations from 0.1.0, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `color-space` | `ColorSpace` | in |
| `x-channel` | `ColorChannel` | in |
| `y-channel` | `ColorChannel` | in |
| `x-name` | `string` | in |
| `y-name` | `string` | in |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `rtl` | `bool` | in |
| `locale` | `string` | in |
| `enabled` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `name` | `string` | in |
| `outline` | `color` | in |
| `disabled-fill` | `color` | in |
| `value` | `ColorValue` | in-out |
| `changed` | `(ColorValue)` | callback |
| `change-ended` | `(ColorValue)` | callback |
| `handle-x` | `length` | in |
| `handle-y` | `length` | in |
| `sample` | `color` | in |
| `focus-visible` | `bool` | in |
| `dragging` | `bool` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/colors-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/ui/controls/color-tracks.slint)

## Run the example

From the root of the [0.1.0 source checkout](https://github.com/recelilious/chrovelleaf/tree/3c5a87da4c948e0526312185ce010a08a9eae4ac), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/colors-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/colors-consumer/ui/main.slint#L153)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/colors-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/colors-verification.md#known-differences)

## Related imports

- [ColorField](https://recelilious.github.io/chrovelleaf/components/ColorField/)
- [ColorSlider](https://recelilious.github.io/chrovelleaf/components/ColorSlider/)
- [ColorSwatch](https://recelilious.github.io/chrovelleaf/components/ColorSwatch/)
- [ColorSwatchPicker](https://recelilious.github.io/chrovelleaf/components/ColorSwatchPicker/)
- [ColorWheel](https://recelilious.github.io/chrovelleaf/components/ColorWheel/)
