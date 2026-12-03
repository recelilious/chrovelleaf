# Windows Popover presentation benchmark

Issue #227 measures a downstream winit/software window that imports Popover and Button from the audited package. The stock build uses the ordinary paint-only exit sampler. The prepared build takes the same archive through the documented Slint 1.19.1 pointer-gate preparation and uses the extended Popover's live exit. Run nominal and explicit reduced-motion profiles separately. The native profiles leave the release animation speed and normal token values intact. The pinned S2 `src/Popover.tsx` sets a 200 ms opacity and translation transition with a 4 px offset and excludes the exiting panel from pointer input. The native transition uses `SpectrumOverlayTokens.anchor-duration` in `ui/overlays/layer.slint`. [Pinned S2 Popover](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [Prepared runtime](popover-general-hit-testing.md)

## Workload contract

Use a dedicated 640 × 440 logical-pixel client in the foreground on the selected Win32 output. The fixture directs Slint window events only to that window. A real Button opens the Popover. A second background Button overlaps a real child Button inside the panel. While open, the child receives the click. During exit, the underlying Button receives a click at the same coordinates and changes a swatch in the Popover. The prepared build must show the swatch change during exit. The stock retained paint keeps its original swatch until dismissal or reentry. Escape dismisses through the Popover's input handler and its keyed callback records the reason. After one full exit, open again, dismiss and reopen while opacity is strictly between zero and one. The reopened child must receive a click. Close and settle before ending the sample. In reduced motion, the same sequence reopens a fully closed panel.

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
