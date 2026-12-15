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

## Archive and notice evidence

| Input | Source revision | SHA-256 |
| --- | --- | --- |
| Stock Cargo baseline, 173 members | `055c014b0218e7dfb3de0cd3773324880f0abb6e` | `ed7d126185e1f509d09e3b016382ab170ce84324f61536de46582e9393264234` |
| Native overlay test Cargo archive, 173 members | `16e6009e3b031d35467673f3e2fb763a42fb4760` | `4e779905e0e356fedc948c49194c1b487d3a8bf94b01fffd20a5f1b705ec9742` |
| Native overlay test bundle, 31 members | `16e6009e3b031d35467673f3e2fb763a42fb4760` | `e8d6ec2fff3224c062fb924995129cf860366dd927957c8ce7fe44de1793dec8` |
| Bundle with notice verifier, 31 members | `2c04a12774e3b98b1b15c7c874f47cfbda09d6c4` | `9b939de0cf7f650b8d5fd7239db50fc14d95aa97cee3b9aa12a71b08ad024054` |
| Fresh Chromium 141 Windows UIA reference | Spectrum 2 `064154814f6de5cd96968947b982431f8e6ff605`, DPR 1 | `75d49b2f0c265edef230ea611c83dd1a36f96034f056566cc0f898e6ac1af84c` |

The native test bundle prepared the tree `e30548f403c79dad327c01781f8dc447c0dae46f025b86129ad793c816484f5f`. The notice-verifier bundle assembled twice to identical bytes and prepared the tree `e530a1bc03c580325dcb780e8ab01e15188f4e26eba88d15d2ac2efb6af87efd`. Both have the same runtime adapter changes. The real-bundle workspace test verified the three pinned notices for each of the four AccessKit crates and rejected a modification to the core package's Chromium-derived notice. Use the [workspace verification command](extended-workspace-verification.md) with the retained bundle and its nine checksum-pinned registry archives.

## Provider observations

The Windows stock and extended directed lifecycle samples matched byte for byte in all 16 software frames at 424 × 344, scale 1. The Chromium UIA run used the actual pinned transition at 150 ms in both motion preferences. Copy was 7.31 CSS px below the clip, and Copy, Clear selection and the count were still exposed with their original runtime IDs and `IsOffscreen` set.

At approximately 150 ms, the packaged UIA and AT-SPI runs found Copy, Clear selection and the count at their actual bounds and with their original provider IDs. Copy was 7 logical px below the clip in the Windows, WSLg Wayland and XWayland samples. The three provider runs confirmed Copy's focus through clipping and reversal. They delivered one held Copy callback on a second exit and none through the stale handle after removal. The two modal close orders and the sibling action also passed.

Windows provided no explicit UIA value at rest, true during clipping, and no explicit value on reversal. A plain button in both stock and extended reported the same default false value with no explicit provider value. The extended Winit patch publishes the property change only when the offscreen flag changes.

Both WSLg clients exposed clipped nodes as visible without showing. The Wayland receipt confirms a software-buffer commit on a configured toplevel. The XWayland receipt confirms a viewable window owned by the client PID. Around the successful strict XWayland `GrabFocus`, the fixture host was both the X11 active window and the focused window. AT-SPI showed that Copy was unfocused before the request and focused afterwards. The sibling was inactive during this sample. Earlier XWayland attempts did not observe Copy's focus after `GrabFocus`. A separate directed-input run verified actual Enter callbacks through clipping and reversal while AT-SPI still omitted the focused state. Those attempts are separate from the successful strict run.

Chromium UIA raised `ElementNotAvailableException` for the stale Copy Invoke after dismissal. Stock and extended Slint UIA raised `ElementNotEnabledException`. The AT-SPI probes reported “The application no longer exists” for the stale action while the fixture was still running. Those failed calls delivered no callbacks.

These observations cover software-rendered development builds on Win32 and the two WSLg protocols. Physical Linux desktops, macOS and screen-reader speech were outside this comparison. [Archive and per-provider receipt](../research/action-bar-offscreen-16e6009.json)

The later Windows reader probe isolated a redundant Focus request that can precede a retained UIA Invoke. The updated extended adapter keeps the current descendant focus when Windows requests the already focused, fully clipped control. The stable identity, stock discovery gap and modal scope described above still apply. [Windows NVDA and provider-only replay](action-bar-nvda.md)

The later WSLg reader comparison records Orca's own locus, AT-SPI focus and action results, and the speech accepted by a muted Speech Dispatcher. [Orca replay](action-bar-orca.md)

The prepared ListView grid retained Orca's Copy locus through reversal and held activation on both WSLg transports. The comparison records the earlier list's transition to Item 1, the grid's parent selection event difference from Chromium, and the distinct restoration targets. [Grid and list reader comparison](action-bar-grid-orca.md)
