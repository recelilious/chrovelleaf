# Native performance benchmark

The [document input study](performance-document-tail.md) breaks down the 13 missed deadlines, measures paragraph reflow and compares hardware DXGI with WARP. The [Windows dirty rectangle study](performance-flip-dirty.md) covers sparse and text-heavy uploads. The [whole-row and Windows deadline study](performance-deadlines.md) covers ListView and two default presentation experiments.

See [long paragraphs and Windows latency](performance-paragraphs.md) for the incremental text option and [whole-row scrolling and desktop response](performance-text.md) for the fast rendering profile. For the standard package, see [editing, smooth scrolling and menu search](performance-interactive.md). For dense full-window animation, see [Windows presentation](#dense-animation-on-windows).

See the [packaged ListView benchmark](performance-listview.md) for wheel scrolling, End navigation, and idle measurements with the public collection controller.
See the [packaged TableView and TreeView benchmark](performance-table-tree.md) for editing, column width, expansion, and million-row navigation measurements.
See the [packaged mixed-window benchmark](performance-mixed-window.md) for simultaneous ListView scrolling, NumberField edits and Switch activation on two Windows outputs.

The fixture builds a separate Rust application and selects Slint 1.19.1 winit with the software renderer. It imports `Divider` from `@chrovelleaf` using `chrovelleaf::library_paths()`. The workload uses the public horizontal, medium Divider with regular theme colors. The pinned Spectrum 2 1.8.2 implementation defines those defaults and the 2 px thickness. The benchmark uses system fonts for its synthetic row labels. [Pinned Divider source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Divider.tsx) · [Upstream lock](../research/upstreams.json)

## Dense animation on Windows

**8,192 public Dividers reached 164 visible color changes per second on a 165 Hz desktop. Four of 1,466 measured gaps still exceeded 8.33 ms.** This is a short-run result for an [optional extended build](extended-workspace.md#opt-in-software-rendering-and-windows-presentation) after Preview 8. An ordinary application can take the menu improvements below without changing its window or renderer.

Windows 11 x64, i7-13700KF, RTX 4070 Ti SUPER, MSVC release, Slint 1.19.1, 1,000 × 640 at 1×. Every control switched theme together. Each row used the same executable, full software redraw, a two-second warmup and three seconds of desktop sampling. The first two rows use a 6 ms timer. The last three advance the workload once per requested redraw.

| Presenter and update | Visible changes/s | Gap p95 | Worst gap | Gaps over 8.33 ms | Extra desktop updates accumulated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Softbuffer, timer | 144.4 | 17.59 ms | 36.24 ms | 31/411 | 4 |
| DXGI flip, timer | 156.1 | 6.83 ms | 24.59 ms | 20/464 | 5 |
| DXGI flip, redraw A | 164.5 | 6.30 ms | 18.20 ms | 1/489 | 1 |
| DXGI flip, redraw B | 164.5 | 6.31 ms | 17.77 ms | 1/489 | 1 |
| DXGI flip, redraw C | 163.8 | 6.37 ms | 18.28 ms | 2/488 | 2 |

The desktop probe reads a Divider pixel and uses the elapsed span between first and last changes. Only unobscured, readable samples count. Two flips back to the same color can escape detection. DXGI capture accumulated extra updates, so individual gaps cannot be attributed to the renderer alone. A separate swap-chain counter in the same three redraw runs observed 1,389 consecutive present/refresh pairs, one consecutive present spanning multiple refreshes and 14 inconclusive pairs. Its warmup starts on first present. Neither signal measures physical scanout or establishes a sustained 120 Hz guarantee.

**Cost.** With capture active the redraw runs used 82–91% of one logical CPU, versus 80% for the softbuffer timer. With updates stopped, a separate one-second idle sample showed zero redraws and zero reported CPU seconds for both presenters. Working set grew from about 29 to 62 MiB and private commit from 13 to 69 MiB. Keep the default presenter for ordinary forms. Resize, minimize, restore and client colors passed on both paths. An injected reset exercised device recreation on resize. Physical device loss, Linux and macOS remain untested for this change.

### Drawing cost without presentation

The [software probe](../tools/performance/src/paint.rs) measured invalidation and drawing after eight warmups over 48 frames. The baseline used the existing buffer policy. The extended build removes a redundant visibility clip and uses exact one-pixel corner coverage. Both theme buffers matched byte for byte in each comparison.

| Workload | Previous median | Fast median | Previous p95 → fast p95 |
| --- | ---: | ---: | ---: |
| 8,192 Dividers, full redraw | 4.421 ms | 3.432 ms | 4.895 → 3.657 ms |
| 8,192 Dividers, tracked damage | 7.546 ms | 5.703 ms | — |
| 128 Dividers, tracked damage | 0.111 ms | 0.084 ms | — |
| Million-row ListView, one-row scroll | 0.513 ms | 0.509 ms | — |

The list still mounted 16 rows and read 1,584 rows across the probe. The small timing difference gives no evidence of a scrolling speedup. A direct comparison against the pinned general rasterizer covered 375 combinations. The consumer tests also exercise caller-controlled visibility and centered geometry.

### Menu filtering in the standard crate

The following measurements describe the first optimization in #666. The [subsequent comparison](performance-interactive.md#menu-filtering) includes the streaming projection and multilingual results.

The [MenuLogic probe](../tools/performance/src/menu_filter.rs) times projection through Slint callbacks and separately checks active-key lookup. A matched harness alternated the pre-change implementation at `4b3ea5d1` and the updated implementation for 11 samples per case with synthetic file names and hexadecimal identifiers. Values are medians. This excludes layout and drawing.

| Rows and query | Previous | Updated | Reduction |
| --- | ---: | ---: | ---: |
| 6 files, repeated `f` | 4.324 µs | 0.836 µs | 81% |
| 10,000 files, empty | 1.540 ms | 1.148 ms | 25% |
| 10,000 files, all match `file` | 4.214 ms | 1.348 ms | 68% |
| 10,000 files, one match `0009999` | 8.556 ms | 4.094 ms | 52% |
| 10,000 files, no match `zip` | 10.608 ms | 2.032 ms | 81% |
| 10,000 hex IDs, no match `zip` | 10.751 ms | 8.970 ms | 17% |
| 10,000 hex IDs, no match `0000000z` | 8.734 ms | 7.249 ms | 17% |

The matcher borrows ASCII slices, reuses UTF-16 storage for other labels and retains at most two short locale keys per thread. A 2 KiB table local to one query reuses ICU results only for identical ASCII windows up to eight bytes long. A collision triggers a fresh comparison. Repeated fragments in file names benefit most. The less repetitive hex IDs can still take over 8.33 ms before painting. Projection moves rows in order, keeping reactive reads, headers, parent filtering, disabled items and first-match lookup for duplicate keys. Single selection and pre-indexed collection models use their existing code.

The rebuilt downstream release probe from the packaged crate measured 1.94 ms for the file-name miss and 9.36 ms for the three-character hex miss. When replacing extracted sources in a benchmark, use a fresh build or invalidate the affected Cargo artifacts. The archive retains reproducible timestamps that can predate a previous build.

### Reproduce the short probes

Set `$archive` to the packaged crate and `$stage` to a new directory. Use a fresh PowerShell session at the repository root. Keep the desktop window visible. The [wrapper](../tools/performance/run-presentation.ps1) serializes desktop use and checks that the requested presenter actually started.

```powershell
node tools/native-semantics/prepare.mjs extended $archive $stage --fast-rendering --performance
cargo build --release --offline --bins --examples --manifest-path "$stage/consumer/Cargo.toml" --target-dir "$stage/target"
$exe = "$stage/target/release/chrovelleaf-performance.exe"
& $exe menu-filter
& $exe paint population-full 8192
& $exe paint population 8192
& $exe paint population 128
& $exe paint listview 1000000
$env:SLINT_SCALE_FACTOR = '1'
$env:CHROVELLEAF_FULL_REDRAW = '1'
$env:CHROVELLEAF_SAMPLE_DIVIDER = '1'
$probe = './tools/performance/run-presentation.ps1'
& $probe -Program $exe -ArgumentList @('population','8192','3','6')
& $probe -Program $exe -ArgumentList @('population','8192','3','6') -Flip -Verbose
& $probe -Program $exe -ArgumentList @('population-frames','8192','3') -Flip -FrameStatistics -Verbose
```

[Issue #666](https://github.com/recelilious/chrovelleaf/issues/666) tracks this comparison. The root coordinated the changes with GPT-6.2 Sol (high) for paint and presentation review and GPT-6.1 Sol (high) for menu profiling. Earlier experiments follow in chronological groups.

## Can 8,192 live Dividers sustain 120 Hz?

**In the initial timer experiment, the software renderer met the 8.33 ms budget in the window loop with full redraw enabled. The composed desktop still missed it.** This post-Preview 8 [experiment](https://github.com/recelilious/chrovelleaf/issues/662) switches every Divider between light and dark. It does not predict the cost of 8,192 text fields or buttons.

Windows 11 x64, i7-13700KF, 165 Hz display, 1,000 × 640 physical pixels at 1×, Slint 1.19.1, release build. The isolated fixture retained the benchmark windows and applied only the software buffer-age patch to stock winit. Each window warmed up for two seconds and measured one second with a 6 ms timer. The GL rendering notifier identified an NVIDIA GeForce RTX 4070 Ti SUPER.

| Window path | Redraw interval p50 | p95 | Intervals over 8.33 ms |
| --- | ---: | ---: | ---: |
| Software, normal damage tracking | 7.77 ms | 8.36 ms | 7/126 |
| Software, full redraw | 6.23 ms | 6.60 ms | 0/159 |
| Skia OpenGL, default swap policy | 11.47 ms | 12.62 ms | 83/83 |

**Desktop visibility.** In a separate DXGI run, the first Divider's center strip changed color at intervals of 6.78 ms median and 60.59 ms p95 with normal tracking (24/48 over budget). Full redraw gave 6.05 ms median and 12.10 ms p95 (7/125 over, worst 36.03 ms). Both captures had zero unreadable pixels, visibility mismatches or accumulated extra frames. Sampling costs time and can miss a pair of toggles that returns to the same color. These are changes in a desktop image, without a physical scanout measurement. A blocking DwmFlush trial with a 1 ms timer increased median redraw spacing to 12.10 ms. We left it out.

### Where the time goes

The [offscreen probe](../tools/performance/src/paint.rs) measured invalidation plus drawing over 48 updates after eight warmups. The reported damage covered 76.26% of the buffer. In this case, skipping partial rendering saved more time than the extra fill cost. Both theme buffers matched byte for byte across all four cases.

| Same grid, software | Reused buffer p50 / p95 | Full redraw p50 / p95 |
| --- | ---: | ---: |
| Public Divider | 7.82 / 8.32 ms | 4.56 / 4.78 ms |
| Bare rounded Rectangle | 4.99 / 7.00 ms | 3.35 / 3.85 ms |

For the control case, replace only the population repeater's Divider with a Rectangle, keep its geometry and set `border-radius: 1px;` and `background: root.phase ? #323232 : #e1e1e1;`. The remaining 1.21 ms median gap with full redraw includes the Divider's additional item and bindings. On Skia even the bare grid took 9.08 ms between redraws (100/100 over budget). These intervals include scene work, draw submission and swap pacing. They cannot isolate GPU execution or attribute the whole gap to Slint.

Full redraw stayed optional. At 128 Dividers (0.89% damage), medians were 0.112 ms with tracking and 0.113 ms without. A million-row ListView scrolling one row per update went from 0.516 to 0.461 ms with only 16 rows mounted.

### Try the dense scene

For a Windows process dominated by dense updates, set `CHROVELLEAF_FULL_REDRAW=1` before launching the **extended workspace's winit software renderer**. It treats every frame as a new buffer in all windows. Leave it unset for normal damage tracking. Stock Slint, the published Preview 8 package alone, GPU renderers and other platforms ignore this switch.

Use the [desktop test wrapper](desktop-tests.md) for each visible case. Set `$archive` to the locally packaged crate and `$stage` to a new directory. This exercises the combined overlay, which includes additional changes beyond the isolated timing run.

```powershell
node tools/native-semantics/prepare.mjs extended $archive $stage --performance
cargo build --release --offline --manifest-path "$stage/consumer/Cargo.toml" --features skia-probe --target-dir "$stage/target"
$exe = "$stage/target/release/chrovelleaf-performance.exe"
& $exe paint population 8192
& $exe paint population-full 8192
$env:SLINT_SCALE_FACTOR = '1'
$env:CHROVELLEAF_FULL_REDRAW = $null
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('population','8192','1','6')
$env:CHROVELLEAF_FULL_REDRAW = '1'
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('population','8192','1','6')
$env:CHROVELLEAF_FULL_REDRAW = $null
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('population-skia','8192','1','6')
```

For a separate desktop run, set `CHROVELLEAF_SAMPLE_DIVIDER=1` and repeat the two software windows at 1×. Inspect `measurement.divider_pixel.Ok` and its capture counters before using the interval summary. The sampler reads one pixel at client (24, 24). Keep the window visible and reject empty or obscured samples.

### Exact bounds and Windows frame pacing

The [single-node variant](divider.md#exact-bounds-in-a-dense-grid) saved 15% of median software paint time in a matched pair. The desktop still missed 120 Hz. Both runs used full redraw on the same Windows host as above, with the window kept on top to prevent occlusion. This pair uses its own baseline because the desktop conditions changed between sessions.

| 8,192 controls | Divider | DividerStroke |
| --- | ---: | ---: |
| Update and draw p50 / p95, 48 frames | 4.34 / 4.57 ms | 3.71 / 4.00 ms |
| Window redraw p95, 6 ms timer | 6.57 ms | 6.68 ms |
| DXGI color change p95 | 18.10 ms | 18.16 ms |
| Changes over 8.33 ms | 16/112 | 15/111 |
| Extra desktop updates accumulated by DXGI | 1 | 2 |

Both theme buffers matched exactly. The isolated release fixture used the derived stroke with stock separator semantics and the software buffer patch. The composition test checked the prepared source and native role separately. To reproduce the geometry change in the extended fixture, import DividerStroke and replace only the type in the population repeater in `consumer/ui/benchmark.slint`. Rebuild before repeating `paint population-full 8192` and the desktop sample. Restrict this comparison to the 12 × 2 grid at 1×.

In exploratory one-second trials on the 165 Hz output, waiting for DXGI vertical blank on the UI thread delayed redraws (12.23 ms p95). A worker posting phase updates after each blank brought redraw p95 to 6.58 ms, but observed color changes still exceeded budget 14/118 times. Adding a nominal 2 ms delay on the worker gave 10/119 with two accumulated desktop updates. Neither strategy justified replacing the timer. Capture can merge updates, so these short samples cannot distinguish compositor drops from sampling losses or demonstrate sustained physical presentation.

## Bulk theme changes and ListView paint cost

On Windows 11 x64, changing the theme of 8,192 live Dividers took **7.34–7.40 ms** per frame after the change, down from **8.37–8.41 ms**. These medians include property invalidation and software rendering into a reused buffer. The output pixels matched exactly. [Issue #660](https://github.com/recelilious/chrovelleaf/issues/660) follows the [collection optimizations](performance-listview.md#collection-and-viewport-cost-after-preview-8). Both changes are subsequent to Preview 8.

### What changed

The [Divider](../ui/controls/divider.slint) explicitly binds its default visibility. Slint 1.19.1 [inlines a component with a visibility binding](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/passes/inlining.rs#L1013-L1052). In this repeater the generated Rust now binds the painted background directly to the shared phase and folds fixed geometry and palette choices. The compiler adds a visibility clip and removes the separate Divider property chain. The binding still allows a host override. No application-wide compiler setting, shared image or change to the number of instances is required. Check this trade-off again when upgrading Slint.

### Matched short runs

Each cell below shows the first run and the run with the order reversed. The host was an i7-13700KF with Rust 1.96.0 MSVC and Slint 1.19.1, release optimization, software rendering and scale 1. The Divider control source before the change was [286d809e](https://github.com/recelilious/chrovelleaf/tree/286d809e2db0248b3c1248b1227b8dee8003166f). The 1000 × 640 population fixture flips the dark property for every item each time.

| Workload and endpoint | Before, ms | After, ms |
| --- | ---: | ---: |
| 1,024 Dividers, offscreen total p50 | 0.98 / 0.99 | 0.87 / 0.87 |
| 8,192 Dividers, property update p50 | 0.19 / 0.19 | 0.08 / 0.08 |
| 8,192 Dividers, software draw p50 | 8.20 / 8.16 | 7.33 / 7.27 |
| 8,192 Dividers, offscreen total p95 | 9.00 / 9.32 | 7.80 / 7.55 |
| 8,192 Dividers, Win32 redraw interval p50 | 9.53 / 9.01 | 7.81 / 7.80 |
| 8,192 Dividers, Win32 redraw interval p95 | 11.04 / 10.43 | 9.45 / 9.08 |

Software drawing includes deferred binding evaluation, damage tracking, traversal and rasterization. The measurements do not separate those substeps. It still dominates frame time. The 165 Hz winit runs used 2 seconds of warmup and 1 second of measurement with a 6 ms update request. Process CPU stayed near one logical core. Both new p95 intervals exceed the 8.33 ms budget at 120 Hz. A redraw request does not prove a displayed frame.

Both final theme frames matched byte for byte. The separate Windows 2× [Divider matrix](divider.md#reproduce-the-local-comparison) matched both retained theme buffers and passed Tab traversal. These runs cover stock Slint on Windows. The extended workspace, other operating systems and GPU renderers have no new timing results.

### Why fewer model reads barely changed ListView cadence

The fixed 800 × 640 viewport kept 16 delegates. Advancing one row per update for 48 updates on a million-row model changed the first realized index from 499,968 to 500,015. Comparing the [old ListView](https://github.com/recelilious/chrovelleaf/blob/5583afa5c784f5d97506fab297f11de7e1d0b33f/ui/controls/list-view.slint) with [#659](https://github.com/recelilious/chrovelleaf/pull/659), reads fell from **82 to 33 per update**. Median update plus draw went from 0.522 to 0.508 ms and from 0.513 to 0.506 ms in reverse order. On 128 prebuilt rows the corresponding values were 0.504 and 0.496 ms. The last two images matched for each size.

Generating these lightweight rows costs little compared with painting the same text, backgrounds and checkboxes. The [window comparison](performance-listview.md#visible-listview-rows) requested a wheel event every 6 ms and measured redraw requests around 6–7 ms apart. Saving hundredths of a millisecond in an isolated update leaves that cadence largely unchanged. The fixed-step control excludes input, the compositor and capture, so its duration cannot be subtracted from a window interval to infer waiting time or physical presentation latency.

### Repeat the short comparison

Build the release executable below, set `$exe` to its path, and use a fresh capture directory per run. The [paint mode](../tools/performance/src/paint.rs) uses Slint's MinimalSoftwareWindow with 8 warmup updates and 48 measured updates. It checks the virtualized viewport every time. The optional last argument saves two RGBA buffers outside the timed sections. For a source comparison use the same driver in both builds and change only the control being evaluated.

```powershell
& $exe paint population 8192 "$out/population"
& $exe paint listview 1000000 "$out/list"
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program $exe -ArgumentList @('population','8192','1','6')
```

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
