# CheckboxGroup · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/CheckboxGroup/

Use a radio group for one choice, checkboxes for independent choices and a switch for an on/off setting.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/CheckboxGroup/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { CheckboxGroup } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/selection/ui/main.slint#L34-L43).

Slint example excerpt

```slint
CheckboxGroup {
    label: "Channels";
    orientation: SelectionOrientation.horizontal;
    options: [
        { key: "desktop", label: "Desktop" },
        { key: "email", label: "Email" },
        { key: "sms", label: "SMS", disabled: true },
    ];
    checked-values: ["desktop", "email"];
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `checked-values` | `[string]` | in-out |
| `changed` | `([string])` | callback |
| `options` | `[SelectionOption]` | in |
| `orientation` | `SelectionOrientation` | in |
| `label` | `string` | in |
| `description` | `string` | in |
| `group-description` | `string` | in |
| `error-message` | `string` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `emphasized` | `bool` | in |
| `right-to-left` | `bool` | in |
| `size` | `ControlSize` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `font-family` | `string` | in |
| `font-size` | `length` | out |
| `small-font-size` | `length` | out |
| `line-height` | `length` | out |
| `small-line-height` | `length` | out |
| `field-gap` | `length` | out |
| `density` | `float` | out |
| `show-error` | `bool` | out |
| `help-text` | `string` | out |
| `state-description` | `string` | out |
| `disabled-color` | `color` | out |
| `invalid-color` | `color` | out |
| `neutral-color` | `color` | out |
| `help-color` | `color` | out |
| `error-icon-extent` | `length` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/selection-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/selection.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/selection/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/selection/ui/behavior.slint#L56)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/selection-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/selection-verification.md#indicator-regression-check)

## Related imports

- [Checkbox](https://recelilious.github.io/chrovelleaf/components/Checkbox/)
- [Radio](https://recelilious.github.io/chrovelleaf/components/Radio/)
- [RadioGroup](https://recelilious.github.io/chrovelleaf/components/RadioGroup/)
- [Switch](https://recelilious.github.io/chrovelleaf/components/Switch/)
