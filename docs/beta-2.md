# Beta 2 integration contract

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/712) · [Public Beta 1](beta-1.md)

The development target is `0.1.0-beta.2` with stock Slint 1.19.1, winit and Windows 11 x64. Keep the build-only import and all existing low-level host APIs. Changes are additive. The public website and downloads remain on Beta 1 until a separate publication decision.

## Required before the integration pass

1. **Package identity** (#713). Carry the same unique version through Cargo, the stock archive, the embedded crate and the extended bundle. A first-time user following the packaged README and installation instructions must build against the unpacked library without fetching a previous preview. Check the actual archive and reject negative cases. Avoid a circular dependency on the archive's own digest.
2. **Stock modal actions** (#714). Use the [overlay contract](overlays-contract.md), [provider observations](modal-provider-isolation.md) and [ActionBar behavior](modal-collection-action.md). A recommended reusable binding must guard background controls and a covered outer modal, reject retained actions and keyboard activation, and leave a sibling window independent. Restore eligible focus on dismissal, including when a dialog reopens during exit. Stock accessibility tree visibility and actionable commands are separate criteria.
3. **Windows host** (#715). Offer an opt-in `windows-host` runtime feature that coordinates the existing [capture guard](menus.md#windows-host-capture-integration), [NumberField handoff](numberfield-stock-tab.md) and [system preferences](preferences.md) on the UI thread. Preserve consumed keys, focus generation, per-window ownership, capture installation errors and normal release. No background polling, unconditional redraws or per-control global listeners. Existing applications can continue managing their event loop.

## Integration pass

Use an external Windows application with the recommended wiring (#716). Check ordinary and interrupted commands, modal keyboard and accessibility requests, restoration, disabled-editor traversal in both directions and preference delivery. Compare with existing Beta 1 evidence at the same endpoints. Only retest paths changed by this work. Record remaining limitations and the compatibility boundary. Keep physical Linux, macOS, pixel-level parity and extreme load measurements separate.
