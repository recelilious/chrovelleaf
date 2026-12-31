# Overlays and dialogs

Issue #31 provides eleven Slint imports for in-window overlays. Render the trigger alongside application content, and declare the overlay later in the window's paint order. Slint `absolute-position` gives an anchor in window-local logical pixels. Use the public `anchor` output when the trigger is a `DialogTrigger`. The window hosts both the trigger and panel. [Native API contract](overlays-contract.md)

```slint
import { Button, Dialog, DialogTrigger, OverlayFocusBackground, OverlayFocusHost } from "@chrovelleaf";

export component Example inherits Window {
    width: 640px;
    height: 440px;

    focus-host := OverlayFocusHost {
        modal-active: dialog.open;
        focus-request(request) => { dialog.handle-focus-request(request); }

        OverlayFocusBackground {
            blocking: focus-host.modal-active;
            focus-request(request) => { focus-host.route-focus(request); }
            origin := DialogTrigger {
                x: 24px;
                y: 24px;
                label: "Open";
                enabled: focus-host.background-enabled;
            }
        }

        dialog := Dialog {
            open <=> origin.open;
            guard-actions: true;
            heading: "Edit settings";
            initial-focus => { done.focus(); }
            restore-focus => {
                if (origin.enabled && origin.visible) { origin.restore-focus(); }
            }
            focus-content-first => { done.focus(); }
            focus-content-last => { done.focus(); }

            done := Button {
                text: "Done";
                enabled: dialog.actions-enabled;
                activated => { dialog.dismiss(); }
            }
        }
    }
}
```

If closing a dialog also opens a new native tool window, restore focus to an existing control first. Defer first-time window creation until the next event-loop turn and check that the dialog is still closed. Creating a native window inside the focus callback can re-enter Slint's change tracker. [Rust example and verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012.md#opening-a-native-tool-after-a-dialog-closes)

### Stock modal commands

Use one `OverlayFocusHost` per window and put its base content inside `OverlayFocusBackground`. Bind each background command's `enabled` to `focus-host.background-enabled` alongside its own eligibility. Set `guard-actions: true` on each dialog and bind its supplied child commands to `dialog.actions-enabled` alongside their own eligibility. Dialog close and AlertDialog buttons use this output internally. The output follows the open, active scope even while the exit paint is still visible. Custom accessibility handlers should check the same eligibility before changing application state. [Collection ActionBar example](actions.md#actionbar-behind-a-modal)

Place a nested overlay after its parent. For two layers, bind `modal-active: outer.open || inner.open` on the host and `active-layer: !inner.open` on the outer dialog. Route the host's `focus-request` to `inner.handle-focus-request(request)` while the inner dialog is open and to `outer.handle-focus-request(request)` otherwise. Forward both `OverlayFocusBackground.focus-request` and the outer dialog's `covered-focus-request` through `focus-host.route-focus(request)`. The sentinels recover traversal when Slint clears focus, and the innermost open dialog owns keyboard dismissal and pointer interception.

Keep each dialog mounted through exit and supply eligible targets in `initial-focus`, `focus-content-first` and `focus-content-last`. With no eligible child, the named surface can take focus. AlertDialog wires its own action endpoints. During `restore-focus`, choose the opening control or an eligible fallback if it is disabled, hidden or removed. Restore the inner trigger only while its outer scope is eligible and the outer trigger only while `background-enabled` is true. Reopening a guarded dialog during exit runs its initial-focus handoff again. Close the child before its parent when dismissing both programmatically.

Stock Slint can keep covered nodes discoverable as disabled or readable content. Host-controlled Rust or Slint callbacks that bypass the widgets should enforce their own command eligibility. The extended profile provides window-tree isolation. [Provider roles and checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/modal-provider-isolation.md)

`DialogContainer` owns a programmatic binding and exposes explicit `show()` and `dismiss()` calls. When the bound surface dismisses itself, observe its `closed(reason)` callback. State written through `open` remains silent. `TooltipTrigger` wraps a host trigger and binds its `hovered`, `focus-visible` and `pressed` signals. Bind the passive Tooltip to the state owner, and supply its text as the anchor's accessible description while showing if the anchor supports it. Tooltip adds no tab stop. For a tooltip hovered while focus is outside the wrapper, a window-level Escape handler can call `TooltipTrigger.dismiss()`.

Place adjacent or related tooltips in a `TooltipTimingScope` to share warm-up and handover. Give each trigger a distinct positive `timing-id` within its scope. Bind `timing <=> scope.timing` on each trigger and bind the surface's `open` and `skip-transition` to the trigger's `showing` and `skip-animation`. Each window or independent host can instantiate its own scope. The default trigger ID of zero preserves standalone timers. Call `scope.forget(id)` before removing a grouped member. [Tooltip timing contract](overlays-contract.md#tooltip-timing-scope)

## Runnable consumer

The example uses the same Cargo library path and Slint version as an external consumer. It uses the shared native Button and Pressable for actions, shared Heading for title layout and the shipped Spectrum cross and alert-triangle glyphs. The two shared glyphs use the existing artwork provenance and license. The information, help and notice-square artwork in this family consists of authored Slint shapes. [Shared artwork provenance](https://github.com/recelilious/chrovelleaf/blob/main/docs/artwork-contract.md) · [Cargo consumer setup](build.md) · [Generated overlay token sources](overlays-tokens.json)

```powershell
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

The other demo names are `alert`, `custom`, `fullscreen`, `takeover`, `popover`, `help`, `help-popover`, `container`, `tooltip` and `nested`. Use Enter or Space on the trigger, Tab and Shift+Tab within a dialog, and Escape to dismiss. In the tooltip demo, hover for 1.5 seconds or Tab to the Open button.

## Reproduction

Run the quota gate with the main checkout before each validation phase. Use the shared desktop wrapper for launches and keep the output under the main checkout's ignored `.project-local` directory. The browser uses a dedicated headless Chromium page. Native verification uses Slint WindowEvent dispatch targeting the example window.

```powershell
$project = 'E:/Dev/chrovelleaf'
$evidence = "$project/.project-local/overlays"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
node "$project/tools/quota/quota.mjs" gate $project
node tools/generate-overlay-tokens.mjs --check "$project/.project-local"
npm ci --prefix reference
npm exec --prefix reference -- playwright install chromium
node reference/overlays.mjs "$evidence/reference"
cargo build --locked --manifest-path examples/consumer/Cargo.toml --example overlays
$exe = "$env:CARGO_TARGET_DIR/debug/examples/overlays.exe"
& "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-overlays-windows.ps1', '-Executable', $exe, '-Output', "$evidence/windows"
)
& "$project/tools/with-desktop.ps1" -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-overlays-uia.ps1', '-Executable', $exe
)
node tools/compare-overlays.mjs "$evidence/reference" "$evidence/windows" "$evidence/windows/comparison.json"
```

For Fedora WSLg, build each protocol variant through the Linux queue. Hold the desktop mutex only during the windowed run. The runner traces the directed behavior test through a drawable winit/software window and a successful process exit, then captures both scale factors. [WSLg tooling](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md)

```powershell
$build = @'
set -euo pipefail
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
cargo +1.96.0 build --locked -j2 --no-default-features --features PROTOCOL \
    --manifest-path examples/consumer/Cargo.toml --example overlays
mkdir -p "$CARGO_TARGET_DIR/overlay-review"
cp --reflink=auto "$CARGO_TARGET_DIR/debug/examples/overlays" "$CARGO_TARGET_DIR/overlay-review/overlays-PROTOCOL"
'@
$verify = @'
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
bash tools/check-overlays-wslg.sh PROTOCOL \
    /mnt/e/Dev/chrovelleaf/.project-local/overlays/review-wslg-PROTOCOL \
    "$CARGO_TARGET_DIR/overlay-review/overlays-PROTOCOL"
'@
$worktree = (Get-Location).Path
foreach ($protocol in 'wayland', 'x11') {
    & "$project/tools/with-linux.ps1" -Worktree $worktree -Command ($build.Replace('PROTOCOL', $protocol))
    if ($LASTEXITCODE -ne 0) { throw "Build failed for $protocol." }
}
$failed = @()
foreach ($protocol in 'wayland', 'x11') {
    & "$project/tools/with-linux.ps1" -Worktree $worktree -Desktop -Command ($verify.Replace('PROTOCOL', $protocol))
    if ($LASTEXITCODE -ne 0) {
        $failed += $protocol
        continue
    }
    node tools/compare-overlays.mjs "$evidence/reference" "$evidence/review-wslg-$protocol"
    if ($LASTEXITCODE -ne 0) { $failed += $protocol }
}
if ($failed) { throw "Verification failed for $($failed -join ', ')." }
```

The browser fixture saves settled screenshots, DOM geometry and styles in both themes at DPR 1 and 2 with a 640 × 440 CSS-pixel viewport. It also saves observations of focus, outside dismissal, alert action order, nested Escape, disabled and removed origins, and tooltip cold hover. The native fixture saves RGBA framebuffers and surface rectangles at scales 1 and 2. The comparator asserts sampled interior and modal backdrop colors and reports the geometry delta for each case. Text, shadow and arrow rasterization remain visible in the artifacts for further comparison.

## Local platform evidence

The source and captures were checked on 2026-12-02. The browser ran Playwright Chromium 141.0.7390.37 with sRGB, en-US, a fine pointer and no remote fonts. The 60 browser states are 15 scenes at each combination of light/dark and DPR 1/2. Native clients use Slint 1.19.1, winit, the software renderer and the environment's system fonts.

| Platform | Observed result |
| --- | --- |
| Windows 11 build 26200.8655 | Built and ran the external example. Passed directed focus, pointer, collision, motion and tooltip tests. The comparator passed 60 panel-fill and sampled modal-backdrop cases at scales 1 and 2. The updated Popover passed the 24-state [arrow comparison](#popover-arrow-comparison). |
| Fedora 44 in WSL2, isolated Weston 15.0.1/Pixman | The #67 Wayland software client committed a shared-memory buffer to its configured top-level surface and received a compositor frame callback. Its directed suite, 14 horizontal raster cases and 60 panel-fill and sampled backdrop comparisons passed. |
| Fedora 44 in WSL2, isolated X.Org Xvfb 21.1.26 | The #67 X11 software client connected to the private socket and mapped an `IsViewable` window. Its directed suite, 14 horizontal raster cases and 60 panel-fill and sampled backdrop comparisons passed. |
| Fedora 44 in WSL2, WSLg projected Wayland | The updated frameless host window passed the directed suite with successful exit and passed the 60 panel and 24 arrow comparisons at scales 1 and 2. WSLGd reported Weston/RDP terminated with signal 11 during both the cached and updated decorated runs. See [projected WSLg diagnosis](#projected-wslg-diagnosis). |
| Fedora 44 in WSL2, WSLg 1.0.73 XWayland | Both the cached #67 and updated clients mapped an `IsViewable` window, passed the directed suite with a successful exit and passed all 60 comparisons at scales 1 and 2. The updated client also passed the 24-state arrow comparison. |
| Physical Linux hardware, macOS, other targets | Untested for this family. Native assistive technology on Linux, system IME, high-refresh presentation and input latency are unmeasured. |

### Projected WSLg diagnosis

The first retest reused the two existing protocol-specific #67 binaries on the current Fedora project launcher. On projected Wayland, the decorated `--probe` connected and reported a drawable software window. The decorated `--verify` client acknowledged its top-level configuration, committed 640 × 440 shared-memory buffers and received two compositor frame callbacks. A subsequent commit was followed by `Broken pipe (os error 32)` before the first completed dialog assertion and before client teardown. The next two Wayland processes reported `Could not find wayland compositor` at startup. The first connection and frames establish that the dedicated Wayland build and the 640 × 440 buffer worked initially. The connection loss occurred during the run.

WSLGd's `/mnt/wslg/stderr.log` recorded its Weston process with the RDP backend terminating with signal 11 during both decorated runs (20:25:51 and 20:32:05 Sydney time). `/mnt/wslg/weston.log` recorded new compositor startup after both incidents. The updated decorated client also exited with status 1. The server restart accounts for the pipe error and temporarily missing socket. The logs establish a compositor process crash. They contain no crash stack that identifies the failing Weston function.

With `--frameless`, the updated Wayland client used the same dedicated feature, 640 × 440 logical content and directed test. It connected to the projected socket, configured an xdg toplevel, committed a shared-memory buffer and exited successfully after the test. The scale-2 captures contain 1280 × 880 physical pixels. Those captures and the decorated client’s initial 640 × 440 buffers establish that those buffer sizes can render on this host. The successful frameless runs isolate the observed failure to the decorated window condition. The host application owns window decorations.

Pass `--frameless` as the fourth argument to `tools/check-overlays-wslg.sh` for the projected Wayland verification. For the separate arrow comparison, run the executable as `overlays --frameless --capture-arrows <output>` at each scale. Run the projected XWayland fixture with its default decorations.

### Isolated display servers

To repeat the isolated runs, use the two binaries prepared above. Run the block in Fedora through `with-linux.ps1` without `-Desktop`. Set `evidence` to a fresh ignored output directory on the mounted Windows drive. Each invocation starts a private display server and uses directed input. [Isolated display servers](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md)

```bash
for protocol in wayland x11; do
  binary="$HOME/.cache/chrovelleaf/linux-smoke/overlay-review/overlays-$protocol"
  python3 -B tools/linux/isolated.py --logs "$evidence/$protocol-verify" \
    --require-exit --timeout 30 "$protocol" -- "$binary" --verify
  for scale in 1 2; do
    python3 -B tools/linux/isolated.py --logs "$evidence/$protocol-capture-$scale" \
      --require-exit --timeout 30 "$protocol" -- env SLINT_SCALE_FACTOR="$scale" "$binary" --capture "$evidence/isolated-$protocol"
  done
done
```

Run `node tools/compare-overlays.mjs <reference> <isolated-wayland>` and its X11 equivalent on the development host. The audit and consumer verification use the shared packaging tool. From a clean source checkout, run:

```powershell
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture consumer --example overlays --run -- --verify-headless
```

## Comparison scope and known differences

| Control or part | Compared states and observed differences |
| --- | --- |
| Dialog, DialogTrigger | Opening focuses the dialog, Tab wraps in both directions, Escape closes the active layer, and the host example restores focus or uses its fallback. The settled M dialog was 6 logical px taller on Windows and 3 taller on both tested Fedora paths than Chromium. The reference moves initial focus after entering unless a child requested focus. The native layer moves focus on its next timer tick. |
| AlertDialog | The primary autofocus and close-before-action trace passed. The tested confirmation panel was 1 px taller on Windows and 4 px shorter on both tested Fedora paths. Other action variants are implemented, with the destructive primary action covered by the keyboard trace. Warning glyph rasterization and all variant/theme combinations remain unmeasured. |
| CustomDialog, DialogContainer | The tested fit-content frame matched Chromium's 184 × 100 px. Programmatic opening and Escape dismissal passed. A user request originating inside a bound surface is delivered through the surface's `closed` callback. |
| FullscreenDialog | The inset variant matched 600 × 400 px. Both takeovers covered the visible viewport. Chromium's element extended another 440 px below it due to the S2 mobile-browser toolbar allowance. |
| Popover | The centered case, four edge flips and RTL start alignment matched within 0.02 logical px with the fixture's 70 × 32 px anchor. Native tests also disabled flipping, moved the anchor while open and reversed an in-progress animation. The rounded arrow uses the pinned path geometry. The arrow and panel share paint order and opacity. See [Popover arrow comparison](#popover-arrow-comparison) for the shadow limits. |
| ContextualHelp, ContextualHelpPopover | Both settled panels were 2 px taller on Windows and matched Chromium on both tested Fedora paths. Pointer activation and Escape passed for the integrated trigger. The authored help and information glyphs approximate the upstream icons. |
| Tooltip, TooltipTrigger | Keyboard focus showed the tooltip immediately. Cold hover, delayed leave, Escape and press were exercised in the native client. Grouped triggers share warm-up and can hand over immediately. The native panel was 4.45 logical px narrower and its left edge was 2 px farther right in the label sample. |

The comparator checks interior surface RGB exactly and modal backdrop RGB within one channel value. It reports the browser and native rectangles separately from those assertions. Typography, focus-ring, shadow, arrow and full-frame pixel parity remain unverified. The live interactive subtree is hidden when the layer closes. A host-supplied image can retain its paint through the exit under the existing panel clipping and opacity. See [overlay motion preferences](#overlay-motion-preferences) for measured media preferences and native suppression.

Slint 1.19.1 exposes Group and Text as the closest accessible roles here. The reference exposes dialog, alertdialog and tooltip roles with linked labels and hides the background tree while modal. In-window pointer interception and Tab containment are implemented. Windows UI Automation exposed the named Overlay group and its Done and Continue buttons. It also exposed the background Before button while the modal was open. The host must manage assistive-technology isolation. Browser removal of a trigger leaves focus on the document. The native fixture verifies explicit host fallback for disabled or hidden triggers.

## Overlay motion preferences

Pinned Chromium 141.0.7390.37 ran the same opacity and travel transitions under `no-preference` and `reduce`. The Dialog panel reported 250 ms after a 160 ms entry delay, and its backdrop reported 250 ms with no delay. Both exited over 130 ms. The anchored Popover and Tooltip reported 200 ms with no delay in either direction. The comparison observed partial frames, changes in position, and continued motion after changing the media preference during entry and exit. Each reversal kept the DOM surface and existing focus. Dialog and Popover resumed focus on the trigger after unmount. Tooltip focus stayed on its trigger. The 250 ms and 160 ms figures are transition parameters from the active browser animation, independent of the wall time from changing React state to observing a frame. [Pinned modal](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Modal.tsx) · [Pinned popover](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [Pinned tooltip](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tooltip.tsx)

Native overlays deliberately settle immediately when their `reduced-motion` binding becomes true. The same path handles application-supplied updates to `ChrovelleafTheme.system-preferences` from the documented preference bridge. Enabling it during the modal delay finishes entry at the open position and full opacity, including the backdrop. Enabling it during exit removes the paint and resolves the normal restore-focus policy. Clearing the preference keeps the settled endpoint until a later transition. Tooltip stays passive. Dialog and Popover's composed live exit can keep an already selected outside focus target when the host registers the existing visible-focus guard. [Overlay contract](overlays-contract.md#motion-and-comparison)

The Slint 1.19.1 compiler gates new property transitions using the platform preference even when the application binding is false. Windows winit reads the client-area animation setting into that context. A context-only preference update during an existing transition leaves its previously sampled animation running. This was tested by writing the same Slint context in the dedicated test process, with the machine's Windows and Linux settings left intact. Applications that need to interrupt a live transition feed the preference change through the existing overlay binding or theme snapshot. [Compiler gate](https://docs.rs/crate/i-slint-compiler/1.19.1/source/llr/lower_expression.rs) · [Slint animation runtime](https://docs.rs/crate/i-slint-core/1.19.1/source/properties/properties_animations.rs) · [Windows settings adapter](https://docs.rs/crate/i-slint-backend-winit/1.19.1/source/windows_settings.rs)

Run the reference in a dedicated headless page. Stage the native fixture against the audited stock archive and build with the project's pinned Rust toolchain. Apply `--observe-baseline` only when collecting the pre-fix behavior. The default run asserts full motion, reversal, platform suppression, the first sampled reduced frame, the backdrop and panel endpoints, focus during close and reversal, and stability after clearing reduction.

```powershell
node reference/overlays.mjs "$evidence/browser" --motion-preference-only
node tools/overlay-motion-preference/stage.mjs $archive "$evidence/native"
if ($LASTEXITCODE) { throw "Staging failed" }
cargo update --workspace --offline --manifest-path "$evidence/native/app/Cargo.toml"
if ($LASTEXITCODE) { throw "Lock update failed" }
$manifest = "$evidence/native/app/Cargo.toml"
$target = "$evidence/native/target"
$motionFixture = "$target/debug/overlay-motion-preference.exe"
$previousScale = $env:SLINT_SCALE_FACTOR
try {
    $env:SLINT_SCALE_FACTOR = $null
    cargo test --locked --offline --manifest-path $manifest --target-dir $target
    if ($LASTEXITCODE) { throw "Clock check failed" }
    cargo build --locked --offline --manifest-path $manifest --target-dir $target
    if ($LASTEXITCODE) { throw "Fixture build failed" }
    foreach ($scale in 1, 2) {
        $env:SLINT_SCALE_FACTOR = "$scale"
        & "$project/tools/with-desktop.ps1" -Program $motionFixture
        if ($LASTEXITCODE) { throw "Motion check failed at scale $scale" }
    }
} finally {
    $env:SLINT_SCALE_FACTOR = $previousScale
}
```

Leave `SLINT_SCALE_FACTOR` unset at build time so the same application can use both scales. For an optimized build, add `--release` to `cargo build` and select the `release` executable. The fixture compares the requested scale with the actual window and snapshot dimensions.

For Fedora, build separately with `--no-default-features --features wayland` and `--no-default-features --features x11`. Run through the projected-client smoke checker with `--require-exit` and the project desktop mutex. Pass `--frameless` to the Wayland fixture. The native receipt samples Slint state and a software framebuffer. It tracks application behavior at each probe. Physical display presentation requires separate measurement.

The Windows archived consumer recorded the following panel opacity after switching preferences during motion. The opening probe for Dialog switched during the delay. The closing probe switched from a partial fade and used a theme snapshot. In the candidate, the corresponding opening frame contains the panel, and the closing frame has neither panel paint nor backdrop. Both endpoints held when the preference cleared. The baseline strict check rejected the unchanged modal during the delay.

| Application preference update | Dialog before → after | Popover before → after | Tooltip before → after |
| --- | ---: | ---: | ---: |
| During entry | 0.00 → 1.00 | 0.12 → 1.00 | 0.11 → 1.00 |
| During exit | 0.83 → 0.00 | 0.92 → 0.00 | 0.95 → 0.00 |

The separately archived Windows overlays consumer also passed its general and headless suites, Tooltip handover, retained exit paint, and the live Dialog and live Popover regressions. Those runs exercise opening, Escape, focus restoration, pointer routing, reversal, and the zero-sampler-call reduced-motion case.

On 2026-12-11, both the baseline and candidate archives ran the dedicated fixture on Fedora 44 under WSLg using Rust 1.96.0, Slint 1.19.1 and a 440 × 320 logical winit/software window at 1×. All four clients presented and exited with code 0. The frameless Wayland clients configured an xdg toplevel and committed a `wl_shm` buffer. The decorated XWayland clients became `IsViewable`. The candidate reached opacity 1 with panel pixels on the first sample after enabling the app preference during entry. Switching the theme snapshot during exit reached opacity 0 with no panel pixels. These endpoints held after clearing the preference. The baseline retained partial exit paint on both paths, with opacity between 0.83 and 0.95 across the three components at the equivalent exit checkpoint. The candidate also kept a programmatically selected outside focus target in the live Dialog and Popover checks on both protocols. The native samples came from debug builds. Decorated projected Wayland, physical Linux desktops, macOS and live operating-system preference changes were outside this comparison.

### Linux portal delivery

The stock consumer subscribes with `chrovelleaf::preferences::watch`, applies each motion snapshot to `ChrovelleafTheme.system-preferences` on the Slint UI thread, and uses the controls' default theme bindings. The runner owns `org.freedesktop.portal.Desktop` on a disposable D-Bus session and emits `org.freedesktop.portal.Settings.SettingChanged` for the `org.freedesktop.appearance/reduced-motion` key. It exercises the direct mundy path without changing desktop settings. The pinned Chromium comparison above still describes browser media preferences.

Build from the audited stock archive on the guarded Fedora session. Use a task-owned `CARGO_TARGET_DIR` and the corresponding `app-wayland` or `app-x11` binary. Run the fixture with the project desktop guards. The Wayland runner selects a frameless host. The XWayland runner verifies the fixture window becomes viewable. The fixture takes software framebuffer snapshots and reads focus through its own Slint items.

```bash
node tools/overlay-motion-preference/stage.mjs "$archive" "$stage"
cargo +1.96.0 update --workspace --offline --manifest-path "$stage/app/Cargo.toml"
for protocol in wayland x11; do
    cargo +1.96.0 build --locked --offline -j2 --manifest-path "$stage/app/Cargo.toml" \
        --no-default-features --features "$protocol,portal"
    cp "$CARGO_TARGET_DIR/debug/overlay-motion-preference" "$stage/app-$protocol"
done

# Run this part with the desktop guard and a new output directory.
for protocol in wayland x11; do
    uv run --no-project --with dbus-next==0.2.3 python3 -B tools/linux/preferences-portal.py \
        "$stage/app-$protocol" --overlay "$protocol" --output "$evidence/$protocol"
    uv run --no-project --with dbus-next==0.2.3 python3 -B \
        tools/overlay-motion-preference/check-portal-negatives.py "$evidence/$protocol/timeline.json"
done
```

Each run requires 14 ordered interventions. The Dialog entry delay and the active entry and exit of each control run once with its default theme binding and once with an explicit full-motion override. Theme-bound cases snap while the panel is still delayed or visibly transitioning. The full-motion controls continue moving after receiving the same private signal. Each clear preserves the settled pixels and focus and allows later ordinary transitions. Dialog and Popover return focus to their origin on close. Tooltip keeps origin focus throughout. A change sent while the old watcher is dropped leaves the theme unchanged. A new subscription reads the cleared value, and an explicit `reduced-motion: true` still applies.

The original portal run on `fc0cc1c` waited 300 ms before each Dialog case to isolate the settings signal. Earlier runs immediately after a completed fade exposed a shorter offset. The [Dialog reopening check](#dialog-reopening-after-a-fade) below tests that path directly.

On 2026-12-11 the Fedora 44 debug clients used Rust 1.96.0, Slint 1.19.1 and software rendering in a 440 × 320 window at 1×. Both ran the audited stock revision `fc0cc1c70c720d958fc2092e0c124895debe7e4f`, archive SHA-256 `974de5c948b8f293abdcce74ccc89d06b3bab3b6d6ff2efdce168c8322149389`. Each presented a projected frame and exited 0 with 30 settings signals, 31 UI-thread snapshots and 66 paint samples. The separate #400 fixture also passed on both clients.

| WSLg path | Signal to UI callback, min / median / max | UI callback to the first software sample, min / median / max | Dialog delay at callback |
| --- | ---: | ---: | ---: |
| Frameless Wayland | 2.41 / 8.01 / 11.61 ms | 13.47 / 16.30 / 23.46 ms | 76.84 ms |
| XWayland | 1.75 / 7.15 / 10.25 ms | 12.61 / 15.10 / 18.51 ms | 71.43 ms |

Each timing summary uses the 14 interventions from one run. Signal-to-UI time includes asynchronous D-Bus and event-loop delivery. The software sample interval includes polling and capture. A separate Wayland run delayed the first exit signal by 250 ms. The fixture rejected it after receiving that signal with panel opacity already at 0 and 304 ms elapsed. Both successful timelines also rejected a missing Popover override exit with no signal, callback or paint records, an absent resubscription snapshot, an absent clear signal and a corrupted Tooltip exit sample. The GNOME fallback, live operating-system changes, decorated Wayland, physical display timing, macOS and Windows were outside this portal-specific run.

## Dialog reopening after a fade

A new Dialog starts 20 logical pixels below center. Reversing the exit of a fully open Dialog keeps the same panel centered. Those paths used to share an unfinished 250 ms translation after the 130 ms fade. Now the panel holds its centered position through the fade. Once opacity reaches zero, it resets the hidden position immediately for the next entry.

Two runs of the [motion preference fixture](#overlay-motion-preferences) in pinned Chromium 141.0.7390.37 followed the actual element identity under both media preferences. The exiting element survived a reversal without translation. After unmount and focus restoration, a different element started 20 px below center during its 160 ms entry delay. [Source and behavior contract](overlays-contract.md#motion-and-comparison)

The same downstream probe ran against the audited stock archives at `fc0cc1c` and `aec7d336f82ba3033652d1814cf74018310c6083`. The latter contained 173 files and had SHA-256 `ae2c5fb323841e237a349b687312cb555a2edace639ce3b63baf9647f1e8ab95`. Both used winit/software at 1× in a 440 × 320 window. The table reports vertical distance from the settled position in logical pixels.

| Client | Reverse during exit, before | Reverse during exit, fixed | Reopen after exit, before | Reopen after exit, fixed |
| --- | ---: | ---: | ---: | ---: |
| Windows 11 | 0.67 | 0 | 13.86 | 20 |
| Fedora 44, WSLg Wayland | 0.72 | 0 | 13.58 | 20 |
| Fedora 44, WSLg XWayland | 0.63 | 0 | 13.16 | 20 |

With the fixed archive, the [Linux portal test](#linux-portal-delivery) also passed without the extra 300 ms wait. Each WSLg client completed all 14 interventions with 30 signals, 31 UI deliveries and 66 paint samples. The checker rejected four damaged traces per client. The separate motion probe again measured 0 px on reversal and 20 px on reopening on Windows and both WSLg paths.

Run the [motion fixture](#overlay-motion-preferences) with the retained archive. Pass `--observe-baseline` only when measuring the earlier library. The normal run checks the offset within 0.1 px, requires reopening less than 250 ms after close began, and samples during the entry delay. It checks that a reversal keeps child focus, each completed close restores focus exactly once and a fresh presentation focuses its child. These are directed state changes and software snapshots. For interrupted entry, see [closing during entry](#closing-a-dialog-during-entry).

## Closing a Dialog during entry

Closing a partially visible Dialog used to jump straight to center. Now the original slide continues while opacity reverses. If you reopen during that fade, the child keeps focus and the slide keeps moving. A completed close returns focus once, after both transitions have finished. [Motion contract and pinned source](overlays-contract.md#motion-and-comparison)

The browser probe closes on the first frame with at least 0.35 opacity. Two runs in Chromium 141.0.7390.37 at 640 × 440, DPR 1, covered both motion preferences. The browser reported a 60.22–60.32 ms fade from approximately 0.464 opacity. In a separate reversal the entry resumed after a 160 ms delay and took 154.42–154.91 ms. The original 250 ms translation continued even when the panel was transparent.

The downstream test uses a controlled clock to close 255 ms after opening, then checks the shortened fade and the slide independently. It also reopens 16 ms into a fade, checks the shortened return, and switches on reduced motion during the transparent tail of another close. The old Windows archive at `aec7d33` failed the first close with an immediate jump from 12.70 px to zero. The controlled test passed on Windows and Fedora. The fixed archive at `493d32c431adc5074e0610fe970c18ee052af37e` contains 173 files and has SHA-256 `84cfba8809d56379b3f47b3782c24c1fb492452be061e0967ba8b1cc50cdd60d`.

### Native samples

These are directed winit/software runs on Windows 11 and Fedora 44 under WSLg on 2026-12-11. The 440 × 320 logical window produced 440 × 320 and 880 × 640 framebuffers. Each sample below is from a debug build. The starting offset varies with the first eligible event-loop tick.

| Client | Scale | Offset before → immediately after close | Offset at first transparent sample | Child still focused |
| --- | ---: | ---: | ---: | --- |
| Windows | 1× | 12.86 → 12.86 px | 5.49 px | Yes |
| Windows | 2× | 10.33 → 10.33 px | 1.55 px | Yes |
| WSLg Wayland | 1× | 11.18 → 11.18 px | 2.83 px | Yes |
| WSLg Wayland | 2× | 8.03 → 8.03 px | 0.71 px | Yes |
| WSLg XWayland | 1× | 12.53 → 12.53 px | 5.01 px | Yes |
| WSLg XWayland | 2× | 8.67 → 8.67 px | 0.55 px | Yes |

All six optimized runs also preserved the exact offset on dismissal. The first transparent sample arrived 50–59 ms after the close request, with 3.43–4.77 px left to travel. The first post-close receipt with restored focus arrived at 156–163 ms. These elapsed times include event-loop polling and, for the final receipt, software capture. They do not measure display latency.

The fixture records the host's reopen request, the UI change handler and a sample during the delay separately. In one XWayland 2× run opacity was 0.333 at the request, 0.316 at the handler and 0.316 during the delay. The fade can advance before the UI processes a write. The test checks continuity at the write and a stable delay from the applied value. The controlled clock checks both sides of the reversal on the same tick.

Both [Linux portal runs](#linux-portal-delivery) also passed on this archive with 14 interventions per client. These observations cover visible entry and a child in a live Dialog. The next section covers the transparent delay and the other modal variants.

## Closing during the entry delay

A modal can own focus before you see its panel. Keep the component mounted and change `open` to dismiss it. If you remove it immediately, it cannot complete the slide or return focus. This applies to Dialog, CustomDialog, AlertDialog, FullscreenDialog and its takeover variant.

| When you close | What happens next |
| --- | --- |
| During the first 160 ms | The backdrop reverses from its current opacity. The transparent panel completes its original 20 px slide, then returns focus once. |
| Close, then reopen during that delay | The same child keeps focus. Travel continues on its original clock. Opacity waits another 160 ms and rises over 250 ms. |
| After entry finishes | The centered panel fades over 130 ms. Focus returns after removal. |
| With the native reduced-motion binding enabled | The transition ends immediately. |

**An action can still fire during exit.** Pressing Escape twice closes once. With the AlertDialog primary button focused, two distinct Enter presses produce one close and **two** primary actions. Disable the action while handling a request that must run only once. For a paint-only exit, set `live-content-exit: false`. That also changes when focus returns. [Motion contract and upstream source](overlays-contract.md#closing-during-the-entry-delay)

### Reproduce the delay checks

Use a fresh evidence directory and the [staged motion fixture](#overlay-motion-preferences). Run the browser and native clients separately. Keep the scale loop from that example for native runs.

```powershell
node reference/overlays.mjs "$evidence/delay" --modal-delay-only
cargo test --offline --locked --manifest-path $manifest --target-dir $target modal_delay
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $motionFixture -ArgumentList @('--modal-delay')
```

Two independent Chromium 141.0.7390.37 runs against S2 1.8.2 each passed 30 motion cases and six keyboard sequences at 640 × 440, DPR 1, light theme. The motion cases cover both media preferences. The keyboard probe waits for an active slide with a transparent panel before sending two separate presses. Checking only backdrop opacity can select the first unstyled frame of an alert.

The archived consumer at `493d32c` returned focus immediately when dismissed at 80 ms. The corrected archive at [`25f49aa`](https://github.com/recelilious/chrovelleaf/commit/25f49aa55bfe7bcfd110932886577d9089b8b7ba) has SHA-256 `4ce0bdf9d552cc8a39739f8928ec0e41a790f9e0262550d8957488a48fcfce61`. On Windows and Fedora the controlled clock checks 25 sequences and six keyboard cases. After an 80 ms dismissal the corner channel returns from 114 (±1) to 128 within 35 ms. The child still owns focus at 409 ms. At 410 ms the origin receives focus once, unless the host has moved focus elsewhere.

All 180 native window cases passed. Each of the 12 configurations ran early dismissal, immediate reopening and settled dismissal on five presentations. The clients used winit with software rendering on Windows 11, Fedora 44 WSLg Wayland (frameless) and WSLg XWayland, in debug and release at 1× and 2×. The viewport was 440 × 320 logical pixels. In the 60 early dismissals, the host closed at 65–87 ms and first observed focus back on the origin at 410–418 ms, measured from opening. These are event-loop observations. Physical presentation, decorated Wayland, a Linux desktop outside WSLg and macOS were untested.

The Windows consumer also passed the general, live Dialog, live Popover, retained paint and Tooltip handover regressions. Both WSLg paths passed the [private portal checks](#linux-portal-delivery) on the same archive.

## Reversing an anchored transition

A command menu dismissed just after opening should disappear quickly. For example, closing at 25% opacity takes 50 ms. Reopening at the same opacity takes 150 ms. The [motion contract](overlays-contract.md#reversing-an-anchored-transition) uses the current eased opacity for both the remaining duration and the distance from the anchor. The full transition takes 200 ms.

The paint-only Popover freezes at the captured opacity until the exit clock starts. Previously, a capture at 50 ms followed by a 17 ms wait could jump from 0.409 to 0.579 before fading out. Reopening during that wait now cancels the pending exit and resumes entry from the captured value.

### Reproduce the reversal checks

Use the [staged motion fixture](#overlay-motion-preferences) and its scale loop. Run the browser reference separately.

```powershell
node reference/overlays.mjs "$evidence/anchor" --anchor-reversal-only
cargo test --offline --locked --manifest-path $manifest --target-dir $target anchor_reversal
& "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program $motionFixture -ArgumentList @('--anchor-reversal')
```

Two Chromium 141.0.7390.37 runs compared S2 1.8.2 Popover, Menu and Tooltip on all four sides in a light 640 × 440 viewport at DPR 1. The probe waits for placement and active translation before reversing. It checks both directions, surface identity and focus. The [menu comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/menus-verification.md#command-popup-escape-focus-comparison) also covers actual Escape dispatch.

The archived consumer at [`665ef2f8`](https://github.com/recelilious/chrovelleaf/commit/665ef2f825f02536b2092da3041bc83db27b31ab) has SHA-256 `38e8a7ce6da3184d3b78cdfb2966a76d7c2baf873c6ccca0b1223419f06c59f0`. Controlled clocks on Windows and Fedora exercised interruptions at 17, 50, 80 and 140 ms, including a second reversal, reduced motion and a delayed capture handoff.

The live fixture used a 440 × 320 logical-pixel winit/software window. It tested paint-only Popover, live Popover and Tooltip on all four sides in debug and release at 1× and 2× on Windows 11, Fedora 44 WSLg Wayland (frameless) and WSLg XWayland. All 144 cases passed. Across 288 reversed transitions, the largest absolute difference between the predicted duration and the event-loop observation was 16.4 ms rounded up. The live test allows 55 ms for scheduling and sampling. These measurements do not establish physical display timing. Decorated Wayland, standalone Linux desktops and macOS remain untested.

## Dialog live exit

`Dialog` keeps its children live during the fade, including their accessibility names, keyboard actions and pointer input. Dismissal releases Tab containment immediately. While focus is still inside, a fresh Escape press is consumed without another close notification when the shortcut is enabled. Auto-repeat and Escape from outside the dialog reach the application. The `restore-focus` callback can run when the children leave the window. Explicit host reduced motion still closes immediately. Keep `Dialog` mounted and bind its `open` property when composing it through a trigger. AlertDialog, CustomDialog and both FullscreenDialog variants share this lifecycle.

If the application can move focus elsewhere during the fade, its existing `restore-focus` handler can check whether it should move focus back. With the `overlay-exit-paint` Cargo feature, a window can instead register a focus query against the pinned Slint runtime. This query also works in a window that never uses the paint sampler.

```rust
ui.global::<OverlayExitCapture>()
    .on_has_visible_focus(chrovelleaf::overlays::exit_focus_guard(ui.as_weak()));
```

The query preserves a focused item that remains visible after Dialog content hides. Import and re-export the same `OverlayExitCapture` global used by the optional sampler below.

## Popover live exit with composed content

For fitting content whose pointer targets you control, keep `Popover` mounted through the fade. Set `live-content-exit` and bind each press control's `pointer-enabled` to the Popover's `pointer-interactive` output. The flag disables pointer press, hover and click focus. Keyboard focus, keyboard actions and accessible activation still follow the control's ordinary `enabled` property.

```slint
import { Button, Popover } from "@chrovelleaf";

export component PopoverWindow inherits Window {
    in-out property <bool> popup-open;
    origin := Button {
        x: 24px; y: 24px; text: "Open";
        activated => { root.popup-open = true; }
    }
    popup := Popover {
        open <=> root.popup-open;
        live-content-exit: true;
        anchor: { x: origin.absolute-position.x, y: origin.absolute-position.y,
                  width: origin.width, height: origin.height };
        initial-focus => { action.focus(); }
        restore-focus => { origin.focus(); }
        action := Button {
            text: "Done";
            pointer-enabled: popup.pointer-interactive;
            activated => { popup.dismiss(); }
        }
    }
}
```

Bind custom pointer handlers at the leaf, for example by combining `popup.pointer-interactive` with a custom `TouchArea`'s existing enablement. Slint 1.19.1 has no public pointer-only filter for a subtree. Controls whose pointer handling cannot be bound independently still use the default paint-only path. Keep that path for internally scrollable content that requires wheel pass-through during exit. A stock `Flickable` can continue consuming wheel input when it overflows.

Live paint requires only the Slint composition above. To preserve a visible focus target selected outside the Popover during exit, check focus in the existing restore callback or register the optional pinned focus query shown for Dialog. Native reduced motion still removes the surface immediately.

## Retained exit paint

The pinned S2 `src/Popover.tsx` fades and translates the same mounted content over 200 ms with the exit ease and `pointer-events: none`. React Aria keeps the popover mounted through `isExiting`. S2's pointer rule establishes the pointer behavior. Browser focus and accessible descendants during that interval need separate verification. [Pinned S2 Popover](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [React Aria exit lifecycle](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Popover.tsx)

The current native adapter samples the content at close, including changes since the previous frame. It draws the clipped retained image over the current backdrop while the live descendants leave normal focus traversal, pointer input and the accessible tree. The final frame removes the content. Reopening restores the live child tree at the current animation progress. Reduced motion skips sampling and hides the child tree immediately.

Enable the crate's `overlay-exit-paint` feature and import and re-export `OverlayExitCapture` in the host Slint file. Register the sampler once on each winit/software window:

```rust
ui.global::<OverlayExitCapture>()
    .on_sample(chrovelleaf::overlays::exit_paint_sampler(ui.as_weak()));
```

The library calls the sampler while the overlay is open when it dismisses the surface. A host that writes `open: false` directly calls `retain-exit-paint()` before changing the binding. The adapter renders two full software snapshots, then retains a cropped RGBA bitmap at four bytes per device pixel for the duration of the exit. It rounds panel bounds at the current device scale and leaves off-window pixels transparent. Sampling requires the active panel to be unobscured. The alpha reconstruction targets Slint 1.19.1's winit/software renderer. An unregistered callback or unavailable snapshot uses the default chrome-only exit.

The image is clipped to the panel and follows its opacity and slide. Chrome and the current application backdrop remain live. Reopening switches to the live subtree, and reduced motion skips sampling entirely. Host focus targets that can be called programmatically bind their `enabled` to the layer's `interactive` state. Slint 1.19.1 permits a direct programmatic focus request to a hidden item.

During the two capture passes, the active surface skips chrome covered by the opaque capture plate. Alpha reconstruction reads the white snapshot directly into the cropped black buffer and rejects changed origins, dimensions or window sizes between passes. A repaint of both backplates at close samples same-turn child changes. The software adapter produces a fixed copy of the child at dismissal, while S2 keeps rendering the mounted child until its exit finishes.

Slint 1.19.1 exposes a full-window `Window::take_snapshot()` and no region or live subtree snapshot API. The software renderer allocates a premultiplied frame, renders the full window and converts it to straight RGBA for every call. A pixel already composited over a single opaque color cannot recover both the child color and its alpha. The two backplates preserve arbitrary child transparency and allow the backdrop to change during exit. [Window API](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/api.rs#L838-L852) · [Software snapshot](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/renderers/software/lib.rs#L1197-L1249)

```powershell
node reference/overlays.mjs "$evidence/exit-browser" --exit-paint-only
cargo build --locked --manifest-path examples/consumer/Cargo.toml --features overlay-exit-paint --example overlays
& "$project/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--verify-exit-paint')
```

On Fedora build with `--no-default-features --features wayland,overlay-exit-paint` or `x11,overlay-exit-paint`, then use `tools/linux/smoke.py --require-exit` and the project desktop mutex. Pass `--frameless` as the first executable argument on projected Wayland. The probe checks positive red pixels during exit and reversal, clipped content, both dismissal paths, focus restoration and traversal, pointer passage to the underlying button, Slint's visible accessible-element query, and reduced motion. A second partially faded exit and reversal check the red content's opacity and change the background beneath a translucent panel.

The Windows winit/software debug example built from the audited `99b394d` archive passed at 1× and 2×. Its first 1× sample measured opacity 0.990 and retained all 4202 marked pixels. Its first 2× sample retained all 16818 marked pixels while the exit was staged. The cropped samples retained 2880 pixels at 1× and 11520 at 2×. Before the clock fix, two forced 2× runs faded before the first probe.

On 2026-12-03, Fedora 44 WSLg ran the `99b394d` external example at 1× using frameless projected Wayland and XWayland. Both software clients presented a frame and exited successfully for `--verify-exit-paint` and `--verify`. The first exit samples retained all 4202 marked pixels at opacity 0.982 on Wayland and 0.990 on XWayland. Both retained all 2880 clipped pixels, passed the second exit and reversal over the changing background, and verified independent window registration and disposal. The general suite covered disabled and removed focus targets, attempted focus outside a modal, Tab followed by Escape, and nested return targets. Fedora at 2×, decorated projected Wayland, physical Linux, macOS and other renderers remain untested for retained exit paint.

The Windows timing probe samples one owned window pixel through the desktop under the project mutex and records the two sampler calls separately. It reports the first observed desktop change, with polling delay and concurrent build load. At revision `60facc8`, the 1× black and white calls took 22.7 and 23.4 ms including crop and alpha work, dismissal returned after 51.6 ms, and the first changed pixel was intermediate at 89.2 ms. At 2× the calls took 84.3 and 88.4 ms, dismissal returned after 177.8 ms, and the first observed change was already fully faded at 246.0 ms. These are diagnostic samples from the shared host with a debug build and a polling observer.

With the primed targets at `2f9be9f`, the black and white calls took 22.2 and 23.3 ms at 1× and 83.8 and 90.4 ms at 2×. The desktop observer saw an intermediate pixel at 128.1 ms and 338.8 ms, respectively, after the dismissal call began. Dismissal returned in 50.8 and 180.5 ms. The scheduling fix preserves the opportunity for intermediate frames. Synchronous sampling still delays dismissal, especially at 2× on this shared host.

### Release exit latency

See [WSLg retained exit measurements](https://github.com/recelilious/chrovelleaf/blob/main/docs/overlay-retained-timing.md) for the release sampling method and earlier baseline. Repeating it with the `665ef2f8` archive above yielded the following medians in milliseconds. Each row excludes two warm-ups and includes nine measured exits. All 44 malformed evidence cases were rejected.

| Projected client | Scale | Escape dispatch | Sampler calls | First changed RGBA | Green above 10 |
| --- | --- | --- | --- | --- | --- |
| Wayland | 1× | 3.90 | 3.79 | 19.21 | 59.18 |
| Wayland | 2× | 13.34 | 13.18 | 42.19 | 83.55 |
| XWayland | 1× | 3.93 | 3.79 | 19.34 | 58.66 |
| XWayland | 2× | 14.46 | 14.32 | 42.67 | 82.68 |

The sampler work is part of dispatch. The color observations come from software snapshots. Compare Windows desktop samples and browser frame callbacks separately.

Build both revisions with `cargo build --release --locked --manifest-path examples/consumer/Cargo.toml --features overlay-exit-paint --example overlays` using Rust 1.96.0. The release probe presents a 640 × 440 logical-pixel winit/software window with an elevated 336 px Popover, a 120 × 36 red marker and a button. Escape is dispatched into the test window after the entry settles. The polling observer checks a center pixel owned by the window and records both the first green value above its settled baseline and the first green value above 10. The elapsed time starts before Escape dispatch. The two sampler call times include capture and crop or alpha work. Desktop pixel samples include polling delay. Use the desktop mutex for every run.

```powershell
foreach ($trial in 1..9) {
    foreach ($scale in @(1, 2)) {
        & "$project/tools/with-desktop.ps1" -Program pwsh.exe -ArgumentList @(
            '-NoProfile', '-File', 'tools/measure-overlay-exit-windows.ps1',
            '-Executable', $exe, '-Output', "$evidence/scale-$scale-trial-$trial", '-Scale', "$scale"
        )
    }
}
node reference/overlays.mjs "$evidence/browser" --exit-paint-only --exit-latency-only
```

The Chromium comparator opens the pinned S2 fixture in a 640 × 440 viewport. It times a direct controlled close through the first `requestAnimationFrame` that reports opacity below `1 - 10/255`. This estimates the same color threshold but measures computed style on a browser frame callback. The native probe measures a desktop pixel change after directed input.

The Windows 11 build 26200 run on 2026-12-03 used the shared development desktop with a reported 164 Hz refresh rate. It alternated the order of baseline `a4b3f39` and optimized `9e3a433` on successive trials. There were nine new processes per revision and scale. The physical buffers were 640 × 440 and 1280 × 880 at forced 1× and 2×. All 36 first changed pixels were intermediate colors.

| Scale | First desktop change before, ms | First desktop change after, ms | Two sampler calls before, ms | Two sampler calls after, ms |
| --- | ---: | ---: | ---: | ---: |
| 1× | 67.3 (60.8–83.3) | 67.2 (55.6–85.4) | 5.85 (4.78–7.16) | 5.50 (4.49–7.91) |
| 2× | 88.6 (72.4–98.0) | 81.8 (70.5–100.6) | 18.89 (17.97–25.70) | 17.67 (17.27–24.36) |

Values are medians with observed ranges. The table uses the green-above-10 endpoint. With nine samples, the nearest-rank p95 is the observed maximum. That maximum increased slightly at each scale, and the 1× desktop median barely moved. The paired median sampler time fell by 0.66 ms at 1× and 0.84 ms at 2×, with lower sampler times in seven of nine pairs at each scale. At 2× the Escape dispatch returned in a median 22.7 ms after the change, including both sampler calls.

A second set of nine interleaved trials per revision and scale measured the first observable pixel change from settled green 0. At 1× the median moved from 37.1 ms (31.3–58.6) to 38.5 ms (30.3–55.2). At 2× it moved from 53.8 ms (44.7–79.5) to 51.1 ms (47.3–74.2). In this set the green-above-10 median moved from 66.5 to 68.6 ms at 1× and from 89.4 to 83.9 ms at 2×. The two sets suggest a modest improvement for this 2× workload. Both 1× results fall within observed variation.

Chromium 141.0.7390.37 at nine runs per scale reported median style changes at 56.3 ms (41.1–66.1) at 1× and 55.4 ms (49.9–66.8) at 2×. Its fixed 20 ms exit sample retained all 4320 marker pixels at opacity 0.987. Native 2× still showed a later median desktop change under this workload. The different clocks and polling prevent interpreting the gap as renderer time alone.

The external example built in release mode from the clean `83c0903` archive passed `--verify-exit-paint` at Windows 1× and 2× and the general `--verify` suite at 1×. The new dynamic check changes a settled red child to semi-transparent blue immediately before Escape and changes the live child to green immediately after it. The first and intermediate exit samples show the blue child at the expected alpha, the final sample shows only the backdrop, and reopening shows green. The fixture also checks that reduced motion makes zero sampler calls and that a normal close makes two.

Fedora 44 WSLg passed both suites at 1× on frameless projected Wayland and XWayland. All four runs presented software frames and exited successfully. The dynamic first and intermediate samples followed the expected alpha, with opacity 0.983 and 0.883 on Wayland and 0.988 and 0.903 on XWayland. Both retained 2880 pixels in the clipped case and passed the general modal and nested focus tests. These were debug behavior runs. Fedora release latency, Fedora 2×, decorated Wayland, physical Linux and macOS were outside this follow-up.

## Horizontal overflow and focus recovery

Run the directed focus and horizontal geometry regressions without opening a desktop window:

```powershell
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --verify-headless
```

The headless mode checks viewport intersection in logical coordinates. Use the winit fixture to count painted pixels.

The horizontal check uses a 640 × 440 viewport, a 336 × 68 S popover, a 70 × 32 anchor at y=196, the 16 px arrow offset, dark colors and a fine mouse pointer. Run the Chromium subset with `node reference/overlays.mjs <output> --horizontal-only`. It records the 14 full panel rectangles, chosen sides, viewport hit-test widths, and matching screenshots at DPR 1. The native `--verify` example asserts the same rectangles and counts dark panel fill pixels below the rounded corners and away from the arrow, then compares the physical-pixel count with the expected visible width.

| Case | Right panel x | Left panel x | Visible panel width |
| --- | --- | --- | --- |
| x=282, flipping disabled | 368 | −70 | 272 px on the right, 266 px on the left |
| 1 px of usable room after the 12 px inset | 627 | −323 | 13 px on either side |
| No usable room after the inset | 628 | −324 | 12 px on either side |
| Negative room with a 1 px viewport intersection | 639 | −335 | 1 px on either side |
| Entire panel past the viewport | 654 | −340 | 0 px on either side |

Each panel retains its 336 px width, including when the viewport clips its entire fill. The arrow, outline or shadow can still touch the viewport. With flipping enabled, either side can win when neither fits. For x=282, React Aria chooses right. For x=288 it chooses left. This follows `getAvailableSpace` and `calculatePositionInternal` in the pinned React Aria `src/overlays/calculatePosition.ts` and S2's viewport-wide maximum in `src/Popover.tsx`.

The browser's sole-action regression disables the focused button after removing the other action. Chromium removes focus from the dialog and keeps focus on `BODY` through the next Tab and Escape. The native host deliberately recovers on Tab into the top modal, using the surface itself when there are no enabled actions. The following Escape dismisses only that modal and restores the host-supplied origin. The native fixture also removes a focused descendant, attempts programmatic focus on a disabled background or covered trigger, and exercises recovery and return focus with a nested layer. If Slint has already cleared all focus, a bare Escape before traversal has no focus scope to receive it. Without the host's background and covered-layer bindings, Slint can programmatically focus arbitrary widgets outside the modal.

Windows, private Weston and private Xvfb passed the directed focus and horizontal raster regressions. A clean Windows downstream Cargo consumer built the audited crate archive and passed the headless focus and geometry checks. The projected WSLg startup results are recorded in the platform table.

## Popover arrow comparison

The matrix uses Chromium 141.0.7390.37 and Slint 1.19.1 winit/software, a 640 × 440 viewport, a neutral sRGB background of `#808080` and a 70 × 32 logical px anchor. Captures cover all four resolved sides in light and dark at DPR 1 and 2, plus an arrow-hidden control. The browser JSON records the SVG viewport, its path transform, the outline width and the computed filter or box shadow. For visible arrows, the path scales by 0.9 and the inner edge of the SVG viewport sits against the panel after rotation and translation.

```powershell
node reference/overlays.mjs "$evidence/arrow-browser" --arrows-only
# Run both scales with the software-rendered example under the desktop mutex.
# For each scale, set SLINT_SCALE_FACTOR to 1 or 2 before starting the executable.
& $exe --capture-arrows "$evidence/arrow-native"
node tools/compare-popover-arrows.mjs "$evidence/arrow-browser" "$evidence/arrow-native" "$evidence/arrow-comparison.json" --check
```

The comparator aligns each crop to the panel edge and reference arrow center. It measures silhouette disagreement in logical px² and tip reach for the thresholded visible arrow. It also reports mean absolute RGB error at the arrow-panel junction and from 9 to 15 logical px past the edge. The hidden control measures the shadow from 2 to 7 px to avoid the closer trigger. The metrics are local samples of settled paint.

| Windows measure | Prior triangle | Rounded arrow |
| --- | ---: | ---: |
| Mean silhouette disagreement, logical px² | 18.60 | 0.38 |
| Mean absolute RGB error inside the arrow crop | 17.48 | 3.70 |
| Mean absolute RGB error at the panel junction | 17.04 | 0.24 |
| Mean absolute RGB error in the distal shadow | 4.09 | 1.14 |
| Mean tip reach, logical px | 8.25 | 7.38 |

All 20 visible-arrow cases matched Chromium's sampled tip reach and had at most 2 logical px² of silhouette disagreement. The four arrow-hidden cases returned equal metrics before and after the change.
Projected XWayland and frameless Wayland returned the same arrow metrics as Windows.

Slint's box shadows cast from rectangles. The earlier rounded-arrow implementation converted the three filter standard deviations into box shadow blur lengths, with the rectangle as the sole shadow caster. In that comparison, from 9 to 12 px out from the panel edge, Chromium darkened the center relative to the flanks by a mean 2.02 RGB values and the native renderer by 0.31.

### Local shadow from the rounded arrow

The pinned stylesheet runs three `drop-shadow` filters over the combined panel and arrow alpha in sequence. The checked-in generator integrates that filter twice, once with the rounded arrow and once with the same local panel edge alone. It stores the difference in transmittance as a black alpha mask at 2× resolution. Each placement uses the same CSS vertical offsets in application coordinates. The generator reads the locked package tarball and verifies its SHA-512 integrity before using `src/Popover.tsx` and `dist/private/Popover.css`. The packaged mask digests and upstream license are in the [distribution inventory](../distribution-inventory.json). [Pinned S2 path and styles](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx)

The mask paints behind the original arrow and panel outline in their opacity and travel group. Each image occupies 40 × 24 logical px or its rotated dimensions. The panel's ordinary shadows cover the rest of the perimeter, including its corners. The mask uses the pinned opaque panel at its attachment as a local straight edge. The software renderer's 8-bit `TargetPixel::blend` truncates destination channels during source-over, so a very low nonzero black alpha can darken a channel by a full code. The generator reserves two alpha codes for the combined texture quantization and channel truncation bound. It verifies that the mask is transparent at its flanks and distal edge. [Slint 1.19.1 software blending](https://docs.rs/crate/i-slint-renderer-software/1.19.1/source/draw_functions.rs)

The expanded matrix uses neutral `#808080` and the default example's white or `#111111` application backgrounds. Each visible case has a hidden-arrow control with the same panel rectangle. It covers centered top, bottom, left and right, a panel clamped near the viewport corner, an edge flip, and a Tooltip control in both themes and at both scales. The comparator records the two flanks, center RGB and apparent center alpha at 9–12 and 12–15 logical px from the panel, the silhouette and tip reach, and separate junction, adjacent edge and corner errors. Apparent alpha divides the observed RGB loss by the backdrop RGB. A single code on `#111111` therefore represents about 5.9% of that sample's channel range.

```powershell
node tools/generate-popover-arrow-shadow.mjs --check $upstreams
node reference/overlays.mjs "$evidence/browser" --arrow-shadows
node tools/stage-popover-shadow.mjs $auditedArchive "$evidence/extracted"
cargo build --release --offline --locked --manifest-path "$evidence/extracted/app/Cargo.toml" --example overlays
node tools/compare-popover-shadows.mjs "$evidence/browser" "$evidence/before" "$evidence/after" "$evidence/comparison.json" --check
```

Stage and build each audited archive with the same fixture sources. On Fedora build each projected protocol separately with `--no-default-features --features wayland` or `--no-default-features --features x11`. Through the desktop guard, run each binary with `--capture-arrow-shadows <output>` at `SLINT_SCALE_FACTOR` 1 and 2 and with `--verify` at scale 1. Run projected Wayland with `--frameless` as the first executable argument. The directed check treats the shadow as outside the open Popover, then hits the background at that point during a partial exit. It also covers flips, reduced motion and reversal.

The release fixture takes 16 warm-up and 64 measured `Window::take_snapshot` calls separately for the shown and hidden dark neutral bottom case at each scale. The call includes the winit/software snapshot and its full framebuffer allocation, and stops before file I/O. This endpoint describes software snapshot cost on a shared host. Physical presentation and input latency require separate measurements.

On Windows the resolved side and panel rectangle were identical for all 104 native captures. All 48 hidden-arrow frames and 8 Tooltip frames were byte-identical between the two releases. At DPR 1 the neutral silhouette classification matched Chromium in every visible case. At DPR 2 the largest disagreement was 2 logical px². All sampled tip reaches matched Chromium, and the largest junction error was 0.875 RGB values. Corner errors were unchanged in both themes. In the neutral 9–12 px band, mean center RGB was 121.47 in Chromium, 123.33 before and 121.39 after. The average of the two flanks was 123.47, 123.63 and 123.48, respectively. The earlier 24-state matrix also passed. Its candidate tip darkening was 2.15 against Chromium's 2.02, and its mean distal error fell from 1.14 to 0.50.

| Backdrop and theme | Chromium tip darkening | Native tip darkening before → after | Native distal mean RGB error before → after |
| --- | ---: | ---: | ---: |
| Neutral, light | 0.51 | 0.22 → 0.60 | 0.26 → 0.32 |
| Neutral, dark | 3.48 | 0.38 → 3.58 | 1.88 → 0.63 |
| Neutral, both | 2.00 | 0.30 → 2.09 | 1.07 → 0.47 |
| Application, light | 1.04 | 0.28 → 0.76 | 0.70 → 0.63 |
| Application, dark | 0.56 | 0.00 → 0.70 | 0.18 → 0.83 |

The application dark result retains a larger absolute distal error on the near-black backdrop. The center-vs-flank profile is now visible there. Remaining paint differences include the software renderer's integer blend and the approximation of the full panel filter with rounded box shadows and a local mask. The adjacent-edge error on the two neutral themes combined was 1.19 before and 1.17 after, and on the two application backgrounds it was 0.40 before and 0.42 after.

| Software snapshot | Shown p50 / p95 before → after (ms) | Hidden p50 / p95 before → after (ms) |
| --- | ---: | ---: |
| Windows 1× | 2.23 / 2.93 → 2.49 / 3.16 | 2.06 / 2.15 → 2.49 / 3.16 |
| Windows 2× | 8.85 / 10.13 → 9.38 / 10.63 | 8.72 / 9.75 → 9.67 / 11.32 |
| WSLg Wayland 1× | 1.99 / 2.39 → 2.06 / 2.88 | 1.84 / 2.12 → 1.99 / 2.80 |
| WSLg Wayland 2× | 7.60 / 8.34 → 6.53 / 7.14 | 8.03 / 9.83 → 6.35 / 6.96 |
| WSLg XWayland 1× | 1.99 / 3.33 → 1.63 / 1.80 | 2.07 / 2.48 → 1.53 / 1.67 |
| WSLg XWayland 2× | 7.70 / 8.09 → 6.52 / 6.85 | 7.49 / 9.02 → 6.20 / 6.60 |

The hidden control's median shifted more than the shown median at each scale on all three paths. A mask-specific timing estimate would require lower-variance trials. The shown maxima were 3.31 → 3.36 and 12.14 → 11.77 ms on Windows, 2.64 → 3.47 and 9.36 → 8.72 ms on Wayland, and 3.56 → 1.87 and 8.51 → 7.08 ms on XWayland, in scale order. The eight compressed masks total 8,889 bytes.

The Windows 11 and Fedora 44 WSLg runs built the same Rust 1.96.0 `--release --offline --locked` consumer from the baseline archive at `0eade53` and candidate archive at `dd1c262`. The baseline and candidate both presented real software-rendered frames and exited with code 0 on projected Wayland and XWayland. Wayland used a frameless host and a committed `wl_shm` buffer. XWayland used a decorated window that became `IsViewable`. The per-case visual metrics matched Windows on both projections, and each projection returned 56 byte-identical native controls. The directed tests passed on all three paths. Decorated Wayland, physical Linux desktops, macOS and scales above 2× were outside this comparison.

## Tooltip handover comparison

The local Chromium trace uses pinned React Stately 3.51.0 and React Aria Components 1.22.1. Two adjacent buttons in a 640 × 440 viewport use a 360 ms cold delay and a 160 ms close delay. The trace samples the shared 500 ms cooldown floor, cancellation of a pending hover, ordinary animated exit, reversal, instant replacement, press and Escape dismissal, and keyboard Tab. The browser records the trigger's `aria-describedby` state and the tooltip surface opacity. The native fixture checks the same open and paint states after sending directed events to its window. Its additional assertions exercise an independent group inside the first window and a cold focus entry in a second window.

```powershell
node reference/overlays.mjs "$evidence/tooltip-browser" --tooltip-handover-only
& "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
    '-NoProfile', '-Command', '& $env:CHROVELLEAF_OVERLAYS --verify-tooltip-handover > $env:CHROVELLEAF_TOOLTIP_LOG'
)
node tools/compare-tooltip-handover.mjs "$evidence/tooltip-browser/browser.json" "$env:CHROVELLEAF_TOOLTIP_LOG"
```

Set `CHROVELLEAF_OVERLAYS` to the built Windows example and `CHROVELLEAF_TOOLTIP_LOG` to the desired local trace path. For Fedora, build each protocol separately as above and run `tools/linux/smoke.py --require-exit <protocol> -- <binary> [--frameless] --verify-tooltip-handover` through the project queue with the desktop mutex. Pass `--frameless` on projected Wayland. Use the smoke harness's client log to compare the native steps.

On 2026-12-02, Windows winit/software, Fedora 44 WSLg projected Wayland with a frameless host, and Fedora 44 WSLg XWayland all matched Chromium 141.0.7390.37 in the 15 sampled states. Both Fedora runs presented a software-rendered window and exited successfully. The native tests passed both scope-isolation assertions on all three paths. The Windows standalone tooltip and full overlay regression also passed. Decorated WSLg Wayland, physical Linux desktops and macOS were outside this handover run.
