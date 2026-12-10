# Pending Button and ActionButton arcs

The pending controls wrap the small ProgressCircle at a control-specific diameter. The locked S2 1.8.2 source in Button.tsx and ActionButton.tsx mounts the SVG as soon as pending begins. The shared timeout reveals it after 1,000 ms. ProgressCircle.tsx uses a one-second clockwise rotation and dash cycle that continues while the SVG is hidden. The native renderer keeps the pending entry time through reveal and resets it on the next pending interval. Explicit native reduced motion displays the stationary starting quarter arc. Removing the preference exposes the current phase of the same pending interval. Chromium continues the animations under its reduced-motion media preference. [Pinned S2 source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src)

| Control | Sizes | Fine diameter, CSS px | Coarse diameter, CSS px |
| --- | --- | --- | --- |
| Button | S, M, L, XL | 14, 18, 20, 24 | 17.5, 22.5, 25, 30 |
| ActionButton | XS, S, M, L, XL | 14, 16, 18, 20, 22 | 16, 18, 22, 24, 26 |

Chromium computed a fixed 2 px foreground stroke for every control in both densities at a 16 px root text size. The radius is half the computed diameter minus 1 px. Normal and static palettes use the same 2 px track geometry. In forced colors, a full 2 px ButtonText ring backs the 1 px Background track. The foreground remains 2 px ButtonText. Slint uses Canvas for that track role and keeps all three passes on the same centerline. This also applies to the pending ActionButton ring. Other ActionButton paint comes from its existing control styles.

An unavailable Canvas or ButtonText has zero alpha in the native theme. When either role is unavailable, the pending indicator uses the ordinary light, dark or static pair, including its 2 px track. Button uses its effective per-control colors and falls back on the pending face and focus ring as well. A complete explicit Button palette still takes precedence. Restoring both roles restores forced paint at the current phase.

The shared renderer uses ordinary software rectangles for the track, outline and round arc samples. It spaces arc samples by at most 0.7 logical px along the circle. The default consumer requests only Slint's software renderer and system fonts. An empty public TableView keeps its 32 px loading indicator with a 3 px stroke at fine density. The table's coarse settings scale those values to 40 and 3.75 px. The standalone indicator family and its fixtures use their own drawing path.

## Reproduce

Use a source checkout with the locked reference dependencies installed via `npm ci --prefix reference`. Store the receipts, frame buffers and extracted consumer executable under the main checkout's ignored directory. The fixture reads the computed SVG styles from the locked package. Chromium emulates forced colors inside its context. The native fixture supplies palettes through the application's theme snapshot. Use a fresh output directory for each run.

```powershell
$project = 'E:/Dev/chrovelleaf'
$worktree = (Get-Location).Path
$arc = "$project/.project-local/button-pending-arc"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
node reference/pending-arc.mjs "$arc/browser"
cargo package --locked --no-verify --target-dir "$arc/package"
$archive = "$arc/package/package/chrovelleaf-0.1.0.crate"
node tools/check-consumer-package.mjs --archive $archive --run --example button-pending-arc -- --retain-executable "$arc/arc-windows.exe"
$env:SLINT_SCALE_FACTOR = '2'
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_DEBUG_PERFORMANCE = 'refresh_lazy,console'
foreach ($density in 'fine','coarse') {
    & "$project/tools/with-desktop.ps1" -Program "$arc/arc-windows.exe" -ArgumentList @("$arc/windows/$density", $density)
}
node reference/compare-pending-arc.mjs "$arc/browser" "$arc/windows"
```

Build the Fedora consumers through the separate build queue. Slint 1.19.1 selects X11 on WSL when both winit protocols are enabled. Use the Wayland-only build for the Wayland receipt. The runtime helper verifies the socket connection, renderer, mapped or configured window and exit status for each density. Run the window checks under the Fedora desktop queue. [Slint winit backend selection](https://github.com/slint-ui/slint/blob/v1.19.1/internal/backends/winit/lib.rs#L511-L528)

```powershell
$arcBuild = @'
set -e
arc=/mnt/e/Dev/chrovelleaf/.project-local/button-pending-arc
node tools/check-consumer-package.mjs --archive "$arc/package/package/chrovelleaf-0.1.0.crate" \
    --no-default-features --features x11 --run --example button-pending-arc -- --retain-executable "$arc/arc-x11"
node tools/check-consumer-package.mjs --archive "$arc/package/package/chrovelleaf-0.1.0.crate" \
    --no-default-features --features wayland --run --example button-pending-arc -- --retain-executable "$arc/arc-wayland"
'@
& "$project/tools/with-linux.ps1" -Worktree $worktree -BuildOnly -Command $arcBuild

$arcRun = @'
set -e
arc=/mnt/e/Dev/chrovelleaf/.project-local/button-pending-arc
export SLINT_SCALE_FACTOR=2
export DISPLAY=:0
for protocol in wayland x11; do (
    if [ "$protocol" = wayland ]; then
        export WAYLAND_DISPLAY=wayland-0
        export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
        if ! test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"; then
            runtime=$(mktemp -d /tmp/chrovelleaf-wayland.XXXXXXXX)
            export XDG_RUNTIME_DIR="$runtime"
            trap 'rm -rf -- "$runtime"' EXIT
            ln -s /mnt/wslg/runtime-dir/wayland-0 "$XDG_RUNTIME_DIR/wayland-0"
        fi
    fi
    for density in fine coarse; do
        python3 -B tools/linux/smoke.py --timeout 60 --require-exit \
            --logs "$arc/$protocol/$density/protocol" "$protocol" -- \
            "$arc/arc-$protocol" "$arc/$protocol/$density" "$density"
    done
); done
'@
& "$project/tools/with-linux.ps1" -Worktree $worktree -Desktop -Command $arcRun
foreach ($protocol in 'wayland','x11') {
    node reference/compare-pending-arc.mjs "$arc/browser" "$arc/$protocol"
}
```

The browser outputs computed SVG boxes, radii, stroke colors and widths, CSS transforms, dash offsets and device-scale-2 screenshots. Its virtual JavaScript clock checks 999 and 1,000 ms. The Web Animations API selects exact CSS phases independently of screenshot scheduling. The native window records wall time from the pending input and records Slint's animation time at the software snapshot. The native phase assertion compares the measured first and last arc sample positions against the Chromium easing at the corresponding animation time. Both fixtures cover running palette updates, an explicit stationary interval, restoration, cancellation and restart. Arc and gap pixel probes sample the live curves. Stationary pixel comparisons sample the quarter arc and track, check both narrow sides of the forced-color outline, and record exact mask overlap and the share of either mask within one logical pixel of the other.

The incomplete-palette cases are native host inputs. The fixture sets forced mode with neither role, only ButtonText and only Canvas, switches to dark, applies an explicit Button override and supplies a complete palette during the running cycle. It compares missing-role paint against ordinary Chromium light, dark and static paint. Each comparison checks the arc and gap pixels, track diameter, the empty caption area, focus and the measured pending phase. The complete-palette checks use distinct host colors to demonstrate which palette wins.

Input is directed to the verification window. The fixture checks both Button families' names, disabled accessibility actions during pending, focus and keyboard activation. The Rust tests use a mock clock to check the last hidden millisecond and the first visible millisecond when pending restarts after cancellation. Windows NVDA verification reuses the separate pending-reader fixture. It measures provider events and speech submission to eSpeak. [Pending-reader method](button-pending-reader.md)

## Recorded results

Chromium 141.0.7390.37 ran the reference in English at device scale 2 in sRGB. It reproduced the reveal on the virtual clock at 1,000 ms, preserved focus, rejected Enter while pending, and accepted it after completion. The 378 computed motion samples cover the rotation and dash at seven phases across the two densities. The Windows 11 25H2 build 26200.8655 consumer used Slint 1.19.1 and the winit software renderer at scale 2. The tested archive SHA-256 was `ef0a51b53bd11cc8c7cc2ea3e50cb50f8c73005f7f00112c7daad18a98ebbe5e`.

Windows, WSLg Wayland and WSLg XWayland each passed 216 stationary geometry checks and 594 moving arc and gap pixel pairs. All three verified the 32 × 3 px and 40 × 3.75 px TableView loading profiles, alongside the 2 px Button and ActionButton strokes. WSLg 1.0.73 ran Fedora Linux 44 on kernel 6.6.114.1-microsoft-standard-WSL2. Wayland connected to the projected socket and committed a `wl_shm` buffer on its configured toplevel. XWayland connected to its projected `X0` socket and exposed a mapped window owned by the fixture process. Each client reported the winit software renderer and exited successfully. The virtual clock and mock clock independently verify the 1,000 ms reveal boundary. The running rotation error stayed below 0.001°. The arc and gap kept their phase across the palette transitions, including a synthetic ButtonText and Canvas pair.

| Native software window | Last hidden snapshot, fine / coarse | First visible snapshot, fine / coarse | Restart snapshot, fine / coarse |
| --- | ---: | ---: | ---: |
| Windows | 966 / 966 ms | 1,125 / 1,147 ms | 1,059 / 1,048 ms |
| WSLg Wayland | 966 / 966 ms | 1,119 / 1,132 ms | 1,047 / 1,062 ms |
| WSLg XWayland | 966 / 966 ms | 1,161 / 1,126 ms | 1,046 / 1,056 ms |

These elapsed times describe the sampled frames under the matrix workload. The first visible snapshot brackets the reveal with the last hidden snapshot. The restart column measures from the new pending entry.

The Windows NVDA 2026.3.2 replay observed all eight named UIA pending edges in 2–8 ms. It submitted seven pending names to eSpeak in 14–63 ms, and its same-name filter suppressed the completion of the 403 ms cancellation. Neither subsequent focused-name edit produced a live-region event. Audible output stays outside this measurement.

Across the three native backends, the stationary center samples matched the regular and forced roles. Static arc samples differed by up to 11 channel values out of 255, including opacity where rounded samples overlap. The unshifted binary arc masks shared at least 53.2% of their union. At least 97.9% of either mask lay within one logical pixel of the other. The snapshots measure the software render buffer. Physical frame presentation, real operating-system high contrast, macOS, native Linux and audible output remain unmeasured.

### Incomplete forced-color palettes

The Windows regression fixture reproduced the defect from the original archive above. At fine density the regular Button S and ActionButton XS paint probes matched their own backdrop when both roles were unavailable. With only Canvas, the arc and gap both sampled Canvas (30/115/172). With only ButtonText, both sampled ButtonText within one RGB channel value. The caption area was already empty, and both controls still reported a named progress node.

The replacement archive came from commit `91f3b88f83b59502dae7d9d831def9745e625308`. SHA-256 `ed932e04a1e68610c5a7d4f3bed27d2f8497b2f9f913eeff1530f84bf00e2367`. The comparator requires each named frame and every control sample. On Windows, erasing one arc in each missing-role capture failed the paint check. Adding a single contrasting caption-area pixel, moving the restored animation clock by 270 ms, and removing the caller-palette receipt also failed verification.

Windows, WSLg Wayland and WSLg XWayland each passed 216 stationary geometry checks, 594 running arc and gap checks, and 378 additional palette samples. The 270 fallback samples per backend had a minimum arc-to-gap RGB channel difference of 153 out of 255. Across all palette samples, the largest paint error was 11 and every caption region was uniform. Both controls retained their names, focus and activation rules. The probe matched the running phase before and after palette restoration. TableView kept both loading profiles.

Wayland reached the actual projected socket through a temporary per-process runtime directory. Its receipts show a configured toplevel committing a shared-memory buffer at each density. The first XWayland run connected to the projected socket, rendered software frames and exited zero before the observer confirmed its mapped window. Both fresh XWayland window runs recorded the fixture PID and a viewable window. All four Linux protocol receipts recorded a successful fixture exit.

A separate native NVDA 2026.3.2 replay of the replacement archive observed all eight named UIA live-region events in 4–7 ms. NVDA submitted seven pending names to eSpeak in 17–40 ms, with completions at 32, 17 and 20 ms. It suppressed the duplicate name on the 402 ms cancellation. Both later focused-name edits produced zero live-region events. Speech submission is the measurement endpoint.
