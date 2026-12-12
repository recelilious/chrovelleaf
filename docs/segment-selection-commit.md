# SegmentedControl selection commits

## Contract

`selection-changed(key)` reports one committed activation of an enabled segment, even when that key is already selected. Space, Enter and a primary pointer release inside the segment follow this rule. The press arms the action. The release emits the callback. Repeating the same down event while the press is armed emits no additional commit. Disabled targets and a release outside emit no selection callback.

The first nonempty model with an empty selected key registers its first key and reports it once. An explicit initial key suppresses the registration notification. A programmatic selected-key write, Tab and arrow focus movement emit no selection notification. The selected marker remains tied to the current selected key. The group keeps an already selected key without rewriting it for a repeated commit.

On a different key, the native control assigns the proposal to `selected-key` before calling the host. A native host can reject it by restoring its authoritative key in the callback. Each enabled commit still delivers the proposed key once, and the group retains the focus of the activated item. A host that presents a read-only selection can restore its authoritative value without forwarding the proposal. The browser reference with a controlled key and an omitted handler retains the authoritative value without exposing a callback. Programmatic host updates in both fixtures are silent.

ActionButtonGroup emits its existing activation event. ToggleButtonGroup emits its existing selection changes and activations. In particular, when disallow-empty-selection keeps the last selected toggle, the action still activates without sending a selection change. The SegmentedControl rule does not alter its standalone SegmentedControlItem.

## Pinned source

Spectrum 2 SegmentedControl uses React Aria Components' ToggleButtonGroup with single selection and disallow-empty-selection. DefaultSelectionTracker registers the first key only when there is no initial key. The component forwards the first member of each selection proposal. React Aria's toggle press calls React Stately's toggleKey. The single-selection path allocates a fresh one-key Set for a retained selection, and useControlledState compares the Set by identity before calling onChange.

[S2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [React Stately toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-stately/src/toggle/useToggleGroupState.ts) · [React Stately controlled state](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-stately/src/utils/useControlledState.ts)
