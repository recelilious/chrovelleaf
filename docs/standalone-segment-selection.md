# Host-composed SegmentedControlItem selection

## Contract

A downstream Slint application can import `SegmentedControlItem` from `@chrovelleaf` and place the instances directly in a named `radio-group`. The application supplies the group's orientation and owns the selection policy. Bind each item's `selected` to the same host key and update that key in `activated()` if the host accepts the action. The group reports the checked radio through its platform selection operation. A disabled radio can remain selected and queryable. It cannot activate. A cleared or missing host key returns an empty list.

Each enabled Space, pointer release inside or provider activation commits once. Activating an already selected part also reports once. The host may keep the existing selection after a commit. Assigning the bound key or changing the rows does not emit an activation. The items retain their existing focus and input behavior. A host composed from separate items owns any arrow navigation and roving Tab policy it needs. A geometry-neutral same-position label replacement keeps the existing native item identity. A removed item's provider handle may become unavailable.

## Pinned source

Spectrum 2's `SegmentedControlItem` forwards an ID and optional disabled state to React Aria's ToggleButton. Its documented parent is `SegmentedControl`. The parent supplies single selection, the key, registration, accessibility roles, and the shared-element context used by the item's SelectionIndicator. The public item outside that scope fails to mount in the pinned browser. Chrovelleaf's stand-alone item is a native composition API. It follows the grouped radio semantics for the emitted accessibility node and keeps the host in control of selection and navigation.

Stock Slint 1.19.1 needs both checked and selected accessibility state for this composition. AccessKit's radio action and checked state can work while the parent's selection operation still returns an empty list. The repair should use the existing radio node and should leave the grouped path independently queryable.

[Spectrum 2 SegmentedControl and Item](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria SelectionIndicator](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/SelectionIndicator.tsx) · [Grouped geometry and isolated-mount evidence](segment-indicator-geometry.md#reference) · [Grouped provider contract](segment-parent-selection.md)
