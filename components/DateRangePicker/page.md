# DateRangePicker · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/DateRangePicker/

Let people enter a date or time, or choose a range on a calendar.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DateRangePicker/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DateRangePicker } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `value` | `DateRange` | in-out |
| `placeholder-value` | `DateRange` | in |
| `popup-time-value` | `DateRange` | out |
| `start-label` | `string` | in |
| `end-label` | `string` | in |
| `value-changed` | `(DateRange)` | callback |
| `open` | `bool` | in-out |
| `granularity` | `DateGranularity` | in |
| `unavailable-dates` | `[CalendarDate]` | in |
| `min-date` | `CalendarDate` | in |
| `max-date` | `CalendarDate` | in |
| `min-value` | `DateValue` | in |
| `max-value` | `DateValue` | in |
| `validation-mode` | `DatePickerValidationMode` | in |
| `today` | `CalendarDate` | in |
| `first-weekday` | `int` | in |
| `max-visible-months` | `int` | in |
| `should-flip` | `bool` | in |
| `should-close-on-select` | `bool` | in |
| `hide-time-zone` | `bool` | in |
| `calendar-button-label` | `string` | in |
| `allows-non-contiguous-ranges` | `bool` | in |
| `commit-behavior` | `RangeCommitBehavior` | in |
| `value-bounds` | `DatePickerBounds` | out |
| `value-invalid` | `bool` | out |
| `time-settings` | `DatePickerTimeSettings` | out |
| `calendar-settings` | `DatePickerSettings` | out |
| `open-changed` | `(bool)` | callback |
| `restore-segment` | `()` | callback |
| `restore-fallback` | `()` | callback |
| `resolve-zoned-value` | `(DateValue) -> DateValue` | callback |
| `current-value-invalid` | `bool` | in |
| `picker-help` | `string` | out |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/dates-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/dates/pickers.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/dates-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/dates-consumer/ui/main.slint#L162)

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
- [DateField](https://recelilious.github.io/chrovelleaf/components/DateField/)
- [DatePicker](https://recelilious.github.io/chrovelleaf/components/DatePicker/)
- [RangeCalendar](https://recelilious.github.io/chrovelleaf/components/RangeCalendar/)
- [TimeField](https://recelilious.github.io/chrovelleaf/components/TimeField/)
