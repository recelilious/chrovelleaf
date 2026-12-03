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
