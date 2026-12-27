# Heading · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Heading/

Arrange text and supporting content or share appearance settings across a section.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Heading/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Heading } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/content-consumer/ui/main.slint#L81-L81).

Slint example excerpt

```slint
heading := Heading { text: "Content and typography"; level: 2; settings: outer.settings; font-size: 21px; }
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `level` | `int` | in |
| `normalized-level` | `int` | out |
| `settings` | `ContentSettings` | in |
| `slot` | `string` | in |
| `hidden` | `bool` | in |
| `text` | `string` | in |
| `font-family` | `string` | in |
| `font-size` | `length` | in |
| `font-weight` | `int` | in |
| `font-italic` | `bool` | in |
| `line-height-factor` | `float` | in |
| `foreground` | `color` | in |
| `wrap` | `TextWrap` | in |
| `overflow` | `TextOverflow` | in |
| `horizontal-alignment` | `TextHorizontalAlignment` | in |
| `vertical-alignment` | `TextVerticalAlignment` | in |
| `skeleton` | `bool` | in |
| `expose-accessibility` | `bool` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/content-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/content/typography.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/content-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/content-consumer/ui/main.slint#L81)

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
- [Keyboard](https://recelilious.github.io/chrovelleaf/components/Keyboard/)
- [LabeledValue](https://recelilious.github.io/chrovelleaf/components/LabeledValue/)
- [Provider](https://recelilious.github.io/chrovelleaf/components/Provider/)
- [Text](https://recelilious.github.io/chrovelleaf/components/Text/)
