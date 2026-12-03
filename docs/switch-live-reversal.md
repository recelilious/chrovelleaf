# Live Switch press verification

Switch has two motion inputs. A checked-value change translates and scales the thumb, while a pointer press appends a second perspective and Z translation to the current transform. The checked-only fixture can seek the first animation. This fixture exercises a live pointer press, drag exit, re-entry, and release outside. It also exercises release inside and enabling native reduced motion while a press is already moving.

The paired fixture uses the pinned S2 Switch in both directions and both checked states. For the M fine-pointer control, `src/Switch.tsx` defines a 26 × 16 track, a 2 px border, and 8/10 px resting thumb diameters. `src/pressScale.ts` appends a perspective of at least 24 px and a −2 px Z translation. `style/spectrum-theme.ts` supplies a 150 ms transition, no delay and cubic-bezier(0.45, 0, 0.4, 1). Compare shortened reversals on pointer exit and re-entry and check the settled geometry after interruption. [Pinned Switch](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [Pinned press transform](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/pressScale.ts) · [CSS reversal rules](https://www.w3.org/TR/css-transitions-1/#reversing)

The shared input schedule has sixteen cases. It crosses LTR/RTL and initially on/off with four interaction sequences. The 50 ms and 100 ms press sequences interrupt the press with a drag exit, re-enter while the pointer is still down, hold to the pressed endpoint and exit again for 190 ms before releasing outside. The reduced-motion sequence changes the preference during the press and holds the drag-exit marker for 70 ms before releasing. The release-inside sequence must toggle once. The other three sequences must preserve the checked value.

The comparator requires all sixteen profiles with their exact phase order and step ranges. It checks that the native replay schedule matches the shared manifest. The saved Windows run used the original 15 ms reduced-motion drag-exit interval, which remains valid for replay.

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

## Run on the projected WSLg desktop

Prepare the crate archive and stage the example as above. From Windows, use `tools/with-linux.ps1 -BuildOnly` to run the following commands in Fedora. Set `switch_stage` to the staged path as mounted in Fedora. Keep the archive and both executables beside the local traces.

```bash
for protocol in wayland x11; do
    cargo build --offline --locked -j2 --no-default-features --features "$protocol" \
        --manifest-path "$switch_stage/fixture/Cargo.toml" || exit
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-selection-example" "$switch_stage/selection-$protocol" || exit
done
```

From Windows, prepare the headed browser capture once or reuse a trace from the Windows run above. Call the paired runner for each Fedora binary in its own new directory. This runner acquires the Fedora session and Windows desktop locks through `with-linux.ps1 -Desktop`.

```powershell
$browser = Join-Path $trace 'browser'
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'reference/selection-live.mjs', $browser, '--reference-only'
)
foreach ($protocol in 'wayland', 'x11') {
    $output = Join-Path $trace "projected-$protocol"
    node reference/selection-live-wslg.mjs $protocol $browser $output (Join-Path $stage "selection-$protocol") $observer
    if ($LASTEXITCODE -ne 0) { throw "The $protocol capture failed. Inspect the local logs." }
    node reference/selection-live-comparison.mjs $output --verify
    if ($LASTEXITCODE -ne 0) { throw "The $protocol comparison failed." }
}
```

The projected clients use frameless windows to avoid the previously observed Wayland decoration-path disconnect. Both consumers still render through winit/software. The runner uses the protocol smoke harness to identify the projected socket, verify a drawable window and require exit 0. It compares the receipt's loaded executable digest with the staged binary. The DXGI observer captures the Windows-projected client, using the same crop and `LastPresentTime` endpoint as the Windows fixture. Fedora dispatch times use its own monotonic clock. The reported intervals compare frames within each capture stream. They do not synchronize the Fedora clock with the host capture clock or measure a protocol round trip. [WSLg protocol receipts](linux-wslg.md#keep-a-receipt-beside-an-interaction-trace)

## Capture endpoints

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

## Observed on projected WSLg

The December 3 runs used Fedora 44, WSLg 1.0.73, WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, Rust 1.96.0 and Slint 1.19.1 winit/software. Fedora's ext4 virtual disk was backed by the host's mechanical drive. Both consumers used the audited crate from revision `f515da9`, built separately with one protocol each. Both used the M light fine-pointer profile at scale 1. The Windows capture saw a `RAIL_WINDOW` at 96 DPI on each path.

Each route passed all 16 paired cases. The comparison verified the held and recovered apparent widths, unchanged checked values during canceled gestures, a single toggle on release inside, and both reduced-motion endpoints. The native center moved approximately 10 px on a commit, mirrored in RTL. Each route has its own projected-socket and successful-exit receipt, guest input trace, host crop sequence and comparison. The raw crops, per-frame intervals and dispatch times are retained locally.

### WSLg Wayland

The Wayland-only client connected to the WSLg Wayland socket, acknowledged a top-level configuration and committed a shared-memory buffer. It exited 0. The projected Windows client measured 320 × 120 with the crop at the guest coordinates. The first attempt also exited 0 but the host capture skipped a drag-exit marker that was visible for only 15 ms. The shared schedule now leaves that marker visible for 70 ms and still checks the first sampled exit frame.

### WSLg XWayland

The X11-only client connected to the WSLg X socket, found the XWAYLAND extension and mapped a viewable window associated with its PID. It exited 0. Windows reported a 384 × 184 client. The observed marker and thumb aligned with the 320 × 120 guest content after applying a 32 px offset on each axis. The first attempt rejected the padded size before signaling the fixture to start. The capture and guest logs from both initial attempts are retained alongside the successful runs.

Physical mouse latency, panel scanout, native Linux outside WSLg, macOS, high DPI, coarse touch, dark mode and forced colors remain untested for the live reversal fixture.
