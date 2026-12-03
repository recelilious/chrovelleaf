# General Popover exit hit testing

Issue #182 extends the [composed Popover exit case](overlay-exit-lifecycle.md) to controls whose authors do not know about the enclosing Popover. The stock archive keeps its existing defaults, import path and explicit composed-content opt-in. A version-pinned runtime experiment may enable a live exit by default for Popover in a separately prepared consumer build. The experiment covers children in the same Slint item tree. A separate native window or a native menu has its own dispatch boundary.

## Browser contract

Chromium 141.0.7390.37 ran the pinned S2 1.8.2 and React Aria Components 1.22.1 fixture at 640 × 440, scale 1. The Popover contained a nested native HTML button and an independently scrollable region. The background contained a second scrollable drop target. The test delivered actual Chromium mouse, wheel, HTML drag and keyboard input through Playwright. The default and nonmodal Popover produced the same results.

| Step | Result |
| --- | --- |
| Open | A 64 px wheel moves the inner scroll position to 64 px. The background stays at 0. |
| 80 ms into exit | A 64 px wheel moves the background to 64 px and leaves the inner position at 64 px. The button click reaches the real underlying button. The HTML drag drops the original payload on the underlying scroll region. |
| Keyboard and accessibility during exit | The nested button can receive focus. Tab reaches the next Popover child. Chromium exposes the changed button name and the focusable state. |
| Reversal | The original child remains mounted. The inner scroll region immediately regains pointer hit testing. |

Run `node reference/overlays.mjs <output-directory> --general-exit-hit-testing-only`. For dismissal, the final focus return, explicit native reduced motion and Dialog, keep the earlier lifecycle checks. S2 disables pointer events during Popover exit, and React Aria keeps the children mounted through that exit. [Pinned S2 Popover](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [Pinned React Aria Popover](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Popover.tsx)

## Native boundary

Slint 1.19.1 walks front-to-back in `send_mouse_event_to_item`, then executes the item's input callback unless the filter has excluded it. `FocusScope.enabled` governs focus eligibility and still forwards mouse input to children. Disabled `TouchArea` also forwards to children. `Flickable.interactive` disables pointer panning and allows wheel when content overflows. Clipping excludes both paint and input. The winit hook receives a whole-window event and cannot resume stock dispatch at a deeper sibling. [Pinned Slint item dispatch](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/input.rs) · [Pinned FocusScope and TouchArea](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/items/input_items.rs) · [Pinned Flickable](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/items/flickable.rs) · [Pinned winit hook](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/lib.rs)

The optional runtime experiment must skip a closing Popover's focus boundary before any of its descendants receive pointer dispatch. This applies to press, move, release, wheel and drop negotiations. If the item path already owns a grab or a delayed press, issue its normal cancellation and prevent a replay into the closed subtree. Leave the keyboard focus path, accessibility tree, clipping, appearance and child identity intact. Resume pointer dispatch immediately on reversal and remove the subtree at the end of exit. Explicit reduced motion bypasses live exit. Dialog keeps its existing pointer behavior. Verify the uninterrupted stock Popover path separately.

## Prepare the pinned consumer variant

The local variant adds a default-false `FocusScope.pointer-pass-through` to the pinned compiler and runtime. The item dispatcher skips that scope and continues to the next sibling. Existing grabs and delayed presses are checked before dispatch or replay. The variant binds the new property to live nonmodal exit and enables live exit on `Popover` itself. Children use their regular imports and properties. Existing apps use `@chrovelleaf` and keep their own event loop. Slint's own Rust and compiler items are a version-specific pairing, so apply both patches together and keep the same 1.19.1 dependencies. The helper checks each upstream Cargo archive's SHA-256 and Git revision. It applies the overlay binding to a copy of the audited Chrovelleaf source archive. Stock consumers keep the ordinary package and build.

```powershell
# $evidence is an existing directory outside the source tree or under .project-local.
# $slintCache is the Cargo registry cache directory containing the two pinned .crate files.
node tools/check-consumer-package.mjs --audit --save-archive "$evidence/archive"
node tools/overlay-pointer-gate/prepare.mjs $slintCache "$evidence/archive/chrovelleaf-0.1.0.crate" "$evidence/variant"
New-Item -ItemType Directory "$evidence/variant/chrovelleaf/examples"
Copy-Item examples/consumer -Recurse "$evidence/variant/chrovelleaf/examples"
$manifest = "$evidence/variant/chrovelleaf/examples/consumer/Cargo.toml"
cargo --config "$evidence/variant/popover-pointer-gate.toml" build --offline --manifest-path $manifest --example overlays
```

Cargo updates the local lockfile for the two path replacements on the first build. For an existing application using a Chrovelleaf path dependency, point that dependency to the prepared `chrovelleaf` directory. The generated configuration also supplies a registry patch for an application using a matching version dependency. Apply the configuration from the application root where Cargo resolves its dependency graph. Keep any Slint license notices from the prepared archive and apply the project's documented Slint licensing choices when distributing the variant. [Distribution license information](distribution.md)

With the example executable, use `--verify-general-popover` on the prepared variant and `--verify-stock-popover` on the separately extracted stock archive. Both modes exercise real item dispatch through directed Slint window events, including an in-window Slint drag with a typed payload. The prepared variant also checks an active pointer grab and a pending press delayed by an overflowing Flickable. Platform-native data transfer between applications is a separate test. Run `--verify-modal-live-exit` and `--verify` for Dialog and overlay regressions. Keep the existing restore-focus callback or optional focus query when the application needs to preserve a new focus target outside the Popover at the end of exit.

For the system accessibility provider checks, run `check-uia.ps1 -Executable <overlays.exe>` under `tools/with-desktop.ps1` on Windows. This probe also sends a Windows desktop click and wheel tick at the underlying controls while the fading child still appears in UI Automation. Run `python3 -B tools/overlay-pointer-gate/check-atspi.py <wayland|x11> <overlays>` through the Fedora wrapper with the desktop mutex. Use a separate single-protocol build per WSLg path and `tools/linux/smoke.py --require-exit` for the projected directed test. The provider probes slow the animation only in their own native subprocess, to query and invoke the renamed child during exit and then verify its removal. The directed tests use the standard animation timing.

## Windows results

The audited archive consumer passed the stock default and prepared variant at 1× and 2× on Windows winit/software. Both passed the general overlay checks at 1×. The prepared variant passed the Dialog live fixture at both scales. The 1× Dialog had a first-run focus failure and passed an isolated retry with the same binary. UI Automation reported the exiting button enabled, focusable and on-screen, delivered its Invoke action and observed its subsequent removal. The provider's `HasKeyboardFocus` read false in that probe. The directed Slint test separately verified focus retention and Tab and Enter during exit. The desktop click and wheel passed through while the UIA child remained mounted. The wheel retry used a brief delay after moving the system cursor, allowing winit to update the cached pointer position used for wheel dispatch.
