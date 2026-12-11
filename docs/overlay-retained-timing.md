# Retained Popover exit timing on WSLg

## Test contract

The pinned Spectrum 2 Popover fades opacity and translates over 200 ms. The retained-paint comparison keeps a red marker visible as the panel fades after close. Chrovelleaf's stock Popover captures its live children for paint-only exit before the input dispatch returns. It renders twice with different backplates to recover alpha, then starts the exit clock on the next animation tick. Use the packaged `overlay-exit-paint` feature and the public `exit_paint_sampler` adapter. [Pinned S2 Popover styles](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [Overlay motion contract](overlays-contract.md#motion-and-comparison)

Stage the existing downstream Overlay example against the audited `c52c5c3` stock crate, whose runtime files match main `3ee2c6c8`. Run separate optimized winit/software builds on Fedora 44 projected Wayland and XWayland at scale 1 and 2. Use the 640 × 440 logical window, bottom Popover, opaque red 120 × 36 marker, white background, and ordinary motion preference. Warm two complete cycles and measure nine cycles in each window. Dispatch the Escape press and release directly into the owning Slint window after showing the settled Popover. Keep the native projected clients serialized with the project desktop guard.

Time the black and white sampler callbacks individually, including renderer capture and crop or alpha recovery. Time the enclosing Escape dispatch separately. After dispatch, let the window event loop run between software snapshots. Record each capture's start and completion on the same monotonic clock, and read the settled marker's physical center from its RGBA buffer. Require ordered samples of the intact red marker, an intermediate red-dominant color as green rises above its baseline, and the settled white background. Derive the first RGBA change, the first increase in green, and the first sample where green exceeds 10. Report snapshot overhead and the sampling interval separately from those endpoints. The project smoke receipt must prove projected connection, an actual window frame from the software renderer, and successful client exit. The receipt and the separately sampled renderer buffers describe different events. Physical presentation and global input latency require separate measurement.

The reusable verifier must reject missing or duplicated trials and samples, wrong scale, invalid timestamps, mismatched binary or protocol receipts, and an endpoint that skipped the intermediate paint. Preserve the original client logs and exercise altered versions of an actual passing receipt. The previous Windows desktop-pixel and Chromium computed-style probes use different endpoints. [Previous exit timing](overlays.md#release-exit-latency)

## Reproduce

Set `archive` to the audited stock crate, `stage` to a fresh local staging directory, and `evidence` to a fresh directory under the main checkout's ignored `.project-local`. Run the build commands through `tools/with-linux.ps1 -Command` from Windows. Use the ordinary project queue and the `linux-smoke` Cargo cache.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
export RUSTUP_TOOLCHAIN=1.96.0 CARGO_NET_OFFLINE=true
node tools/overlay-retained-timing/stage.mjs "$archive" "$stage"
for protocol in wayland x11; do
    cargo build --release --locked --offline -j2 --manifest-path "$stage/fixture/Cargo.toml" \
        --no-default-features --features "$protocol,overlay-exit-paint" --example overlays
    cp "$CARGO_TARGET_DIR/release/examples/overlays" "$stage/app-$protocol"
done
```

Run the complete projected sequence through `tools/with-linux.ps1 -Desktop -Command`. The launcher acquires the project desktop mutex. Replaying the saved logs and checking the negative controls can also run without the desktop.

```bash
mkdir "$evidence"
for scale in 1 2; do
    for protocol in wayland x11; do
        args=()
        [[ "$protocol" != wayland ]] || args+=(--frameless)
        SLINT_SCALE_FACTOR="$scale" python3 -B tools/linux/smoke.py --require-exit \
            --require-live-frame --timeout 55 --logs "$evidence/$protocol-$scale" "$protocol" \
            -- "$stage/app-$protocol" "${args[@]}" --measure-retained-exit
    done
done
python3 -B tools/overlay-retained-timing/compare.py "$evidence" "$stage/archive.json" \
    "$stage/app-wayland" "$stage/app-x11" --negatives
```

Keep each connection trace, client log and JSON smoke receipt. The verifier enforces all 11 cycles and 24 post-dispatch samples per cycle, plus the settled red baseline and two successful sampler passes. It checks crop sizes, the physical center at both scales, strictly ordered capture and dispatch intervals, intermediate RGBA, and the settled white background. It verifies the renderer, protocol, successful exit and executable SHA-256 from the smoke receipt. The summary excludes the two warm-ups.

## Observed on 2026-12-11

Both Fedora 44 WSLg clients used Rust 1.96.0 and Slint 1.19.1 with the optimized software renderer. The Wayland client used a frameless window, configured an xdg toplevel and received a compositor frame callback for a committed shared-memory buffer. XWayland reported the client-owned window as viewable. All four clients exited 0. The 1× and 2× buffers measured 640 × 440 and 1280 × 880. Each cell used one client process with nine measured Escape dispatches and 216 software snapshots after dispatch.

The tested archive was `c52c5c3a5c50141bf36406858723a83bb2480fae`, SHA-256 `0cff8b37dde89687a81f0d2a468b127df1723e29ccddfe5742305046206ae68d`. The native probe was built at `7a835263d1f200adf7d25338f45d876de64c722a`. It measured the archived runtime through the public sampler.

All values are milliseconds, shown as median (observed minimum–maximum). Sampler work runs inside Escape dispatch. It includes both software captures and the adapter's crop and alpha recovery. Snapshot time refers to one observer call after dispatch.

| Projected path | Escape dispatch | Two sampler calls | Observer snapshot | Interval between observer samples |
| --- | ---: | ---: | ---: | ---: |
| Wayland 1× | 4.47 (4.38–5.19) | 4.35 (4.27–4.88) | 2.70 (2.06–3.11) | 13.54 (12.68–31.43) |
| Wayland 2× | 16.45 (15.93–19.20) | 16.27 (15.73–18.96) | 8.82 (8.15–13.98) | 19.98 (19.14–30.78) |
| XWayland 1× | 4.45 (4.22–8.23) | 4.26 (4.10–7.76) | 2.68 (2.06–5.43) | 13.39 (12.53–20.43) |
| XWayland 2× | 17.32 (16.52–18.28) | 17.12 (16.34–18.09) | 8.29 (7.72–13.38) | 19.28 (18.46–24.38) |

The black and white pass medians were 2.22 and 2.17 ms on Wayland 1×, 8.59 and 7.62 ms on Wayland 2×, 2.17 and 2.12 ms on XWayland 1×, and 8.79 and 8.50 ms on XWayland 2×. Median Escape time outside the two sampler calls fell between 0.13 and 0.20 ms in these trials. The combined time is computed per trial before taking the median.

Measure the pixel endpoints from the start of directed Escape dispatch to the completion of the first qualifying snapshot. The earliest RGBA changes included red 255 → 254 while green stayed at zero. All 36 measured trials showed an intermediate red-dominant color before the marker disappeared.

| Projected path | First RGBA change | First green rise | First green above 10 |
| --- | ---: | ---: | ---: |
| Wayland 1× | 20.56 (20.25–24.02) | 34.09 (21.01–34.61) | 61.38 (47.98–69.45) |
| Wayland 2× | 47.75 (46.85–56.29) | 69.58 (56.29–72.81) | 91.74 (90.77–104.33) |
| XWayland 1× | 21.44 (20.88–27.00) | 21.44 (20.88–47.43) | 48.72 (47.82–62.95) |
| XWayland 2× | 47.62 (46.64–49.54) | 69.04 (67.37–71.28) | 90.46 (88.30–94.43) |

The 2× release workload spends about 16–17 ms in the synchronous adapter before Escape returns, with a separate 8–9 ms median cost for one software snapshot. The observations use a 10 ms timer between captures. They include renderer instrumentation, event-loop scheduling and possible concurrent work on the shared host. The smoke harness confirms the window renders on its intended projection. It does not time compositor submission or display scanout of the sampled marker. The historical Windows observer sampled a desktop pixel and the Chromium probe sampled computed opacity. Those endpoints cannot isolate platform or renderer latency. Decorated projected Wayland, other renderers, native Linux and macOS were outside this measurement.

The saved passing logs also serve as input to negative controls for missing frames, duplicate trials, incorrect scale, backdated samples, missing intermediate paint, the wrong protocol or executable, failed exit, a debug profile, missing live frame evidence and missing connection evidence.
