# Indicator examples and verification

The standalone example imports all three controls through `@chrovelleaf`, with the named library path supplied by `chrovelleaf::library_paths()`. Its manifest enables Slint 1.19.1's `software-renderer-path` feature for the circle. The standard application uses the winit software renderer. [Example source](https://github.com/recelilious/chrovelleaf/tree/main/examples/indicators) · [API, defaults and pinned source paths](indicators-contract.md).

```powershell
$env:CARGO_TARGET_DIR = '<main checkout>/.project-local/cargo-target'
cargo run --locked --manifest-path examples/indicators/Cargo.toml
```

Pass `--dark`, `--coarse` or `--reduced-motion` after `--` to change the profile. `--smoke` opens a compact window with a nonzero ProgressBar, a positive Meter and a moving ProgressCircle, then exits after five seconds. `node tools/check-consumer-package.mjs --indicators` validates the exact archive, builds the example outside the checkout and checks that the component sources, licenses and both indicator guides are included. [Package verification](build.md#verify-the-package-archive).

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

Omit `--check` to regenerate. The browser report records bounding boxes, text line counts, effective colors, ARIA attributes and animation transforms. The native fixture uses a mock clock with Slint's software rasterizer and sends Tab directly to its own window. It verifies cycle repetition, static reduced motion, an idle animation driver when determinate or hidden, and initial-phase restart after becoming visible or indeterminate. The report records each sample's geometry or angular observations and both line counts for the constrained Meter values. PNG, PPM and JSON outputs stay in the selected local directory.

Chromium headless shell 141.0.7390.37 used a 500×2048 viewport, DPR 1, sRGB, en-US for LTR and ar-SA for RTL. The native matrix used the same 208 px standard width and 163 and 176 px constrained widths. All sample times were assigned directly at 0, 150, 300, 500, 750, 999, 1000 and 1300 ms. The circle probe uses 72 locations around the centerline, one every 5°. The figures below measure raster differences at those phases for each platform.

| Platform | Linear / circular samples | Label placements | Largest linear track / fill / thickness / vertical delta | Largest circle stroke / angular delta |
| --- | ---: | ---: | ---: | ---: |
| Windows | 180 / 80 | 217 | 2 / 2 / 0 / 4 px | 2 px / 2 samples |
| WSLg Wayland | 180 / 80 | 217 | 2 / 2 / 0 / 3 px | 2 px / 2 samples |
| WSLg XWayland | 180 / 80 | 217 | 2 / 2 / 0 / 3 px | 2 px / 2 samples |

At 300 ms a fine 208 px Chromium indeterminate track has a fill start of approximately −70 px LTR or +132 px RTL, with a 146 px pill before clipping. At the same phase the circle has an 80% arc and approximately 61° of rotation. The linear comparator allows three pixels of horizontal edge error for full-width tracks and fourteen for text-dependent side tracks. Vertical acceptance is five pixels. Angular acceptance is seven locations and stroke acceptance is two physical pixels. The measurement includes rounded edges and subpixel rendering.

| Control | Compared states and native behavior |
| --- | --- |
| ProgressBar | Default, below and above range, ascending, equal and reversed bounds, S–XL, top and side layout, RTL, four static color contexts and all sampled running phases. Windows UIA returned `Transfer` with the supplied bounds and read-only values. `[10, 30]` exposed `15` and `25%`, `[8, 8]` exposed `8` and `0%`, and `[8, 4]` exposed `4` and `100%`. All three indeterminate bar layouts omitted numeric range and description. |
| ProgressCircle | S/M/L at 0%, 50% and 100%, RTL clockwise fill, four static color contexts and all sampled running phases. Windows UIA exposed `Indexing`, numeric `50` and description `50%` in the midpoint case. The indeterminate circle omitted numeric range and description. |
| Meter | All four variants, side layout including RTL, top layout in the four static color contexts and custom units. At 163 px the side value wrapped to two lines in fine density and three in coarse density in Chromium and Slint. At 176 px RTL both renderers produced one and two lines on Windows and two and three lines on WSLg with the configured fonts. Windows UIA exposed `Capacity`, numeric `35`, range `[0, 100]` and the complete description `7 of 20 GB` for both standard and constrained widths. |

## Native platform results

### Windows

Windows 11 build 26200.8655 ran the four 872×1264 software snapshot profiles, at scale factor 1 and with Segoe UI in both renderers. A separate run captured the same four profiles from the real Win32 winit window in 656×162 batches and returned the same comparison results. The native UI Automation check verified control type, names, absence of keyboard focus and Invoke, nine read-only ranges with descriptions, and four indeterminate nodes. The standalone indicator example also compiled from the packaged sources.

To repeat the live Win32 capture, run the example with `--features comparison -- --compare-winit <output> <profile> 'Segoe UI'` once for each of `light`, `dark`, `coarse` and `reduced`. Run the same comparator with the capture directory and the Chromium reference directory as its two arguments.

To reproduce the Windows accessibility check, open a Visual Studio x64 developer shell. The program starts its own example instance and inspects only that client's window. It sends no keyboard or mouse input.

```powershell
cl /nologo /std:c++17 /EHsc /W4 tools/check-indicator-uia.cpp "/Fo$out/check-indicator-uia.obj" "/Fe$out/check-indicator-uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
& "$out/check-indicator-uia.exe" "$env:CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example.exe"
```

### WSLg Wayland

Fedora 44, WSLg 1.0.73, Rust 1.96.0, Slint 1.19.1 and Liberation Sans. Playwright used its Linux fallback Chromium build on Fedora. Each profile launched winit/software, connected to the projected `wayland-0` socket and committed a configured shared-memory toplevel buffer. The fixture captures all 45 states in batches from the same 656×162 frameless winit window. Full-size test windows reset the Wayland connection on this host. The runner preserves transport errors and retries a profile up to twice on a connection reset or broken pipe. The compact startup smoke test also passed separately.

### WSLg XWayland

The separate `x11` build used the same Fedora and software rasterizer setup. Each profile connected to `/tmp/.X11-unix/X0` on the WSLg X server, which advertised XWAYLAND. All 45 states were captured from the real winit window. The separate compact protocol smoke verified an `IsViewable` client window.

For both WSLg backends, Slint snapshots were taken from the real window's software renderer after startup. The fixture advances Slint's testing clock inside the winit event loop. It dispatches Tab directly and verifies the same mode and visibility transitions as on Windows. The comparison uses the captured widget pixels. Physical display capture, live phase timing, Linux accessibility and global input are untested. macOS, native Linux Wayland and native Linux X11 are untested. Forced colors, other renderers and screen reader announcements are untested.

Run both WSLg matrices from the provisioned Fedora checkout. Pass a local output directory under the main checkout's ignored `.project-local`. The runner builds each protocol separately and records socket traces, native behavior checks and per-state pixel metrics alongside the reference. [WSLg setup and separate smoke harness](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md).

```bash
python3 -B tools/linux/indicator-matrix.py wayland '/path/to/main/.project-local/indicators/wslg-matrix'
python3 -B tools/linux/indicator-matrix.py x11 '/path/to/main/.project-local/indicators/wslg-matrix'
```

## Known differences

- Slint 1.19.1 exposes Meter through the progress-indicator role. Windows UIA exposes formatted text through `FullDescription` alongside the native numeric range. Chromium uses `meter` and `aria-valuetext`.
- The native reduced-motion bar and circle are stationary. The pinned Chromium fixtures keep their one-second cycles. The fallback state is verified against stationary native snapshots.
- Side tracks depend on label width. Slint and Chromium differ in the text metrics and baseline used for some layouts. The native primary label and ProgressBar value use constrained single-line text with ellipsis. Meter's side value wraps in both renderers. The compositor-specific live timing and full-size Wayland window remain outside the pixel comparison.
