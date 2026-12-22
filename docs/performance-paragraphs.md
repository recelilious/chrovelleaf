# Editing one long paragraph

The [follow-up study](performance-deadlines.md) addresses the whole-row scrolling cost and checks Windows presentation against an 8.33 ms deadline.

[Issue #672](https://github.com/recelilious/chrovelleaf/issues/672) follows the [multi-paragraph study](performance-text.md). A 48-paragraph document can reuse unchanged paragraphs, but even one keystroke invalidates the edited paragraph. This optional source build reuses work inside that paragraph.

**For mixed scripts, the 8,448-character edit and redraw fell from 2.49 to 1.87 ms at p50.** All seven paired runs improved at both p50 and p95. The optional build is most useful for text-heavy applications. Standard packages and existing fast-rendering builds keep their original dependencies and behavior.

## Editing through paint

Windows 11 x64, i7-13700KF, MSVC release, Slint 1.19.1 software at 1×. The [control](https://github.com/recelilious/chrovelleaf/commit/25d3f7f62aa5b2668a2b638efb9699f1c1c2ec7c) and candidate used identical [replay code](../tools/performance/src/interactive.rs), the fast-rendering profile and paragraph reuse. Only the candidate added incremental text and run reuse. Values are medians of per-run percentiles in milliseconds across seven pairs in alternating order. Each run measured 48 steps after eight warmups.

| Scenario | p50 before | p50 after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| 8,448 characters, one wrapped multilingual paragraph | 2.490 | **1.870** | 2.694 | **2.074** |
| 8,200 printable ASCII characters, one line | 1.430 | **1.241** | 1.570 | **1.370** |
| Original multilingual TextField | 0.456 | **0.345** | 0.569 | **0.416** |
| Original wrapped TextArea | 0.708 | **0.600** | 0.799 | **0.687** |
| 48 separate paragraphs | 0.393 | 0.387 | 0.478 | 0.466 |
| Whole-row scrolling | 0.456 | 0.464 | 0.525 | 0.535 |

The long multilingual input mixes Latin, Arabic and CJK text. Its median update before paint fell from 2.148 to 1.519 ms. The ASCII replay edits both ends and includes kerning pairs and potential ligatures. The two original replays use 1,408 characters. Whole-row p50 rose by 0.008 ms and improved in only one of seven pairs. Its p95 moved in both directions. For list-heavy windows, keep the previous profile unless the gains on your editing workload justify the cost.

### What is reused

The [run cache](../tools/native-semantics/paragraph-runs.rs) compares the new text with the last eligible input to a shaper. Parley still analyzes the full paragraph, resolves direction and scripts, selects fonts and constructs the current layout. Only complete font runs in identical text or safely inside a shared prefix or suffix can reuse glyphs. The [adapter](../tools/native-semantics/paragraph-runs.mjs) checks run length, font instance, synthesis, size, script, direction, language, features and variations. HarfRust 0.12.0 reads five Unicode scalars on each side of a run. The 20-byte margin on the edited side covers even four-byte scalars. Source ranges, clusters, style indices, lines and selection use the current input.

A changed single run always shapes as a whole. For a single style of printable ASCII with no inline boxes, the [selector](../tools/native-semantics/ascii-selector.rs) resolves each distinct character once per segment. This preserves contextual substitutions and kerning. We discarded an experimental splice because the pinned HarfRust `src/hb/buffer.rs` can skip safety flags for explicit spans over 255 glyphs. An apparently safe boundary cannot rule out a longer font rule.

All 224 corresponding frames in the four single-paragraph replays matched byte for byte in premultiplied RGBA. Verification mode also compared reusable glyph IDs, cluster indices, offsets and advances with fresh shaping. It has no role in timed runs. The project root handled implementation and review with GPT-6.2 Sol (high) for shaping safety and GPT-6.1 Sol (high) for desktop timing analysis.

## Why the previous Windows p95 rose

The earlier 165 Hz default-presenter study measured three batches of 80 keys per build. Its median of three batch p95s rose from **11.506 to 12.357 ms**. Individual changes were −3.680, +0.180 and +1.292 ms. Pooling the same 240 observations per build gives **12.178 to 11.501 ms** at p95. Those summaries answer different questions. Model update to image exceeded two refresh periods in 11 control events and nine candidate events. The earlier increase does not establish a repeatable regression.

One additional instrumented pair repeated the same 48-paragraph marker workload at 17 ms requested spacing. This keeps the desktop workload comparable to the earlier data. Only short paragraphs are updated here. The new long-run optimization does not apply. All 160 markers matched with zero accumulated extra updates.

| Native queue to desktop, ms | Control p50 | Candidate p50 | Control p95 | Candidate p95 |
| --- | ---: | ---: | ---: | ---: |
| Post to desktop image | 4.624 | 4.732 | 9.707 | 8.921 |
| Model update to renderer entry | 0.022 | 0.024 | 0.035 | 0.031 |
| Renderer entry to submission | 0.526 | 0.540 | 0.615 | 0.596 |
| Softbuffer presentation call | 0.067 | 0.068 | 0.157 | 0.108 |
| Return to DXGI desktop timestamp | 3.810 | 4.015 | 8.945 | 8.216 |

Percentiles of separate stages do not add. On the actual candidate p95 event, 8.216 of 8.921 ms elapsed after presentation returned. The prior p95 event spent 8.945 of 9.707 ms there. The slowest candidate event also had a 2.428 ms first-key dispatch delay. Most of the tail is downstream of the application call and consistent with waiting for additional refresh intervals. These timestamps cannot distinguish individual compositor, driver and capture effects. Software presentation returning does not prove composition has already started. There is no evidence here for changing Windows scheduling or the default presenter.

## Reproduce

Use a new workspace per variant. Follow the [profile instructions](extended-workspace.md#incremental-text) and [benchmark setup](performance-interactive.md#repeat-the-checks). Use the same application fixture for both, omitting `--incremental-text` for the control. For the desktop breakdown only, run `node tools/performance/trace-softbuffer.mjs $stage` **before compilation** in a disposable Windows performance workspace. This adds development-only timestamps to the default software backend. It changes the prepared source digest. Keep it out of release workspaces.

```powershell
$env:CHROVELLEAF_REUSE_TEXT = '1'
$env:CHROVELLEAF_REUSE_RUNS = '1'
foreach ($mode in 'long','latin','field','area','document') { & $exe interactive $mode }
& $exe paint listview 1000000
$env:CHROVELLEAF_VERIFY_RUNS = '1'
& $exe interactive long
cargo test --release --offline --locked --manifest-path $manifest --target-dir "$stage/target" --bin chrovelleaf-performance
$env:CHROVELLEAF_VERIFY_RUNS = $null

# Windows only, on one unrotated 1x display, in a clean shell without flip.
$env:SLINT_SCALE_FACTOR = '1'
$env:CHROVELLEAF_INPUT_DOCUMENT = '1'
$env:CHROVELLEAF_TRACE_INPUT = '1'
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('input','80','17') 2> "$stage/paint.txt" |
    Set-Content -Encoding utf8NoBOM "$stage/desktop.json"
node tools/performance/analyze-softbuffer.mjs "$stage/desktop.json" "$stage/paint.txt"
```

The two probes measure different paths. The desktop probe uses directed Win32 messages and software rendering, with a sequence marker in the same frame as the model update. Linux, macOS, hardware keyboards, native IME, optical latency and alternate monitor modes were outside this check.
