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

## Reproduce the library checks

Run the [masked and scroll checks](editor-c03-c05.md#focused-checks) as needed. The input changes in this round use the following focused commands and the Windows desktop procedures above.

```powershell
cargo run --locked --manifest-path examples/disclosure/Cargo.toml -- --tabs-dynamic-titles
cargo test --locked --manifest-path examples/splitter/Cargo.toml --no-default-features logical_drag_and_rollback
cargo run --locked --manifest-path examples/text-fields/Cargo.toml --no-default-features --features fixture -- --password-isolated
node tools/check-release-api.mjs --baseline 0e41f219
```

The editor copy and application traces stay local. New Linux, macOS, hardware touch and pen, mixed-monitor DPI transitions, spoken screen-reader feedback and GPU checks remain outstanding. No network model or user credentials were needed.
