# ColorWheel ramp verification

The pinned React Aria 3.53.1 stylesheet in `dist/private/color/useColorWheel.mjs` supplies thirteen legacy HSL stops at 30° intervals and a clockwise sRGB ramp. The Spectrum Tokens 15.9.1 `src/color-wheel.json` file supplies the gray-1000 alias and 0.1 opacity. The S2 wrapper sets the geometry used by this comparison. [Ramp contract](colorwheel-ramp-contract.md)

## Windows before and after

Captured the 3° sector baseline at `e33ae40` and the native conic path on 2026-12-03 with Windows 11 build 26200, Rust 1.96.0, Slint 1.19.1 winit/software and Chromium 141.0.7390.37. Both renders used the fixture's 940 × 300 logical-pixel board, 175/192/240 px enabled wheels, and a disabled 192 px wheel. The same theme, 24 px track, requested size and scale were used on both sides. A contrasting stripe passes behind the wheels to expose any paint in their holes. The fixture alternates two handle angles and samples the image with the farther handle for each pixel. It also checks paint stability across hue changes away from both handles.

The comparator reports max absolute per-pixel RGB channel differences. The reference interior agreed with analytic encoded sRGB within 1.03 channel levels. The table gives the worst per-wheel p95 among the three enabled wheels in a profile. Interior excludes the two logical pixels on either side of both edges. The seam is the interior within 3° of red. Each rim metric uses its four-logical-pixel band.

| Theme and scale | Interior p95 before → after | Seam p95 before → after | Inner rim p95 before → after | Outer rim p95 before → after |
| --- | ---: | ---: | ---: | ---: |
| Light 1× | 6 → 1 | 12 → 1 | 30 → 31 | 91 → 52 |
| Dark 1× | 7 → 1 | 8 → 1 | 26 → 28 | 84 → 49 |
| Light 2× | 6 → 1 | 6 → 1 | 30 → 26 | 57 → 20 |
| Dark 2× | 6 → 1 | 6 → 1 | 28 → 26 | 52 → 19 |

The after interior maximum was 2 and the seam maximum was 1. The hole, exterior and disabled interior matched in all four profiles. The remaining rim error includes renderer-specific coverage and outline compositing at subpixel positions. The rounded outer clip improves the outer rim. The inner rim still has a small p95 increase in the 1× profiles.

Each native batch timed 30 synchronous snapshots after five warmup snapshots on an Intel Core i7-13700KF. The full four-wheel board was rendered and read back on each invocation. CPU load is the Windows system-wide percentage sampled immediately before and after each process. The table records observed endpoints on a shared development host.

| Profile | Median before → after | Host CPU before batch (start/end) | Host CPU after batch (start/end) |
| --- | ---: | ---: | ---: |
| Light 1× | 97.7 → 27.7 ms | 29% / 21% | 35% / 35% |
| Dark 1× | 100.6 → 30.7 ms | 21% / 31% | 31% / 33% |
| Light 2× | 365.2 → 107.2 ms | 36% / 33% | 44% / 23% |
| Dark 2× | 361.6 → 108.0 ms | 28% / 17% | 24% / 20% |

Snapshot timing measures offscreen rendering plus readback across the fixture board. Physical presentation timing, macOS, native Linux and alternate native renderers require separate measurements.

## Packaged Windows consumer

The fixture built and ran on Windows from the audited 163-member crate at source revision `4343ebeea540640046bc6de09c19731b96ff0653`, archive SHA-256 `94d704c6e6223ce1a6a611d1e97f20a39c3d52ca7a9d8f4a358ded7ad03127a9`. All four packaged profiles passed the ring, seam, rim, backdrop and hue stability assertions. The ordinary external color consumer also passed its existing Chromium comparison and both seam-side pointer checks through targeted Slint window events.

## Reproduce

From the wheel worktree on Windows, set process TEMP, TMP and the Cargo target to the development drive. Keep snapshots and the retained archive under the main checkout's ignored directory.

```powershell
$evidence = 'E:/Dev/chrovelleaf/.project-local/colorwheel-continuous-ramp'
$pinned = 'E:/Dev/chrovelleaf/reference'
New-Item -ItemType Directory -Force -Path "$evidence/temp" | Out-Null
$env:TEMP = "$evidence/temp"
$env:TMP = $env:TEMP
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
node reference/colorwheel-ramp.mjs capture $pinned "$evidence/browser"
cargo build --locked --manifest-path examples/colors-consumer/Cargo.toml
& tools/capture-colorwheel-ramp.ps1 -Executable "$env:CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer.exe" -Output "$evidence/native"
node reference/colorwheel-ramp.mjs compare $pinned "$evidence/browser" "$evidence/native" --verify

node tools/check-consumer-package.mjs --audit --save-archive "$evidence/archive"
node tools/check-consumer-package.mjs --fixture colors-consumer --archive "$evidence/archive/chrovelleaf-0.1.0.crate" --run -- --wheel-ramp-matrix "$evidence/packaged-windows"
node reference/colorwheel-ramp.mjs compare $pinned "$evidence/browser" "$evidence/packaged-windows" --verify
```

For the baseline, build the same fixture with `ui/controls/color-tracks.slint` from `e33ae40`, then restore the current file after capture. This is the only runtime source file that differs. Omit `--verify` when generating the baseline report. The existing `--capture` example mode exercises ColorWheel keys, fractional wrapping, pointer hits and live events. The two seam-side pointer checks retain the selected color space and complementary channels and cover 360° above the right ray and 0° below it.

For Fedora, extract the retained crate next to a copy of the external consumer and set the consumer's Chrovelleaf build dependency path to the extracted crate. Compile the Wayland and X11 feature sets separately using `tools/with-linux.ps1 -BuildOnly`. Invoke the toolchain through `"$HOME/.cargo/bin/cargo" +1.96.0` in the non-login shell. Retain each resulting executable under a distinct name in the Linux target directory. After compilation, use `tools/with-linux.ps1 -Desktop` to invoke `tools/capture-colorwheel-ramp-wslg.sh` with the protocol, executable and a new output directory under `.project-local`. The script saves the transport receipt and verifies the software frame, then captures the same matrix in winit windows. Run the same comparator against each output directory.
