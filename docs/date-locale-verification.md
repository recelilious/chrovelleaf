# Date locale verification

## Reproduction

The reference and Rust fixture read the same [wall-time, calendar and locale cases](../examples/date-locale-consumer/cases.json). The independent application imports `Calendar`, `RangeCalendar` and `DateField` through `@chrovelleaf`. Its Rust runtime uses the optional `date-locale` feature and its Slint compiler obtains the library path from the package build helper.

```powershell
npm ci --prefix reference --ignore-scripts
node tools/generate-date-locale.mjs --check
node reference/date-locale.mjs

$out = Join-Path $PWD '.project-local/date-locale-audit'
node tools/check-consumer-package.mjs --audit --save-archive $out
node tools/check-consumer-package.mjs --fixture date-locale-consumer --archive (Join-Path $out 'chrovelleaf-0.1.0.crate') --features fixture --run -- --isolated
```

Run the same example with `--features fixture -- --windowed` and `SLINT_BACKEND=winit-software` on a supported desktop backend. Use the project's desktop wrapper around the foreground run and build before acquiring the desktop lock. Input is directed to the fixture's Slint window. The fixture verifies a nonblank frame and accessible text through Slint's item tree. [Desktop testing procedure](desktop-tests.md)

On Linux, build the Wayland client with `--no-default-features --features fixture,wayland` and run it with `DISPLAY` unset and `WAYLAND_DISPLAY` set to the WSLg socket. Build the X11 client with `--no-default-features --features fixture,x11` and run with `WAYLAND_DISPLAY` and `WAYLAND_SOCKET` unset. Use `tools/with-linux.ps1` for each build and add `-Desktop` for the windowed checks. Set `SLINT_BACKEND=winit-software` for both clients. [Linux launcher procedure](linux-wslg.md)

## Windows and archive result

The exact archive from `8c13f66054d184ca7e08c18c55bdb9dd46fe59e4` contained 156 files and was 352,321 bytes. Its SHA-256 was `98c7c0ec80121483aabe3a6a4bc8c80a9f207e4e8596e58c9d297d6693605519`. The archive passed the distribution audit. The example compiled against its extracted source for both the Rust runtime and Slint build, then passed the isolated software-rendered check at 660 by 475 pixels.

The checkout fixture also passed on a Windows winit window with software rendering at 660 by 475 pixels. The existing six-control date consumer passed its Windows isolated regression, including hour-cycle changes and the host-resolved spring gap. These checks used directed Slint window input.

## Fedora WSLg result

The checkout fixture passed on Fedora 44 with a Wayland-only build and with XWayland from the combined Wayland and X11 build. Both used winit software rendering and produced a nonblank 660 by 475 snapshot. The Wayland client connected to `/mnt/wslg/runtime-dir/wayland-0` and attached a 660 by 475 shared-memory buffer to the configured top-level surface. The X11 client connected to `/tmp/.X11-unix/X0`, and `xdpyinfo` reported the `XWAYLAND` extension. Both completed the same directed input and accessible-value checks as Windows.

Native macOS, Linux sessions outside WSLg and platform assistive-technology clients remain untested for this feature.

## Observed behavior

- The pinned `@internationalized/date` 3.12.4 reference and Rust resolved the same wall time, UTC offset and Unix instant for all six IANA vectors under Compatible, Earlier, Later and Reject. The cases include New York's one-hour gap and overlap, Lord Howe's half-hour gap and overlap, Apia's skipped civil day and a normal Kathmandu time with a 45-minute offset. The Rust fixture also checks the exact 561-second historical Paris offset, which cannot be represented by Slint's whole-minute offset property.
- The reference checked ten ISO dates around Saka boundaries and sampled Buddhist dates. The Slint fixture asserted all ten Saka and Buddhist segment values, including the first and last supported Saka dates, and preserved the ISO value after switching calendars. A localized Devanagari keystroke committed an ISO date, and moving from a leap-year Chaitra to a common year constrained day 31 to day 30 on blur. The calendar crossed the Saka New Year, navigated with End and Page Down, and selected a date and a range across Saka boundaries. The fixture also checked an explicit first-weekday override, a host-provided month label and calendar bounds outside the Saka domain.
- Eight profile cases checked date order, numbering, month names, day-period labels, direction, hour cycle, first weekday and minimum days in the first week against the curated CLDR data. The Node comparison used Node 24.19.0, ICU 78.3, CLDR 48.0 and tzdb 2026b. It checked the same fields where exposed by `Intl`, including first weekday. Minimum days came from the pinned CLDR `weekData.json`.
- The native appointment field normalized New York's 02:30 gap to 03:30 and exposed the resolved hour in its accessible value. Under Reject it kept 01:30 and the application reported an error. A Later overlap committed the −05:00 offset. Replacing the resolver in the host took effect on the next edit. Switching to Arabic updated the accessible hour and PM value without another commit.

## Differences and scope

- The adapter uses the wide CLDR Thai periods `ก่อนเที่ยง` and `หลังเที่ยง`. Node `Intl` with a numeric hour and explicit H12 produced `AM` and `PM` in the tested Thai profile. The native Thai profile defaults to H23.
- For the tested upper ISO date 9998-03-21, the existing Slint Buddhist presentation retained year 10541. The reference library capped the Buddhist year at 9999. Saka support uses the reference's 1–9919 full-year range.
- Locale support is the explicitly documented profile list. Week-number rendering, localized zone names, flexible periods, era segments, full CLDR date patterns, weekend styling, automatic locale negotiation and OS-specific assistive technology are outside these checks. The host continues to supply custom data and choose its resolver. [Support contract](date-locale-contract.md)
