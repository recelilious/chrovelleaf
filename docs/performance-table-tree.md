# Packaged TableView and TreeView frame cost

## Workload and input contract

The release fixture imports `TableView` and `TreeView` from the audited Chrovelleaf crate. It tests the pointer resize and text editor paths already shipped at the archive revision. Column-menu and keyboard-resize changes are tracked separately in [#165](https://github.com/recelilious/chrovelleaf/issues/165). The pinned Spectrum 2 source defines the resize lifecycle, text editor, virtualized table layout and tree expansion. [TableView source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx) · [TreeView source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx) · [Native API and geometry](tables-contract.md)

| Case | Controlled input | Required outcome |
| --- | --- | --- |
| Edit | Open row zero's second cell through the public editor entry point. On the following step send replacement text and Enter through Slint's window event dispatcher. | The exact row and column keys appear in the open and submit callbacks. The editor opens, the host commits a different value to that cell, and the editor closes. Capture open and submit as separate phases. |
| Width | Send directed pointer move, press, move and release across the first header's resize hit target. Alternate between two widths inside its supported range. | One keyed start, change and uncanceled end. The model's first-column width and following-column offset change together. |
| Expansion | Direct alternating Right and Left keys to the focused root branch in the LTR tree. | The keyed callback updates the host projection. Expanding inserts the actual child row, collapsing removes it, and the branch's projected expansion status follows the request. |
| Table jump | Alternate two distant row and column targets through the host's public scroll API. Use the documented million-row and 512-column shape. | Both scroll axes move. The target intersects the viewport and rendering requests the target row and cell from the lazy models after dispatch. |
| Tree jump | Alternate two distant targets through the host's public scroll API over one million projected rows. | The vertical offset changes, the target intersects the viewport, and rendering requests the target item after dispatch. |
| Idle | Keep each lazy model in an independent shown viewport with no scheduled actions or desktop-image sampling during the sample window. | Report process CPU, resident memory and realized delegate counts. |

The fixture directs Slint window events only to its own viewport. Public API calls for editor startup and model jumps are labeled separately from pointer and keyboard input. Launch each visible case inside the project desktop mutex and release it after the case. The viewport uses fine input, LTR, regular 40 logical-pixel rows, a 32 logical-pixel table header, and reduced motion. Data, interaction and timing are local to one fixture process.

## Measurement contract

On Windows, take QPC immediately before dispatch and after the keyed callbacks and synchronous model/property checks. Record `RedrawRequested` timestamps separately, before Slint draws. Before the first action, change the marker's corner while leaving its center at ID zero to give DXGI a fresh desktop image of the initial state. Redraw interval collection for active cases starts with the first action. Assign a unique visible marker to each action in the same viewport update. Use DXGI Desktop Duplication to decode one owned marker pixel and correlate it with the desktop image's `LastPresentTime`. The marker identifies the first observed updated image. A successful jump also requires the lazy delegate reads before the next action. Report the number of attempted, verified, matched and unmatched actions, the number of capture accumulations, and p50/p95/max intervals and latencies. Adjacent marked-image intervals require consecutive marker IDs. Per-phase input intervals start at dispatch, and host jumps have their own labels. Hardware input, display scanout and photon latency are outside these endpoints. [DXGI timing fields](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/ns-dxgi1_2-dxgi_outdupl_frame_info) · [Earlier ListView measurements](performance-listview.md)

Sample process resources at the beginning and end of the measurement window. On Windows, record working set, private commit and user plus kernel CPU time. Active resource samples include the capture worker if it is running.

For a Windows CPU comparison, pass `--no-capture` immediately after the active case name. For example, run `table-tree tree-jump --no-capture 120 24` under the same desktop lease as `table-tree tree-jump 120 24`. Both runs draw the marker and its two warm-up pulses and keep the same lead, pacing and tail. The control skips DXGI setup and readback and returns `null` for `dxgi_desktop_duplication`. Use the default capture run for presentation timing.

Read `process_resources.capture_requested` alongside the DXGI result. On Windows, `process_resources.thread_cpu` records `process_cycles`, `ui_cycles`, `sampler_cycles`, `ui_100ns` and `sampler_100ns`. Check `status` before using the counters. The UI thread includes Slint, winit, application logic and rendering. The sampler thread starts after the initial snapshot. Its lifetime counters are sampled at the end of the measurement, before waiting for the extra capture tail. Subtract the two thread counts from the corresponding process count to estimate other in-process work. The reads are consecutive and can differ slightly at their boundaries. CPU time and cycle counts have different precision. Keep the UI thread on the same logical processor for short cycle comparisons and report cycles separately from time. [TreeView attribution results](editor-p1-verification.md#windows-cpu-attribution)

On WSLg, use Rust's monotonic `Instant` as the shared client clock for directed dispatch, synchronous callback and model verification, and winit `RedrawRequested` before Slint draws. Report input and host API phases separately. For jumps, check target delegate reads before the next action or at sample end for the final action. Record intervals between redraw callbacks and sample process CPU, RSS and virtual size from `/proc/self/stat`. CPU sums guest user and system ticks. These snapshots describe the benchmark process, excluding Weston, XWayland and the Windows host compositor. Linux redraw timestamps do not carry a compositor presentation timestamp.

## Reproduce

Use a matching checkout of the library, a saved audited archive, Rust, Node and PowerShell 7 on the local development host. Use the shared Cargo target directory and a fresh output directory under the main checkout's ignored project-local directory.

```powershell
$common = git rev-parse --path-format=absolute --git-common-dir
$private = Join-Path (Split-Path -Parent $common) '.project-local'
$env:CARGO_TARGET_DIR = Join-Path $private 'cargo-target'
$output = Join-Path $private 'table-tree-performance-run'
New-Item -ItemType Directory $output | Out-Null
node tools/check-consumer-package.mjs --audit --save-archive "$output/archive"
node tools/performance/build-packaged.mjs "$output/archive/chrovelleaf-0.1.0.crate" "$output/windows-build"
$benchmark = "$output/windows-build/chrovelleaf-performance.exe"
& ./tools/performance/run-table-tree-windows.ps1 -Executable $benchmark -OutputDirectory "$output/windows" -RequireDxgi
```

The Windows suite launches three fresh processes per case. Each uses a 2 s warmup, followed by 40 actions requested at 24 ms spacing or 10 s of idle sampling. The viewport is 760 × 536 logical px within an 800 × 640 logical-pixel client. The edit and resize cases use 32 materialized rows and four columns. Expansion starts with 32 visible rows. Both jump and idle cases use one million generated rows or items. The large table exposes 512 columns and allocates cell records only on demand. Idle memory covers that lazy representation and the realized delegates. It excludes the memory cost of a fully materialized dataset.

For a single case, pass `table-tree CASE STEPS INTERVAL_MS` to the release binary under `tools/with-desktop.ps1`. Use `table-tree table-idle SECONDS` or `table-tree tree-idle SECONDS` for idle. A short stress pass uses 40 actions at 8 ms for each active case. Inspect the raw output when pacing prevents all transitions from receiving a redraw. The verifier keeps counts of synchronous outcomes, redraws and matching DXGI images separately.

Use the shared Fedora queue for the packaged builds, and acquire the desktop lock only for the WSLg launches. Build separate Wayland-only and X11-only clients because Slint 1.19.1 selects X11 under WSL when the binary enables both protocols. The WSLg runner checks the raw window protocol and saves one report per process with 20 active actions at 24 ms requested spacing or five seconds idle. It sends input only through the fixture's own Slint window. Cases run independently. The runner saves each process's stderr and returns a nonzero suite status if a case fails. Choose a fresh path for each output. [Fedora WSLg protocol smoke](linux-wslg.md)

```powershell
$worktree = (Get-Location).Path
& ./tools/with-linux.ps1 -Worktree $worktree -Command 'set -e; export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; run=/mnt/e/Dev/chrovelleaf/.project-local/table-tree-performance-run; node tools/performance/build-packaged.mjs "$run/archive/chrovelleaf-0.1.0.crate" "$run/fedora-wayland" wayland; node tools/performance/build-packaged.mjs "$run/archive/chrovelleaf-0.1.0.crate" "$run/fedora-x11" x11'
& ./tools/with-linux.ps1 -Worktree $worktree -Desktop -Command 'run=/mnt/e/Dev/chrovelleaf/.project-local/table-tree-performance-run; bash tools/performance/run-table-tree-wslg.sh "$run/fedora-wayland/chrovelleaf-performance" wayland "$run/wayland"'
& ./tools/with-linux.ps1 -Worktree $worktree -Desktop -Command 'run=/mnt/e/Dev/chrovelleaf/.project-local/table-tree-performance-run; bash tools/performance/run-table-tree-wslg.sh "$run/fedora-x11/chrovelleaf-performance" xwayland "$run/xwayland"'
```

## Windows results

Measured December 3, 2026 on Windows 11 Pro build 26200 with Rust 1.96.0 (x86_64 MSVC), Slint 1.19.1 winit/software, a Core i7-13700KF, GeForce RTX 4070 Ti SUPER and a 2560 × 1440 display. Winit reported 165 Hz, scale 1.0 and an 800 × 640 physical-pixel client. The archive came from `0fc093e59d74229d9988cbd8dd5d29dc816356a4` and had SHA-256 `644855262474147ae931b788c4e9d71a44c7c0e19aa7c73683282e21e5dfcf31`. The host used system fonts. This archive predates the #165 column-menu and keyboard-resize changes.

The 24 ms trials verified and matched all 600 actions. Counts sum across three fresh processes. p50 and p95 are medians of per-run nearest-rank percentiles. Max is the largest observed interval or latency across the three runs.

| Case | Verified / matched actions | winit redraw intervals, n and p50 / p95 / max (ms) | Adjacent action-image intervals, n and p50 / p95 / max (ms) | Max realized delegates |
| --- | ---: | ---: | ---: | --- |
| Edit | 120 / 120 | 192 · 17.88 / 24.37 / 25.21 | 117 · 24.24 / 30.18 / 30.69 | 14 rows, 4 columns |
| Width | 120 / 120 | 117 · 24.22 / 24.60 / 24.94 | 117 · 24.29 / 30.36 / 30.84 | 14 rows, 4 columns |
| Expansion | 120 / 120 | 237 · 6.70 / 18.29 / 26.35 | 117 · 24.30 / 30.28 / 42.35 | 16 items |
| Table jump | 120 / 120 | 117 · 24.27 / 24.63 / 25.17 | 117 · 24.27 / 30.79 / 36.61 | 16 rows, 9 columns |
| Tree jump | 120 / 120 | 117 · 24.17 / 24.63 / 25.26 | 117 · 24.33 / 30.40 / 30.81 | 16 items |

These action-image intervals reflect the requested input pacing. The 165 Hz desktop can also update between action markers. The delegate maxima are the public viewport counts sampled at measurement start and at winit redraw dispatch, including overscan. They describe realized UI delegates. Model access counts and process memory are reported separately. DXGI reported 11 extra accumulated desktop updates, zero unreadable marker updates and zero changes in marker visibility or position in the active 24 ms trials.

| Phase | Samples | Dispatch to verified state p50 / p95 / max (ms) | Dispatch to marked desktop image p50 / p95 / max (ms) |
| --- | ---: | ---: | ---: |
| Open editor via host API | 60 | 0.283 / 0.827 / 3.360 | 12.462 / 14.940 / 15.667 |
| Submit text and Enter | 60 | 0.449 / 0.617 / 0.878 | 13.163 / 14.011 / 15.548 |
| Resize through directed pointer drag | 120 | 0.320 / 0.390 / 0.647 | 11.476 / 12.445 / 15.929 |
| Expand through directed Right | 60 | 0.195 / 0.382 / 0.670 | 12.041 / 13.304 / 15.089 |
| Collapse through directed Left | 60 | 0.187 / 0.309 / 0.542 | 11.597 / 13.143 / 15.304 |
| Table jump via host API | 120 | 0.368 / 0.429 / 0.629 | 12.673 / 16.874 / 17.662 |
| Tree jump via host API | 120 | 0.074 / 0.210 / 0.453 | 9.601 / 11.431 / 14.023 |

Every editor submit changed the keyed model cell, every drag committed the requested width and updated the next offset, and every expansion changed the visible projection. Each 40-action table jump process issued 621 row reads and 5,269 cell reads. Each tree jump process issued 640 item reads. The probe observed all requested target rows and table cells in the lazy model and checked their viewport geometry. Read counts include repeated accesses made by realized delegates.

### 8 ms stress pass

Each case ran once with 40 actions. Every synchronous outcome, redraw and applicable lazy delegate check passed. The table shows only intervals between consecutive observed marker IDs. At this pacing several actions go unmatched as desktop images, even though the controls and models execute each action. DXGI reported four extra accumulated updates across the pass. The matched subset cannot establish whether the sampler or the ordinary redraw/compositor path omitted each other marker.

| Case | Verified / matched / unmatched | Adjacent marked-image intervals, n and p50 / p95 / max (ms) |
| --- | ---: | ---: |
| Edit | 40 / 28 / 12 | 16 · 6.20 / 18.44 / 18.44 |
| Width | 40 / 25 / 15 | 11 · 11.58 / 12.83 / 12.83 |
| Expansion | 40 / 27 / 13 | 14 · 6.33 / 18.26 / 18.26 |
| Table jump | 40 / 26 / 14 | 12 · 7.01 / 12.85 / 12.85 |
| Tree jump | 40 / 26 / 14 | 12 · 6.26 / 18.84 / 18.84 |

The earlier Divider probe reported 6.07 ms between adjacent matched images under its 6 ms synthetic key stream. Some TableView and TreeView stress cases approached that cadence in the matched subset. The two probes have different input paths and workloads. [Divider baseline](performance.md#windows-input-probe-results)

### Process resources

Ranges are start and end snapshots over the three 24 ms or idle repetitions, in MiB. Active runs include DXGI setup and capture activity. Idle runs opened the same kind of dedicated viewport and had no capture worker.

| Case | Working set start → end (MiB) | Private commit start → end (MiB) |
| --- | ---: | ---: |
| Edit | 24.15–24.69 → 55.13–55.94 | 5.77–5.83 → 57.38–58.59 |
| Width | 24.11–24.20 → 53.80–54.05 | 5.73–5.83 → 57.70–58.41 |
| Expansion | 23.46–23.54 → 53.06–53.66 | 5.20–5.32 → 56.34–58.20 |
| Table jump | 24.61 → 54.27–54.68 | 6.23–6.24 → 58.15–59.10 |
| Tree jump | 23.17–24.14 → 52.59–53.61 | 5.17–5.65 → 56.28–57.46 |
| Table idle | 24.57–24.60 → 24.59–24.62 | 6.18–6.23 → 6.18–6.23 |
| Tree idle | 23.21–23.25 → 23.23–23.27 | 5.23–5.25 → 5.23–5.25 |

All six 10 s idle runs observed zero redraws and zero lazy model reads. Process CPU usage was zero at the timer's resolution. Idle TableView reached 14 rows by 7 columns. Idle TreeView reached 16 items. The raw reports contain process snapshots, callback sequences, redraw timestamps and all captured marker IDs. They are retained in the main checkout's ignored `.project-local/table-tree-frame-cost` directory.

## Fedora WSLg results

The WSLg builds used the same frozen archive as Windows, Fedora 44 x86-64, WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, WSLg 1.0.73, Rust 1.96.0 and Slint 1.19.1 winit/software. The results report one successful process per case and protocol. Each process warms up for two seconds before the 20-action or five-second idle sample. The edit and width workloads use 32 rows and four columns. Expansion starts at 32 visible items. The jump and idle workloads use one million lazy rows or items and the large table has 512 columns. Reported percentiles use the nearest-rank sample from each case. Linux virtual size counts mapped address space. Windows private commit uses a different memory counter.

### XWayland

The native window reported an X11 handle, an 800 × 640 physical-pixel client, scale 1.0 and a nominal 59.960 Hz virtual monitor. A separate probe of the same binary connected to the projected `/tmp/.X11-unix/X0` Unix socket. The server advertised the `XWAYLAND` extension. The redraw samples below start before Slint draws and therefore do not establish XWayland or Weston presentation intervals.

| Case | Verified / attempted actions | winit redraw intervals, n and p50 / p95 / max (ms) | Max realized delegates |
| --- | ---: | ---: | --- |
| Edit | 20 / 20 | 28 · 16.09 / 23.36 / 24.12 | 14 rows, 4 columns |
| Width | 20 / 20 | 19 · 24.07 / 24.59 / 24.59 | 14 rows, 4 columns |
| Expansion | 20 / 20 | 30 · 16.07 / 16.19 / 16.30 | 16 items |
| Table jump | 20 / 20 | 19 · 24.07 / 24.33 / 24.33 | 16 rows, 9 columns |
| Tree jump | 20 / 20 | 19 · 24.09 / 24.20 / 24.20 | 16 items |

The callback and model checks verified all 100 directed or host-API actions. Table jumps reached both target axes and recorded 311 lazy row reads and 2,950 cell reads. Tree jumps recorded 320 lazy item reads. The probe checked target delegate reads on every jump. The public delegate counts include overscan and are sampled at measurement start and redraw dispatch.

| Phase | Samples | Dispatch to verified state p50 / p95 / max (ms) |
| --- | ---: | ---: |
| Open editor via host API | 10 | 0.186 / 0.277 / 0.277 |
| Submit text and Enter | 10 | 0.307 / 0.932 / 0.932 |
| Resize through directed pointer drag | 20 | 0.188 / 0.226 / 1.187 |
| Expand through directed Right | 10 | 0.102 / 0.224 / 0.224 |
| Collapse through directed Left | 10 | 0.101 / 0.142 / 0.142 |
| Table jump via host API | 20 | 0.321 / 0.401 / 0.662 |
| Tree jump via host API | 20 | 0.053 / 0.099 / 0.099 |

Both idle processes spent zero measured CPU ticks at 100 ticks/s and performed zero redraws and zero lazy reads. Table idle held 14 rows by seven columns and 23.63 MiB RSS and 369.23 MiB virtual size at both snapshots. Tree idle held 16 items and 21.81 MiB RSS and 367.79 MiB virtual size at both snapshots. Each active case's full report also records process counters. The raw reports and projected-client diagnostic logs are retained under the main checkout's ignored `.project-local/table-tree-frame-cost` directory.

### Wayland

The Wayland-only client negotiated `xdg_shell`, committed shared-memory buffers to its toplevel surface and received `wl_surface.frame` callback completions. These callbacks indicate when the client may start drawing another frame. The server advertised `wp_presentation`, which the probe did not bind. The diagnostic trace therefore establishes the window and scheduling path. It contains no compositor presentation timestamps. [Wayland surface protocol](https://wayland.freedesktop.org/docs/html/apa.html#protocol-spec-wl_surface-request-frame) · [Presentation-time protocol](https://github.com/wayland-mirror/wayland-protocols/blob/main/stable/presentation-time/presentation-time.xml)

The initial edit run and a separate two-action trace exited with `Broken pipe` and a winit event-loop failure before writing a report. The trace ends after a later toplevel buffer commit, with no completion for that frame request. Another suite launch ended in `Wsl/Service/E_UNEXPECTED` before the runner started.

The first suite after storage recovery ran December 3 from 18:50:47 to 18:51:18 AEDT. The Fedora guest's virtual disk was on a mechanical HDD. The frozen-archive release binary and report directory were on the project drive mounted in the guest. Other heavy project Fedora jobs were held for this first suite. Guest one-, five- and fifteen-minute load averages were 5.06 / 3.26 / 1.42 at start and 7.10 / 4.00 / 1.74 at end. Resize, expansion, tree jump and table idle returned complete reports. Edit, table jump and tree idle terminated with `Broken pipe` and winit event-loop failure. Their action and resource counts are unavailable.

All three incomplete cases passed on their first targeted retry from 18:52:27 to 18:52:50 AEDT. Guest load averages were 0.68 / 0.15 / 0.05 at start and 3.59 / 0.91 / 0.31 at end. The tables use these retries for edit and table jump. Tree idle also uses the retry. The seven successful processes reported a Wayland handle, an 800 × 640 physical-pixel client, scale 1.0 and a nominal 60.000 Hz virtual monitor.

| Case | Verified / attempted actions | winit redraw intervals, n and p50 / p95 / max (ms) | Max realized delegates |
| --- | ---: | ---: | --- |
| Edit | 20 / 20 | 28 · 16.09 / 21.72 / 23.94 | 14 rows, 4 columns |
| Width | 20 / 20 | 19 · 24.05 / 24.14 / 24.14 | 14 rows, 4 columns |
| Expansion | 20 / 20 | 30 · 16.26 / 16.37 / 16.67 | 16 items |
| Table jump | 20 / 20 | 19 · 24.06 / 24.40 / 24.40 | 16 rows, 9 columns |
| Tree jump | 20 / 20 | 19 · 24.05 / 24.13 / 24.13 | 16 items |

The successful processes verified all 100 actions. The editor submitted each new value to the keyed cell, the resize callbacks committed alternating widths and updated the next column offset, and expand and collapse changed the keyed branch projection. Every jump changed the applicable viewport offsets and read the target. The table jump process recorded 311 lazy row reads and 2,950 cell reads. The tree jump process recorded 320 lazy item reads. Every verified action had a subsequent winit redraw before the next action or sample end.

| Phase | Samples | Dispatch to verified state p50 / p95 / max (ms) |
| --- | ---: | ---: |
| Open editor via host API | 10 | 0.134 / 0.223 / 0.223 |
| Submit text and Enter | 10 | 0.249 / 0.300 / 0.300 |
| Resize through directed pointer drag | 20 | 0.188 / 0.259 / 0.544 |
| Expand through directed Right | 10 | 0.083 / 0.291 / 0.291 |
| Collapse through directed Left | 10 | 0.084 / 0.132 / 0.132 |
| Table jump via host API | 20 | 0.280 / 0.502 / 0.519 |
| Tree jump via host API | 20 | 0.044 / 0.059 / 0.066 |

Both idle processes spent zero measured CPU ticks at 100 ticks/s, issued zero redraws and made zero lazy reads over five seconds. Table idle held 14 rows by seven columns, 25.73 MiB RSS and 373.70 MiB virtual size at both snapshots. Tree idle held 16 items, 24.71 MiB RSS and 372.53 MiB virtual size at both snapshots. The Wayland recovery rounds and the earlier XWayland measurements used different storage and launch conditions. The samples do not isolate a protocol performance difference.

## Platform scope

The Windows and WSLg results apply to the configurations above. The guest monitor mode and client timers provide no measurement of Windows host presentation, high-refresh behavior, hardware input, panel scanout or photon latency on WSLg. Other Windows configurations, macOS, native Linux Wayland and native Linux X11 were untested. The separate Fedora control comparison measures synchronous software snapshots. [Table and tree comparison evidence](tables-verification.md)
