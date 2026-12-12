# ToggleButtonGroup selection parent

## Contract

Single selection exposes a named radio-group parent and checked radio items. The group uses the host's orientation and enabled state. The selected radio remains queryable after a host write, a committed key or pointer activation, or a provider action. The host can clear the selection or explicitly select a disabled radio. Disabled actions are silent. Changing selection mode keeps the host's single key and multiple keys separate and preserves the active eligible item when focus is inside the group. If focus is outside, switching modes leaves it there.

The multiple-mode reference exposes a toolbar with pressed buttons. Slint 1.19.1 supports a generic named group and checkable buttons for this mode. The active parent contains the real children. An assistive client can identify a replacement role node through a fresh query after changing modes. The existing selection and activation callbacks and their order follow the public keyed API.

## Pinned source

Spectrum 2's `ToggleButtonGroup` forwards to React Aria Components. `useToggleButtonGroup` supplies `radiogroup` for single mode and the toolbar role otherwise, and marks single children as radios with `aria-checked`. The toolbar supplies the orientation. Multiple children keep `aria-pressed`. The Chromium reference reads the actual accessibility tree through the DevTools Accessibility domain.

Slint 1.19.1 requires a compile-time `accessible-role`. A conditional role binding and an assignment to a statically bound role both fail to compile. The stock winit adapter maps `radio-group` to AccessKit RadioGroup. AccessKit Windows exposes both RadioGroup and GroupBox as UIA Group, but only the former is a selection container. `SelectionPattern.GetSelection()` and each child's `SelectionItemPattern.SelectionContainer` establish this distinction directly.

[Spectrum 2 ToggleButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButtonGroup.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [React Aria toolbar](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/toolbar/useToolbar.ts)
