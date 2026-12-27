# Provider · Chrovelleaf 0.1.0

https://recelilious.github.io/chrovelleaf/components/Provider/

Arrange text and supporting content or share appearance settings across a section.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Provider/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Provider } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/content-consumer/ui/main.slint#L165-L168).

Slint example excerpt

```slint
overlay := Provider {
    parent-settings: nested.settings;
    SpectrumText { text: "Transparent child"; settings: overlay.settings; }
}
```

## API reference

Selected Slint declarations from 0.1.0, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `parent-settings` | `ContentSettings` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `locale` | `string` | in |
| `direction` | `ContentDirection` | in |
| `font-family` | `string` | in |
| `surface` | `ProviderSurface` | in |
| `spacing` | `length` | in |
| `content-padding` | `length` | in |
| `settings` | `ContentSettings` | out |
| `navigation-requested` | `(string)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/content-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/ui/content/composition.slint)

## Run the example

From the root of the [0.1.0 source checkout](https://github.com/recelilious/chrovelleaf/tree/3c5a87da4c948e0526312185ce010a08a9eae4ac), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/content-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/content-consumer/ui/main.slint#L67)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/content-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/content-verification.md#differences-and-platform-evidence)

## Related imports

- [CenterBaseline](https://recelilious.github.io/chrovelleaf/components/CenterBaseline/)
- [Content](https://recelilious.github.io/chrovelleaf/components/Content/)
- [Footer](https://recelilious.github.io/chrovelleaf/components/Footer/)
- [Header](https://recelilious.github.io/chrovelleaf/components/Header/)
- [Heading](https://recelilious.github.io/chrovelleaf/components/Heading/)
- [Keyboard](https://recelilious.github.io/chrovelleaf/components/Keyboard/)
- [LabeledValue](https://recelilious.github.io/chrovelleaf/components/LabeledValue/)
- [Text](https://recelilious.github.io/chrovelleaf/components/Text/)
