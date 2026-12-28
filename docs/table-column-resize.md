# Table column resizing contract

The pinned Spectrum 2 `Column` gives a resizable header a menu. A sortable and resizable header shows Sort Ascending, Sort Descending, and Resize column in that order. A resize-only header shows Resize column. A sortable header without resizing keeps its direct sort action. The pointer can open the menu with the header and can start a drag separately at the trailing boundary. A focused menu trigger opens from Enter or Space. The menu supports Up, Down, Home, End, selection and Escape. [Pinned Spectrum 2 Column](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L782) · [Pinned menu construction](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L991) · [Pinned menu keyboard activation](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/menu/useMenuTrigger.ts#L78)

Menu activation and primary pointer press start one keyed resize from the current width. The resizer owns focus and exposes a horizontal range with the current width and bounds in logical pixels. Right grows in LTR, Left grows in RTL, Up grows in both, and Down shrinks in both. Each arrow steps 10 px. A step clips to the supplied bounds, and reversing from a limit immediately moves back in range. Pointer movement uses the horizontal displacement from the press and reverses it in RTL. Mouse release commits the width even when the pointer is outside the header. The 12 px fine-pointer handle is centered on the trailing boundary. [Pinned resize lifecycle, moves and range](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/table/useTableColumnResize.ts#L108) · [Pinned handle](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L904)

Enter, Space, Tab, Escape and losing the resize scope finish with the last width. Escape closes the resize interaction and keeps the applied width in the pinned source. Native keyboard completion restores focus to the initiating header. Blur preserves the newly focused target. F2 remains a native shortcut from the active resizable header. An interrupted native pointer capture, disabled table or unavailable column cancels. A canceled session reports its starting width and restores the host width if that column remains available. Pointer cancellation is a distinct native event. [Pinned end shortcuts and focus logic](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/table/useTableColumnResize.ts#L130)

The existing `resize-start(key, width)`, `resize-change(key, width)` and `resize-end(key, width, canceled)` callbacks retain their signatures. Publish new column widths and offsets in response to changes. The component emits one start and one end for a session. Change notifications carry distinct clamped widths. A nonpositive configured maximum is unbounded. Updating the model for an active key preserves the session. Removing that key or making it ineligible cancels it. The existing standalone `Column` callbacks remain available. Declarative custom menu items, fractional and intrinsic browser column sizing, touch and pen-specific gestures, and assistive technology speech are outside this contract.

In-place model updates refresh the active range limits. Its value and subsequent input are clamped against the live column. An updated host width becomes the baseline for the next key or accessible range step. Changing bounds alone emits no resize event. Publish resolved widths and offsets as well when the host changes the layout. A callback caused by a gesture uses the current limits, including a rollback when the column is still present. While the header menu is open, a surviving command keeps its highlight and accessible focus by command identity. Removing the active command clears the highlight. Navigation can then choose an available command. Removing or disabling the column closes the menu without invoking a command. [Pinned table layout state](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/table/useTableColumnResizeState.ts#L104)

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

Use the existing [WSLg table runner](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/tables-verification.md#reproduce-on-the-development-host) and the same comparator for each protocol's `native.json`. Run the [native accessibility probes](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/tables-accessibility.md) to open the column header menu and read the resizer through the platform provider. The directed fixtures keep keyboard and pointer events inside the test window.

To build from the inspected archive, use a clean checkout and a fresh output directory. Run `node tools/check-consumer-package.mjs --audit --save-archive <output>` and `node tools/check-consumer-package.mjs --fixture tables --archive <output>/chrovelleaf-0.1.1.crate`. The [table accessibility preparation](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/tables-accessibility.md#reproduce) can also stage a stock consumer from the same archive for interactive runs. For a Fedora shell without the Rust path, export `PATH="$HOME/.cargo/bin:$PATH"` before building through the project launcher.

## Pinned browser trace

Chromium 141.0.7390.37 used the synthetic inventory at scale 1 with reduced motion, a fine pointer and the `en-US` and `ar-AE` locales. The sortable Name column had a starting width of 144 px and a 96–220 px range. Right changed the width to 154 px in LTR and 134 px in RTL. Up grew the width in both locales. Keyboard Escape after a change to 154 px retained 154 px. Enter, Space and Tab kept their respective changes. After reaching 220 px, a single step back produced 210 px. At 96 px, the first step in the opposite direction produced 106 px. A 36 px drag towards the inline end grew 106 px to 142 px in both directions. Release outside the header reported 142 px once.

The browser pressed Enter on the restored menu button and used End to reach Resize column. Enter and Space started resizing on key-down when the item had focus. The range took focus, moved on arrow key-down and finished on Escape key-down. After closing resize, the focused DOM element varied by how the interaction opened. The native consumer restores the logical header on keyboard completion and keeps the next focus target on blur. Its width callback suppresses repeated equal values at a bound. The comparator checks visible width steps and ordered start and end notifications. [Pinned menu item keys](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/menu/useMenuItem.ts#L313)

## Native observations

On December 3, 2026 the stock consumers were prepared from the audited 160-member archive for `b30a61c9b9e8996dc280d3e91280955c622d8cb3`, SHA-256 `d8b23881a77a5a2eb75a1f2033fe8cf0995e1d055a125e94620721902c7cea7e`. The shared `--fixture tables` also built a standalone consumer from that archive.

| Target | Directed fixture and pinned comparison |
| --- | --- |
| Windows 11 25H2 build 26200.8655 | Passed with winit software. LTR and RTL each matched 18 widths and 12 start or end callbacks. |
| Fedora 44 WSLg Wayland | Passed with the Wayland-only winit software consumer. LTR and RTL each matched 18 widths and 12 start or end callbacks. |
| Fedora 44 WSLg XWayland | Passed with the X11-only winit software consumer. LTR and RTL each matched 18 widths and 12 start or end callbacks. |

Each native fixture also checked that re-entering the menu reached the same header after keyboard completion, disabled and removed columns ended once, and disabling the table during a captured mouse drag rolled back without a second callback on release. The resize-only column offered one command. The sort-only column kept direct sorting.

The first stock Windows UIA column probe used the `b30a61c` archive. The first extended UIA probe used the earlier `896f8d8` archive before menu key-down timing changed. Each activated the explicit sort commands, read bounds of 96–220 and width 144 through RangeValue, requested 200, observed a single step to 154, and reopened to read the committed width after Escape. This first pass used the column subset after the host failed the foreground check.

AT-SPI 2.60.6 passed the same stock menu actions and range updates on Wayland and XWayland using the `b30a61c` archive. The full XWayland probe also observed native focus on the range. The Wayland run used the column subset after the foreground tree check lost activation. Its directed fixture still verified the logical header focus and resizing keyboard sequence.

## Review recheck

The shared foreground helper from `175e149` is the Windows table wrapper's only activation and pointer restoration path. The C++ probe observes foreground ownership. The ordinary stock `d69d432` and extended `329c773` table applications passed their full UIA probes with the merged wrapper and their existing probe invocation.

The follow-up archive at `373f762ce1a8d94530be79d2b7f83d170a9cfe6d` contained 161 members and built a standalone consumer through `--fixture tables`. Its SHA-256 was `f37afff76897bd5245eccb399d9e997a65fe81d8801d8375386dc634863bbb78`. The stock and extended Windows consumers passed full UIA, including foreground focus on the Resize command after sort commands moved and on the resize range. The stock column-only check passed. The cursor position matched its pre-test position in each run. The native range changed from bounds 96–220 at 144 px to bounds 146–150 with current value 146 after an in-place model update. A RangeValue request stopped at 150, and widening the bounds restored the ten-pixel step. Reopening after Escape showed the committed 160 px width.

The in-place browser trace kept the Resize item focused across both sortable changes and cleared the focus when the active sort command disappeared. The Windows, Fedora 44 WSLg Wayland, and Fedora 44 WSLg XWayland consumers from the follow-up archive matched 18 width samples, 12 resize boundaries, and four live-bound resize callbacks from Chromium in each direction. Their directed fixtures also checked an updated host width, preserving Resize across both sortable changes, selecting again after the active command was removed, and returning to the appropriate sort-only header after disabling or removing the open column.

The stock column-only AT-SPI probe passed on both WSLg protocols with the follow-up archive. It checked the active Resize command across both sortable changes, tightened and widened range limits, clamping a request at the current maximum, resuming the ten-pixel step, and reading back the committed width after reopening the range.

Physical touch, pen gestures, held-key repeat, external capture interruption, macOS and native Linux desktops outside WSLg remain untested. Custom header menu items and intrinsic browser column sizing remain unsupported.
