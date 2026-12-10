# Picker validation timing verification

DatePicker and DateRangePicker default to deferred validation. Bind `validation-mode: picker.validation-mode` to the companion popover. To retain immediate error presentation, set `validation-mode: DatePickerValidationMode.aria` on the picker. `value-invalid` reports live invalidity even before `showing-invalid` changes. In a host form, call `commit-validation()` to publish current validity or `reset-validation()` to clear the deferred display without changing the controlled value. An explicit `invalid: true` is visible immediately in both modes. [Public contract](dates-contract.md#picker-validation-timing) · [External Slint example](../examples/dates-consumer/ui/main.slint)

## Reference and coverage

The fixture uses pinned S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, React Aria Components 1.22.1, React Aria 3.53.1 and React Stately 3.51.0. Chromium 141.0.7390.37 ran in en-GB with Arial, a 720 by 650 CSS-pixel viewport, DPR 1, light theme and reduced motion. The clock was fixed at February 28, 2024 at 17:00 UTC in America/New_York. Default cases omit validation behavior. The explicit ARIA cases set it in the form context, so both the anchor and its portal clocks use immediate validation. [Pinned source paths](dates-contract.md#picker-validation-timing)

| Gesture or update | Default anchor | Default popup clocks |
| --- | --- | --- |
| Initial invalid value, unchanged blur, open and Escape | No newly displayed error | Start without a displayed error |
| Anchor edit or host replacement while focused | Live validity updates. A changed endpoint's blur publishes the error. Moving within the endpoint keeps focus. | Independent of the anchor |
| Complete popup edit or calendar selection | Commits validation. A value callback precedes any close callback. | An edit changes live validity. Moving out of the changed clock publishes its error. |
| Correction | A popup correction commits immediately. An anchor correction clears the snapshot at changed blur. | A corrected clock clears its snapshot at changed blur. |
| Escape after a popup edit | Keeps the committed value and anchor error. Restores the calendar trigger in this scenario. | A new popup session begins with fresh error snapshots. |
| Form validation and reset | A failed browser submit commits and focuses the first segment. Reset clears the displayed error. The native fixture performs these host actions explicitly. | Popup clocks keep separate state. |

An unfocused host replacement can correct live validity while leaving the last displayed error in deferred mode. The fixture separately checks the snapshot and verifies that the next relevant commit or reset clears it. A forced error takes precedence while present. The reference also supports a forced-valid Boolean override. Native `invalid: false` returns to automatic validation. Before the range anchor commits, the range calendar can show an independent bounds error for its full selection without making the boundary day unavailable.

The comparator requires a fixed case and phase set on both sides. Each paired state compares controlled values, callback order, displayed markers, live validity, accessible errors and the calendar error. Browser evidence comes from native input validity, the segments' `aria-invalid`, and referenced error text. The native client reads the Slint accessible descriptions on the actual editable segments. The archived isolated fixture has independent assertions for premature errors and errors left behind after blur, reset or reopening.

## Reproduction

Install the pinned browser dependencies and Chromium as described in the [bounds verification](picker-date-time-bounds-verification.md#reproduction). Run `node reference/capture-dates.mjs <browser-dir> --picker-validation-timing`.

Use the [audited archive procedure](picker-popup-time-verification.md#run-from-the-audited-archive) to stage one archive on Windows and Fedora. Run each built consumer with `--picker-validation-timing <native-dir>` through the appropriate desktop wrapper. Run `node reference/compare-picker-validation-timing.mjs <browser-dir> <native-dir> <report>` for each capture. For the in-process assertions, run `node tools/check-consumer-package.mjs --fixture dates-consumer --features fixture --run -- --picker-validation-timing-isolated`.

The 39-state bounds regression explicitly selects ARIA mode. Its separate reference timing diagnostic still uses native validation. The original six-control date fixture and the 21 popup-time traces continue to exercise their original default settings.

## Desktop results

The retained 173-member crate from `6eb8cbbd67071f89cb8d03e4b082d99d15b57d22` measured 824,112 bytes. SHA-256 was `b6d98ff5dbb95c2838f0f167492d53dacda5cb9427a36431375016e1f3569955`. Both WSLg clients and Windows were built against that archive and ran the winit software renderer at scale 1.

| Client | Desktop evidence | Timing | Immediate bounds |
| --- | --- | ---: | ---: |
| Windows winit | Consumer window captured through the desktop wrapper | 120 | 39 |
| Fedora 44 WSLg Wayland | Connection to `/mnt/wslg/runtime-dir/wayland-0` and a 720 by 650 shared-memory buffer | 120 | 39 |
| Fedora 44 WSLg XWayland | Connection to `/tmp/.X11-unix/X0` and the server's `XWAYLAND` extension | 120 | 39 |

The archived Windows client also passed the six-control date fixture and 21 popup-time traces in isolation. Copies of the actual Windows trace with a premature anchor mark, a clock error left visible after repair, or a missing blur phase each failed the timing comparator. The original captures and reports stay in the project's ignored `.project-local/picker-validation-timing` directory.

## Differences and scope

- The browser renders a localized error for an invalid clock. Native renders a marker and exposes the generic translated clock error through the accessible description. Slint 1.19.1 does not expose the browser's `aria-invalid` segment flag as a native accessibility state.
- The single default-open crop measured 304 by 368 pixels in Chromium and in the native client. With an independent range calendar error, the browser crop was 304 by 434 and the native crop was 304 by 398. The native anchor is lower in the example's window, and the popup fits its available viewport. The range clocks were partly clipped in the initial crop, but the directed clock edits passed. These captures establish timing and visibility of the errors. They do not establish visual equality.
- The existing read-only Alt+Down guard, date-time bound comparison and host time-zone responsibilities are covered by the [popup time verification](picker-popup-time-verification.md#known-differences-and-scope) and [bounds verification](picker-date-time-bounds-verification.md#differences-and-scope).
- These captures use directed events at one viewport and scale. External UI Automation and AT-SPI clients, spoken screen-reader output, physical input and focus, macOS, native Linux outside WSLg, other locales, scales and touch are untested for this follow-up.
