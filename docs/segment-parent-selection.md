# SegmentedControl parent selection

## Contract

The named horizontal radio group returns its checked child through the stock accessibility provider. A selected disabled segment remains readable. A disabled segment cannot commit an action. A host key with no corresponding row returns an empty member list. Adding that row back makes the key readable again. Selection writes and model changes emit no user commits. The group keeps the existing marker, keyboard focus, arrow movement and repeated-commit behavior.

A provider client can hold the parent and radio while a host updates selection. Replacing a row with the same key and position keeps the existing radio identity and updates its name. Removal and reinsertion are observed by querying the current members. A removed node need not survive that operation.

## Pinned source

Spectrum 2 implements SegmentedControl with a horizontal React Aria ToggleButtonGroup, single selection and disallow-empty-selection. It forwards controlled keys and registers the first item if it has no initial key. The browser exposes the selected radio as checked in the CDP accessibility tree. Setting a controlled key to the empty string or to a missing row leaves the group with no checked member. The existing pinned commit comparison covers first registration and repeat notifications. [Segment commit contract](segment-selection-commit.md)

AccessKit uses the checked state for each radio's UIA `SelectionItem.IsSelected`. Parent queries enumerate AccessKit selected items. Slint 1.19.1 supplies the latter through `accessible-item-selectable` and `accessible-item-selected`. Stock Windows exposes the parent as UIA Group and the WSLg adapter exposes it as an AT-SPI Panel. Slint's public `accessible-orientation` supplies their orientation.

[Spectrum 2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [Toggle group provider comparison](toggle-group-selection-parent.md)

## Reproduction

Run `node reference/toggle-group-selection-parent.mjs <output-directory> --segment` with the pinned dependencies. This profile reads the actual Chromium CDP accessibility tree. It compares checked members, held backend DOM identity, disabled rows, removal and reinsertion, a same-key rename, and programmatic versus user changes. The browser sends a trusted pointer press for each corresponding native provider action.

Audit and extract each stock crate, then stage and build the existing `toggle-group-selection-parent` example outside the checkout. [Stock consumer staging and backend commands](toggle-group-selection-parent.md#reproduction)

Pass `-Segment` to `tools/check-toggle-group-selection-uia.ps1` under the Windows desktop guard. Pass `--segment` to `tools/linux/toggle-group-selection-atspi.py` under the guarded Fedora session. Both clients retain the original radio B and parent handles, query the current group at each step, and invoke the held B through the provider. The XWayland check binds the window to the provider process ID. On Wayland capture `WAYLAND_DEBUG=client` and the fixture's scoped socket trace.

Run `node tools/compare-segment-parent-selection.mjs <browser.json> <uia.json or atspi.json>`. The default check rejects an empty or wrong member list whenever the browser has a checked child. Pass `--baseline` to replay the pre-fix contract, including its stable but empty selection parent. The positive-control ToggleButtonGroup is queried in the same window.

## Results

The stock Windows and both WSLg clients were built separately from the same two audited archives and compared with 20 Chromium CDP stages. Each baseline returned zero members in the 17 checked stages. Each candidate returned the corresponding member in all 17 stages and an empty list in the three genuine empty stages. Those were a removed selected row, a cleared key and a disabled provider attempt after the clear. The strict comparison rejected all three baseline reports. The single ToggleButtonGroup returned A throughout, and the multiple-mode group preserved its two pressed buttons.

Fresh and held parent queries agreed. Retaining B through host writes, replacement with the same key and the RTL change preserved its provider identity. The replacement updated the held element's label to **B revised**. A selected radio remained queryable when individually disabled or when the whole group was disabled. Space fired once on each of two presses on B. Host writes and model changes stayed silent. Arrow movement, including the RTL reversal, moved focus without changing selection. All providers exposed a horizontal group.

| Surface | Provider results |
| --- | --- |
| Windows UIA | `SelectionPattern.GetSelection` returns the child element and the child's `SelectionContainer` matches the parent. `IsSelectionRequired` is false. Selecting held B moves focus to B. A disabled request raises `ElementNotEnabledException`. The held C element was readable again after reinsertion. |
| WSLg Wayland and XWayland AT-SPI | `Selection.GetSelectedChild` returns the child proxy with the expected parent and selected and checked states. Clicking held B leaves focus on A. A disabled request returns true at the transport without emitting a callback. A held proxy for removed C remains unavailable after reinsertion, while a fresh parent query returns the newly available C. |

The Wayland run recorded an actual compositor connection and attached shared-memory buffers to the fixture toplevel. The XWayland run verified the mapped window by its owning PID and recorded the X0 socket connection. The separate Win32 regressions passed 1,368 focus stages, 90 segmented commit offers, 16 other-group commit checks and 208 marker geometry and motion stages. The provider runs used displayed winit/software windows and directed fixture input. Physical input, spoken screen-reader output, native Linux desktops outside WSLg and macOS were outside this run. [Archive and executable receipts](../research/actions-platforms.json)
