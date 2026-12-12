# Windows queued pointer input

The stock Slint Link and LinkButton commit an enabled primary click when an armed press releases inside. An href sends the configured target and release-time modifiers to the host before the activation callback. Inline and standalone Link share this input behavior. The pinned Spectrum and React Aria source and the browser and native directed-input baselines are recorded in [Link pointer routing](link-pointer-route.md#pinned-reference).

## Test contract

Use a real Win32 winit/software window around the external `@chrovelleaf` example. A stock Cargo archive supplies the library. The fixture observes winit cursor, mouse and focus events and records the public callbacks in the same ordered stream. It allows winit to forward each event normally. The driver uses the Windows input queue. A case checks foreground ownership, the physical client coordinates at press and release as seen by winit, and the ordered callback payload.

Cover the eight samples from the directed-input example. Check a primary click, Control, Shift, Control released before button-up, middle and secondary buttons, and a settled release outside for each sample. The host sees neither route nor activation if it releases outside, uses middle or secondary, or clicks a disabled control. Action-only Link emits activation alone. A positive in-bounds click brackets the repeated runs so the driver must prove it can still activate each control.

Repeat immediate move and release in one `SendInput` call, and settled queued move and release in separate calls, for an enabled inline Link and a LinkButton. Use the same in-bounds press location and a blank client location for both release methods. Test that the same trace validator rejects an in-bounds release masquerading as a queued outside release and a spurious route on an outside release. Observe the older cursor-reposition-and-release sequence only when requested. Its result depends on which cursor movement reaches winit before the release.

Acquire the project desktop guard for the whole foreground sequence, after packaging, audit and build. Use an interactive Windows session with no other keyboard or pointer input during the run. Refuse to begin with a button or modifier held. Retain and verify restoration of the cursor and previously active window, and release any buttons or keys still held by the harness on exit.

## Independent baseline

The root experiment used a 173-member crate at `8d7267eafd8adf255e6b75d9187767458ef08bcf` with SHA-256 `19d11abc6632f833abfa81ca4adec13fce34845793efa51ba0ddd885eabda6a1`. The Windows 11 software client at scale 1 passed all 56 settled gesture cases. Twenty immediate `SendInput` arrays and twenty settled queued moves reached the outside point before release, with zero activations. In forty immediate `SetCursorPos` plus legacy `mouse_event` trials, winit still had the original inside point at release and committed. A 100 ms gap made all forty settled cursor-reposition trials release outside. This measures two Windows input sequences on that host. The check uses injected input and supplies no physical-mouse evidence. [Issue #443](https://github.com/recelilious/chrovelleaf/issues/443)


## Run the integration check

Use PowerShell 7 from a clean checkout in an interactive Windows session. Install the dependencies locked by the root and by the actions consumer before running offline. The launcher builds the stock package and the external fixture before asking for the desktop mutex.

```powershell
& ./tools/check-link-windows-pointer.ps1 -OutputDirectory 'C:/path/to/new receipt'
```

Pass `-Archive` to use an existing audited crate, `-Repeats` to change the default 20 repetitions per release method and control, and `-ObserveCursorReposition` to record the separate `SetCursorPos` plus legacy release diagnostic. Quote paths containing spaces. Cargo can reuse an existing build cache through `CARGO_TARGET_DIR`. The chosen run directory still gets its own crate copy, audit, extracted consumer and executable. The public wrapper uses the existing distribution inventory and fixture staging tools. It needs no patched Slint build or browser.

The runner retains `archive-audit.json`, `build-receipt.json`, `winit.log`, `cases.jsonl` and `results.json`. In the winit log the release acknowledgement is posted through the event loop after the input has propagated. The case log stores its range in the winit log and the exact expected release destination. The result separates matrix, repeated, bracketing and optional diagnostic cases. It records desktop restoration even on a failed assertion. Only the checked driver receives injected input. The shipping controls and the ordinary directed-input example continue to use their existing entry points.
