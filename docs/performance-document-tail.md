# Long document input on Windows

[Issue #678](https://github.com/recelilious/chrovelleaf/issues/678) follows the [dirty upload measurements](performance-flip-dirty.md). A fresh comparison against [the previous implementation](https://github.com/recelilious/chrovelleaf/commit/bcc23f9269af31243bc61dad6734e1fa0ed32989) found **7 of 160** late updates on hardware, **5** after reusing line layouts, and **4** with the new WARP option. Windows desktop p95 improved modestly. The biggest savings were in process memory and submission time. The default presenter is unchanged.

## Where the original 13 updates lost time

The [analyzer](../tools/performance/analyze-softbuffer.mjs) now returns every update above 8.33 ms in `late_updates`. The original traces show three patterns.

- **Ten** updates spent over 7 ms after presentation returned. A4 also waited 0.555 ms for drawing to begin.
- **A17 and A75** took 0.777 and 1.996 ms respectively from posting to the winit handler. A17 waited another 0.280 ms after the model update.
- **B48** took 0.931 ms to render and 0.712 ms to upload and present. Its remaining display interval was 6.778 ms.

The display interval includes driver scheduling, composition and desktop observation. These timings cannot assign it to a specific Windows subsystem. Dispatch includes queueing and event processing. No key was discarded or intentionally delayed.

<details>
<summary>All 13 previous misses by run and key number, in milliseconds</summary>

| Key | Dispatch | Model | Wait for draw | Render | Submit | After return | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A3 | 0.074 | 0.030 | 0.027 | 0.694 | 0.379 | 8.171 | 9.374 |
| A4 | 0.195 | 0.054 | 0.555 | 0.622 | 0.435 | 8.060 | 9.921 |
| A10 | 0.195 | 0.027 | 0.070 | 0.613 | 0.354 | 7.573 | 8.832 |
| A17 | 0.777 | 0.029 | 0.280 | 0.545 | 0.254 | 6.864 | 8.748 |
| A24 | 0.061 | 0.026 | 0.029 | 0.526 | 0.243 | 7.646 | 8.532 |
| A31 | 0.072 | 0.027 | 0.028 | 0.579 | 0.375 | 7.258 | 8.340 |
| A39 | 0.060 | 0.024 | 0.025 | 0.520 | 0.332 | 7.435 | 8.397 |
| A60 | 0.122 | 0.028 | 0.100 | 0.699 | 0.276 | 7.311 | 8.536 |
| A75 | 1.996 | 0.032 | 0.034 | 0.641 | 0.289 | 6.122 | 9.114 |
| B40 | 0.123 | 0.033 | 0.031 | 0.558 | 0.278 | 7.324 | 8.348 |
| B41 | 0.129 | 0.043 | 0.055 | 0.550 | 0.366 | 7.749 | 8.892 |
| B48 | 0.137 | 0.048 | 0.051 | 0.931 | 0.712 | 6.778 | 8.656 |
| B64 | 0.077 | 0.031 | 0.029 | 0.562 | 0.316 | 7.664 | 8.681 |

</details>

## What changed

- **Line layout.** The existing bounded [plain text cache](../tools/native-semantics/text-cache.rs) can now keep a document paragraph's last broken and aligned layout. Reuse requires matching text and shaping settings, physical width and alignment. A different width or alignment uses copy-on-write. The item keeps an immutable snapshot and only a weak reference to the cache slot. Current paragraph ranges, vertical offsets, selection and truncation remain item-specific. The existing [fixed font and retention constraints](extended-workspace.md#opt-in-software-rendering-and-windows-presentation) apply.
- **Presentation.** `CHROVELLEAF_PRESENT=flip-warp` selects a [Windows WARP software device](https://learn.microsoft.com/en-us/windows/win32/direct3darticles/directx-warp) for the same two-buffer sequential DXGI path. The Slint software renderer, dirty boxes, opaque-window checks, sync interval, queue limit and retry policy are unchanged. The [presenter](../tools/native-semantics/windows-flip.rs) restores the selected driver after device loss. Existing hardware modes remain available.

## Before and after

Windows 11 x64, i7-13700KF, RTX 4070 Ti SUPER, 165 Hz, Slint 1.19.1, 600 × 300 opaque window, 1× scale. A directed Win32 F8/F9 stream replaces a three-digit prefix in a 48-paragraph multilingual TextArea and updates a color marker. Each batch uses 80 keys at a requested 17 ms spacing. Times run from posting to the DXGI Desktop Duplication image timestamp. This measures the application and desktop path. Physical keyboard, IME, scanout and panel latency are outside it.

The hardware comparison ran in ABBA order. WARP followed with a driver-selection experiment and a confirmation using the final mode switch. Both WARP runs used the same software driver and damage policy. Each timed run uploaded 92,268 pixels per update. All 480 markers matched, with eight accumulated extra desktop updates and zero unreadable or displaced markers.

| Mode | Render p50 | Submit p50 | Total p50 | Total p95 | Batch p95s | Worst | Over 8.33 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous hardware | 0.544 | 0.281 | 5.450 | 8.172 | 8.001 / 8.353 | 12.163 | 7/160 |
| Reuse, hardware | 0.459 | 0.268 | 5.194 | 8.097 | 8.097 / 7.910 | 10.582 | 5/160 |
| Reuse, WARP | 0.462 | 0.105 | 4.971 | 7.963 | 7.989 / 7.566 | 13.426 | 4/160 |

Times are milliseconds. Pooled percentiles use nearest rank over 160 keys, including the first one. The earlier 13/160 result came from different batches. Even the unchanged control had fewer misses this time. Small p95 differences are sensitive to desktop timing.

**Four WARP updates missed the budget.** The first key of each run took 2.77 and 2.14 ms to reach winit and about 1.45 ms to render. The other two took 7.97 and 12.74 ms after submission. The worst event took longer than the worst control. The 8.33 ms target held at p95 in both short runs. These data cannot establish sustained 120 Hz operation.

In a separate offscreen keyboard replay, edit through paint p50 fell from 0.437 / 0.413 to 0.305 / 0.307 ms. Each batch measured 48 edits after eight warmups. All 56 RGBA frames matched byte for byte. A separate Windows check matched all 18 document frame hashes against the earlier hardware run and replayed uploaded rectangles. Seven interaction tests passed, including two views with different widths and alignment. Visible WARP samples passed resize, minimize/restore, removal, snapshot, equal-area reshape and simulated scaling.

## Memory

All values are MiB. Device and chain columns show incremental process private commit at initialization. Warm values are absolute process counters after two seconds and before desktop capture. They exclude any inference about dedicated GPU memory.

| Mode | Device delta | Chain delta | Warm private commit | Warm working set |
| --- | ---: | ---: | ---: | ---: |
| Previous hardware | — | — | 56.43–57.83 | 54.11–54.45 |
| Reuse, hardware | 51.49–51.83 | 0.54 | 57.64–58.04 | 53.77–54.06 |
| Reuse, WARP | 0.81–0.84 | 0.10 | 5.17–5.19 | 28.49–28.50 |

A single-threaded hardware device still added 50.26 MiB at creation in a separate startup check. That flag stays in the disposable probe. The driver choice accounts for most of the observed difference. WARP uses CPU resources. Heavy animation, high resolutions, other adapters, device-loss recovery, physical multi-monitor DPI changes, Linux and macOS remain unmeasured here.

## Reproduce

1. Follow the [Windows trace setup](performance-flip-dirty.md#reproduce) in a disposable performance workspace at each revision. Use `--fast-rendering --incremental-text --performance`, `CHROVELLEAF_REUSE_TEXT=1` and `CHROVELLEAF_REUSE_RUNS=1`. Keep a fixed font collection.
2. Run the document input command with `CHROVELLEAF_PRESENT=flip-dirty` at both revisions, then `flip-warp` at the current revision. Preserve separate files. Require `two buffers, dirty, WARP` for the software device. Set `CHROVELLEAF_TRACE_DEVICE=1` to log initialization counters in bytes. The disposable trace also accepts `CHROVELLEAF_TRACE_SINGLE_THREAD=1` for the isolated hardware startup check. Leave it unset for timing.
3. Use the current analyzer with each JSON and trace pair. Add `--rows` for all document rows. Pool the two batches per mode, sort each timing column independently and select the 80th and 152nd values. Keep the full first-key cost.
4. For offscreen comparison use `interactive document` for timings, then supply an output directory to compare frames. Run the consumer's `interactive::tests` with reuse enabled. For the desktop lifecycle check unset `CHROVELLEAF_TRACE_INPUT` and run `./tools/performance/run-presentation.ps1 -Program $check -Flip -Warp -Verbose` on the release presentation-check example.

The project root implemented and tested the change. GPT-6.1 Sol (high) provided an independent review of cache lifetime and device overhead.
