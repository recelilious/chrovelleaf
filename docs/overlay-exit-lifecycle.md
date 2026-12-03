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
| Reversal while fading | Same child and name remain mounted. Opacity is continuous and pointer input is enabled again. | Same as default Popover. | Same child, name, opacity and pointer access continue. |
| Reduced motion | The media query matched and the 200 ms opacity and translate transitions remained active in this Provider fixture. Focus returned after the child eventually unmounted. | Same as default Popover. | The media query matched and exit animation and mounting still persisted beyond two frame callbacks in this fixture. Focus returned after unmount. |

In the pinned browser screenshots the occluded half was RGB `(0, 170, 0)` in all cases. The exposed half measured `(47, 47, 255)` on both Popovers and `(84, 84, 236)` on Dialog. AX exposed a focusable `button` with its updated name during exit. The Enter activation above came from directed keyboard input. The browser AX tree and the operating system action provider are distinct checks.

The same Chromium version ran headful under the Windows desktop mutex with the UI Automation provider enabled. All three profiles exposed an enabled, on-screen, keyboard-focusable button and `InvokePattern` after logical close and after the label changed mid-exit. Invoking at each stage raised exactly one child action. The updated button disappeared from the UI Automation tree after unmount. This establishes accessibility activation during the Popover's pointer-through interval.

```powershell
node reference/overlays.mjs "$evidence/exit-lifecycle" --exit-lifecycle-only
& "$project/tools/with-desktop.ps1" -Program node -ArgumentList @(
    'reference/overlays.mjs', "$evidence/exit-uia", '--exit-lifecycle-uia-only'
)
```

## Native behavior to compare

The separately audited sampler in #157 retains paint captured at close and hides the subtree on logical close. Its current focus restoration, Tab exclusion, role removal and reduced-motion handling describe the native adapter. The Chromium trace establishes continued child paint, accessibility and keyboard behavior through exit, and a pointer difference between Popover and Dialog. The live implementation should follow each observed profile. An explicit host reduced-motion override may continue to request immediate transition, independently of how the pinned browser fixture handles CSS media preference.
