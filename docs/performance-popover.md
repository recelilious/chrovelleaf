# Windows Popover presentation benchmark

Issue #227 measures a downstream winit/software window that imports Popover and Button from the audited package. The stock build uses the ordinary paint-only exit sampler. The prepared build takes the same archive through the documented Slint 1.19.1 pointer-gate preparation and uses the extended Popover's live exit. Run nominal and explicit reduced-motion profiles separately. The native profiles leave the release animation speed and normal token values intact. The pinned S2 `src/Popover.tsx` sets a 200 ms opacity and translation transition with a 4 px offset and excludes the exiting panel from pointer input. The native transition uses `SpectrumOverlayTokens.anchor-duration` in `ui/overlays/layer.slint`. [Pinned S2 Popover](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [Prepared runtime](popover-general-hit-testing.md)

## Workload contract

Use a dedicated 640 × 440 logical-pixel client in the foreground on the selected Win32 output. The fixture directs Slint window events only to that window. A real Button opens the Popover. A second background Button overlaps a real child Button inside the panel. While open, the child receives the click. During exit, the underlying Button receives a click at the same coordinates and changes a swatch in the Popover. The prepared build must show the swatch change during exit. The stock retained paint keeps its original swatch until dismissal or reentry. Escape dismisses through the Popover's input handler and its callback records the reason. After one full exit, open again, dismiss and reopen while opacity is strictly between zero and one. The reopened child must receive a click. Close and settle before ending the sample. In reduced motion, the same sequence reopens a fully closed panel.

Warm up each fresh process. Run several bounded trials per runtime and profile, with idle counters sampled separately before constructing the capture worker. Record the Windows display mode reported by both winit and DXGI, client DPI and physical size, the capture eligibility checks, process CPU and memory, and competing host load. Retain failed and incomplete trials alongside the accepted trials. Record actual action timing through the shared monotonic QueryPerformanceCounter clock.

## Frame identity and endpoints

Write the action phase and a 12-bit quantization of the public `surface-opacity` as separate opaque color tiles in the fixture. The opacity tile binds to the existing animation and adds no independent frame timer. Record both values at each winit `RedrawRequested` hook before Slint draws. Sample both painted tags and one interior swatch pixel from a small owned strip in the same DXGI Desktop Duplication image, using `LastPresentTime` from the acquired frame. Require a verified window and phase, a closed baseline, all action phases in order, visible partial-opacity images during each nominal transition, and the settled endpoints. Validate the affected swatch and interaction counters. Rejected trials contribute diagnostics but no pooled performance statistics.

Report p50, p95, p99 and sample counts for client redraw intervals, adjacent observable image intervals within motion, dispatch to verified application state and dispatch to an attributable desktop image. Distinguish repeated opacity codes, app redraw codes absent from valid images, unexpected image codes, unreadable markers and DXGI accumulation. Repeated opacity codes can represent several draws. DXGI accumulation is output-wide. These endpoints do not measure renderer completion, hardware input, physical scanout or optical latency. A directed event is timed from the app's dispatch call.

## Reproduce

Use PowerShell 7, Node, the pinned Rust toolchain and the Slint 1.19.1 Cargo registry cache on Windows. Use fresh private output paths and a matching checkout. The runner acquires the project desktop mutex for the suite, restores the prior foreground on exit, and records each independent trial's verification and foreground result. A nonzero exit means the suite had an invalid trial or quota blocked further work.

```powershell
$common = git rev-parse --path-format=absolute --git-common-dir
$private = Join-Path (Split-Path -Parent $common) '.project-local'
$env:CARGO_TARGET_DIR = Join-Path $private 'cargo-target'
$run = Join-Path $private 'popover-presentation-run'
New-Item -ItemType Directory $run | Out-Null
node tools/check-consumer-package.mjs --audit --save-archive "$run/archive"
$archive = "$run/archive/chrovelleaf-0.1.0.crate"
node tools/performance/build-packaged.mjs $archive "$run/stock"
# Set $slintCache to the Cargo registry cache containing the two pinned Slint .crate files.
node tools/performance/build-packaged.mjs $archive "$run/extended" popover-extended $slintCache
& ./tools/performance/run-popover-windows.ps1 -StockExecutable "$run/stock/chrovelleaf-performance.exe" `
    -ExtendedExecutable "$run/extended/chrovelleaf-performance.exe" -OutputDirectory "$run/windows"
```

Replay the selected suite offline from its original output directory. It must contain trials 1–3 for each of stock nominal, stock reduced, extended nominal and extended reduced, with a JSON report and host receipt for each trial. Keep pilot and rejected samples in separate directories. Save the replay output outside the selected suite directory.

```powershell
node tools/performance/replay-popover-windows.mjs "$run/windows" > "$run/replay.json"
node --test tools/performance/replay-popover-windows.test.mjs
```

The replay exits with an error for an incomplete or unexpected file set, duplicate capture identity, rejected trial or invalid action or image sequence. It reconstructs chronological QPC matches, changing-opacity distributions and the display and resource evidence from the raw reports. A matching `RedrawRequested` proves client event arrival. The corresponding DXGI timestamp describes a desktop image. These samples provide no physical scanout or optical measurement.

## Windows results

The final serialized suite ran December 3, 2026 from 20:24:04 to 20:25:33 AEDT on Windows 11 Pro build 26200 with a Core i7-13700KF and GeForce RTX 4070 Ti SUPER. The dedicated client was 640 × 440 physical pixels at 96 DPI and scale 1.0. The selected Win32 mode was 2560 × 1440 at 165 Hz. Winit reported 165,000 mHz and DXGI reported 164,999/1,000 Hz for the same output. The fixture selected Slint 1.19.1 winit/software with system fonts. The 24-logical-CPU host had 0.90–1.66 busy logical CPUs' worth of competing process CPU across individual trial windows. This is aggregate CPU time divided by elapsed time for other processes present in both snapshots. The guard checked the exact foreground HWND and the three owned capture points. The fixture and runner left the system pointer untouched.

The audited archive came from `6d496938baa012947d40c0882a0d98250410c29d` and had SHA-256 `77fc48a54fdb6bd80ddd5771dfd8b370b0252c9c6fe099bfba8814616a55cffc`. The measured fixture and runner are recorded in `a89b540285fea7ae162c56203182834aa965f2b1`. The stock executable had SHA-256 `c497b4d879a03d586ddeff8a2985a3e41dc495f6182bfadfe8fe4de5cf766de6`. The separately prepared extended executable had SHA-256 `3e9965100d7ce7ae0f5e08e4f5b393d59e4c3e83ca482bdea7c11e9cc6f2eec5` and used the paired Slint core and compiler patches. Earlier attempts and the final suite are retained privately under `.project-local/popover-presentation-performance`. Invalid pilots exited before realizing the window or lost foreground. A successful guarded pilot had 1.91–3.05 competing CPU equivalents and was excluded from the final pool.

Three fresh processes per runtime and motion profile verified all nine directed actions and matched all nine to desktop images, for 108/108 overall. An action qualified for this match when DXGI showed the same phase and opacity code as an earlier client redraw and the desktop image came after the verified application state. Both runtime builds delivered an in-panel click while open, delivered the same-point click to the underlying Button during exit, and restored the in-panel click after reentry. The stock image retained the red swatch after the underlying Button changed the state. The extended image showed the updated green swatch while partially faded. Reentry started at 82.1–82.5% opacity in stock and 81.7% in extended. The reduced-motion runs reopened from zero and showed no intermediate opacity code.

### Motion intervals and capture coverage

The interval distributions pool samples from the three processes in each row. An interval uses adjacent observations in the same phase with different opacity codes and at least one intermediate code. All percentiles use nearest rank.

| Runtime and motion | winit redraw intervals, n · p50 / p95 / p99 / max (ms) | DXGI image intervals, n · p50 / p95 / p99 / max (ms) | Actions verified / matched |
| --- | ---: | ---: | ---: |
| Stock nominal | 498 · 6.49 / 6.66 / 7.04 / 7.26 | 434 · 6.11 / 17.53 / 18.35 / 18.86 | 27 / 27 |
| Extended nominal | 499 · 6.50 / 6.65 / 7.19 / 7.50 | 439 · 6.08 / 17.68 / 18.63 / 24.16 | 27 / 27 |
| Stock reduced | 0 | 0 | 27 / 27 |
| Extended reduced | 0 | 0 | 27 / 27 |

| Runtime and motion | Distinct client codes | Repeated client codes | Client codes absent from DXGI | Distinct desktop codes | Desktop codes absent from the client hook | Repeated desktop observations | Additional DXGI accumulated updates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock nominal | 528 | 65 | 70 | 464 | 6 | 224 | 1 |
| Extended nominal | 529 | 120 | 65 | 469 | 5 | 244 | 0 |
| Stock reduced | 30 | 446 | 0 | 30 | 0 | 544 | 0 |
| Extended reduced | 30 | 448 | 0 | 30 | 0 | 580 | 0 |

The absent client codes show changes that the desktop sampler did not observe. These counts include potential coalescing between draw and desktop acquisition. An output-wide DXGI accumulation does not identify a dropped Popover frame. The desktop also reported unchanged local observations during output updates elsewhere. No accepted trial registered unreadable tags, occlusion, movement or loss of foreground during acquisition. Reduced motion still produced redraw callbacks and repeated codes without a changing-opacity interval.

### Input and settling endpoints

Dispatch-to-state stops after reading the app callback and interaction counters. Dispatch-to-image stops at the first attributable image for the action. The first such image can contain the initial opacity. Dispatch to settled image uses the first matching terminal opacity in the appropriate phase. Each row has three samples per endpoint. The p95 and p99 coincide at this sample size.

| Runtime and motion | Action | Dispatch to state p50 / p95 / p99 (ms) | Dispatch to image p50 / p95 / p99 (ms) |
| --- | --- | ---: | ---: |
| Stock nominal | Open | 0.519 / 0.713 / 0.713 | 13.009 / 14.128 / 14.128 |
| Stock nominal | Escape dismiss | 4.271 / 4.293 / 4.293 | 17.180 / 18.435 / 18.435 |
| Stock nominal | Underlying Button during exit | 0.470 / 0.606 / 0.606 | 9.296 / 13.715 / 13.715 |
| Stock nominal | Reenter | 0.071 / 0.080 / 0.080 | 16.111 / 18.176 / 18.176 |
| Extended nominal | Open | 0.572 / 0.576 / 0.576 | 9.785 / 9.804 / 9.804 |
| Extended nominal | Escape dismiss | 0.060 / 0.069 / 0.069 | 13.067 / 13.768 / 13.768 |
| Extended nominal | Underlying Button during exit | 0.423 / 0.428 / 0.428 | 14.377 / 14.697 / 14.697 |
| Extended nominal | Reenter | 0.462 / 0.466 / 0.466 | 11.392 / 16.768 / 16.768 |
| Stock reduced | Open | 0.520 / 0.546 / 0.546 | 8.395 / 11.592 / 11.592 |
| Stock reduced | Escape dismiss | 0.093 / 0.100 / 0.100 | 11.871 / 12.765 / 12.765 |
| Stock reduced | Underlying Button after close | 0.443 / 0.537 / 0.537 | 14.383 / 16.632 / 16.632 |
| Stock reduced | Reopen | 0.081 / 0.086 / 0.086 | 14.755 / 17.574 / 17.574 |
| Extended reduced | Open | 0.598 / 0.633 / 0.633 | 11.786 / 12.366 / 12.366 |
| Extended reduced | Escape dismiss | 0.099 / 0.102 / 0.102 | 9.409 / 10.582 / 10.582 |
| Extended reduced | Underlying Button after close | 0.482 / 0.514 / 0.514 | 16.525 / 18.040 / 18.040 |
| Extended reduced | Reopen | 0.089 / 0.092 / 0.092 | 12.353 / 13.665 / 13.665 |

| Nominal runtime | Initial open to settled p50 / p95 / p99 (ms) | First full exit to settled p50 / p95 / p99 (ms) | Reentry to settled p50 / p95 / p99 (ms) |
| --- | ---: | ---: | ---: |
| Stock | 201.45 / 211.30 / 211.30 | 212.35 / 221.99 / 221.99 | 204.53 / 206.09 / 206.09 |
| Extended | 204.07 / 204.34 / 204.34 | 207.50 / 207.57 / 207.57 | 204.74 / 205.14 / 205.14 |

### Idle resources

The 12 three-second idle samples follow a two-second warmup and precede the DXGI worker. No idle process received a winit redraw. Eleven samples recorded zero process CPU. One stock nominal sample recorded 0.015625 s. The initial and final snapshots tracked working set and private commit independently.

| Runtime and motion | Working set start → end (MiB) | Private commit start → end (MiB) |
| --- | ---: | ---: |
| Stock nominal | 23.98–24.04 → 23.99–24.05 | 4.50–4.57 → 4.50–4.57 |
| Stock reduced | 23.97–24.01 → 23.98–24.01 | 4.51–4.54 → 4.51–4.54 |
| Extended nominal | 23.98–24.04 → 23.98–24.04 | 4.53–4.59 → 4.53–4.59 |
| Extended reduced | 23.97–24.02 → 23.97–24.03 | 4.50–4.57 → 4.50–4.57 |

The measured scope is this Windows winit/software workload, display mode and DPI. Other monitors and DPI settings, GPU renderers, native Linux, WSLg and macOS were untested. Display scanout and optical timings remain outside the probe.
