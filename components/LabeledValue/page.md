# LabeledValue · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/LabeledValue/

Arrange text and supporting content or share appearance settings across a section.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/LabeledValue/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { LabeledValue } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/content-consumer/ui/main.slint#L141-L141).

Slint example excerpt

```slint
small := LabeledValue { size: s; label: "Total"; value: "1,234.5"; settings: outer.settings; }
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `label` | `string` | in |
| `value` | `string` | in |
| `size` | `ControlSize` | in |
| `label-position` | `ValueLabelPosition` | in |
| `label-align` | `ValueLabelAlign` | in |
| `value-format` | `ValueFormat` | in |
| `number-value` | `float` | in |
| `in-form` | `bool` | in |
| `wrap` | `TextWrap` | in |
| `overflow` | `TextOverflow` | in |
| `line-height-factor` | `float` | in |
| `format-number` | `(string, float) -> string` | callback |
| `formatted-value` | `string` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/content-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/content/labeled-value.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/content-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/content-consumer/ui/main.slint#L141)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/content-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/content-verification.md#differences-and-platform-evidence)

## Related imports

- [CenterBaseline](https://recelilious.github.io/chrovelleaf/components/CenterBaseline/)
- [Content](https://recelilious.github.io/chrovelleaf/components/Content/)
- [Footer](https://recelilious.github.io/chrovelleaf/components/Footer/)
- [Header](https://recelilious.github.io/chrovelleaf/components/Header/)
- [Heading](https://recelilious.github.io/chrovelleaf/components/Heading/)
- [Keyboard](https://recelilious.github.io/chrovelleaf/components/Keyboard/)
- [Provider](https://recelilious.github.io/chrovelleaf/components/Provider/)
- [Text](https://recelilious.github.io/chrovelleaf/components/Text/)
