# TextField · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/TextField/

Collect text, handle edits and show validation feedback.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TextField/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TextField } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/text-fields/ui/password.slint#L40-L43).

Slint example excerpt

```slint
account := TextField {
    label: "Account";
    text <=> root.account-value;
}
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `password` | `bool` | in |
| `accepted` | `(string)` | callback |
| `name` | `string` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `label` | `string` | in |
| `placeholder` | `string` | in |
| `prefix` | `string` | in |
| `description` | `string` | in |
| `error-message` | `string` | in |
| `required-error-message` | `string` | in |
| `label-position` | `FieldLabelPosition` | in |
| `label-alignment` | `FieldLabelAlignment` | in |
| `necessity-indicator` | `FieldNecessityIndicator` | in |
| `form-context` | `TextFieldContext` | in |
| `form-validation-context` | `FormValidationContext` | in |
| `form-validation-index` | `int` | in |
| `side-label-width` | `length` | in |
| `dark` | `bool` | in |
| `required-label` | `string` | in |
| `optional-label` | `string` | in |
| `invalid-label` | `string` | in |
| `has-focus` | `bool` | out |
| `is-invalid` | `bool` | out |
| `form-field` | `FormField` | out |
| `edited` | `(string)` | callback |
| `editing-committed` | `(string)` | callback |
| `multiline` | `bool` | in |
| `search` | `bool` | in |
| `requests-masked-entry` | `() -> bool` | callback |
| `clear-label` | `string` | in |
| `accept-text` | `(string)` | callback |
| `clear-search` | `()` | callback |
| `accept-search-form` | `(string)` | callback |
| `size` | `ControlSize` | in |
| `font-family` | `string` | in |
| `field-height` | `length` | out |
| `field-width` | `length` | out |
| `field-radius` | `length` | out |
| `font-size` | `length` | out |
| `line-height` | `length` | out |
| `text-gap` | `length` | out |
| `field-gap` | `length` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/text-fields.slint)

Set `password: true` for masked entry. The application owns storage and clearing. [Password handling](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-contract.md#masked-entry)

The extended workspace groups a selection replacement into one undo step. Stock Slint 1.19.1 keeps separate deletion and insertion steps. [Replacement history](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-verification.md#selection-replacement-history)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/text-fields/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/text-fields/ui/ime-editors.slint#L25)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-verification.md#results)

## Related imports

- [Form](https://recelilious.github.io/chrovelleaf/components/Form/)
- [SearchField](https://recelilious.github.io/chrovelleaf/components/SearchField/)
- [TextArea](https://recelilious.github.io/chrovelleaf/components/TextArea/)
