# Whole-row scrolling and Windows presentation deadlines

[Issue #674](https://github.com/recelilious/chrovelleaf/issues/674) follows the [long paragraph study](performance-paragraphs.md). Whole-row scrolling now takes less time with the incremental text profile than either control in this comparison. **The default Windows presenter did not consistently meet 8.33 ms.** Two experiments stayed in the development probe. The application presenter and input scheduling are unchanged.

## ListView

Windows 11 x64, i7-13700KF, MSVC release, Slint 1.19.1, 1× software rendering. Nine groups rotated through three builds. Each run moved the million-row list by one row per step, with eight warmups and 48 measured frames. The table gives medians of the per-run percentiles, in milliseconds.

| Build | Update and paint p50 | Update and paint p95 | Paint p50 |
| --- | ---: | ---: | ---: |
| [Fast profile without incremental text](https://github.com/recelilious/chrovelleaf/commit/25d3f7f62aa5b2668a2b638efb9699f1c1c2ec7c) | 0.4609 | 0.5527 | 0.4594 |
| [Previous incremental profile](https://github.com/recelilious/chrovelleaf/commit/9a40a7c65821f740533d67c5ab55c215e8405269) | 0.4612 | 0.5381 | 0.4600 |
| Incremental profile with frame-local ellipsis reuse | **0.4259** | **0.5056** | **0.4249** |

The previous 0.008 ms gap nearly disappeared on recheck. The new build reduced p50 by 7.7% and p95 by 6.0% against the previous incremental build. It improved p50 in all nine groups and p95 in eight. All three builds kept 16 mounted rows, 1,584 model reads per run and a median 79.06% damaged area.

Slint's `textlayout/sharedparley/layout.rs` shapes a standalone ellipsis for an elidable label with a width constraint, even when the label fits. Whole-row changes repeatedly invalidate these labels. The [incremental profile](../tools/native-semantics/paragraph-runs.mjs) retains the last standalone glyph and font within the font context. Every hit requires identical shaping parameters. Frame start and font registration resets clear the entry. Width, direction, alignment, truncation and positioning still use each current layout. No row text is stored by this change.

Both saved row frames (54 and 55) matched across all three builds and both full and partial redraw. All 56 mixed-window frames matched the prior incremental build. Six interactive tests passed, including a check of actual elision in English, Arabic and Chinese. The test compares an isolated label with the same label following a narrower neighbor at 12, 18 and 31 px.

## Windows default presentation

The 165 Hz desktop's refresh interval is about 6.06 ms. We kept the [48-paragraph marker workload](performance-paragraphs.md#why-the-previous-windows-p95-rose), 600 × 300 opaque window, RTX 4070 Ti SUPER and requested 17 ms input spacing. Each pair alternated execution order. Every run used 80 directed Win32 key messages. The table shows **each run's p95** and the total number of individual events exceeding 8.33 ms. The deadline is checked independently for each interval.

| Trial | Post to desktop p95 (ms) | Over budget | Present return to desktop p95 (ms) | Over budget |
| --- | --- | ---: | --- | ---: |
| Original, flush control | 8.505 / 7.261 / 12.805 | 44/240 | 7.816 / 6.588 / 12.037 | 37/240 |
| Explicit GDI flush | 10.771 / 11.502 / 9.704 | 30/240 | 8.708 / 10.787 / 9.017 | 24/240 |
| Original, rectangle control | 13.086 / 12.388 | 44/160 | 11.729 / 11.750 | 38/160 |
| One bounding rectangle | 13.671 / 12.713 | 82/160 | 12.895 / 11.558 | 71/160 |

- **GDI flush.** The probe called `GdiFlush` immediately after the last softbuffer submission. Its duration stays inside the post-return interval. The call cost 0.0034 ms at pooled p95. Pooling all messages reduced end-to-end p95 from 12.022 to 11.246 ms, driven by one unusually slow control run. Two of three paired p95s worsened and none of the flush runs met the deadline.
- **Combined damage.** On an age-one buffer, the probe submitted one bounding rectangle in place of three damaged areas. This increased the copy from 92,268 to 141,120 pixels per update. Both end-to-end p95s worsened. The pooled submission call p95 rose from 0.077 to 0.085 ms.
- **Interpretation.** Only one of five control runs met the end-to-end target, and two met it for the post-return interval alone. All 800 input markers matched desktop images. No accumulated extra desktop updates, unreadable markers or window-position mismatches were recorded. The experiments do not isolate the compositor, display driver or DXGI sampling individually. They exclude physical keyboard latency, IME, scanout and panel response. No Linux, macOS or other monitor was measured.

## Reproduce

Follow the [preparation and trace instructions](performance-paragraphs.md#reproduce). For ListView, use `--fast-rendering` with `CHROVELLEAF_REUSE_TEXT=1` across builds and add `--incremental-text` with `CHROVELLEAF_REUSE_RUNS=1` for both incremental builds. Run `paint listview 1000000` for timings and use a separate directory argument for captures. Compare with `paint listview-full 1000000`. Run the consumer tests with the `interactive::tests` filter.

For Windows, instrument a disposable performance workspace before building. Use the same executable within each pair, leave flip unset, and set only one of the following switches before a run. Clear both for each control. The switches exist only in the [instrumented backend](../tools/performance/trace-softbuffer.mjs).

| Environment variable | Effect when set to 1 |
| --- | --- |
| `CHROVELLEAF_TRACE_FLUSH` | Flush the presenting thread's GDI batch after the normal present call. |
| `CHROVELLEAF_TRACE_UNION` | Submit the enclosing rectangle on retained buffers with multiple damage rectangles. |

The [trace analyzer](../tools/performance/analyze-softbuffer.mjs) accepts old and new traces and reports the deadline misses, damage counts and copied pixels when available. The project root handled implementation and review with GPT-6.1 Sol (high) for independent analysis of the Windows presenter.
