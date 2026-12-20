# Numeric control verification

The public API and source paths are recorded in [the numeric control contract](numbers-contract.md). The standalone [numeric example](../examples/numbers) imports all three controls through `@chrovelleaf` and resolves the library from its Cargo build script. The development fixtures pin Slint 1.19.1 and use the software renderer.

## Reproduce locally

Use the ignored `.project-local` directory in the main checkout for output. Set `CHROVELLEAF_PROJECT` to that checkout when working in a linked worktree.

```powershell
$env:CHROVELLEAF_PROJECT = 'E:/Dev/chrovelleaf'
$local = "$env:CHROVELLEAF_PROJECT/.project-local"
$env:CARGO_TARGET_DIR = "$local/cargo-target"
$env:NUMBERS_REFERENCE_OUTPUT = "$local/numbers/browser"
node tools/generate-number-tokens.mjs --check $local
npm ci --prefix reference
npm exec --prefix reference -- playwright install chromium
node reference/numbers.mjs
cargo build --locked --features fixture --manifest-path examples/numbers/Cargo.toml
$exe = "$local/numbers/windows-fixture.exe"
Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-numbers.exe" -Destination $exe
& $exe --isolated "$local/numbers/isolated-windows"
node reference/compare-numbers.mjs "$local/numbers/isolated-windows" $env:NUMBERS_REFERENCE_OUTPUT

$archiveDirectory = "$local/distributions/numbers-$(git rev-parse HEAD)"
node tools/check-consumer-package.mjs --audit --save-archive $archiveDirectory
node tools/check-consumer-package.mjs --fixture numbers --archive "$archiveDirectory/chrovelleaf-0.1.0.crate"
```

The isolated fixture uses window-directed Slint events, the software renderer and a mocked clock. Its assertions include the 400/60 ms stepper repeat, locale-dependent drafts and commits, pointer capture, out-of-track release, cancellation by disabling, tab order, repeated keys, fractional vertical input and accessible actions. It sends preedit and commit events to the native editor. System IME candidate positioning requires a desktop IME run.

The package check validates the archive inventory and rebuilds the example in a separate directory using the extracted archive as its `chrovelleaf` dependency.

## Windows winit

Run both window tests through the main checkout's desktop wrapper. The comparison fixture targets its own Slint window. The UI Automation probe calls the actual Windows provider for the standalone example and exits the owned process after the checks.

```powershell
$env:SLINT_SCALE_FACTOR = '1'
$desktop = "$env:CHROVELLEAF_PROJECT/tools/with-desktop.ps1"
& $desktop -Program $exe -ArgumentList @('--capture', "$local/numbers/windows-winit")
node reference/compare-numbers.mjs "$local/numbers/windows-winit" $env:NUMBERS_REFERENCE_OUTPUT 1
& $desktop -Program powershell.exe -ArgumentList @('-NoProfile', '-File', 'tools/check-numbers-uia.ps1', '-Executable', $exe)
```

On 2026-12-02, a Windows 11 build 26200 winit/software window passed the directed-input fixture at scale 1. Windows UI Automation exposed `Copies` as Edit and its named increase button. The probe set the edit to 6 and observed the snapped value 7, then invoked its increase button and observed 9. Windows exposed one Slider for Opacity and two for Playback interval. The probe set Opacity to 62 through RangeValue and sent a Right key directly to the fixture HWND, which produced 63. Setting the interval end to 68 updated the start thumb's maximum to 68 while retaining the end thumb's minimum of 25.

## Fedora WSLg

Build each protocol independently through the shared Fedora queue. Enable the desktop lock only for the launches. The WSLg harness verifies the projected socket and a drawable software-rendered window, then a second launch runs the directed-input fixture and captures the client surface. The Wayland variant uses the example's frameless mode for the WSLg decoration limitation documented in [the content verification](content-verification.md#fedora-wslg).

```powershell
$linux = "$env:CHROVELLEAF_PROJECT/tools/with-linux.ps1"
$linuxLocal = '/mnt/{0}/{1}' -f $local.Substring(0, 1).ToLowerInvariant(), $local.Substring(3).Replace('\', '/')
$build = @'
set -e
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
mkdir -p "$HOME/.cache/chrovelleaf/numbers"
for protocol in wayland x11; do
    cargo +1.96.0 build -j2 --locked --no-default-features --features "$protocol,fixture" \
        --manifest-path examples/numbers/Cargo.toml
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-numbers" "$HOME/.cache/chrovelleaf/numbers/$protocol"
done
'@
& $linux -Worktree $PWD.Path -Command $build
foreach ($protocol in 'wayland', 'x11') {
    $command = 'python3 -B tools/check-numbers-wslg.py {0} "$HOME/.cache/chrovelleaf/numbers/{0}" "{1}/numbers/wslg-{0}"' -f $protocol, $linuxLocal
    & $linux -Worktree $PWD.Path -Desktop -Command $command
    node reference/compare-numbers.mjs "$local/numbers/wslg-$protocol" $env:NUMBERS_REFERENCE_OUTPUT 1
}
```

Both Fedora 44 x86-64 runs used Rust 1.96.0, WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, the Arial family and logical scale 1. Both completed the directed-input fixture and rendered all comparison captures. These runs exercised component accessibility actions through Slint's element interface.

### WSLg Wayland

The frameless example connected through `wayland-0`, acknowledged the configured `xdg_toplevel`, attached a `wl_shm` buffer and produced a frame report from the software renderer.

### WSLg XWayland

The decorated example connected through `/tmp/.X11-unix/X0`. The X server advertised `XWAYLAND`, the client window was `IsViewable`, and the software renderer reported a frame.

## Comparison scope

The browser harness runs the locked S2 build in headless Chromium 141.0.7390.37 on Windows, using a fine mouse pointer, an sRGB color profile and an Arial CSS override. The static matrix covers S/M/L/XL, light/dark and DPR 1/2. The variant state includes an invalid NumberField, a hidden stepper at XL, a thick emphasized track and a precise thumb. The dynamic M captures cover hover, keyboard focus and press at DPR 1 for each control. The comparison checks the shared callback sequences and samples the body border and surface, stepper face, track, fill and thumb.

| Environment | Shared callback sequences | Static pixel probes | Interactive pixel probes |
| --- | ---: | ---: | ---: |
| Windows isolated software | 26/26 | 744/744 at DPR 1 and 2 | 14/18 at DPR 1 |
| Windows winit/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |
| Fedora WSLg Wayland/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |
| Fedora WSLg XWayland/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |

The [retained comparison](../research/numbers-comparison.json) records the Windows isolated probe coordinates and colors, the common event trace and the additional native assertions.

### Fractional stepping and localized input

The review fixture exercises a 0.15–1.15 grid with step 0.1. Ten keys reach the opposite endpoint in both directions for NumberField, the RTL Slider and each RangeSlider thumb. The NumberField disables its corresponding stepper at each endpoint. A NumberField with no minimum and explicit step 1 commits `-0.5` as `-1`. The Chromium fixture checks the same transitions against the pinned S2 controls.

The parser fixture probes `@internationalized/number` 3.6.9 with grouping disabled in en-US, de-DE, fr-FR and ar-EG. The native fixture also checks that Arabic keyboard commas U+002C and U+060C commit `١٢,٥` and `١٢،٥` as `12.5` and preserve the ability to enter `12.5` with Latin digits.

### NumberField focus and modality

On 2026-12-03, Chromium 141.0.7390.37 and the external Slint 1.19.1 consumer agreed in 80 of 90 observations at logical scale 1 across light and dark. Each observation checks the focus owner, draft text, and the full field outline. When present, the outline has a 2 px stroke and a 2 px offset. The software snapshot checks the light `#4b75ff` and dark `#4069fd` stroke pixels against the locked reference. Chromium's CSS inspection found no separate outline on the editor or either stepper, even when a stepper had its own focus-visible state.

| External consumer environment | Observation |
| --- | --- |
| Windows 11 build 26200, software isolation | Matched all 80 shared focus observations. |
| Windows 11 build 26200, winit/software | Matched all 80 shared observations. The live Windows UI Automation provider also set the editor value and invoked the increase button. |
| Fedora WSLg Wayland, winit/software | Matched all 80 shared observations. The frameless client configured an `xdg_toplevel`, attached a `wl_shm` buffer, and rendered a frame through `wayland-0`. |
| Fedora WSLg XWayland, winit/software | Matched all 80 shared observations. The decorated client connected to `/tmp/.X11-unix/X0`, mapped its window, and rendered a frame. |

All four runs used the same audited `chrovelleaf-0.1.0.crate`. The fixture built outside the checkout, with the extracted package supplying the Slint imports. The exact revision and archive SHA-256 are recorded with the [PR 226 verification](https://github.com/recelilious/chrovelleaf/pull/226).

The original PR 226 trace found five differences per theme. They covered retained paint, sibling input modality and continued repeat after focus loss. The follow-up traces below record the current behavior and its remaining differences.

Use `node reference/numbers.mjs --focus-only` with the reference environment above. The native `--isolated` and `--capture` modes also emit `native-focus-light.tsv` and `native-focus-dark.tsv` alongside the original recordings. Compare any native output directory with `node reference/compare-numberfield-focus.mjs <native-output> <browser-output>`.

For an archive-backed isolated replay on Windows, use the exact archive with `node tools/check-consumer-package.mjs --fixture numbers --archive <archive> --features fixture --run -- --isolated <native-output>`. For windowed runs, extract the same archive into a fresh scratch directory and use `stageFixture(checkout, 'numbers', scratch, 'chrovelleaf-0.1.0')` from `tools/distribution/consumer.mjs` to verify the staged Cargo dependency. Build that staged `fixture/Cargo.toml` using the Windows or protocol flags above before acquiring the desktop lock. Pass the resulting executable to the desktop or WSLg commands above.

The held-key regression starts with a pointer-focused editor and moves focus to a plain sibling. In Chromium it samples a frame while Tab or Shift+Tab remains held. The native fixture captures the software frame before key-up after advancing at least 24 ms. The editor owns focus and paints the 2 px outline in both directions, including empty and read-only cases. The stationary editor click following keyboard focus removes the outline. Chromium uses page-directed mouse, keyboard and emulated touch. The native fixture directs equivalent events to its own window. Real touch hardware, physical window activation and restoration, desktop screen readers, macOS and native Linux remain untested for this change.

#### Window modality and blur follow-up

React Aria 3.53.1 `dist/private/interactions/useFocusVisible.mjs` updates modality through document capture before local handlers and leaves it unchanged when script calls `focus()`. Pointer movement selects the pointer modality for the next focus without clearing a visible outline in the currently focused editor. The pinned Chromium 141.0.7390.37 lifecycle trace observes a plain sibling click, an unrelated Escape, direct disable from each modality, explicit editor blur and held stepper keys. Direct disable clears the outline in both modalities and re-enable leaves focus on the document body. The stale outline in the earlier comparison follows the longer sequence that moves focus between a stepper and the editor.

After programmatic stepper blur, Chromium releases the repeat cleanly when the key is released before the first repeat. Holding it past the delay continues to change the value until release. The standalone native field stops on blur because the stepper can no longer observe a release directed to an unrelated item. The focus trace retains the standalone case. The opt-in held-stepper trace exercises the host's release observation separately.

The held-stepper probe uses React Aria 3.53.1 `dist/private/interactions/usePress.mjs` and `dist/private/spinbutton/useSpinButton.mjs`. It sends actual Chromium keyboard events and advances the page clock. It records a repeat 400 ms after press, no restart on an OS-style repeated key-down in a second field, and two simultaneous repeats on independently focused fields with different activation keys. The first Space or Enter release canceled both browser presses. Releasing Escape did not stop the Space repeat.

The headed variant disables Playwright 1.56.1 focus emulation and minimizes the actual Chromium window. The page reports one trusted window blur with `document.hasFocus()` false. In both themes it still recorded one more step while minimized. Restoring the window and releasing Space stopped it. The native opt-in cancels instead on window deactivation, where a host may no longer receive the eventual key-up.

The Windows winit probe in `examples/numbers/src/stepper_winit.rs` binds all participating fields to the same per-window release state. Its pre-dispatch hook increments the generation on Space or Enter key-up and on `WindowEvent::Focused(false)`. It propagates normal input to Slint. The probe observed an early release at value 1, a late release at value 3 after focus moved to a plain sibling, and a real window deactivation at value 4. Restoring the window while the test's key remained held left the value at 4. The driver directs its key messages to the owned Windows window and uses actual minimization and restoration.

```powershell
# Set the reference directory, output and project paths as above.
$env:NUMBERS_REFERENCE_HEADFUL = '1'
& $desktop -Program node.exe -ArgumentList @('reference/numbers.mjs', '--stepper-repeat-only')
node reference/compare-numberfield-stepper-repeat.mjs <native-output> <browser-output>

cargo build --locked --features winit-repeat-probe --manifest-path examples/numbers/Cargo.toml
& $desktop -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-numberfield-winit-repeat.ps1',
    '-Executable', "$env:CARGO_TARGET_DIR/debug/chrovelleaf-numbers.exe", '-Log', "$local/numbers-winit-repeat.log")
```

The normal `--isolated` and `--capture` numeric modes emit `native-stepper-repeat.tsv`. They cover early and late release, repeated input on another focused stepper, two simultaneous holds, release and re-press in the same event-loop turn, and the default focus-loss cancellation. Their backend comparison directs state and input events through each fixture window. Windows and the [WSLg held-key checks](numberfield-wslg-hold.md) also exercise actual pre-dispatch keyboard and window activation delivery. Physical keyboards and macOS remain untested for this repeat path. [Archive and platform receipts for PR 241](https://github.com/recelilious/chrovelleaf/pull/241)

Slint 1.19.1 routes key capture along the active item's ancestors in `i-slint-core/window.rs`. A standalone NumberField has no ancestor relationship to unrelated siblings. The internal test hook in `i-slint-core/context.rs` runs after dispatch and observes only events with a public representation. The host can supply modality before dispatch using its own input path. The winit-specific pre-dispatch integration is `WinitWindowAccessor::on_winit_window_event` in `i-slint-backend-winit/lib.rs`, available through Slint's `unstable-winit-030` feature. This is a host integration point. The control itself continues to use the stable Slint import path.

```slint
import { NumberField, NumericFocusModality } from "@chrovelleaf";

export component NumericWindow inherits Window {
    in property <NumericFocusModality> window-modality: NumericFocusModality.keyboard;
    NumberField {
        label: "Amount";
        focus-entry-modality: root.window-modality;
    }
}
```

Update the property from the host's input path before invoking focus or forwarding an event that can invoke focus. The archived fixture exercises focus during and after unrelated sibling keyboard and pointer input, and checks pointer motion with an already focused editor. It also retains the standalone cases to show the dependency on the host binding.

#### Disabled stepper reference

Run `node reference/numbers.mjs --disabled-stepper-only` with the locked reference dependencies and set `NUMBERS_REFERENCE_OUTPUT` to a private output directory. The resulting `browser-disabled-stepper.json` records the active element, disabled state, tab index, editor value and new callbacks at each checkpoint. The test checks the identity of the focused button, even when the current value and focus outline stay unchanged.

In Chromium 141.0.7390.37 on Windows, both light and dark runs used S2 1.8.2, React Aria 3.53.1, a 760 × 580 CSS px window at DPR 1 and a field starting at 7 with step 2. Each direction has eight paths. The held-key case disables the field 25 ms after Space goes down and advances the browser clock another 560 ms before release. The full 32 paths yielded 152 checkpoints. Two independent runs produced the same SHA-256, `f12a55a98c3fb83fad6ccbf4b3b8b22ce1c90ebe354b381f8c97e1e45f0856ca`.

These are [reference expectations](numbers-contract.md#disabling-an-already-focused-stepper). The earlier native lifecycle capture reproduced eight changes in owner from stepper to no item while the painted outline stayed in place. The updated stock and extended implementations keep the already-focused scope active through disable and re-enable. Its accessible state and activation still follow the disabled state. Hiding the stepper or removing the field releases focus. Restoring either leaves focus where it went.

Run either `--isolated <output>` or `--capture <output>` in the archived numbers fixture. Compare the 32 paths plus the eight hide and removal paths with the pinned browser.

```bash
node reference/compare-numberfield-disabled-stepper.mjs \
  "$browser/browser-disabled-stepper.json" "$native/native-disabled-stepper.tsv" \
  "$browser/browser-disabled-stepper-departure.json" "$native/native-disabled-stepper-departure.tsv"
```

The browser departure probe sends a DOM click to the disabled stepper. The native probe dispatches the stepper's accessibility default action while disabled. Both witnesses require an unchanged value and no callback. Native role, enabled state and focus ownership in these fixtures come from the Slint item and accessibility APIs. The Win32 UI Automation fixture and Linux desktop assistive technology are separate platform routes.

The archived runtime at `fa7e84372279585c08fc7710a9036f7793467c4a` and external fixture at `3a4159f32e5ee670b674ad5aeda4c24dbadfd9a5` matched all 152 disabled-stepper checkpoints and 40 departure checkpoints in Win32, WSLg Wayland and WSLg XWayland software windows at scale 1. Both stock and extended profiles passed all three routes. Each matched 70 mixed states with zero stepper focus differences. Stock retained the four standalone outside-paint witnesses and matched the other 96 lifecycle frames. Extended matched all 100 lifecycle frames and all 16 reentrant focus frames. The ordinary Win32 UI Automation value and invoke checks passed in both profiles.

The removal fixture samples focus after rendering the conditional field out of the item tree. The WSLg receipts identify the exact built executable, the projected display socket, software frame evidence and exit status for every client. Wayland used the [private runtime-directory procedure](linux-wslg.md#missing-wayland-runtime-directory) to reach the projected socket. The fixture injects events directly into its own window. Physical input, cross-window focus, the disabled stepper's focus state through UI Automation, native Linux and macOS remain outside these runs.

#### Disabled stepper platform accessibility

Run `node reference/numbers.mjs --stepper-provider-reference-only` with the pinned reference dependencies. It records the DOM's focus owner, disabled state, tab index, value and callbacks. The DevTools Accessibility domain separately records the Chromium AX tree's focus, focusability, role and disabled state. The browser tests use programmatic DOM focus, Enter when enabled and a DOM click while disabled.

Build the archive-backed numbers fixture as stock and extended with `--features fixture`. On WSLg build each profile with `--no-default-features --features <wayland|x11>,fixture`. For each platform and profile, use a fresh private output directory and run the external client under the project's desktop guard.

- Win32 uses `powershell.exe -NoProfile -File tools/check-numberfield-stepper-uia.ps1 -Executable <exe> -Output <directory> -Profile <stock|extended>`. The client records the UI Automation button role, enabled state, keyboard focusability, keyboard focus, focused element and Invoke pattern.
- WSLg uses `python3 -B tools/linux/numberfield-stepper-atspi.py <wayland|x11> <stock|extended> <exe> <directory>` through `tools/with-linux.ps1 -Desktop`. The client uses a private accessibility bus and records the external role, state set, actions and focused objects. The fixture executable identity, projected display connection and software frame are recorded with the provider result.

Each route writes `provider.json`. Pass the browser JSON and each provider result to `node reference/compare-numberfield-stepper-provider.mjs`. Use `--check --require-direct-focus` to require zero differences and complete modal-isolation evidence with an updated fixture. The plain `--check` also accepts the complete initial focus mismatch from the baseline. Both checks validate enabled calls and disabled-action outcomes. The native fixture records its actual Slint focus item, disabled flag, value and callback count separately from two external samples per checkpoint. The first external focus request has its own checkpoint. The subsequent default action steps the value. The fixture resets the value and callback count before disabling, with focus still on the stepper. The disabled check invokes the provider action held from the enabled state and also tries the current action when the provider exposes it.

The modal probe holds a stepper handle and its action before opening a dialog in the same window. It uses both while the modal is active, then invokes the dialog's close action and waits for the original sibling to regain focus. The stock fixture binds both background controls to `OverlayFocusHost.background-enabled` as documented in the overlay contract. On AT-SPI, guarding only the NumberField lets Slint traverse to the next enabled background item after the requested stepper rejects focus. The extended fixture leaves both background controls enabled and checks that the prepared adapter excludes the covered stepper from the provider tree and blocks its old handle. The strict check requires the close control to own both native and provider focus through both blocked requests, with no value or callback changes. It checks that closing restores both focus owners to the sibling and exposes the enabled stepper again.

Pinned Slint 1.19.1 `i-slint-backend-winit/accesskit.rs` (`DeferredAccessKitAction::invoke`) uses `FocusReason::PointerClick` for provider focus requests in both profiles. The NumberField now accepts that reason on an operable stepper through `focus-on-click: can-step`. Its full-size child `TouchArea` owns real pointer input. In `i-slint-core/items/input_items.rs`, `FocusScope::input_event` only handles presses that reach the scope, while `TouchArea::input_event` grabs covered presses. The existing pointer handlers still put primary mouse focus on the editor and touch focus on the stepper. The local fixture also checks that a secondary mouse press leaves the owner and value unchanged. Tab still bypasses the stepper. This shares the public Slint component implementation across stock and extended.

##### Direct focus verification

Both audited Win32 profiles matched all 32 Chromium 141.0.7390.37 checkpoints with zero differences, including direct focus in both directions. The stock modal rejected both held requests with `ElementNotEnabledException`. The extended modal excluded the covered stepper and returned `ElementNotAvailableException` on the held requests. Both left actual and projected focus on the close control until dismissal and then restored focus to the sibling.

On Fedora 44 under WSLg, the four AT-SPI routes also matched all 32 checkpoints per route. The stock modal continued to expose the disabled stepper. While covered, both requests returned true and left focus on the close control and the value at 7 with zero callbacks. The extended profile removed the covered stepper from the provider tree. Its old handles returned AT-SPI errors while the dialog remained operable. Both profiles restored focus and provider exposure on dismissal on Wayland and XWayland.

The same Win32 executables passed all 152 directed retention checkpoints and 40 hide and removal checkpoints in both profiles. Each also matched all 70 mixed focus states with zero native stepper focus differences. The extended fixture matched all 100 paint lifecycle frames and 16 synchronous outside-focus frames. Stock retained its four documented outside-focus paint differences and matched the other 96 lifecycle frames. These fixture-directed sequences cover pointer and keyboard behavior separately from platform accessibility requests.

The audited crate and prepared bundle came from `4109036ef67f07fcfb41278bccb375329e58b3df`. The external fixture came from `1914beab5d6f220fcf440adb0147d38e52b54d10`, which adds the stock host binding for the sibling. The six receipts tie each provider capture to its executable SHA-256 and archive identity. The WSLg captures also require the projected display connection, a drawable software window and a successful exit. A fresh pinned browser run produced the same 32 DOM and DevTools AX checkpoints as the two baseline runs. The comparison covers those browser layers and external native clients. Browser-native providers, screen reader output, physical input, unprojected native Linux and macOS remain untested.

##### Baseline from PR 394

On Win32, both profiles reported the button as keyboard focusable and returned successfully from UI Automation `SetFocus` on the enabled stepper. Actual Slint focus and UI Automation focus stayed on the sibling in all four cases. The Chromium focus request moved focus to the stepper. The provider invocation route acquired focus in both native profiles. After that acquisition, the disabled stepper kept keyboard focus and reported `IsEnabled=false` and `IsKeyboardFocusable=true`, with the same owner in the fixture. Both the held and fresh Invoke requests returned `ElementNotEnabledException` without changing the value or callback count. The retained and departure paths each matched Chromium after the initial focus-request checkpoint.

In the baseline, `FocusScope::focus_event` in `i-slint-core/items/input_items.rs` rejected the provider's focus reason because `focus-on-click` was false. The enabled accessibility activation followed the stepper's `accessible-action-default` path, which could focus the stepper directly.

On WSLg Wayland and XWayland, both profiles exhibited the same focus-request discrepancy. AT-SPI `GrabFocus` returned true and the sibling kept focus. After focus acquired through activation, the disabled stepper was a `button` with `focused` and `focusable` present and `enabled` and `sensitive` absent, matching the Chromium AX focus and disabled states. AT-SPI still exposed `click` and returned true for both disabled action requests. The value and callback count stayed at 7 and 0. In `accesskit_atspi_common` 0.21.1, `src/node.rs` forwards action index 0 for a live node. The corresponding `accesskit_windows` 0.35.2 implementation checks the disabled flag and returns `ElementNotEnabledException`. On the AT-SPI path the NumberField's `accessible-action-default` checks `can-step` before activation.

All six real-window routes used the audited crate and fixture at `ba4721776fc6a9a86a6b824e776ff932f79e47b0`, Slint 1.19.1 and the software renderer at scale 1. Each recorded 32 checkpoints and 12 comparison differences in the four initial focus requests. All later checkpoints agreed on the native owner, provider focus and disabled state, value and callback count. Two Chromium 141.0.7390.37 runs produced identical DOM and DevTools AX traces. The WSLg receipts verify the actual projected socket, drawable protocol window, software frame and executable hash on both display servers. Browser-native system providers, screen reader output, physical input, native Linux and macOS are outside this comparison.

#### Stepper-to-editor transfer and disable

The mixed trace visits the editor directly, after a stepper, after an editor–stepper round trip, and after visiting an outside control. It also covers explicit blur and a draft of `6` over a committed `3`, with and without an earlier stepper focus. At DPR 1 the locked Chromium 141.0.7390.37, S2 1.8.2 and React Aria 3.53.1 produce 70 observations across light and dark. Each records focus ownership, the text, callbacks, and the left edge of the outline and body border. The browser records trusted blur and focusout when disabling the editor. It discards the draft without a value callback.

React Aria's `dist/private/interactions/useFocusWithin.mjs` installs its synthetic-blur observer only on entry to the group. Its `dist/private/interactions/utils.mjs` observer watches the initial native target and disconnects when that target blurs. After a transfer within the group, disabling the input can retain group focus styling with the document body as the actual focus owner. Both renderers show the blue 2 px outline at 2 px offset while disabled and use the focused border on re-enable. Pointer entry retains the focused border on re-enable with zero outline width. The comparator requires exact outline and border agreement for all 70 mixed observations. In the previous archive it fails on `light stepper-entry/disabled` with zero native pixels where Chromium has two.

The additional paint lifecycle traces check another disable after re-entry, explicit editor blur, a clean re-entry after that blur, two fields resetting each other's retained paint, and an initially focused stepper. In Chromium, S2's disabled stepper `div` keeps DOM focus. The native harness reads Slint's focused item independently of the outline pixels and requires the same stepper owner. It also records the generated `focus()` forwarding to the next focusable item when the disabled editor rejects focus. The guarded `focus-editor()` preserves the existing focus owner.

The `outside-signal` case leaves the editor unfocused with retained paint. It then calls `focus()` on a plain sibling `FocusScope` that has no callbacks. The actual owner changes from no item to that sibling while the NumberField's editor and steppers are unfocused throughout. Both native frames retain identical paint. Slint 1.19.1 `i-slint-core/window.rs` sends focus events to the old and new items and sends the pair only to the internal window adapter. Its public `Window` and `FocusScope` declarations in `i-slint-compiler/builtin_elements.rs` expose no window-wide item focus property. When the host knows it moved focus outside, it can call `clear-retained-focus-paint()`. The next sampled frame clears the paint with the same sibling still focused.

```slint
public function focus-sibling() {
    sibling.focus();
    amount.clear-retained-focus-paint();
}
```

The extended source profile observes accepted focus acquisitions outside the NumberField subtree in the native window. Pinned Slint 1.19.1 dispatches focus from `i-slint-core/window.rs`. In `i-slint-core/items/input_items.rs`, `FocusScope` signals after its acceptance checks and before its focus callbacks. The pinned React Aria `dist/private/interactions/useFocusWithin.mjs` installs a document capture listener for the same ordering. Clearing focus to no item by itself leaves the retained paint. An accepted outside focus clears it even if the sibling synchronously redirects focus to the editor or clears focus within its focus-gained callback. Window reactivation leaves this paint observer alone. A direct consumer can keep using the explicit paint reset when it owns the focus transfer.

To reproduce both profiles from the same audited Cargo archive, use `node tools/native-semantics/prepare.mjs <stock|extended> <archive> <new-directory> --numbers`. Run the staged consumer with `--features fixture` and `--isolated <output>` on Windows, or use `--no-default-features --features <wayland|x11>,fixture` and the WSLg capture command below. Append `--automatic-outside-focus` to the mixed comparator for an extended trace. Strict mode requires the full ordered capture in both themes, including 70 mixed states, 100 lifecycle frames and exact stepper focus owners. It checks the retained border and outline before both outside-focus paths and the cleared paint afterward. Ordinary mode also reads legacy captures that predate the lifecycle section.

For synchronous focus callbacks, run `node reference/numbers.mjs --reentrant-outside-focus-only` and the staged extended consumer with `--features fixture -- --reentrant-outside-focus-isolated <output>`. Use `--reentrant-outside-focus <output> --frameless` with `SLINT_SCALE_FACTOR=1` under the Windows desktop guard for a real window. Pass `browser-reentrant-outside-focus.json` and `native-reentrant-outside-focus.tsv` to `node reference/compare-numberfield-reentrant-focus.mjs`. The 16-frame check covers both themes, actual focus ownership, the two-pixel outline and border colors for both callback paths.

For the WSLg counterpart, build the external consumer against the unpacked extended bundle with `--no-default-features --features <wayland|x11>,fixture`. Use the matching executable for both `--reentrant-outside-focus` and `--capture` with a fresh capture and protocol log directory for each run. Wayland uses `--frameless`. Run these commands through the Fedora desktop guard at scale 1.

```bash
extra=()
if test "$protocol" = wayland; then extra+=(--frameless); fi
SLINT_SCALE_FACTOR=1 python3 -B tools/linux/smoke.py --timeout 120 --require-exit \
  --logs "$wire" "$protocol" -- "$exe" "$mode" "$capture" "${extra[@]}"
```

The protocol receipt records the projected server socket, drawable software frame, executable SHA-256 and successful process exit. Short-lived fixtures can commit their first frame just before exit. Capture the live process identity and any X11 window ID before exit, then read the complete protocol and renderer logs. A PID-owned X11 drawable can also be sampled with `XGetImage` if the software renderer exits before its performance counter prints. Compare the callback trace with the targeted comparator and the full capture with the mixed comparator in strict mode. Both routes use programmatic focus inside the window. The full fixture also dispatches directed input to the window. The separate protocol-input probe below covers compositor-delivered input.

The extended bundle built from `f8866841da0773888cdfbac0e2eadca4a8344bb9` matched all 16 callback frames in Windows, WSLg Wayland and WSLg XWayland windows against Chromium 141.0.7390.37. The two WSLg builds used separate protocol-only Cargo feature trees. Each also matched 70 mixed states and 100 paint lifecycle frames in strict mode, with eight expected native stepper focus differences. All four WSLg fixture processes exited successfully. The Wayland receipts record a shared-memory buffer commit and compositor frame callback. The XWayland receipts record a PID-owned viewable window, and the short callback run keeps an `XGetImage` copy of its rendered client pixels. The Windows UI Automation probe set the NumberField value to 7 and invoked its stepper to reach 9. These runs cover software rendering at scale 1. They leave Linux desktop assistive technology, cross-window focus transfers and physical input outside this verification.

The external numbers example enables the winit pre-dispatch hook with the `window-input` Cargo feature. It passes window cursor motion, mouse/touch activity and accepted keyboard events to both NumberFields through the explicit binding. The same window hook supplies release and deactivation for stepper repeat. A sibling needs no callback or special focus scope for reporting input. A host already using the per-window hook can use the same observer in its existing callback and continue to propagate the event to Slint. The standalone control continues to use the input it receives when the host supplies no modality. The winit-specific API is unstable and window-scoped. This example does not transfer modality between separate native windows.

The Windows probe directs cursor and Escape messages to the owned winit window. A timer moves focus between the editor and an ordinary sibling without sending a second input event. It checks the focus owners and the actual 2 px outline before and after pointer movement, after script focus with pointer modality, and again with keyboard modality.

Slint 1.19.1's `Cargo.toml` defines `unstable-winit-030` in terms of full `backend-winit`. In the pinned `i-slint-backend-winit/lib.rs`, the WSL workaround forces X11 when both protocol features are active. The original opt-in binary failed to open X11 in a Wayland-only session with `DISPLAY` removed. The packaged observer exposes the exact-version backend crate's `WinitWindowAccessor`, `EventResult` and `winit` exports. The optional backend dependency preserves the host's protocol selection. The Wayland-only build uses only the Wayland protocol feature and the XWayland build only X11. The distributed crate's default graph keeps its existing feature selection.

The WSLg `--capture` runs use fixture-directed events to compare the focus lifecycle and pixels. Verifying the window hook on either WSLg protocol additionally requires input sent through the projected window, a protocol witness, and pre-dispatch records for cursor motion and Escape while a plain sibling participates in the same focus sequence. The focus commands used by the test must avoid injecting another input event. Physical input hardware is outside this check.

Check the protocol features before building. Use the pinned backend accessor compiled by `window-input` with the default `winit` profile or with one explicit protocol. Build independently from the audited archive with the archive staging recipe above. Run only the graphical checks through the shared desktop lock.

```sh
# Inside Fedora, once for each of wayland and x11.
cargo tree --locked --no-default-features --features "$protocol,window-input" \
    --manifest-path examples/numbers/Cargo.toml -e features -i i-slint-backend-winit
cargo build --locked --no-default-features --features "$protocol,winit-repeat-probe" \
    --manifest-path "$staged/fixture/Cargo.toml"
python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$new_input_dir" --archive "$archive"
```

The projected probe uses the existing RAIL input helper on a newly owned, title-matched window. It sends Windows cursor motion and Escape through WSLg and checks the winit events, including cursor coordinates over the plain sibling and Escape while that sibling owns focus. Wayland requires recorded `wl_pointer.motion` and `wl_keyboard.key` messages. XWayland requires a reported X11 window ID that belongs to the client on the projected X server. The probe emits `protocol-input.json`, `rail-actions.jsonl`, `native-wire.log` and `winit-modality.log`. The protocol receipt hashes the running executable through `/proc/<pid>/exe` and records the supplied archive's SHA-256 and source revision.

On Fedora 44 WSLg with Slint 1.19.1 and winit 0.30.13, the frameless Wayland client and decorated XWayland client each matched all four plain-sibling focus and outline observations from Chromium 141.0.7390.37. The projected Windows client area included XWayland decorations, so the probe targets the interior of the Slint window. The Windows-only probe sends `PostMessage` to the owned Win32 HWND. The WSLg probe forwards operating-system input through RAIL to the projected display server and records the resulting backend events. The `--capture` comparisons use directed component events in a separate run. [Archive and platform receipts for PR 279](https://github.com/recelilious/chrovelleaf/pull/279)

```powershell
node reference/numbers.mjs --mixed-focus-only
node reference/compare-numberfield-mixed-focus.mjs <native-output> <browser-output>

cargo build --locked --features winit-repeat-probe --manifest-path examples/numbers/Cargo.toml
& $desktop -Program pwsh.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-numberfield-winit-modality.ps1',
    '-Executable', "$env:CARGO_TARGET_DIR/debug/chrovelleaf-numbers.exe", '-Output', "$local/numbers-winit-modality")
```

Use a fresh local output directory for the winit probe. Numeric `--isolated` and `--capture` emit `native-mixed-*.tsv` and `native-paint-lifecycle-*.tsv` for both themes.
Pass the probe's `winit-modality.log` as the optional third argument to the comparator to check the four plain-sibling observations against Chromium.

#### Win32 foreground input and NVDA

In the light and dark themes, the same Win32 `SendInput` driver clicked the editor, label, Increase and Decrease in headed Chromium 141.0.7390.37 with S2 1.8.2 and in an archived Slint 1.19.1 consumer. Each click ended with `Amount` as the focused UI Automation Edit and a zero-width outline. The two stepper clicks produced one value callback each, first `5` and then `3`. Tab moved focus to the ordinary `After amount` button. Shift+Tab returned to the editor with a 2 px outline, and Tab from the ordinary before button also showed that outline. The driver checked the owned foreground HWND, pointer hit window and 96 DPI. The browser captured trusted DOM events and focus-visible state. The native fixture read the focused Slint item and rendered software pixels. An external UI Automation client sampled the focused provider independently in every frame with a foreground target.

| Sequence after retaining the focus paint through stepper, editor, disable and re-enable | Chromium | Stock | Extended |
| --- | --- | --- | --- |
| Programmatically focus a plain sibling | Button focused, idle paint | Button focused, retained paint | Button focused, idle paint |
| Focus that sibling and synchronously clear focus | Document focused, idle paint | Window focused, retained paint | Window focused, idle paint |
| Click the same sibling through Win32 | Button focused, idle paint | Button focused, retained paint | Button focused, idle paint |

The first two rows reproduce the four earlier stock frames across the two themes. The click adds two stock frames. The retained 2 px outline and focused border are paint state. The internal owner and UI Automation both show that the editor has lost focus. React Aria 3.53.1 `dist/private/interactions/useFocusWithin.mjs` observes an accepted focus acquisition at document capture. Stock Slint 1.19.1 `i-slint-core/window.rs` dispatches item focus to the old and new items. The already-unfocused NumberField receives no public notification when the unrelated sibling takes focus. The extended observer clears this paint for all three routes. A stock host that owns the focus transfer can call `clear-retained-focus-paint()` afterward. The probe verified that the next sample showed the idle border and zero outline while the outside focus owner stayed the same. At the sampled left edge, focused borders were RGB 19/19/19 and 242/242/242, and idle borders were 218/218/218 and 57/57/57, in light and dark respectively.

The driver also minimized a Tab-focused window and restored it through Win32 without a new key or click. Both consumers regained the external `Amount` Edit and kept value `3` with no callback. Chromium recorded trusted window and editor focus events and painted a zero-width outline on return, with the focused border intact. Stock and extended each kept the 2 px outline in both themes. The browser trace can be read alongside React Aria's `dist/private/interactions/useFocusVisible.mjs` window blur and focus handlers. Slint sends window activation to its remembered focus item through `i-slint-core/window.rs`. The platform result here covers this minimize and restore sequence.

NVDA 2026.2 was sampled in a separate stock run using a new temporary configuration and muted eSpeak `en-us`. The probe recorded `EDITABLETEXT` named `Amount` in both themes. NVDA used its Chromium IAccessible adapter for the browser and UIA for the native consumer. The browser submitted `Amount`, `Number field`, and `selected 3`; the native route submitted `Amount`, `edit`, and `selected 3`. Browser submissions also included `edit`, depending on the sampled transition. The log keeps focus, synthesizer submission, completion and cancellation as separate events. It does not measure audible speech or the localized live announcements during a repeat. Physical input devices, IME and additional window systems were outside this check.

##### Reproduce the foreground comparison

Audit the library archive and prepare separate directories for `stock` and `extended`. Supply the locked Chromium and npm dependencies used by `reference/numbers.mjs`. Set `$local` to the main checkout's ignored `.project-local` directory, `$stage` to a new external directory, and `$exe` to the executable built on the development host. Run these commands once per profile, using a fresh `$capture` each time.

```powershell
node tools/check-consumer-package.mjs --audit --archive $archive
node tools/native-semantics/prepare.mjs $profile $archive $stage $PWD --numbers
Copy-Item examples/numbers/*.tsv "$stage/consumer"
if ($profile -eq 'extended') {
    cargo build --offline --features fixture --manifest-path "$stage/consumer/Cargo.toml"
}
cargo build --offline --locked --features fixture --manifest-path "$stage/consumer/Cargo.toml"
$argsForProbe = @('-NoProfile', '-File', 'tools/check-numberfield-windows-focus.ps1',
    '-Executable', $exe, '-ReferenceDependencies', $referenceDependencies,
    '-Profile', $profile, '-Output', $capture)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $argsForProbe
node reference/compare-numberfield-windows-focus.mjs $capture
```

To capture the reader trace, append `-NvdaExe` and a portable NVDA executable path to `$argsForProbe`, with `$capture` under `$local` and no other screen reader running. The driver restores the previous foreground window and pointer and records the executable hash. The comparator requires all 36 paired checkpoints in order and reports the known paint differences. The audited library archive came from `c0a5dc86b3e733f7d82b84fc9f8e048c9c61afea` with SHA-256 `ceb7eeee337e4ea73f3c409bdce2b5ebf27345efb5bd8cbaaf9cc438b875873d`. The stock and extended executable hashes were `f8cd8637f731fe880888a276cc79983aebb2b942ad29a40cf41d36c3c34c9424` and `4f6cfb960bcc919b2dea6b32cca199c745f046a73370cef0d26ac433d7b02c5a`. Both profiles and the stock NVDA run passed the 36-point comparison with the documented differences.

##### Win32 restoration with the pointer inside and outside

The focused follow-up minimizes and restores four ways in both themes. The focused UI Automation Edit and the focused border return in all four cases, with value `3` and zero value callbacks. The Chromium reference records trusted window and editor focus, with no key-down or pointer-down during restoration.

| Before minimizing | Pointer on restore | Chromium outline on restore |
| --- | --- | --- |
| Tab to the editor | Inside over the before sibling | 0 px |
| Tab to the editor | Outside the window | 2 px |
| Click the editor | Inside over the editor | 0 px |
| Click the editor, move the pointer out and press Left | Outside the window | 2 px |

Only the two inside routes received a trusted `pointermove` on restoration. React Aria's `useFocusVisible.mjs` preserves the interaction modality on window blur and distinguishes restored focus from virtual focus. Its pointer handler updates the current modality on movement. `useFocusRing.mjs` reads that modality on focus entry. In the winit baseline, an unchanged cursor position could produce `CursorEntered` before or after `Focused(true)` without `CursorMoved`. Winit 0.30.13 `src/platform_impl/windows/event_loop.rs` suppresses `WM_MOUSEMOVE` at the last client position. The opt-in example uses a synchronous Win32 hit test on reactivation before dispatch to Slint. It publishes pointer modality through the existing `focus-entry-modality` binding only when the pointer hits this window's client area. `stepper-repeat-state` continues to report release and deactivation. This hook does not poll, request focus, or synthesize a key or click.

The following key and pointer actions are part of every route. Left preserves the restored outline. Tab or Shift+Tab goes to the appropriate sibling, and the reverse traversal returns to the editor with its 2 px outline. A fresh editor click hides it, Escape redraws it, and Up keeps it and reports one change to `5`. The packaged numeric regression also exercises caret movement and stepping with the keyboard outline and caret movement after a pointer press. The Slint TextInput calls `cursor-position-changed` for keyboard caret movement, so the field checks its existing keyboard-edit state before treating that callback as a pointer press.

Build the two staged consumers with `--features fixture,window-input` and append `-RestoreOnly -WindowInput` to the guarded probe arguments to run the 74-checkpoint matrix. The comparator requires the window events, cursor hit, winit modality, actual editor and sibling provider focus, draft and value callbacks, border colors and exact outline width. Run again with only `-RestoreOnly` to verify the default fallback. Without the hook, the already-focused editor has no public Slint window or unrelated pointer signal. It retains the keyboard outline at restore and the next Left when the cursor is over the before sibling. The stock outside-focus paths still need the existing explicit paint reset after an accepted unrelated acquisition. The extended outside-focus observer handles those paths automatically. The optional window-input hook does not replace that observer or the stock host signal.

The audited library revision was `e3514faa443cb18a58ed39e42d52a79bb2295dc7` with archive SHA-256 `69767495425eb24a394f53cce201fef9de663bf4630b8cc5b5fc966eb06b3386`. Both Win32 profiles matched all 74 restore checkpoints with the hook. The stock run without the hook retained the four inside-cursor paint differences. In the original 36-point foreground run with the hook, extended matched every checkpoint and stock retained only its six outside-focus paint observations. The 36-point extended fallback retained the two restore outlines without the hook. Both archived consumers also matched 70 isolated mixed focus states. The stock profile retained the four earlier outside-paint lifecycle witnesses and matched the other 96 frames. The extended profile matched all 100 frames. A separate stock build without the optional feature passed the packaged numeric regressions. The Linux-target Cargo graphs retained their distinct Wayland and X11 features. The new system test uses injected Windows input. Physical devices, new screen reader observations and live WSLg restoration remain untested in this follow-up.

#### Packaged window input observer

The distributable Cargo feature `numeric-window-input` provides the same observer to a consumer's own winit handler. The standalone fixture in [examples/numeric-window-input](../examples/numeric-window-input) defines its own Slint window and creates two independent instances using the public bindings. Its host consumes F6 in the same callback that observes NumberField input. The Win32 probe checks pointer and keyboard modality, both UI Automation Edit targets, an Enter release advancing only the active window's repeat generation, deactivation advancing the former window's generation, and one host shortcut and one value change in each window. The NumberField repeat fixture also imports the packaged observer and exercises cancellation during early release, late release and deactivation while a repeat is already held.

Audit the stock crate, then stage the `numeric-window-input` fixture using `tools/check-consumer-package.mjs --fixture numeric-window-input --archive <crate>`. Build once without the fixture's `window-input` feature and once with `--features window-input`. The feature belongs on the runtime dependency declaration, alongside a separate build-only declaration for `library_paths()`. For the prepared profile, [connect the fixture to an extended workspace](extended-workspace.md#connect-an-existing-application) and pass the same runtime feature selection to `resolve`, `verify`, and Cargo. The Windows real-input probe takes the retained executable. Use the same guard for the existing restore and repeat probes.

```powershell
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-numeric-window-input-consumer.ps1',
    '-Executable', $downstream, '-Output', $newCapture)
```

On Fedora WSLg, the stock archive builds independently with `wayland,window-input` and `x11,window-input` and the fixture's default features disabled. The smoke app launches both consumer windows with `--smoke`. A second run uses `examples/numbers` with `wayland,winit-repeat-probe` or `x11,winit-repeat-probe` and the [projected input driver](#stepper-to-editor-transfer-and-disable) above. Keep the executable and archive identities with the receipts. The smoke run verifies the window and renderer. The projected run exercises the same observer with real RAIL delivery of pointer motion and Escape.

The local acceptance used source revision `6709af41cd1967d4564dba7e0ce275e09e3e3679`, Cargo archive SHA-256 `f0f8d5763ade7426b3a52a4d3c2982437d1eb8c6a7b224703cc2077c3d99a553`, and extended bundle SHA-256 `c99659bce7aa4b4ffe996a3a381090eabed48e054e54f03a7b410b8036a9c956`. The archived stock build without the feature launched and exited. Enabling the feature passed the Win32 two-window probe, the 74-point restoration replay and the held-stepper cancellation probe in the stock and prepared profiles. The prepared consumer also resolved, verified and built as a selected member of a virtual Cargo workspace. WSLg Wayland and XWayland each launched the standalone consumer with a software frame and successful exit. Both projected input paths exercised four matched focus-paint observations with the observer from the same archive. The two Apple desktop target graphs were inspected. Native macOS execution, physical device input and new screen reader output are outside this acceptance.

#### Projected input after NumberField loses focus

The retained-sibling probe starts each path by focusing Increase, moving to the editor, disabling the field, and re-enabling it. It checks that the editor has lost actual focus and that the 2 px outline and focused border remain in both themes. The pinned Chromium reference then samples an ordinary sibling, a Slider, and a RangeSlider. A pointer comparison records separate hover, press, and release frames. A Tab comparison samples before key-up. The same paths in an archived native program capture the renderer, the actual Slint focus item, and the NumberField value and callback count. The reentrant cases also record that the sibling really held focus before synchronously redirecting or clearing it.

Run `node reference/numbers.mjs --retained-siblings-only`. Build the archived numbers fixture with `--no-default-features --features wayland,winit-repeat-probe` or `--no-default-features --features x11,winit-repeat-probe`. Run the driver under `tools/with-linux.ps1 -Desktop` with the selected protocol, matching executable, and an unused output path. It uses the same projected Win32 RAIL input helper as the earlier winit probe. For XWayland it measures the projected bounds against the delivered native client coordinates before sending any case input. Both test windows are frameless. Wayland requires real pointer-button and Tab press and release on the protocol wire. The XWayland receipt identifies the PID-owned window on the XWayland server and the native log witnesses the button and Tab events before dispatch.

```sh
python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$new_capture" \
  --archive "$archive" --retained light
node reference/compare-numberfield-retained-siblings.mjs "$browser/browser-retained-siblings.json" \
  stock "$new_capture"
```

Repeat with `--retained dark` and use `extended` for the prepared profile. Use `baseline-extended` to replay the earlier prepared archive that reached the preceding control on Tab. The comparator requires all 29 Chromium checkpoints and 33 native checkpoints per route. Four of the native checkpoints verify that the explicit paint reset clears the retained visuals without changing the current focus owner. The older stock archive uses `baseline` mode, which requires its six slider-related paint differences. The regular packaged numeric regression also checks each Slider and RangeSlider thumb through a programmatic focus acquisition in both themes.

An ordinary unrelated focus acquisition, such as a programmatically focused `FocusScope`, can occur without delivering a window input event. Slint 1.19.1 `i-slint-core/window.rs` sends focus events to the old and new items and calls the internal backend's `handle_focus_change`. It exposes no public item-focus observer to the already-unfocused NumberField. Stock hosts can call `clear-retained-focus-paint()` for those transfers. The prepared observer covers them before synchronous sibling callbacks. Slider and RangeSlider can signal their own accepted thumb focus on stock and prepared Slint.

The baseline archive `6709af41cd1967d4564dba7e0ce275e09e3e3679` differed at 14 of 33 checkpoints per theme and protocol. The candidate archive `36bab30f398bad558a4f90611c059b76b82d6e44`, SHA-256 `863f251786a6474d9d4f72d5cdd47b0690c773a53a0e6c6590dec8c49f2cca27`, reduced this to eight on stock Wayland and XWayland. All six Slider and RangeSlider differences cleared in each route. The prepared candidate recorded four remaining differences per route. Each native trace had a successful exit. The four stock explicit-reset observations per route verified that the ordinary sibling, the focus target after Tab, or the absence of focus was preserved while the border and outline cleared. The Win32 stock archive passed the three-thumb isolated regression, matched 70 isolated mixed focus states and 96 paint lifecycle frames with four documented outside-focus witnesses, and passed the 36-checkpoint foreground comparison with the six documented unrelated-sibling paint differences.

#### Sequential navigation after disabling the editor

For the current stock integration, see [Tab traversal after implicit blur](numberfield-stock-tab.md). The following comparison establishes the baseline without the optional host handoff and the prepared runtime result.

The Windows probe places ordinary controls in the order First → Before → Amount → After amount → Last. It samples 84 checkpoints per theme in Chromium 141.0.7390.37 with S2 1.8.2 and in each archived Slint 1.19.1 profile. It records normal entry and exit, disable with and without re-enable, direct and stepper-to-editor entry, editing an uncommitted draft, and a plain host sibling accepting focus before traversal. It samples Tab and Shift+Tab before releasing the key and again after release. Trusted browser events and native winit logs confirm the delivered key edges. The Windows client separately verifies the actual UI Automation owner and role, the Slint item, the rendered 2 px outline and border RGB, the draft, the value and the callback log.

Before the fix, both native profiles reached First on Tab and Last on Shift+Tab when the disabled editor had lost focus. Chromium went to After amount or Before on key-down. The prepared fix brings all 26 differing NumberField frames per theme into agreement, including reverse traversal back into an enabled editor. The blur frames keep no actual focused item in Slint, and UI Automation reports the Window. Chromium reports its Document during those frames. With a typed draft of `6`, disable restores the committed `3` and emits no change callback. After the host gives focus to a sibling and explicitly clears that sibling, the four native press/release frames per theme retain standard Slint traversal from the window boundary. Chromium instead remembers the sibling's own position. That host-clear control checks that the prepared NumberField's origin was invalidated by the sibling's accepted focus.

The Windows baseline Cargo archive is source `36bab30f398bad558a4f90611c059b76b82d6e44`, SHA-256 `863f251786a6474d9d4f72d5cdd47b0690c773a53a0e6c6590dec8c49f2cca27`. The candidate is source `4e2d500e977b92ce49ae8927ab934758f9d4fbfe`, archive SHA-256 `0fc42c45d865124ae2c0527a63d5a26a27ae5d41991a107df27302245ec65d78`. The prepared Win32 executable SHA-256 is `610d4f1060dec45bde86b308c2a5d3694e5ced9844cb2942038317fd2d6fecf8`. The stock and prepared software regressions passed, including the existing disabled-stepper retention, departure and repeat checks. The prepared build also passed the reentrant outside-focus regression.

Stage the Cargo archive and prepared sources as described in [Extended workspace](extended-workspace.md#numberfield-outside-focus). Build the standalone numbers fixture with `winit-repeat-probe`. When staging with `prepare.mjs --numbers`, copy `examples/numbers/*-cases.tsv` into the prepared `consumer` directory. Set `$exe` to the resulting external application's executable and use a fresh private output directory for each profile.

```powershell
$argsForProbe = @('-NoProfile', '-File', 'tools/check-numberfield-windows-focus.ps1',
    '-Executable', $exe, '-Output', $capture, '-Profile', 'extended', '-WindowInput', '-TabBlurOnly')
& ./tools/with-desktop.ps1 -Program pwsh.exe -ArgumentList $argsForProbe
node reference/compare-numberfield-tab-after-blur.mjs extended $capture
```

Use `stock` for the stock driver and comparator or `baseline-extended` for replay of the pre-fix prepared capture. An old prepared capture fails the fixed comparison at `direct-disabled/forward/press`. The strict replay also checks that removing a held frame, replacing the external provider owner, or moving browser key-up into the held frame fails.

For WSLg use the same standalone fixture and the protocol-specific winit features from the preceding section. Run under `tools/with-linux.ps1 -Desktop` and compare the protocol receipt and software frames with the same sequence. The projected set covers both directions with the draft route left to the Win32 comparison.

```sh
python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$capture" \
  --archive "$archive" --tab-blur light
node reference/compare-numberfield-tab-after-blur.mjs extended "$capture"
```

The WSLg receipts use the same audited candidate archive and independently identify each executable. The probe requires Tab and Shift edges on the Wayland wire. On XWayland it verifies the X11 window and owning PID on the projected server, together with the native winit key edges. Both routes also replay the RAIL driver commands. The 210 ms software-frame sample matches the Win32 probe's settle time and occurs before key-up on the held frame. The 150 ms border transition was still running in the first, earlier samples. The projector used WSLg copy mode.

The prepared build matched Chromium's NumberField state and destination on Wayland and XWayland. Each theme and protocol checked 70 frames and found four differences, all from explicitly clearing the unrelated host sibling. The stock build differed at 24 of 70 frames per theme and protocol, including those same four host-clear frames. Replaying those stock captures against the prepared expectations fails at the held forward key after direct editor disable. All clients exited successfully. Native focus-item checks on these routes used the Slint item and native key logs. External provider ownership in this traversal matrix was sampled through UI Automation on Windows.

The earlier retained-sibling captures replay in `baseline-extended` mode and fail the current prepared comparator at `plain-tab/press`. A separate rerun of the older Wayland pointer suite stopped when the guarded driver found an obscured point in the projected window. The keyboard matrix above and the Windows reentrant regression completed.

| WSLg build | Wayland executable SHA-256 | XWayland executable SHA-256 |
| --- | --- | --- |
| Stock | `e220b302f203434569371a35ca87e326ab3edc54d2dc60cdd77e7a3dc0ec254b` | `8155b2299f62d5e1eb849a15ce01882d520dc612492707b0ff6426f46e8754ad` |
| Prepared | `77ccbbf4dedeb07e1e42491ddcaf32a832e75e56a94080637e5fc789605cdc41` | `f1fb75815b5546dfb95e1f555fc080a5f1eb4ac4a9efae06b6dc1e7e17e5d03b` |

#### Blank pointer input after NumberField editor blur

The pinned Chromium 141.0.7390.37 fixture starts with a keyboard-focused editor, transfers actual focus from a stepper back to that editor, disables and re-enables the field, and confirms that actual focus is on the document while the group still paints its outline and focused border. A direct-entry disable is the control without retained paint. Win32 captures both themes with `SendInput` and samples 26 frames per theme. The browser records trusted pointer and keyboard events. The native fixture records the actual Slint focus item, software pixels, draft, value and callbacks. An external UI Automation client independently checks the Window, Button and Edit focus owners.

In the retained case, hover preserves both paint features. The left-button press hides only the outline while the button is held. Release and Ctrl+Left preserve that state. Unmodified Left and Escape restore the outline with focus still on the document. A second click hides it again. Focusing the ordinary before sibling clears the retained paint, and Tab returns to the actual enabled editor. A final click on that editor hides its fresh keyboard outline. The direct-entry control stays unpainted until the actual keyboard re-entry. The initial stock build differs at six frames per theme, including the ordinary sibling acquisition without its explicit host reset. The earlier prepared build differs at the five blank input frames. The fixed prepared app matches all 26 frames in both themes, with and without the `numeric-window-input` host bindings.

The native patch observes mouse press and valid keyboard events in Slint 1.19.1 `i-slint-core/window.rs` when no item owns focus and no popup owns input. It updates the retained outline on the registered private observer. Accepted focus changes, the retained border and actual focus still follow their existing paths. Mouse motion and release alone do not change the outline.

The Win32 baseline used the audited archive at `c49eac0b4635f5ba9b2e1692dfbafd13620f4741`, SHA-256 `4e248d16f4961cacad24bc65c6deda7e466dd1ac18a3f5b51547dfba37eaf3e9`. The fixed archive revision is `c49382da1eaae802e85e28dc181d2e6eff5a7991`, SHA-256 `faf9b03a1cc765bf61234b40938d7c3fa8f37263bfebd8614cf5c9d108508d14`. Its prepared Win32 executable SHA-256 is `87e024e655d4cb9087239e28c3e731caf646a66181009bc11b63cbf051f1354a`.

Stage and build the standalone numbers fixture with `winit-repeat-probe` as in the preceding section. The following uses the pinned reference dependencies available to the current checkout. Add `-WindowInput` to compare the optional host bindings. Choose a fresh private capture directory for each run.

```powershell
$argsForProbe = @('-NoProfile', '-File', 'tools/check-numberfield-windows-focus.ps1',
    '-Executable', $exe, '-Output', $capture, '-Profile', 'extended', '-BlankPointerOnly')
& ./tools/with-desktop.ps1 -Program pwsh.exe -ArgumentList $argsForProbe
node reference/compare-numberfield-blank-pointer.mjs extended $capture
```

The strict comparator rejects the earlier prepared capture at `retained/press`. It also rejects a missing held frame, a retained outline on the pressed frame and a browser release that appears before the held sample. Use `baseline-extended` or `stock` to replay the corresponding baseline.

For the Linux window routes, build the standalone fixture for one display protocol at a time using `--no-default-features --features wayland,winit-repeat-probe` or `--no-default-features --features x11,winit-repeat-probe`. Use a fresh output directory, the same audited Cargo archive and the full `-BlankPointerOnly` Win32 capture from the procedure above. Run the XWayland capture through `tools/with-linux.ps1 -Desktop`. Run nested Weston through the ordinary `tools/with-linux.ps1` session. The nested driver starts its own Xvfb and Weston with Bubblewrap and sends input only within that private display. Fedora also needs Python Xlib, `xdotool` and `xauth`.

```sh
python3 -B tools/linux/check-numberfield-blank-xtest.py xwayland-xtest "$x11_exe" \
  "$capture/xwayland" --archive "$archive"
python3 -B tools/linux/check-numberfield-blank-xtest.py nested-weston "$wayland_exe" \
  "$capture/weston" --archive "$archive"
node reference/compare-numberfield-blank-pointer.mjs extended \
  "$capture/xwayland/light" "$capture/xwayland/dark" \
  "$capture/weston/light" "$capture/weston/dark" --browser "$win32_capture"
```

Each capture records the loaded executable and archive SHA-256, raw input commands, winit events and the trace position at each software sample. Replay requires all 18 frames in order and checks the pressed and held frames before the button release. It compares the field state against the actual archived Chromium frames for the same theme. XWayland replay verifies the XWayland server extension, XID owner and Windows RAIL key target. Nested Weston replay verifies the Wayland pointer and keyboard wire order and requires a configured toplevel presenting a shared-memory software buffer with a frame callback.

The earlier XWayland comparison used XTEST mouse input and Win32 RAIL keys. The test verified the prepared executable on `/mnt/wslg/.X11-unix/X0`, SHA-256 `8d4fb4a83169145d9b3e000183b2d231d0db78b9a1a6aa175e67b5563d59321d`. It checked the XID, owning PID and pointer target on that server. Native winit logs confirmed delivery. All 18 sampled frames per theme matched Chromium and both client processes exited successfully.

A second Wayland test ran executable SHA-256 `1a96784976a3316e5cc7bc3393b3bd3c0a2b012a8baacc3dbb4cb51d5b07c067` on a private Fedora Weston compositor with the X11 backend and Pixman. The native client received XTEST-originated events on the private Wayland socket. The raw wire contains left-button, Tab and Escape press and release edges. Both themes matched Chromium at all 18 frames and both clients exited successfully. The private compositor and the WSLg Wayland window are separate test environments.

Regression runs also passed the existing 84-frame-per-theme Win32 traversal comparison, the 36-checkpoint Win32 mouse/focus comparison and the 32 external UI Automation disabled-stepper comparisons. The packaged isolated and numeric fixtures, the reentrant outside-focus fixture and prepared composition passed locally.

#### Blank presses through the WSLg projection

The [stock host guide](numberfield-stock-outline.md) covers the current opt-in integration. The results below describe the historical baseline without those host signals.

**Extended matched all 72 frames. Stock differed on 16 of 72 frames.** These runs sent both mouse and keyboard input through the Windows projection (RAIL). Each client ran both routes in both themes on Fedora 44 WSLg Wayland and XWayland. They reused the [development archive and four binaries](numberfield-wslg-restore.md#reproduce-the-comparison) with winit and software rendering at scale 1.

The difference appeared only after the stepper transferred focus to the editor and disabling the editor left the field's focus styling visible. The host did not explicitly clear that styling. All eight runs agreed on the actual focus owner, draft and value of 3, and zero change callbacks.

| Checkpoint after blur | Chromium and extended | Stock |
| --- | --- | --- |
| Hover over the blank host | 2 px outline and focused border | Same |
| Press, hold and release | Outline hidden, focused border | 2 px outline and focused border |
| Escape | 2 px outline and focused border | Same |
| Move focus to Before | No outline, idle border | 2 px outline and focused border |
| Tab back to Amount | Editor focused with a 2 px outline | Same |

In a stock application, call `clear-retained-focus-paint()` when an unrelated control **accepts focus**. Clearing both the outline and the border on a blank press would lose the focused border too early. The extended runtime handles these events separately. Direct editor disable without a prior stepper transfer matched Chromium throughout.

For a repeat run, use the [driver and comparator](https://github.com/recelilious/chrovelleaf/tree/1816f8b93a0f8af88baa356a359cfbd91be9dae6) and the Win32 `-BlankPointerOnly` recording above. Set `mode` to `stock` or `extended`, `protocol` to `wayland` or `x11`, and `theme` to `light` or `dark`. Use a fresh private output directory under [the desktop lock](desktop-tests.md). Keep the display awake and the test window unobscured.

```sh
mkdir -p "$out"
strace -f -e trace=connect -s 160 -o "$out/socket.connect" \
  python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$out/capture" \
  --archive "$archive" --blank-pointer "$theme"
node reference/compare-numberfield-blank-pointer.mjs "$mode" "$out/capture" --browser "$win32_capture"
```

Check the reported archive and executable digests and the client PID's socket connection. The comparator checks the guarded screen point, native motion, ordered input and raw samples against the corresponding Chromium frames. Both the pressed and held observations precede release. The stock comparison expects the four differences above per run.

XWayland used an owned peer window during startup. Its projected client included margins, so the driver chose two blank points near the centre and checked native delivery within 4 px on each axis. Some setup attempts failed to acquire foreground or hit another window even when the projection appeared active. The guard stopped before a press. Those attempts are excluded. The stock runs requested an awake display for setup. Physical input, standalone compositors and macOS remain untested here.

The original NumberField focus acceptance still has these limits.

- Stock Slint 1.19.1 starts traversal from the window boundary when no live owner exists. The [opt-in window adapter](numberfield-stock-tab.md) and the prepared runtime remember a disabled editor's position. An unrelated host control that accepts and immediately clears focus still falls back to the boundary on both paths.
- Stock hosts that omit the [background input observer](numberfield-stock-outline.md) still retain the outline on a blank press after implicit blur. The prepared observer handles that input automatically.
- Custom host controls still need to clear retained paint on accepted focus. A stock Chrovelleaf button using `PressCore` now publishes acceptance before its host callback, as do the existing numeric siblings.
- The WSLg runs exercise pointer and Tab ordering, and the earlier Win32 run exercises window reactivation and held-stepper cancellation. The [WSLg held-key comparison](numberfield-wslg-hold.md) covers release and reactivation both with sibling focus and with a focused stepper, including the XWayland replay and the next fresh press. The [WSLg editor comparison](numberfield-wslg-restore.md) checks restoration with the pointer inside and outside the window, followed by keyboard navigation, hover and click. This comparison uses injected system input, and native macOS and physical device input remain untested.

## Known differences

- Pressed Slider and RangeSlider thumb edges account for all four interactive pixel differences. Chromium uses a CSS perspective transform with subpixel sampling. The native software renderer uses contracted geometry and produces a solid stroke at the probe point. The rest of each thumb's pressed color follows the captured reference.
- The native number formatter covers the locales and options listed in the contract. It uses Slint floats and supports at most six displayed fractional digits. The built-in range formatter uses a compact en dash for decimal ranges, uses a locale-specific approximate sign for coincident labels, and applies the locale's percent and currency affixes. Hosts can supply format and parse callbacks for other conventions and use the explicit value and name properties for form integration.
- The reference uses localized slider value text and NumberField live announcements. Slint uses a numeric slider value with optional localized description, and a native editor with separate step buttons. The [disabled stepper checks](#disabled-stepper-platform-accessibility) cover external UI Automation and AT-SPI focus, state and activation. The [Win32 foreground check](#win32-foreground-input-and-nvda) records NVDA focus and muted synthesis submissions. Audible speech and localized live announcements remain untested.
- Physical mouse and keyboard devices, system IME candidate positioning, native Linux, macOS, coarse-pointer behavior, forced colors and display presentation latency remain untested. The vertical slider is a native extension verified with window-directed events.
## Currency precision

The initial en-US probe for issue 482 used the exact binary value 1.125. The older archived consumer differed from S2 for 8 of 11 displayed currencies. Its sequential edit probe entered `7.125` and differed for 9 of 11 currencies after inspecting the draft, committed text and value callback. JPY already displayed `¥1` for a host assignment of 1.125. During sequential editing, S2 rejected the decimal key and committed 7125. A full clipboard paste of `-2.375` in the same field committed −2 immediately. [Issue and baseline](https://github.com/recelilious/chrovelleaf/issues/482)

Generate the Slint data from the browser selected by the repository's reference lock. The generator checks all three-letter uppercase codes in en-US, de-DE, fr-FR and ar-EG. It records standard digits, currency affixes and whether a positive range shares its affix. It checks the signed patterns against Chromium. Chromium 141.0.7390.37 pins ICU 74.2 at `1b2e3e8a421efae36141a7b932b41e315b089af8`. The packaged Unicode V3 notice is the data license from that revision. The generator and Playwright remain development tools. [Chromium dependency pin](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.37/DEPS) · [ECMA-402 digit options](https://tc39.es/ecma402/2025/#sec-setnfdigitoptions)

```powershell
node tools/generate-numeric-currency.mjs --check reference
node reference/numbers.mjs --currency-only
node reference/compare-number-currency.mjs <browser-currency.json> <native-output>
node reference/compare-number-currency.mjs <browser-currency.json> <real-window-output> --window
```

The comparator requires all 23 cases in order. It checks exact NumberField text, the independent model value and callback sequence, Slider text, and RangeSlider text for positive, negative, mixed-sign and nearby endpoints. It converts the browser's numeric expectation to the public Slint float precision before comparison. Each native run also exercises custom NumberField formatting and parsing, callback ordering, custom Slider formatting and the custom range formatter. The currency fixtures cover host writes and typed Enter and blur paths. The isolated clipboard checks cover immediate full replacement, partial replacement, invalid replacement and recommitting the formatted value.

Build `examples/numbers` as a separate consumer of the audited crate with `--features fixture`. The WSLg clients select one backend at a time with `--no-default-features --features wayland,fixture` or `x11,fixture`. Run `--currency-isolated <output>` for the private Slint test clipboard. Run `--currency-capture <output> --frameless` for the software window and use the desktop guard. The window fixture directs input to its own window. It omits clipboard access to preserve the desktop clipboard.

| Environment | Software window | Isolated clipboard fixture |
| --- | --- | --- |
| Win32 | 138 checkpoints, zero differences | 187 checkpoints, zero differences |
| Fedora 44 WSLg Wayland | 138 checkpoints, zero differences | 187 checkpoints, zero differences |
| Fedora 44 WSLg XWayland | 138 checkpoints, zero differences | 187 checkpoints, zero differences |

The source revision for the audited package and separately archived fixture is `8fcd883c55906e14b6282df0877152c8b4dabdba`. Two Chromium runs produced identical 187-checkpoint captures. The three platform receipts identify each executable, live software window and successful exit. The WSLg receipts also record the projected socket, Wayland compositor frame callback or mapped XWayland window. The ordinary Win32 numeric behavior and accessibility-action fixture passed. Desktop clipboard transport, physical input, native Linux outside WSLg and macOS remain untested.

### Currency accessibility value writes

The provider probe sent real Win32 UI Automation `ValuePattern.SetValue("7.125")` to all 11 currency editors from the original en-US baseline. It repeated the requests with each editor already focused and with its sibling focused. The native application used the audited crate and recorded Slint focus, text, model and callbacks separately from the provider properties. The headed Chromium reference recorded DOM focus and input text. All 22 native requests acquired or retained editor focus and kept the model at 1.125 with no callback before blur. For JPY, KRW, CLP and VND, the editor retained its original whole-unit text and committed 1 on blur. For the accepting currencies, the draft was `7.125` until blur formatted it and delivered one change. [Win32 reference observations](https://github.com/recelilious/chrovelleaf/issues/482)

The isolated fixture also checks both initial focus paths for the four rejecting currencies and for BHD. The decimal and percent cases below exercise the same two focus paths. Their checkpoints are recorded in `native-currency-accessibility.tsv` alongside the clipboard trace. WSLg runs that check through Slint's test accessibility action. The external AT-SPI value-write path remains untested.

## Wide integer display and commit

The original packaged NumberField differed from pinned Chromium in seven of 20 grouped and ungrouped samples. Its grouped `1073741952` became `1,073,742,-48`, and retyping `2147483904` could commit `2147483648`. Both inputs are exactly representable by the public Slint model. [Baseline and acceptance](https://github.com/recelilious/chrovelleaf/issues/489)

The 80-case comparison uses S2 1.8.2 in Chromium 141.0.7390.37 and the public `@chrovelleaf` imports in a separately archived native example. It covers both signs, binary32 integer spacing, the signed 32-bit boundary, grouping past one trillion, explicit step and bounds, fractional percent precision, currency, French separators and Arabic numerals. It reads the actual editor before editing, before commit and after Enter or blur. The fixture compares changes and the stored model separately. Its shared label checks read both Slider and RangeSlider output. The comparison allows the existing spacing around the range dash. Typing `16777217` is a separate model limit check. Chromium stores that integer. The native field starts and remains at `16777216` and emits no change.

The five largest binary32 magnitudes are retyped under both signs. The two largest are also exercised as percentages, including slider labels and a commit that advances one representable value. Replacing a selection with the exact binary32 overflow midpoint is rejected in native decimal and percent fields under both signs, with the existing text and model retained. Chromium can store the wider replacement. An input below that midpoint still rounds to the largest finite native value.

Use the existing archive audit and external consumer builder. The fixture takes the case list produced by the reference and writes one row per case. For a retained executable, launch the same arguments through `with-desktop.ps1` on Windows. Fedora builds select a single protocol at a time and run through `with-linux.ps1 -Desktop`. The native probe renders a software window and sends Slint events to that window. Physical input, external accessibility providers, native Linux outside WSLg and macOS remain untested for these cases.

```powershell
$output = 'E:/Dev/chrovelleaf/.project-local/numeric-wide-integers'
node reference/numeric-wide-integers.mjs capture $output
node tools/check-consumer-package.mjs --audit --save-archive "$output/archive"
node tools/check-consumer-package.mjs --fixture numbers --archive "$output/archive/chrovelleaf-0.1.0.crate" --features fixture --run -- --wide-integers "$output/cases.tsv" "$output/native-windows.tsv"
node reference/numeric-wide-integers.mjs compare $output "$output/native-windows.tsv"
```

## RangeSlider track and thumb selection

The issue 490 baseline used an external application built from the audited `036ac8a5` package. In Chromium 141.0.7390.37, a track press at 25 moved 50…50 to 25…50 and 100…100 to 25…100. The baseline native application left both ranges unchanged and emitted only the release callback. The other five baseline presses matched the browser. The new fixture rejects the old selection rule at the first press. [Baseline and source](https://github.com/recelilious/chrovelleaf/issues/490)

Run `node reference/numbers.mjs --range-track-only` to capture the 21 horizontal cases in locked S2, including RTL. Chromium sends mouse events to the measured track and checks that each press hits either the rail or the intended thumb. Endpoint rail presses are one logical pixel inside the hit area and snap to the end value. The fixture checks focus, the range and the ordered callbacks at press, after a drag where applicable, and at release. It includes positions whose step snap changes which thumb wins, offset thumb drags, and a captured release outside the track.

Build the external numeric example from the audited package with `--features fixture`. In the existing packaged numeric CI step, `--range-track-isolated` asserts all 26 cases without opening a desktop window. Pass an output directory to retain its trace. Use `--range-track-capture <output> --frameless` for a software window under the desktop guard. Compare either trace with the locked browser capture.

```sh
node reference/compare-range-track.mjs <browser-range-track.json> <native-range-track.tsv>
```

The comparison requires all 49 horizontal checkpoints in order and checks the additional 11 vertical checkpoints against the native extension contract. The three real windows and the three isolated runs each passed all 60 checkpoints with the audited library archive from `66307162a7ab42107231c3dce437cd16c8f3e9a3` and the separately archived fixture from `ae3d02b28d8a9691096e66ef0708309a09b35838`. The fixture revision leaves the window visible long enough to record the software frame. Win32 used an owned window, Wayland recorded a compositor frame callback, and XWayland recorded a mapped window on the projected server. Each used Slint 1.19.1 and software rendering. The native fixtures direct pointer events to their own windows. System pointer delivery, physical input, touch, native Linux outside WSLg and macOS remain outside this check.

## Numeric grouping modes

The #500 fixture mounted the three S2 1.8.2 controls under the S2 Provider in Chromium 141.0.7390.37, with the application locale set per case and en-US as the browser locale. It compared omitted grouping, explicit `auto`, `always`, `min2`, `true` and `false`, plus the native legacy boolean-off route. The range and scalar thumbs shared a step of 1/256 so their displayed percent magnitudes agreed after snapping. The 814 cases use both signs at displayed magnitudes 999, 1000, 9999 and 10000. They include Indian secondary groups, currency rounding and affix collapse, a POSIX profile, French spaces, Swiss apostrophes and Arabic numerals. NumberField traces include sequential input, Enter, blur and live host changes with both identical and changed committed text. Each checkpoint reads the editor text, stored value, callback sequence, focus, scalar label and range label separately.

After incorporating main at `04676402` with #499, the external fixture and an independently audited 183-member archive used revision `ed5aeb3d24f9424b126c8af6f7877ed4c50b5883`. The archive SHA-256 is `265d30dba142b060e81cedf448d69eecf545a799799d87091acace668ab34036`. All 1,072 checkpoints matched on each route. The native callback controls also passed for custom NumberField format and parse, Slider format, RangeSlider format, and default range composition with custom endpoints that match the effective built-in formatter. The consumer compiles an existing five-field Rust `NumericFormat` literal. It imports controls and the new enum through `@chrovelleaf`.

| Route | Display and input evidence |
| --- | --- |
| Windows 11 build 26200 | Win32 winit/software window at scale 1. The archived numeric regression suite also passed, including 60 RangeSlider track and thumb checkpoints. |
| Fedora 44 WSLg Wayland | Frameless winit/software window at scale 1 on `wayland-0`. The compositor acknowledged a configured toplevel's shared-memory frame. |
| Fedora 44 WSLg XWayland | Decorated winit/software window at scale 1 on the projected X display. The server advertised XWAYLAND and the window was viewable. |

All native routes use Slint 1.19.1 and Rust 1.96.0. The native keyboard sequence targets the fixture's Slint window. Pixel parity, physical keys, system IME, accessibility-provider delivery, native Linux outside WSLg and macOS remain untested for this change. The existing nonzero percent approximation difference described under [numeric locale profiles](#numeric-locale-profiles) still applies.

Set `NUMBERS_REFERENCE_DIR` to the reference installation when reusing dependencies from the main checkout. The following commands capture the browser and exercise an external Windows fixture. Use a fresh directory under the main checkout's ignored `.project-local` for each run.

```powershell
$output = "$env:CHROVELLEAF_PROJECT/.project-local/numeric-grouping"
$env:NUMBERS_REFERENCE_OUTPUT = $output
$env:SLINT_SCALE_FACTOR = '1'
node reference/numbers.mjs --grouping-only
node tools/check-consumer-package.mjs --audit --save-archive "$output/archive"
$archive = "$output/archive/chrovelleaf-0.1.0.crate"
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('tools/check-consumer-package.mjs',
    '--fixture', 'numbers', '--features', 'fixture', '--archive', $archive, '--run', '--',
    '--grouping-capture', "$output/grouping-cases.tsv", "$output/native")
node reference/compare-number-grouping.mjs "$output/browser-grouping.json" "$output/native/native-grouping-win32.tsv"
```

For WSLg, launch through `tools/with-linux.ps1 -Desktop` with Linux paths. The package checker accepts `--wslg --require-exit --wslg-logs <new-directory>` in place of `--run`, with the same arguments after `--` and `--frameless` for WSLg decorations. When building the archive consumer separately, run each executable with `tools/linux/smoke.py --require-exit --require-live-frame` and pass `--frameless` only on Wayland. Compare `native-grouping-wayland.tsv` and `native-grouping-x11.tsv` with the same browser JSON. The comparison requires the complete case and phase sequence and all typed fields on each side. `node --test reference/compare-number-grouping.test.mjs` exercises malformed traces and a complete synthetic pair. The recipe and test sources stay outside the Cargo package.

## NumberField accessibility value writes

For an editable NumberField, setting the accessible value focuses the editor and follows the same partial-text validation as editing. The draft retains the accepted text, including an incomplete minus. A rejected replacement leaves the previous draft intact. The application value and change callback wait for Enter or blur. Committing a retained formatted draft can change the model when the displayed precision rounded the initial value.

With en-US and an initial value of 1.125, a decimal write of `7.125` keeps 1.125 until blur, then emits 7.125. With default percentage precision, `7` commits 0.07 on blur. A replacement of `7.125` is rejected, retains `113%`, and commits 1.13 on blur. The same rules apply when the editor already has focus and when a sibling has focus. Preserve read-only and disabled behavior.

The upstream paths are `packages/react-aria/src/numberfield/useNumberField.ts` (change and blur), `packages/react-stately/src/numberfield/useNumberFieldState.ts` (draft and commit) and `packages/@internationalized/number/src/NumberParser.ts` (decimal separator at zero maximum fraction digits). The reference used S2 1.8.2, Chromium 141.0.7390.37, Windows UI Automation ValuePattern and the en-US locale. [Provider observations](https://github.com/recelilious/chrovelleaf/issues/496)

The external Windows application built from the audited archive at `095a08a3` matched Chromium for all 22 post-write drafts and all 18 ordinary-value blur transitions across both starting focus states. Four wide-value blur transitions depend on #489. The isolated fixture passed 44 provider checkpoints and the ordinary numeric fixture passed at both snapshot scales. Linux external AT-SPI and macOS provider writes remain untested. [Verification record](https://github.com/recelilious/chrovelleaf/pull/497)

On Windows the disabled and read-only editor both expose ValuePattern.IsReadOnly. Disabled rejects SetValue with ElementNotEnabledException. Read-only rejects it with InvalidOperationException. Neither takes focus or changes the model. Clearing an editable decimal, percent or currency field creates an empty draft, retains the previous model until blur, and then commits one absent value. Rewriting an unchanged decimal emits no callback; rewriting the rounded `113%` display of 1.125 commits 1.13 on blur. These expectations were observed with a sibling initially focused in the pinned Chromium reference.

The stock crate at `24779e91` combines the provider fix with #491. All 22 Windows external provider writes matched the pinned browser from initial focus through blur, including the four wide values. Eleven additional external cases matched the reference for clearing, rewriting, disabled and read-only fields. The old archive failed the disabled read-only assertion. All 80 large-number cases, the ordinary isolated numeric suite and the expanded provider suite passed. The provider trace contains 53 rows and separately asserts three absent-value commits. [Packaged verification](https://github.com/recelilious/chrovelleaf/pull/497)

Local CI runs the packaged numeric example with `--numeric-regressions numeric-evidence`. The isolated runner writes RangeSlider track checkpoints under `range-track/`, the NumberField provider, currency and callback traces under `number-field/`, and the locale trace under `numeric-locales/`. Pass an absolute output directory when running the example directly to retain the traces.

A separate Fedora AT-SPI process used EditableText.SetTextContents on each named field in the same stock archive. From both sibling and editor focus, all 22 draft and blur transitions matched the pinned reference on each WSLg protocol, including values beyond the signed 32-bit range. Each consumer was built with one winit protocol and software rendering. XWayland completed both paths. On projected Wayland, some launches lost the compositor connection while the accessibility client was discovering the application. Both paths completed in successful launches. The additional eleven empty, disabled, read-only and unchanged provider comparisons were measured on Windows only. macOS remains untested.

## Numeric locale profiles

Issue 495 compares NumberField, Slider and RangeSlider with S2 1.8.2 in Chromium 141.0.7390.37. The implementation uses the locked ICU locale resource tree and alias data. Chromium identifies the tags that its NumberFormat supports and supplies 418 distinct resolved locale IDs and 69 decimal numbering systems. Alias and regional resolution, grouping and currency data share the packaged resolver. The original expected values and the generated data are independent of the native fixture. [Data and license](distribution.md)

The browser fixture mounts all three S2 controls and records 768 checkpoints across 64 cases. It includes the original 16 locale tags, the ten incorrect-value holdouts, the extended numbering-system tags, a private-use suffix before or after a Unicode extension, and regional and language aliases. It checks host values, locale text, Enter, blur and callback order. The packaged numeric regression entry point also asserts the localized commits and emits a reusable trace under `numeric-locales/`.

A separate 1,851-case oracle uses direct browser Intl calls and the pinned Internationalized Number parser for the 428 canonical tags supported from the pinned resource inventory. It exercises all 69 supported `nu` values across eight locale and style combinations, and checks POSIX and unrelated Unicode keys. The external native application reads NumberField text, Slider text, RangeSlider text and edited model values and callbacks. It obtains every observed value through the public control API. In decimal, percent and currency, mathbold, Adlam and Brahmi input remains visible in a partial draft and reverts on commit with no model change or callback. The en-US ambient browser context pins the Uzbek USD and Punjabi AUD symbol choices.

```powershell
node tools/generate-numeric-locales.mjs --check reference
node reference/numbers.mjs --locale-only
node reference/numeric-locale-inventory.mjs capture <oracle-directory>
node tools/check-consumer-package.mjs --audit --save-archive <archive-directory>
node tools/check-consumer-package.mjs --fixture numbers --archive <archive> --features fixture --run -- --locale-isolated <native-output>
node reference/compare-number-locales.mjs <browser-locales.json> <native-output>/native-locales.tsv
node tools/check-consumer-package.mjs --fixture numbers --archive <archive> --features fixture --run -- --locale-inventory <oracle-directory>/cases.tsv <native.tsv>
node reference/numeric-locale-inventory.mjs compare <oracle-directory> <native.tsv>
```

Build the standalone numbers example against the audited archive and run `--locale-capture <native-output> --frameless` for a real software window. Use the desktop guard. Select one WSLg client using `--no-default-features --features wayland,fixture` or `--no-default-features --features x11,fixture`. The fixture directs Slint key events to its own window. Physical keys, platform IME, external accessibility writes for the expanded locales, native Linux outside WSLg and macOS remain untested.

Chromium 141 Intl applies percent scaling twice to some nonzero equal ranges. For example, it displays `~-3,800%` for `-0.375…-0.375` in en-US. Native keeps single-value scaling and displays `~-38%`. The browser comparison covers equal zero and unequal nonzero percent endpoints. Retaining an inferred alternate numeral system in the editor's display without an explicit `nu` override remains under issue 495. [Issue 495](https://github.com/recelilious/chrovelleaf/issues/495)

### External archive acceptance

All clients imported the public controls from crate revision `fd59920684fe3b307605c44733476e060a42e018` and used the separately archived example at the same revision. The audited crate is 963,355 bytes and contains 616,071 bytes of generated locale source. The generator check reproduced that source in the pinned en-US Chromium context. The receipts bind the executable recorded at each window endpoint to the input archive and fixture.

| Environment | Real software window | Isolated S2 comparison | Direct oracle |
| --- | --- | --- | --- |
| Win32 | 768 matched, owned HWND and clean exit | 768 matched | 1,851 matched |
| Fedora 44 WSLg Wayland | 768 matched, projected socket and compositor frame callback | 768 matched | 1,851 matched |
| Fedora 44 WSLg XWayland | 768 matched, mapped window on the projected X server | 768 matched | 1,851 matched |

On every real window, the original 64 displays, 12 editing tuples and the 12 failures reported in the first review matched the reference. Across all routes the nine supplementary-plane draft/commit cases and the Punjabi AUD sequential re-entry passed. The Win32 archive also passed the 187 currency comparisons, 80 wide-integer cases, 60 RangeSlider track checkpoints, 53 isolated provider checkpoints and the existing input/action fixture.

### Win32 foreground Unicode injection

An independent test sent the same Win32 `SendInput` sequence with `KEYEVENTF_UNICODE` to headed Chromium and a separate archived winit application at `fd599206`. UI Automation confirmed that the foreground control had the Edit role before injection. Seven basic multilingual plane cases matched. For mathbold, Adlam and Brahmi digits, Chromium kept the localized draft and the native editor kept only its decimal separator. Both restored the original `-1234.5` value and localized display with no change callback on commit.

A plain Slint 1.19.1 TextInput reproduced the same three missing-digit drafts under the same Win32 packet sequence. The headed Chromium run matched the Playwright capture in all ten cases. The table above covers events directed to the fixture’s Slint window. The Windows input-layer investigation and any remedy are tracked in #501. [Windows Unicode packet follow-up](https://github.com/recelilious/chrovelleaf/issues/501)

### Measured build and application costs

The initial expanded candidate `8ae73c1c` contained 616,210 bytes of generated locale source and its audited archive was 962,743 bytes. The previous 14-profile draft contained 90,374 bytes of locale source and its archive was 922,163 bytes. A two-job Win32 development build from each archive, using the same example tar and a warm dependency cache, took 20.2 s and 23.4 s respectively. These whole-build comparisons include the intervening base merges. A fresh generation check for the expanded candidate took 177 s locally.

An independent Windows release measurement compared main `e627e7c1` with `8ae73c1c`. The same external 48-field example grew from 12,045,312 to 15,933,440 executable bytes. It rendered into a synchronous 940 × 480 software snapshot. Three paired runs used eight warmups and 32 samples per scene per run. In the fixed en-US USD scene, P50 and P95 changed from 5.164 and 5.891 ms to 5.354 and 5.963 ms. The decimal scene changed from 4.643 and 5.219 ms to 4.690 and 6.413 ms. The USD scene cycling four locales changed from 5.310 and 6.323 ms to 5.546 and 6.225 ms. Local CI shared the host. These measurements cover model updates and snapshot creation. Compositor presentation and physical input latency require separate measurements. [Independent review](https://github.com/recelilious/chrovelleaf/pull/499)
