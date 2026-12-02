# Button and shared press contract

The first public action control is `Button`. Import it from `@chrovelleaf`. A host binds text, icon, size (ControlSize, default m), variant (primary, secondary, accent, negative, premium, genai), fill-style (fill, outline), static-color (none, white, black, auto), effective container-color, enabled (true), pending (false), accessible-label and theme overrides. A label supplies the accessible name by default. Icon-only use requires a host-supplied name. A committed activation emits `activated()`. Expose pressed, hovered and focus-visible for observation. Centralize input handling in a private component at `ui/internal/pressable.slint`. It accepts enabled, pending and the accessible name, implements a single focus stop and routes accessibility default action to activation. The visual component forwards focus to it. Keep visual state bindings independent of the source of the action.

| Sequence | Observable outcome |
| --- | --- |
| Primary down inside / up inside | Pressed on down. Release clears pressed, then activates exactly once. Pointer-acquired focus has no keyboard ring. |
| Down, move outside, up outside | Leaving ends the visual press. Release outside produces zero activations. |
| Down, move outside, re-enter, up inside | Re-entering with the same held pointer restores the press and release activates once. Ignore unrelated mouse buttons. |
| Tab / Shift+Tab | One focus stop. Focus-visible ring follows keyboard navigation. |
| Space or Enter | Initial down starts press. Repeated down adds no press. Up with the original target active commits once. |
| Focus loss, cancellation, disabled during press | Clear armed input. A later release cannot commit a canceled press. |
| Accessibility activate | One logical activation with equivalent enabled and pending checks. |
| Pending | Block activation immediately while keeping focus. Preserve label geometry. Reveal the indeterminate progress presentation after 1000 ms. Clear its timer on early completion. |

The reference at default fine density in Chromium uses a 32px M height, 14px bold label and a 150 ms transition with cubic-bezier(0.45,0,0.4,1). Match S/M/L/XL to 24/32/40/48 logical pixels before coarse density scaling. Measure wrap, icon spacing, baseline, gradients, static color, disabled and forced-color behavior against the locked component. The press transform depends on geometry as described in docs/research.md. Sample press and reversal mid-transition. Preserve the upstream reduced-motion observation and record the host preference. Root review requires a native execution trace, per-state comparison evidence and explicit gaps for unsupported behavior.

The local reference fixture records initial down, focus, activation order, drag-out, keyboard repeats and disabled-during-press. React Aria 3.53.1 and React Aria Components 1.22.1 both identify source commit 740c6c5c4a717ca8c82fc4d15d199f6166cd42dc. The keydown handler ignores repeats and the keyup handler checks the original target. The pointer handler tracks leaving and re-entering the pressed control. Pending remains a focusable aria-disabled state in RAC Button. [Press handling](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/usePress.ts) · [S2 Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx)
