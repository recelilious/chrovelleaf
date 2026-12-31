# 0.1.2 native editor integration

This is a development check on Windows 11 x64 with Slint 1.19.1, winit 0.30.13 and software rendering. The archive came from `414c7a5f48cd61084aae275b43491e8dd3eb1a83`. Its 220 files passed the package audit. SHA-256 `8be45b043a6771158efff7f9f8be2076d5c16799d73f00ebb21c7e40957a64a2`. The frozen 0.1.1 package remains at `c9bba545`.

Two separate exports of the same 0.8.0 desktop editor were built locally in release mode. The baseline used the vendored 0.1.0 archive. In the adapted copy the build dependency and optional runtime features resolved to the same extracted development package. Both builds used locked, offline Cargo inputs. No other crate version changed. The [compatibility comparison](../tools/check-release-api.mjs) retained 323 Slint exports, 5,273 existing signatures and 17 feature entries from `0e41f219`.

## Narrow file header

A fixed 323 px slot reserved 4 px on each side. The editor opted into [dynamic title measurement](disclosure-contract.md#titles-that-change-at-a-fixed-width) and removed its 1 px, 24 ms resize cycle. Place the unsaved mark ahead of the filename to keep it visible when the picker elides a long path. Keep adjacent Close and Search controls outside the clipping rectangle.

The previous logic chose the correct header but lost keyboard focus twice on consecutive collapses. Replacing the whole model could finish an old focus scan after the picker became visible. Hidden delegates now ignore those requests. Focus follows the visible header on opt-in transitions when the header already owned focus. A focused draft stays in the editor.

At each of 100%, 125% and 150% the real window passed five consecutive states. The test used Slint window events for keyboard and pointer routing, held the number of files at three, changed a sibling key and alternated compact strip, picker, strip, picker and strip. The selected file key, draft bytes, visible header focus and command clearance held in all 15 states. The [focused fixture](../examples/disclosure/src/tabs_overflow.rs) covers both densities, in-place changes, model replacement, font changes, manual navigation and silent callbacks.

## Five capabilities in the application

- [TreeView](tables-contract.md) uses the existing key index, native row decorations, original hierarchy, a visual indentation cap and a passive scroll hint. The host no longer repeats the row geometry to paint file state. Six sample rows were realized. The earlier [million-row results](editor-p1-verification.md) cover the virtualized implementation separately.
- [Splitter](splitter.md) drives width and height handles. The host retains docking and keyboard shortcuts. In the editor Right grew the left pane and Left grew the right pane by 10 px in their respective directions. Space reset both sizes and Escape or Return restored editor focus. The separate native fixture checked both axes.
- [Search descriptions](collections.md#highlight-search-results) used literal UTF-8 spans and a single formatted line. The sample found 90 Chinese hits, supplied 90 ranges and opened the first hit once at the expected byte length. Search and extension lists use the built-in passive indicator. The extension screens were compiled, without repeating their full application workflow.
- [Masked entry](text-fields-contract.md#masked-entry) replaced the custom API field. At all three scales Windows UI Automation reported a password editor named API key and only nine mask glyphs via ValuePattern and TextPattern. Switching away cleared the synthetic value. The application owns storage and clearing.

## Input boundaries

The [masked IME driver](editor-c03-c05.md#focused-checks) observed real Microsoft Pinyin preedit through winit, canceled on Escape with zero edits, then committed one two-character edit. Value and text patterns exposed only mask glyphs. Focus, layout and clipboard checks passed. The candidate popup could not be located independently via UI Automation, so its placement remains unverified.

The [Windows capture check](splitter.md#interrupted-windows-capture) interrupted a live drag while the window remained foreground. A move callback reported 216 px, followed by rollback to 176 px with no commit. UI Automation confirmed the restored value. Two subsequent outside releases committed once each. Initialize the existing Windows capture hook after winit supplies the native window.

## Short performance control

Use two release binaries from the same application revision, one per dependency configuration. Run the same full follow-edit sequence over 1,200 extra rows at 1350 × 850 and 100% scale in A/B/B/A order. During insertion take the first redraw of each new progress value. Compute intervals within a run and pool the two runs per version for nearest-rank percentiles. Dispatch duration measures the synchronous redraw handler. Completion intervals use the redraw start plus dispatch duration. Neither timestamp measures physical display.

| Insertion metric | 0.1.0 | 0.1.2 development |
| --- | ---: | ---: |
| Progress changes per second across runs | 60.03 / 60.01 | 60.02 / 60.02 |
| Intervals sampled | 521 | 522 |
| Redraw start interval P95 / P99, ms | 18.038 / 19.388 | 17.916 / 19.366 |
| Redraw handler duration P95 / P99, ms | 3.496 / 4.066 | 3.391 / 4.162 |
| Handler completion interval P95 / P99, ms | 19.090 / 19.906 | 19.116 / 20.735 |
| Redraw start intervals over 20 ms | 2 | 4 |
| Completion intervals over 25 ms | 0 | 0 |

All four runs reached the expected edited content and released the edit lock. The 0.829 ms increase in completion P99 is worth tracking. The longest new start interval was 22.538 ms with adjacent handler durations of 1.095 and 3.326 ms. These short traces cannot attribute the longer gaps to a particular component or establish a timing guarantee. Retain the four traces for the next comparable workload.

### Completion interval follow-up

Issue [#776](https://github.com/recelilious/chrovelleaf/issues/776) reuses the four original traces and adds four runs in reverse order. A is the same 0.1.0 executable and B the same 0.1.2 executable as above. Both used the original full insertion workload, renderer, scale, size and desktop lease. Each run verified the final document and release of the edit lock. No executable was rebuilt.

| Run order | Intervals A / B | A completion P99 | B completion P99 | B minus A |
| --- | ---: | ---: | ---: | ---: |
| Original A B B A | 521 / 522 | 19.906 ms | 20.735 ms | +0.829 ms |
| Reversed B A A B | 522 / 522 | 20.353 ms | 20.253 ms | −0.100 ms |
| All eight runs | 1,043 / 1,044 | 20.119 ms | 20.380 ms | +0.261 ms |

The original increase did not repeat. Across all runs the redraw start interval P99 was 19.294 / 19.232 ms and the handler duration P95 was 3.516 / 3.505 ms. Two tail measurements were higher in B. Handler duration P99 was 4.079 / 4.305 ms and 12 / 20 completion intervals exceeded 20 ms. Neither build exceeded 25 ms between completions. The comparison covers the complete application integration, including its host bindings. These short runs cannot exclude a smaller change in tail cost.

#### Where the time went

Within each original group, the sixth longest interval determined P99. For each pair of consecutive changed values, the completion interval equals the start interval plus the current dispatch duration minus the previous one. Apply this identity to individual pairs before ranking. The two percentile samples occurred at different edit positions.

| Original P99 sample | Start interval | Previous handler | Current handler | Completion interval |
| --- | ---: | ---: | ---: | ---: |
| A, 140 marked bytes | 18.045 ms | 0.672 ms | 2.533 ms | 19.906 ms |
| B, 124 marked bytes | 20.520 ms | 1.600 ms | 1.815 ms | 20.735 ms |

For the B sample, consecutive application ticks started 16.619 ms apart. Tick duration increased by 0.409 ms. Time from tick completion to the sampled redraw grew from 0.571 to 4.063 ms. Together these yield 20.520 ms, with another 0.215 ms from the change in handler duration. The next start interval was 13.129 ms. At the same 123 to 124 byte transition in the three other B runs the completion intervals were 16.493, 16.188 and 16.796 ms. The trace cannot identify what ran between the tick and the redraw.

The redraw timestamp is sampled inside winit dispatch. Adding the full dispatch duration is a completion estimate that includes a small callback entry offset. Keep the original estimator for comparison. The evidence favors run variation for the original 0.829 ms. Leave timing, animation and rendering unchanged. If another workload shows a consistent difference, compare the same text transition and capture handler CPU time separately from elapsed time.

## Reproduce the library checks

Run the [masked and scroll checks](editor-c03-c05.md#focused-checks) as needed. The input changes in this round use the following focused commands and the Windows desktop procedures above.

```powershell
cargo run --locked --manifest-path examples/disclosure/Cargo.toml -- --tabs-dynamic-titles
cargo test --locked --manifest-path examples/splitter/Cargo.toml --no-default-features logical_drag_and_rollback
cargo run --locked --manifest-path examples/text-fields/Cargo.toml --no-default-features --features fixture -- --password-isolated
node tools/check-release-api.mjs --baseline 0e41f219
```

The editor copy and application traces stay local. New Linux, macOS, hardware touch and pen, mixed-monitor DPI transitions, spoken screen-reader feedback and GPU checks remain outstanding. No network model or user credentials were needed.

## Fieldnotes editor lab

[PR #781](https://github.com/recelilious/chrovelleaf/pull/781) adds two optional exercises to the [packaged project](two-files/README.md#run-it). The 231-file development archive at `ea24688ced05591c19244416e13b993367db663d` passed the package audit. Its SHA-256 is `3eeafd1eb8893438dac94f2fe31e2fc4913013c4af9e25154157af666353bf0a`. The frozen 0.1.1 handoff is separate.

On Windows 11 x64, extract the archive into a fresh directory and follow the preparation steps. Use the locked Cargo cache, Slint 1.19.1 and winit 0.30.13 with software rendering. Run these checks sequentially from `target/two-files` with fresh output paths.

```sh
cargo tree --locked --offline -i chrovelleaf
cargo build --locked --offline --features editor-lab --bins
cargo run --locked --offline --features editor-lab --bin editor-lab -- updates --verify updates-check
cargo run --locked --offline --features editor-lab --bin editor-lab -- choices --verify choices-check
cargo run --locked --offline -- --verify original-check
```

| Exercise | Observed result |
| --- | --- |
| [Live updates](two-files/updates.md) | The fixed 8-second clock yielded 500 fractional writes, 100 integer labels and 3 status messages. Pause, resume, restart and completion passed. The 14,600-row model needed 7 realized slots at the midpoint and 14 reads through capture. The remaining 250 synchronous progress steps made no additional model reads before returning to the event loop. |
| [Control choices](two-files/choices.md) | Slint key events selected `theme.txt`, Changes, Read and line numbers. No request ran before Enter. One Read receipt denied the edit. Direct callback checks covered Chat and two Edit requests with one append, preserving the saved version and the other file. |
| Default editor | The command without the feature selected the original binary. The edit target, keyboard focus, background switch and request checks passed. All three existing captures and both exercise captures matched the packaged PNGs byte for byte at 1×. |
| Offline and agent guides | The unpacked reader included both exercises, all five images and their sources. Its 78 sections passed 355 internal link checks. The generated `llms.txt` linked both development guides separately from the public release. |

Library code, default editor sources and dependency locks stayed unchanged. Counts describe work in this example. This check did not repeat frame timing benchmarks, measure spoken output, test a GPU or run the new exercises on Linux or macOS.
