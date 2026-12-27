# Form · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Form/

Collect text, handle edits and show validation feedback.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Form/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Form } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `fields` | `[FormField]` | in |
| `enabled` | `bool` | in |
| `required` | `bool` | in |
| `size` | `ControlSize` | in |
| `label-position` | `FieldLabelPosition` | in |
| `label-alignment` | `FieldLabelAlignment` | in |
| `necessity-indicator` | `FieldNecessityIndicator` | in |
| `side-label-width` | `length` | in |
| `validation` | `FormValidation` | in |
| `validation-context` | `FormValidationContext` | out |
| `field-context` | `TextFieldContext` | out |
| `submitted` | `([FormValue])` | callback |
| `reset-requested` | `()` | callback |
| `invalid-field` | `(int, string)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/text-fields-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/form.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/text-fields/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/text-fields/ui/main.slint#L53)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/text-fields-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/text-fields-verification.md#results)

## Related imports

- [SearchField](https://recelilious.github.io/chrovelleaf/components/SearchField/)
- [TextArea](https://recelilious.github.io/chrovelleaf/components/TextArea/)
- [TextField](https://recelilious.github.io/chrovelleaf/components/TextField/)
