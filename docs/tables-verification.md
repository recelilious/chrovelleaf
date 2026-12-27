# Table and tree usage and verification

Use the existing `chrovelleaf::library_paths()` entry and import from `@chrovelleaf`. The [native API contract](tables-contract.md) lists all twelve public imports and the upstream path for each. The [external example](../examples/tables/ui/main.slint) instantiates all twelve and wires both collection views to the same keyed Rust controller as ListView. The [token mapping](tables-tokens.md) records the sizes, colors and the licensed chevron geometry.

Supply ordered column offsets and widths. `column-at-offset` can use a binary search and should return the index preceding or equal to the offset. The default lookup is suitable for uniformly sized columns. Keep `locate-row` and `locate-column` current when replacing a model, especially when the editor can stay open across reorder. Text editing uses Chrovelleaf's native `TextField`. For measured wrapping, set `measured-rows`, populate each data row's `offset` and `height`, and resolve `row-at-offset`. Heights are clamped to the density's configured base `row-height`. Footer rows use that base height.

The example sets `TableView.notify-on-fine-escape: false` to match Spectrum. With that setting, Escape discards the fine-pointer draft and restores focus without calling `edit-canceled`. The default `true` keeps existing handlers working. Cancel, coarse-pointer Escape and host invalidation still call the keyed handler. [Editing contract](tables-contract.md#model-and-input)

Bind the header's `all-selected` and `partially-selected` flags to the selection of enabled body rows. An empty or fully disabled table has both flags clear. The example records disabled keys when publishing the model and refreshes the header after selection or model changes. It counts enabled exclusions for select-all state by intersecting the excluded and disabled key sets. This also preserves exclusions when a disabled row becomes enabled again. Lazy hosts can supply their existing eligibility metadata and keep header updates independent of the number of rows in the viewport or model.

Tree items are a visible depth-first projection with a one-based `level`. Supply the key of a visible parent for horizontal ancestor navigation. For lazy loading, bind a loader key, `load-generation` and its pending or requested state. A host that recycles loader rows should latch `load-requested` when it handles a generation and replace the loader or advance the generation on retry. The example keeps hidden selected keys outside the visible projection and validates drag moves before replacing either model. For a sparse large tree, maintain the projection in an indexed host model.

## Reproduce on the development host

```powershell
$root = 'E:/Dev/chrovelleaf'
$artifacts = Join-Path $root '.project-local/tables'
node "$root/tools/quota/quota.mjs" gate $root
node tools/generate-tables-tokens.mjs --check "$root/.project-local"
npm ci --prefix reference
npx --prefix reference playwright install chromium
node reference/tables-capture.mjs "$artifacts/browser"
$env:CARGO_TARGET_DIR = "$root/.project-local/cargo-target"
cargo run --locked --manifest-path examples/tables/Cargo.toml
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture tables
$env:SLINT_SCALE_FACTOR = '1'
$env:SLINT_BACKEND = 'winit-software'
cargo build --locked --manifest-path examples/tables/Cargo.toml
& ./tools/with-desktop.ps1 -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer.exe" -ArgumentList @('--verify', "$artifacts/windows")
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/windows" windows-winit "$artifacts/windows-comparison.json"
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile','-File','tools/check-tables-uia.ps1','-Executable',"$env:CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer.exe",'-Output',"$artifacts/windows-uia.json")
```

Run the example with redirected capture output outside the tracked worktree. The browser requires Node from the development host and dependencies locked in `reference/package-lock.json`. The package check compiles a clean downstream example with the freshly extracted `.crate` archive and checks that the reference tooling is absent from the archive.

From PowerShell in the tables checkout, build the Linux example and run both WSLg display paths as one serialized sequence. The runner builds a binary per protocol because Slint 1.19.1 selects X11 under WSL when both protocols are available in the same binary. [WSLg backend notes](linux-wslg.md)

```powershell
$worktree = (Get-Location).Path
& "$root/tools/with-linux.ps1" -Worktree $worktree -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/tables-wslg.sh --build'
& "$root/tools/with-linux.ps1" -Worktree $worktree -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/tables-wslg.sh --verify /mnt/e/Dev/chrovelleaf/.project-local/tables/wslg'
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/wslg/wayland" linux-wslg-wayland "$artifacts/wayland-comparison.json"
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/wslg/xwayland" linux-wslg-xwayland "$artifacts/xwayland-comparison.json"
```

## Comparison conditions

Each fixture uses synthetic inventory and folder names, a 740 × 470 logical-pixel window at 1×, en-US and reduced motion. Playwright emulates the pointer profile in Chromium and uses Arial on the Windows host. The native Windows fixture uses Arial and the Fedora fixture uses Liberation Sans. Slint receives directed `WindowEvent` keyboard and pointer input inside its test window. Linux protocol smoke tests locate the WSLg display socket and observe an actual drawable client.

Idle, hover, pressed, selected, expanded, sort and editor captures include geometry and region-specific pixel differences. `tables-compare.mjs` requires equal row and header heights at matched density and checks that the native and reference reports contain matching sort and edit events. It records six sampled paint coordinates, the exact RGB pixel percentage and mean absolute channel error for each control region. The native fixture also asserts width constraints, canceled resize, keyed edit across reorder, table load requests, tree branch loading, measured rows and large-viewport realization. Snapshot time is local render and copy time. Physical display latency needs independent instrumentation.

## Windows evidence

On December 2, 2026, the Windows 11 build 26200 winit software fixture matched Chromium at 32 and 40 logical px for the fine and coarse headers and at 40 and 50 logical px for the regular table and tree rows. The browser used Chromium 141 under Playwright 1.56.1. The directed input trace confirmed a sorted row remained selected by key, the Name column clamped at 220 px and returned to 220 px on canceled resize, and the edit retained the key `r7` after a host reorder. A canceled table move cleared its indicator. A tree move put Documents in Photos. The native fixture emitted one table tail request and one request for the pending tree loader's new generation.

The large viewport test used one million lazy table rows, 512 columns and one million lazy tree rows. A jump to row 100,002 and column 450 realized 9 table rows and 6 columns. A jump to tree row 100,008 realized 9 tree items. The models served 13 table rows and 9 tree items during the probe. The measured-wrap fixture realized 6 rows, and the selected Year 2026 node remained selected after collapsing and reopening Reports. The package audit compiled the example from an isolated extraction of the `.crate` archive. Coverage metadata validation and all six matrix tests passed on the development host.

Across the 20 shared Windows captures, the exact RGB percentage ranged from 73.94% to 92.08% in the table and from 92.29% to 97.17% in the tree. Chromium still painted hover and press during mouse injection in the coarse profile, while the native coarse flag suppresses hover. The state-by-state record includes the sort and editor capture metrics and matched callbacks. [Windows comparison record](../research/tables-evidence.json)

Directed pointer input moved Alpha after Delta, canceled a table drag released outside the viewport and moved Documents onto Photos. The browser delegates pointer activation to HTML drag events in React Aria `dnd/useDrag.ts`. The native handle starts capture after a 4 logical px displacement. The 10 px insertion zones follow the virtualized React Stately `layout/TableLayout.ts` and `layout/ListLayout.ts` delegates when the target accepts all positions.

Windows UI Automation exposed Inventory as `Table` and Folders as `Tree`. Bravo and Archive were disabled `ListItem` nodes. Invoking the Alpha checkbox via `TogglePattern` selected its row. The Documents expander exposed `InvokePattern` and opening it exposed the Reports item. Re-query virtualized elements after a model change. The probe observed a recycled UI Automation element take a different model item's name after expansion.

## WSLg Wayland evidence

On December 2, 2026, the Wayland-only build ran on Fedora 44 under WSL2 kernel 6.6.114.1. The native probe connected to `/run/user/1000/wayland-0`, configured an `xdg_toplevel` and committed a shared-memory buffer. The directed-input fixture and all 20 shared Chromium state comparisons passed. Exact RGB percentage ranged from 73.97% to 92.13% in the table and from 92.30% to 97.20% in the tree. [State-by-state evidence](../research/tables-evidence.json)

## WSLg XWayland evidence

The X11-only build connected to `/tmp/.X11-unix/X0`, queried the server's XWayland extension and mapped a viewable window. The directed-input fixture and all 20 shared Chromium state comparisons passed on the same Fedora host. Both WSLg runs matched the reference's fine and coarse header and row heights and observed the same sort and edit callbacks. Each realized 9 table rows, 6 columns and 9 tree items in the million-row probe. The earlier isolated Xvfb run also passed. [State-by-state evidence](../research/tables-evidence.json)

## Header selection regression

The directed-input regression starts with two selectable rows, one disabled row and a footer. Selecting the two eligible rows individually changes the header from unchecked to mixed to checked. After clearing via the header and using select-all, deselecting each row independently produces the reverse sequence. The fixture verifies that disabling and re-enabling a selected or excluded row updates the header while preserving selection by key. It also checks permanent removal of an excluded row, a fully disabled table and an empty table. After merging the shared control integration at `4945df0`, all 16 states matched across Windows, WSLg Wayland and WSLg XWayland. In the million-row fixture, computing header state after an explicit selection, select-all and an exclusion performed zero lazy row reads on all three targets. [Regression traces](../research/tables-evidence.json)

## Editor cancellation regression

The focused Windows test uses the offscreen Slint 1.19.1 software window and directed key events. It checks silent fine-pointer Escape after a row reorder, recovery of keyboard focus by reopening with F2, and submission of the unchanged value on reopen. Tab and Space activate explicit Cancel with the original key pair. The compatibility setting and coarse-pointer Escape each produce one cancellation, as do disabling the table and removing the edited row. The pointer profile is set in the fixture. Desktop and touch input were outside this pass.

```sh
cargo test --locked --manifest-path examples/tables/Cargo.toml table_editor_escape_policy
```

## Known differences

| Area | Observed or open difference |
| --- | --- |
| Header | Resizable columns have a menu with explicit resize and applicable sort operations. Sortable columns without resizing keep the direct sort action. See [column resizing](table-column-resize.md). Custom column menu items, action-bar recipes, sticky user data columns and spanning cells remain open. |
| Editor | Native uses a text-specific in-window form with `TextField`, Save and Cancel at both pointer scales. The reference uses a fine-pointer popover with quiet icon actions and a coarse-pointer dialog. Set `notify-on-fine-escape: false` to match the captured fine-pointer dismissal without an application cancellation. Custom editors and full modal focus containment remain open. |
| Scroll and drag | Fixed or host-measured rows and resolved columns use bounded delegates. In-view moves report before, on and after positions. Custom drag previews, row group payloads, automatic expansion on drag-over, scrollbar painting and native negotiation across windows remain open. Column resize supports the menu, F2 and the trailing handle. [Resize traces](table-column-resize.md) cover logical width changes and callback order. |
| Layout and motion | The software renderer paints the generated chevron path with animated coordinates. Captures use reduced motion. Interruption, duration at high refresh, tab-through-grid behavior and exact adjacency borders between highlighted selections need further comparison. |
| Accessibility | The stock and opt-in providers have separate UIA and AT-SPI checks for tree navigation and table coordinates. The adapters expose only realized delegates and omit native table lookup interfaces. See [native table and tree accessibility](tables-accessibility.md) for supported roles, actions and remaining limits. |
| Platform | Host option flags model coarse input. Actual touch sequences, screen-reader commands, IME candidate placement, macOS, native Linux Wayland and native Linux X11 remain untested for this family. |
