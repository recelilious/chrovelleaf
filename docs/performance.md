# Native performance benchmark

See the [packaged ListView benchmark](performance-listview.md) for wheel scrolling, End navigation, and idle measurements with the public collection controller.
See the [packaged TableView and TreeView benchmark](performance-table-tree.md) for editing, column width, expansion, and million-row navigation measurements.
See the [packaged mixed-window benchmark](performance-mixed-window.md) for simultaneous ListView scrolling, NumberField edits and Switch activation on two Windows outputs.

The fixture builds a separate Rust application and selects Slint 1.19.1 winit with the software renderer. It imports `Divider` from `@chrovelleaf` using `chrovelleaf::library_paths()`. The workload uses the public horizontal, medium Divider with regular theme colors. The pinned Spectrum 2 1.8.2 implementation defines those defaults and the 2 px thickness. The benchmark uses system fonts for its synthetic row labels. [Pinned Divider source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Divider.tsx) · [Upstream lock](../research/upstreams.json)

## Reproduce

Run on an interactive desktop with Rust, Node, and the platform build tools installed. Keep the benchmark window visible on the target display and keep input, other rendering activity, and power settings consistent across runs. For repository validation, use the shared Cargo target directory and a fresh output directory under the main checkout's ignored `.project-local` directory.

```powershell
cargo test --release --locked --manifest-path tools/performance/Cargo.toml
node tools/performance/run.mjs <fresh-output-directory> 3
```

The runner builds once and launches a fresh process for each case. It writes one JSON file per run with raw timestamps, percentile summaries, window size and scale, and any available Windows counters. Each case warms up for two seconds. The active cases sample for eight seconds and request an update every 6 ms. The idle case samples for ten seconds. To run one case, use, for example, `cargo run --release --locked --manifest-path tools/performance/Cargo.toml -- scroll 1000000 8 6`.

| Case | Counts | Workload |
| --- | --- | --- |
| Population | 128, 1,024, 8,192 Dividers | Mount all controls in a fixed 64-column grid and toggle their dark property on every update. |
| Scroll | 10,000 and 1,000,000 logical rows | Scroll at 1,920 logical px/s from the midpoint. Reuse up to 42 visual rows for a 640 logical px viewport and 16 logical px rows. Compute labels from the row index and change the first row plus its pixel offset. |
| Idle | 1,024 Dividers | Leave the grid static for the sample window. No scheduled workload updates or display sampling. |

The scroll path is driven by elapsed time inside the fixture. It exercises clipping, relabeling and repaint with a fixed pool. It excludes pointer dispatch, gesture recognition, kinetic scrolling and list data loading. The fixture uses a 1,000 × 640 logical px client area across all cases.

## Measurement endpoints

| JSON field | Start and end |
| --- | --- |
| `winit_redraw_interval_ms` | Consecutive `RedrawRequested` dispatches in Slint's winit window-event hook, before Slint draws. Reported counts can differ from timer updates because redraw requests can coalesce. These intervals describe event delivery. |
| `windows_desktop.observed_vblank_interval_ms` | Positive differences between successive observed DWM `qpcVBlank` timestamps. The independent sampler requests a 2 ms sleep between queries. Observed intervals can span multiple refreshes when the sampler misses an update. |
| `windows_desktop.observed_composition_display_interval_ms` | Successive observed advances of DWM `cFrameDisplayed`, using `qpcFrameDisplayed` for the timestamp. Intervals can span more than one compositor frame. The API uses a null window handle on modern Windows, so these are desktop-wide observations. |
| `process_resources` | Process user plus kernel CPU delta over the sample window, expressed in CPU seconds and percent of one logical CPU. Working set and private commit are snapshots at both endpoints. Active-case CPU includes the DWM sampler. |

The summaries use nearest-rank percentiles, and empty distributions return null percentiles. [DwmGetCompositionTimingInfo](https://learn.microsoft.com/en-us/windows/win32/api/dwmapi/nf-dwmapi-dwmgetcompositiontiminginfo) · [DWM_TIMING_INFO](https://learn.microsoft.com/en-us/windows/win32/api/dwmapi/ns-dwmapi-dwm_timing_info) · [GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes) · [PROCESS_MEMORY_COUNTERS_EX](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-process_memory_counters_ex)

Windows software rendering uses softbuffer's GDI path. To attempt separate per-process display attribution on an ETW-capable host, run [PresentMon Console](https://github.com/GameTechDev/PresentMon/blob/v2.6.0/README-ConsoleApplication.md) alongside an active case. Start it first and run the active case during its capture window. Use a separate run to avoid mixing ETW overhead into the baseline.

```powershell
PresentMon-2.6.0-x64.exe --process_name chrovelleaf-performance.exe --no_track_input --no_console_stats --session_name ChrovelleafPerformance --timed 30 --terminate_after_timed --output_file <project-local-csv>
```

Check that the trace has rows for the benchmark with valid display timing before reporting per-process results. DWM timing describes the desktop compositor. Photon latency requires an optical endpoint, and input-to-display latency additionally requires a defined input event and matched output.

## Windows input and desktop image probe

Run the optional probe on an interactive Windows desktop. It opens a 600 × 300 logical px window above ordinary windows so its color marker stays visible. Keep the window on one unrotated display, and keep the marker clear of the pointer and other topmost windows. From this checkout, use the desktop lock for the entire sequence.

```powershell
cargo build --release --locked --manifest-path tools/performance/Cargo.toml --target-dir <cargo-target-dir>
$probe = '<cargo-target-dir>/release/chrovelleaf-performance.exe'
& ./tools/with-desktop.ps1 -Program $probe -ArgumentList @('input', '180', '6') |
    Set-Content <fresh-input-report.json>
```

The first argument after `input` is the number of key presses and the second is the requested spacing in milliseconds. Omit them to run 180 presses at 8 ms spacing. The fixture posts alternating F9 and F8 key-down and key-up messages directly to the benchmark's HWND. The winit key handler updates the marker with a unique sequence color and changes the imported Divider's theme property. The sequence measures a synthetic native message in the app's queue and excludes hardware input and drivers. [Win32 PostMessageW](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-postmessagew)

The DXGI capture device duplicates the display containing the window. It transfers one marker pixel into CPU memory, and only while the application owns that screen point. The report stores decoded markers, timestamps and counters. Desktop images and pixel values are never written to disk. The sampler ignores pointer-only updates and starts matching after observing the initial marker. Posted and handled keys must agree in count and order. A desktop image must contain that sequence's marker and carry a timestamp at or after the corresponding model update. [Desktop Duplication API](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api) · [DXGI_OUTDUPL_FRAME_INFO](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/ns-dxgi1_2-dxgi_outdupl_frame_info)

| JSON field | Start and end on the same QPC clock |
| --- | --- |
| `post_to_winit_ms` | Just before posting the key-down message to its arrival at the winit event hook. |
| `winit_to_model_update_ms` | Entry to the accepted key event handler to both Slint property setters returning. |
| `dxgi_desktop_duplication.post_to_desktop_image_ms` | Just before posting key-down to the first observed desktop image carrying the same sequence, using DXGI's `LastPresentTime`. |
| `dxgi_desktop_duplication.model_update_to_desktop_image_ms` | Slint property setters returning to that same desktop image timestamp. |
| `dxgi_desktop_duplication.observed_marker_interval_ms` | Successive matched marked desktop images. Intervals can span unobserved sequence IDs. |
| `dxgi_desktop_duplication.adjacent_marker_interval_ms` | Successive matched marked desktop images restricted to consecutive sequence IDs. |

Unobserved markers can result from repaint coalescing, DWM updating the desktop after a newer marker was submitted, or the duplication sampler missing an update. `AccumulatedFrames` exposes only the accumulation reported by DXGI. Latency percentiles describe the matched markers, which can favor frames the sampler observed promptly. Desktop image timestamps are separate from panel scanout and optical latency. If Duplication is unavailable, the input probe still reports the winit dispatch and model-update measurements.

## Windows baseline

Measured on December 2, 2026 on the Windows 11 Pro development desktop (build 26200, x86_64 MSVC, Rust 1.96.0). The host had a Core i7-13700KF and GeForce RTX 4070 Ti SUPER. Winit reported a 165 Hz monitor and a 1.0 scale factor. All benchmark windows had a 1,000 × 640 physical px client area. Three runs per workload used the default suite durations and tick interval. The desktop was shared with ordinary development activity. Raw reports were retained under the main checkout's ignored `.project-local/performance` directory.

The library entry point and four other Slint files in the measurement snapshot matched the Git blobs in the integrated Divider revision. [Divider integration](https://github.com/recelilious/chrovelleaf/pull/49)

Each row reports the median of three per-run statistics. Active CPU includes the desktop sampler.

| Workload | Mounted Dividers | Updates | Redraw p50 (ms) | Redraw p95 (ms) | Redraw p99 (ms) | CPU (% of one logical CPU) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Population 128 | 128 | 1,266 | 6.28 | 6.70 | 7.02 | 6.05 |
| Population 1,024 | 1,024 | 1,271 | 6.26 | 6.71 | 7.04 | 25.78 |
| Population 8,192 | 8,192 | 868 | 8.65 | 13.02 | 16.26 | 99.38 |
| Scroll 10,000 rows | 42 | 1,264 | 6.26 | 6.81 | 7.54 | 19.73 |
| Scroll 1,000,000 rows | 42 | 1,255 | 6.28 | 6.86 | 8.52 | 22.26 |

All three 1,024-Divider idle runs measured 0 CPU seconds at the reported process-timer resolution and received zero redraw requests over approximately ten seconds each. Working set ranged from 21.80 to 21.90 MiB and private commit from 6.55 to 6.65 MiB. Each process held the same memory values at both measurement endpoints.

Across the 15 active runs, DWM returned 1,312–1,320 observed VBlank intervals per run, with p50 between 6.0602 and 6.0603 ms. The longest observed gap was 18.18 ms, which can include missed polls. The sampled DWM compositor-frame fields were zero. PresentMon 2.6.0 exited with access denied when opening the ETW trace session under the development account. The separate DXGI probe obtained application-attributed desktop image timing through a visible marker.

## Windows input probe results

The input probe used the same monitor and the integrated Divider. The fixture handled all 180 posted key events in all six release runs. Times in the table are medians of three per-run statistics for each spacing.

| Requested key spacing | Matched / sent across three runs | Post to winit p50 (ms) | Winit to model p50 (ms) | Post to desktop image p50 / p95 (ms) | Adjacent marked image interval p50 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 6 ms | 498 / 540 (92.2%) | 0.063 | 0.017 | 4.57 / 7.23 | 6.07 |
| 12 ms | 531 / 540 (98.3%) | 0.079 | 0.018 | 10.64 / 13.65 | 12.16 |

The six runs observed the initial marker and had zero extra accumulated DXGI updates, unreadable marker updates, and marker ownership or position mismatches. The 42 unobserved markers at 6 ms and nine at 12 ms were excluded from the display latency statistics. These results cover the benchmark's directed Win32 key message and captured desktop image endpoint on this host. macOS, WSLg, native Linux Wayland, native Linux X11 and other Windows configurations were untested for this fixture. Hardware input, panel scanout and optical latency were unmeasured.
