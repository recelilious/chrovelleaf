# Live Switch press verification

Switch has two motion inputs. A checked-value change translates and scales the thumb, while a pointer press appends a second perspective and Z translation to the current transform. The checked-only fixture can seek the first animation. This fixture exercises a live pointer press, drag exit, re-entry, and release outside. It also exercises release inside and enabling native reduced motion while a press is already moving.

The paired fixture uses the pinned S2 Switch in both directions and both checked states. For the M fine-pointer control, `src/Switch.tsx` defines a 26 × 16 track, a 2 px border, and 8/10 px resting thumb diameters. `src/pressScale.ts` appends a perspective of at least 24 px and a −2 px Z translation. `style/spectrum-theme.ts` supplies a 150 ms transition, no delay and cubic-bezier(0.45, 0, 0.4, 1). Compare shortened reversals on pointer exit and re-entry and check the settled geometry after interruption. [Pinned Switch](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [Pinned press transform](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/pressScale.ts) · [CSS reversal rules](https://www.w3.org/TR/css-transitions-1/#reversing)

The shared input schedule has sixteen cases. It crosses LTR/RTL and initially on/off with four interaction sequences. The 50 ms and 100 ms press sequences interrupt the press with a drag exit, re-enter while the pointer is still down, hold to the pressed endpoint and exit again for 190 ms before releasing outside. The reduced-motion sequence changes the preference during the press. The release-inside sequence must toggle once. The other three sequences must preserve the checked value.

## Run on Windows

Use the existing [desktop lock](desktop-tests.md) and run from the assigned checkout. Set `$main` to the main checkout and `$trace` to a new directory under its ignored `.project-local`. Set `CARGO_TARGET_DIR`, `TMP` and `TEMP` to the local build and temporary directories on the project drive. Keep the viewport and crop data in the ignored trace directory.

```powershell
node tools/quota/quota.mjs gate $main
npm --prefix reference ci --ignore-scripts
Push-Location reference
npm exec -- playwright install chromium
Pop-Location

$stage = Join-Path $trace 'staged'
New-Item -ItemType Directory -Force $stage | Out-Null
cargo package --locked --no-verify --target-dir (Join-Path $stage 'package-target')
tar -xf (Join-Path $stage 'package-target/package/chrovelleaf-0.1.0.crate') -C $stage
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "selection", process.argv[1], "chrovelleaf-0.1.0");' $stage
cargo build --locked --manifest-path (Join-Path $stage 'fixture/Cargo.toml')
cargo build --locked --manifest-path tools/performance/Cargo.toml

$consumer = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-selection-example.exe'
$observer = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-performance.exe'
$output = Join-Path $trace 'observed'
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'reference/selection-live.mjs', $output, $consumer, $observer
)
node reference/selection-live-comparison.mjs $output --verify
```

The packaged fixture runs in a displayed winit window with Slint's software renderer. It injects window-targeted `WindowEvent` input and logs actual elapsed dispatch times, checked values and activation counts. The capture tool places the fixture at a fixed point within the monitor's work area and checks crop visibility before signaling the fixture to start. It uses DXGI Desktop Duplication to read a 64 × 52 client crop. Each desktop image has a QPC timestamp from `LastPresentTime`. The reference runs headed Chromium with Playwright pointer events and saves viewport images with CDP screencast timestamps. The fixture draws a phase marker beside the Switch so both streams can be indexed by input step. The report records the display mode, DPI, discarded desktop image counts, image-time intervals and the thumb center and apparent diameter for each changed crop. It estimates the visible diameter from the center rows. Apparent endpoints reflect the two rasterizers' fractional coverage and integer-pixel rounding. Timestamp deltas start at the first observed image in that phase. They measure sampling in distinct capture pipelines with asynchronous markers, and provide no physical input latency or panel scanout data.

To reproduce the fractional reference independently, omit both executables from `selection-live.mjs`. Its headless browser seeks the real transform transition at 50 and 100 ms. Compare the resulting `press-oracle.tsv` with the tracked baseline, then run the native clock test. The test checks the outgoing and re-entry transforms at their handoffs, midpoints and held endpoints and checks both mid-press and mid-release reduced-motion snaps. [Chromium timeline baseline](../reference/selection-press.tsv)

```powershell
node reference/selection-live.mjs (Join-Path $trace 'oracle')
cargo test --locked --manifest-path examples/selection/Cargo.toml
```

## Observed on Windows

The December 3 run used Windows 11 x64 build 26200, Chromium 141.0.7390.37, Slint 1.19.1 with winit and the software renderer, an M Switch in light mode, a fine pointer, and scale 1. The DXGI output reported 2560 × 1440 at 164.999 Hz and the client reported 96 DPI. All 16 paired cases passed with the fixed crate extracted into an external consumer. The earlier crate failed the live regression. Its thumb stayed at the pressed width during all eight 190 ms drag exits, then began returning on release.

| Initially checked | Chromium apparent rest → held → after final exit, px | Packaged Slint apparent rest → held → after final exit, px | First final-exit frame to settled apparent width, Chromium / Slint |
| --- | --- | --- | --- |
| Off | 7.90 → 6.37–6.39 → 7.89 | 8.00 → 5.86 → 7.87 | 103–110 ms / 48–55 ms |
| On | 9.80 → 8.38 → 9.80 | 10.00 → 7.86 → 10.00 | 90–91 ms / 43–49 ms |

The thumb center drifted by less than 0.25 px during a held press or canceled gesture. Release inside moved it approximately 10 px, mirrored in RTL, and toggled once. The first reduced-motion frame already showed the fully pressed native width. Chromium continued to animate after the reduced-motion preference changed, with apparent widths about 6.85 px and 8.89 px on the first frame and 6.41 px and 8.41 px by the end of that phase.

The fixed run captured 1,251 DXGI desktop images and 825 changed native crops. It skipped one image at window movement or occlusion and 182 pointer-only notifications. DXGI reported three extra accumulated desktop images. The Chromium stream produced 767 changed crops. For intervals under 25 ms, the median was 6.06 ms across DXGI desktop images, 6.14 ms across changed native crops and 11.76 ms across changed Chromium crops. The 100 ms first exit visibly widened the thumb in both streams before re-entry. After the shorter press, the native raster did not resolve the fractional width change around the first exit.

The fixed-position capture also passed all 16 cases against a clean archive from revision `6ba23bb`. It recorded 1,227 DXGI desktop images, 812 changed native crops and 768 changed Chromium crops. The visibility check discarded zero desktop images in this repeat.

The seeked 150 ms release from a fully held press measured 7.4293 px off and 9.5728 px on at 75 ms, then 8 px and 10 px at 150 ms. The native clock test agrees within 0.065 logical px. For the earlier interruptions it also matches the shortened 40.934 ms and 128.572 ms reversals and the 134.187 ms and 100.331 ms re-entry spans at the corresponding sample points. The early painted endpoint in the Windows stream reflects the coarse steps in its software raster. The displayed profiles and crop intervals above apply to this capture setup.

| Other display paths | Live press evidence |
| --- | --- |
| WSLg Wayland | Deferred while the Fedora distribution is being moved. The consumer can replay the same directed schedule when a compositor capture is available. |
| WSLg XWayland | Deferred separately under the same condition. |
| Native Linux, macOS, high DPI, coarse touch and dark or forced colors | Untested in this live run. |
