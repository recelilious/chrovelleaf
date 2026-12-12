# Host-composed SegmentedControlItem selection

## Contract

A downstream Slint application can import `SegmentedControlItem` from `@chrovelleaf` and place the instances directly in a named `radio-group`. The application supplies the group's orientation and owns the selection policy. Bind each item's `selected` to the same host key and update that key in `activated()` if the host accepts the action. The group reports the checked radio through its platform selection operation. A disabled radio can remain selected and queryable. It cannot activate. A cleared or missing host key returns an empty list.

Each enabled Space, pointer release inside or provider activation commits once. Activating an already selected part also reports once. The host may keep the existing selection after a commit. Assigning the bound key or changing the rows does not emit an activation. The items retain their existing focus and input behavior. A host composed from separate items owns any arrow navigation and roving Tab policy it needs. Updating the label of a mounted item preserves its native identity. A removed item's provider handle may become unavailable.

## Pinned source

Spectrum 2's `SegmentedControlItem` forwards an ID and optional disabled state to React Aria's ToggleButton. Its documented parent is `SegmentedControl`. The parent supplies single selection, the key, registration, accessibility roles, and the shared-element context used by the item's SelectionIndicator. The public item outside that scope fails to mount in the pinned browser. Chrovelleaf's stand-alone item is a native composition API. It follows the grouped radio semantics for the emitted accessibility node and keeps the host in control of selection and navigation.

Stock Slint 1.19.1 needs both checked and selected accessibility state for this composition. AccessKit's radio action and checked state can work while the parent's selection operation still returns an empty list. The repair should use the existing radio node and should leave the grouped path independently queryable.

[Spectrum 2 SegmentedControl and Item](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria SelectionIndicator](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/SelectionIndicator.tsx) · [Grouped geometry and isolated-mount evidence](segment-indicator-geometry.md#reference) · [Grouped provider contract](segment-parent-selection.md)

## Reproduction

Run `node reference/toggle-group-selection-parent.mjs <out> --isolated-segment` with the locked reference dependencies. Chromium 141's full CDP accessibility tree has no exposed isolated item. The browser reports that SharedElement requires SharedElementTransition. Run the same command with `--segment` and a separate output directory to exercise 20 stages in a real Spectrum group.

Audit each stock Cargo archive with `node tools/check-consumer-package.mjs --audit --archive <crate>`. Build `examples/actions` from an external workspace containing the archive's extract and the staged example. Use `--offline --locked --example toggle-group-selection-parent` with Slint 1.19.1. Build Windows winit and both Fedora feature variants. The example's `--standalone` flag adds the named host-composed group beside the independently selected built-in group. The host in the example updates a retained B and conditionally removes C. Replacing an entire repeater model can create different native items. [External fixture staging and guarded runners](toggle-group-selection-parent.md#reproduction)

Run `tools/check-toggle-group-selection-uia.ps1 -Fixture <binary> -OutputDirectory <out> -Standalone` through the Windows desktop guard. Run `/usr/bin/python3 -B tools/linux/toggle-group-selection-atspi.py <wayland|x11> <binary> <out> --standalone` through the guarded WSLg session. On Wayland retain the PID-scoped compositor socket trace and the toplevel's buffer attachments. The XWayland probe verifies a mapped window owned by the fixture PID.

Run `node tools/compare-standalone-segment-selection.mjs <uia.json or atspi.json>` on the candidate, and pass `--baseline` to require the originally empty parent results. The clients query the current and retained parent without using host state as the source of its returned members. Repeat the built-in group's independent replay with the native `-Segment` or `--segment` profile and `tools/compare-segment-parent-selection.mjs`.

## Results

The same two audited stock archives supplied the external clients on Windows, WSLg Wayland and WSLg XWayland. In all three baselines, the standalone parent returned zero members over the 14 checked stages. The candidate returned the actual member in all 14, including disabled C. Each candidate returned empty for all four phases covering removal or a cleared key. The strict comparator rejected all three baseline receipts.

Tab reached B while A stayed selected. Each Space press on B notified once, including a repeated press. Pointer activation of A notified once. A host that declined B received one activation and kept A selected. Host writes, model changes and disabled pointer and provider attempts stayed silent. The original parent and B remained queryable through the rename to **B revised**. In the same native windows, the built-in SegmentedControl returned B throughout and both toggle groups retained their controls.

| Surface | Provider results |
| --- | --- |
| Win32 UIA | `SelectionPattern.GetSelection` returns the selected element and the child's `SelectionContainer` identifies the parent. `Select` moves focus to B. Selecting disabled C raises `ElementNotEnabledException`. The held C element was unavailable while removed and readable again after reinsertion. |
| WSLg AT-SPI on Wayland and XWayland | `Selection.GetSelectedChild` returns the selected child proxy with the expected parent. Clicking held B keeps focus on A. Clicking disabled C returns true at the transport and emits no callback. The removed C proxy stays unavailable after reinsertion, and a current parent query returns restored C. |

The native runs used displayed winit/software windows, directed fixture input and actual provider actions. Physical input, audible screen-reader output, native Linux desktops outside WSLg and macOS were outside this run. [Archive and executable receipts](../research/actions-platforms.json)
