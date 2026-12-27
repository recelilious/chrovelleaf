# Checkbox · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/components/Checkbox/

Use a radio group for one choice, checkboxes for independent choices and a switch for an on/off setting.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Checkbox/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Checkbox } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/selection/ui/main.slint#L25-L29).

Slint example excerpt

```slint
Checkbox {
    label: "Use preferences on every device";
    mixed: true;
    description: "Some devices use these preferences.";
}
```

[Follow the step-by-step tutorial](https://recelilious.github.io/chrovelleaf/guides/settings-panel/#bind-the-draft-settings)

## API reference

Selected Slint declarations from Beta 1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `mixed` | `bool` | in |
| `checked` | `bool` | in-out |
| `focused` | `bool` | out |
| `toggled` | `(bool)` | callback |
| `kind` | `SelectionKind` | in |
| `mixed-state` | `bool` | in |
| `tab-stop` | `bool` | in |
| `group-option` | `bool` | in |
| `delegated-focus` | `bool` | in |
| `delegated-press` | `bool` | in |
| `navigate` | `(string) -> bool` | callback |
| `option-focus` | `(bool)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/selection-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/ui/selection.slint)

## Run the example

From the root of the [Beta 1 source checkout](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/selection/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/selection/ui/behavior.slint#L36)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/selection-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/selection-verification.md#indicator-regression-check)

## Related imports

- [CheckboxGroup](https://recelilious.github.io/chrovelleaf/components/CheckboxGroup/)
- [Radio](https://recelilious.github.io/chrovelleaf/components/Radio/)
- [RadioGroup](https://recelilious.github.io/chrovelleaf/components/RadioGroup/)
- [Switch](https://recelilious.github.io/chrovelleaf/components/Switch/)
