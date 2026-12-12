# Tab entry in action groups

## Focus contract

An enabled ordinary ActionButtonGroup, ToggleButtonGroup or SegmentedControl contributes one stop during a Tab pass. When no eligible child focus is remembered, Tab from the preceding control enters at the first eligible child in model order. Shift+Tab from the following control enters at the last eligible child. RTL changes horizontal arrow meaning and visual placement. It leaves that entry order unchanged. Vertical ActionButtonGroup and ToggleButtonGroup use the same endpoint rule and Up or Down within the group. The pinned SegmentedControl is horizontal.

Item selection and focus are independent. An enabled preselected middle item leaves the first or last model endpoint as the initial keyboard entry. Toggle single and multiple selection follow the same focus rule. An individual disabled item is skipped. An empty group or a disabled group is skipped entirely. A pending ActionButton remains eligible for focus and arrow navigation while Space produces no host activation. A single eligible child receives focus from either direction.

Once a child is focused, its ordinary keyboard handler receives the very next key. Arrow motion changes focus without emitting an action or changing selection. Tab and Shift+Tab exit to the adjacent controls. Reentry restores an eligible remembered child from either direction. Pointer input continues to focus the actual child. Preserve keyed focus restoration when the model changes while the group is focused. If a remembered child is no longer eligible when focus returns from outside, use that entry direction's eligible endpoint.

## Source

The pinned S2 ActionButtonGroup invokes React Aria's toolbar. ToggleButtonGroup uses React Aria Components' ToggleButtonGroup, whose useToggleButtonGroup applies that same toolbar handler. SegmentedControl renders the latter with single selection and horizontal orientation. React Aria lets browser order determine initial entry. On toolbar exit it records the current child and temporarily focuses the appropriate endpoint so the browser's Tab traversal can leave the group. The next entry restores the recorded child when it remains present and can receive focus.

[S2 ActionButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionButtonGroup.tsx) · [S2 ToggleButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButtonGroup.tsx) · [S2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toolbar](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/toolbar/useToolbar.ts) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts)

The Chromium fixture leaves inapplicable disabled props unspecified. In this pinned S2 version an explicitly false group disabled input can take precedence over an individual ToggleButton input. The comparison uses the ordinary API without explicitly overriding the group state in eligible-item cases.
