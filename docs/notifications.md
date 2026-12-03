# Native notifications

Import `InlineAlert` and `ToastContainer` from `@chrovelleaf`. The [contract](notifications-contract.md) records defaults, upstream paths and queue transitions. The [external example](https://github.com/recelilious/chrovelleaf/tree/main/examples/notifications) imports only through the public library entry and sets up the window, timer, model and callbacks.

## Running the example

```powershell
$env:SLINT_BACKEND = 'winit-software'
cargo run --locked --manifest-path examples/notifications/Cargo.toml
```

Use F6 to enter or leave the notification region. Post an actionable toast and try Undo with a mouse, Enter or Space. Post several messages to see the most recent toast first. Show all exposes the older messages. Escape or a click on the scrim collapses the list. Clear all empties the queue at once. The fixture returns focus to Post timed when the notification region requests restoration.

The application supplies `ToastContainer.entries` as a newest-first model and handles `action(key)`, `dismiss(key, reason)`, `clear-all()` and `restore-focus()`. Give each entry a fresh, nonempty key and apply dismiss/clear requests synchronously to the bound model. Bind the container to fill the application layer, above the rest of the application. Hosts can disable their underlying focusable controls while `expanded` is true and wire F6 to `focus-region()`. Bind localization for the region and button captions and for the severity label when needed.

Rust applications can use `chrovelleaf::notifications::ToastQueue`. Call `advance` with elapsed monotonic time and the container's expanded/hover/focus flags, then handle returned timeout dismissals. Schedule a single timer for `next_deadline` if one exists. Repeat when context changes or the queue mutates. The queue also supports programmatic dismissal and can be used without a Slint runtime dependency.

## Geometry and artwork provenance

Regenerate with `node tools/generate-notification-tokens.mjs <upstreams-directory>` after fetching the locked archives. Add `--check` before the directory to compare the generated file byte for byte. The check verifies archive integrity, compiled light/dark styles, the corresponding stable palette samples, the live S2 size formulas and exact workflow glyph blobs.

InfoCircle, CheckmarkCircle, AlertDiamond and ChevronDown are the four 20-unit Spectrum 2 workflow SVGs used by the pinned implementation. The generator verifies that each file at the S2 pin is byte-identical to the Adobe workflow source at revision `37db6450fdc3fa8bb45b27cf6541e5e51dd946f8` before emitting Slint path commands. AlertTriangle and Cross reuse the project-wide traced artwork. The workflow files use Apache-2.0. The package includes the [workflow icon license](../ui/generated/licenses/spectrum-workflow-icons.LICENSE). [Artwork pins](https://github.com/recelilious/chrovelleaf/blob/main/research/notifications-artwork.json) · [Workflow license](https://github.com/adobe/spectrum-css-workflow-icons/blob/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/LICENSE)

## Comparison commands

```powershell
cargo test --locked
cargo test --locked --manifest-path examples/notifications/Cargo.toml external_models
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture notifications
node reference/notifications.mjs
```

With `SLINT_BACKEND=winit-software`, run the example executable with `--capture DIRECTORY` to write snapshots of both schemes and with `--exercise` to dispatch pointer and key events to its own window. Run desktop-dependent operations through `tools/with-desktop.ps1`. After producing the browser and winit captures, run `node reference/notifications-comparison.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY`. The comparison asserts flat fill colors, InlineAlert borders and toast size sample points and records full-control mean absolute error.

## Windows winit

Verified on Windows 11 build 26200 with Rust 1.96.0, Slint 1.19.1, winit software rendering and scale factor 1. The external example built from the unpacked crate archive. Its WindowEvent trace exercised autofocus and Tab, hover and focus pausing, F6 region navigation, expand and Escape collapse, action-before-close, click on the scrim, queue clearing and live five-second expiry. The trace directs events to the fixture window. The desktop wrapper serializes window launch. The native window captures compared 44 states against Chromium. UI Automation reported LiveSetting 2 for the InlineAlert group, 1 or 2 for the toast text in polite or assertive mode respectively, and one named button each for Undo and Close.

```powershell
$env:SLINT_BACKEND = 'winit-software'
$projectRoot = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$nativeOutput = Join-Path $projectRoot '.project-local/notifications/windows'
$manifest = 'examples/notifications/Cargo.toml'
cargo build --locked --manifest-path $manifest
$target = (cargo metadata --locked --no-deps --format-version 1 --manifest-path $manifest |
    ConvertFrom-Json).target_directory
$exe = Join-Path $target 'debug/chrovelleaf-notifications.exe'
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--capture', $nativeOutput)
& ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('--exercise')
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile', '-File',
    'tools/check-notifications-uia.ps1', '-Executable', $exe)
```

## WSLg checks

Build on Fedora 44 WSL2 once per protocol with the same manifest and a Linux Cargo target directory. Use `--no-default-features --features wayland` for the Wayland build and `--no-default-features --features x11` for XWayland. Keep a separately named copy of each debug executable. From Windows, run `tools/linux/check-notifications.sh` through `tools/with-desktop.ps1` with the two Linux executable paths and a Linux output directory. That script verifies the backend and the actual window system before running snapshots and directed input. Use each protocol's output directory separately with the comparison script.

### WSLg Wayland

WSLg 1.0.73, Fedora 44, Rust 1.96.0, Slint 1.19.1 and scale factor 1. The Wayland-only build connected to the projected WSLg socket, configured an xdg toplevel and committed a shared-memory buffer. The software renderer compared 44 states. The directed window trace passed the input sequence and the live five-second expiry.

### WSLg XWayland

WSLg 1.0.73, Fedora 44, Rust 1.96.0, Slint 1.19.1 and scale factor 1. The smoke test connected to the WSLg X11 socket, found the XWAYLAND extension and found the fixture PID's viewable X11 window. The software-renderer capture set compared 44 states. The WindowEvent trace passed the same autofocus, keyboard and pointer sequence and live five-second expiry as the Windows fixture.

## Host model updates and repeated announcements

The Slint testing backend exercises host model replacement, an in-place removal, retention of an exposed key after its row moves, timer resumption after focus leaves and one restoration after the focused queue empties. Host model changes produce zero dismissal requests in this trace.

The browser fixture observed separate alert nodes after two distinct keys posted identical text. The Windows UI Automation fixture invoked the application's Post actionable button twice and received two `LiveRegionChanged` events for “Document archived” from distinct runtime IDs. The Fedora testing backend passed the host-model regression. Both WSLg window protocols also passed the directed notification trace after the theme and Button integration. [Follow-up review evidence](https://github.com/recelilious/chrovelleaf/pull/75)

## Show all motion and interruption

Generate the pinned headless Chromium samples with `node reference/notifications.mjs --stack-motion`. Build the external notifications example against an extracted, audited archive with the distribution runner's `stageFixture` helper. Launch the built application with `--stack-motion DIRECTORY` and `SLINT_SCALE_FACTOR=1`. Windows uses `tools/with-desktop.ps1`. For WSLg, build with `--no-default-features --features wayland` and `--no-default-features --features x11`. Use the serialized Linux launcher with `-Desktop` for `tools/linux/smoke.py --require-exit --timeout 50 --logs LOG_DIRECTORY PROTOCOL -- EXECUTABLE --stack-motion DIRECTORY` on each protocol. The packaged example directs key and pointer events to its own window.

Run `node reference/compare-toast-stack-motion.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY` for each capture. It requires all 66 native and 54 browser frames, rejects unexpected capture names and duplicate index entries, and checks the nominal width trajectory against the measured endpoints and intermediate samples. It converts the native snapshots to PNG and records the actual sample times, native focus and visible model, flattened sRGB card bounds and backdrop color. Both fixtures cover expansion, collapse, a new lead arriving during expansion, host removal of the lead during collapse, and an Escape reversal during expansion. The fixtures use a 1320 × 600 light window, Arial, fine pointer settings and the bottom placement. The browser seeks the pinned animation clock to each sample. The native fixture records wall-clock sample time at the start of each software snapshot, including delays caused by rendering, snapshot work and event-loop scheduling.

The collapsed lead is intrinsically wider than the expanded lead in this fixture. The collapsed companions start at their projected widths and grow to the same intrinsic width as the expanded lead. Both expanded layouts put the older rows 64 and 128 px above the lead. Nominal motion paints the interpolated cards as one stack, with the returning Show all label above it as the lead message moves back to the upper row. Reduced motion retains separate static layouts for the crossfade.

The captured crate from `dc809f98da5e` contained 164 files and had SHA-256 `34fed9b3cec81ce2f777f9a6e2f561afc4c69f82049f9d4b7d1ab304a0792295`. The settled collapsed lead measured `(510, 500, 301, 84)` and the expanded lead measured `(513, 528, 294, 56)` on all three native platforms. Chromium's layout measured approximately `(508, 500, 305, 84)` and `(513, 528, 293, 56)`. Chromium's lead animation group measured 304.69, 299.94, 295.34 and 293.05 px at 0, 100, 200 and 400 ms. The replay checks native widths against adjacent reference samples using the actual elapsed time.

At those four requested times, the Windows lead's visible width was 300, 298, 294 and 294 px, and the two companion widths changed from 262 and 230 px to 294 px each. Wayland and XWayland also measured the lead at 298 px at the first intermediate sample, at 130 and 119 ms respectively. The lead narrows and its companions widen to a shared width in both implementations. The Chromium focus treatment can enlarge the colored footprint beyond the measured layout width.

The interruption comparison uses each available comparable Chromium frame and the relevant endpoint. The original width fixture measured an immediate native reflow on newest-first insertion. The retained-paint fixture below additionally checks the source and destination layouts during model changes. During reversal the width fixture compares the native interpolation within the browser's before-and-after bounds and checks the settled card positions and dimensions.

The deterministic Slint clock holds pointer input through 390 ms on collapse for either preference. At 430 ms reduced motion accepts input and nominal motion still holds it. At 630 ms both accept input. Expansion moves focus to the lead and blocks Undo until the shield clears. Newest-first insertion moves the focused toast one row farther from the lead while retaining its key. Escape reversal leaves focus on the region, and a host removal during collapse promotes the next toast without emitting a dismissal request.

Each packaged winit/software run produced 66 snapshots. The 400 ms columns report actual snapshot start times for the requested 400 ms sample. At those samples, the cards had reached their settled geometry in both motion preferences. The nominal Show all fade continued independently of card geometry. Pointer times are elapsed from the operation they probe.

| Platform | Nominal 400 ms sample, expand / collapse | Reduced 400 ms sample, expand / collapse | Nominal collapse, outside pointer blocked / accepted | Reduced collapse, outside pointer accepted |
| --- | ---: | ---: | ---: | ---: |
| Windows 11 | 411 / 403 ms | 447 / 434 ms | 471 / 653 ms | 491 ms |
| WSLg Wayland | 410 / 407 ms | 414 / 401 ms | 474 / 663 ms | 472 ms |
| WSLg XWayland | 457 / 448 ms | 761 / 561 ms | 518 / 671 ms | 652 ms |

The WSLg checks verified the projected Wayland socket, configured xdg toplevel and software buffer, and separately verified the XWayland socket and a viewable X11 window owned by the example. XWayland's reduced-motion outside probe ran after both deadlines in this capture. The deterministic clock and the earlier Windows and Wayland probes distinguish the two shield intervals. These observations measure software snapshots and events delivered directly to the fixture. Physical presentation timing and screen reader speech remain untested.

### Retained paint on queue changes

Run `node reference/notifications.mjs --stack-retention` to capture the pinned browser. Build the external consumer from an audited archive and run its `--stack-retention DIRECTORY` mode using the same serialized Windows and WSLg launchers. Use a 90-second smoke deadline for the longer WSLg fixture. Keep the output separate from the width fixture. Run `node reference/compare-toast-retention.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY` for each platform. It requires 70 browser and 84 native frames and checks removed paint, surviving row motion and the absence of outgoing paint when the next publication supersedes it.

The replay accepts elapsed software capture times of 120–350 ms for the predecessor, then 16–100, 115–235, 255–370, 390–500 and 510–650 ms for the five publication samples. Successive publication samples must be 60–190 ms apart. Before each repeated interruption, the fixture waits for distinct paint from the preceding publication, such as the arriving neutral card or a surviving colored card in its new band. It schedules retries through 315 ms and the replay checks the captured pixels. Substituting an actual stale predecessor frame from a diagnostic run failed the pixel check even with an otherwise valid timeline. Changing one elapsed time to 50 ms or compressing adjacent samples to 21 ms also failed. A separate deterministic test applies two edits in one event turn and observes only the final edit.

The model now retains paint for one source layout while rendering the current destination in the same transition. Matching keys interpolate a shared box in nominal motion. Removed cards move toward the edge and fade. Reduced motion keeps both layouts at their committed positions and fades between them. The outgoing paint carries text and passive affordances. Host-model edits update the live accessible tree independently, including an in-place edit that preserves the key, index and row count.

The deterministic tests verify that a departing Undo button stays absent from the accessible tree while its paint survives, an arriving Review or Details button has one accessible node, and the host emits no action or dismissal request for the changes. A second publication retains its own paint until its transition finishes, even when the preceding publication's nominal deadline has passed. The packaged fixture clicks Review or Undo before the change to calibrate the pointer position, then clicks the same position during the exit and expects zero actions. It also uses Tab and Enter to invoke the live Details control once after a same-key edit and once after a different-key removal.

All three external consumers used the 165-file archive from `376175df228a` with SHA-256 `06ae52d377230418a2fa26b741577d35d442eecad6e0542d0e209f8b1bcdcec4`. The Wayland run configured an xdg toplevel and committed a shared-memory buffer. XWayland connected to the X socket and reported a viewable window for the fixture process. Each passed 84 native frames and 12 directed inputs across both motion preferences.

| Window system | Six painted predecessor times | Witness pixels | Removal at the requested 120 ms sample, nominal | Same sample, reduced |
| --- | ---: | ---: | --- | --- |
| Windows | 128–172 ms | 6,668–9,932 | y=557 px at 135 ms | y=500 px at 138 ms |
| WSLg Wayland | 124–160 ms | 4,760–9,721 | y=556 px at 141 ms | y=500 px at 156 ms |
| WSLg XWayland | 127–148 ms | 5,600–9,859 | y=564 px at 158 ms | y=500 px at 164 ms |

The collapsed card started at `(510, 500, 301, 84)`. Nominal paint clipped at the window edge as it traveled. In repeated nominal removal, the outgoing row started from the preceding committed box near y=464 px and was measured at y=481 px at 85 ms on Windows, y=473 px at 60 ms on Wayland and y=480 px at 76 ms on XWayland. Chromium translated its 84 px collapsed card about 49 px at the controlled 120 ms sample. The native times measure the start of software snapshots and include event-loop scheduling delay. The unoptimized Windows software renderer delivered some frames outside the replay windows. The passing Windows run built the same staged archive with `cargo --config 'profile.dev.package.i-slint-renderer-software.opt-level=2' build --locked` and kept the same timing and pixel checks.

## Known differences

The Chromium 141.0.7390.37 and Slint fixtures use Arial, en-US, fine pointer settings, a 1320 × 600 viewport and DPR 1. The RTL placement scenario uses an ar-AE Spectrum provider. The 44 comparisons consist of 30 InlineAlert combinations, eight single-toasts, four additional placement/direction examples and two stack scenes. All three platform comparison reports were identical. The least exact InlineAlert region was 92.84% identical in raw RGB values. The least exact single-toast region was 90.70% identical. Single-toast horizontal fill width differed by at most 1 px. Region data includes glyph rasterization, text placement and rounded edges. The minimum across the four placement regions and two full-frame stack scenes was 72.48% exact pixels. Solid colors and geometry probes are asserted separately.

InlineAlert uses a Slint group with assertive liveness. The icon's vertical placement and the wrapped text column can differ from the CSS float. Toasts expose named groups, a region, separate live text and the associated buttons. A native property selects polite or assertive liveness for the toast text and the host supplies the outside focus target. Browser alert and alert-dialog roles have no exact Slint equivalent. The browser can leave focus on the document after a removed action control. The native example prefers another toast during keyboard removal and restores focus to its outside control when requested.

The native renderer uses a single shadow and two-dimensional decorative layers in the collapsed stack. Native nominal stack motion draws live cards and a separate Show all label. Browser View Transitions capture raster images with 3D perspective, plus-lighter blending and independent repositioning of lead affordances. Native queue interruptions redraw retained card data through the software renderer. The passive affordances approximate the original chrome and omit the transient focus ring. The software frame timing and channel blends differ from Chromium.

Untested conditions include macOS, native Linux outside WSLg, mixed DPI, coarse touch interaction, Linux assistive technology delivery, screen reader speech and physical presentation timing.
