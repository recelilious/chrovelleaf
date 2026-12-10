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

The label geometry probes use matching component and host fonts in Chromium and Slint on each platform. Chromium records the actual system font selected for the inherited host text, its normal line height, ascent, descent and the top label's `padding-bottom`. Its baseline comes from a temporary inline marker that preserves layout, or from the unmodified text box and font ascent for the unbroken label. The native comparator checks every painted row in the two- and three-line top labels in both directions, the separate value, and the position of the track. It also checks the single-line RTL label, the 206 px side label, wrapped Meter alignment, and ellipsis containment. Chromium can paint the unbroken label beyond the label column. The native label and both accessibility adapters retain the full name and current value.

Use `--compare-winit-full` in place of `--compare-winit` to open a continuous 1088×1264 winit surface. The client logs its process ID, physical content dimensions, Slint scale and native font metrics. The client and comparator both check that each case fits within the uncropped capture. For WSLg pass `--full-size` to `tools/linux/indicator-matrix.py`. Its attempt receipts retain the requested and observed geometry, protocol trace, drawable evidence and exit code, including failed launches. Physical presentation timing is outside these captures.

Chromium headless shell 141.0.7390.37 used a 500×2680 viewport, DPR 1, sRGB, en-US for LTR and ar-SA for RTL. The browser and native matrices used the same 208 px standard width and narrower cases at 120, 156, 163, 172, 176 and 206 px. Phase samples are at 0, 150, 300, 500, 750, 999, 1000 and 1300 ms, assigned directly. The circle probe uses 72 locations around the centerline, one every 5°. The figures below measure raster differences at those phases for each platform.

| Platform | Linear / circular samples | Label placements | Largest linear track / fill / thickness / vertical delta | Largest circle stroke / angular delta |
| --- | ---: | ---: | ---: | ---: |
| Windows | 216 / 88 | 244 | 2 / 2 / 0 / 4 px | 2 px / 2 samples |
| WSLg Wayland | 216 / 88 | 244 | 2 / 2 / 0 / 7 px | 2 px / 2 samples |
| WSLg XWayland | 216 / 88 | 244 | 2 / 2 / 0 / 7 px | 2 px / 2 samples |

At 300 ms a fine 208 px Chromium indeterminate track has a fill start of approximately −70 px LTR or +132 px RTL, with a 146 px pill before clipping. At the same phase the circle has an 80% arc and approximately 61° of rotation. The linear comparator allows three pixels of horizontal edge error for full-width tracks and fourteen for text-dependent side tracks. The track vertical tolerance is five pixels, with three pixels for wrapped top labels. Each wrapped top text row also has a three-pixel tolerance. Angular acceptance is seven locations and stroke acceptance is two physical pixels. The measurement includes rounded edges and subpixel rendering.

| Control | Compared states and native behavior |
| --- | --- |
| ProgressBar | Default, below and above range, ascending, equal and reversed bounds, S–XL, top and side layout, RTL, four static color contexts and all sampled running phases. Windows UIA returned `Transfer` with the supplied bounds and read-only values. `[10, 30]` exposed `15` and `25%`, `[8, 8]` exposed `8` and `0%`, and `[8, 4]` exposed `4` and `100%`. All three indeterminate bar layouts omitted numeric range and description. |
| ProgressCircle | S/M/L at 0%, 50% and 100%, RTL clockwise fill, four static color contexts and all sampled running phases. Windows UIA exposed `Indexing`, numeric `50` and description `50%` in the midpoint case. The indeterminate circle omitted numeric range and description. |
| Meter | All four variants, side layout including RTL, top layout in the four static color contexts and custom units. At 163 px the side value wrapped to two lines in fine density and three in coarse density in Chromium and Slint. At 176 px RTL both renderers produced one and two lines on Windows and two and three lines on WSLg with the configured fonts. Windows UIA exposed `Capacity`, numeric `35`, range `[0, 100]` and the complete description `7 of 20 GB` for both standard and constrained widths. |

## Native platform results

### Windows

Windows 11 ran all 48 cases in one continuous 872×1264 Win32 winit window per profile, at scale factor 1 and with Segoe UI in both renderers. Earlier runs used 656×162 batches and the Slint testing backend. The native UI Automation check verified control type, names, absence of keyboard focus and Invoke, nine read-only ranges with descriptions, and four indeterminate nodes. The standalone indicator example also compiled from the packaged sources.

To repeat the live Win32 capture, run the example under the desktop guard with `--features comparison -- --compare-winit-full <output> <profile> 'Segoe UI' 'Times New Roman' 16` once for each of `light`, `dark`, `coarse` and `reduced`. Use the host font and size recorded by Chromium when the fixture inherits a different browser font. Run the same comparator with the capture directory and the Chromium reference directory as its two arguments.

To reproduce the Windows accessibility check, open a Visual Studio x64 developer shell. The program starts its own example instance and inspects only that client's window. It sends no keyboard or mouse input.

```powershell
cl /nologo /std:c++17 /EHsc /W4 tools/check-indicator-uia.cpp "/Fo$out/check-indicator-uia.obj" "/Fe$out/check-indicator-uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
& "$out/check-indicator-uia.exe" "$env:CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example.exe"
```

### WSLg Wayland

Fedora 44, WSLg 1.0.73, Rust 1.96.0, Slint 1.19.1 and Liberation Sans. Playwright used its Linux fallback Chromium build on Fedora. For each full-size profile, winit/software connected to the projected `wayland-0` socket and acknowledged the `xdg_surface` configure. The compositor's `xdg_toplevel.configure(0, 0, …)` let the client choose its requested size. It committed an 872×1264 shared-memory buffer and entered an output advertising 2560×1440 at scale 1. The native window and all snapshots reported 872×1264 at scale 1. Each case fit inside the renderer viewport. The compact 656×162 batch path and transport error logs are available for reproducing startup limits on other hosts.

### WSLg XWayland

The separate `x11` build used the same Fedora and software rasterizer setup. Each profile connected to `/tmp/.X11-unix/X0` on the WSLg server that advertised `XWAYLAND`. All 48 cases were captured in one 872×1264 winit window at scale 1. The runner matched each `IsViewable` window to the client PID and recorded its dimensions and absolute placement inside the 4480×1440 X root window. The check waits through the off-screen coordinates that XWayland can report immediately after mapping.

For both WSLg backends, Slint snapshots were taken from the real window's software renderer after startup. The 208×80 sample cells fit within renderer bounds from `(8, 52)` to `(864, 1210)`, using exclusive right and bottom edges. The fixture advances Slint's testing clock inside the winit event loop and dispatches Tab directly. Physical display capture, live presentation timing, global input, forced colors, other renderers and screen reader announcements are untested. macOS, native Linux Wayland and native Linux X11 are untested.

Run both WSLg matrices from the provisioned Fedora checkout. Pass a local output directory under the main checkout's ignored `.project-local`. The runner builds each protocol separately and records socket traces, native behavior checks and per-state pixel metrics alongside the reference. [WSLg setup and separate smoke harness](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md).

```bash
python3 -B tools/linux/indicator-matrix.py wayland '/path/to/main/.project-local/indicators/wslg-matrix' --full-size
python3 -B tools/linux/indicator-matrix.py x11 '/path/to/main/.project-local/indicators/wslg-matrix' --full-size
```

## Motion lifecycle from the crate archive

The pinned React controls retained all four animation instances across live `prefers-reduced-motion` changes. In one Windows Chromium run the LTR timeline advanced from about 383 to 417 to 450 ms as the media preference changed to reduced and back. The measured translation, rotation and dash offset at the fixed phases also matched between normal and reduced preference. CSS `visibility: hidden` hid the three accessible controls and preserved the timelines. `display: none` removed both the controls and their animations. Redisplay and re-entry from determinate created new animations at phase zero. The fixture records those live observations, the transforms and ARIA values in `reference-progress-lifecycle.json`.

The archive consumer exercised the system snapshot in the middle of the cycle and matched the same native raster frames at 300, 500 and 750 ms. Its clock was idle when determinate, explicitly stationary, locally hidden or inside a hidden ancestor. The local hide cleared the three progress presentations and restarted the cycle when restored. Hiding just the ancestor stopped frame requests while retaining the elapsed phase on re-show. The explicit policy and a host binding to `ChrovelleafTheme.reduced-motion` produced the centered 70% pill or top quarter arc, and left indeterminate mode semantically intact. The checks observe Slint's animation driver. The fixture injects host snapshots without changing operating system settings.

Win32 UI Automation and private AT-SPI buses on WSLg Wayland and XWayland queried the same window through eight lifecycle stages. The test advances the state through the example's accessible action. Progress names remain stable during motion preference changes and disappear when hidden. Determinate mode exposes `[0, 42, 100]` and `42%`. Indeterminate mode removes the UIA numeric range or AT-SPI Value interface and clears the description. AT-SPI also identifies the indeterminate state.

Build the exact archive once from a clean checkout. Let `$out` name a fresh results directory under the main checkout's `.project-local`. Stage the same archive on each platform. Create a fresh destination for each external consumer.

```powershell
node tools/check-consumer-package.mjs --indicators --save-archive "$out/archives"
node tools/stage-indicator-example.mjs "$out/archives/chrovelleaf-0.1.0.crate" "$out/windows-external"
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
- Side tracks depend on label width. Slint and Chromium differ in text metrics and baseline placement for some layouts. Native primary labels wrap when each word fits the column. Native text elides unbroken overflow and keeps the full accessible label. The ProgressBar value uses a constrained single line. Meter's side value wraps in both renderers. Compositor presentation timing remains outside the pixel comparison.
