# Packaged ListView performance

The fixture imports the public Slint `ListView` and consumes its events with the shipped Rust keyed collection controller. The archive supplies both dependencies. The build helper audits the archive, checks that Cargo resolves both dependency paths to the extracted crate, builds a standalone release binary, and records the archive revision and SHA-256. The benchmark source stays outside the distributed crate. [Public ListView and controller contract](collections.md) · [Pinned Spectrum ListView source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx) · [Pinned keyboard delegate](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/ListKeyboardDelegate.ts)

## Run on Windows

Use an interactive desktop, Rust, PowerShell 7, Node and the platform build tools. Keep the benchmark window and its marker clear of other topmost windows. Set the target directory to the shared Cargo cache if available. Use fresh directories for compiled fixtures and raw data.

```powershell
$common = git rev-parse --path-format=absolute --git-common-dir
$local = Join-Path (Split-Path -Parent $common) '.project-local'
$env:CARGO_TARGET_DIR = Join-Path $local 'cargo-target'
$results = Join-Path $local 'listview-performance-run'
New-Item -ItemType Directory $results | Out-Null
node tools/check-consumer-package.mjs --audit --save-archive "$results/archive"
node tools/performance/build-packaged.mjs "$results/archive/chrovelleaf-0.1.0.crate" "$results/build"
& ./tools/performance/run-listview-windows.ps1 -Executable "$results/build/chrovelleaf-performance.exe" -OutputDirectory "$results/windows" -Repetitions 3
```

Each case runs in a fresh winit/software process. Slint renders an 800 × 640 logical px window with a 760 × 536 logical px non-quiet ListView and 40 logical px rows. The synthetic rows have unique keys, a fixed-length numbered label, no descriptions or actions, fine-input density, and checkbox-style multiple selection. The 128-row run holds the records in a vector. The million-row run generates data on demand with O(1) key lookup. Its memory result includes the lazy model and current delegates. A separately stored million-record dataset would have different costs.

| Case | Procedure after 2 s warmup |
| --- | --- |
| Scroll | Move to a viewport near the midpoint during warmup. Post 180 wheel steps at a requested 6 ms spacing, reversing direction every 12 steps. Windows routes a wheel notch as a 60 logical px scroll delta through pinned Slint winit. |
| End | Start at row one. Alternate End and Home for 60 key-down/up pairs at a requested 40 ms spacing, yielding 30 End navigations. Home resets the starting state. |
| Idle | Keep the shown ListView static for ten seconds after warmup. The process runs with no input sender or capture worker. |

The active cases hold the project desktop mutex only from launch through each individual capture. The Win32 messages go directly to the benchmark's HWND. A directed mouse-move message establishes its local scroll point without moving the OS pointer. Idle opens an inactive window and does not acquire the mutex. The fixture also accepts single cases via `listview scroll ROWS [EVENTS] [INTERVAL_MS]`, `listview end ROWS [EVENTS] [INTERVAL_MS]`, and `listview idle ROWS [SECONDS]`. Wrap Windows active single cases with `tools/with-desktop.ps1`.

## Measurement endpoints

| Metric | Endpoints and sample rule |
| --- | --- |
| Windows post to winit | QPC just before posting a Win32 message to delivery of the relevant winit event. Both complete streams must match in count, order and timing. |
| winit redraw intervals | Consecutive `RedrawRequested` dispatches, before Slint software rendering. The count can include redraws on unchanged viewports. |
| Marked desktop image intervals | At an observed viewport offset change during scroll or a focus change during End/Home, assign a monotonic marker during the redraw event before Slint draws. Decode one pixel if the window owns that screen point. Use DXGI `LastPresentTime` for the first captured desktop image carrying each frame marker, with a timestamp at or after redraw dispatch. The adjacent distribution includes only consecutive marker IDs. The observed distribution can span missing markers. |
| End post to desktop image | QPC just before posting End to the first matching DXGI image carrying the marked state. Home resets are excluded from this distribution. The raw report includes the focused index and realized range used to check that each marked End reached the last row. |
| Idle process resources | User and kernel CPU delta over the sample window. Windows reports working set and private commit at both endpoints. Fedora reports resident and virtual bytes from procfs. |

The adjacent marked-image distribution measures intervals for matched desktop images that contain changed viewport paint. The marker adds a small paint cost and can trigger another redraw. The sampler can miss images, and Slint or the compositor can coalesce updates. Counts distinguish posted events, observed viewport changes, and matched desktop images. DXGI accumulation, unreadable markers and visibility mismatches are reported separately. Only marker IDs, timestamps and counters are retained. The probe discards pointer-only updates and requires the zero marker at capture start. The encoder supports 4,095 changed redraws per run and flags any excess. The Windows capture timestamps describe output desktop images. Hardware input, display scanout and optical latency are outside these endpoints. [DXGI_OUTDUPL_FRAME_INFO](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/ns-dxgi1_2-dxgi_outdupl_frame_info) · [Earlier Divider benchmark](performance.md)

## Windows results

Measured December 2, 2026 with Windows 11 Pro build 26200, x86_64 MSVC Rust 1.96.0 and Slint 1.19.1 winit/software. The development host used a Core i7-13700KF, a GeForce RTX 4070 Ti SUPER and a 2560 × 1440 display. Winit reported 165 Hz and scale 1.0 for all 18 processes. The archive came from `4945df0da32bd61d5bf02504a77d2d091e58ce86` with SHA-256 `517244ee04b29e8990a93595ffe4ac1979d8536022fa255fa67fcd8fc78ad68a`. The desktop remained shared with ordinary development activity. Raw JSON stays under the main checkout's ignored `.project-local/listview-performance` directory.

Each case has three independent runs. Counts in the tables sum across the three runs. Latencies and intervals are medians of the per-run nearest-rank percentiles.

### Wheel scrolling

| Rows | Wheel events sent / received | Changed redraws | Matched DXGI images | winit intervals, n and p50 / p95 (ms) | Adjacent marked image intervals, n and p50 / p95 (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 128 | 540 / 540 | 620 | 382 | 626 · 6.51 / 6.97 | 151 · 6.06 / 7.11 |
| 1,000,000 | 540 / 540 | 607 | 409 | 627 · 6.49 / 6.84 | 216 · 6.07 / 6.54 |

Actual wheel-post spacing had p50 6.52 ms for 128 rows and 6.51 ms for one million. The viewport changed during wheel animation between input messages. Including gaps between all observed markers gave p50 / p95 of 11.83 / 18.22 ms over 379 intervals at 128 rows and 7.16 / 18.34 ms over 406 intervals at one million. Those distributions include unobserved images between marker IDs. Both sizes realized at most 16 delegates. The fixture made 31,440–34,480 row reads per small run and 31,680–33,040 per million-row run.

### End navigation

| Rows | End posts / matched last-row images | End post to redraw p50 (ms) | End post to desktop image p50 / p95 (ms) | Adjacent End/Home image intervals, n and p50 / p95 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 90 / 90 | 0.41 | 11.84 / 15.58 | 177 · 42.11 / 43.13 |
| 1,000,000 | 90 / 90 | 0.28 | 11.06 / 14.51 | 177 · 42.18 / 42.80 |

All 180 End/Home messages per size reached winit and produced matched DXGI images. Every observed End focused and realized the final row. Each run made 4,650 row reads across 60 navigations and stayed at or below 16 simultaneously realized delegates. The marked-image intervals include the pacing of the alternating keys. Across all 12 active runs DXGI reported four extra accumulated desktop updates, zero unreadable marker updates and zero marker visibility or position mismatches.

### Idle

| Rows | Runs × seconds | Redraws / row reads | Measured CPU per run | Working set, MiB | Private commit, MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 128 | 3 × 10 | 0 / 0 | 0 s | 22.91–23.43 | 5.30–5.64 |
| 1,000,000 | 3 × 10 | 0 / 0 | 0 s | 23.38–23.44 | 5.62–5.69 |

Memory ranges span six snapshots per size, two per process. CPU was zero at the process timer's resolution. The earlier Divider run measured a 6.0602–6.0603 ms median DWM VBlank interval and a 6.07 ms median adjacent DXGI marker interval for its 6 ms key stream on this host. ListView's adjacent scroll marker intervals are close to that measured cadence, for the matched frames and these workloads. [Divider measurements](performance.md#windows-input-probe-results)

## Fedora under WSLg

Build through the Fedora launcher independently of the desktop lock. Launch visible cases through the same queue, with the desktop lock scoped to the native fixtures. Select Wayland by removing `DISPLAY`, and XWayland by removing `WAYLAND_DISPLAY` and `WAYLAND_SOCKET`. Verify the reported raw window protocol. The Fedora path directs Slint window events to the fixture internally. It reports winit redraw requests and process counters. Windows DXGI timestamps and physical monitor timing are outside the WSLg measurements.

```powershell
$worktree = (Get-Location).Path
& ./tools/with-linux.ps1 -Worktree $worktree -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; node tools/performance/build-packaged.mjs /mnt/e/Dev/chrovelleaf/.project-local/listview-performance-run/archive/chrovelleaf-0.1.0.crate /mnt/e/Dev/chrovelleaf/.project-local/listview-performance-run/fedora-build'
& ./tools/with-linux.ps1 -Worktree $worktree -Desktop -Command 'cd /mnt/e/Dev/chrovelleaf/.project-local/listview-performance-run; env -u DISPLAY ./fedora-build/chrovelleaf-performance listview end 1000000 > wayland-end.json; env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET ./fedora-build/chrovelleaf-performance listview end 1000000 > x11-end.json'
```
