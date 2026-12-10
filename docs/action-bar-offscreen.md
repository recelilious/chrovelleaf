# Retained ActionBar accessibility in the extended runtime

[Issue #220](https://github.com/recelilious/chrovelleaf/issues/220) tracks the collection-hosted ActionBar. In the pinned Spectrum 2 and React Aria sequence, fully clipped exiting controls remain discoverable through Windows UI Automation. They expose the original runtime IDs, nonempty bounds and `IsOffscreen`. Copy retains focus and its held Invoke still delivers one callback. See the [stock Slint and Chromium reproducer](action-bar-stock-clipping.md).

The optional runtime keeps the same Slint item and carries a separate offscreen flag in the pinned AccessKit node. The Windows provider reports `IsOffscreen` for flagged nodes. AT-SPI represents the same distinction with `visible` and without `showing`. Measurement uses Slint's clipping calculation. The count uses its natural text height and stays vertically centered, so the accessibility check uses the actual text rectangle. The provider continues to report each item's original layout bounds, role and actions. The first entrance and ordinary buttons keep their existing provider behavior.

A clipped exit keeps its nodes across an interrupted transition. Provider lookups retain their identities while they re-enter the viewport and clear the offscreen state once they are shown. Dismissal removes them. The existing modal scope still excludes the covered control and rejects stale action and focus requests. Stock Slint 1.19.1 has no public accessibility property that exposes a fully clipped item as offscreen. The extended source kit supplies the pinned adapter changes. [Slint visibility](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/item_tree.rs#L462) · [AccessKit source](https://github.com/AccessKit/accesskit/tree/f3026222559c7f5f46d8f25cb7404de68eb149f0)

## Reproduction

Build the [extended source kit](extended-workspace.md) from an audited crate and prepare the source tree that its manifest verifies. Stage the external [modal collection workspace](modal-collection-action.md) against that tree. Compile the default winit option on Win32 and separate `wayland` and `x11` options on Fedora. Build before taking the desktop guard. Run the provider probe with a new output directory.

```text
python -B tools/modal-collection-action/check-native.py <windows|wayland|x11> <client> <output> --profile extended --require-offscreen
```

The probe acquires the controls before exit and uses host selection updates to preserve the keyboard focus established on Copy. It samples after 150 ms of animation at 128× slowdown, compares identities and actual bounds, and waits for a reversal to restore the showing state. A second dismissal checks that a held Copy handle delivers the callback while clipped and becomes stale after removal. The modal cases check both close orders independently, including fresh discovery and action after the modal uncovers the still-exiting bar. Use the [collection lifecycle fixture](actions.md#external-example-and-verification) to compare directed focus, clipping, activation and rendered frames with the stock crate. The probes use software rendering.

`--require-offscreen` requires provider-reported Copy focus on all three clients. On XWayland the driver records the AT-SPI host and sibling states and the X11 active and focused window IDs around `GrabFocus`. The explicit `--diagnose-keyboard-focus` option permits a separate directed-input run when AT-SPI fails to report the focus. That diagnostic checks real Enter activation and does not qualify as provider focus verification.
