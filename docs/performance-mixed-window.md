# Packaged mixed-control window on Windows

The external release-mode fixture imports `NumberField`, `Switch` and `ListView` from the audited Cargo archive using `chrovelleaf::library_paths()`. It uses the packaged controls in a fixed light window with Slint 1.19.1, winit and the software renderer. The scene uses eight editable NumberFields, eight Switches and one ListView with a lazy million-row model. The first field and Switch receive input. The other controls remain visible and enabled. The benchmark sets the scene geometry and initial values. [NumberField contract](numbers-contract.md) · [Switch contract](selection-contract.md) · [ListView contract](collections.md)

The pinned Spectrum 2 1.8.2 sources compose an editable React Aria NumberField, a Switch and a virtualized GridList. The measurement exercises the corresponding packaged controls through their existing interfaces. [NumberField.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/NumberField.tsx) · [Switch.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [ListView.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx)

## Measurement contract

- Launch a fresh process for each trial. Place only its window on the selected output before the two-second warmup. Measure three seconds of idle before introducing input. Alternate the output order across three repeated pairs. Record the Win32 display and size, DXGI rational refresh, winit refresh, client size, DPI and scale. Capture each trial on a stationary output and record any relocation seen during startup separately.
- Post 400 wheel messages in one direction at nominal 12 ms spacing to the fixture HWND, with the message coordinates inside the ListView. Alternate six NumberField edits and six Switch toggles every 360 ms during scrolling. Use Win32 `SendInput` to type a different digit and commit with Enter, or press and release Space. Programmatic focus and selection prepare the control. Guard every native key batch with the foreground HWND and leave the physical pointer at its original position.
- Require native event delivery, the imported control's public callback and expected value, and a matching visible state marker. Number value and Switch checked-state markers derive from the public control properties. Associate a desktop image with a single action by matching the changed value in the interval before the next action. A scroll-version marker follows the actual scroll offset. Require list movement and record realized rows and model reads.
- Use QPC for Win32 dispatch, native delivery, control callback, redraw entry, and DXGI Desktop Duplication `LastPresentTime` of the first matched desktop image. Report redraw and adjacent distinct desktop-image intervals separately. Keep attempted, delivered, committed and observed counts, skipped scroll versions, and desktop acquisition diagnostics. Capture only fixture marker pixels. These endpoints do not measure GPU completion, physical keyboard latency, physical scanout or light emission. [DXGI frame information](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/ns-dxgi1_2-dxgi_outdupl_frame_info)
- Record process CPU and working set/private commit during idle. Record whole-system CPU for idle and active sampling, including the observer during active capture. Record the concurrent load and retain accepted and failed attempts with the build and archive digests.

## Reproduce and replay

Use PowerShell 7 on Windows with Node.js and the repository Rust toolchain. Run from the benchmark checkout. Use fresh output paths in the coordinating checkout's ignored `.project-local` directory.

```powershell
node tools/performance/build-packaged.mjs $archive $buildDirectory
./tools/performance/run-mixed-windows.ps1 -BuildDirectory $buildDirectory -OutputDirectory $results
node tools/performance/replay-mixed-windows.mjs $results
node --test tools/performance/replay-mixed-windows.test.mjs
```

The runner checks the release binary digest, serializes each foreground trial through the project desktop mutex, and confirms the previous foreground HWND and cursor position afterward. The collector selects a display by its Win32 current mode, moves only the fixture window, and records the Desktop Duplication surface's rational refresh. The replay requires three complete trial pairs by default. It checks native input order, the public commit values, and a marker change after each commit and before the next action. It rejects copied, missing and unexpected trials, invalid marker states and incomplete sequences before computing a summary. It never counts output-wide DXGI accumulation as missing fixture frames.

The observed-quiet classification requires no visible Cargo, rustc, MSVC compiler or MSVC linker processes at the trial boundaries and competing CPU at or below 20% of host capacity in both measured phases. The latter comes from Windows `GetSystemTimes` after subtracting the instrumented process's CPU. Process CPU and memory come from `GetProcessTimes` and `GetProcessMemoryInfo`. The reported process CPU uses one logical core as 100%. Working set and private commit are boundary snapshots, with no peak implied. [Windows system CPU counters](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getsystemtimes)

Redraw intervals use winit `RedrawRequested` entry. Desktop intervals use adjacent acquired images that have different fixture markers. The in-window markers encode the scroll version, the committed NumberField value and the Switch checked state. Their readback shows the corresponding state in the desktop image. The capture does not compare glyph or thumb pixels. Keyboard latency starts at the `SendInput` call for the batch, including the digit before Enter for numeric edits. The native delivery metric ends at winit's Enter or Space press. A separate queue metric starts at each wheel post and ends at its ordered winit wheel event. The replay checks the final 24,000 logical px scroll distance from the Slint 1.19.1 winit adapter's 60 logical px per wheel line.

## Windows evidence

The December 12, 2026 fixture ran on Windows 11 Pro build 26200, a Core i7-13700KF and a GeForce RTX 4070 Ti SUPER. It was compiled in release mode with Rust 1.96.0 for x86-64 MSVC from Cargo archive revision `173f9b3ba25078b3e4104f0398af0413d4b8b4cd`, SHA-256 `3016c2b18d1279ea095229b86aef9b7462b6f164dc2922a917ccb62754367dbe`. The measured fixture binary SHA-256 was `b0cff8c22efaa350c089bd126c7da3988268229450d143d1107e844b6857e8dc`. The client measured 1000 × 680 physical pixels. DXGI identified `DISPLAY2` as 1920 × 1080 at 144.001 Hz and `DISPLAY1` as 2560 × 1440 at 164.999 Hz. Both were at 96 DPI and scale 1. The 144 Hz trials observed startup relocation from the 165 Hz output before warmup. The captured marker positions and geometry at phase boundaries agreed with stationary placement on each selected output. No timed display migration or mixed-DPI transition was observed.

### Concurrent development load

All six trials passed replay. Both outputs delivered 1,200 of 1,200 wheel posts, observed 18 of 18 numeric edits and 18 of 18 Switch toggles in desktop images, and restored the prior foreground without moving the cursor. Each trial scrolled approximately 24,000 logical px and realized at most 11 rows at once. Active sampling lasted about 5.35 seconds per trial. Compiler processes were running. The competing load during active sampling was 35.03–38.30% of host CPU on the 144 Hz output and 30.88–34.18% on the 165 Hz output.

Frame percentiles below are medians of the three trial percentiles. The count is the number of adjacent intervals across the three trials. The desktop column includes any changed valid marker during the active interval.

| DXGI mode | Redraw intervals, n | Redraw p50 / p95 / p99 (ms) | Desktop intervals, n | Desktop p50 / p95 / p99 (ms) |
| --- | ---: | ---: | ---: | ---: |
| 144.001 Hz | 2,315 | 6.47 / 7.20 / 9.32 | 1,703 | 6.36 / 18.10 / 18.54 |
| 164.999 Hz | 2,336 | 6.34 / 6.90 / 9.22 | 1,720 | 6.38 / 17.77 / 18.46 |

Keyboard percentiles pool 18 samples per control and output. At this sample size, the nearest-rank p95 and p99 both equal the maximum. Wheel-post to winit p50/p95/p99, expressed as medians of per-trial percentiles, were 0.16/2.14/3.97 ms at 144 Hz and 0.12/1.96/3.64 ms at 165 Hz.

| DXGI mode | Control | Dispatch to commit p50 / p95 (ms) | Dispatch to DXGI image p50 / p95 (ms) |
| --- | --- | ---: | ---: |
| 144.001 Hz | NumberField | 15.16 / 37.94 | 28.64 / 45.11 |
| 144.001 Hz | Switch | 2.25 / 3.25 | 16.09 / 19.71 |
| 164.999 Hz | NumberField | 14.11 / 31.66 | 27.67 / 47.76 |
| 164.999 Hz | Switch | 1.69 / 2.19 | 13.37 / 17.57 |

At 144.001 Hz, 1,706 of 8,827 scroll-state versions appeared in a desktop image. Of the 7,121 unseen versions, 6,509 were absent from redraw entry and 612 were present there. At 164.999 Hz, 1,721 of 7,839 scroll-state versions appeared. Of the 6,118 unseen versions, 5,504 were absent from redraw entry and 614 were present there. The replay counted one extra accumulated Desktop Duplication update on each output across the three trials. These are output-wide counts. A viewport state change is an application event and can be replaced by a newer state before drawing.

During the three-second idle intervals neither arm recorded a redraw or an increase in process CPU counters. At 144 Hz the idle working set was 28.48–28.50 MiB and private commit was 7.33–7.38 MiB. At 165 Hz the corresponding ranges were 28.44–29.01 MiB and 7.29–7.35 MiB. Other processes used 31.28–34.75% of host CPU at 144 Hz and 32.44–34.32% at 165 Hz during idle.

### Baseline attempts

The first three baseline suites each passed all six input, desktop and resource checks. Four trials in each suite qualified as observed quiet. The following trials excluded their suites from the quiet comparison. All samples remain available for replay.

| Local suite | Trial | Competing CPU idle / active | Compiler census |
| --- | --- | ---: | --- |
| `formal` | 165 Hz, repeat 2 | 12.230% / 20.081% | Two Cargo processes at end |
| `formal` | 165 Hz, repeat 3 | 14.338% / 13.669% | Two Cargo processes at start |
| `formal-b` | 144 Hz, repeat 1 | 29.833% / 17.901% | Two Cargo processes and rustc at start |
| `formal-b` | 165 Hz, repeat 1 | 18.312% / 17.495% | Two Cargo processes at both boundaries and rustc at end |
| `formal-c` | 165 Hz, repeat 1 | 12.519% / 20.391% | None at either boundary |
| `formal-c` | 165 Hz, repeat 3 | 11.272% / 21.749% | None at either boundary |

### Observed-quiet baseline

All six trials in `formal-d` met the predeclared rule. No Cargo, rustc or MSVC build process appeared in either trial-boundary census. Competing CPU was 12.05–13.37% during idle and 13.66–14.93% during activity at 144 Hz. The corresponding ranges at 165 Hz were 9.67–17.74% and 12.88–17.22%. The same binary delivered all 1,200 wheel posts per output, verified all 18 numeric edits and 18 Switch toggles in desktop images per output, and restored foreground ownership with the pointer unchanged. It scrolled 24,000 logical px each time, realized at most 11 rows and made 29,843–33,924 model row reads per trial from the lazy million-row model.

| DXGI mode | Redraw intervals, n | Redraw p50 / p95 / p99 (ms) | Desktop intervals, n | Desktop p50 / p95 / p99 (ms) |
| --- | ---: | ---: | ---: | ---: |
| 144.001 Hz | 2,323 | 6.49 / 6.87 / 8.04 | 1,724 | 6.24 / 17.99 / 18.46 |
| 164.999 Hz | 2,361 | 6.26 / 6.68 / 8.27 | 1,761 | 6.26 / 17.69 / 18.50 |

The longest observed distinct-image intervals were 23.97 ms at 144 Hz and 19.87 ms at 165 Hz. Wheel-post to winit medians of per-trial p50/p95/p99 were 0.10/1.40/2.86 ms at 144 Hz and 0.08/1.34/2.76 ms at 165 Hz.

| DXGI mode | Control | Dispatch to commit p50 / p95 (ms) | Dispatch to DXGI image p50 / p95 (ms) |
| --- | --- | ---: | ---: |
| 144.001 Hz | NumberField | 12.21 / 28.31 | 26.25 / 34.96 |
| 144.001 Hz | Switch | 1.62 / 2.03 | 12.64 / 17.73 |
| 164.999 Hz | NumberField | 11.60 / 25.66 | 25.12 / 41.06 |
| 164.999 Hz | Switch | 1.33 / 2.21 | 11.84 / 17.63 |

At 144 Hz, 1,726 of 9,049 scroll-state versions reached the desktop image. Of the 7,323 unseen versions, 6,723 were absent at redraw entry and 600 were present there. At 165 Hz, 1,764 of 8,038 scroll-state versions appeared. Of the 6,274 unseen versions, 5,677 were absent at redraw entry and 597 were present there. One extra accumulated desktop update was recorded on each output.

Neither arm recorded idle redraws or an increase in process CPU counters during the idle windows. Working set was 28.46–28.51 MiB at 144 Hz and 28.39–28.47 MiB at 165 Hz. Private commit was 7.32–7.36 MiB and 7.26–7.34 MiB respectively.

The two outputs differ in resolution and competing CPU. This comparison describes the tested output modes. Other renderers, native Linux, WSLg and macOS were untested. The raw reports, per-trial provenance, excluded suites and early pilots remain in the ignored `.project-local/mixed-window-performance` archive. The offline verifier rejected a copy of a real trial after its first numeric desktop transition was removed.
