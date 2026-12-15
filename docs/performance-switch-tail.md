# Windows Switch callback and desktop tails

Issue #340 follows the Windows Winit/Skia D3D12 and native UI Automation measurements from [#338](https://github.com/recelilious/chrovelleaf/issues/338) and [PR #339](https://github.com/recelilious/chrovelleaf/pull/339). Use the same audited Switch consumer, pinned Spectrum Rune comparison, archived desktop observer, window geometry and normal motion. Keep the archived applications and reports intact. Use separate fresh processes and results for instrumented runs and for uninstrumented comparisons.

## Archived tail

On the prepared arm in stress repeat 4, 156.959 ms passed between the first desktop observations of markers 87 and 91. DXGI acquired six intervening images with marker 87 and one accumulated update each. Marker 91 started posting 0.689 ms after its scheduled deadline. Its callback began 146.660 ms after posting started, the model write completed 0.448 ms later, and the marker was first visible in a desktop image 15.988 ms after the write. The next update waited 148.163 ms between post start and callback entry. The archive did not timestamp post completion or identify what the UI thread was doing during the delay.

Across the other prepared trials, the longest callback wait was 15.868 ms in the first 12-run stress block and 20.099 ms in the 12-run replication. The corresponding maxima were 1.476 ms for the six 96-control local trials and 2.123 ms for the six 96-control medium trials. These are post-start to callback-entry intervals, including updates without a desktop observation. The archived runs do not determine which OS wait or renderer operation caused the longest gap.

## Measurement contract

- Keep separate QPC endpoints for nominal deadline, producer wake, start and completion of posting, UI callback entry, model write completion, redraw entry, accessibility update, renderer stages and matched DXGI desktop image. Mark the rendering call stages and track model versions that were superseded before entering a draw. Keep DXGI observations of unchanged markers and output-wide accumulated updates in the evidence.
- Sample the benchmark's UI thread and producer CPU time. Use scheduler context switches and waits where tracing permissions permit. Record wait-chain samples or traced application spans with their actual scope if the kernel trace is unavailable. A sampled wait chain can omit unsupported waits. An elapsed span can include time blocked or preempted.
- Preserve the frozen 576-control workload of 300 global updates at 8 ms. Measure the original 96-control local and medium workloads separately, and exercise real pointer interaction, motion and UI Automation with the same candidate. Measure a combined input workload separately when available.
- Record other-process CPU load, display mode and scale for each accepted run. Preserve interrupted or occluded trials, rerun valid comparisons in a quiet guarded window, and compare CPU, distinct observations, fixed-deadline coverage and tail behavior before adopting an optimization. The desktop-image endpoint uses DXGI `LastPresentTime`. It does not measure physical scanout or photon latency.

## Instrumented rerun

The diagnostic consumer used the frozen #339 prepared sources and added QPC spans at posting return, Winit event delivery, redraw, AccessKit tree and notification work, and Skia acquire, traversal, submit and present. A separate thread sampled `GetThreadTimes` for the UI and producer threads and queried the UI thread's wait chain. The ordinary account had neither an elevated token nor membership in Performance Log Users. The diagnostic did not collect a kernel context-switch trace or user-mode stacks. Wait-chain queries succeeded in the stress scout and reported only the target thread with `WctStatusRunning`. This status does not establish that the thread was continuously scheduled. [Windows system trace permissions](https://learn.microsoft.com/windows/win32/etw/configuring-and-starting-a-systemtraceprovider-session) · [Windows wait-chain scope](https://learn.microsoft.com/windows/win32/api/wct/nf-wct-getthreadwaitchain)

In the 576-control stress scout, all 300 writes completed and 234 distinct update markers were seen. The trace found 66 write versions that were never current at draw entry. All 235 active draws entered with a pending-redraw flag. The longest post-start to callback-entry interval was 8.144 ms. Posting itself took 0.009 ms, and an already-running Winit draw overlapped 8.097 ms of the remaining interval. Skia's component traversal accounted for 6.538 ms of that inclusive draw span. The trace did not reproduce the archived 146.660 ms delay. The typical sampled CPU interval was 14.732 ms, so it was too coarse to measure CPU time within the 8.144 ms wait.

The UI and producer samples advanced 2,328.125 ms and 15.625 ms of CPU time respectively over their covered intervals. Instrumentation also ran a trace writer and waiter, and the sampled process CPU was 155.28% of one logical core versus 92.26% for the uninstrumented prepared arm in the same scout. The measured competing load was 4.20 logical core equivalents in the traced run and 3.49 in the prepared run. Use the scout to locate work on the application timeline. The tables below use uninstrumented binaries.

The 96-control local diagnostic completed all 120 writes, drew every write version and captured all 120 desktop markers. Its longest observed callback wait was 1.088 ms, with 0.971 ms overlapping a Winit draw. UI thread CPU increased by 593.750 ms over the covered samples. Producer CPU did not advance at the counter's reporting resolution. No draw in the local or stress diagnostic entered without a pending-redraw flag.

## Opaque paint experiment

The Skia traversal spans motivated a narrow speculative change. When both the source solid color and the current render state are opaque, the experiment sets the sRGB paint color directly. Gradients, translucent colors and opacity groups continue through the shader path. The diagnostic found pending invalidations at every measured draw. It did not establish a redundant native redraw that could safely be discarded. Skia's WGPU surface starts with a newly acquired buffer and passes back-buffer age zero to the renderer. Reusing a previous frame's unchanged pixels would need independent retained-surface evidence.

### Stress comparison

Four interleaved three-arm blocks used the same pinned Rune reference, frozen #339 prepared overlay and uninstrumented experiment. The host ran Windows 11 Pro build 26200 on an Intel Core i7-13700KF with an NVIDIA GeForce RTX 4070 Ti SUPER. The December 11 runs used a 2560 × 1440 output reporting 164.999 Hz through DXGI and a 1024 × 768, 96 DPI app client. The preflight host CPU readings before the desktop suite were 17% and 15%. During measurement, the measured competing load was 1.20–1.72 logical core equivalents for the #339 overlay, 2.04–2.69 for opaque paint and 1.65–2.48 for Rune. These estimates subtract app CPU from the Windows system CPU sample. They include the desktop observer, compositor and all other host activity.

| Arm | Distinct markers / scheduled writes | Markers within two refresh periods | Median process CPU, percent of one core | Median p95 / p99 deadline-to-desktop (ms) | Median maximum marker gap (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| #339 overlay | 1,141 / 1,200 | 256 | 95.02 | 18.23 / 19.01 | 18.69 |
| Opaque paint | 1,112 / 1,200 | 339 | 90.65 | 18.05 / 20.05 | 21.58 |
| Spectrum Rune | 1,120 / 1,200 | 26 | 68.17 | 23.83 / 24.57 | 18.82 |

Opaque paint used less CPU in every block. Median paired CPU fell by 3.56 percentage points. It also lost 6–10 distinct markers per block and increased paired p99 by a median 1.04 ms. The competing load differed across arms. The 2.42-point loss in total distinct observations exceeded the one-point comparability band carried forward from #339. The experiment stays outside the prepared runtime.

### Lower-load workloads

Four interleaved three-arm blocks per workload completed on the same output. The local case rotated one change among 96 controls every 24 ms. The medium case changed all 96 every 16 ms. The measured competing process load was 1.21–1.99 logical core equivalents in the local matrix and 1.13–2.03 in the medium matrix. Percentiles in each row are medians of the four per-run nearest-rank percentiles. All arms delivered every distinct marker in both workloads.

| Workload | Arm | Distinct markers / scheduled writes | Markers within two refresh periods | Median process CPU, percent of one core | Median p95 / p99 deadline-to-desktop (ms) | Median maximum marker gap (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Local | #339 overlay | 480 / 480 | 442 | 20.47 | 12.60 / 13.19 | 30.72 |
| Local | Opaque paint | 480 / 480 | 438 | 18.62 | 12.36 / 13.59 | 30.96 |
| Local | Spectrum Rune | 480 / 480 | 4 | 10.10 | 24.47 / 24.84 | 42.31 |
| Medium | #339 overlay | 600 / 600 | 561 | 23.49 | 12.51 / 14.44 | 24.85 |
| Medium | Opaque paint | 600 / 600 | 561 | 21.40 | 12.27 / 13.41 | 24.60 |
| Medium | Spectrum Rune | 600 / 600 | 4 | 14.68 | 24.41 / 24.90 | 30.09 |

### Native mixed input and regressions

A separate guarded diagnostic ran 95 application updates at 24 ms, leaving the 96th Switch for an independent native mouse press and release followed by a canceled gesture. QPC verified that the four mouse button edges fell inside the active application-write window. The two Chrovelleaf arms each completed 95/95 logical writes and saw all 95 distinct desktop markers. UI Automation read Off during the press, On after release, and On after cancellation. It observed one On property event from that Switch. The single-run dispatch-to-provider-event intervals were 4.680 ms for the #339 overlay and 19.908 ms for opaque paint. They start at Win32 release dispatch and end at UI Automation event receipt. The host busy readings at run boundaries were 2% and 10% for the #339 overlay and 14% and 3% for opaque paint.

The first Rune mixed attempt failed the foreground and visibility checks before sending input. The owned-window placement retry delivered the same input and completed 95/95 programmatic updates with all 95 markers observed. UI Automation reported the target Off throughout and received no property event, so that run has no comparable pointer-to-provider interval. The retry's host busy readings were 1% and 21% at its boundaries. All three completed mixed runs restored the cursor.

The opaque-paint candidate also passed three normal-motion pixel checks with the archived #339 calibration, three independent native UI Automation checks including 300 and 301 bulk updates, and the archived press, release, cancel and fast-click pointer comparison. The checks exercise the experimental Windows executable. Other Windows display modes, renderers, macOS, WSLg and native Linux were outside this verification.

## Evidence retention

The prepared fixture identifies itself as `01b8fe41541a-windows-overlay-v2` with Slint 1.19.1. The comparison uses Spectrum Rune `c9308560203fb134e3b0f8c1607076985829008e` and Rune `d6d04d3e64180ba34ed4a976bb5fec9ff6769ad0`. The 36 comparison reports passed the archived desktop scorer with all four blocks present for each workload. The private checkout archive `.project-local/switch-desktop-tail` retains the per-arm binary digests in the workload plans, source and build records for the diagnostic and experiment, raw timing, host-load receipts, independent replay outputs and failed attempts.

## Windows queue follow-up

The follow-up rebuilds the archived prepared consumer with diagnostic hooks. The four interleaved arms use the frozen #339 overlay, a rebuild with the diagnostic disabled, the same rebuilt executable with diagnostics enabled, and the frozen Rune reference. The rebuilt executable SHA-256 was `dfa3dbe365b4292675821958f1eb8bb4238313181574ee797e98b9cc616609f4`. The stress arm retains 576 Switches, 300 global updates at 8 ms, a 1,300 ms warmup and a 160 ms settling tail. The same observer captures the marker region. Reports separate concurrent activity from trials that start with a quiet preflight and remain within the recorded contention bound.

Each tagged update records app post start, Win32 `PostMessageW` entry and return, delivery of the corresponding Winit wake message to its thread window, and app callback entry and write completion. The diagnostic tags only the benchmark's existing wake messages through an unused Win32 message parameter. Timing spans cover the Winit message wait, redraw, timers after the user callback, Skia surface acquisition, drawing, GPU submission calls and presentation calls. The observer independently matches the first desktop image carrying each committed marker. A desktop image can be absent when a newer update replaces that state. The replay retains these misses, traces lacking a matching present-call tag and DXGI output-wide accumulation.

The non-elevated context-switch trace attempt returned Win32 error 5. The diagnostic samples the UI thread's cycle counter while a post is pending and queries its scheduler state and wait reason after 12 ms of backlog. Each query has separate QPC bounds. A waiting snapshot is evidence within the query bounds. Thread cycle deltas show progress and retain cycle units. Winit and Skia span lengths include possible blocking and preemption. A 50 ms post-to-callback wait flags new events on the scale of the historical tail. [System trace permissions](https://learn.microsoft.com/en-us/windows/win32/etw/configuring-and-starting-a-systemtraceprovider-session) · [Thread cycle counter](https://learn.microsoft.com/en-us/windows/win32/api/realtimeapiset/nf-realtimeapiset-querythreadcycletime) · [Windows thread-state query](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntquerysysteminformation)

### Reproduce

Run on Windows x86-64 in PowerShell 7 with the retained #339 archive, Rust 1.96.0 and the Cargo registry's pinned Winit 0.30.13 source. Use fresh output paths outside version control. The preparation step copies only the instrumented dependency sources and keeps their original versions. The observed executable requires the frozen Chrovelleaf package with the same Slint overrides.

```powershell
$probe = './tools/performance/switch-queue-probe'
node "$probe/prepare.mjs" $archiveRoot $winitSource $fixtureBuild
$env:STOCK_SWITCH_REVISION = '01b8fe41541a-windows-overlay-v2-queue'
cargo +1.96.0 build --offline --release --manifest-path "$fixtureBuild/Cargo.toml" --target-dir $cargoTarget
node "$probe/plan.mjs" $archiveRoot "$cargoTarget/release/slint-bench.exe" $trialPlan 4 stress
& "$probe/run.ps1" -Archive $archiveRoot -Plan $trialPlan -Results $results -Quiet
node "$probe/replay.mjs" $archiveRoot $results
node --test "$probe/replay.test.mjs"
```

Omit `-Quiet` for a cohort intended to sample concurrent activity. The runner checks the shared quota gate and acquires the project desktop mutex. Quiet mode checks for compiler processes and host CPU both before and after acquiring the mutex. Replay uses per-trial competition during the measured interval, with 20% of host CPU as the low-load bound. The archived scorer verifies executable identities, model state and DXGI chronology. The follow-up also rejects missing arms, unmatched wake messages and dropped trace records before reporting percentiles.

### Concurrent development cohort

On December 15, 2026, all 16 runs replayed in four complete blocks on the 2560 × 1440 output at 164.999 Hz, with a 1024 × 768 client at 96 DPI and normal motion. Other-process CPU during the measured intervals ranged from 4.76 to 8.12 logical core equivalents on the 24-logical-processor host. Windows build activity was visible at the group boundaries. Each arm had 1,200 completed writes.

| Arm | Distinct desktop markers | Seen within two refresh periods | Median per-run deadline-to-image p95 / p99 (ms) |
| --- | ---: | ---: | ---: |
| Archived overlay | 883 / 1,200 | 83 | 20.11 / 21.35 |
| Diagnostic rebuild, disabled | 930 / 1,200 | 71 | 20.20 / 21.85 |
| Diagnostic rebuild, enabled | 852 / 1,200 | 60 | 20.95 / 22.91 |
| Archived Rune | 1,120 / 1,200 | 47 | 23.48 / 24.12 |

The longest tagged callback wait was 15.980 ms. The app post call took 0.019 ms, Win32 post return to wake-message delivery took 15.959 ms, and wake delivery to callback entry took 0.003 ms. The preceding draw and timer spans overlapped 6.980 ms and 8.529 ms of the pending interval. The draw included 6.289 ms of Skia canvas work. The UI thread's cycle count advanced across four in-interval samples. That write did not have a matching desktop image.

Six scheduler-state queries returned in the traced runs. None completed wholly within the particular pending interval that triggered it. The query itself took 4.481 ms at the median, so those states cannot be used to identify a wait inside the measured callback tail. The standalone probe verified that the same query can observe an owned Windows thread held in a known waiting state. A different callback wait in the same run lasted 12.409 ms, including 11.993 ms inside timers after an earlier callback. Its write reached the desktop image in another 16.032 ms, including 5.020 ms after the matched present call returned.

The diagnostic enabled arm observed 78 fewer markers than its disabled counterpart under the measured load. Marker coverage and latency therefore remain separate from the timing spans used for attribution.

Across the four traced runs, all 860 recorded redraws entered with a pending redraw. All 852 observed markers had a matching present-call tag. Across the 1,200 tagged callbacks, the medians of the per-run p95 values were 6.395 ms from post start to callback, 6.378 ms from Win32 post return to wake delivery, 0.004 ms from wake delivery to callback, and 0.419 ms from callback to write completion. For the 852 observed markers, median per-run p95 from write completion to desktop image was 16.842 ms.

### High-contention repeat

A second cohort started after whole-host busy samples of 18.54% and 18.68% with no visible compiler processes. Compilation restarted during sampling. All 24 runs passed replay. All measured competing CPU values exceeded the low-load bound, at 22.53–90.50% of host capacity. The cohort used the identical binaries, output, geometry and per-block workload as the first cohort.

The third traced trial reached 90.50% competing CPU. Write 265 spent 189.871 ms from post start to callback. The post call took 0.015 ms, Win32 post return to wake delivery took 189.852 ms, and wake delivery to callback took 0.004 ms. The UI thread processed 21 earlier timer spans overlapping 159.036 ms and a draw overlapping 15.297 ms of this interval. No timed Winit message-wait span overlapped it. Across 22 scheduler snapshots wholly within the pending interval, 17 reported Running, four Ready, and one Waiting. The cycle counter advanced by 522,166,498 cycles between the first and last sample boundaries, about 6.026 ms and 189.112 ms after posting respectively. The snapshots show UI-thread progress with sampled scheduling and waiting states. They do not provide a continuous scheduling timeline or identify the waited object. [Windows thread-state values](https://learn.microsoft.com/en-us/dotnet/api/microsoft.windows.eventtracing.cpu.threadstate?view=trace-processor-dotnet-1.0)

Write 265 began posting 0.328 ms after its deadline and had no matching desktop marker. Its neighboring observed markers were 263 and 288, separated by 175.566 ms on the desktop clock. The trace arm in the same trial captured 25 of 300 writes. Across the six blocks the traced arm had 345 callbacks at or beyond the 50 ms flag, and the longest observed waits in the archived overlay and diagnostic-disabled arms were 69.332 ms and 68.799 ms. The disabled and traced arms used the same executable. Their competing load differed, and sampling on the traced arm adds work, so the difference cannot isolate a runtime effect. This new event has the historical delay's scale, and its attribution is limited to the new trial. The original 146.660 ms case still lacks wake and scheduler timestamps.

| Arm | Distinct desktop markers | Seen within two refresh periods | Median per-run deadline-to-image p95 / p99 (ms) |
| --- | ---: | ---: | ---: |
| Archived overlay | 977 / 1,800 | 59 | 31.85 / 52.91 |
| Diagnostic rebuild, disabled | 899 / 1,800 | 55 | 39.35 / 54.06 |
| Diagnostic rebuild, enabled | 849 / 1,800 | 39 | 39.03 / 60.12 |
| Archived Rune | 1,651 / 1,800 | 140 | 23.43 / 24.49 |

### Repeat after desktop queueing

Another four-block cohort qualified at preflight with whole-host busy samples of 19.85% and 18.89%. The desktop queue delayed launch and the timed runs measured 33.79–82.91% competing CPU. All 16 passed replay as high-contention observations. The runner now retests host activity after the desktop lock is acquired, which avoids launching a quiet attempt on a stale preflight.

In the second traced run, write 183 spent 218.164 ms from app post start to callback, with 218.034 ms between Win32 post return and wake delivery and 0.004 ms after wake delivery. Twenty-five earlier timer spans overlapped 184.465 ms, and a draw overlapped 15.213 ms. Twenty-four in-window scheduler snapshots recorded 20 Running, three Ready and one Waiting state. The UI cycle counter advanced by 590,837,181 cycles across the sampled boundaries. This write had no matching desktop marker. The trial measured 82.91% competing CPU and saw 21 of 300 markers. Its largest observed marker gap was 230.653 ms.

The archived and trace-disabled comparators reached maxima of 72.742 ms and 82.626 ms in this cohort. Distinct marker counts were 448/1,200 for the archived overlay, 432/1,200 for the disabled build, 434/1,200 for the traced build and 1,017/1,200 for Rune. These counts retain all completed updates. The measurements combine host contention and diagnostic overhead. The packaged runtime remains unchanged.

### Low-load availability and evidence

Two additional preflights produced no paired low-load trial. The eight-minute preflight found one eligible host sample among 502, short of the consecutive checks needed for launch. During the final seven-minute preflight, 439 samples yielded no periods at or below 20% host CPU with zero visible compiler processes. A non-foreground smoke test verified that the revised lock-entry check deferred a busy host before the fixture could start. A comparable low-load repeat remains pending when a suitable desktop and build window is available.

The follow-up replayed all 56 measured reports from the three Windows development-load cohorts. The measurement applies to the 164.999 Hz output, the frozen Skia D3D12 consumer and the archived Rune comparison. Optical timing, other output modes and other operating systems were outside the follow-up scope. The original reports, native queue traces, preflight logs, provenance and hashes remain in the ignored `.project-local/switch-desktop-tail-followup` directory.
