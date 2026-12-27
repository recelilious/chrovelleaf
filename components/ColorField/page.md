# ColorField · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/components/ColorField/

Let people choose, preview or edit a color.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ColorField/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ColorField } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/colors-consumer/ui/main.slint#L282-L292).

Slint example excerpt

```slint
field := ColorField {
    x: 24px; y: 334px; width: 192px;
    value <=> root.field-value;
    has-value <=> root.field-has-value;
    channel: root.field-channel;
    label: "Hex";
    dark: root.dark;
    rtl: root.rtl;
    enabled: root.controls-enabled;
    changed(value) => { root.changed("field", value); }
}
```

## API reference

Selected Slint declarations from Beta 1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `rtl` | `bool` | in |
| `locale` | `string` | in |
| `value` | `ColorValue` | in-out |
| `has-value` | `bool` | in-out |
| `color-space` | `ColorSpace` | in |
| `channel` | `ColorChannel` | in |
| `size` | `ControlSize` | in |
| `label-position` | `NumericLabelPosition` | in |
| `label` | `string` | in |
| `name` | `string` | in |
| `description` | `string` | in |
| `error-message` | `string` | in |
| `placeholder` | `string` | in |
| `prefix` | `string` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `wheel-disabled` | `bool` | in |
| `draft-text` | `string` | out |
| `value-invalid` | `bool` | out |
| `changed` | `(ColorValue)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/colors-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/ui/controls/color-field.slint)

## Run the example

From the root of the [Beta 1 source checkout](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/colors-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/colors-consumer/ui/main.slint#L282)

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
- [ColorSlider](https://recelilious.github.io/chrovelleaf/components/ColorSlider/)
- [ColorSwatch](https://recelilious.github.io/chrovelleaf/components/ColorSwatch/)
- [ColorSwatchPicker](https://recelilious.github.io/chrovelleaf/components/ColorSwatchPicker/)
- [ColorWheel](https://recelilious.github.io/chrovelleaf/components/ColorWheel/)
