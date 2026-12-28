# Disclosure family verification

## Build and reference inputs

Run the project quota gate before building or using the desktop. The example compiles against the named Slint library on Slint 1.19.1, with winit, software rendering, system fonts and accessibility. Start the interactive example with `cargo run --locked --manifest-path examples/disclosure/Cargo.toml`. Use `-- --headless` to exercise state and focus under the Slint testing backend or `-- --trace <directory>` to exercise a real window with targeted Slint window events and software-rendered PNGs. The trace prints TSV to standard output. Example sources, comparison tooling and images are development-only.

```powershell
$project = 'E:/Dev/chrovelleaf'
$evidence = Join-Path $project '.project-local/disclosure'
$env:CARGO_TARGET_DIR = Join-Path $project '.project-local/cargo-target'
node tools/generate-disclosure-tokens.mjs --check (Join-Path $project '.project-local')
npm ci --prefix reference
node reference/capture-disclosure.mjs (Join-Path $evidence 'browser')
cargo build --locked --manifest-path examples/disclosure/Cargo.toml
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-disclosure-example.exe'
$native = Join-Path $evidence 'windows'
New-Item -ItemType Directory -Force $native | Out-Null
$env:SLINT_BACKEND = 'winit-software'
& (Join-Path $project 'tools/with-desktop.ps1') -Program $exe -ArgumentList @('--trace', $native) > (Join-Path $native 'trace.tsv')
node reference/compare-disclosure.mjs (Join-Path $evidence 'browser') (Join-Path $native 'trace.tsv') $native
& (Join-Path $project 'tools/with-desktop.ps1') -Program pwsh -ArgumentList @('-NoProfile', '-File', 'tools/check-disclosure-uia.ps1', '-FixturePath', $exe)
```

The fixture checks the npm version, tarball integrity in the lock, and installed S2 revision. Chromium renders at 1× with Arial, a fine mouse and sRGB in separate light and dark contexts. The native example uses Arial and logical coordinates. The comparator checks expansion, selection, focus, callback order, title height and indicator thickness. It records corresponding panel and indicator bounds and samples the title fill, divider and indicator pixels. Pointer events target the Slint window. Headless captures and the Windows window trace leave the system cursor untouched. A browser capture records the selected bar during reversal, including the CSS transition timing, and the native trace captures moving, reversed and settled bar geometry.

Use the shared distribution runner to audit the source archive and run the fixture with the extracted crate in an independent downstream checkout.

```powershell
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture disclosure --run -- --headless
```

For WSLg, use the Fedora queue in `tools/with-linux.ps1` to build separate clients with `--no-default-features --features wayland` and `--no-default-features --features x11`. Add `-Desktop` only when launching. Set `SLINT_BACKEND=winit-software` in the guest and use `python3 tools/linux/smoke.py wayland|x11 -- <executable>` for socket and mapped-window verification.

## Windows and Chromium results

On 2026-12-02, Windows 11 x64 build 26200 with Rust 1.96.0 and Slint 1.19.1 winit/software ran the standalone fixture from the Cargo archive of `c596534`. The tested SHA-256 is `3a7705ea0be02995364f3952a0967fe7537db58c5a359b3613cbfb37cd47a355`. The archive contains the generated Slint source and its license. The external application built under a separate path with the extracted archive as its dependency and passed the headless and window traces. Playwright Chromium 141.0.7390.37 supplied the locked browser comparison.

| Check at 1× | Windows result |
| --- | --- |
| Input trace | 51 checkpoints matched expansion, selection, focus and committed callback order across light, dark, manual activation, RTL, vertical tabs and multiple expansion. |
| Default disclosure | Both measured a 32px title and zero closed body height. The reference title is 272.58px wide and the native title 261px beside their different Help buttons. The body measured 72px expanded and 96px grown in Chromium, and 58px and 74px in the native fixture. |
| Title fill, divider and underline | All 42 sampled RGB triplets matched across the measured light and dark states. The default underline measured 58.36 × 2px in Chromium and 59 × 2px natively. The settled History underline measured 43.56 × 2px and 44 × 2px. |
| Motion | The reference records a 150ms opening, an approximately 61ms reversed height transition at the sampled interruption, and a 200ms indicator transition. The native simulated clock sampled the growing panel at 30.13px after 60ms and 28.43px after another 25ms reversing. The indicator moved and reversed between settled positions. The pixel fixture also confirms rotation of the software-rendered chevron. |
| Windows UI Automation | Confirmed the named button, the collapsed and expanded states, the Expand action, the named group and its input, the TabList and TabItem roles, Overview selected, and Details disabled. The adapter did not dispatch Collapse. |
| Regression coverage | Pinned upstream inventory and schedule, replayed browser Divider and Button checks, shared Pressable headless trace and disclosure token regeneration passed. |

The PR #73 follow-up reran the browser comparator and the native trace on the Windows testing backend and winit/software. The model regression in `examples/disclosure/src/trace.rs` checks removal, in-place replacement, replacement with identical rows, reorder, an empty model and immediate arrows. An external Slint change listener observes the new focus key after removal or replacement, sees no duplicate notification when the focused key survives reorder, and observes no manual selection commit.

After the distribution integration, the shared runner audited the retained Cargo archive of `bab298e0ca26786f3a483751ee1a6db4e75ce225`, containing 54 files with SHA-256 `f61efd1f4180d53b28184ad29ad2b0c71c02e0b85f8de98bd42734598cc5e3dc`. Auditing that archive again produced the same report. The staged `--fixture disclosure --run -- --headless` example built from that exact archive and passed the model regression and all 51 browser behavioral comparisons. The archive contains the four Chevron source records, reviewed generated-text digest and existing license text.

## Fedora display-server results

Fedora Linux 44 under WSL2 kernel 6.6.114.1 built separate Wayland-only and X11-only winit/software clients with Rust 1.96.0. The isolated Weston 15.0.1 headless/Pixman run committed a shared-memory buffer and received a compositor frame callback. The isolated X.Org Xvfb 21.1.26 run mapped a viewable window. Both clients exited successfully after the targeted Slint trace and passed the same 51 behavior checkpoints, title/underline geometry and chevron image checks against the reference. After the focus fix, the isolated Weston run also passed the model regression.

On the recovered live WSLg session, both protocol smoke checks verified Slint software presentation. Wayland configured an `xdg_toplevel` and committed a shared-memory buffer on `wayland-0`. XWayland exposed the XWAYLAND extension and mapped a viewable window on `:0`. Its 1× trace passed the 51 behavioral comparisons, the sampled pixel checks and the model-focus regression. The earlier multi-window runner lost its Wayland connection twice. The two-part fixture and the single-window profiles below supplied subsequent live Wayland evidence.

## Accordion header and panel comparison

The standalone consumer imports the two named exports and gives the accessory and the panel action distinct solid colors and fixed sizes. The browser uses S2 1.8.2 at commit `064154814f6de5cd96968947b982431f8e6ff605`. `src/Accordion.tsx` delegates the parts to `DisclosureHeader` and `DisclosurePanel`. `src/Disclosure.tsx` sets center alignment, a 4px gap and panel insets. The locked `react-aria` 3.53.1 `dist/private/disclosure/useDisclosure.mjs` sets the panel CSS height, restores `auto` when open, marks the closing panel `aria-hidden`, and applies `hidden` after the animation. The comparison runs M/regular, light, fine pointer, LTR, a 320px row and a 400 × 230 logical pixel window. Chromium uses Arial at 1×. The native fixture captures software-rendered PNGs at its window's reported scale.

```powershell
$parts = Join-Path $evidence 'accordion-parts'
node reference/capture-accordion-parts.mjs (Join-Path $parts 's2')
& (Join-Path $project 'tools/with-desktop.ps1') -Program $exe -ArgumentList @('--accordion-parts', (Join-Path $parts 'windows'))
node reference/compare-accordion-parts.mjs (Join-Path $parts 's2') (Join-Path $parts 'windows')
```

On Fedora, use a Wayland-only build for the Wayland socket. Slint 1.19.1's winit backend forces X11 when both winit protocols are enabled and a WSL marker is present. The smoke runner waits for a rendered native window and a successful fixture exit. `--accordion-parts` sends input only to its own window.

```powershell
$worktree = (Get-Location).Path
$helper = Join-Path $project 'tools/with-linux.ps1'
& $helper -Worktree $worktree -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; cargo build --locked -j2 --manifest-path examples/disclosure/Cargo.toml'
& $helper -Worktree $worktree -BuildOnly -Command 'cargo build --locked -j2 --no-default-features --features wayland --manifest-path examples/disclosure/Cargo.toml'
$trace = @'
parts=/mnt/e/Dev/chrovelleaf/.project-local/disclosure/accordion-parts
python3 -B tools/linux/smoke.py --require-exit wayland -- "$HOME/.cache/chrovelleaf/build-only/debug/chrovelleaf-disclosure-example" --accordion-parts "$parts/wslg-wayland"
python3 -B tools/linux/smoke.py --require-exit x11 -- "$HOME/.cache/chrovelleaf/linux-smoke/debug/chrovelleaf-disclosure-example" --accordion-parts "$parts/wslg-xwayland"
'@
& $helper -Worktree $worktree -Desktop -Command $trace
node reference/compare-accordion-parts.mjs (Join-Path $parts 's2') (Join-Path $parts 'wslg-wayland')
node reference/compare-accordion-parts.mjs (Join-Path $parts 's2') (Join-Path $parts 'wslg-xwayland')
```

The comparator requires 24 checkpoints. It compares layout bounds, the body's clipped pixels, focus-outline and disabled ink, Tab traversal and activation counts. Enter opens the row. Space starts the close and reverses it. A targeted pointer click inside the exposed body activates it, and a click on the clipped portion leaves activation counts unchanged. Host collapse preserves focus on the exposed child and Tab can still reach it during that phase. At zero height the child loses focus and Tab skips it. With reduced motion the first Tab traversal after a host close already skips the body. A disabled title also ignores pointer input, while an enabled accessory and a host-opened body remain operable.

The browser seeks opening and closing at 65ms, the host close at 55ms, and reopening at 33ms. The native trace uses the same nominal delays on the real event loop. The comparator checks direction, anchor and clip against each resulting height. Native capture overhead and compositor frames affect sample times.

| Platform | Result on 2026-12-02 |
| --- | --- |
| Windows 11 x64 winit/software | All 24 checkpoints passed against locked Chromium. Both matched the 32px header, 4px accessory gap, closed 0px and open 64px panel, and immediate growth to 84px. Native panel heights reached 42.66px while closing and 60.85px while reopening. |
| Fedora Linux 44 under WSL2, WSLg Wayland | All 24 checkpoints passed. The software-rendered `xdg_toplevel` committed a shared-memory buffer on `wayland-0` and the fixture exited successfully. The panel measured 41.48px while closing and 58.17px while reopening. |
| Fedora Linux 44 under WSL2, WSLg XWayland | All 24 checkpoints passed. The software-rendered window mapped on display `:0` and the fixture exited successfully. The panel measured 42.66px while closing and 59.34px while reopening. |

On the Windows baseline the accessory had a 0px top offset, the 64px panel's content began approximately 8px above its top during opening, and open content growth started from the previous 64px height. The follow-up corrected the centering, top anchor and live resize. The simulated clock sampled 30.13px after 60ms of opening and 17.23px after 25ms of reversal. The 65ms Chromium collapse sample reversed with a CSS duration of approximately 72ms. The native reversal uses the fraction of height left to travel and both traces settled at 84px after reopening. The distribution audit and the existing standalone family test from the extracted archive passed at `881ecf2`.

Chromium marks the collapsing body `aria-hidden` even while the visible part remains interactive. Stock Slint 1.19.1 uses clip visibility for the accessible subtree, so it can still expose the visible body during collapse. Chromium clears focus on a click outside an enabled control, and Slint preserves the focused child. This baseline used light LTR, a fine pointer and size M. The interruption profiles below extend the Windows comparison to dark RTL and injected touch.

## Interruption profiles

The Accordion and standalone Disclosure fixtures each mount the public parts with an independent accessory and a focusable child in the panel. They use S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`. S2 `src/Accordion.tsx` delegates to the Disclosure parts. `src/Disclosure.tsx` uses a centered flex row with a 4px gap, logical reading direction, 8px top panel inset and a clipped height transition. `react-aria` 3.53.1 `dist/private/disclosure/useDisclosure.mjs` sets the measured CSS target, marks the closing panel `aria-hidden`, and sets `hidden` after the transition. The S2 stylesheet removes the transition under `prefers-reduced-motion`.

Windows 11 Pro x64 build 26200 ran Chromium 141.0.7390.37 and Slint 1.19.1 winit/software. Both used Arial, M/regular controls, a 320 logical pixel row, a 400 × 230 viewport and a measured scale of 1×. Chromium ran in sRGB. The coarse reference uses Playwright touchscreen input with `(pointer: coarse)` and checks each trusted `pointerdown` for type `touch`. The native fixture sets `coarse-input` and sends Slint's pinned internal touch start/end events to the displayed winit window. The other native profiles send window-local pointer press/release and Tab events. These are targeted synthetic events. They leave the system pointer untouched and do not exercise Windows touch drivers.

The browser holds the height transition at 55ms into collapse, 33ms into the reversal and 116ms into a second collapse. Slint waits the same nominal intervals on the live loop. Each PNG is checked against the height measured for its own frame. Event-loop scheduling and capture/input work can advance the native transition while Chromium's sample is held. In the original worktree comparison, Chromium measured 42.38px at the first collapse, 60.55px during reversal and 3.75px at the padding-only clip. Windows measured 25.55–31.61px, 35.56–43.75px and 2.26–2.45px respectively across the animated runs. Both return to 64px after reversal and to 0px after settlement. The comparison checks the direction, paint and input at the observed clips rather than requiring equal heights at asynchronous samples.

| Windows profile | Checkpoints per control | Observations against locked Chromium |
| --- | ---: | --- |
| Coarse touch | 14 | 40px title, touch hit on the exposed child, no activation past the clip, and a second expansion that retains body focus. |
| Dark RTL | 14 | Dark canvas and keyboard focus ink. The native consumer uses Slint `HorizontalLayout.layout-order` on the title. On both controls the title moves from x=24 to x=68 and the accessory from x=304 to x=24. The body remains aligned to logical start at x=279 throughout the transition. Title, accessory and body keep source-order Tab traversal. A further native check changes to a wrapped title at 230px with 6px header padding, then switches to LTR while the same title remains focused. |
| Disabled accessory | 15 | Independent pointer attempts while open and during exit produce no accessory activation. The first Tab after the title reaches the body while it is exposed. The exposed body accepts its own click and Tab skips it after settlement. |
| Reduced motion | 11 | Pointer open and close and host close and reopen snap to 64px or 0px. The closing body no longer paints or receives hits. The first sequential traversal after the host closes reaches the following sentinel. |

- **Click past the panel clip.** Chromium clears DOM focus. Slint keeps the body child focused, and neither run activates it. Slint 1.19.1's `Clip::input_event_filter_before_children` in `i-slint-core/items.rs` blocks delivery to the body. This checkpoint clicks beyond the current panel and outer control. The stock panel has no event at that coordinate from which to clear a host child's focus.
- **Click the disabled accessory.** Chromium clears DOM focus. Slint keeps focus on the title while open or on the body during exit. The accessory belongs to the host, and the disabled `TouchArea` in `i-slint-core/items/input_items.rs` ignores the input. Intercepting these clicks would require a window-level focus policy that also accounts for unrelated controls. The fixtures preserve native pointer routing and assert the different focus results.
- **Reduced-motion host close.** Slint had cleared focus in the earlier trace's first event-loop sample. The same-task probe below can still observe the former active child while the subtree is already excluded. `WindowInner::track_focus_item` in `i-slint-core/window.rs` clears focus on the visibility update. React Aria sets the height to zero before its promise applies `hidden="until-found"`. Chromium may still report the previous focused child in the first zero-height sample. Both clear focus by the following frame checkpoint without pointer input, reject a hit at the old body position and skip the body on the next traversal. Delaying removal of the native subtree would change the immediate exclusion the fixture verifies.

In animated profiles both retain the focused child during the padding-only clip and remove it after closing. The browser's DOM accessibility attributes are captured separately from Slint's focus state. This comparison covers window behavior and pixels. Windows assistive-technology bridges, physical touch hardware, WSLg Wayland, WSLg XWayland and other platforms were outside this run.

From the issue worktree with the reference dependencies installed, run the matrix and comparison. The verifier requires a complete trace, geometry and matching PNGs for every checkpoint. The negative test removes or corrupts evidence to check that the comparison fails.

```powershell
$project = 'E:/Dev/chrovelleaf'
$evidence = Join-Path $project '.project-local/disclosure/interruption-profiles'
$env:TMP = Join-Path $evidence 'tmp'
$env:TEMP = $env:TMP
$env:CARGO_TARGET_DIR = Join-Path $project '.project-local/cargo-target'
$env:SLINT_BACKEND = 'winit-software'
New-Item -ItemType Directory -Force $env:TMP | Out-Null
node (Join-Path $project 'tools/quota/quota.mjs') gate $project
if ($LASTEXITCODE) { exit $LASTEXITCODE }
cargo build --locked -j2 --manifest-path examples/disclosure/Cargo.toml
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-disclosure-example.exe'
foreach ($control in 'accordion', 'disclosure') {
    foreach ($profile in 'coarse', 'dark-rtl', 'disabled-accessory', 'reduced-motion') {
        node (Join-Path $project 'tools/quota/quota.mjs') gate $project
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        node reference/capture-accordion-parts.mjs "$evidence/browser/$control/$profile" $control $profile
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        & (Join-Path $project 'tools/with-desktop.ps1') -RequireQuotaGate -Program $exe -ArgumentList @('--interruption-profile', $control, $profile, "$evidence/windows/$control/$profile")
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
    }
}
node reference/compare-disclosure-interruption.mjs "$evidence/browser" "$evidence/windows"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
node reference/test-disclosure-interruption.mjs "$evidence/browser" "$evidence/windows"
```

### External application from the audited crate

The Windows rerun passed all 108 checkpoints against the retained pinned Chromium captures. All eight windows came from the same external executable, used winit/software at 1× and exited successfully. The independent Cargo project resolved the Chrovelleaf build dependency to the extracted package. All 163 extracted files matched the distribution audit, and the SHA-256 digests of all 124 browser evidence files matched the original capture. The packaged run again rejected eight corrupted captures and a partial matrix.

The archived source was `08999fba9bd8767b1dfddc33af1f429074dd194f`. The packaged Windows run measured 29.83–31.61px at the first collapse sample, 35.92–52.16px during reversal and 2.26–2.45px at the padding-only clip. The focus checkpoints reproduced the individual differences described above.

| Retained file | SHA-256 |
| --- | --- |
| `archive/chrovelleaf-0.1.0.crate` | `752da5c61b38c5176209b00662006fd08ed7eafa8fd9b9424711d471c8902492` |
| `target/debug/chrovelleaf-disclosure-example.exe` | `02dc9ed258e6a3706a8c2edfe1c5f1e1c2b997ef9a7d6fe600cd062564b26c7b` |
| `artifact.json` | `9a919ae2650484f6b2df19827cc1eb29575a1c3f23d8251d388c4b06cf81d8b6` |
| `launches.tsv` | `cde107949d7694b940df0031ca00107b49744e3a218017f8d317ba0f87ab720a` |
| `browser.sha256` | `b898cb5e7e0180978707430eb265e4a5279f369988f29c473e1e1aa3155878b9` |
| `windows.sha256` | `04a18eded26c54f63b70e8e75632721a2a083ed8258a3f286c7a85d3a6b8c134` |
| `comparison.json` | `46b2a698ac48ca2e5f5dff52b75008c36104a85d2b66f886fa29eeeab911a5d0` |

The files, Cargo dependency metadata, build message log and audit report are retained in the primary checkout's ignored `.project-local/disclosure/interruption-profiles/package-live/` directory. `launches.tsv` records the executable digest, start and finish times, and exit code for each profile.

To rebuild from a clean checkout of the archived revision, set the Windows environment above and stage the published package separately from the consumer source. Run the same locked desktop loop using the staged executable and write native output under `$run/windows`. The browser input to the comparator remains `$evidence/browser`.

```powershell
$run = Join-Path $evidence 'package-replay'
New-Item -ItemType Directory -Force $run | Out-Null
node (Join-Path $project 'tools/quota/quota.mjs') gate $project
if ($LASTEXITCODE) { exit $LASTEXITCODE }
node tools/check-consumer-package.mjs --audit --save-archive "$run/archive" > "$run/audit.json"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
tar -xf "$run/archive/chrovelleaf-0.1.0.crate" -C $run
if ($LASTEXITCODE) { exit $LASTEXITCODE }
@'
import {stageFixture} from './tools/distribution/consumer.mjs';
stageFixture(process.cwd(), 'disclosure', process.argv[2], 'chrovelleaf-0.1.0');
'@ | node --input-type=module - $run
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$env:CARGO_BUILD_BUILD_DIR = Join-Path $run 'build'
cargo build --locked -j2 --manifest-path "$run/fixture/Cargo.toml" --target-dir "$run/target"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$exe = Join-Path $run 'target/debug/chrovelleaf-disclosure-example.exe'
```

### WSLg replay from the audited crate

Fedora Linux 44 under WSL2 kernel `6.6.114.1-microsoft-standard-WSL2` built separate Slint 1.19.1 winit/software clients for Wayland and X11. Both external Cargo applications resolved Chrovelleaf from the same extracted `08999fba9bd8767b1dfddc33af1f429074dd194f` archive identified above. All 163 archive members and all 124 reused Chromium evidence files matched their recorded SHA-256 digests. The clients used system Arial, a measured 1× scale and the same targeted touch, pointer and keyboard inputs as the Windows matrix.

| WSLg path | Comparison | Live window and exit evidence | Sampled panel heights during collapse, reversal and the padding-only clip |
| --- | --- | --- | --- |
| Wayland | 108 checkpoints across both controls | Eight clients connected to the projected `wayland-0` socket. Each acknowledged a configured `xdg_toplevel`, committed an attached shared-memory buffer, reported software rendering and exited 0. | 25.55–29.83px, 33.26–44.82px, 1.91–2.26px |
| XWayland | 108 checkpoints across both controls | Eight clients connected to the projected `:0` XWayland socket. Each had an `IsViewable` window owned by the traced PID, reported software rendering and exited 0. | 23.12–29.83px, 33.48–41.46px, 2.08–2.26px |

Both paths reproduced the three focus differences above. On each path the negative test rejected eight corrupted captures and a partial profile matrix. The first build, using the original Windows fixture source, also passed both behavioral comparisons. The four reduced-motion clients exited 0 with complete captures before Slint emitted its first once-a-second frame report, so the standard smoke probe did not issue receipts for those runs. The retained logs show the software renderer and, on Wayland, committed surfaces. They contain no broken-pipe errors. The follow-up fixture leaves the window open for 500ms after the final reduced-motion sample. The second run provided all 16 receipts. The four reduced-motion TSVs were byte-for-byte identical to the first run.

For replay, stage the external application beside the extracted crate as above. Use this revision of `examples/disclosure/src/accordion_parts.rs` in the staged application for the post-capture frame-report interval. Build separately with `cargo build --offline --locked -j2 --no-default-features --features wayland` and `--features x11`. Use the Fedora launcher to prepare the clients. From the worktree, run the profile loop under `tools/with-linux.ps1 -Desktop` with the matching executable for each protocol.

```bash
for control in accordion disclosure; do
    for profile in coarse dark-rtl disabled-accessory reduced-motion; do
        python3 -B tools/linux/smoke.py --logs "$run/protocol/$control/$profile" \
            --require-exit "$protocol" -- "$client" --interruption-profile \
            "$control" "$profile" "$run/native/$control/$profile" || exit "$?"
    done
done
```

Set `protocol` to `wayland` or `x11`, `client` to the corresponding Linux executable and `run` to a fresh capture directory. Compare each `$run/native` with the retained browser directory using `reference/compare-disclosure-interruption.mjs` and `reference/test-disclosure-interruption.mjs`.

| Retained result | SHA-256 |
| --- | --- |
| Wayland executable | `fcb7449808092bdcaa7d5099ab03851e27f004f5cb4fea508fe1e9c3f999d580` |
| XWayland executable | `bf8631e5e06e8921abebf8d5771a177fea7a138ca9509f3de97a560762212a47` |
| `package-receipt.json` | `95bfe1c14142a24d0741c3aeb3b59a8c27e7d4df72f023e4bed5544ac1f7fd97` |
| `captures-and-receipts.sha256` | `aa0468abcdd5ca558dc9a5e092c013199c9c84315638b8158bd6e405f06df12e` |
| `wayland.comparison.json` | `74fd68ab4d5239c8e64b16810c4851c949c20ef42ea40494c3bfc7d6486f04a2` |
| `x11.comparison.json` | `d884e6363ce93fef8ce51a536b69ac2daa837dafb1707a8a9526c7e8fa928ff5` |

The ignored `.project-local/disclosure/interruption-profiles/package-wslg/` directory retains the first-run logs and captures, the final protocol receipts and raw logs, and the Cargo dependency and build records. Under `selected/replay/`, each receipt row links the tested executable to the same invocation's trace digest. This replay exercised projected display-server windows and synthetic input. Physical touch hardware, screen readers and a bare-metal Linux compositor were outside this replay.

### Primary press focus policy

The focus trace launches the public Disclosure and Accordion parts with the same disabled accessory and a neighboring text input. It samples before the press, after pointer-down, after release and after typing. The mouse targets are the exposed body, empty space inside the panel clip, empty space outside the clip, the enabled neighboring input placed at that same position and the disabled accessory. It also samples an interrupted reversal, open-content growth and the immediate and settled reduced-motion close. The pinned browser capture records the hit target and bounds in each case.

The optional native-semantics host exposes `Window::set_clear_focus_on_unhandled_primary_press(true)` to Rust applications. Stock Slint does not expose a window-wide clear-focus method and a clipped panel receives no event for a point outside it. The policy uses the accepted or rejected result from Slint's existing dispatch. It leaves the target, event propagation and result intact. The policy is off by default, skips touch, active popups, drags, delayed input and pointer grabs, and clears only the item focused before the press if it still owns focus. It does not try to emulate Chromium focus defaults for application targets that handle a press without taking focus.

For the packaged fixture, retain an audited archive and stage the public consumer with the optional adapter. Build its `focus-policy` feature. Run `--focus-interruption <accordion|disclosure> <stock|policy> <output-directory>` against the real window. The `stock` run leaves the policy off in the same adapter build. On WSLg build separately with `--no-default-features --features wayland,focus-policy` and `--no-default-features --features x11,focus-policy`. Use the desktop queue and retain the socket, window and exit receipts with each capture.

```powershell
node tools/native-semantics/prepare.mjs extended $archive $stage --disclosure-focus
cargo build --offline -j2 --manifest-path "$stage/consumer/Cargo.toml" --features focus-policy
node reference/capture-accordion-parts.mjs "$browser/accordion" accordion disabled-accessory --focus
node reference/capture-accordion-parts.mjs "$browser/disclosure" disclosure disabled-accessory --focus
node reference/compare-disclosure-focus.mjs $browser $native stock
node reference/compare-disclosure-focus.mjs $browser $adapted policy
```

On Windows 11 x64, the packaged winit/software fixture passed all 32 checkpoints per control with the policy off and on. The disabled accessory was tested with the title focused in the settled panel and with the body focused during exit. The enabled neighboring input received the press and the typed edit in both modes. In the same-task reduced-motion sample both Chromium and Slint reported the previous focus with zero panel height. The native accessible child was already absent. Both reports reached cleared focus in the stable sample, and Tab reached the following control. The verifier rejected a policy-off trace relabeled as policy-on, a missing neighbor sample and a changed dispatch verdict.

The live build used the audited stock archive at revision `035cdfbf146c2011630cafd8fc581a1904298b58` (SHA-256 `0857a7e8558f9852790fbd44653a04b9d01e7ae214c2e40b3a8d50862b0b2a55`). The staged host adapter and fixture sources are from this change. The Windows adapter executable had SHA-256 `717436d1f6dca058931b6b929022ef8df2a898612a8f4fbf8db68e47d2d4f83b`. The four-launch receipt digest was `b4d34040c20457dfd32241065592d2f95b5ef9a14b3b083839bd0fd8ebd6e88b`. The primary checkout retains the raw focus and launch data under its ignored `.project-local/disclosure/focus-interruption/` directory.

The separate Windows consumer built with unmodified Slint and the same archive passed all 64 policy-off checks. Its executable SHA-256 was `e2697b059caa7086bbe70fa78cb11c36b43733a211a5b2ecd4b41d30fbdc8815`. Its launch receipt digest was `349c2731f517f0bd287ba6ca41e179139fd1a70a574737859adc73e3e1affd0d`.

On Fedora 44 under WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, both packaged adapter clients repeated all 32 checkpoints per control and mode with Arial. Wayland verified a configured toplevel and attached shared-memory frame on `wayland-0`. XWayland verified an `IsViewable` window owned by the traced PID on `:0`. Each backend issued four software-renderer receipts with exit code 0, and both rejected the same three corrupted trace cases. Every run reported the former focus in the same-task zero-height sample, cleared it at the stable checkpoint and skipped the collapsed body on Tab.

| Retained evidence | SHA-256 |
| --- | --- |
| Wayland client | `e509521e8bb1af1424625f953033621cec92e503b7f977f8ac6c6915d984693a` |
| XWayland client | `3b2d6f15540f8c53fe2a11393bf8909eb8f27da5e00cfb0a47b3b15f4e38813e` |
| `receipts.json` | `2cad8067b81823241e6e5ca7c503daffa35017a4bbc9ec3037b66fbeba90f335` |

The focus trace dispatches window-local pointer and keyboard events through Slint. It checks the native item's accessible visibility as the panel closes. Physical input hardware, screen-reader announcements and other platforms were outside these comparisons.

## Panel height and chevron transition distance

The Disclosure and Accordion fixture compares Chromium 141.0.7390.37, S2 1.8.2 at revision `064154814f6de5cd96968947b982431f8e6ff605` and React Aria 3.53.1 at `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`. It requests Arial at 1× in light LTR and dark RTL, plus light LTR starting with reduced motion. The published control code is shared by both native compositions. The browser seeks the actual CSS `height` and SVG `rotate` transitions, including the durations assigned by Chromium after interruption. The packaged native example measures `panel.height` and the angle consumed by the chevron artwork with the Slint mock clock and again in a real winit/software window. Live samples include their monotonic event-loop times. The original native measurements below came from the standalone LTR baseline.

| Interruption | Chromium observation | Original native observation |
| --- | --- | --- |
| Close 25ms after reversing a 65ms opening | The 71.70ms return leg was at 21.34px and 30.02°. | The panel was at 21.14px. The chevron was still at 40.60° on a new 150ms leg. |
| Reverse twice in succession | The next two legs lasted 99.97ms and 71.47ms, starting at the sampled height and angle. | The panel shortened each return. The chevron started a new full-length leg each time. |
| Grow the body from 64px to 84px while opening | The 45ms clip stayed at 13.70px on the edit. It was 39.27px at 75ms and 84px once settled. | The same edit jumped from 13.71px to 18.00px. The 75ms clip measured 51.55px. |
| Grow during collapse and reverse | The 45ms clip stayed at 50.28px on the edit. Reopening to a new target took 150ms and was at 57.50px at 45ms. The chevron reached 90° independently. | The same edit jumped from 50.29px to 66.00px. At 45ms after reopening the clip was already 84px and the arrow was 74.85°. |

For settled content, grow and shrink both take effect without a transition. The native clock comparison uses 0.45 logical px and 0.55° tolerances for Chromium's fractional geometry and Slint's integer-millisecond durations. Both normal-motion cases also track focus on the body during collapse and reversal, Space activation in the body, collapse exclusion, Tab past the closed panel, and Enter on the title. The test dispatches input to the Chromium page or to the Slint window.

Chromium media emulation removes panel height motion and keeps chevron motion. The native test sets the public panel's `reduced-motion` override and leaves the host motion setting alone. On mid-close cancellation Chromium reached 0px but retained the DOM panel without `hidden` at the settled sample. When reduction cancelled an opening, Chromium held the old 64px inline height through a later edit. The native panel excluded its collapsed body and used the live 84px intrinsic height on the edit. A new full open after restoring motion reached 84px on both. These browser cleanup cases have their own required assertions.

Run `node tools/check-consumer-package.mjs --audit --save-archive <archive-directory>` at the clean source revision. Build `examples/disclosure` as an external application with its `chrovelleaf` build dependency pointing to the extracted crate. On Fedora use a separate `--no-default-features --features wayland` and `--no-default-features --features x11` build. Use the desktop wrappers and `tools/linux/smoke.py --require-exit` for live runs. The case subdirectories are `<control>/<profile>`, with `disclosure` and `accordion` as controls.

| Profile | Browser arguments after the case directory and control |
| --- | --- |
| `ltr` | `disabled-accessory --transition` |
| `rtl` | `dark-rtl --transition` |
| `initial-reduced` | `disabled-accessory --transition-reduced` |

Run `node reference/capture-accordion-parts.mjs <browser-case> <control> <browser arguments>` for each case. Run the downstream executable as `--transition-clock <control> <profile> <clock-case>` and `--transition-live <control> <profile> <live-case>`. Run `node reference/compare-disclosure-transition.mjs <browser-root> <native-root> <clock|live> --negative` for each native matrix. The comparator requires all 190 checkpoints, preserves independent panel and chevron samples, and rejects eleven corruptions including missing cases, missing samples, fabricated height or angle, wrong focus, and an invalid clock. The live comparison also rejects synthetic timestamps relabeled as live.

The audit verified 173 members of `chrovelleaf-0.1.0.crate` from `9240daf6e378c455addb975972c1749c9c7256b8` with SHA-256 `a1ec59b9b8e6fbecdce014b3c9697b7772edc15f5fa513bc64443b51466f0f55`. Cargo metadata resolved the downstream build dependency to that extracted crate. On Windows 11 x64 build 26200, all six clock and six live winit/software runs passed and exited 0. The maximum deterministic differences outside the recorded browser cleanup cases were 0.212 logical px and 0.312°. The largest cumulative live timer drift was 18.667ms. The archived consumer also passed its existing headless disclosure and tab-model checks. The Windows executable SHA-256 was `372816ac9cf6f7f1ae48d291872cd2dae93c5a5f2a2def0bc782642a706571df`.

The separate Fedora Linux 44 Wayland and X11 builds independently verified and extracted the same archive. For each of the six case files the native clock traces were byte-for-byte identical across all three binaries. On WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, all six live Wayland clients configured an `xdg_toplevel`, attached a shared-memory software frame on `wayland-0` and exited 0. All six live XWayland clients connected to `:0`, mapped a window owned by the traced PID and exited 0. Both live matrices passed all 190 checkpoints. Maximum cumulative timer drift was 36.712ms on Wayland and 44.677ms on XWayland.

One Wayland RTL sample straddled a whole-millisecond Slint tick in 0.285ms of wall time. Height advanced by 0.732px and angle by 1.030°, which is the same fraction of the 64px and 90° tracks. The live comparison checks that relationship and the elapsed tick bound to distinguish a clock tick from an edit-induced clip jump. The original trace was retained.

| Retained evidence | SHA-256 |
| --- | --- |
| Wayland client | `81fd708a25b5b856fab3b7d2a2184d8df6a54f679109125fd7fa152413e56b87` |
| XWayland client | `9d801a9d4d3ea6c21a0efd4449c928e19fc5ed26dbe625eaf5a8aa94b607f4b9` |
| Manifest binding the archive, browser captures, native traces and launch receipts | `568d50b3b33680f168d6b0784d16d00708bf1e781c370a0c79b83c4c9a758395` |

The projected Linux runs used the installed Arial font. Physical input devices, system preference changes, screen-reader announcements and other platforms were outside this comparison.

## Named disclosure and tab parts

The part trace extends the runnable family consumer with 61 matched checkpoints over light and dark M/regular, horizontal automatic and manual activation, horizontal RTL, vertical navigation, and multiple expansion. It uses pinned S2 1.8.2 and the same 1× Chromium reference and winit/software fixture as above. The comparator reads named Slint elements and their scoped descendants through `ElementHandle`. It reads reference roles, relationships and exposed descendants through Chromium's DOM and ARIA state. The trace uses targeted input. These are accessibility metadata observations in the fixtures. External screen-reader behavior and OS accessibility bridges have separate results.

| Export | Pinned recipe | Assertion in the matched trace |
| --- | --- | --- |
| `Accordion` | `src/Accordion.tsx` `Accordion` and the controlled expanded-key set | Single mode emitted `[a]` then `[c]`. Multiple mode emitted `[a]` then `[a,c]`. The disabled B pointer press emitted no additional key set. |
| `AccordionItem` | `src/Accordion.tsx` `AccordionItem` delegates to `Disclosure` | Expanded A and C each exposed their own named group and matching body text. A became absent when C replaced it in single mode. Closed and disabled B stayed absent. |
| `AccordionItemTitle` | `src/Accordion.tsx` `AccordionItemTitle` and `src/Disclosure.tsx` `DisclosureTitle` | The named A/B/C buttons reported enabled and expanded state separately. Enter and Space changed the keyed state, a standalone arrow left focus on A, Tab skipped B, and a targeted B click did not toggle. Chromium can clear focus on the disabled click while native focus stays put. |
| `Disclosure` | `src/Disclosure.tsx` `Disclosure` | Pointer cancellation and a repeated Enter produced no extra commit. A host collapse was silent. At rest, both outer layouts measured 34px closed and gained exactly their respective body height when open. |
| `DisclosureHeader` | `src/Disclosure.tsx` `DisclosureHeaderWithForwardRef` | Checked the 4px title-to-Help gap and centered child bounds within 0.5px in light and dark. An independent Help activation kept the body closed. |
| `DisclosurePanel` | `src/Disclosure.tsx` `DisclosurePanel` and React Aria 3.53.1 `dist/private/disclosure/useDisclosure.mjs` | The `Settings` group contained the focusable `Inside` child, which received focus after opening. Closing excluded the group and child. `Inside` is a button in Chromium and a Slint `TextInput` in the native consumer. Open and grown heights reflect those widgets. Early in opening, the browser can expose the group or child in ARIA before the native clip reveals it. |
| `DisclosureTitle` | `src/Disclosure.tsx` `DisclosureTitle`, `buttonStyles` and `chevronStyles` | The title exposed expanded state at each action phase. Both renderers measured a 32px title and matched selected title-fill samples and chevron orientation across captured light and dark states. |
| `Tabs` | `src/Tabs.tsx` `Tabs` | Compared the controlled selected key and commit sequence under automatic and manual activation. A host write was silent, and reordering items preserved selected key C. |
| `TabList` | `src/Tabs.tsx` `TabListInner` | The `Sections` list reported orientation and three ordinal tabs. Arrow navigation skipped disabled Details, wrapped, and respected RTL and vertical orientation. Home and End reached the endpoints. |
| `Tab` | `src/Tabs.tsx` `Tab` | Compared enabled and selected state for all three named tabs, along with the selected 2px indicator thickness and its sampled RGB. Selection on pointer-down survived a drag-out release. |
| `TabPanel` | `src/Tabs.tsx` `TabPanel` | Only the selected tab exposed its named panel and matching child. Tab reached the Overview panel itself or the History action. The inactive panel and its child stayed absent from the probe. |

Use `node reference/capture-disclosure.mjs <browser-directory>` and `cargo build --locked --manifest-path examples/disclosure/Cargo.toml`. For each of `light`, `dark`, `manual`, `rtl`, `vertical`, and `multiple`, run `chrovelleaf-disclosure-example --trace-profile <profile> <native-directory>` and collect its standard output in one TSV per platform. On Windows wrap the native runs with `tools/with-desktop.ps1`. On Fedora compile separate protocol binaries with `--no-default-features --features wayland` or `--no-default-features --features x11`. Use `tools/with-linux.ps1` without `-Desktop` for compilation and with `-Desktop` for the projected window tests. Run `python3 -B tools/linux/smoke.py --require-exit wayland|x11 -- <client and trace arguments>` to verify the selected socket, mapped window, software renderer, and clean fixture exit.

Compare with `node reference/compare-disclosure.mjs <browser-directory> <trace.tsv> <native-directory>`. The window comparison requires all six profile checkpoint sets, both themes' exact named bounds and styles, and the PNGs for all seven compared states per theme. It asserts the 42 fill, divider and indicator RGB samples and chevron orientation. `--metadata-only` runs the state and geometry assertions against a headless TSV. `--legacy-only` reads historical captures without awarding part evidence. On the Windows capture, `node reference/test-disclosure-comparison-inputs.mjs <browser-directory> <trace.tsv> <native-directory>` rejected eight altered or incomplete inputs, including removed part rows, removed bounds and a missing PNG.

| Runtime | Result on 2026-12-02 |
| --- | --- |
| Windows 11 winit/software | All 61 checkpoints and 42 RGB samples passed at 1× against Chromium 141.0.7390.37. The headless run also passed the part trace and the separate focus-model regression. |
| Fedora Linux 44 WSLg Wayland | All six profiles exited cleanly after a software-rendered `xdg_toplevel` committed a shared-memory buffer on `wayland-0`. Their combined capture passed 61 checkpoints and 42 RGB samples at 1×. Early light, manual and vertical runs lost the display connection. The comparison uses successful reruns of those profiles. |
| Fedora Linux 44 WSLg XWayland | All six profiles mapped their software-rendered windows and exited cleanly. Their combined capture passed 61 checkpoints and 42 RGB samples at 1×. The light profile ran after the initial X server query timed out. |

## Responsive horizontal Tabs

The independent consumer imports `Tabs` and `TabPanel` from the named library and sets the container width through its public application bindings. The browser fixture records S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, Chromium 141.0.7390.37, 1×, light scheme and reduced motion. It requests Arial, while the `ar-AE` profile inherits S2's locale-specific font. The native runs use Arial with Slint 1.19.1 winit/software and the same logical dimensions. See `src/Tabs.tsx` `CollapsingTabs`, `TabsMenu` and `CollapsedTabPanel`, and `src/TabsPicker.tsx` `Picker` and `TabLine` in the pinned source.

Run `cargo run --locked --manifest-path examples/disclosure/Cargo.toml -- --tabs-demo` to try the example. Edit the Overview draft and use the width toggle to see that the text remains in the same panel. The `--tabs-overflow stateful <directory>` profile resizes the host directly, so it can also test focus without focusing a button. It types `abc`, moves the caret to byte 2, and checks that its text, caret, three local edits and keyboard focus survive both width changes. It verifies the scoped Draft field and the stock tab-panel role under the applicable panel name at each width.

```powershell
$responsive = Join-Path $evidence 'responsive-tabs'
node reference/capture-tabs-overflow.mjs (Join-Path $responsive 'browser')
cargo build --locked --manifest-path examples/disclosure/Cargo.toml
$native = Join-Path $responsive 'windows'
foreach ($profile in @('boundaries', 'automatic', 'manual', 'vertical', 'parity', 'stateful')) {
  & (Join-Path $project 'tools/with-desktop.ps1') -Program $exe -ArgumentList @('--tabs-overflow', $profile, $native)
  if ($LASTEXITCODE) { throw "Tabs overflow fixture failed for $profile" }
}
node reference/compare-tabs-overflow.mjs (Join-Path $responsive 'browser') $native
& (Join-Path $project 'tools/with-desktop.ps1') -Program pwsh -ArgumentList @(
  '-NoProfile', '-File', 'tools/tabs-accessibility/check-uia.ps1', '-FixturePath', $exe)
```

For WSLg, build the clients in the ordinary Fedora queue with `tools/with-linux.ps1`. Export `PATH="$HOME/.cargo/bin:$PATH"` in the guest command and build separately with `--no-default-features --features wayland` and `--no-default-features --features x11`. Give the clients distinct executable paths. Launch each protocol with `-Desktop` and run the following command in that guest session for each profile. Use a new `run` directory beside the compared captures.

```bash
python3 -B tools/linux/smoke.py --logs "$run/receipt" --require-exit "$protocol" -- \
  "$client" --tabs-overflow "$profile" "$run"
```

Collect the five comparison TSVs and the separate stateful TSV per protocol in a comparison directory, then pass it to the same Node comparator. Retain each run's JSON receipt and raw connection and client logs with its original TSV so it can be matched to the comparison data. Run `/usr/bin/python3 -B tools/tabs-accessibility/atspi-probe.py "$protocol" "$client"` in a desktop session to verify the actual tree on a private AT-SPI bus. The native tree probes dispatch commands and keys to their fixture window. The Windows probe waits for the winit window belonging to the fixture process and verifies foreground ownership before checking keyboard focus. If activation needs a desktop click, the probe verifies that the hit point belongs to the fixture and restores the pointer position.

The comparator requires 71 checkpoints and five independently measured width boundaries. At 110px the horizontal header is a named picker and the vertical header remains a tab list. Resizing at either edge preserves the active panel and selected key without emitting a commit. A wide arrow previews focus in manual mode and commits in automatic mode. In the picker, arrows skip disabled Details, its pointer press leaves selection unchanged, and Enter or an enabled pointer press commits and returns focus to the trigger. With the popup closed, Tab and Shift+Tab visit the trigger, active panel, and adjacent controls in the applicable order. Both keys hold focus in the list when the popup is open. Escape returns focus to the trigger without committing. Widening while the popup is open clears focus from the outgoing header. Tab then reaches the preceding control and subsequently the selected enabled tab. When a selected option is disabled in the wider strip, Tab from the preceding control reaches the active panel. The compact and regular pickers measure 32px and 48px high, respectively. Sampled regular picker widths differ by at most 2px. The two bottom pixels measure RGB (41, 41, 41), with white pixels directly above in both activation profiles.

The external fixture checks the named list's own options, their count and ordinal indexes, and independent disabled, focused and selected states. Equivalent model replacement and reorder retain History focus and Overview selection, and arrows follow the new order. Removing History recovers Details from the old order, then the next arrow reaches Overview. A row flag disables History in the wide strip and leaves it eligible inside the picker. A disabled key takes precedence and moves focus back to the list if it disables the focused option. Opening with a disabled selection focuses the first eligible option, or the list when no options are eligible. Selecting another eligible option emits exactly one commit. The host can change selection, disable options, or replace and reorder the model without emitting a commit. Disabling the whole control removes the trigger from the tab order.

| First whole width with a visible strip | Chromium | Windows and both WSLg protocols |
| --- | ---: | ---: |
| Regular LTR | 209 | 210 |
| Compact LTR | 193 | 194 |
| Regular RTL | 177 | 210 |
| Longer first label | 405 | 406 |
| One short label | 59 | 59 |

Both stacks preserve the current presentation after a same-count label edit at fixed width. The next outer resize exposes the picker after growth or restores the strip after shrinkage. The active panel's name follows the new label immediately. An empty native model stays uncollapsed. The example uses one `TabPanel` per key. The stock comparison requires `tabpanel` at both widths, compares its active name and scoped content with Chromium, and separately checks Chromium's compact `group` role. The optional overlay's compact group is checked by the packaged stateful probe below. The responsive comparison covers 1× light fine-input fixtures. Touch, macOS and bare-metal Linux were outside that comparison.

The 177px RTL browser boundary comes from S2's locale font. Chromium reported **Adobe Clean Arabic** for the `ar-AE` tabs. The three hidden and visible labels measured 45.47, 32.52 and 34.19px wide, with zero horizontal padding and two 32px gaps. The last hidden label's left edge was 0.83px inside at 177px and 0.17px outside at 176px. With Arial explicitly applied, the same RTL labels measured 58.36, 42.80 and 43.56px, matching Chromium's LTR label widths with mirrored offsets and identical gaps. With that matched font Chromium switched at 209px in both directions and native switched at 210px.

The remaining 1px in the matched font follows reproducible layout rounding. Slint 1.19.1 `i-slint-core/items/text.rs` rounds each text item's preferred horizontal width up when it returns `LayoutInfo`. The measured native labels occupy 59, 43 and 44px. Adding two 32px gaps gives 210px. Chromium retains the fractional widths, adds the same gaps, and reaches 208.71875px, so the first whole fitting width is 209px. With the longer first label, its 254.4375px browser width becomes 255px in Slint, and the same arithmetic gives 405px and 406px respectively.

| Runtime | Original static-role responsive comparison on 2026-12-03 |
| --- | --- |
| Windows 11 winit/software | All five profiles passed the 71 checkpoints and five boundaries. UI Automation exposed the wide `Pane` and narrow `Group`, each with its own body label. It also verified the named list's option descendants, disabled precedence, delegated keyboard focus, and selected state after commit. The six-profile family regression and staged package consumer passed. |
| Fedora Linux 44 WSLg Wayland | All five profiles passed the 71 checkpoints and five boundaries. Each client opened `wayland-0`, configured an `xdg_toplevel`, committed a software-rendered shared-memory buffer and exited successfully. AT-SPI passed the role, descendants, precedence, focus and selected state checks. |
| Fedora Linux 44 WSLg XWayland | All five profiles passed the 71 checkpoints and five boundaries. Each client opened display `:0` on the XWAYLAND server, mapped a viewable software-rendered window with the expected PID and exited successfully. AT-SPI passed the same tree checks. |

Each WSLg comparison uses the TSV produced by the same native invocation as its protocol receipt. The retained hashes cover the original and compared TSVs, client executable, receipt, raw connection and client logs, and Chromium trace.

Both separate AT-SPI 2.60.6 sessions exposed the wide tab-panel role as `scroll-pane` and the narrow group role as `panel`. Their probes verified the panel's own body label and all three options under the named list, distinct focus and selection, Backtab containment, list focus when the focused key becomes disabled, and the selected content after Enter and widening. The probe repeats a snapshot when the bus invalidates an old node during replacement, while requiring the same application to remain running.

After replacing the example's duplicated panels, Windows winit/software and Fedora 44 WSLg Wayland and XWayland each passed the updated 71-checkpoint comparison, five width boundaries and the separate draft-state profile. All twelve WSLg launches produced software-rendering receipts and exited cleanly. Windows UI Automation reported `Pane` at both widths. AT-SPI reported `scroll-pane` at both widths on each WSLg protocol. All three native tree probes verified the name change, scoped content and options, disabled precedence, delegated focus and selected content after commit. The table above records the earlier static-role runs and their protocol receipts.

### Dynamic titles at fixed width

The [dynamic title option](disclosure-contract.md#titles-that-change-at-a-fixed-width) extends the default `CollapsingTabs` behavior in [S2 1.8.2](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tabs.tsx#L755). Run the focused regression on Windows with Arial and Courier New installed.

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml -- --tabs-dynamic-titles
```

The testing backend advances mock time and dispatches window key events. Both densities passed at a fixed 310 logical pixels. Default updates retained the last presentation. With `remeasure-on-content-change` enabled, in-place edits and model replacement switched the header in both directions. The test checks the selected key, active panel and name, no extra callbacks, focus in the draft, Tab entry and manual arrow navigation past a disabled item. Switching fonts crossed the fit boundary in both directions. A long vertical strip stayed expanded.

A separate Windows x64 winit software-renderer consumer compared the header with an independent `TabList.preferred-width`, using three keys and a title growing from `main.rs` to a path and back. At 100%, 125% and 150% scale the regular strip went from 187 to 487 logical pixels. Each scale covered two model update strategies, three header layouts (regular, deliberately clipped regular and compact) and seven settled steps. Only the two fixed-width rename steps failed the continuous-fit criterion in the retained 0.1.0 traces.

| Display scale | 0.1.0 mismatches | Development build with option enabled | Lost selections with option enabled |
| --- | ---: | ---: | ---: |
| 100% | 12 / 42 | 0 / 42 | 0 |
| 125% | 12 / 42 | 0 / 42 | 0 |
| 150% | 12 / 42 | 0 / 42 | 0 |

Each settled sample followed a 500 ms wait. This comparison concerns header choice, independently of the clipped indicator. It did not measure frame time, physical mixed-DPI transitions, assistive technology or other operating systems.

## Stateful responsive TabPanel

The packaged fixture uses one public `TabPanel` per key. It binds `compact` to `Tabs.collapsed`, `accessible-name` to `Tabs.active-panel-name`, and `selected-key` to `Tabs.effective-selected-key`. Stock Slint 1.19.1 exposes that single element as a tab panel in both layouts. The pinned native-semantics overlay maps its compact state to an AccessKit group and preserves the accessible descendants. [Panel recipe and adapter setup](native-semantics.md)

The unchanged fixture runs in `dual` mode to reproduce the original two-instance composition. It types `abc` into a child `TextInput`, moves the caret left to byte 2, and increments a child-local counter to 3 through `edited`. No accepted action commits the draft. Starting from 320px, the trace shrinks to 110px and then restores 320px. The dual composition shows an empty edit field with a zero caret and counter at 110px. Widening restores the old draft, caret and counter. Keyboard focus is lost through both changes. The single composition retains the draft, caret, counter and keyboard focus through both changes with both compilers on Windows.

Prepare the same packaged consumer in `stock` and `extended` mode. For each, run `chrovelleaf-native-semantics --tab-panel dual` and `--tab-panel single`, save the TSVs separately, and run `node tools/native-semantics/compare-tab-panel-state.mjs <dual.tsv> <single.tsv>`. Use the desktop launcher for the fixture. On Windows run `tools/native-semantics/probe-tab-panel-uia.ps1 -Mode stock|extended -FixturePath <client>` through the same launcher. UI Automation on Windows 11 reports a `Pane` at both widths in stock or a `Pane` and then a `Group` under the overlay. Both modes preserve the panel and edit field runtime IDs, draft value, and keyboard focus while the name changes between `Overview` and `Sections Overview`.

On Fedora Linux 44, build separate Wayland and X11 clients in each mode. Run `/usr/bin/python3 -B tools/native-semantics/probe-tab-panel-atspi.py <mode> <protocol> <client>` via the desktop launcher. All four AT-SPI runs kept the focused edit as a descendant of the active panel and retained `abc` and caret offset 2. The stock panel remained a `scroll-pane` at both widths. The overlaid panel changed from `scroll-pane` to `panel` and back. Both fixture traces matched the Windows state and focus results in each protocol and mode. Five of the eight trace launches also returned a software-frame receipt. The three shorter Wayland launches exited successfully with complete trace values before the transport verifier observed the frame report. These checks cover Windows UI Automation and WSLg AT-SPI. The Windows NVDA comparison below is a separate run.

### Windows NVDA on stateful responsive tabs

The December 15, 2026 comparison used Windows 11 25H2 build 26200.8655, Chromium 141.0.7390.37, S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, and React Aria 3.53.1 at `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`. The browser used the real `TabPanel` and `CollapsedTabPanel` from S2's `src/Tabs.tsx` at 1× in light LTR. Both native consumers used Slint 1.19.1, winit and the software renderer. Portable NVDA 2026.2 used eSpeak en-US at volume zero. It used Chromium's IAccessible2 path and generic UIA for the native clients. A separate UIA query captured the provider tree for each client. The fixture runs under the shared desktop mutex on an isolated Windows desktop with a new private reader configuration. It restores the desktop and any original foreground window that is still open.

Focus the selected Overview tab using UIA. Tab into its draft, type `abc` and use the extended Left key to put the caret at offset 2. Resize the host `320 → 110 → 320 → 110` without sending input to any control. Focus the picker, Tab back to the draft and change Overview to Summary while the draft has focus. Revisit the picker, press Enter, use extended Down to focus History while Summary remains selected, and press Enter to commit History. Tab to the named History panel, widen, focus History's wide tab and use extended Left to select Summary, skipping disabled Details. Tab into the restored draft and change Summary back to Overview.

Capture the UIA focus owner, component role, selected state and runtime ID, and map the focused child to its named panel. The browser also records the Chromium AX panel name and role and the DOM editor's identity, value and caret. The native example records keyed state and the draft's value, caret and child-local edit count. NVDA's `gainFocus` and `nameChange` callbacks, its periodic current-focus observations and its synth submissions are separate records. The verifier binds a claimed focused announcement to the actual gain-focus event, the reader object's identity and the input phase. Physical sound, timing at the speaker, braille, other readers and current screen-reader behavior on other platforms are outside this comparison.

The original archived build reported UIA focus on an unnamed `Custom` child of the selected Overview `TabItem`. NVDA submitted the ancestor's selected-tab announcement and then `unknown` for the actual focus owner. The first focus fix made Overview, History and Summary the actual focused `TabItem` nodes. The stock and prepared consumers submitted the matching selected-tab names without the unnamed focus event. The old archive fails the same focus-owner assertion. The standalone check below records the compatibility fix that superseded the first focus implementation.

| Observation | Chromium | Native stock | Native with the role adapter |
| --- | --- | --- | --- |
| Resize while the draft has focus | Each threshold crossing remounted the editor, cleared `abc` and moved focus to the document. | The single draft and panel kept their UIA IDs. The text, caret at 2, three edits and focus survived the full resize sequence. | Same preserved state and IDs. |
| Tab to the qualified draft | NVDA submitted the named wide property-page or compact group context and the draft's name. | UIA exposed a named `Pane` in both layouts. NVDA submitted the focused draft's name. | Compact UIA exposed a `Group`. NVDA also submitted `Sections Overview grouping` when re-entering it. In the wide `Pane` it submitted the draft name. |
| Read and select from the picker | NVDA submitted the value as part of the menu button name, such as `Summary Sections`. | NVDA submitted `Sections` and `Summary` as the button name and value. | Same name and value. |
| Tab to the compact History panel and widen | NVDA submitted `Sections History` as the focused group. Widening remounted the panel and returned focus to the document. | NVDA submitted `Sections History` on the focused `Pane`. Widening kept the UIA panel ID and focus and settled at `History`. | NVDA submitted the focused group name. UIA kept focus and the same ID when its role became `Pane` and the name became `History`. |
| Rename the focused draft's ancestor | NVDA received the two panel name-change events while focus stayed on the draft. No synth submission accompanied either edit. | Same event and submission result. Returning to Overview kept the uncommitted draft. | Same event and submission result. |

The Chromium picker removes the background panel from its accessible tree while the list is open. The native provider still exposes the named panel during those two popup samples. The focused, unselected History row was a descendant of the named Sections list on all three paths. In both native widening captures NVDA's event object initially reported the former compact History name while settled UIA and NVDA focus reported the new name on the same panel. The resize submitted no additional panel speech.

To repeat, audit a clean revision with `node tools/check-consumer-package.mjs --audit --save-archive <directory>`. Stage the disclosure example with `node tools/native-semantics/prepare.mjs stock|extended <archive> <new-stage> --disclosure-focus` and build `<new-stage>/consumer/Cargo.toml`. Stock uses the extracted library unchanged. Extended adds the pinned source adapter. With locked browser dependencies installed, run `tools/button-pending-reader/run-isolated.ps1 -TabPanel -Mode browser|native -NvdaExe <portable-2026.2> -SessionDir <new-private-dir>` through `tools/with-desktop.ps1`. Add `-NativeExe <staged-client>` for each native run. Compare with `node tools/tab-panel-reader/compare.mjs <browser-session> <native-session> stock|extended --negative`. Each comparison requires all 20 checkpoints and rejects nine mutations, including missing steps or genuine events, stale focus identity, out-of-window speech and wrong labels.

| Audited input or built client | SHA-256 |
| --- | --- |
| Original 185-member archive from `4a5cc4d83c8d025fea4edea8672d75004fb66d1c` | `e7591e17d79eba1afc95ef8ddfbded46e2b80b8aa26c45038f481ba6ab991522` |
| First focus-fix archive from `27549ed3ba352c41cd70eaf0f813b056dd831fcf` (185 members) | `f95fdd6f8c9e021dab6a09546b9e3c9dbe10f8687a56af70b33905c64f949beb` |
| Original stock executable | `4221aefdb795a47071d07d5125413740df8da12815dff17e910c07f3cc4b506a` |
| First focus-fix stock executable | `0f424181edd725810a97256de5097d75d89736593d7b1c915e6acd95ce38d26e` |
| First focus-fix executable with the pinned source adapter | `d0266b0daf7e97aaeead710dcb83b63e5a126c273355f182b451a11ae616deb7` |
| Manifest binding the archives, executables, UIA snapshots, NVDA records and launch receipts | `303b018e9f200543b5f9604dc6b261904c2a39b01b7c61cfe54fe624c696ebc8` |

The stock archive also passed the independent Windows responsive UIA probe, including option ownership, disabled precedence and selected content. The packaged headless disclosure and tab-model checks passed. The earlier stateful WSLg AT-SPI observations above still describe the platform tree evidence.

### Standalone Tab use-site compatibility

The first focus fix moved accessibility to the inner press handler. An external Slint client that bound `accessible-label: "Override tab"` on the exported `Tab` then failed compilation because that use site lacked an accessible role. The final implementation keeps the named semantics on the public `Tab` and omits the intermediate accessibility item from its private press handler.

The archived disclosure example now compiles a standalone `Tab` whose visible text is `Visible second`, whose `accessible-name` is `Fallback tab name` and whose direct `accessible-label` is `Override tab`. The headless check queries the three named tabs and confirms that the default accessibility action focuses and activates the override tab while the disabled tab ignores it. The Windows UIA probe checks exactly three `TabItem` nodes and focuses both `Named tab` and `Override tab` by their runtime IDs. Run `tools/tabs-accessibility/check-uia.ps1 -FixturePath <staged-client> -Standalone` through `tools/with-desktop.ps1`.

The independent review client used identical Slint source and Cargo lock in two separate downstream builds. It failed on the direct label binding against the first focus-fix archive and compiled successfully against the 186-member compatibility archive from `50c62ae095f96e9adc6b667cbd5b5afd87e9930f`. Both clients built from the compatibility archive passed the headless check and the standalone UIA probe. The stock client also passed the responsive UIA probe. Both repeated all 20 responsive NVDA checkpoints against the same pinned Chromium trace and rejected all nine corrupted comparisons.

| Compatibility evidence | SHA-256 |
| --- | --- |
| Compatibility archive | `f5891c607828327e6dcc2e9f55d6520421c7f43612d28c3d646b2e89b098672b` |
| Stock executable | `912ed0b6eb4b868fa991b542806678c0bbaffe5933b60dc9530b0073e6837c29` |
| Executable with the pinned source adapter | `b12bf6f9c0d5b520cebd53fd4212f274fc4c304ab61600330fa3d55640ec256e` |
| Manifest binding the independent builds, UIA, NVDA traces and comparison outputs | `68e69b205e5b2923b401dcfdc9e3abcebfef1a39a6ee965de9ef4571c0d21321` |

## Known differences

- Native panel bodies use host-provided Slint content. The bundled example uses a native text input and buttons, so their dimensions and text metrics produce panel-height and trigger-width differences. Chromium and Slint also rasterize text independently.
- Browser find-in-page reveal applies to the browser's fully hidden disclosure content.
- The stock native title exposes button name, enabled and expanded state. Stock Slint omits the Disclosure heading level and the labelled-by and controls relations. Native panels use explicit names supplied by the host. A stock Disclosure panel configured as a region also retains the content group. Stock UIA offers Expand and leaves the panel open when Collapse is requested. See the [native Disclosure guide](disclosure-accessibility.md) for the opt-in tree and platform observations.
- Native root layout and icon inputs use explicit Slint composition. They support host labels, images and child panels. React-specific link tabs, routing, and arbitrary tab render props fall outside this native API.

The family trace covers fine density, M disclosure, regular tabs, two schemes and the listed focus variants. The Windows, WSLg Wayland and WSLg XWayland interruption matrices also cover coarse-density Accordion and Disclosure via targeted synthetic touch. Physical touch hardware and Windows touch drivers, forced colors, screen readers outside the reported platform adapter, physical timing measurements, macOS and bare-metal Linux remain outside the reported coverage.

The incorporated chevrons come from pinned S2 1.8.2 `dist/private/Chevron.mjs` and `S2_ChevronSize75.mjs`, `S2_ChevronSize100.mjs`, `S2_ChevronSize200.mjs`, and `S2_ChevronSize300.mjs`. The package includes Adobe's Apache-2.0 license in `ui/generated/licenses/react-spectrum-s2.LICENSE`. The generated source identifies each geometry and its pin. The fixture uses system Arial without redistributing it.
