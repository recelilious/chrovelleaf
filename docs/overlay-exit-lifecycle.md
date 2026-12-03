# Overlay exit lifecycle reference

This development contract records the pinned S2 1.8.2 and React Aria Components 1.22.1 behavior for a Popover, a nonmodal Popover and a Dialog. S2 Popover disables pointer events in its `isExiting` style. React Aria retains the popover through `isExiting`. Its overlay disables focus containment during exit. S2 Dialog delegates its animation to Modal and has independent pointer behavior. [S2 Popover source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Popover.tsx) · [S2 Modal source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Modal.tsx) · [React Aria Popover source](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Popover.tsx)

## Chromium behavior

On 2026-12-03, pinned Chromium 141.0.7390.37 used a 640 × 440 viewport at scale 1. Each profile opened from a focused trigger into a focused child. A synchronous controlled close captured logical state, then the test held CSS transitions at 0 ms and at an intermediate timestamp. Playwright dispatched mouse and keyboard input. CDP Accessibility supplied the browser AX role, name and state. A separate unpaused run used the operating system's reduced-motion media preference emulation.

| Observation | Default Popover | Nonmodal Popover | Modal Dialog |
| --- | --- | --- | --- |
| At logical close | Retains the focused child and dialog role. Origin and background reappear in AX. | Retains the focused child. Origin and background were already exposed. This fixture has no enclosing dialog role. | Retains the focused child and dialog role. Origin and background reappear in AX. |
| Pointer at close and mid-exit | Hit testing and click reach the button under the surface. | Same as default Popover. | Hit testing and click activate the child at its current position. |
| Keyboard at close and mid-exit | Tab from the first child reaches its sibling. Direct focus reaches the first child. Enter activates it. | Same as default Popover. | Same child-to-child behavior. |
| Live mutation and partial occlusion | At 80 ms, AX exposes the updated button name. The visible paint changes from red to blue at opacity 0.817 while a top-layer rectangle covers the other half. | Same as default Popover. | At 40 ms, AX exposes the updated name and the visible half changes to blue. Effective opacity across ancestors is about 0.597. |
| Unmount | Child disappears from the DOM and AX. Focus is briefly on BODY and returns to the origin by two frame callbacks. The underlying button receives click. | Same as default Popover. | Same as default Popover. |
| Focus moved outside | The external button that received programmatic focus during exit keeps focus after unmount. | Same as default Popover. | Same as default Popover. |
| Escape during fade | With child focus, a new Escape press is consumed without another close notification. An auto-repeated press reaches the application. With external focus, both presses reach the application and external focus remains after unmount. | Same as default Popover. | Same as default Popover. |
| Reversal while fading | Same child and name remain mounted. Opacity is continuous and pointer input is enabled again. | Same as default Popover. | Same child, name, opacity and pointer access continue. |
| Reduced motion | The media query matched and the 200 ms opacity and translate transitions remained active in this Provider fixture. Focus returned after the child eventually unmounted. | Same as default Popover. | The media query matched and exit animation and mounting still persisted beyond two frame callbacks in this fixture. Focus returned after unmount. |

In the pinned browser screenshots the occluded half was RGB `(0, 170, 0)` in all cases. The exposed half measured `(47, 47, 255)` on both Popovers and `(84, 84, 236)` on Dialog. AX exposed a focusable `button` with its updated name during exit. The Enter activation above came from directed keyboard input. The browser AX tree and the operating system action provider are distinct checks.

The same Chromium version ran headful under the Windows desktop mutex with the UI Automation provider enabled. All three profiles exposed an enabled, on-screen, keyboard-focusable button and `InvokePattern` after logical close and after the label changed mid-exit. Invoking at each stage raised exactly one child action. The updated button disappeared from the UI Automation tree after unmount. This establishes accessibility activation during the Popover's pointer-through interval.

The Escape probe closes each profile with a real key press and holds the exit at 18 ms before sending a fresh press and then a repeated keydown. React Aria leaves the keyboard listener attached while the tree exits. Its `useOverlay` Escape handler stops propagation while `onHide` only closes the topmost open overlay. `useKeyboard` forwards auto-repeat by default and ignores an event whose target is outside its element. [Pinned overlay keyboard handler](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/overlays/useOverlay.ts) · [Pinned keyboard event filtering](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/useKeyboard.ts)

```powershell
node reference/overlays.mjs "$evidence/exit-lifecycle" --exit-lifecycle-only
& "$project/tools/with-desktop.ps1" -Program node -ArgumentList @(
    'reference/overlays.mjs', "$evidence/exit-uia", '--exit-lifecycle-uia-only'
)
```

## Native behavior to compare

The separately audited sampler in #157 retains paint captured at close and hides the subtree on logical close. Its current focus restoration, Tab exclusion, role removal and reduced-motion handling describe the native adapter. The Chromium trace establishes continued child paint, accessibility and keyboard behavior through exit, and a pointer difference between Popover and Dialog. The live implementation should follow each observed profile. An explicit host reduced-motion override may continue to request immediate transition, independently of how the pinned browser fixture handles CSS media preference.

The native Dialog keeps its child tree during the fade and releases Tab containment on dismissal. An enabled Escape shortcut still consumes a fresh press from the exiting scope without another close request. Auto-repeat and presses from outside the scope reach the application. Children keep receiving pointer and keyboard input while the surface is visible, and the origin is restored when the fade completes if focus stayed in the Dialog. Reversal preserves the focused child. The Windows winit/software debug fixture at 1× and 2× checks a changed marker and accessible child name, keyboard and pointer activation, Tab, scoped Escape, reversal, focus restoration and explicit reduced motion.

Under the existing `overlay-exit-paint` Cargo feature the host can register the pinned Slint focus query. It works independently of the paint sampler. The guard skips a return-focus callback when a focused item remains visible after the Dialog content hides. With stock Slint alone the host's existing `restore-focus` callback can check its own focus state before moving focus.

```rust
ui.global::<OverlayExitCapture>()
    .on_has_visible_focus(chrovelleaf::overlays::exit_focus_guard(ui.as_weak()));
```

```powershell
cargo build --locked --manifest-path examples/consumer/Cargo.toml --features overlay-exit-paint --example overlays
& "$project/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--verify-modal-live-exit')
```

## Composed native Popover

The opt-in live Popover uses the hosted controls' pointer flags to reproduce CSS pointer pass-through for fitting content. The Windows winit/software fixture at 1× and 2× used no Rust capture or focus adapter. Directed Slint pointer events clicked the underlying button and sent wheel input to its host, while Tab and Enter reached the live children. Slint's accessible default action activated the renamed child. The half-occluded marker updated during the fade, and reversing kept child focus and restored pointer activation. The fixture also covers interruption of a held pointer press, explicit reduced motion and the existing optional focus query.

```powershell
cargo build --locked --manifest-path examples/consumer/Cargo.toml --example overlays
& "$project/tools/with-desktop.ps1" -Program $exe -ArgumentList @('--verify-popover-live-exit')
```

The clean `e7dd522` crate contained 161 entries. Its archive consumer passed this fixture on Windows winit/software at 1× and 2×, both with stock Slint and with the optional focus query. The same archive consumer passed the Dialog live fixture on both scales and the overlay and retained-paint regressions at 1×. On Fedora 44 under WSLg at 1×, the source consumer passed the Popover, Dialog, overlay and retained-paint fixtures on Wayland and XWayland. The first focused Wayland runs logged additional keyboard input in the Popover and keyboard focus loss in the Dialog. Both passed an isolated retry with the same binaries. This matrix verifies the Slint accessible default action. Native operating-system accessibility providers were outside these runs.

Stock Slint 1.19.1 still lacks a generic pointer-through group. A disabled `TouchArea` forwards pointer events to its descendants, and `FocusScope` forwards pointer events regardless of its focus handling. `Clip` and `Flickable` couple their pointer bounds to visual clipping. `Flickable` still accepts wheel input when `interactive` is false if its contents overflow. Slint's `Intercept` result can skip children inside its item dispatcher, but the public winit window event filter receives the window event before item hit testing and exposes no subtree filter. The default Popover adapter uses its existing paint-only behavior for arbitrary content. Internally scrollable content is outside the live wheel-pass-through proof. A native input-dispatch extension would need to skip the exiting subtree for pointer hit testing before routing proceeds to siblings while leaving paint and focus traversal active. [Stock input items](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/items/input_items.rs) · [Item dispatch](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/input.rs) · [Winit event filter](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/lib.rs)
