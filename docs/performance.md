# Native performance benchmark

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

## Windows baseline

Measured on December 2, 2026 on the Windows 11 Pro development desktop (build 26200, x86_64 MSVC, Rust 1.96.0). The host had a Core i7-13700KF and GeForce RTX 4070 Ti SUPER. Winit reported a 165 Hz monitor and a 1.0 scale factor. All benchmark windows had a 1,000 × 640 physical px client area. Three runs per workload used the default suite durations and tick interval. The desktop was shared with ordinary development activity. Raw reports were retained under the main checkout's ignored `.project-local/performance` directory.

Each row reports the median of three per-run statistics. Active CPU includes the desktop sampler.

| Workload | Mounted Dividers | Updates | Redraw p50 (ms) | Redraw p95 (ms) | Redraw p99 (ms) | CPU (% of one logical CPU) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Population 128 | 128 | 1,266 | 6.28 | 6.70 | 7.02 | 6.05 |
| Population 1,024 | 1,024 | 1,271 | 6.26 | 6.71 | 7.04 | 25.78 |
| Population 8,192 | 8,192 | 868 | 8.65 | 13.02 | 16.26 | 99.38 |
| Scroll 10,000 rows | 42 | 1,264 | 6.26 | 6.81 | 7.54 | 19.73 |
| Scroll 1,000,000 rows | 42 | 1,255 | 6.28 | 6.86 | 8.52 | 22.26 |

All three 1,024-Divider idle runs measured 0 CPU seconds at the reported process-timer resolution and received zero redraw requests over approximately ten seconds each. Working set ranged from 21.80 to 21.90 MiB and private commit from 6.55 to 6.65 MiB. Each process held the same memory values at both measurement endpoints.

Across the 15 active runs, DWM returned 1,312–1,320 observed VBlank intervals per run, with p50 between 6.0602 and 6.0603 ms. The longest observed gap was 18.18 ms, which can include missed polls. The sampled compositor-frame fields were zero. PresentMon 2.6.0 exited with access denied when opening the ETW trace session under the development account, leaving application-attributed display intervals unmeasured.

macOS, WSLg, native Linux Wayland, native Linux X11 and other Windows configurations were untested for this fixture. Optical and input-to-display latency were unmeasured.
