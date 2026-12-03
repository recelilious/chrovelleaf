# Picker date-time bounds verification

For DatePicker and DateRangePicker, set `min-value` and `max-value` to `DateValue` and bind `value-bounds: picker.value-bounds` on the corresponding popover. The existing `settings: picker.calendar-settings` and `time-settings: picker.time-settings` bindings still apply. Each bound takes precedence over its corresponding legacy `min-date` or `max-date` when it contains a valid ISO date. Legacy bounds continue to allow all times on their boundary days. [Consumer wiring](../examples/dates-consumer/ui/main.slint) · [Public behavior and source paths](dates-contract.md#picker-date-time-bounds)

## Reference conditions

The browser fixture uses S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, React Stately 3.51.0, and `@internationalized/date` 3.12.4 from the pinned npm lockfile. It ran Chromium 141.0.7390.37 at 720 by 650 CSS pixels, DPR 1, with Arial, light theme, reduced motion and 24-hour segments. Both the application locale and the browser language are en-GB. React Stately's `datepicker/utils` formats validation messages using the browser language. The clock is fixed at February 28, 2024, 17:00 UTC in America/New_York. Zoned cases assign explicit March values. Playwright sends input to its own headless page. The native client dispatches Slint events to its own window.

The comparison checks the following behaviors.

- On a bound day, earlier and later times report invalidity and exact bounds are valid. Calendar cells compare dates. The exact day stays enabled when its clock is out of range. Selecting it can publish the invalid value before closing and restoring focus. Hour and minute views retain hidden minutes and seconds in the comparison.
- Range endpoints validate independently. Typing a reversal marks the range without reordering the endpoint values or marking either individually valid clock. Across midnight, each endpoint's date controls the clock comparison. Interior dates allow times outside the boundary days' clock intervals.
- An empty time has no clock error. After a pending time goes out of bounds, the popup shows the error while the anchor stays empty and emits no value change. Selecting a date then publishes the complete value. An explicit date-only maximum is midnight for a timed anchor. It does not add a popup clock limit. Native-only assertions also verify legacy whole-day bounds, precedence and malformed-bound fallback.
- Popup and anchor edits publish values and preserve callback order. Hosts can replace bounds and values while open without an edit callback. Escape returns to the original editable segment or the calendar trigger, according to how the popover opened.
- The New York gap advances an edited `01:00` to `03:00` EDT against a `07:00` UTC bound. `19:30` EST on March 9 equals `00:30` UTC on March 10, but the calendar checks the supplied ISO day separately. Stepping a minute below that instant publishes the invalid value.

## Reproduction

Install the pinned browser dependencies with `npm ci --prefix reference` and `npm exec --prefix reference -- playwright install chromium`. Capture with `node reference/capture-dates.mjs <browser-directory> --picker-bounds`.

Follow the [audited archive procedure](picker-popup-time-verification.md#run-from-the-audited-archive) to build the external dates example using the same retained `.crate` on each platform. Use `--picker-bounds <native-directory>` for each windowed run. Build before acquiring the desktop lock. `--picker-bounds-isolated` runs the in-process fixture and supports the local packaged consumer check without a desktop. Compare each capture with `node reference/compare-picker-date-time-bounds.mjs <browser-directory> <native-directory> <comparison.json>`.

The comparator requires a fixed case and phase set on each side. Each paired state compares the controlled value directly, including the starting value, empty values and host replacements that emit no change callback. The negative tests run with `node --test reference/compare-picker-date-time-bounds.test.mjs`.

## Desktop results

The audited archive from `626b17e712e6ab7728431c00e71c79ae1264a703` contained 164 files and measured 765,345 bytes. Its SHA-256 was `2f18390b30b7041c780a1f72f27683778144fec284f564654b99ac6c6423a15e`. All three consumers built against that archive, used the software renderer at scale 1, and matched all 39 paired states.

| Client | Window evidence | Paired states |
| --- | --- | ---: |
| Windows winit | Consumer ran under the Windows desktop wrapper and captured the rendered popup. | 39 |
| Fedora 44 WSLg Wayland | Connected to `/mnt/wslg/runtime-dir/wayland-0` and created a 720 by 650 shared-memory buffer. | 39 |
| Fedora 44 WSLg XWayland | Connected to `/tmp/.X11-unix/X0`, whose server reported the `XWAYLAND` extension. | 39 |

The archived Windows consumer also passed the existing six-control date comparison and all 21 popup-time traces in isolation. The range-clock columns remained 144 pixels apart.

## Differences and scope

- The paired Chromium tests use the reference's ARIA validation mode, which displays invalidity immediately like the native picker. In the separate default-validation trace, the reference showed no anchor error after the initial invalid value or anchor blur. A popup edit then marked the anchor while the popup clock still showed no error. The reference uses localized, formatted error messages. In the invalid Chromium crop, the popup clock was clipped and its error wrapped below it. The native calendar uses the optional host `validation-message` or the existing generic error. The native clock stays visible with a local marker and an accessible description. The measured invalid popup was 304 by 503 pixels in Chromium and 304 by 398 on each native client.
- With clocks present, native comparison uses offsets supplied on both zoned values to compare instants. A mixed zoned and unzoned comparison uses the civil dates and times. The calendar uses each bound's supplied ISO day. The test host resolves the New York gap through `resolve-zoned-value`; applications can supply their own resolver or use the optional Rust adapter. Choose a calendar-zone projection when constructing bounds so their ISO days match the intended available dates. [Locale and zone adapter](date-locale.md)
- The existing [read-only Alt+Down difference](picker-popup-time-verification.md#known-differences-and-scope) still applies. Input and focus results are from directed window events. This comparison does not cover physical or cross-application focus, external assistive technology, touch, macOS, Linux outside WSLg, other scales or locale layouts beyond the stated fixture conditions.
