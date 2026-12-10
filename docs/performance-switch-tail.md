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
