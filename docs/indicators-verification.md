# Indicator examples and verification

The standalone example imports all three controls through `@chrovelleaf`, with the named library path supplied by `chrovelleaf::library_paths()`. Its manifest enables Slint 1.19.1's `software-renderer-path` feature for the circle. The standard application uses the winit software renderer. [Example source](https://github.com/recelilious/chrovelleaf/tree/main/examples/indicators) · [API, defaults and pinned source paths](indicators-contract.md).

```powershell
$env:CARGO_TARGET_DIR = '<main checkout>/.project-local/cargo-target'
cargo run --locked --manifest-path examples/indicators/Cargo.toml
```

Pass `--dark` or `--coarse` after `--` to change the profile. `--reduced-motion` explicitly displays stationary progress in the example. `--smoke` opens a compact window with a nonzero ProgressBar, a positive Meter and a moving ProgressCircle, then exits after five seconds. `node tools/check-consumer-package.mjs --indicators` validates the archive, builds the example outside the checkout and checks that the component sources, licenses and both indicator guides are included. [Package verification](build.md#verify-the-package-archive).

## Regenerate and compare

The family token generator verifies both archives against their `research/upstreams.json` digests. Pass the main checkout's `.project-local` directory if working in a linked worktree. The generated Slint file records the token alias chain or Spectrum style path for each value. It uses the Spectrum Tokens and React Spectrum 2 licenses already shipped under `ui/generated/licenses`. The controls draw their own geometry and the comparison uses the system font.

```powershell
$local = '<main checkout>/.project-local'
$out = Join-Path $local 'indicators'
node tools/generate-indicator-tokens.mjs --check $local
npm ci --prefix reference
npm exec --prefix reference -- playwright install chromium
node reference/indicators.mjs $out
cargo run --locked --manifest-path examples/indicators/Cargo.toml --features comparison -- --compare $out
node reference/compare-indicators.mjs $out
```

Omit `--check` to regenerate. The browser report records bounding boxes, text line counts, effective colors, ARIA attributes and animation transforms. The native fixture advances Slint's testing clock with the software rasterizer and sends Tab directly to its own window. It checks repetition in both default motion profiles, the explicit stationary policy, and animation idleness and restart. The report records each sample's geometry or angular observations and both line counts for the constrained Meter values. PNG, PPM and JSON outputs stay in the selected local directory.

The label geometry probes use matching component and host fonts in Chromium and Slint on each platform. Chromium records the actual system font selected for the inherited host text, its normal line height, ascent, descent and the top label's `padding-bottom`. Its baseline comes from a temporary inline marker that preserves layout, or from the unmodified text box and font ascent for the unbroken label. The native comparator checks one-, two- and three-line top labels in LTR and RTL, including every painted row in the wrapped cases, the separate value's first-row alignment and the position of the track. It also checks the 206 px side label, wrapped Meter alignment and ellipsis containment. Chromium can paint the unbroken label beyond the label column. The native label and both accessibility adapters retain the full name and current value.

Chromium measured Times New Roman at 16 px on Windows with an 18 px normal line box and a baseline 14 px from the top. On Fedora it selected Noto Sans at 16 px with a 22 px normal line box and a 17 px baseline. The Windows Slint text item reported a 19 px preferred height, while its native ascent of 14.26 px and descent of 3.46 px rounded to an 18 px line box. The implementation derives the wrapped line box and track gap from the window and control font metrics. For the fine two- and three-line cases in either direction, the browser/native track tops relative to the sample origin were 45/45 and 63/62 px on Windows, and 51/49 and 73/70 px on both WSLg paths. The largest wrapped track offset across all four profiles was 1 px on Windows and 3 px on both WSLg paths. A before-and-after Windows software-renderer check produced byte-identical captures for nine unchanged single-line, elided and side cases in each of the four profiles.

Use `--compare-winit-full` in place of `--compare-winit` to open a continuous 1088×1264 winit surface. The client logs its process ID, physical content dimensions, Slint scale and native font metrics. The client and comparator both check that each case fits within the uncropped capture. For WSLg pass `--full-size` to `tools/linux/indicator-matrix.py`. Its attempt receipts retain the requested and observed geometry, protocol trace, drawable evidence and exit code, including failed launches. Physical presentation timing is outside these captures.

Chromium headless shell 141.0.7390.37 used a 500×2680 viewport, DPR 1, sRGB, en-US for LTR and ar-SA for RTL. The browser and native matrices used the same 208 px standard width and narrower cases at 120, 156, 163, 172, 176 and 206 px. Phase samples are at 0, 150, 300, 500, 750, 999, 1000 and 1300 ms, assigned directly. The circle probe uses 72 locations around the centerline, one every 5°. The figures below measure raster differences at those phases for each platform.

| Platform | Linear / circular samples | Label placements | Largest linear track / fill / thickness / vertical delta | Largest circle stroke / angular delta |
| --- | ---: | ---: | ---: | ---: |
| Windows | 232 / 88 | 276 | 2 / 2 / 0 / 4 px | 2 px / 2 samples |
| WSLg Wayland | 232 / 88 | 276 | 2 / 2 / 0 / 3 px | 2 px / 2 samples |
| WSLg XWayland | 232 / 88 | 276 | 2 / 2 / 0 / 3 px | 2 px / 2 samples |

At 300 ms a fine 208 px Chromium indeterminate track has a fill start of approximately −70 px LTR or +132 px RTL, with a 146 px pill before clipping. At the same phase the circle has an 80% arc and approximately 61° of rotation. The linear comparator allows three pixels of horizontal edge error for full-width tracks and fourteen for text-dependent side tracks. The track vertical tolerance is five pixels, with three pixels for wrapped top labels. Each wrapped top text row also has a three-pixel tolerance. Angular acceptance is seven locations and stroke acceptance is two physical pixels. The measurement includes rounded edges and subpixel rendering.

| Control | Compared states and native behavior |
| --- | --- |
| ProgressBar | Default, below and above range, ascending, equal and reversed bounds, S–XL, top and side layout, RTL, four static color contexts and all sampled running phases. Windows UIA returned `Transfer` with the supplied bounds and read-only values. `[10, 30]` exposed `15` and `25%`, `[8, 8]` exposed `8` and `0%`, and `[8, 4]` exposed `4` and `100%`. All three indeterminate bar layouts omitted numeric range and description. |
| ProgressCircle | S/M/L at 0%, 50% and 100%, RTL clockwise fill, four static color contexts and all sampled running phases. Windows UIA exposed `Indexing`, numeric `50` and description `50%` in the midpoint case. The indeterminate circle omitted numeric range and description. |
| Meter | All four variants, side layout including RTL, top layout in the four static color contexts and custom units. At 163 px the side value wrapped to two lines in fine density and three in coarse density in Chromium and Slint. At 176 px RTL both renderers produced one and two lines on Windows and two and three lines on WSLg with the configured fonts. Windows UIA exposed `Capacity`, numeric `35`, range `[0, 100]` and the complete description `7 of 20 GB` for both standard and constrained widths. |

## Native platform results

### Windows

Windows 11 ran all 52 cases in one continuous 1088×1264 Win32 winit window per profile, at scale factor 1 and with Segoe UI for the controls in both renderers. The native UI Automation check verified control type, full names, absence of keyboard focus and Invoke, 15 read-only ranges with descriptions, and four indeterminate nodes. The full-size run and UI Automation used the external consumer built from the crate archive.

To repeat the live Win32 capture, run the example under the desktop guard with `--features comparison -- --compare-winit-full <output> <profile> 'Segoe UI' 'Times New Roman' 16` once for each of `light`, `dark`, `coarse` and `reduced`. Use the host font and size recorded by Chromium when the fixture inherits a different browser font. Run the same comparator with the capture directory and the Chromium reference directory as its two arguments.

To reproduce the Windows accessibility check, open a Visual Studio x64 developer shell. The program starts its own example instance and inspects only that client's window. It sends no keyboard or mouse input.

```powershell
cl /nologo /std:c++17 /EHsc /W4 tools/check-indicator-uia.cpp "/Fo$out/check-indicator-uia.obj" "/Fe$out/check-indicator-uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
& "$out/check-indicator-uia.exe" "$env:CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example.exe"
```

### WSLg Wayland

Fedora 44, WSLg 1.0.73, Rust 1.96.0, Slint 1.19.1 and Liberation Sans for the controls. Playwright used its Linux fallback Chromium build on Fedora. For each full-size profile, winit/software connected to the projected `wayland-0` socket and acknowledged the `xdg_surface` configure. The compositor's `xdg_toplevel.configure(0, 0, …)` let the client choose its requested size. It committed a 1088×1264 shared-memory buffer and entered an output advertising 2560×1440 at scale 1. The native window and all snapshots reported 1088×1264 at scale 1. A separate AT-SPI label probe initially hit a peer reset with the decorated window. The frameless replay committed a full-size buffer on the projected compositor and passed all label assertions. The 656×176 compact matrix remains available for startup limits on other hosts.

### WSLg XWayland

The separate `x11` build used the same Fedora and software rasterizer setup. Each profile connected to `/tmp/.X11-unix/X0` on the WSLg server that advertised `XWAYLAND`. All 52 cases were captured in one 1088×1264 winit window at scale 1. The runner matched each `IsViewable` window to the client PID and recorded its dimensions and absolute placement inside the 4480×1440 X root window. The check waits through the off-screen coordinates that XWayland can report immediately after mapping.

Both WSLg backends built the external consumer from the same archive as Win32. Slint snapshots came from the real window's software renderer after startup. The 208×92 sample cells fit within the viewport from `(8, 52)` to `(1080, 1224)`, using exclusive right and bottom edges. The fixture advances Slint's testing clock inside the winit event loop and dispatches Tab directly. Both AT-SPI backends verified seven visible indicators with their full names, range `[0, 35, 100]` in minimum/current/maximum order and description `35%`. Physical display capture, live presentation timing, global input, other renderers and screen reader announcements are untested. macOS, native Linux Wayland and native Linux X11 are untested.

Run both WSLg matrices from the provisioned Fedora checkout through `tools/with-linux.ps1 -Desktop`. Pass a local output directory under the main checkout's ignored `.project-local`. The runner builds each protocol separately and records socket traces, native behavior checks and per-state pixel metrics alongside the reference. Supply the archive to reproduce both the external build and AT-SPI checks. [WSLg setup and separate smoke harness](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md).

```bash
python3 -B tools/linux/indicator-matrix.py wayland OUT --full-size --archive ARCHIVE
python3 -B tools/linux/indicator-matrix.py x11 OUT --full-size --archive ARCHIVE
```

## Constrained value text

The public S2 ProgressBar and Meter fixtures use `123456789012345GB` and `7 of 20 GB` at 132 and 208 px. Both controls run with the value above or beside the track, in LTR and RTL, at fine and coarse density. Chromium 141.0.7390.37 uses Segoe UI with a Times New Roman host on Windows and Liberation Sans with a Noto Sans host on Fedora. The browser reports the computed grid, the track rectangle, the value's text rectangles and the full ARIA value. The native comparator reads painted track geometry, checks all surrounding gutters for escaped ink, and verifies that the label stays visible and the value's lines align in their own column.

At 132 px, both Chromium controls wrap the spaced side value into two fine rows and three coarse rows. At 208 px the side value fits on one line, as does each top spaced value. The unbroken 132 px case overflows at inline end in both directions. On Windows the top track extends beyond the widget by 10.84 px in fine and 38.88 px in coarse density. Fedora measures 17.03 and 46.39 px. The narrow side value extends as far as 116.91 px beyond the Windows widget and 125.81 px beyond the Fedora widget. Native tracks stay inside the widget, and native unbroken values stay on one line with the full text exposed through accessibility.

The fixture swaps 132 and 208 px on the same widgets and restores their widths. Chromium compares the relative layout with the paired starting case. The native fixture compares the resulting cell rasters and requires byte-for-byte restoration. Each profile contains 32 cases. UIA and AT-SPI query all 32 nodes under coarse density and check the full descriptions alongside the 0–100 range and value 35.

The 64-case comparisons use the same archive and continuous 1088×1264 winit/software windows at scale 1. The table reports maximum pixel deltas across the two densities. The top track comparison uses the widget width when Chromium's track extends beyond it. The value offsets include cases where Chromium keeps the value inside the widget.

| Platform | Track width / inline position / top | Value first row / inline start |
| --- | ---: | ---: |
| Win32 | 2.19 / 1.56 / 1.50 px | 1 / 2 px |
| WSLg Wayland | 1.48 / 1.42 / 3 px | 3 / 3 px |
| WSLg XWayland | 1.48 / 1.42 / 3 px | 3 / 3 px |

The Win32 baseline reproduced two failures. The leading label was absent beside a long top value at 132 px, and the fine side ProgressBar elided `7 of 20 GB` on one line where Chromium wrapped it onto two. Both cases pass the final raster checks.

The ordinary Win32 comparison passed 320 raster samples and 276 label placements. All 32 full-window frames, including 1,664 cell crops, matched the earlier Windows ordinary renderer byte for byte. The three side ProgressBar percentages across four profiles also matched their earlier ink bounds. Their aggregate horizontal edge error against Chromium was 8 px and the largest single edge difference was 1 px. The fixture compares the default presentation with an explicit single-line override for those fitting cases. The check rejects the earlier revision that wrapped the fitting values. All 32 constrained Meter crops per platform matched the first implementation of this matrix byte for byte. Other renderers, non-Latin shaping beyond the existing RTL examples, native Linux outside WSLg, macOS, and physical presentation timing remain untested here.

Stage the crate archive as described below and build the indicator consumer with `--features comparison`. Set `$exe` to the packaged consumer, `$out` to a private results directory, and build the UIA probe using the Windows command above.

```powershell
node reference/indicators.mjs "$out/browser" 'Segoe UI' --values
foreach ($profile in 'values', 'values-coarse') {
    & tools/with-desktop.ps1 -Program $exe -ArgumentList @(
        '--compare-winit-full', "$out/windows", $profile, 'Segoe UI', 'Times New Roman', '16')
}
node reference/compare-indicators.mjs "$out/windows" "$out/browser"
& tools/with-desktop.ps1 -Program "$out/check-indicator-uia.exe" -ArgumentList @($exe, '--value-overflow')
```

Run each WSLg path through `tools/with-linux.ps1 -Desktop` with an independent `CARGO_TARGET_DIR`. The runner builds the external consumer and records drawable and accessibility evidence. It uses frameless windows on both WSLg paths.

```bash
python3 -B tools/linux/indicator-matrix.py wayland WAYLAND_OUT --full-size --values --archive ARCHIVE
python3 -B tools/linux/indicator-matrix.py x11 X11_OUT --full-size --values --archive ARCHIVE
```

## Forced-color palette

Pinned Chromium 141.0.7390.37 ran the same public controls under `forced-colors: active` in fine and coarse profiles. Its emulated ButtonFace, Background and Canvas resolved to white. ButtonText and CanvasText resolved to black. The fixture records all computed roles, the linear outline width and offset, and all three circle strokes. It spaces the browser cases so adjacent examples cannot cover the 1 px exterior outline. The raster probe verifies the linear outline and clipping at both ends, ring coverage and phase, and visible label and value ink independently of the track. The circle comparison divides the difference in raster ink coverage by the centerline circumference to report an equivalent stroke-width delta.

Each platform used the same crate archive in an external consumer. Both profiles ran all 52 cases from a continuous 1088×1264 winit/software window at scale 1. The raster probe uses the exterior outline to locate the track and reports the inner track geometry. The circle column reports the largest equivalent stroke-width delta and the number of mismatched angular locations out of 72.

| Platform | Linear / circle samples | Label placements | Track / fill / thickness / vertical | Equivalent circle stroke / angular delta |
| --- | ---: | ---: | ---: | ---: |
| Win32 | 116 / 44 | 138 | 1 / 1 / 1 / 4 px | 0.21 px / 2 locations |
| WSLg Wayland | 116 / 44 | 138 | 2 / 1 / 1 / 3 px | 0.21 px / 2 locations |
| WSLg XWayland | 116 / 44 | 138 | 2 / 1 / 1 / 3 px | 0.21 px / 2 locations |

The host also supplied a synthetic snapshot with distinct Canvas, CanvasText, ButtonFace, ButtonText, ButtonBorder, Highlight and GrayText values. The expected text contrast ratio was 21:1 for the Chromium palette and 13.90:1 for the synthetic palette. The comparison verified 112 additional synthetic raster samples per platform. Swapping the two active palettes preserved the measured 300 and 500 ms phases. Unknown mode, inactive mode with supplied colors, and active mode with missing colors all matched the ordinary snapshot byte for byte. Removing the active palette restored the original determinate captures. Across the four ordinary Win32 profiles, all 32 full-size frames matched the prior build byte for byte.

Windows UIA verified 15 numeric nodes and four indeterminate nodes with an active synthetic palette. Both AT-SPI clients checked the wrapped bar names, numeric Meter and circle values and four indeterminate nodes under the same synthetic palette. All three adapters also checked eight lifecycle stages, including active and restored colors and the determinate stage under the active palette. This fixture injects preferences into the consumer. OS high-contrast settings, other renderers, macOS, Linux outside WSLg and physical presentation are untested.

Use the external archive staging commands below. Set `$exe` to the built Windows consumer and `$out` to the local results directory. Build the UIA probe with the Windows command above.

```powershell
node reference/indicators.mjs "$out/browser-forced" 'Segoe UI' --forced
$reference = Get-Content "$out/browser-forced/reference-indicators.json" -Raw | ConvertFrom-Json
foreach ($entry in $reference.profiles.PSObject.Properties) {
    $case = $entry.Value
    & tools/with-desktop.ps1 -Program $exe -ArgumentList @(
        '--compare-winit-full', "$out/windows-forced", $entry.Name, 'Segoe UI',
        $case.ambient.platformFonts[0].familyName, "$($case.ambient.fontSize)", $case.paletteArgument)
}
node reference/compare-indicators.mjs "$out/windows-forced" "$out/browser-forced"
& tools/with-desktop.ps1 -Program "$out/check-indicator-uia.exe" -ArgumentList @($exe, '--forced-palette')
& tools/with-desktop.ps1 -Program "$out/check-indicator-uia.exe" -ArgumentList @($exe, '--lifecycle')
```

Run both Linux commands through `tools/with-linux.ps1 -Desktop` with separate output directories. The runner records the WSLg drawable and the two profiles' simulated palette values.

```bash
python3 -B tools/linux/indicator-matrix.py wayland WAYLAND_OUT --full-size --forced --archive ARCHIVE
python3 -B tools/linux/indicator-matrix.py x11 X11_OUT --full-size --forced --archive ARCHIVE
```

## Motion lifecycle from the crate archive

The pinned React controls retained all four animation instances across live `prefers-reduced-motion` changes. In one Windows Chromium run the LTR timeline advanced from about 383 to 417 to 450 ms as the media preference changed to reduced and back. The measured translation, rotation and dash offset at the fixed phases also matched between normal and reduced preference. CSS `visibility: hidden` hid the three accessible controls and preserved the timelines. `display: none` removed both the controls and their animations. Redisplay and re-entry from determinate created new animations at phase zero. The fixture records those live observations, the transforms and ARIA values in `reference-progress-lifecycle.json`.

The archive consumer exercised the system snapshot in the middle of the cycle and matched the same native raster frames at 300, 500 and 750 ms. Its clock was idle when determinate, explicitly stationary, locally hidden or inside a hidden ancestor. The local hide cleared the three progress presentations and restarted the cycle when restored. Hiding just the ancestor stopped frame requests while retaining the elapsed phase on re-show. The explicit policy and a host binding to `ChrovelleafTheme.reduced-motion` produced the centered 70% pill or top quarter arc, and left indeterminate mode semantically intact. The checks observe Slint's animation driver. The fixture injects host snapshots without changing operating system settings.

Win32 UI Automation and private AT-SPI buses on WSLg Wayland and XWayland queried the same window through eight lifecycle stages. The test advances the state through the example's accessible action. Progress names remain stable during motion preference changes and disappear when hidden. Determinate mode exposes `[0, 42, 100]` and `42%`. Indeterminate mode removes the UIA numeric range or AT-SPI Value interface and clears the description. AT-SPI also identifies the indeterminate state.

Build the exact archive once from a clean checkout. Let `$out` name a fresh results directory under the main checkout's `.project-local`. Stage the same archive on each platform. Create a fresh destination for each external consumer.

```powershell
node tools/check-consumer-package.mjs --indicators --save-archive "$out/archives"
node tools/stage-indicator-example.mjs "$out/archives/chrovelleaf-0.1.0-beta.2.crate" "$out/windows-external"
cargo build --locked --manifest-path "$out/windows-external/consumer/Cargo.toml" --features comparison
$exe = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example.exe"
node reference/indicators.mjs "$out/browser"
foreach ($profile in 'light', 'dark', 'coarse', 'reduced') {
    & $exe --compare-winit "$out/windows" $profile 'Segoe UI'
}
node reference/compare-indicators.mjs "$out/windows" "$out/browser"
& "$out/check-indicator-uia.exe" $exe --lifecycle
```

Use the UI Automation build command from the Windows section. For WSLg, run each command through `tools/with-linux.ps1` from Windows. The optional archive parameter enables the external build and the AT-SPI probe. A fresh output directory preserves the transport, pixel and accessibility evidence together.

```bash
python3 -B tools/linux/indicator-matrix.py wayland OUT --archive ARCHIVE
python3 -B tools/linux/indicator-matrix.py x11 OUT --archive ARCHIVE
```

## Known differences

- Slint 1.19.1 exposes Meter through the progress-indicator role. Windows UIA exposes formatted text through `FullDescription` alongside the native numeric range. Chromium uses `meter` and `aria-valuetext`.
- Default native progress matches Chromium across a reduced-motion preference change. A host that explicitly sets `reduced-motion: true` requests a stationary presentation. The browser reference has no app-local stationary override.
- Side tracks depend on label width. Slint and Chromium differ in text metrics and baseline placement for some layouts. Native primary labels and side values wrap when each word fits the column. Native text elides unbroken overflow and keeps the full accessible label and value. Chromium can extend an unbroken value or its top track beyond the control. Compositor presentation timing remains outside the pixel comparison.
