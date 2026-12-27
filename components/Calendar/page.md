# Calendar · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Calendar/

Let people enter a date or time, or choose a range on a calendar.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Calendar/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Calendar } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/dates-consumer/ui/main.slint#L108-L114).

Slint example excerpt

```slint
calendar := Calendar {
    value <=> root.calendar-value;
    today: root.fixed-today; locale: root.locale; unavailable-dates: root.unavailable;
    min-date: root.calendar-min; max-date: root.calendar-max;
    label: "One date";
    value-changed(_) => { root.trace("calendar:changed"); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `value` | `DateValue` | in-out |
| `multiple` | `bool` | in |
| `value-changed` | `(DateValue)` | callback |
| `day-activated` | `(DateValue)` | callback |
| `date-toggled` | `(CalendarDate, bool)` | callback |
| `focused-date` | `CalendarDate` | in-out |
| `min-date` | `CalendarDate` | in |
| `max-date` | `CalendarDate` | in |
| `today` | `CalendarDate` | in |
| `unavailable-dates` | `[CalendarDate]` | in |
| `locale` | `DateLocale` | in |
| `first-weekday` | `int` | in |
| `visible-months` | `int` | in |
| `page-by-month` | `bool` | in |
| `enabled` | `bool` | in |
| `read-only` | `bool` | in |
| `invalid` | `bool` | in |
| `label` | `string` | in |
| `error-message` | `string` | in |
| `previous-label` | `string` | in |
| `next-label` | `string` | in |
| `unavailable-label` | `string` | in |
| `dark` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `grid-focused` | `bool` | out |
| `visible-start` | `CalendarDate` | out |
| `focused-date-changed` | `(CalendarDate)` | callback |
| `initial-selected` | `int` | in |
| `selected-dates` | `[CalendarDate]` | in |
| `use-multiple` | `bool` | in |
| `range-mode` | `bool` | in |
| `defer-tab-commit` | `bool` | in |
| `popup-metrics` | `bool` | in |
| `range-start` | `int` | in |
| `range-end` | `int` | in |
| `anchored` | `bool` | in |
| `selected-day` | `(int)` | callback |
| `cancel-preview` | `()` | callback |
| `leave-grid` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/dates-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/dates/calendar.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/dates-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/dates-consumer/ui/main.slint#L108)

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

- [DateField](https://recelilious.github.io/chrovelleaf/components/DateField/)
- [DatePicker](https://recelilious.github.io/chrovelleaf/components/DatePicker/)
- [DateRangePicker](https://recelilious.github.io/chrovelleaf/components/DateRangePicker/)
- [RangeCalendar](https://recelilious.github.io/chrovelleaf/components/RangeCalendar/)
- [TimeField](https://recelilious.github.io/chrovelleaf/components/TimeField/)
