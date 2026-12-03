# ColorArea gradient verification

[Pinned layer contract](colorarea-gradient-contract.md)

## Windows before and after

Captured on 2026-12-03 with Windows 11 build 26200, Rust 1.96.0, Slint 1.19.1 winit/software and Chromium 141.0.7390.37. The baseline at `625eb5d` contains the verification fixture and the original 64-strip runtime from `b17227a`. The after capture uses runtime revision `3d3343e`. The Chromium scene exercises the actual S2 wrapper. The comparator checks its dimensions, CSS layer count, blend modes and invariance across the two input values.

Each of the 24 scenes contains six ordered pairs in one color space. Areas measure 104 × 84 or 192 × 176 logical px and use LTR or RTL at 1× or 2×. Fixed RGB values are red 37, green 101 and blue 173. The fixed cylindrical values are hue 217°, saturation 63%, lightness 37% or brightness 71%. Both fixtures capture two well-separated thumb positions with alpha 0.41 and 0.73. This keeps the held channel the same and tests that alpha and the two varying channels leave the gradient fixed. The native scene then clicks every cell and dispatches Right to check each ordered pair, RTL response, the fixed channel, alpha, and the `changed` and `change-ended` payloads and order.

### Sampling mask

The comparator excludes 3 logical px on all four sides for the outline and curved corners. For every remaining device pixel it samples the capture with the farther thumb at the same pose on both platforms. It requires a distance of at least 14 logical px from that thumb center. All 7,067,520 inset pixels qualified. At pixels this far from both thumbs, the native images were identical across the two poses in every scene. The hue endpoint band samples the next 4 logical px inside the border mask at both hue edges. The sector band covers 1.5 logical px on either side of each interior 60° stop. The vertical step metric compares the signed RGB change from the previous device row with Chromium's change across the same rows. This detects excess jumps even on a reference gradient with a steep local slope.

### Pixel errors

Values are absolute encoded RGB channel levels. The pixel metric uses the largest of the three channel errors at a pixel. Each table cell reports the worst result among the applicable pair, size, direction and scale runs. The JSON report also gives separate histograms and p50, p95, p99, mean and maximum for each channel in every scene.

| Space | Pixel p95 before → after | Pixel max before → after | Red/green/blue p95 before → after | Vertical step p99 before → after | Hue endpoint p95 before → after | Hue sector p95 before → after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| RGB | 4 → 1 | 5 → 2 | 4/4/4 → 1/1/1 | 4 → 2 | — | — |
| HSL | 11 → 2 | 19 → 4 | 7/7/8 → 2/2/2 | 14 → 3 | 11 → 2 | 11 → 2 |
| HSB | 11 → 2 | 18 → 4 | 7/7/7 → 2/2/2 | 13 → 3 | 11 → 2 | 10 → 2 |

Across all included pixels with a given color space, the share whose largest channel error exceeded two levels went from 9.18% to 0% for RGB, 24.11% to 0.81% for HSL and 17.96% to 0.70% for HSB. The after proportions use the packaged Windows capture.

The native RGB brushes evaluate the horizontal channel continuously and place vertical samples at the centers of device-aligned rows, grouped into at most 256 strips. At heights beyond 256 device px the strips may span multiple rows. The HSL and HSB canvases use two continuous native brush layers. When hue is held, interpolating between two opaque saturation endpoints gives the composite of the source's saturation fade over its solid base. Rounding of the encoded colors and the software rasterizer's gradient sampling contribute to the remaining interior differences. The outline, antialiased corners, forced colors, fractional device scales, native Linux outside WSLg, macOS and other rendering backends need separate measurements.

## Repeated, alpha and incompatible axes

Pinned Chromium rendered the nine repeated primary-axis combinations and all seven explicit alpha combinations in each color space. The 24 added scenes cover 120 cells and 9,486,000 inset pixels at 192 × 176, 1× and 2×, in LTR and RTL. Native pointer input to each cell and subsequent Right and Up keys verified both callback payloads, including fixed channels and alpha. Worst pixel p95 across the Windows scenes was again 1 for RGB and 2 for HSL and HSB. The respective maxima were 2, 3 and 3.

In Chromium, repeated red painted both red ramps over green, leaving blue at zero in the paint while preserving the value's blue during edits. Either arrow axis edited red. A repeated saturation held value of 62.5% selected 25% when the click's Y exactly matched the current value and X was at one quarter. The native fixture checks this Y equality and the same-position release in both directions. A vertical alpha click at 62.5% selects 62% in both fixtures. The browser emitted a redundant change and end when a different X candidate was overwritten by a Y candidate snapping to the original saturation. The native fixture asserted only the end callback in that case, following Chrovelleaf's semantic change contract.

At exact alpha midpoints, the native pointer calculation selects the lower hundredth. React Stately `dist/private/utils/number.mjs#snapValueToStep` uses the JavaScript double remainder and selects the upper hundredth at some decimal midpoints. Subdivision-level rounding differences can therefore reach one percentage point.

Incompatible chromatic input threw `Unknown color channel` on either axis and rendered no control. The probe covered hue supplied to RGB, red supplied to HSL and lightness supplied to HSB. Chrovelleaf handles such an axis as if the host had omitted it. A native test supplies hue for X and red for Y in RGB and verifies the fallback to green for X.

## Packaged Windows consumer

The reviewed 165-file source archive at commit `d1c70f0212b1a3fdc903a831cfc26f71b23864f8` passed both the fresh and retained audits. The SHA-256 is `9ed98d5a112a853fb8c9178691da70db54b60f75fa22f6a00b651df93164e0b3`. The independent Windows example built against the extracted archive and repeated both gradient and input matrices. The three interior p95 endpoints were 1, 2 and 2 for RGB, HSL and HSB, respectively, in both matrices. The example also passed the ordinary color-control comparison for light, dark, RTL and disabled profiles.

## Packaged WSLg consumers

On 2026-12-04 the same archive built on Fedora 44 with Rust 1.96.0 and Slint 1.19.1 winit/software, using WSL2 kernel 6.6.114.1-microsoft-standard-WSL2. The frameless Wayland client connected to the WSLg compositor and committed a shared-memory toplevel frame. The X11 client connected to the WSLg XWayland socket and reached `IsViewable` on the server advertising `XWAYLAND`. Both completed the 24 ordinary and 24 repeated/alpha scenes, including the native pointer and key assertions. Each produced comparison reports identical to the Windows reports, including the distributions for all 16,553,520 sampled pixels per backend. Pixel p95 for RGB, HSL and HSB was 1, 2 and 2 in both matrices.

## Large area snapshot cost

A single 720 × 560 area occupies a 744 × 584 software window at 1×. Each batch takes 30 synchronous snapshots after five warmup snapshots. The static batch keeps all channels fixed. The update batch switches the held channel on every sample, including its update and framebuffer readback in the timing. The median is the mean of the two central samples. CPU load is the system-wide Windows reading immediately before and after the process, sampled on an Intel Core i7-13700KF. Working set is the highest Windows-reported peak working set observed during the process. Captures used unoptimized builds with debug symbols off.

| Space | Static median before → after | Update median before → after | Peak working set before → after | Host CPU at endpoints before → after |
| --- | ---: | ---: | ---: | ---: |
| RGB | 38.75 → 38.49 ms | 39.87 → 39.89 ms | 30.63 → 31.00 MiB | 36%/34% → 8%/28% |
| HSL | 38.29 → 42.44 ms | 39.43 → 43.30 ms | 30.62 → 30.61 MiB | 22%/40% → 23%/30% |
| HSB | 38.71 → 43.24 ms | 39.42 → 50.97 ms | 30.83 → 30.68 MiB | 39%/41% → 30%/57% |

The cylindrical brushes improved the pixel results with higher sampled snapshot costs. In a second run, the before and after executables shared one desktop guard and ran consecutively. The HSB CPU readings were closer in this run, and both cylindrical spaces again took longer. The second run's peak working sets ranged from 30.55 to 31.13 MiB. Physical presentation and input latency require separate measurements.

| Space | Repeat static median before → after | Repeat update median before → after | Host CPU at endpoints before → after |
| --- | ---: | ---: | ---: |
| RGB | 38.72 → 39.80 ms | 40.31 → 42.52 ms | 9%/36% → 42%/41% |
| HSL | 40.82 → 43.60 ms | 44.15 → 45.18 ms | 51%/60% → 47%/55% |
| HSB | 40.31 → 45.53 ms | 43.15 → 48.18 ms | 49%/42% → 45%/43% |

The reviewed runtime at `d1c70f0` repeated the static and held-channel batches. The static/update medians were 38.36/44.72 ms for RGB, 42.89/43.51 ms for HSL and 41.90/43.02 ms for HSB. Host CPU endpoints were 31%/48%, 45%/39% and 40%/29%, respectively. The highest observed process peaks were 31.18 MiB for RGB and 30.68 MiB for HSL and HSB.

## Reproduce

Use the verification worktree on Windows, the pinned browser dependencies in the main checkout and an ignored output directory. The example imports `ColorArea` through `@chrovelleaf`. Keep the Windows Cargo target on the system SSD. The package staging helper gives the standalone example a build dependency pointing to the extracted archive.

```powershell
$root = 'E:/Dev/chrovelleaf'
$out = "$root/.project-local/color-area-channel-gradients"
$deps = "$root/reference"
New-Item -ItemType Directory -Force "$out/temp" | Out-Null
$env:TEMP = "$out/temp"
$env:TMP = $env:TEMP
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/area-gradient-package-target'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
node reference/colorarea-gradients.mjs capture $deps "$out/browser"
node reference/colorarea-gradients.mjs capture-edges $deps "$out/browser-edges"
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
node tools/check-consumer-package.mjs --audit --archive "$out/archive/chrovelleaf-0.1.0.crate"
New-Item -ItemType Directory -Force "$out/standalone" | Out-Null
tar -xf "$out/archive/chrovelleaf-0.1.0.crate" -C "$out/standalone"
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(), 'colors-consumer', process.argv[1], 'chrovelleaf-0.1.0');" "$out/standalone"
cargo build --locked --manifest-path "$out/standalone/fixture/Cargo.toml"
$exe = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer.exe"
& "$root/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--area-gradient-matrix', "$out/native")
node reference/colorarea-gradients.mjs compare $deps "$out/browser" "$out/native" --verify
& "$root/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--area-gradient-edge-matrix', "$out/native/axis-edges")
node reference/colorarea-gradients.mjs compare-edges $deps "$out/browser-edges" "$out/native/axis-edges" --verify
$bench = (Resolve-Path tools/capture-colorarea-benchmark.ps1).Path
& "$root/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList @('-NoProfile', '-File', $bench, '-Executable', $exe, '-Output', "$out/native")
```

For the baseline, build the example from `625eb5d` and generate a separate capture and timing report. Omit `--verify` for the baseline comparison. For WSLg, use the same standalone extracted source. Under `tools/with-linux.ps1 -BuildOnly`, use `"$HOME/.cargo/bin/cargo" +1.96.0` with `--no-default-features --features wayland` or `--no-default-features --features x11`, saving the resulting binaries under different names in the Linux Cargo target. Then run `bash tools/capture-colorarea-wslg.sh <wayland|x11> <executable> <output>` through `tools/with-linux.ps1 -Desktop`. The script records the software-frame receipt and runs both matrices. Compare the root output to `browser` and the `axis-edges` child directory to `browser-edges` with their respective modes and `--verify`.
