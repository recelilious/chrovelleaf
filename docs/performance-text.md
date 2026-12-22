# Text layout, row paint and desktop response

The [follow-up study](performance-paragraphs.md) covers editing within a single long paragraph and breaks down the Windows default presenter's p95 by stage.

[Issue #670](https://github.com/recelilious/chrovelleaf/issues/670) follows the [interactive benchmark](performance-interactive.md). This is a source build after Preview 8. These optimizations require a freshly prepared [extended workspace](extended-workspace.md#opt-in-software-rendering-and-windows-presentation) with `--fast-rendering`. The standard package, Slint imports and event handling are unchanged.

**Use paragraph reuse for a document with repeated lines or a list with recurring labels and fixed fonts.** It helped every paired run for document editing and whole-row scrolling. One long line that changes on each keystroke saw no consistent improvement. A separate Windows test measured the additional effect of the optional flip presenter.

## Update through software paint

Windows 11 x64, i7-13700KF, MSVC release, pinned Slint 1.19.1, 1×. The control used the [previous rendering code](https://github.com/recelilious/chrovelleaf/commit/6a8f0b419c7b6c3539a946a214e413768c97d167) with the same new probe. Both arms used the extended software profile. The candidate enabled paragraph reuse. Values in milliseconds are medians of per-run percentiles across 11 alternating pairs, each measuring 48 updates after eight warmups. The last column counts pairs with a lower candidate p95.

| Scenario | p50 before | p50 after | p95 before | p95 after | Lower p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| TextArea, 48 distinct paragraphs | 1.071 | **0.384** | 1.270 | **0.489** | 11/11 |
| ListView, one row per frame | 0.516 | **0.465** | 0.610 | **0.558** | 10/11 |
| TextArea, one long wrapped paragraph | 0.724 | 0.715 | 0.831 | 0.823 | 6/11 |
| TextField, one long line | 0.451 | 0.453 | 0.545 | 0.541 | 5/11 |
| Mixed window with 5 px scrolling | 0.402 | 0.398 | 0.588 | 0.574 | 5/11 |

The previous two p95 increases were rechecked first using the archived builds on either side of #669. In 11 alternating pairs the TextField moved from 0.544 to 0.534 ms, reversing the earlier direction. Whole-row scrolling rose from 0.549 to 0.588 ms. In the new comparison the row p95 fell by 8.6% against its paired control. The distributions still overlap. Comparing separate runs to claim a new record would overstate the data.

### Where the time went

- The [editor replay](../tools/performance/src/interactive.rs) alternates Latin and CJK keys in a multilingual document. Its median update before drawing fell from 0.775 to 0.128 ms. Slint normally tracks shaping per item. Editing invalidates that item. The [optional cache](../tools/native-semantics/text-cache.rs) reuses independent, unchanged plain paragraphs before breaking lines. It never splits an edited paragraph into arbitrary runs. Contextual shaping, bidirectional ordering, line breaking and the caret stay with Slint and Parley.
- The 800 × 640 [list probe](../tools/performance/src/paint.rs) still mounted 16 rows, read 1,584 rows over 48 measured steps and damaged a median 79.06% of the surface. Previously visible labels can reuse their shape across delegates. The renderer also skips a redundant vector font match when the bitmap registry is empty and Parley is enabled. Contiguous unit-step alpha masks use the same coverage rounding and blend operation. Five additional control pairs with reuse disabled gave 0.515 → 0.508 ms for rows and 1.050 → 1.048 ms for the document at p50.
- All 224 frame pairs from the four interactive replays matched in premultiplied RGBA. For rows, both captured frames (54 and 55) matched across both builds and both full and damage-based redraw. The mask test compares clipped spans to the general sampler across five opacity values, padded strides and different row positions.

## Windows desktop images

The [input probe](../tools/performance/src/input_probe.rs) posts alternating F8/F9 messages directly to its own opaque 600 × 300 window. Each winit press updates the first paragraph of a 48-paragraph TextArea and a sequence marker together. The probe matches that marker to the DXGI desktop image timestamp. This measures the native queue, model change, draw and desktop presentation. It excludes physical keyboard delay, native text entry and IME processing, panel scanout and pixel response. The offscreen replay above dispatches actual Slint editing events.

165 Hz, 1×, RTX 4070 Ti SUPER, winit software. Three short runs per cell, with the four configurations interleaved, 80 messages per run at a requested 17 ms interval. Each column reports the median of the three per-run percentiles in milliseconds. All 960 posted key sequences matched a handled press and a desktop image. DXGI reported four accumulated extra desktop updates across the runs. No marker was unreadable or lost to a window position change.

| Rendering | Presentation | Post to image p50 | Post to image p95 | Range of run p95 |
| --- | --- | ---: | ---: | ---: |
| Previous | Default | 6.219 | 11.506 | 11.291–12.178 |
| Candidate with reuse | Default | 5.172 | 12.357 | 7.610–12.797 |
| Previous | Flip | 5.763 | 8.400 | 8.387–8.482 |
| Candidate with reuse | Flip | **4.959** | **7.804** | 7.767–7.836 |

The default path's median improved while its p95 rose. Flip had the most consistent tail here. Under the same flip presenter the candidate reduced p95 by 7.1%. Switching both rendering and presentation reduced p95 by 32.2% versus the previous default. Flip uses extra buffers, full CPU redraw and a full upload. Keep it optional and measure on the intended window. The library does not change event order, enable a continuous redraw loop or opt users into flip.

## Reproduce

Follow the [build instructions](performance-interactive.md#repeat-the-checks) with this checkout and a new output directory. To build the control, use the previous checkout's preparation tools with this checkout's `tools/performance` fixture. Keep the same dependencies, fonts, scale and release flags. Pass a capture directory as the final argument in a separate untimed run to compare pixels.

```powershell
$env:CHROVELLEAF_REUSE_TEXT = '1'
cargo test --release --offline --locked --manifest-path $manifest --target-dir "$stage/target" -p i-slint-renderer-software --lib chrovelleaf_fast_paint_tests
cargo test --release --offline --locked --manifest-path $manifest --target-dir "$stage/target" --bin chrovelleaf-performance
foreach ($mode in 'document','area','field','mixed') { & $exe interactive $mode }
& $exe paint listview 1000000
& $exe paint listview-full 1000000

$env:SLINT_SCALE_FACTOR = '1'
$env:CHROVELLEAF_INPUT_DOCUMENT = '1'
foreach ($flip in $false,$true) {
    & ./tools/performance/run-presentation.ps1 -Program $exe -ArgumentList @('input','80','17') -Flip:$flip
}
```

The presentation script holds the project desktop lock and verifies requested flip activation. Use a fresh shell without the opt-in variables for the ordinary workload. No Linux, macOS, hardware keyboard, native IME or additional monitor was tested in this comparison. The project root implemented the changes and used GPT-6.1 Sol (high) for independent row-paint and desktop-latency analysis.
