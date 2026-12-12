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

The 20-stage Chromium CDP fixture had a checked radio in 17 stages. The other three stages had a removed selected row, a cleared key and a disabled provider attempt after the clear. The candidate Win32 parent returned the checked member in all 17 stages while the baseline returned empty each time. Fresh and held parent queries agreed. Retaining B through host writes, replacement with the same key and the RTL change preserved its provider identity. The replacement updated the held element's label to **B revised**. Windows exposed the restored C again after it had become unavailable during removal.

The native selected row remained queryable when individually disabled or when the whole group was disabled. Running Space twice on B emitted two separate single callbacks, and host writes and model changes stayed silent. Arrow movement, including the RTL reversal, moved focus without changing selection. Windows reported a horizontal UIA Group with Selection. Each radio's SelectionContainer identified that same parent.
