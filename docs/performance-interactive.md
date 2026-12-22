# Interactive performance after Preview 8

See the [follow-up measurements](performance-text.md) for a recheck of both p95 increases and a separate comparison of the optional rendering profile.

For a window with a scrolling list and active inputs, the latest changes saved **25% of the median time to update and paint**. For a search over 10,000 hexadecimal IDs, a three-letter miss fell from **8.76 ms to 0.43 ms**. Both changes ship in the normal source tree. Applications keep their existing Slint imports, selection code and backend options.

[Issue #668](https://github.com/recelilious/chrovelleaf/issues/668) compares [the previous implementation](https://github.com/recelilious/chrovelleaf/commit/810a1758e660c2c1bcea0d72b830694d85c1e24b) with [the measured source](https://github.com/recelilious/chrovelleaf/commit/1d5855936def34238a5b86cb5e133ba28f047a82). The measurements used a local Windows 11 x64 host, Core i7-13700KF, release MSVC builds, Slint 1.19.1 and a 1× offscreen software buffer. The root coordinated implementation and review with GPT-6.1 Sol (high) for editor and list analysis.

## Editing and scrolling

| Scenario | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Mixed window, 5 px scroll with periodic edits | 0.528 ms | **0.394 ms** | 0.711 ms | **0.586 ms** |
| Wrapped TextArea, one key per frame | 0.735 ms | **0.707 ms** | 0.843 ms | 0.802 ms |
| Single-line TextField, one key per frame | 0.447 ms | 0.451 ms | 0.509 ms | 0.546 ms |
| ListView, one whole row per frame | 0.504 ms | 0.507 ms | 0.524 ms | 0.562 ms |

Each value is the median of that statistic from seven short runs, alternating execution order. Each run measured 48 frames after eight warmups. The single-line and whole-row medians changed by less than 1%. Their p95 figures rose by about 7%. The samples do not establish a speedup in either case. These timings cover Slint event dispatch or property updates through software rendering. They exclude the compositor, physical display and native IME. See the separate [desktop input study](performance-mixed-window.md) and [presentation results](performance.md#dense-animation-on-windows).

### Why small scroll steps improved

The [mixed window](../tools/performance/ui/mixed.slint) contains eight NumberFields, eight Switches and a lazy million-row ListView. The [replay](../tools/performance/src/interactive.rs) scrolls by five logical pixels on each step. Every eight steps it selects and replaces one number, presses Return and later toggles a Switch with Space. It advances a controlled clock by 8 ms per step. Each run checks the committed values.

Only six of the 48 measured steps changed the first mounted row. Slint propagates a dirty binding before computing its new value, so the previous row-data binding read all 11 mounted rows at every step. The current [ListView](../ui/controls/list-view.slint) updates the starting **data** index on an integer change while leaving row geometry and the public indices live. New content from a notifying model still flows through its normal Slint binding.

Reads fell from **528 to 78**. An early experiment deferred the geometry as well. It obtained 66 reads but highlighted the wrong row in six frames. Slint sends a synthetic pointer move inside the wheel handler, before change handlers run. The final code resolves the destination row's enabled state during that pass. See the pinned Slint [wheel dispatch](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/input.rs#L1854-L1873) and [window traversal](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/window.rs#L861-L880). Whole-row scrolling still required 1,584 reads with 16 rows mounted.

### What changed in text editing

The [editor](../ui/controls/text-fields.slint) observes the preferred dimension of the axis it can scroll. Wrapped text no longer needs an unconstrained width measurement just to clamp a horizontal offset that cannot move. The active-axis clamp, caret handling and commit logic stay in place. The fixture seeds a constrained editor with 32 repetitions of a mixed Latin, Arabic and Chinese sentence, then alternates Latin and Chinese input.

Across the three interactive modes, all **168 pairs of RGBA frames** matched byte for byte, including warmup. Regression tests cover immediate scrolling and clicking, reversal, disabled rows, the original press on a recycled delegate, in-place edits, insertion, model shrink and restoring short text after overflow. The press test advances past Slint's 100 ms forwarding delay before moving the delegate. Native candidate windows, screen readers, Linux and macOS were not exercised in this comparison.

## Menu filtering

These are medians of 11 alternating samples of the old and new `MenuLogic` callbacks. Each side keeps a projection alive to exercise an already indexed source. The timings include filtering, building the projected model and indexing its keys. Rendering and the separately checked key lookup are outside the timed loop.

| Input | Query | Before | After |
| --- | --- | ---: | ---: |
| 6 English file names | `f` | 0.841 µs | **0.661 µs** |
| 10,000 English file names | empty | 1.219 ms | **0.986 ms** |
| 10,000 English file names | `file`, all match | 1.286 ms | **0.965 ms** |
| 10,000 English file names | `0009999`, one match | 4.244 ms | **0.433 ms** |
| 10,000 hexadecimal IDs | `zip`, no match | 8.763 ms | **0.425 ms** |
| 10,000 hexadecimal IDs | `0000000z`, no match | 7.160 ms | **0.443 ms** |
| 10,000 Chinese file names | `报告`, no match | 14.076 ms | **1.618 ms** |
| 10,000 Chinese file names | `9999`, one match | 12.184 ms | **3.587 ms** |
| 10,000 Chinese file names | `文件`, all match | 1.519 ms | **1.296 ms** |

The rebuilt archive consumer independently measured 0.482 ms for the three-letter ID miss, 1.661 ms for the Chinese miss and 3.685 ms for the Chinese four-digit match. Synthetic labels repeat fragments to different degrees. A long query in a different locale may still need ICU comparison at every position.

The [filter](../src/menus.rs) now streams the source once, holding a pending section header until a match and moving visible rows directly into the result. The source index still covers hidden keys, including duplicates. Keep the model's row notifications accurate for edits, inserts and removals.

For `en-US`, `en`, `zh-CN`, `zh`, `zh-TW`, `ja-JP` and `fr-FR`, printable ASCII excluding `=` has independent primary weights in the pinned ICU4X 2.4.0 search data. Tests inspect the packaged root and tailoring tables and compare every pair in that alphabet. The shortcut requires both the normalized query and the label to qualify. Other tags, including extensions, retain ICU matching. The default matcher uses a 4 KiB table local to the query for exact repeats of up to eight ASCII bytes or seven UTF-16 units. It checks the entire key before reuse. Tests cover collisions, decomposed accents, embedded NULs, supplementary characters and locale differences.

## Repeat the checks

Run from the checkout after fetching the pinned dependencies. Give `$archive` the path of the Cargo archive and `$stage` a new directory. The measured package SHA-256 was `378ff3d913e8e88ec2704394d90fac133aa9b05cc790d54ff78b0f1706d4a1eb`. The stock consumer passed all 19 tests. The timing pair used the same extended software profile on both sides, without a Windows swap chain.

```powershell
node tools/native-semantics/prepare.mjs extended $archive $stage --performance --fast-rendering
$manifest = "$stage/consumer/Cargo.toml"
cargo test --release --offline --manifest-path $manifest --target-dir "$stage/target" --bin chrovelleaf-performance
cargo build --release --offline --locked --manifest-path $manifest --target-dir "$stage/target" --bin chrovelleaf-performance
$exe = "$stage/target/release/chrovelleaf-performance.exe"
& $exe menu-filter
& $exe interactive mixed
& $exe interactive area
& $exe interactive field
& $exe paint listview 1000000
```

For a stock check, prepare a separate directory with `stock` and omit `--fast-rendering`. For a matched comparison, keep this checkout's probe code and prepare both source archives separately. Use separate target directories to avoid stale Cargo outputs. Supply a final directory argument to each `interactive` command for a separate untimed capture, then compare the SHA-256 of each same-numbered frame. The mixed window uses 1,000 × 680 pixels and each editor window uses 510 × 340. The byte order is premultiplied RGBA.
