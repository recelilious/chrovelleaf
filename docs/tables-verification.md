# Table and tree usage and verification

Use the existing `chrovelleaf::library_paths()` entry and import from `@chrovelleaf`. The [native API contract](tables-contract.md) lists all twelve public imports and the upstream path for each. The [external example](../examples/tables/ui/main.slint) instantiates all twelve and wires both collection views to the same keyed Rust controller as ListView. The [token mapping](tables-tokens.md) records the sizes, colors and the licensed chevron geometry.

Supply ordered column offsets and widths. `column-at-offset` can use a binary search and should return the index preceding or equal to the offset. The default lookup is suitable for uniformly sized columns. Keep `locate-row` and `locate-column` current when replacing a model, especially when the editor can stay open across reorder. Text editing uses Chrovelleaf's native `TextField`. For measured wrapping, set `measured-rows`, populate each data row's `offset` and `height`, and resolve `row-at-offset`. Heights are clamped to the density's configured base `row-height`. Footer rows use that base height.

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
node tools/check-tables-package.mjs
$env:SLINT_SCALE_FACTOR = '1'
$env:SLINT_BACKEND = 'winit-software'
cargo build --locked --manifest-path examples/tables/Cargo.toml
& ./tools/with-desktop.ps1 -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer.exe" -ArgumentList @('--verify', "$artifacts/windows")
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/windows" windows-winit "$artifacts/windows-comparison.json"
```

Run the example with redirected capture output outside the tracked worktree. The browser requires Node from the development host and dependencies locked in `reference/package-lock.json`. The package check compiles a clean downstream example with the freshly extracted `.crate` archive and checks that the reference tooling is absent from the archive.

From PowerShell in the tables checkout, build the Linux example and run both WSLg display paths as one serialized sequence.

```powershell
wsl -d FedoraLinux-44 -- bash tools/tables-wslg.sh --build
& ./tools/with-desktop.ps1 -Program wsl -ArgumentList @('-d','FedoraLinux-44','--','bash','tools/tables-wslg.sh','--verify','/mnt/e/Dev/chrovelleaf/.project-local/tables/wslg')
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/wslg/wayland" linux-wslg-wayland "$artifacts/wayland-comparison.json"
node reference/tables-compare.mjs "$artifacts/browser" "$artifacts/wslg/xwayland" linux-wslg-xwayland "$artifacts/xwayland-comparison.json"
```

## Comparison conditions

Each fixture uses synthetic inventory and folder names, a 740 × 470 logical-pixel window at 1×, en-US and reduced motion. Playwright emulates the pointer profile in Chromium and uses Arial on the Windows host. The native Windows fixture uses Arial and the Fedora fixture uses Liberation Sans. Slint receives separately directed `WindowEvent` keyboard and pointer input. The fixture does not move the system pointer. Linux protocol smoke tests locate the WSLg display socket and observe an actual drawable client.

Idle, hover, pressed, selected, expanded, sort and editor captures include geometry and region-specific pixel differences. `tables-compare.mjs` requires equal row and header heights at matched density and checks that the native and reference reports contain matching sort and edit events. It records six sampled paint coordinates, the exact RGB pixel percentage and mean absolute channel error for each control region. The native fixture also asserts width constraints, canceled resize, keyed edit across reorder, table load requests, tree branch loading, measured rows and large-viewport realization. Snapshot time is local render and copy time. Physical display latency needs independent instrumentation.

## Known differences

| Area | Observed or open difference |
| --- | --- |
| Header | Native sortable headers alternate direction directly and expose a separate resize hit target. The fixture's upstream Name header opens a menu with explicit ascending, descending and resize operations. Native column menus, action-bar recipes, sticky user data columns and spanning cells remain open. |
| Editor | Native uses a text-specific in-window form with `TextField`, Save and Cancel at both pointer scales. The reference uses a fine-pointer popover with quiet icon actions and a coarse-pointer dialog. Fine-pointer Escape closed the reference overlay without `onCancel` in the captured trace. Native Escape emits the keyed cancel notification. Custom editors and full modal focus containment remain open. |
| Scroll and drag | Fixed or host-measured rows and resolved columns use bounded delegates. Scrollbar painting and native negotiation across windows are outside the observed comparison. In-view moves report before, on and after positions. Native resize can be entered by F2 and dragged with a pointer. The reference's resize menu and keyboard gesture timing need separate traces. |
| Layout and motion | The software renderer paints the generated chevron path with animated coordinates. Captures use reduced motion. Interruption, duration at high refresh, tab-through-grid behavior and exact adjacency borders between highlighted selections need further comparison. |
| Accessibility | Slint exposes accessible names, enabled state, selection state, actions and realized item indices as the available roles permit. Native row and column grid relationships, explicit tree level and expanded semantics, and a native sort state are open. The role image from a browser is insufficient to infer UI Automation or AT-SPI output. |
| Platform | Host option flags model coarse input. Actual touch sequences, screen-reader commands, IME candidate placement, macOS, native Linux Wayland and native Linux X11 remain untested for this family. |
