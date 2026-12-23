# CPU, allocations and p99 under dense updates

[Issue #680](https://github.com/recelilious/chrovelleaf/issues/680) compares the [previous implementation](https://github.com/recelilious/chrovelleaf/commit/26417be2e24b818fed35cbfcb6ccc99ed536839e) with the new `--fast-rendering` profile. The biggest win came from recycling property dependency storage. **Full redraw was faster when all 8,192 Dividers changed color.** Keep normal damage tracking for sparse application windows.

## Results

Windows 11 x64, i7-13700KF, MSVC release, Slint 1.19.1 software, 1×. Each pair used the same [offscreen harness](../tools/performance/src/hot_path.rs), eight warmups and 192 measured updates per build. The second pair reversed build order. Times are milliseconds. Each cell lists before → after.

| Workload | Mean CPU ms/frame | Rust calls/frame | Wall p99 A | Wall p99 B |
| --- | ---: | ---: | ---: | ---: |
| 8,192 Dividers, tracked damage | 6.266 → **5.452** | 40,995 → **17** | 7.545 → **5.849** | 10.675 → **9.594** |
| 8,192 Dividers, full redraw | 3.581 → **2.686** | 32,793 → **15** | 4.399 → **3.203** | 4.784 → **3.133** |
| 48-paragraph TextArea, tracked damage | 0.244 → 0.244 | 168.12 → **92.12** | 0.410 → **0.377** | 0.415 → **0.398** |

- **CPU** is the calling thread's cumulative kernel and user time from GetThreadTimes divided by sample count, averaged across both batches. It includes measurement bookkeeping. The timer is coarse for short documents. The mean of the two per-run median QueryThreadCycleTime deltas fell from 20.76 to 17.48 million cycles for tracked Dividers, 11.96 to 8.99 million for full redraw and 0.835 to 0.825 million for documents.
- **Rust calls** count successful alloc, alloc_zeroed and realloc requests on the measured thread, including those in dependencies. The optional allocator forwards to System. It excludes frees, OS and driver allocations and the harness's result processing. These counts do not measure peak memory. Both builds used the counter.
- **Wall p99** spans the property update through the end of software paint. Nearest rank selects the 191st of 192 sorted times. These short runs exclude event dispatch, display submission and composition. The tracked path still exceeded 8.33 ms at p99 in B. Neither mode establishes a physical refresh rate.

The 1,000 × 640 scene flips one shared phase bound to 8,192 real public Divider instances. The setter itself allocated zero times on both builds. Most of the work was deferred to drawing. Setter medians for tracked frames were 0.089 → 0.088 and 0.163 → 0.162 ms. Slint marked 488,070 of 640,000 pixels for redraw, leaving little work for culling to save. The document case changes a three-digit prefix at 600 × 300. Each update still made three allocation requests before drawing. The 76 saved calls were in the paint phase.

## Implementation and limits

The [Slint core patch](../tools/native-semantics/fast-bindings.mjs) clears old subscriptions in their original order. It runs each dependency destructor at the pinned address and recycles only [uninitialized storage](../tools/native-semantics/fast-bindings.rs). New nodes get fresh links and owners. Nested evaluations can borrow spare blocks. The pool is thread-local and bounded at 32,768 blocks during evaluation. Excess blocks are released on scope exit, with at most 256 retained after the outer evaluation. Its vector can keep up to 256 KiB of pointer storage on x64. Overflow and unavailable thread-local storage use normal allocation and destruction. The original object layouts and dependency notifications remain intact.

The partial renderer uses its translation shortcut for the visibility check as well as the initial bounds pass. The software text path avoids a duplicate vector font lookup when no bitmap font is registered, and checks for color layers once per vector font. The bitmap and non-Parley paths keep their existing logic.

## Optional smaller DXGI updates

For `flip-dirty` and `flip-warp`, set `CHROVELLEAF_TIGHT_DAMAGE=1` to compare the largest recurring physical damage rectangle against its last pixels. This can keep up to 512 KiB of extra pixel history per window. Leave it unset for sensitive content. A missing or changed rectangle resets the comparison. The initial update, invalidation and device replacement retain a conservative upload. The check uses the final pixels, so glyph overhangs and caret changes need no heuristic bounds.

**This narrows presentation damage only.** The offscreen TextArea's median software damage remained 88,844 pixels. In the separate Windows marker workload, which also changes a Divider and a sequence marker, median uploaded pixels fell from 92,268 to 3,501. All 320 markers matched in two reversed-order pairs of 80 updates per build at 165 Hz. This option stays off by default because less traffic did not reliably save time.

| WARP interval | A, before → after | B, before → after |
| --- | ---: | ---: |
| Render plus submission p50 | 0.574 → 0.779 | 0.576 → 0.577 |
| Posted message to desktop image p95 | 8.906 → 10.389 | 8.765 → 8.488 |

The desktop comparison used the previous trace executable and a candidate with allocation instrumentation, so these times include build and scheduling effects. The algorithm was tested before separating its activation switch. Separate final on/off checks reproduced the smaller upload and matching pixels. No change to default Windows submission, input handling or frame scheduling was made.

## Verification and reproduction

1. Prepare fresh workspaces with `node tools/native-semantics/prepare.mjs extended $archive $stage --performance --fast-rendering --incremental-text`. Use the current performance fixture on both revisions, keeping each revision's own vendored sources. For the earlier revision, copy the current fixture's Cargo.toml hot-path feature line, src/main.rs and src/hot_path.rs into the relocated consumer. Preserve its relative dependency paths.
2. Run the commands below on Windows. Reverse the order of the two executables for the second pair. For image comparisons, append a unique directory to each command and use `document-full` as the document reference. Ignore timings in capture mode.
3. For the separate desktop check use the [document trace setup](performance-document-tail.md#reproduce) with WARP, testing the damage switch on and off. Keep the desktop wrapper and check the activation message.

```powershell
$manifest = "$stage/consumer/Cargo.toml"
$env:CHROVELLEAF_REUSE_TEXT = '1'
$env:CHROVELLEAF_REUSE_RUNS = '1'
cargo build --release --offline --manifest-path $manifest --target-dir "$stage/target" --features hot-path --bin chrovelleaf-performance
$exe = "$stage/target/release/chrovelleaf-performance.exe"
foreach ($case in 'population', 'population-full', 'document') { & $exe hot $case }
cargo test --release --offline --manifest-path $manifest --target-dir "$stage/target" --features hot-path --bin chrovelleaf-performance -- paint:: interactive::
node --test tools/native-semantics/composition.test.mjs
```

Eight frames per workload matched both the previous implementation and forced full repaint byte for byte. A separate 18-update desktop probe matched every full CPU image hash and replayed the damage boxes. The final switch check matched five more on/off frames. Ten tests covered nested subscriptions, overflow and shrinking from 32,770 dependencies, visibility, text edits, scaling, scrolling and selection. Other desktops, actual IME, hardware keyboard latency and prolonged loads were outside the check.

The root implemented and tested the changes. GPT-6.1 Sol (high) reviewed the partial renderer and allocation lifetime.
