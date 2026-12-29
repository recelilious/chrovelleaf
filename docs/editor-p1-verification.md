# Native editor controls and offline lesson verification

The [development contract](editor-p1.md) covers TreeView decorations, Splitter and the [two-file lesson](two-files/README.md). The baseline for the controls is `9223d7fc`. The source archive for these checks comes from `fdb440def3dc317b1abb06069ac6927a8f8e7c29`. Its manifest still carries the development version 0.1.1. Use the revision or digest to distinguish it from the frozen candidate at `c9bba545`.

## Windows x64 checks

Use Slint 1.19.1 and the locked example manifests. Run foreground checks serially using the [desktop lease](desktop-tests.md).

```sh
cargo test --offline --locked --manifest-path examples/tables/Cargo.toml --features fixture tree_decorations
cargo test --offline --locked --manifest-path examples/splitter/Cargo.toml
node --test tools/component-index.test.mjs
node tools/check-release-api.mjs --baseline 9223d7fc
```

- The [tree fixture](../examples/tables/src/verify/tree_decoration.rs) passed. Empty decoration preserved the pixels. The status changed within the existing accessible row. The expansion target, status clicks, keyboard focus and selection stayed distinct. A 120 px tree retained a reachable deep branch in LTR and RTL. Recycling cleared old marks and skipped empty keys and loader items. A million-row model stayed under 150 reads in the fixture.
- Both [Splitter checks](splitter.md) passed at 1×, 1.25× and 1.5×. The additional 125% winit test released each drag beyond the window and saw one commit per axis. Windows UI Automation returned 232 and 144 logical pixels within the expected ranges. A capture transfer that preserves window focus may go unreported by winit 0.30.13.
- The index suite passed six tests. The compatibility check retained 320 existing exports, 5,231 signatures and 16 Cargo features.

## Tree cost

Run the existing release benchmark with `SLINT_BACKEND=winit-software`, `SLINT_SCALE_FACTOR=1` and arguments `table-tree tree-jump 120 24`. Each run verified 120 jumps on a lazy model of one million rows. The table covers ordinary rows without decorations.

| Measurement | Baseline | Development |
| --- | ---: | ---: |
| Peak live rows | 16 | 16 |
| Model reads | 1,920 | 1,920 |
| Dispatch to synchronous state, P95 | 0.0921 ms | 0.0807 ms |
| Redraw interval at 24 ms pacing, P95 | 24.57 ms | 24.66 ms |
| Dispatch to DXGI desktop image, P95 | 11.94 ms | 8.51 ms |
| Whole-process CPU time including capture | 687.5 ms | 843.75 ms |

The desktop benchmark includes DXGI initialization and a capture worker. A separate 100-jump check at 16 ms pacing sampled the pinned UI thread at 3.046 and 3.003 million cycles per jump respectively. The desktop image timestamp measures compositor output. It cannot establish physical display latency.

An isolated check compared both versions in one optimized process on the same core. A 760×536 software window used a reused RGB565 buffer, 20 warm-up jumps and ten alternating pairs of 80 jumps between rows 100008 and 900008. The first implementation cost 281.3 µs per jump against 273.7 µs. After keeping ordinary labels out of the decoration layout, the median block means were 273.4 µs for the baseline and 272.0 µs for the final code. Each block read 1,280 rows and had the same final pixel sum. These short checks support retaining the plain label path.

## Windows CPU attribution

The original 687.5 and 843.75 ms totals had no per-thread counters. They covered 143 and 152 desktop updates respectively. Each active desktop update can trigger a synchronous staging read even when the marker stays the same. The original 156.25 ms difference cannot be divided retrospectively among threads.

For [#766](https://github.com/recelilious/chrovelleaf/issues/766), build the same [instrumented benchmark](performance-table-tree.md#measurement-contract) against `9223d7fc` (A) and `b8be01cf` (B, the merged development code). Use Windows x64, winit software, 1× scale, an 800×640 client and the same 165 Hz desktop. Pin the UI thread to logical processor 6 before the 2 s warm-up ends. Run A/B without capture, B/A with capture, then reverse both pairs in reverse order. Each process verifies 120 jumps at 24 ms pacing. Only the sampler changes between modes.

| DXGI | Library | Process CPU, two runs (ms) | Mean UI CPU (ms) | Mean sampler CPU (ms) | Mean other CPU (ms) | Mean UI cycles (millions) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Off | A | 109.38 / 78.13 | 93.75 | 0 | 0 | 344.76 |
| Off | B | 62.50 / 171.88 | 117.19 | 0 | 0 | 346.53 |
| On | A | 1031.25 / 1625.00 | 93.75 | 210.94 | 1023.44 | 342.10 |
| On | B | 1671.88 / 1312.50 | 85.94 | 195.31 | 1210.94 | 348.35 |

The time samples here advance in 15.625 ms increments. With capture off, the time difference changed sign between pairs. The pinned UI cycle count changed by +0.51% on average. With capture on, about 92.6% of process cycles occurred outside the UI thread for each build. The difference between mean process times was +164.06 ms, including −7.81 ms on the UI thread, −15.63 ms on the sampler and +187.50 ms on other threads. The observed residual is associated with enabling DXGI. These counters cannot identify a particular graphics driver thread.

All eight reports had the same action records after excluding timestamps, 120 redraws, 1,920 row reads and 16 peak delegates. Every capture paired all 120 markers. With capture off, the mean of the two redraw interval P95s was 24.94 ms for A and 24.85 ms for B. One B run with capture reached 27.63 ms. The two repetitions per combination bound this conclusion to a short diagnostic. They give no evidence of a 22.7% increase in plain TreeView work. Keep the existing implementation and compare CPU with capture off in future reviews.

## Offline consumer

Use `node tools/check-consumer-package.mjs --audit --save-archive <new-directory>`. The 216-file archive used here has SHA-256 `9796a8ee8a8ad7becb5d7e106872482ae5e459d3858f4830bc9338bab87bef84`.

1. Extract into a new directory away from the checkout. Follow the [lesson setup](two-files/README.md#run-it) and build with `--locked --offline` using a primed Cargo cache. Cargo resolved both dependency roles to the extracted package.
2. Run the lesson's `--verify` sequence. The focused tree row, active document, typed characters, host switch and single Read request all matched. The three 840×540 PNG files matched the packaged images byte for byte.
3. Generate the [offline reader](../website/README.md) from that extraction. It includes all 21 family guides, 66 sections in total and 313 internal references. With the network and JavaScript disabled, Chromium loaded all three images and navigated to Splitter at 390 px dark and 1410 px light. No broken internal links, horizontal document overflow or external requests were observed.

Linux, macOS, physical touch and pen input, and spoken screen-reader feedback remain unverified for this change.

## Follow-up from the second editor integration

The consumer used the released 0.1.0 on Windows. Its new observations refine the [previous decisions](editor-integration.md) without adding a new public API.

| Item | Decision |
| --- | --- |
| T01 · file names, unsaved marks and adjacent commands | Reuse the [fixed-width title checks](disclosure-verification.md#dynamic-titles-at-fixed-width) for invalidation. Try the development option `remeasure-on-content-change` before adding a resize workaround. Reserve the command width and focus outline in the host. Keep a narrow, dirty-title case for the next integration check. The original overlap has multiple possible causes. |
| P01 · continuous progress | Update the indicator continuously, the integer label only when it changes, and spoken announcements at meaningful milestones. In a 150% same-binary comparison, extra redraw callbacks fell from 543 to 178 and from 865 to 209 for long follow mode. Count callbacks separately from presentation. This is evidence for a host binding change. |
| A03 and S01 · text and windows | Recheck native layout near row 14,600 before assuming a constant line advance. The host observed 20 cold tool openings with child parenting in place at first visibility. Text geometry and window ownership stay with their respective engine and host. |
| D03 · control selection | A preview can switch the current file's local version with SegmentedControl while top-level tool navigation uses Tabs. The lesson uses RadioGroup for an exclusive permission value. |
