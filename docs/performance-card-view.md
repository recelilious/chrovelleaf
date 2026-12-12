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
