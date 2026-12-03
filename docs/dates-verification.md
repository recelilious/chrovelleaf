# Verify the native date controls

The [picker popover time-field comparison](picker-popup-time-verification.md) covers time-enabled single and range popovers built from the same audited archive.
The [picker date-time bounds comparison](picker-date-time-bounds-verification.md) covers complete bounds, validity and calendar day availability on the same three native client paths.

The external example uses the same named imports as a downstream application. The default launch exercises Calendar, RangeCalendar, DateField, TimeField, DatePicker and DateRangePicker. The last two are paired with their respective popovers at window level so the shared overlay can place, flip and dismiss them. Binding `open` two ways keeps trigger and surface in agreement. Forward `open-changed`, selection, and `restore-focus` as shown in the example. Host assignments to values never emit edit callbacks. [Example](../examples/dates-consumer/ui/main.slint) · [Public contract](dates-contract.md) · [Token mapping](date-tokens.md)

Set `DateLocale.order`, `first-weekday`, `hour-cycle`, and direction together from the application locale. Localized month and weekday strings, separators, digits and day periods can be supplied through the same settings value. Pass `today` for the time zone in use. Use unique ascending ISO dates for `unavailable-dates` and `selected-dates`. The example intentionally pins its clock to February 28, 2024. It displays `Arial` from the host. No font files are included.

## Reproduction

Run from the dates worktree on the development host. `$project` is the main checkout containing the ignored `.project-local` directory.

```powershell
$project = 'E:/Dev/chrovelleaf'
$artifacts = "$project/.project-local/dates"
node "$project/tools/quota/quota.mjs" gate $project
node tools/generate-date-tokens.mjs --check "$project/.project-local"
npm ci --prefix reference
node reference/capture-dates.mjs "$artifacts/browser"

$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
cargo run --locked --manifest-path examples/dates-consumer/Cargo.toml --features fixture -- --isolated
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
& "$project/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-dates-consumer.exe" `
    -ArgumentList @('--fixture', "$artifacts/windows")
node reference/compare-dates.mjs "$artifacts/browser" "$artifacts/windows" "$artifacts/windows-comparison.json"
& "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @('-NoProfile','-File',
    'tools/check-dates-uia.ps1','-Fixture',"$env:CARGO_TARGET_DIR/debug/chrovelleaf-dates-consumer.exe")

foreach ($protocol in 'wayland', 'x11') {
    $prepare = 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-dates-wslg.sh build '
    & "$project/tools/with-linux.ps1" -Worktree (Get-Location).Path -Command ($prepare + $protocol)
    if ($LASTEXITCODE -ne 0) { break }
    $capture = 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-dates-wslg.sh capture '
    & "$project/tools/with-linux.ps1" -Worktree (Get-Location).Path -Desktop `
        -Command ($capture + "$protocol /mnt/e/Dev/chrovelleaf/.project-local/dates/$protocol")
    if ($LASTEXITCODE -ne 0) { break }
    node reference/compare-dates.mjs "$artifacts/browser" "$artifacts/$protocol" "$artifacts/$protocol-comparison.json"
}
```

The Rust fixture sends `WindowEvent` keyboard and pointer input to its own window. It moves the logical pointer to a blank margin before capturing idle states. The isolated mode advances Slint's test clock and accepts an output directory to capture offscreen software pixels. The winit mode uses real windows and captures the Slint software-rendered client surface at scale 1. These modes leave the system pointer in place. Build the WSL binaries before acquiring the desktop lock. Playwright runs on a dedicated headless Chromium page, fixes the clock and zone, forces sRGB, disables GPU compositing and uses reduced motion. Interaction states are sampled after the layout settles. Pixel comparisons report the overlapping raster, both sizes and channel error. The test applies no acceptance threshold for pixel identity.

The fixture pairs February 28, February 29 unavailable, and March 1 for keyboard reachability and commit. It checks press release outside a single-date cell and the following release inside, provisional range selection and cancellation, sorted endpoints, typed leap day, time stepping, picker Escape and commitment, host-controlled assignments, and read-only or disabled edits. It also checks 24-hour display, the Buddhist year and RTL ArrowRight. The zoned case compares noon March 9 and 10, 2024 in America/New_York. Chromium computes the offset from its zone data. The native fixture supplies the expected offset through the resolver while independently asserting the civil date, preserved hour and zone.

The segment regression compares Page Up and Page Down by two months and two hours, live H24 → H12 → H24 with a filled 13:30 and a blank field, and Hour Up into the New York spring-forward gap. The resolver returns 03:30 EDT from the draft 02:30. The native visual segment, exposed accessible value and committed value all use the resolved hour. The reference uses the pinned `react-stately` `dist/private/datepicker/useDateFieldState.mjs` page steps and its hour-cycle refresh behavior.

## Windows results

Windows 11 25H2 build 26200.8655 ran the isolated fixture and the real winit software renderer with directed events. Chromium 141.0.7390.37 and the native window used a 720 × 650 viewport, Arial, DPR 1 and reduced motion. Seven compared commit outputs agreed. Escape restored the original date segment. Unavailable-date activation and canceling a provisional range emitted no commit. Native-only assertions covered year rollover, the 1900 and 2000 leap rules, minimum and maximum date navigation, and noncontiguous range selection. [Comparison record](../research/dates-windows-comparison.json)

Windows UI Automation exposed the two calendar groups, the date and time spinners, the separately named range endpoints, and the calendar trigger. The probe invoked the previous-month button and expanded the date picker. Filled segments exposed the RangeValue pattern. Empty segments exposed string values. [UI Automation record](../research/dates-windows-uia.json)

| Control | Compared states | Fraction of overlapping pixels with an RGB channel difference above 10 |
| --- | --- | ---: |
| Calendar | Idle light/dark and unavailable date with keyboard focus | 4.17–4.34% |
| RangeCalendar | Idle light/dark and keyboard preview | 4.05–4.66% |
| DateField | Idle light/dark and active typed date | 7.43–12.23% |
| TimeField | Idle light/dark | 5.50–5.55% |
| DatePicker | Idle light/dark and open two-month popover | 3.24–10.39% |
| DateRangePicker | Idle light/dark and open range preview | 3.32–17.58% |

Idle Calendar and RangeCalendar measured 272 × 262 in both renderers. DateField, TimeField and DatePicker measured 208 × 58. The native DateRangePicker preferred width was 223.25 px to show both draft endpoints while the S2 field stayed at 208 px. The outer open popovers measured 600 × 346 and 304 × 310 in both fixtures. The native range preview inherited a taller row from the adjacent calendar after that calendar moved to March. The comparison record preserves both sizes.

To verify the archive, run `node tools/check-consumer-package.mjs --audit` and `node tools/check-consumer-package.mjs --fixture dates-consumer` from the worktree. The audit checked all 102 members and the generated date token digest after integrating `4945df0`. The fixture built the independent example with the named import against the same retained archive from `ee9ad24`, SHA-256 `3dcc8abf27466fbbbc71aa646829b42cbfb8761ee7e921a3521829b050e514b7`. [Distribution inventory](../distribution-inventory.json)

The local Windows CI suite also passed the repository scope, generated artifacts, package and existing native and browser checks.

On the shared `4945df0` integration, the Windows winit rerun reproduced the tracked Chromium comparison byte for byte. The UI Automation probe again invoked month paging and expanded the date picker using the integrated press primitive and overlay.

## WSLg results

Fedora Linux 44 ran separate winit software clients with the Wayland and X11 features. The Wayland client connected to `wayland-0` with `DISPLAY` unset. The X11 client used `:0` with Wayland variables unset. `xdpyinfo -queryExtensions` reported `XWAYLAND`. Both clients used Arial at scale 1 in the same viewport and passed the full directed input sequence, including the new segment regressions.

Both WSLg runs produced byte-identical native PNGs for all 17 states. Their independent Chromium comparison reports had identical SHA-256 `4d1fd4f6b8ae5907542d315edacf485fd36c9287c449ca74ab19dc23163ee7d3`. The comparison ranges under these conditions agree with the Windows table. [WSLg comparison record](../research/dates-wslg-comparison.json)

After the shared `4945df0` integration, both WSLg clients again passed the directed input sequence, reproduced the tracked comparison byte for byte, and produced 17 byte-identical PNG pairs across protocols.

The WSLg fixtures exercised Slint's internal accessibility values. External AT-SPI clients, native IME, macOS, and native Linux Wayland and X11 remain unverified for this family.

## Known differences

- The original fixture supplies locale data and resolves zone offsets through the host callback. The optional Rust adapter adds an embedded time-zone database and curated locale profiles. Saka month and year arithmetic is available through `DateLocale.calendar`. This baseline comparison uses Gregorian and Buddhist dates. [Date locale comparison and supported scope](date-locale-verification.md)
- The native spinbox segments take committed digit and shortcut events. Chromium uses editable segments and processes `beforeinput`. Native preedit, marked-text recovery and IME candidate-window placement are unverified. The native segments expose labels, values and accessibility actions through Slint. Calendar uses a named group, one native tab stop for the date table, and buttons for accessible date actions. The React grid uses roving DOM focus and live selection announcements.
- The Windows UI Automation adapter handles Expand for the picker trigger. Slint 1.19.1 `i-slint-backend-winit/accesskit.rs` maps Expand and has no corresponding Collapse action mapping. Escape remains available from the popup keyboard scope.
- Single-value and range pickers share the project overlay layer. The time portion is editable in the anchor’s segments for time granularities. The S2 popover additionally includes time fields beneath the month grids. The compact native trigger and pager use simple original Slint paths. Glyph outlines, native text rasterization, focus geometry and some border and spacing measurements differ. Accent and range fills use locked tokens. Per-state raster evidence measures the resulting difference.
- Standalone RangeCalendar handles keyboard departure from its grid and pointer release in its capture area. `finish-selection()` connects a host-level dismissal path. The browser handles document-wide pointer release and focus departure, and delays some touch-drag transitions. S2 forced colors and native system focus/IME paths need platform-specific verification.
- The captured matrices use DPR 1, Arial, fine input and reduced motion. Coarse input, additional scale factors, platform fonts, system contrast settings, physical timing and high-refresh presentation need independent measurements. macOS, native Linux Wayland and native Linux X11 require suitable hosts.
