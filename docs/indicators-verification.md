# Indicator examples and verification

The standalone [indicators example](../examples/indicators) imports all three controls through `@chrovelleaf`, with the named library path supplied by `chrovelleaf::library_paths()`. Its manifest enables Slint 1.19.1's `software-renderer-path` feature for the circle. The standard application uses the winit software renderer. [API, defaults and pinned source paths](indicators-contract.md).

```powershell
$env:CARGO_TARGET_DIR = '<main checkout>/.project-local/cargo-target'
cargo run --locked --manifest-path examples/indicators/Cargo.toml
```

Pass `--dark`, `--coarse` or `--reduced-motion` after `--` to change the profile. `--smoke` opens a compact window with a nonzero ProgressBar, a positive Meter and a moving ProgressCircle, then exits after five seconds. To test the exact package in an independent application, run `cargo package --locked`, extract `chrovelleaf-0.1.0.crate` outside the checkout, copy `examples/indicators` beside the extracted crate, point its `chrovelleaf` build dependency at `../chrovelleaf-0.1.0`, and run the same Cargo command from that copy. The 17-file archive compiled with the standalone example and contained the Slint sources and the shipped project and upstream licenses.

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

Omit `--check` to regenerate. The browser report records component bounding boxes, label text, effective colors, ARIA attributes and animation transforms. The native fixture uses a mock clock with Slint's actual software rasterizer and sends Tab only to its own window. It verifies cycle repetition, static reduced motion, no active animation when determinate or hidden, and initial-phase restart after becoming visible or indeterminate. The comparison report records each sample and its geometry or angular observations. PNG, PPM and JSON outputs stay in the selected local directory.

On Windows 11 build 26200.8655 with Chromium headless shell 141.0.7390.37 and Slint 1.19.1 software, both fixtures requested Segoe UI at scale factor 1. Chromium used a 500×1800 viewport, sRGB, en-US for LTR and ar-SA for RTL. The native matrix used 872×1160 logical px with the same 208 px linear fixture width. All sample times were assigned directly on the two clocks at 0, 150, 300, 500, 750, 999, 1000 and 1300 ms. The circle probe uses 72 locations around the centerline, one every 5°. The figures below measure raster differences at those phases.

| Profile | Linear / circular samples | Label placements | Largest linear track / fill / thickness delta | Largest circle stroke / angular delta |
| --- | ---: | ---: | ---: | ---: |
| Fine light | 48 / 22 | 49 | 9 / 1 / 0 px | 1 px / 0 samples |
| Fine dark | 48 / 22 | 49 | 9 / 1 / 0 px | 1 px / 1 sample |
| Coarse light | 48 / 22 | 49 | 8 / 3 / 1 px | 2 px / 2 samples |
| Fine light, reduced motion | 24 / 14 | 46 | 9 / 1 / 0 px | 1 px / 0 samples |

For example, the fine 208 px Chromium indeterminate track has a fill start of approximately −70 px LTR or +132 px RTL at 300 ms, with a 146 px pill before clipping. At 300 ms the circle has an 80% arc and approximately 61° of rotation from the initial phase. The linear comparator allows three pixels of edge error for full-width tracks and fourteen pixels for text-dependent side tracks. Angular acceptance is seven sample locations and stroke acceptance is two physical pixels. Rounded edges and subpixel rendering are included in the measurement.

| Control | Compared states and native behavior |
| --- | --- |
| ProgressBar | Default, below and above range, equal range, a nonzero minimum, S–XL, top and side layout, RTL, four static color contexts and all sampled running phases. Windows UIA returned the name, a read-only range and formatted text. The `[10, 30]` case exposed current value `15` and description `25%`. All three indeterminate bar layouts omitted numeric range and description in Windows UIA. |
| ProgressCircle | S/M/L at 0%, 50% and 100%, RTL clockwise fill, four static color contexts and all sampled running phases. Windows UIA exposed `Indexing`, numeric `50` and description `50%` in the midpoint case. The indeterminate circle omitted numeric range and description. |
| Meter | All four variants, side layout including RTL, top layout in the four static color contexts and custom units. Windows UIA exposed `Capacity`, numeric `35`, range `[0, 100]` and description `7 of 20 GB`. |

## Native platform results

| Environment | Observed result |
| --- | --- |
| Windows 11, winit/Win32 software | Built the example from the worktree and from the exact crate archive. Queried the running window through native UI Automation. Checked control type, names, absence of keyboard focus and Invoke, eight read-only ranges and descriptions, and four indeterminate nodes. The separate Windows software snapshot fixture ran all four comparison profiles. |
| Fedora 44 under WSLg 1.0.73, Wayland | Windows host and Rust 1.96.0. Built with `wayland`, connected to `wayland-0` and committed a shared-memory toplevel buffer. Slint reported the software backend and a frame report. |
| Fedora 44 under WSLg 1.0.73, XWayland | Built with `x11`, connected to `/tmp/.X11-unix/X0`, and found an `IsViewable` window owned by the client on a server advertising XWAYLAND. Slint reported the software backend and a frame report. |
| macOS, native Linux Wayland and native Linux X11 | Untested. |

Both WSLg runs were compact launch and render checks. Linux accessibility, pixel comparison, input and live phase timing were untested. A full-size Wayland matrix launch committed an 872×1160 buffer before the display connection closed with a broken pipe. The compact Wayland rerun passed. The frame reports in these smoke checks establish drawing activity. Physical timing, high-refresh presentation, forced-colors rendering, screen reader announcements and other native renderers remain untested.

To reproduce the Windows accessibility check, open a Visual Studio x64 developer shell. The program starts its own example instance and inspects only that client's window. It sends no keyboard or mouse input.

```powershell
cl /nologo /std:c++17 /EHsc /W4 tools/check-indicator-uia.cpp "/Fo$out/check-indicator-uia.obj" "/Fe$out/check-indicator-uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
& "$out/check-indicator-uia.exe" "$env:CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example.exe"
```

In the provisioned WSL distribution, run the [WSLg protocol harness](linux-wslg.md) with a separate build for each feature.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
cargo +1.96.0 build --locked --manifest-path examples/indicators/Cargo.toml --no-default-features --features wayland
python3 tools/linux/smoke.py wayland -- "$CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example" --smoke
cargo +1.96.0 build --locked --manifest-path examples/indicators/Cargo.toml --no-default-features --features x11
python3 tools/linux/smoke.py x11 -- "$CARGO_TARGET_DIR/debug/chrovelleaf-indicators-example" --smoke
```

## Known differences

- Slint 1.19.1 exposes Meter through the progress-indicator role. Windows UIA exposes formatted text through `FullDescription` alongside the native numeric range. Chromium uses `meter` and `aria-valuetext`.
- The native reduced-motion bar and circle are stationary. The pinned Chromium fixtures keep their one-second cycles. The fallback state is verified against stationary native snapshots.
- Side tracks depend on label width. Slint and Chromium differ in text metrics and minimum grid behavior at narrow widths. Native labels use constrained single-line text with ellipsis. Chromium can wrap a long Meter value in the coarse profile.
- Reversed bounds collapse to the native minimum with zero fill. Chromium exposes its maximum and 100% fill in the recorded reversed-range case.
