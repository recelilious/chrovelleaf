# Verify the native date controls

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

foreach ($protocol in 'wayland', 'x11') {
    wsl.exe -d FedoraLinux-44 -- bash tools/check-dates-wslg.sh build $protocol
    if ($LASTEXITCODE -ne 0) { break }
    & "$project/tools/with-desktop.ps1" -Program wsl.exe -ArgumentList @(
        '-d', 'FedoraLinux-44', '--', 'bash', 'tools/check-dates-wslg.sh', 'capture', $protocol,
        "/mnt/e/Dev/chrovelleaf/.project-local/dates/$protocol")
    if ($LASTEXITCODE -ne 0) { break }
    node reference/compare-dates.mjs "$artifacts/browser" "$artifacts/$protocol" "$artifacts/$protocol-comparison.json"
}
```

The Rust fixture sends `WindowEvent` keyboard and pointer input to its own window. The isolated mode advances Slint's test clock and accepts an output directory to capture offscreen software pixels. The winit mode uses real windows and captures the Slint software-rendered client surface at scale 1. These modes leave the system pointer in place. Build the WSL binaries before acquiring the desktop lock. Playwright runs on a dedicated headless Chromium page, fixes the clock and zone, forces sRGB, disables GPU compositing and uses reduced motion. Interaction states are sampled after the layout settles. Pixel comparisons report the overlapping raster, both sizes and channel error. The test applies no acceptance threshold for pixel identity.

The fixture pairs February 28, February 29 unavailable, and March 1 for keyboard reachability and commit. It checks press release outside a single-date cell and the following release inside, provisional range selection and cancellation, sorted endpoints, typed leap day, time stepping, picker Escape and commitment, host-controlled assignments, and read-only or disabled edits. It also checks 24-hour display, the Buddhist year and RTL ArrowRight. The zoned case compares noon March 9 and 10, 2024 in America/New_York. Chromium computes the offset from its zone data. The native fixture supplies the expected offset through the resolver while independently asserting the civil date, preserved hour and zone.

## Known differences

- Locale data is host supplied. Gregorian and Buddhist year display share Gregorian month and day arithmetic. Upstream uses `Intl` calendars, calendar-specific fields and locale-specific date, digit, week and day-period data. Other calendar algorithms, period names and localized punctuation need separate work. Native zoned values retain the chosen zone and offset, with DST resolution delegated to the host callback.
- The native spinbox segments take committed digit and shortcut events. Chromium uses editable segments and processes `beforeinput`. Native preedit, marked-text recovery and IME candidate-window placement are unverified. The native segments expose labels, values and accessibility actions through Slint. Calendar uses a named group, one native tab stop for the date table, and buttons for accessible date actions. The React grid uses roving DOM focus and live selection announcements.
- Single-value and range pickers share the project overlay layer. The time portion is editable in the anchor’s segments for time granularities. The S2 popover additionally includes time fields beneath the month grids. The compact native trigger and pager use simple original Slint paths. Glyph outlines, native text rasterization, focus geometry and some border and spacing measurements differ. Accent and range fills use locked tokens. Per-state raster evidence measures the resulting difference.
- Standalone RangeCalendar handles keyboard departure from its grid and pointer release in its capture area. `finish-selection()` connects a host-level dismissal path. The browser handles document-wide pointer release and focus departure, and delays some touch-drag transitions. S2 forced colors and native system focus/IME paths need platform-specific verification.
- The captured matrices use DPR 1, Arial, fine input and reduced motion. Coarse input, additional scale factors, platform fonts, system contrast settings, physical timing and high-refresh presentation need independent measurements. macOS, native Linux Wayland and native Linux X11 require suitable hosts.
