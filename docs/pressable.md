# Internal Pressable

Import `Pressable` from `ui/internal/pressable.slint` when composing an action control. Bind it to the same bounds as the control and forward focus to it. Put the visible content and effects in sibling elements so their animation does not move the hit target. The action control supplies the accessible name and hides decorative label and icon nodes from the accessibility tree.

```slint
import { Pressable } from "../internal/pressable.slint";

// In the visual component:
forward-focus: input;

input := Pressable {
    width: 100%;
    height: 100%;
    enabled: root.enabled;
    pending: root.pending;
    accessible-name: root.accessible-label;
    activated => { root.activated(); }
}
```

| Member | Contract |
| --- | --- |
| `in property <bool> enabled` | Defaults to true. Disabling clears a held press and removes the focus stop. |
| `in property <bool> pending` | Defaults to false. Pending cancels a held press, blocks activation and suppresses hover. The focus stop is retained. |
| `in property <string> accessible-name` | Supplies the Slint `accessible-label` for the single button node. The caller resolves text fallback and names icon-only instances. |
| `out property <bool> pressed` | An armed keyboard press or an armed primary pointer inside the control. |
| `out property <bool> hovered` | An available, mouse-hovered control. After availability returns, hover resumes on pointer re-entry. |
| `out property <bool> focus-visible` | The control has focus and the focus indication is appropriate. Tab and Shift+Tab show it, primary pointer down hides it, and a subsequent unmodified key can show it again. Programmatic focus shows it. |
| `activated()` | One committed action. `pressed` is already false when the callback runs. |

Primary down inside arms the pointer and acquires focus. While held, leaving the control clears the visible press, and re-entering restores it. Releasing inside commits once. Releasing outside, losing focus or receiving a pointer cancellation disarms the input. Slint sends cancellation when the pointer exits the window. The Slint 1.19.1 `TouchArea` can drop its grab on secondary release. A primary release in the target still commits, but leaving the target after that grab has been lost cancels the press.

The focus scope handles Space and Return on their original, still-focused target. Only the initial keydown arms a press. A matching keyup commits once. A focus change disarms the key even if focus returns before release. Tab events use Slint's normal traversal. A native default accessibility action runs through the same availability check. If a press is already armed, the default action clears it before emitting its single activation.

The visual Button manages geometry, transitions, pending announcements and the progress indicator, which the pinned S2 Button reveals after 1000 ms. `Pressable` provides the immediate pending interaction gate. See [Button and shared press contract](button-contract.md).

## Pinned sources

- S2 1.8.2 uses React Aria Components Button and defines the delayed progress presentation in `packages/@react-spectrum/s2/src/Button.tsx`. [Locked S2 Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx)
- React Aria Components 1.22.1 keeps the pending button focusable and marks it aria-disabled in `packages/react-aria-components/src/Button.tsx`. React Aria 3.53.1 tracks primary-pointer identity, keyboard repeats and the original keyboard target in `packages/react-aria/src/interactions/usePress.ts`. Hover and focus modality are handled in that directory's `useHover.ts` and `useFocusVisible.ts`. [Locked RAC Button](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Button.tsx) · [Locked usePress](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/usePress.ts)
- Slint 1.19.1 implements `TouchArea` and `FocusScope` in `internal/core/items/input_items.rs`. Its winit backend maps the accessible button role and default action via AccessKit in `internal/backends/winit/accesskit.rs`.

## Reproduce on Windows

From the checkout root, with the project quota gate open and the browser prerequisites in [the reference guide](reference.md), run the following. The example and browser fixtures are development-only.

```powershell
npm --prefix reference ci --ignore-scripts
Push-Location reference
npm exec -- playwright install --only-shell chromium
npm run verify -- --press-trace
Pop-Location

$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
$env:SLINT_EMIT_DEBUG_INFO = '1'
cargo build --locked --manifest-path examples/consumer/Cargo.toml --example press_trace
$fixture = Join-Path $env:CARGO_TARGET_DIR 'debug/examples/press_trace.exe'
node tools/compare-press.mjs $fixture --headless
node tools/compare-press.mjs $fixture --winit
./tools/press-uia.ps1 -FixturePath $fixture
```

The React capture includes the full callback history and focus target in `reference/artifacts/press.json`. The comparer checks pressed, hovered and focus-visible plus the change in activation count at every shared step. Both native runs matched 30 steps, with the pending-release difference below. The native fixture also asserts focus traversal, a matching release key, cancellation on window deactivation, and availability toggling before the release. It checks that activation observers see the cleared press.

The browser run uses Windows 11 x64 build 26200 and the Playwright 1.56.1 Chromium headless shell 141.0.7390.37. It uses the default primary M fill button in light mode, an en-US locale, a fine hovering mouse, no reduced motion, Arial, and a 1120 × 780 CSS px viewport at DPR 2. Native uses Slint 1.19.1 and Rust 1.96.0. The trace runs on both the Slint testing backend and a 320 × 200 logical px Windows winit/software window at scale factor 1. Native input is dispatched to the fixture window. The browser cancellation uses an explicit `pointercancel` event, and its virtual activation uses DOM `click()`. The Windows accessibility check uses actual UI Automation through AccessKit. It confirms the button name and role, invokes the enabled button once and observes the unavailable state and blocked activation for pending and disabled.

When pending begins during a held Space, the pinned React Button hides its pressed state but its registered keyup listener still reports one press on release. The native control reports zero, as required by the immediate pending gate. Touch, pen, multi-pointer paths, physical keyboard and mouse input, visual Button parity, screen-reader announcements, macOS, and Linux Wayland/X11 were untested for Pressable.
