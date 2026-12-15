# Date locale and time zones

Use the optional Rust adapter to configure Chrovelleaf's date and calendar controls with a known locale profile and resolve wall-clock edits against an embedded IANA database. The same Slint import works for applications that supply their own settings and resolver.

## Enable the adapter

Enable `date-locale` on the `chrovelleaf` runtime dependency in your application's manifest. The build dependency can keep its existing configuration for `chrovelleaf::library_paths()`. [Consumer build guide](build.md)

```toml
[dependencies]
chrovelleaf = { path = "../chrovelleaf", features = ["date-locale"] }

[build-dependencies]
chrovelleaf = { path = "../chrovelleaf" }
```

Call `LocaleProfile::for_tag("hi-IN-u-ca-indian-nu-deva")` to get the Hindi profile with the Indian National Calendar and Devanagari digits. Map its enums and fields to your Slint-generated `DateLocale`. Copy the month, weekday and digit arrays into Slint models of strings. The Rust `HourCycle::H23` maps to Slint's `DateHourCycle::H24`, whose hours run from 00 to 23. The example's `slint_locale` function includes the complete mapping. [Rust application and Slint bindings](https://github.com/recelilious/chrovelleaf/tree/main/examples/date-locale-consumer)

Bind the generated value to any date, time or calendar component's `locale` property. You can replace individual labels or digits during the conversion or set a calendar's `first-weekday` explicitly. Pass a local `today` from the application when you need the current date highlighted. Use ISO dates for inputs, date bounds, values and callbacks. When adding the new calendar to an exhaustive Rust match on the Slint enum, use the `DateCalendar::Indian` variant.

## Handle a zoned edit

Set the input's `DateValue.kind` to `zoned`, provide a named IANA zone such as `America/New_York`, and connect its `resolve-zoned-value` callback. Turn the proposed ISO date and time into a `WallTime` and call `resolve_wall_time(zone, wall, Disambiguation::Compatible)`. The result includes the normalized local wall fields, exact UTC offset and the Unix instant. In a spring gap, apply the returned date and clock fields together. For an overlap, choose the policy your scheduling flow uses. [Disambiguation and supported calendars](date-locale-contract.md)

Before returning the edited `DateValue`, use `resolved.offset_minutes()?` to check that the exact offset fits its whole-minute property. The example keeps the previously committed value on an error and shows the error on the field. You can bind a different resolver at any time. The adapter exposes `TZDB_VERSION` so the application can record which zone data it uses.

## Format picker clock validation

Create a `chrovelleaf::date_locale::ClockValidationFormatter` with the validation language tag. This can differ from the locale mapped to the picker segments. Use the same profile tag syntax as `LocaleProfile::for_tag`. Connect the popover's `format-clock-validation-message(bound, formatted, minimum, display-zone)` callback to your Rust host. Convert the callback's `DateValue` into a `ClockBound` with ISO wall fields. For a zoned value, include its IANA identifier and saved UTC offset in minutes. Pass the editor's display zone, precision and whether to hide the zone through `ClockValidationOptions`. Omit the hour-cycle override to follow the validation locale.

Call `formatter.format_bound(bound, options, minimum)` and return the resulting Slint string. An empty callback result selects Slint's translated fallback. It uses the editor locale and displays the IANA identifier for a visible zone. The Rust formatter uses the selected validation language independently and can return short names such as EST or EDT at the bound instant. A custom callback can choose another formatter or message. [External Rust host example](https://github.com/recelilious/chrovelleaf/tree/main/examples/dates-consumer/src/fixture)

## Run the example

```powershell
cargo run --locked --manifest-path examples/date-locale-consumer/Cargo.toml -- hi-IN-u-ca-indian-nu-deva
```

The example opens a localized calendar, range calendar, civil date field and an appointment in New York. Step the appointment hour from 01:30 on March 10, 2024. The displayed value becomes 03:30 with a UTC offset of −04:00. Use the fixture to exercise overlap handling, host overrides and the Saka transition from Phalguna into Chaitra. [Reproduction and observed results](https://github.com/recelilious/chrovelleaf/blob/main/docs/date-locale-verification.md)
