# Switch · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/Switch/

Turn a setting on or off.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Switch/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Switch } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/selection/ui/main.slint#L30-L33).

Slint example excerpt

```slint
Switch {
    label: "Do not disturb";
    emphasized: true;
}
```

[Follow the step-by-step tutorial](https://recelilious.github.io/chrovelleaf/guides/settings-panel/#bind-the-draft-settings)

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/selection-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/selection.slint)

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/selection/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/selection/ui/behavior.slint#L47)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/selection-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/selection-verification.md#indicator-regression-check)

## Related imports

- [Checkbox](https://recelilious.github.io/chrovelleaf/components/Checkbox/)
- [CheckboxGroup](https://recelilious.github.io/chrovelleaf/components/CheckboxGroup/)
- [Radio](https://recelilious.github.io/chrovelleaf/components/Radio/)
- [RadioGroup](https://recelilious.github.io/chrovelleaf/components/RadioGroup/)
