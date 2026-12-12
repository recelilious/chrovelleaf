# SegmentedControl parent selection

## Contract

The named horizontal radio group returns its checked child through the stock accessibility provider. A selected disabled segment remains readable. A disabled segment cannot commit an action. A host key with no corresponding row returns an empty member list. Adding that row back makes the key readable again. Selection writes and model changes emit no user commits. The group keeps the existing marker, keyboard focus, arrow movement and repeated-commit behavior.

A provider client can hold the parent and radio while a host updates selection. Replacing a row with the same key and position keeps the existing radio identity and updates its name. Removal and reinsertion are observed by querying the current members. A removed node need not survive that operation.

## Pinned source

Spectrum 2 implements SegmentedControl with a horizontal React Aria ToggleButtonGroup, single selection and disallow-empty-selection. It forwards controlled keys and registers the first item if it has no initial key. The browser exposes the selected radio as checked in the CDP accessibility tree. Setting a controlled key to the empty string or to a missing row leaves the group with no checked member. The locked comparison observes disabled selection, model replacement, first registration and repeated commits.

AccessKit uses the checked state for each radio's UIA `SelectionItem.IsSelected`. Parent queries enumerate AccessKit selected items. Slint 1.19.1 supplies the latter through `accessible-item-selectable` and `accessible-item-selected`. Stock Windows exposes the parent as UIA Group and the WSLg adapter exposes it as an AT-SPI Panel. Slint's public `accessible-orientation` supplies their orientation.

[Spectrum 2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [Toggle group provider comparison](toggle-group-selection-parent.md)
