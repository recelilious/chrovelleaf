# NumberField · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/NumberField/

Let people edit a numeric value or choose a range.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/NumberField/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { NumberField } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/numbers/ui/fixture.slint#L342-L348).

Slint example excerpt

```slint
fractional-number := NumberField {
    visible: !root.tab-blur-fixture;
    x: 508px; y: 40px; width: 216px;
    label: "Fractional field";
    minimum: 0.15; maximum: 1.15; step: 0.1;
    value: { has-value: true, value: 0.15 };
}
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `value` | `NumericValue` | in-out |
| `minimum` | `float` | in |
| `maximum` | `float` | in |
| `step` | `float` | in |
| `commit-behavior` | `NumericCommitBehavior` | in |
| `label` | `string` | in |
| `name` | `string` | in |
| `placeholder` | `string` | in |
| `prefix` | `string` | in |
| `description` | `string` | in |
| `error-message` | `string` | in |
| `increment-label` | `string` | in |
| `decrement-label` | `string` | in |
| `size` | `ControlSize` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `hide-stepper` | `bool` | in |
| `wheel-disabled` | `bool` | in |
| `focus-entry-modality` | `NumericFocusModality` | in |
| `pointer-restore-generation` | `int` | in |
| `stepper-repeat-state` | `NumericStepperRepeatState` | in |
| `stepper-key-replayed` | `bool` | in |
| `dark` | `bool` | in |
| `font-family` | `string` | in |
| `rtl` | `bool` | in |
| `label-position` | `NumericLabelPosition` | in |
| `locale` | `string` | in |
| `format-options` | `NumericFormat` | in |
| `grouping-mode` | `NumericGroupingMode` | in |
| `has-focus` | `bool` | out |
| `draft-text` | `string` | out |
| `value-invalid` | `bool` | out |
| `changed` | `(NumericValue)` | callback |
| `format-number` | `(float) -> string` | callback |
| `parse-number` | `(string) -> NumericParse` | callback |
| `remember-tab-origin` | `()` | callback |
| `focus-generation` | `int` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numbers-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/number-field.slint)

For stock Slint on Windows, see the opt-in [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/windows-host.md).

On Windows, register the handoff immediately before a focused custom sibling clears its focus. Shift+Tab can then pass a decorative image or path and reach a field that a scroller can reveal. [Custom focus handoff](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) · [Windows regression](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numberfield-stock-tab.md#reverse-traversal-through-paths-and-scroll-clips)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/numbers/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/numbers/ui/currency.slint#L42)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numbers-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numbers-verification.md#known-differences)

## Related imports

- [RangeSlider](https://recelilious.github.io/chrovelleaf/components/RangeSlider/)
- [Slider](https://recelilious.github.io/chrovelleaf/components/Slider/)
