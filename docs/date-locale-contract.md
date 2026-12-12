# Native date locale and time-zone adapter

The optional `date-locale` Cargo feature exposes `chrovelleaf::date_locale` to Rust applications. An application selects a locale profile and maps its values to the `DateLocale` type generated from its own Slint imports. Code may override the profile or supply an entirely different `DateLocale`. The existing locale defaults, host-supplied `today`, explicit `first-weekday`, and `resolve-zoned-value` callback remain available with or without the feature. Set `default-features = false` for the dependency-free build helper configuration.

## Date model

`CalendarDate` and the date in `DateValue` and `DateRange` continue to use ISO coordinates. `DateValue.calendar` remains the host's source-calendar identifier. All bounds, selection, unavailable-day comparisons and emitted callback dates use ISO coordinates. Presentation, editable date segments, calendar month geometry and keyboard month navigation follow `DateLocale.calendar`. A locale update preserves the host's committed value and emits no change event.

| Calendar | Display and editing range | Month rules |
| --- | --- | --- |
| `gregorian` | ISO years 1–9999 | Gregorian |
| `buddhist` | ISO years 1–9999 | Gregorian months and days, year plus 543 |
| `indian` | Saka years 1–9919 inclusive (full years) | Chaitra begins March 21 in an ISO leap year and March 22 otherwise. Chaitra has 31 or 30 days respectively, following months 2–6 have 31 and months 7–12 have 30. |

Outside the Saka display range, calendar navigation clamps to the nearest supported date and the date segments show an unfilled date. The property retains its host value until a user commits an edit. For a Saka calendar with bounds wholly outside the display range, no day is selectable. ISO days and weekday navigation are continuous at Saka month and year boundaries.

A manually configured Saka calendar with no month names uses localized month numbers for headings. The provided Hindi Saka profile supplies names for all twelve months.

## Locale profile

`LocaleProfile::for_tag` accepts `en-US`, `en-GB`, `fr-FR`, `ja-JP`, `ar-EG`, `hi-IN` and `th-TH`, case-insensitively. The default calendar is Gregorian for the first six and Buddhist for `th-TH`. `u-ca-gregory` is available for every profile, `u-ca-buddhist` for `th-TH`, and `u-ca-indian` for `hi-IN`. The same `u` extension also accepts `hc-h12`, `hc-h23` and `nu-latn`, `nu-arab`, `nu-deva` or `nu-thai`. Unsupported or malformed tags return an error so the application can choose its own fallback. The supplied profile contains the date order, numeric separators, hour cycle, date direction, month labels for the selected calendar, narrow weekday labels, two day periods, ten digits, first weekday and minimum days in the first week. Weekdays use Sunday as index 0. Slint controls use the first weekday. Minimum days is available to the Rust host for week calculations.

The segment layout continues to use the existing numeric widths and padding. Punctuation from the CLDR date pattern is retained, with bidirectional control characters handled by the component's `rtl` layout. This profile set does not supply week numbers, localized time-zone names, flexible day periods, era segments, algorithms for other calendars, or full CLDR pattern rendering and BCP 47 negotiation. Hosts can still supply their own labels, ordering, separators, digits and week start through `DateLocale`.

## IANA wall-time resolution

`resolve_wall_time` accepts a named IANA zone, ISO local date and clock fields to the second, and a policy. It returns the resolved ISO wall date and clock fields, UTC offset in seconds, and Unix timestamp in seconds. All targets use the same bundled database. Unknown zone IDs, invalid wall fields and rejected ambiguous times return errors. Slint's `DateValue.offset-minutes` can represent only whole-minute offsets. The adapter exposes checked whole-minute conversion so callers can choose how to handle historical subminute offsets. The adapter does not adjust a component automatically. The application passes the result through its existing `resolve-zoned-value` callback and owns the handling of errors.

| Policy | Spring gap | Fall overlap |
| --- | --- | --- |
| `Compatible` | Later instant | Earlier instant |
| `Earlier` | Earlier instant | Earlier instant |
| `Later` | Later instant | Later instant |
| `Reject` | Error | Error |

A normalized edit updates displayed date, time and accessibility values from the host callback's returned fields. There is no ambient system-locale or local-time-zone lookup, runtime JavaScript, operating-system database dependency, or live data update.

## Picker clock validation messages

`ClockValidationFormatter::for_tag` uses the seven date locale profiles and accepts the same Unicode extensions. It formats the bound with the validation locale's digits, hour cycle and day periods, using the visible clock precision. English (US and UK), French, Japanese and Arabic templates come from the pinned React Stately messages. Hindi and Thai use the reference's English message fallback and retain the locale's clock formatting. The application selects this language independently of the editor profile.

A zoned bound supplies its stored offset to preserve the bound instant, including either side of an overlap. The formatter converts that instant to the explicit editor display zone or the bound's own named zone. It uses that zone's short standard or daylight CLDR name, then the active meta-zone name, then a localized short GMT or UTC offset. An unzoned bound stays a civil clock time. Its explicit display zone can provide a label for that clock. Hidden zones leave the conversion available and suppress the name. Unknown zones or invalid wall fields return an error. No system settings or JavaScript are needed at runtime.

The generator uses `timeZoneNames.json` for the seven CLDR profiles, `supplemental/metaZones.json` for history and `cldr-bcp47/bcp47/timezone.json` for identifier aliases. Reproduce with `node tools/generate-date-clock-zones.mjs --check`. The table is limited to short standard and daylight names. Full Intl pattern negotiation, all Unicode extension combinations, historical subminute offset text and zone names for unsupported locales are outside the formatter's coverage. [Clock verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/picker-clock-validation-feedback-verification.md)

## Source and evidence

- Locale data is generated from CLDR JSON 48.2.0 at `bb334e8d6250c9363e957e131bf7e6d08ec72f91`. Use `cldr-dates-full/main/*/ca-gregorian.json`, `cldr-cal-buddhist-full/main/th/ca-buddhist.json`, `cldr-cal-indian-full/main/hi/ca-indian.json`, `cldr-numbers-full/main/*/numbers.json`, `cldr-misc-full/main/*/layout.json` and `cldr-core/supplemental/{weekData,timeData,numberingSystems}.json`. The checked subset and the original Unicode-3.0 notice travel with the archive. [Pinned CLDR JSON](https://github.com/unicode-org/cldr-json/tree/bb334e8d6250c9363e957e131bf7e6d08ec72f91/cldr-json)
- The optional dependency pins are `jiff =1.1.0` and `jiff-tzdb =1.0.0` (both `Unlicense OR MIT`). The published database embeds IANA release 2026f with a 207,040-byte combined TZif file before linking. This is public-domain zone data. The BSD exceptions in IANA's notice apply to three code or manual files outside the TZif bundle. [Jiff package](https://crates.io/crates/jiff/1.1.0) · [Jiff database package](https://crates.io/crates/jiff-tzdb/1.0.0) · [IANA 2026f notice](https://data.iana.org/time-zones/tzdb-2026f/LICENSE)
- Compare against the project's integrity-locked `@internationalized/date` 3.12.4. Use `src/conversion.ts` (`toAbsolute` and `toZoned`) and `src/calendars/{GregorianCalendar,BuddhistCalendar,IndianCalendar}.ts`. Use exact 2024 `America/New_York` spring and fall transitions, the 30-minute transition in `Australia/Lord_Howe`, Saka New Year in Gregorian leap and common years, and Buddhist presentation. Compare selected locale representations against explicit runtime `Intl` options. Report the runtime and distinguish CLDR source profiles from its installed data. [Pinned reference source](https://github.com/adobe/react-spectrum/tree/0a2a7e68e4d896b3ac46c3647fe48fac9ea3ae2e/packages/%40internationalized/date/src)
- Verify `date-locale` through the packaged Rust and Slint consumer with named imports. Test DateField wall-time edits, Calendar and RangeCalendar navigation and canonical values, localization and host overrides, and retain the actual platform results with the consumer and archive evidence.
