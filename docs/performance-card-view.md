# Packaged CardView sparse reflow

## Workload

The release-mode downstream application imports `CardView` from the inspected Cargo archive through `library_paths()`. Both arms use the same binary, window, renderer and host model. The stock arm calls `Layout::measured` on each height change. The sparse arm builds with `Layout::measured_cached` and supplies the changed sample by index. Both rebuild on resize and reorder. The ordinary Cards consumer also uses the sparse API for same-order natural-height feedback from its Slint delegates. [Public contract](cards-contract.md#measured-reflow)

Each active process warms up for two seconds, then runs four fifteen-step sequences at 65 ms requested spacing. Each sequence jumps into the model, grows and shrinks both a visible card and a card above the viewport, removes the above-viewport sample, resizes between 508 or 688 and 620 logical px, reorders the selected key, and scrolls in six 53 px steps. The view is 360 logical px high with 32 px overscan, regular M, reduced motion, scale 1 and Arial. The model exposes 100,000 stable keys, synthetic bitmap content and a deterministic mix of explicit and missing height samples. Growth and shrink replace the preview image and its application-supplied height and require the placed rectangle to change in the expected direction. The representative Cards trace exercises real Slint natural-height feedback and pinned-browser focus, selection, wrap and image arrival separately.

The replay compares the realized keyed rectangles, extent, retained offset and active key on each action against a separate full-layout replay. It compares every rectangle again after the measured run. The Rust regression also compares every rectangle and a brute-force viewport query after each of 96 mixed updates. A resize or reorder uses the keyed previous layout and fixture-provided samples at the new width. Scroll realizes a bounded band from the published layout.

## Measurement endpoints

- Geometry starts just before the host action and ends after updating layout and clamping the offset. Publication also covers visible-index lookup, row materialization and the Slint property writes. Report current-index key reads, prior-index lookups, queried samples, materialized rows and realized delegates separately. Oracle checks run outside the geometry and publication intervals.
- The first correct `RedrawRequested` is the winit callback for an action whose band and host state passed verification. It runs before rendering. The next-turn timestamp is a separate client diagnostic.
- Windows uses the first matching DXGI Desktop Duplication marker and its `LastPresentTime`. Wayland pairs the verified redraw with the next buffer attach and commit on the fixture's configured toplevel, using the protocol trace timestamp and a clock sample at redraw. XWayland reads one RGB marker pixel from the fixture's own X11 window and timestamps the first matching reply. The X11 capture polls at a requested 3 ms cadence. Report unmatched actions and keep these three endpoints distinct. None measures hardware input delivery or physical display scanout.
- Each idle process spends three seconds in a shown window without actions, oracle construction during sampling or external capture. Record redraw count, realized delegates, process CPU and working set or RSS. The counters cover the client process, with the Windows capture worker included during active runs. The separate Linux X11 observer and compositor processes are excluded.

## Reproduce

Use a fresh local output directory, an audited archive from this checkout, and the development host. Builds and captures below keep raw output outside the repository. The Windows runner reverses arm order for the second repetition. Run separate Wayland-only and X11-only release builds in the Fedora build queue, then take the desktop mutex only for the live runs.

```powershell
$worktree = (Get-Location).Path
$local = 'E:/Dev/chrovelleaf/.project-local'
$out = "$local/cardview-sparse-reflow"
$env:CARGO_TARGET_DIR = "$local/cargo-target"
$env:TEMP = (New-Item -ItemType Directory -Force "$out/temp").FullName
$env:TMP = $env:TEMP
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
node tools/performance/build-packaged.mjs "$out/archive/chrovelleaf-0.1.0.crate" "$out/windows-build"
& ./tools/performance/run-card-view-windows.ps1 -Executable "$out/windows-build/chrovelleaf-performance.exe" -OutputDirectory "$out/windows"
node tools/performance/summarize-card-view.mjs "$out/windows"
$linux = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
& $linux -Worktree $worktree -BuildOnly -Command 'set -e; export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/cardview-sparse-reflow"; d=/mnt/e/Dev/chrovelleaf/.project-local/cardview-sparse-reflow; node tools/performance/build-packaged.mjs "$d/archive/chrovelleaf-0.1.0.crate" "$d/wayland-build" wayland; node tools/performance/build-packaged.mjs "$d/archive/chrovelleaf-0.1.0.crate" "$d/x11-build" x11'
& $linux -Worktree $worktree -Desktop -Command 'd=/mnt/e/Dev/chrovelleaf/.project-local/cardview-sparse-reflow; python3 -B tools/performance/run-card-view-wslg.py "$d/wayland-build/chrovelleaf-performance" wayland "$d/wayland-1"'
& $linux -Worktree $worktree -Desktop -Command 'd=/mnt/e/Dev/chrovelleaf/.project-local/cardview-sparse-reflow; python3 -B tools/performance/run-card-view-wslg.py "$d/wayland-build/chrovelleaf-performance" wayland "$d/wayland-2" --second'
& $linux -Worktree $worktree -Desktop -Command 'd=/mnt/e/Dev/chrovelleaf/.project-local/cardview-sparse-reflow; python3 -B tools/performance/run-card-view-wslg.py "$d/x11-build/chrovelleaf-performance" xwayland "$d/xwayland-1"'
& $linux -Worktree $worktree -Desktop -Command 'd=/mnt/e/Dev/chrovelleaf/.project-local/cardview-sparse-reflow; python3 -B tools/performance/run-card-view-wslg.py "$d/x11-build/chrovelleaf-performance" xwayland "$d/xwayland-2" --second'
node tools/performance/summarize-card-view.mjs "$out/wayland-1" "$out/wayland-2" "$out/xwayland-1" "$out/xwayland-2"
```

The representative reference uses the unchanged S2 and React Stately pins. Follow the browser capture and native `--headless-reflow` or `--reflow-trace` checks in [Cards](cards.md#measured-reflow-comparison). The source records grid row maxima, cached height estimates and the waterfall's viewport-bounded retained column. [GridLayout](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/layout/GridLayout.ts) · [WaterfallLayout](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/layout/WaterfallLayout.ts)

## Results

The measuring application used the audited 176-file candidate archive at `e1e15017` with SHA-256 `63d6154d2fc4e7af38b3a47f28c79d92943261c033905b610347f5201d01c5bb`. It compiled the benchmark workload from `71e9fb6a`. Both arms used the same executable on each platform. The separate stock `e8ba8baa` scout ran alongside active CI and read 100,000 samples per update. Its 24 waterfall height changes took 5.333 ms p50 and 9.116 ms p95 in the layout-only measurement. The comparisons below use paired runs and their own host conditions.

The ordinary Cards example also rebuilt from the same archive and passed the native Slint measurement trace against the pinned Chromium capture. The Windows winit/software fixture passed the same comparison. The Rust replay matched 41 grid and 51 waterfall rectangles. The rendered example verified late image sizing, title wrapping, retained scrolling and keys, and spatial navigation after changing the column count.

### Windows, winit/software and DXGI

Each cell reports stock then sparse p50/p95 in milliseconds. There are 16 samples per arm and layout for each height or resize row and 48 for steady scrolling. Windows matched all 480 action markers through DXGI across two processes per arm and layout. Available host launch readings ranged from 23% to 74% CPU load over 24 logical processors. One active process had no CPU load reading.

| Layout and action | Geometry p50/p95 | Host publication p50/p95 | DXGI image p50/p95 |
| --- | --- | --- | --- |
| Grid, height inside | 1.047/2.046 → 0.025/0.044 | 1.081/2.134 → 0.057/0.238 | 9.372/14.240 → 9.058/15.330 |
| Grid, height above | 1.024/2.141 → 0.062/0.123 | 1.057/2.187 → 0.097/0.235 | 10.210/16.846 → 9.130/15.087 |
| Grid, resize | 1.002/2.008 → 1.231/2.046 | 1.038/2.072 → 1.269/2.103 | 7.126/14.919 → 8.808/16.708 |
| Grid, scroll | <0.001/0.001 → <0.001/0.001 | 0.034/0.083 → 0.035/0.146 | 9.739/15.278 → 8.255/14.627 |
| Waterfall, height inside | 2.040/3.479 → 0.128/0.158 | 2.098/3.551 → 0.164/0.191 | 9.612/16.407 → 8.052/15.011 |
| Waterfall, height above | 2.124/3.612 → 0.403/0.503 | 2.178/3.670 → 0.438/0.542 | 9.633/16.492 → 9.411/14.273 |
| Waterfall, resize | 2.066/3.517 → 2.308/2.513 | 2.114/3.569 → 2.348/2.557 | 8.909/17.306 → 10.328/17.005 |
| Waterfall, scroll | <0.001/0.001 → <0.001/0.001 | 0.037/0.057 → 0.035/0.045 | 8.808/14.823 → 7.847/14.650 |

At each height change, sparse uses one sample, zero previous-index lookups and at most eight current-index key reads across update and publication. Stock reads 100,000 samples and previous indices. Resize and reorder still read 100,000 samples in both arms. Steady scroll reads zero samples, with at most nine grid or seven waterfall realized delegates. Each idle window realized four delegates, reported zero redraws and recorded zero process CPU time over the three-second interval. End working sets across the two idle runs were 24.9–27.0 MiB for stock grid, 25.7–26.2 MiB for sparse grid, 26.6–26.7 MiB for stock waterfall and 27.4–29.6 MiB for sparse waterfall.

### Fedora 44 WSLg, winit/software

The frameless Wayland binary matched all 480 action markers to buffer commits. The decorated XWayland binary matched all 480 to pixels sampled in its own X11 window. Each endpoint has two processes per arm and layout, with the same 16 height or resize samples and 48 scroll samples per arm and layout as Windows. The 24-processor guest recorded one-minute load averages of 3.49–4.60 for the Wayland active launches and 2.67–3.44 for XWayland. The same read counts and maximum realized bands held on both protocols.

| Protocol, layout and action | Geometry p50/p95 in ms | Window endpoint p50/p95 in ms |
| --- | --- | --- |
| Wayland grid, height inside | 1.195/1.432 → 0.035/0.058 | 5.268/9.562 → 3.888/9.696 |
| Wayland grid, height above | 1.193/1.779 → 0.091/0.245 | 4.980/9.726 → 4.869/9.414 |
| Wayland grid, resize | 1.197/1.459 → 1.349/3.280 | 5.649/9.513 → 5.687/11.189 |
| Wayland grid, scroll | 0.001/0.001 → 0.001/0.001 | 4.082/8.802 → 4.065/6.274 |
| Wayland waterfall, height inside | 1.747/1.968 → 0.157/0.266 | 5.609/11.485 → 3.891/8.617 |
| Wayland waterfall, height above | 1.774/2.430 → 0.410/0.437 | 6.047/10.175 → 4.061/13.044 |
| Wayland waterfall, resize | 1.759/2.294 → 1.901/2.759 | 5.687/8.183 → 7.619/8.704 |
| Wayland waterfall, scroll | 0.001/0.001 → 0.001/0.001 | 3.816/7.611 → 3.686/10.202 |
| XWayland grid, height inside | 1.175/1.812 → 0.034/0.049 | 4.904/10.883 → 5.191/10.615 |
| XWayland grid, height above | 1.179/1.950 → 0.082/0.122 | 5.277/8.654 → 4.835/6.422 |
| XWayland grid, resize | 1.185/1.962 → 1.493/1.711 | 6.489/10.511 → 6.312/13.449 |
| XWayland grid, scroll | 0.001/0.001 → 0.001/0.001 | 4.336/7.500 → 5.118/7.176 |
| XWayland waterfall, height inside | 1.764/2.130 → 0.154/0.248 | 7.069/8.388 → 5.320/10.335 |
| XWayland waterfall, height above | 1.808/3.231 → 0.415/0.776 | 6.785/13.077 → 5.632/10.392 |
| XWayland waterfall, resize | 1.784/2.508 → 1.968/6.163 | 6.485/8.851 → 7.341/12.836 |
| XWayland waterfall, scroll | 0.001/0.001 → 0.001/0.001 | 4.577/6.781 → 5.159/8.021 |

All sixteen Fedora idle windows realized four delegates and recorded zero redraws and zero process CPU ticks in their three-second samples. Wayland end RSS was 25.1–25.2 MiB for stock grid, 25.6–25.7 MiB for sparse grid, 26.1–26.4 MiB for stock waterfall, and 27.0–27.6 MiB for sparse waterfall. XWayland end RSS was 24.9–25.1 MiB for stock grid, 23.8–24.0 MiB for sparse grid, 25.8–26.0 MiB for stock waterfall, and 26.2–26.9 MiB for sparse waterfall.

### Limits

The sparse cache removes repeated host reads. A height change near the start of the collection can still reposition a long suffix. Waterfall may also reconsider earlier placements that leave the retention band. Rebuilding the cache on resize or reorder visits the full model and adds work in the measured runs. Window timings overlap, and some observed tails grow despite the shorter time spent updating geometry. Raw case reports, per-process host samples, archive and binary hashes and the protocol logs are under the main checkout's ignored `.project-local/cardview-sparse-reflow` directory. macOS, physical Linux displays, high-refresh scanout and hardware input latency remain unmeasured.
