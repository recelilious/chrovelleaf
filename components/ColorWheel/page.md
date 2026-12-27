# ColorWheel · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/components/ColorWheel/

Let people choose, preview or edit a color.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ColorWheel/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ColorWheel } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/colors-consumer/ui/main.slint#L247-L257).

Slint example excerpt

```slint
wheel := ColorWheel {
    x: 254px; y: 32px; width: 192px; height: 192px;
    value <=> root.wheel-value;
    dark: root.dark;
    rtl: root.rtl;
    reduced-motion: root.reduced-motion;
    enabled: root.controls-enabled;
    name: "Color wheel";
    changed(value) => { root.changed("wheel", value); }
    change-ended(value) => { root.ended("wheel", value); }
}
```

## API reference

Selected Slint declarations from Beta 1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `size` | `length` | in |
| `value-label` | `string` | in |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/colors-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/ui/controls/color-tracks.slint)

## Run the example

From the root of the [Beta 1 source checkout](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/colors-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/colors-consumer/ui/main.slint#L247)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/colors-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/colors-verification.md#known-differences)

## Related imports

- [ColorArea](https://recelilious.github.io/chrovelleaf/components/ColorArea/)
- [ColorField](https://recelilious.github.io/chrovelleaf/components/ColorField/)
- [ColorSlider](https://recelilious.github.io/chrovelleaf/components/ColorSlider/)
- [ColorSwatch](https://recelilious.github.io/chrovelleaf/components/ColorSwatch/)
- [ColorSwatchPicker](https://recelilious.github.io/chrovelleaf/components/ColorSwatchPicker/)
