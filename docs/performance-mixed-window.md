# Packaged mixed-control window on Windows

The external release-mode fixture imports `NumberField`, `Switch` and `ListView` from the audited Cargo archive using `chrovelleaf::library_paths()`. It uses the packaged controls in a fixed light window with Slint 1.19.1, winit and the software renderer. The scene uses eight editable NumberFields, eight Switches and one ListView with a lazy million-row model. The first field and Switch receive input. The other controls remain visible and enabled. The benchmark sets the scene geometry and initial values. [NumberField contract](numbers-contract.md) · [Switch contract](selection-contract.md) · [ListView contract](collections.md)

## Measurement contract

- Launch a fresh process for each trial. Place only its window on the selected output before the two-second warmup. Measure three seconds of idle before introducing input. Alternate the output order across three repeated pairs. Record the Win32 display and size, DXGI rational refresh, winit refresh, client size, DPI and scale. Capture each trial on a stationary output and record any relocation seen during startup separately.
- Post 400 wheel messages in one direction at nominal 12 ms spacing to the fixture HWND, with the message coordinates inside the ListView. Alternate six NumberField edits and six Switch toggles every 360 ms during scrolling. Use Win32 `SendInput` to type a different digit and commit with Enter, or press and release Space. Programmatic focus and selection prepare the control. Guard every native key batch with the foreground HWND and leave the physical pointer at its original position.
- Require native event delivery, the imported control's public callback and expected value, and a matching visible state marker. Number value and Switch checked-state markers derive from the public control properties. Associate a desktop image with a single action by matching the changed value in the interval before the next action. A scroll-version marker follows the actual scroll offset. Require list movement and record realized rows and model reads.
- Use QPC for Win32 dispatch, native delivery, control callback, redraw entry, and DXGI Desktop Duplication `LastPresentTime` of the first matched desktop image. Report redraw and adjacent distinct desktop-image intervals separately. Keep attempted, delivered, committed and observed counts, skipped scroll versions, and desktop acquisition diagnostics. Capture only fixture marker pixels. These endpoints do not measure GPU completion, physical keyboard latency, physical scanout or light emission.
- Record process CPU and working set/private commit during idle. Record whole-system CPU for idle and active sampling, including the observer during active capture. Record the concurrent load and retain accepted and failed attempts with the build and archive digests.

## Reproduce and replay

Use PowerShell 7 on Windows with Node.js and the repository Rust toolchain. Run from the benchmark checkout. Use fresh output paths in the coordinating checkout's ignored `.project-local` directory.

```powershell
node tools/performance/build-packaged.mjs $archive $buildDirectory
./tools/performance/run-mixed-windows.ps1 -BuildDirectory $buildDirectory -OutputDirectory $results
node tools/performance/replay-mixed-windows.mjs $results
node --test tools/performance/replay-mixed-windows.test.mjs
```

The runner checks the release binary digest, serializes each foreground trial through the project desktop mutex, and confirms the previous foreground HWND and cursor position afterward. The collector selects a display by its Win32 current mode, sizes only the fixture window, and records the Desktop Duplication surface's rational refresh. The replay requires three complete trial pairs by default. It checks native input order, the public commit values, and a marker change after each commit and before the next action. It rejects copied, missing and unexpected trials, invalid marker states and incomplete sequences before computing a summary. It never counts output-wide DXGI accumulation as missing fixture frames.

The observed-quiet classification requires no visible Cargo, rustc, C or linker processes at the trial boundaries and competing CPU at or below 20% of host capacity in both measured phases. The latter comes from Windows `GetSystemTimes` after subtracting the instrumented process's CPU. Process CPU and memory come from `GetProcessTimes` and `GetProcessMemoryInfo`. The reported process CPU uses one logical core as 100%. Working set and private commit are boundary snapshots, with no peak implied.

Redraw intervals use winit `RedrawRequested` entry. Desktop intervals use adjacent acquired images that have different fixture markers. The in-window markers encode the scroll version, the committed NumberField value and the Switch checked state. Their readback shows the corresponding state in the desktop image. The capture does not compare glyph or thumb pixels. Keyboard latency starts at the `SendInput` call for the batch, including the digit before Enter for numeric edits. The native delivery metric ends at winit's Enter or Space press. A separate queue metric starts at each wheel post and ends at its ordered winit wheel event.
