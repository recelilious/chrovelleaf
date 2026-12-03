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

Each native batch timed 30 synchronous snapshots after five warmup snapshots on an Intel Core i7-13700KF. The full four-wheel board was rendered and read back on each invocation. The median averages the two middle samples. CPU load is the Windows system-wide percentage sampled immediately before and after each process. The table records observed endpoints on a shared development host.

| Profile | Median before → after | Host CPU before batch (start/end) | Host CPU after batch (start/end) |
| --- | ---: | ---: | ---: |
| Light 1× | 97.70 → 27.58 ms | 29% / 21% | 35% / 35% |
| Dark 1× | 100.13 → 30.57 ms | 21% / 31% | 31% / 33% |
| Light 2× | 364.88 → 106.37 ms | 36% / 33% | 44% / 23% |
| Dark 2× | 359.93 → 107.54 ms | 28% / 17% | 24% / 20% |

Snapshot timing measures offscreen rendering plus readback across the fixture board. Physical presentation timing, macOS, native Linux and alternate native renderers require separate measurements.

### Single-wheel software testing backend

An independent local probe at runtime revision `4343ebe` used the Slint 1.19.1 testing backend's software renderer on Windows. It rendered one enabled wheel with a 4 px margin on a square 1× surface. After two warmup snapshots, it measured three synchronous snapshots including readback for each diameter. Each snapshot had the expected surface dimensions. CPU load was unavailable for this probe. These medians describe the size dependence of this software snapshot path. Browser pixel comparison covered diameters up to 240 px.

| Requested diameter | Rendered diameter | Median snapshot |
| ---: | ---: | ---: |
| 160 px | 175 px | 5.14 ms |
| 192 px | 192 px | 5.88 ms |
| 240 px | 240 px | 8.22 ms |
| 512 px | 512 px | 27.51 ms |
| 1024 px | 1024 px | 95.69 ms |
| 2048 px | 2048 px | 318.28 ms |

The combined rendering and readback cost rose by 3.5× from 512 to 1024 px and 3.3× from 1024 to 2048 px in this probe.

## Packaged Windows consumer

The fixture built and ran on Windows from the audited 163-member crate at source revision `4343ebeea540640046bc6de09c19731b96ff0653`, archive SHA-256 `94d704c6e6223ce1a6a611d1e97f20a39c3d52ca7a9d8f4a358ded7ad03127a9`. All four packaged profiles passed the ring, seam, rim, backdrop and hue stability assertions. The ordinary external color consumer also passed its existing Chromium comparison and both seam-side pointer checks through targeted Slint window events.

## Packaged WSLg ramp

The same audited archive built on Fedora 44 with Rust 1.96.0, Slint 1.19.1 winit/software and WSL2 kernel 6.6.114.1-microsoft-standard-WSL2. On 2026-12-03 the frameless Wayland client connected to the WSLg socket and committed a shared-memory toplevel frame. The X11 client connected to the WSLg XWayland socket and reached `IsViewable` on the server advertising `XWAYLAND`. Both backends passed the four-profile Chromium ramp comparison. In every profile, the interior and seam p95 were 1 with maxima of 2 and 1, respectively. Each backend matched the Windows after measurements for both rim p95s, the clear hole, the exterior and the disabled interior.

## Home, End and edge presses

The 192 px wheel is centered at (350, 128) in the interaction fixture. The two exact boundaries lie at radii 72 and 96 logical px. The disabled and RTL profiles repeat the same inputs. The old native wheel at `4343ebe` left hue 123° unchanged on both Home and End. Exact inner and outer presses away from the thumb set it to 0° and 180° respectively, emitting change and end. Chromium set Home and End to 0° with just a change callback and ignored the two boundary presses.

With the correction, Windows light, dark, RTL and disabled profiles match the Chromium values, callback order and callback color channels. The enabled fixture also verifies repeated keys at 0°, End and Home after the host sets 360°, and an accepted press one logical pixel inside the track. The enabled traces preserve HSB saturation 55%, brightness 90% and alpha 0.7.

The updated 163-member archive at `cc415327bbfba408fb1996aaca34c06fec55f7c8` passed both the fresh and retained audits, with SHA-256 `78a2bd7da568ca61e58f2a9c71778bcb8f94c98b15947b052ab72937e4396aa0`. The independent Windows consumer built from it and passed the light-profile interaction comparison. On 2026-12-03, the same archive built for Fedora 44 Wayland and X11 separately. Both winit/software clients passed WSLg transport and software-frame checks, and their light, dark, RTL and disabled 1× profiles matched the Chromium endpoint and exact-boundary interaction traces.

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

$env:SLINT_SCALE_FACTOR = '1'
node reference/colors.mjs $pinned "$evidence/input-browser"
node tools/check-consumer-package.mjs --fixture colors-consumer --archive "$evidence/archive/chrovelleaf-0.1.0.crate" --run -- --capture "$evidence/input-windows" light
node reference/compare-colors.mjs "$evidence/input-browser" "$evidence/input-windows" $pinned light
```

For the baseline, build the same fixture with `ui/controls/color-tracks.slint` from `e33ae40`, then restore the current file after capture. This is the only runtime source file that differs. Omit `--verify` when generating the baseline report. The existing `--capture` example mode exercises ColorWheel keys, fractional wrapping, pointer hits and live events. The two seam-side pointer checks retain the selected color space and complementary channels and cover 360° above the right ray and 0° below it.

For Fedora, extract the retained crate next to a copy of the external consumer and set the consumer's Chrovelleaf build dependency path to the extracted crate. Compile the Wayland and X11 feature sets separately using `tools/with-linux.ps1 -BuildOnly`. Invoke the toolchain through `"$HOME/.cargo/bin/cargo" +1.96.0` in the non-login shell. Retain each resulting executable under a distinct name in the Linux target directory. After compilation, use `tools/with-linux.ps1 -Desktop` to invoke `tools/capture-colorwheel-ramp-wslg.sh` with the protocol, executable and a new output directory under `.project-local`. The script saves the transport receipt and verifies the software frame, then captures the same matrix in winit windows. Run the same comparator against each output directory.

For the Fedora input profiles, keep the same protocol and window framing within the desktop wrapper and set `SLINT_SCALE_FACTOR=1`. Capture `light`, `dark`, `rtl` and `disabled` by passing `--capture <directory> <profile>` to each built executable. Use `reference/compare-colors.mjs` with the same `input-browser` reference and each protocol's capture directory.
