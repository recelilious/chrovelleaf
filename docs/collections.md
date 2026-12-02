# Collections and ListView

## Source contract

Spectrum 2 1.8.2 is pinned at `064154814f6de5cd96968947b982431f8e6ff605`. `exports/ActionMenu.ts` re-exports the React Aria Collection renderer. `src/ListView.tsx` composes GridList with Virtualizer and provides a checkbox, label, description, image, icon and actions to each row. The package archive agrees with the integrity in `research/upstreams.json`. Inherited behavior is locked by `reference/package-lock.json`: React Aria 3.53.1, React Aria Components 1.22.1 and React Stately 3.51.0. The installed Aria packages identify source revision `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc` and Stately identifies `1abc52dd5ad238143f168912963ff3ad932547a4`. [Collection export](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/exports/ActionMenu.ts#L11) · [ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L248)

The reference defaults to selection mode none, checkbox styling and truncate overflow. The non-quiet list has a 1 CSS px gray-300 border, gray-25 surface, a default corner radius and minimum width of 200 CSS px. The estimated and minimum row heights are 40 and 50 CSS px at medium and large scale. Rows have 8 CSS px block padding, a 12 CSS px leading inset, and a 6 CSS px trailing inset before density scaling. The checkbox is neutral, with an 8 CSS px gap to the label, and its space is reserved when disabled. Adjacent selected rows suppress the interior separator. Highlight selection uses a continuous blue border and a surface mixed with blue-900. Focus uses a 2 CSS px inset ring. Empty and initial loading states center their content. The upstream loader estimates 60 CSS px and uses a progress indicator. [ListView styling](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L394) · [Label and description](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DragPreview.tsx#L23)

React Aria's keyboard delegate skips fully disabled rows. Tab enters at the remembered row, a selected row or the first enabled row when there is no remembered focus. Up/Down and Home/End change focus. Page Up/Down use viewport geometry. Checkbox style toggles. Highlight style replaces selection with ordinary navigation and mouse selection. Shift extends selection in multiple mode and the platform selection modifier toggles an individual item. The platform shortcut+A selects all in multiple mode and Escape clears when empty selection is allowed. The search buffer expires after 1,000 ms. Search starts at the focused row and wraps, using a locale-aware collator. [Keyboard delegate](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/ListKeyboardDelegate.ts) · [Selection keys](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableCollection.ts) · [Typeahead](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useTypeSelect.ts)

For a selectable row with an action, an ordinary mouse click acts in checkbox style while selection is empty. The checkbox changes selection directly. With a selection, an ordinary click toggles the row. Highlight style selects on mouse down and performs a secondary action on double click. Space selects on key down. Enter acts on key up when the applicable action is available, or selects on key down on selectable rows without an action. For the fixture row in checkbox style, Enter while the selection is nonempty leaves both action count and selection unchanged. Actions that commit on release require a matching press and release. Pointer focus suppresses the focus ring until a keyboard interaction. [Item press transitions](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableItem.ts) · [Grid row focus and semantics](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/gridlist/useGridListItem.ts)

## Native API

Import `Collection`, `ListView`, `ListViewRow`, `ListViewItem` and the collection event and configuration types from `@chrovelleaf`. A `Collection` value contains a model of `ListViewRow` records. Every row has a unique nonempty string `key`, a label, optional description, optional separate typeahead text, optional accessible label, a disabled flag, and an optional primary action indicated by `has-action`. `ListViewItem` is the public presentation delegate with a trailing child slot for direct composition. `ListView` exposes the read model, focused index, selection revision and a selected-by-key query, and emits input intents through a single event. The native Rust `chrovelleaf::collection` controller consumes those intents over a host-provided indexed model. It is independent of Slint and can be reused by other collection presenters. Update the presenter after each event and on programmatic changes. Notify application listeners only for user actions or real user selection changes.

The controller owns stable selection and focus keys. Reordering and filtering reconcile focus while retaining selected keys and range endpoints. If the focused key disappears or becomes disabled, focus the nearest enabled row at or after the previous visual index, then search backward. Store only selected keys or select-all exceptions. Repeating Select All preserves an explicit set that already contains all selectable keys and emits no selection change. A filtered model can expose its unfiltered selection universe and supply an indexed selectable count. The reference keeps selection state when switching projections through `withCollection` and checks existing membership in `isSelectAll`. [SelectionManager](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/selection/SelectionManager.ts)

Expose indexed lookup and prefix matching through the model interface so hosts can index without duplicating the row data. Typeahead provides a Unicode lowercase default and a host override for locale-specific matching and indexing.

Use one Slint focus scope for keyboard entry and exit. Derive delegate indices from the viewport with a small guard band, and scroll keyboard focus into view.

### Loading and retry

The pinned ListView renders a centered indeterminate ProgressCircle when the collection is empty and its loading state is `loading`. During `loadingMore`, an append loader follows the items, including when the count is zero. An idle or failed empty collection uses the host's empty renderer, when provided. An append failure keeps the rows and removes the loader. The host supplies error messages and retry controls. The loader has no item count or keyboard position. Its localized progress names in English are “Loading…” and “Loading more…”, with no numeric progress value. [Pinned ListView loading branches](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L285) · [Pinned loader row](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/GridList.tsx) · [Pinned English names](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/intl/en-US.json)

In Chromium 141.0.7390.37 at device scale 1, the bordered 320 × 160 px fixture had a 318 × 158 px viewport. Initial loading placed the 32 px circle at (144, 64) relative to the outer edge. An append reserved 60 logical px after the rows and placed the circle 12 px from the start of that band. Six rows with a description had 252 px content height. The append raised it to 312 px. At the tail, the scroll position clamped from 154 px to 94 px on failure, and to 134 px when the retry produced one new 40 px row. The raw browser sentinel first fired with exactly 158 px remaining at both 320 px and 220 px widths. The observer can fire again as its collection changes. The upstream async-list host guards concurrent and cursorless loads. [Pinned sentinel](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/utils/useLoadMoreSentinel.ts) · [Pinned loader geometry](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/layout/ListLayout.ts) · [Pinned async host](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/data/useAsyncList.ts)

Native shares ProgressCircle with the rest of the library and follows the ListView's theme, density and reduced-motion settings. `loading-text` names the initial progress indicator. `loading-more-text` names the append indicator and inherits a custom `loading-text` unless the host overrides it. A caller using `custom-empty-content` keeps control of its empty or initial loading slot. An append with existing rows uses the trailing progress indicator independently of that slot. While both loading flags are set, the initial state takes precedence.

Request `load-more` when the active viewport is within one viewport height of the loaded tail, including an empty range. Fire once for the current row count and `load-generation`, and suppress requests during either pending state or while `has-more` is false. A different count or generation can rearm the request. For a same-count failure or retry, the host increments the generation when it is ready to retry. Turning pending off or scrolling out and back preserves the request record for the same count and generation. Keep loading layout and request checks independent of model traversal.

### Optional content heights

Keep the existing uniform `row-height` path as the default. That path computes its logical index and extent arithmetically with no row-height measurement, geometry callbacks or model traversal, including for a million-row model. In the measured path, `row-height` is the minimum row height. Measure the label and optional description at the width available after insets and the selection column. Include row padding, the description gap and the applicable bottom border. Truncation reserves one line per occupied slot using the larger of the Spectrum line-height token and the native single-line height for the configured font. Wrapping uses the native font and text renderer at the current width. Spectrum 2 uses a `40px` or `50px` minimum, `8px` block padding, `space(1)` between slots and a `1px` bottom border unless the last item is quiet. [Pinned ListView row CSS](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L420) · [Pinned label and description styles](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DragPreview.tsx#L23)

A host opts in by publishing a geometry snapshot of the current model projection in visual order. Call `ListView.measure-row(row, last)` on the UI thread for each row that needs a fresh measurement. Set `last` on the final row so a quiet list can omit its separator. After collecting heights, `RowOffsets::from_heights` builds a prefix table. A host can reuse cached measurements or supply heights from another source. Every height must be finite and at least `max(1px, row-height)`. Adjacent cumulative offsets define each row's half-open interval, and the final offset is the list extent.

Bind `row-offset(index, revision)` to the leading edge or total extent when `index` equals the row count. Bind `row-index-at(offset, revision)` to the row containing the offset, clamped to the first or last row beyond the extent. As new geometry arrives, publish the model, reconciled focus, callback data and `row-layout-count` together on the UI thread, then increment `row-layout-revision`. A negative or mismatched count selects uniform geometry. Rebuild the snapshot after a change to the order, content, viewport width, font or scale, overflow, density, quiet mode, minimum row height, or selection columns.

Offset lookup by index takes constant time and index lookup by offset takes logarithmic time with the supplied prefix table. Each scroll operation realizes the intersecting rows with one guard row at either edge. Use the same bounds for delegates, hit testing, focus reveal and load-more prefetch. Home and End reveal the first or last enabled row. Page Up and Page Down use the viewport height and the focused row's bounds to derive a target distance. The resulting event can report a page size of zero, for example when a row is taller than the viewport. A row taller than the viewport aligns its top when explicitly revealed. When geometry changes, clamp the old offset to the new extent and reveal the reconciled row if the list has keyboard focus, including when its visual index stays the same. [Pinned page navigation](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/ListKeyboardDelegate.ts)

In Chromium `141.0.7390.37`, with Arial and device scale factor 1, the bordered 160 px tall six-row fixture has a 158 px viewport. At width 320 with truncation, the Echo label and description occupy 18 px and 16 px, the row is 52 px, and End scrolls to 94 px. The legacy native row is 40 px and End scrolls to 82 px. The longer wrapping description occupies two lines at width 320 and three lines at width 220. The resulting row heights are 68 px and 84 px, and End scrolls to 110 px and 126 px. The other five rows are 40 px. The capture uses `node reference/collections-capture.mjs <output-directory> --row-heights`.

The native tree exposes a List, ListItem nodes with label, description, enabled and selected state, and the applicable default activation action. Spectrum is a grid with row and gridcell semantics, a selection checkbox and child actions. Slint has List and ListItem plus selection metadata, and no gridcell role or public active-descendant relation. Verify the accessibility adapter independently of the logical focus and record its actual subtree.

## Build and use

```powershell
cargo run --locked --manifest-path examples/collections/Cargo.toml
cargo test --locked
node tools/generate-collections-tokens.mjs E:/Dev/chrovelleaf/.project-local --check
```

The example imports `@chrovelleaf` through `library_paths()` and uses Slint 1.19.1 with winit/software, system fonts and accessibility. It uses the crate as both a build dependency for the named import and a runtime dependency for the controller. Keep the application model in a Slint `ModelRc<ListViewRow>`. Implement `chrovelleaf::collection::Model` over that same model and map `CollectionEvent` to the controller's `Input`. The example includes an observable `VecModel` with a key-to-index map and an immutable model that calculates rows on demand. Pass `use-meta-key` on macOS. Use a `ContentSettings` value from `Provider` to share direction, fonts, colors and density.

After applying an event, update `focused-index` using the controller and advance `selection-revision` only when selection changes. The selected-by-key query receives the revision so visible delegates refresh. Forward the returned action key to application logic. After reordering, filtering or disabling rows, refresh the visual index and call `reconcile`. For permanent deletions, call `remove_keys` with the deleted keys after updating the model. Programmatic focus and selection publication does not emit a user event. `focus_key` moves logical focus without a selection event. `scroll-to(index)` scrolls without changing focus, and `grab-focus()` focuses the list's single keyboard entry.

The view supports an optional primary action on model rows. The standalone `ListViewItem` reserves `action-width` for caller-owned trailing children positioned at `action-x`. Set `custom-empty-content` and add children to replace the default empty or initial loading presentation. The example imports `ListView` from `@chrovelleaf` and supplies a retry button in that slot.

## Comparison

`npm ci --prefix reference` installs the pinned browser fixture. Run `node reference/collections-capture.mjs <output-directory>` with a Playwright Chromium installation. It uses fine input, en-US, Windows Arial where available, 1 device pixel per CSS px, and both color schemes. Mouse and keyboard sequences are targeted to a dedicated headless page. Fixture data and exact transitions live beside that script. The native fixture uses directed Slint window input and winit/software snapshots. Keep captures in the main checkout's ignored `.project-local/collections` directory.

```powershell
$collectionsLocal = 'E:/Dev/chrovelleaf/.project-local/collections'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
$env:SLINT_SCALE_FACTOR = '1'
cargo build --locked --manifest-path examples/collections/Cargo.toml
node reference/collections-capture.mjs "$collectionsLocal/browser"
$fixture = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-collections-example.exe"
& ./tools/with-desktop.ps1 -Program $fixture -ArgumentList @('--trace', "$collectionsLocal/windows")
node reference/collections-compare.mjs "$collectionsLocal/browser" "$collectionsLocal/windows"
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile','-File','tools/check-collections-uia.ps1','-Fixture',$fixture)
$distribution = Join-Path $collectionsLocal "distribution-$(git rev-parse HEAD)"
node tools/check-consumer-package.mjs --audit --save-archive $distribution
node tools/check-consumer-package.mjs --fixture collections --archive (Join-Path $distribution 'chrovelleaf-0.1.0.crate')
```

Use the local Fedora queue to build both clients and collect their traces. The trace command also acquires the Windows desktop mutex. Pass each protocol's trace folder to `reference/collections-compare.mjs` with the same browser baseline.

```powershell
$worktree = (Get-Location).Path
& ./tools/with-linux.ps1 -Worktree $worktree -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/collections-wslg.sh --build /mnt/e/Dev/chrovelleaf/.project-local/collections/wslg'
& ./tools/with-linux.ps1 -Worktree $worktree -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/collections-wslg.sh --trace /mnt/e/Dev/chrovelleaf/.project-local/collections/wslg'
```

The family token generator validates both archive hashes. It checks the theme colors against compiled `dist/private/ListView.css`, verifies the original sRGB mix rules and records each dimension and color lookup in `ui/generated/collections-tokens.slint`. Selection and content dependencies carry their existing upstream attribution. No fonts are shipped by this family.

Local CI includes the library collection tests and the Windows reference trace. The trace runs through `node reference/check-collections.mjs`, which checks tokens and saves its input and output under the main checkout's ignored collections directory.

### Loading comparison

`node reference/check-collections.mjs` runs the Windows loading comparison and UI Automation probes. For a standalone repeat, pass `--loading <output-directory>` to the native example and use `node reference/collections-capture.mjs <browser-directory> --loading`. Compare the results with `node reference/collections-loading-compare.mjs <browser-directory> <native-directory>`. For WSLg, run the shared build above and use `--loading` in `tools/collections-wslg.sh` to capture both backend traces. Run `python3 tools/linux/atspi.py <protocol> <expected.json> -- <client> --loading-probe <state>` with the matching Wayland or X11 executable and either `initial` or `append`. The expectations are in `tools/linux/atspi/collection-loading-initial.json` and `tools/linux/atspi/collection-loading-append.json`.

Windows 10.0.26200 and Fedora 44 on WSLg used winit software rendering, Slint 1.19.1, Arial and scale 1. Windows, WSLg Wayland and WSLg XWayland matched Chromium's row counts, scroll offsets and progress-ring placements across 11 states. The fixture activated the custom retry button and checked that custom content remained visible during initial loading and an empty append. On all three native backends, the million-row append exercised two scroll operations and one resulting snapshot with 41 model reads, four realized rows and zero geometry lookups. The traces exercise exact prefetch at 158 px and confirm suppression at 159 px, pending-state deduplication, generation-based retry and count-based rearm.

Windows UI Automation exposed a nonfocusable `ProgressBar` inside the list without `RangeValuePattern`. It reported “Loading…” and “Loading more…”, and “Fetching files” when the host customized the label. On both WSLg protocols, AT-SPI exposed a nonfocusable `progress-bar` with the `indeterminate` state, zero list items during initial loading and two list items during append. Neither macOS nor standalone Linux was verified for this change.

### Content-height comparison

The Windows CI trace also runs the content-height fixture. For a standalone repeat, use `--row-heights <output-directory>` on the native example and `node reference/collections-capture.mjs <browser-directory> --row-heights` for Chromium. Compare the native TSV and software-rendered pixels against the browser JSON and screenshots with `node reference/collections-row-heights-compare.mjs <browser-directory> <native-directory>`. To run the directed trace on both WSLg backends, use the build above and substitute `--row-heights` for `--trace` in the WSLg command. The fixture sends input through Slint `WindowEvent` and Playwright at scale 1. The fixed native window is 420 × 240 px and the bordered ListView is 160 px tall. Both use Arial and a light background.

| Six-row case | Echo height | Content height | End offset | Description lines rendered |
| --- | ---: | ---: | ---: | ---: |
| 320 px, truncate | 52 px | 252 px | 94 px | 1 |
| 320 px, wrap | 68 px | 268 px | 110 px | 2 |
| 220 px, wrap | 84 px | 284 px | 126 px | 3 |

Windows, WSLg Wayland and WSLg XWayland matched Chromium in all three cases. The 320 px native fixed path retained the 82 px End offset and performed no geometry callbacks. The comparison checks keyed focus after reorder, filter and replacement, and the native trace moves the focused key to a different index and filters it out. It checks pointer selection inside the newly exposed row area, Page Up with variable rows, Page Down on a row taller than the viewport, disabled-row navigation, and bounded access when jumping to End.

| Native renderer | Uniform delegates, model reads, geometry lookups | Measured delegates, model reads, geometry lookups |
| --- | ---: | ---: |
| Windows winit software | 5, 24, 0 | 4, 19, 13 |
| WSLg Wayland winit software | 5, 24, 0 | 4, 19, 13 |
| WSLg XWayland winit software | 5, 24, 0 | 4, 19, 13 |

The model has one million rows. Uniform rows are 40 px and the measured projection alternates between 40 px and 80 px. The counts cover the End event and one software snapshot after the geometry table was built. Both Linux traces used Fedora 44 on WSL2 kernel 6.6.114.1 with locally installed Arial and Rust 1.96.0. The measured path was not run on standalone Linux or macOS.

With two browser animation frames after input, Page Up from Foxtrot focuses Charlie at 320 px and Delta at 220 px in both implementations. Chromium was observed retaining offsets of 94, 110 and 126 px. Native revealed the complete target at 80, 80 and 120 px. Reordering Echo to the top retained Foxtrot focus. Filtering Echo out reduced the extent to 200 px. Chromium reported offsets between 0 and 42 px after filtering Echo out and restoring it across fixture runs. Native revealed Foxtrot at 42 px after the filter and at the new End after restoring the model.

The same native trace verifies that short and repeated long text reserve one line per slot in truncate mode and that the long text grows in wrap mode. At 320 px, Windows measured 63 px for Gabriola and 53 px for Segoe UI. Both WSLg backends checked Arial at 52 px. A Windows headless software probe also measured 53 px for Microsoft YaHei and verified that Gabriola's description ends at y=55.5 px inside the y=1–64 px row.

## Windows evidence

Windows build 10.0.26200, Rust 1.96.0, Slint 1.19.1, winit/software, 420 × 240 logical px, scale 1, Arial. The reference was headless Chromium 141.0.7390.37 at DPR 1 with en-US and sRGB. The traces compare logical focus keys, selected keys, row actions and scroll offsets in both color schemes. Surface, border, separator, focus and row-state colors are sampled at deterministic coordinates. The tool also reports every mismatched pixel over the full 320 × 160 image. The native-only tests cover repeated keys, wheel scrolling, same-count model reorder, focus fallback after deletion, RTL checkbox hit testing, load-generation gating and a coarse quiet/wrapped viewport.

Windows matched 62 behavioral states and 126 pixel samples. Between 431 and 2,751 pixels differed per full-image comparison out of 51,200. The external consumer built from the generated Cargo archive. The archive contained the collection Rust module and Slint controls, with reference and tooling files excluded.

UI Automation exposed a list named Files and four visible ListItems in the 10,000-row fixture. It reported Bravo disabled and Alpha selected through SelectionItemPattern. Invoking TogglePattern on the nested shared Checkbox named Select Alpha unchecked it and cleared the row selection. The ListItem did not expose InvokePattern. The browser exposed a grid with labeled rows, gridcells and selection checkboxes. The native view uses a single focus scope and updates a logical focus index. Moving that index does not expose a gridcell active descendant.

## WSLg evidence

Fedora Linux 44 on WSL2 kernel 6.6.114.1, WSLg 1.0.73, Rust 1.96.0, Slint 1.19.1 winit/software and locally installed Arial. The separate Wayland binary connected to `/run/user/1000/wayland-0` and configured an xdg_toplevel that committed a shared-memory frame. The separate X11 binary connected to `/tmp/.X11-unix/X0` and mapped an XWayland window. Both ran the same directed input and software snapshots as Windows. WSLg accessibility was not measured.

Each WSLg protocol matched 62 behavioral states and 126 pixel samples. Across the 18 full-image comparisons, 431–2,758 pixels differed per image on Wayland and 431–2,754 pixels differed on XWayland, out of 51,200 pixels per image. Both preserve focus and selected keys through reorder, move focus to Alpha when Charlie is removed, and leave selection unchanged when the pointer leaves the checkbox before release. The archived standalone consumer was also built on Fedora.

## Virtualization evidence

The native trace runs a lazy model with 10,000 and 1,000,000 rows on each backend. At 160 logical px and 40 px rows, it realizes six delegates at the top and five after End. It asserts the final focus, subsequent scroll back to the first row and survival of the first selected key through recycling. The trace prints the actual number of model reads between End and the returned software-renderer snapshot. That interval includes a synchronous 420 × 240 snapshot and is reported separately from presentation latency. macOS, standalone Linux Wayland/X11, high-refresh presentation and physical input latency were not tested.

The Windows follow-up trace measured 12 model reads for the first Select All, including selection painting for six realized rows. Repeated Select All read zero rows and emitted no selection change. Both counts were the same at 10,000 and 1,000,000 rows in each theme. The library counter separately verified zero reads for both controller-only Select All calls and four reads for extending a range by one row from End. The follow-up Windows trace also exercised filter restoration, explicit deletion, moved numeric and letter keys, and reversing a range after an unchanged reconciliation.

| Target | Row reads for End at either size | One snapshot after End across sizes and themes |
| --- | ---: | ---: |
| Windows | 24 | 9.2–11.8 ms |
| Wayland | 24 | 11.1–13.4 ms |
| XWayland | 24 | 10.9–13.4 ms |

## Known differences

- Spectrum measures row content automatically. The native measured path requires a host geometry snapshot and recomputation after typography or width changes. Its prefix table uses linear time and space in the projection during a rebuild. The fixed-height path is available for lazy models whose geometry is uniform.
- The 40-million-pixel native extent at one million rows rounds the scroll position to four-pixel steps. The final End offset in the fixture is 39,999,840 px, within two logical pixels of the unrounded offset.
- The browser sentinel can call the host again while its loader changes. Native suppresses requests while pending and requires a new count or generation to rearm. Native only instantiates the append circle when its band intersects the viewport. In the reference, the loader row's DOM bounds extended 16 px past its 60 px layout reservation. The comparison checks the visible ring and scroll extent. The native arc stayed stationary under reduced motion. Chromium's reduced-motion fixture still advanced the arc, so the comparison checks placement, track and fill without synchronizing their phases.
- The controller's default prefix match uses Unicode lowercase. A host can implement locale-aware prefix matching through `Model::search`. The React reference uses an internationalized collator. Initial reverse Tab uses the first eligible native row when the list has no remembered focus. Native scope focus does not carry the adjacent control's location.
- The row model covers a single primary action. The reference also supports link routing, per-row menus, an action bar, drag and drop, and multiple independently focusable cell controls. These are outside the native model surface. Pointer long press and the reference's touch selection-mode switching have not been implemented.
- The viewport scrolls by touch and wheel through Slint Flickable. The native text renderer supplies wrapping and fallback font metrics. Pixel positions can differ within the same measured row. Native persistent scrollbar geometry, locale-specific browser line metrics, forced colors, and physical touch and trackpad sequences are unverified. The measured path has no dedicated accessibility or macOS comparison.
- Row surfaces change synchronously. The shared Checkbox supplies its own motion and reduced-motion behavior. Description color transition timing was not compared.
