# ToggleButtonGroup selection parent

## Contract

Single selection exposes a named radio-group parent and checked radio items. The group uses the host's orientation and enabled state. The selected radio remains queryable after a host write, a committed key or pointer activation, or a provider action. The host can clear the selection or explicitly select a disabled radio. Disabled actions are silent. Changing selection mode keeps the host's single key and multiple keys separate and preserves the active eligible item when focus is inside the group. If focus is outside, switching modes leaves it there.

The multiple-mode reference exposes a toolbar with pressed buttons. Slint 1.19.1 supports a generic named group and checkable buttons for this mode. The active parent contains the real children. An assistive client can identify a replacement role node through a fresh query after changing modes. The existing selection and activation callbacks and their order follow the public keyed API.

## Pinned source

Spectrum 2's `ToggleButtonGroup` forwards to React Aria Components. `useToggleButtonGroup` supplies `radiogroup` for single mode and the toolbar role otherwise, and marks single children as radios with `aria-checked`. The toolbar supplies the orientation. Multiple children keep `aria-pressed`. The Chromium reference reads the actual accessibility tree through the DevTools Accessibility domain.

Slint 1.19.1 requires a compile-time `accessible-role`. A conditional role binding and an assignment to a statically bound role both fail to compile. The stock winit adapter maps `radio-group` to AccessKit RadioGroup. AccessKit Windows exposes both RadioGroup and GroupBox as UIA Group, but only the former is a selection container. `SelectionPattern.GetSelection()` and each child's `SelectionItemPattern.SelectionContainer` establish this distinction directly.

[Spectrum 2 ToggleButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButtonGroup.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [React Aria toolbar](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/toolbar/useToolbar.ts)

AccessKit derives the radio's UIA `SelectionItem.IsSelected` from the checked state. Its parent enumerates only children marked as selected. The stock Slint adapter provides the second state through `accessible-item-selectable` and `accessible-item-selected`. An enabled item or a host-selected disabled item contributes to the query. The disabled state still prevents activation.

## Reproduction

Run `node reference/toggle-group-selection-parent.mjs <output-directory>` with the pinned dependencies. To reuse an existing installation, set `ACTIONS_REFERENCE_DIR`. The runner checks Chromium's standards mode and queries the complete CDP accessibility tree for all three groups across 17 stages. It uses trusted browser pointer input for the native provider action comparisons. The enabled browser group leaves its disabled prop unspecified so the pinned S2 context honors the individually disabled item.

Audit a stock archive and stage the actions example from its extract. Build `--offline --locked --example toggle-group-selection-parent` with Slint 1.19.1. Build the default winit variant on Windows and separate `wayland` and `x11` feature variants with `--no-default-features` on Fedora. [Stock consumer staging](action-group-tab-entry.md#reproduction)

Run `tools/check-toggle-group-selection-uia.ps1 -Fixture <binary> -OutputDirectory <new-directory>` through `tools/with-desktop.ps1`. On Fedora run `/usr/bin/python3 -B tools/linux/toggle-group-selection-atspi.py <wayland|x11> <binary> <new-directory>` through `tools/with-linux.ps1 -Desktop`. The AT-SPI fixture connects through a private accessibility bus. For window evidence capture `WAYLAND_DEBUG=client` and a PID-scoped connection trace on Wayland. The XWayland check verifies that the fixture PID owns the mapped window.

Run `node tools/compare-toggle-group-selection.mjs <browser.json> <uia.json or atspi.json>`. `--baseline` reproduces the absent parent selection interface and checks the known mode-focus loss. Use `--toggle-only` to replay the original #467 candidate archive, which predates the segment parent fix. The default comparison requires selected members in both single radio groups, their parent relations, orientations, enabled and checked state, callback order, and actual provider focus. The keyboard and pointer stages direct window events to the real displayed fixture. The provider then invokes a real radio action in the same process. The fixture verifies that keyboard focus also stays on the outside control when the mode changes with focus outside the group.

## Results

The stock baseline lacked a parent selection interface in single mode on all three native clients. On Windows the radios still had `SelectionItem`, with no `SelectionContainer`. The real focused radio also lost focus after a live mode change in all three baselines, and the next Space emitted no activation.

Win32, WSLg Wayland and WSLg XWayland passed all 17 candidate stages, including 14 single-mode parent queries per client. Selection changed from A to B after the keyboard commit and back to A after the pointer commit. The group returned disabled C after a silent host assignment and an empty list after the host cleared the key. UIA `SelectionItem.Select` on enabled B selected and focused B. AT-SPI `click` selected B while retaining the previous focus. The disabled UIA request raised `ElementNotEnabledException`. The disabled AT-SPI request returned success at the transport without delivering an application callback.

On each client the switch to multiple mode exposed the pressed buttons and the independently stored keys. B kept actual keyboard focus and committed on the next Space. Returning to single mode kept B selected and focused. Switching either way while **After** had focus kept it there. Both native toggle modes exposed horizontal and vertical orientation. The independent SegmentedControl and multiple-mode controls retained their existing selected states.

| Surface | Parent roles and limits |
| --- | --- |
| Chromium CDP | Single mode is `radiogroup` with checked radios. Multiple mode is `toolbar` with pressed buttons. |
| Stock Windows UIA | Both native parents are `ControlType.Group`. Single mode exposes `SelectionPattern` and matches child container and selected element identities. The provider reports `IsSelectionRequired` as false. |
| Stock WSLg AT-SPI | Both native parents are panels. The single panel exposes `org.a11y.atspi.Selection` and returns its selected child. |

Both original #467 archives returned an empty selection list for SegmentedControl with B checked and omitted its orientation. The later segment comparison records the repaired behavior. The multiple-mode Groupbox does not expose a toolbar role or a parent selection interface. These observations used provider queries in displayed winit/software windows. Native Linux desktops, macOS, physical input and spoken screen-reader output were outside this run. [Archive and provider receipts](../research/actions-platforms.json) · [Segment follow-up](segment-parent-selection.md)
