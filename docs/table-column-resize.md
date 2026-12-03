# Table column resizing contract

The pinned Spectrum 2 `Column` gives a resizable header a menu. A sortable and resizable header shows Sort Ascending, Sort Descending, and Resize column in that order. A resize-only header shows Resize column. A sortable header without resizing keeps its direct sort action. The pointer can open the menu with the header and can start a drag separately at the trailing boundary. A focused menu trigger opens from Enter or Space. The menu supports Up, Down, Home, End, selection and Escape. [Pinned Spectrum 2 Column](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L782) · [Pinned menu construction](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L991) · [Pinned menu keyboard activation](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/menu/useMenuTrigger.ts#L78)

Menu activation and primary pointer press start one keyed resize from the current width. The resizer owns focus and exposes a horizontal range with the current width and bounds in logical pixels. Right grows in LTR, Left grows in RTL, Up grows in both, and Down shrinks in both. Each arrow steps 10 px. A step clips to the supplied bounds, and reversing from a limit immediately moves back in range. Pointer movement uses the horizontal displacement from the press and reverses it in RTL. Mouse release commits the width even when the pointer is outside the header. The 12 px fine-pointer handle is centered on the trailing boundary. [Pinned resize lifecycle, moves and range](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/table/useTableColumnResize.ts#L108) · [Pinned handle](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L904)

Enter, Space, Tab, Escape and losing the resize scope finish with the last width. Escape closes the resize interaction and keeps the applied width in the pinned source. Native keyboard completion restores focus to the initiating header. Blur preserves the newly focused target. F2 remains a native shortcut from the active resizable header. An interrupted native pointer capture, disabled table or unavailable column cancels. A canceled session reports its starting width and restores the host width if that column remains available. Pointer cancellation is a distinct native event. [Pinned end shortcuts and focus logic](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/table/useTableColumnResize.ts#L130)

The existing `resize-start(key, width)`, `resize-change(key, width)` and `resize-end(key, width, canceled)` callbacks retain their signatures. Publish new column widths and offsets in response to changes. The component emits one start and one end for a session. Change notifications carry distinct clamped widths. A nonpositive configured maximum is unbounded. Updating the model for an active key preserves the session. Removing that key or making it ineligible cancels it. The existing standalone `Column` callbacks remain available. Declarative custom menu items, fractional and intrinsic browser column sizing, touch and pen-specific gestures, and assistive technology speech are outside this contract.

Use the locked S2 1.8.2 and React Aria 3.53.1 browser fixture at scale 1 to record menu commands, widths, commit points and focus. Run the same supported transitions through the normal packed Slint consumer on Windows and WSLg Wayland and XWayland. Track model invalidation and native pointer cancellation in the native fixture separately.

## Reproduce

From the worktree, install the locked reference dependencies with `npm ci --prefix reference` and provision the pinned Playwright Chromium with `npx --prefix reference playwright install chromium`. Use the normal table consumer and the serialized Windows desktop runner.

```powershell
$root = 'E:/Dev/chrovelleaf'
$out = "$root/.project-local/table-column-resize"
node "$root/tools/quota/quota.mjs" gate $root
if ($LASTEXITCODE) { throw 'Project quota gate is closed' }
node reference/tables-capture.mjs "$out/reference" --resize-only
$env:CARGO_TARGET_DIR = "$root/.project-local/cargo-target"
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
cargo build --locked --manifest-path examples/tables/Cargo.toml
& ./tools/with-desktop.ps1 -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer.exe" -ArgumentList @('--verify', "$out/windows")
node reference/tables-resize-compare.mjs "$out/reference/browser-resize.json" "$out/windows/native.json"
```

Use the existing [WSLg table runner](tables-verification.md#reproduce-on-the-development-host) and the same comparator for each protocol's `native.json`. Run the [native accessibility probes](tables-accessibility.md) to open the column header menu and read the resizer through the platform provider. The directed fixtures keep keyboard and pointer events inside the test window.

## Pinned browser trace

Chromium 141.0.7390.37 used the synthetic inventory at scale 1 with reduced motion, a fine pointer and the `en-US` and `ar-AE` locales. The sortable Name column had a starting width of 144 px and a 96–220 px range. Right changed the width to 154 px in LTR and 134 px in RTL. Up grew the width in both locales. Keyboard Escape after a change to 154 px retained 154 px. Enter, Space and Tab kept their respective changes. After reaching 220 px, a single step back produced 210 px. At 96 px, the first step in the opposite direction produced 106 px. A 36 px drag towards the inline end grew 106 px to 142 px in both directions. Release outside the header reported 142 px once.

The browser pressed Enter on the restored menu button and used End to reach Resize column. Enter and Space started resizing on key-down when the item had focus. The range took focus, moved on arrow key-down and finished on Escape key-down. After closing resize, the focused DOM element varied by how the interaction opened. The native consumer restores the logical header on keyboard completion and keeps the next focus target on blur. Its width callback suppresses repeated equal values at a bound. The comparator checks visible width steps and ordered start and end notifications. [Pinned menu item keys](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/menu/useMenuItem.ts#L313)
