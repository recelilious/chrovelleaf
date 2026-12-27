# DateField · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/DateField/

Let people enter a date or time, or choose a range on a calendar.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DateField/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DateField } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/dates-consumer/ui/main.slint#L126-L134).

Slint example excerpt

```slint
date-field := DateField {
    value <=> root.field-value;
    locale: root.locale; label: "Date";
    granularity: root.date-field-granularity;
    size: root.field-size; enabled: !root.disabled; read-only: root.read-only; invalid: root.invalid;
    error-message: "Enter a valid date";
    value-changed(_) => { root.trace("date-field:changed"); }
    resolve-zoned-value(value) => { return root.resolve-zone(value); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `placeholder-value` | `DateValue` | in |
| `granularity` | `DateGranularity` | in |
| `min-date` | `CalendarDate` | in |
| `max-date` | `CalendarDate` | in |
| `hide-time-zone` | `bool` | in |
| `value-changed` | `(DateValue)` | callback |
| `resolve-zoned-value` | `(DateValue) -> DateValue` | callback |
| `size` | `ControlSize` | in |
| `locale` | `DateLocale` | in |
| `label` | `string` | in |
| `description` | `string` | in |
| `error-message` | `string` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `dark` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `label-position` | `FieldLabelPosition` | in |
| `label-alignment` | `FieldLabelAlignment` | in |
| `necessity-indicator` | `FieldNecessityIndicator` | in |
| `segment-focused` | `bool` | in |
| `model-invalid` | `bool` | in |
| `expose-field-help` | `bool` | in |
| `compact-clock` | `bool` | in |
| `end-padding` | `length` | in |
| `showing-invalid` | `bool` | out |
| `field-name` | `string` | out |
| `field-help` | `string` | out |
| `anchor` | `OverlayAnchor` | out |
| `focus-field` | `()` | callback |
| `scale` | `float` | out |
| `field-height` | `length` | out |
| `field-radius` | `length` | out |
| `font-size` | `length` | out |
| `foreground` | `color` | out |
| `edge-padding` | `length` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/dates-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/dates/fields.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/dates-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/dates-consumer/ui/main.slint#L126)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/dates-verification.md#reproduction) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/dates-verification.md#known-differences)

## Related imports

- [Calendar](https://recelilious.github.io/chrovelleaf/components/Calendar/)
- [DatePicker](https://recelilious.github.io/chrovelleaf/components/DatePicker/)
- [DateRangePicker](https://recelilious.github.io/chrovelleaf/components/DateRangePicker/)
- [RangeCalendar](https://recelilious.github.io/chrovelleaf/components/RangeCalendar/)
- [TimeField](https://recelilious.github.io/chrovelleaf/components/TimeField/)
