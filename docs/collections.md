# Collections and ListView

## Source contract

Spectrum 2 1.8.2 is pinned at `064154814f6de5cd96968947b982431f8e6ff605`. `exports/ActionMenu.ts` re-exports the React Aria Collection renderer. `src/ListView.tsx` composes GridList with Virtualizer and provides a checkbox, label, description, image, icon and actions to each row. The package archive agrees with the integrity in `research/upstreams.json`. Inherited behavior is locked by `reference/package-lock.json`: React Aria 3.53.1, React Aria Components 1.22.1 and React Stately 3.51.0. The installed Aria packages identify source revision `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc` and Stately identifies `1abc52dd5ad238143f168912963ff3ad932547a4`. [Collection export](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/exports/ActionMenu.ts#L11) · [ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L248)

The reference defaults to selection mode none, checkbox styling and truncate overflow. The non-quiet list has a 1 CSS px gray-300 border, gray-25 surface, a default corner radius and minimum width of 200 CSS px. The estimated and minimum row heights are 40 and 50 CSS px at medium and large scale. Rows have 8 CSS px block padding, a 12 CSS px leading inset, and a 6 CSS px trailing inset before density scaling. The checkbox is neutral, with an 8 CSS px gap to the label, and its space is reserved when disabled. Adjacent selected rows suppress the interior separator. Highlight selection uses a continuous blue border and a surface mixed with blue-900. Focus uses a 2 CSS px inset ring. Empty and initial loading states center their content. The upstream loader estimates 60 CSS px and uses a progress indicator. [ListView styling](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L394) · [Label and description](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DragPreview.tsx#L23)

React Aria's keyboard delegate skips fully disabled rows. Tab and Shift+Tab restore remembered focus. With no remembered row, they prefer the first or last selected row in model order and otherwise use the corresponding enabled endpoint. See [entering a list](#entering-a-list-from-either-side). Up/Down and Home/End change focus. Page Up/Down use viewport geometry. Checkbox style toggles. Highlight style replaces selection with ordinary navigation and mouse selection. Shift extends selection in multiple mode and the platform selection modifier toggles an individual item. The platform shortcut+A selects all in multiple mode and Escape clears when empty selection is allowed. The search buffer expires after 1,000 ms. Search starts at the focused row and wraps, using a locale-aware collator. [Keyboard delegate](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/ListKeyboardDelegate.ts) · [Selection keys](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableCollection.ts) · [Typeahead](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useTypeSelect.ts)

For a selectable row with an action, an ordinary mouse click acts in checkbox style while selection is empty. The checkbox changes selection directly. With a selection, an ordinary click toggles the row. Highlight style selects on mouse down and performs a secondary action on double click. With focus on the row, Space selects on key down. On the checkbox, Space toggles on release. Enter acts on key up when the applicable action is available, or selects on key down on selectable rows without an action. For the fixture row in checkbox style, Enter while the selection is nonempty leaves both action count and selection unchanged. Actions that commit on release require a matching press and release. Pointer focus suppresses the focus ring until a keyboard interaction. [Item press transitions](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableItem.ts) · [Grid row focus and semantics](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/gridlist/useGridListItem.ts)

## Native API

Import `Collection`, `ListView`, `ListViewRow`, `ListViewItem` and the collection event and configuration types from `@chrovelleaf`. A `Collection` value contains a model of `ListViewRow` records. Every row has a unique nonempty string `key`, a label, optional description, optional separate typeahead text, optional accessible label, a disabled flag, and an optional primary action indicated by `has-action`. `ListViewItem` is the public presentation delegate with a trailing child slot for direct composition. `ListView` exposes the read model, focused index, selection revision and a selected-by-key query, and emits input intents through a single event. The native Rust `chrovelleaf::collection` controller consumes those intents over a host-provided indexed model. It is independent of Slint and can be reused by other collection presenters. Update the presenter after each event and on programmatic changes. Notify application listeners only for user actions or real user selection changes.

The controller owns stable selection and focus keys. Reordering and filtering reconcile focus while retaining selected keys and range endpoints. If the focused key disappears or becomes disabled, focus the nearest enabled row at or after the previous visual index, then search backward. Store only selected keys or select-all exceptions. Repeating Select All preserves an explicit set that already contains all selectable keys and emits no selection change. A filtered model can expose its unfiltered selection universe and supply an indexed selectable count. The reference keeps selection state when switching projections through `withCollection` and checks existing membership in `isSelectAll`. [SelectionManager](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/selection/SelectionManager.ts)

Use one logical Tab stop for keyboard entry and exit. ListView routes both directions to the same key handler. Derive delegate indices from the viewport with a small guard band, and scroll keyboard focus into view.

### Highlight search results

In a development checkout, enable `search-highlights` on the **runtime** Chrovelleaf dependency. The Slint presenter can also accept a `styled-text` result from your own formatter. The [search example](editor-c03-c05.md#search-descriptions) uses a case-sensitive query.

```slint
import { Collection, ListView } from "@chrovelleaf";

export component Results inherits Window {
    in property <Collection> files;
    in property <string> query;
    pure callback mark(string, string, string, color) -> styled-text;
    ListView {
        collection: root.files;
        row-height: 56px;
        accessible-name: "Matches";
        show-scroll-indicator: true;
        highlight-descriptions: !root.query.is-empty;
        format-description(key, text, ink) => {
            return root.mark(key, text, root.query, ink);
        }
    }
}
```

```rust
use chrovelleaf::search_highlights::highlight_description;
results.on_mark(|_key, text, query, ink| {
    let hits: Vec<_> = text.match_indices(query.as_str())
        .map(|(start, hit)| start..start + hit.len())
        .collect();
    if hits.is_empty() {
        return slint::StyledText::default();
    }
    highlight_description(&text, &hits, ink)
});
```

The callback receives the stable key, literal description and `match-color`. Bind the query or an explicit revision in Slint when matches change without a model edit. For an indexed search, look up the ranges by key. Derive offsets from the exact UTF-8 description before adding markup. The helper accepts unsorted half-open byte ranges, merges touching and overlapping hits, and ignores invalid ranges or those splitting grapheme clusters. The [implementation](../src/search_highlights.rs) interpolates literal data through the pinned Slint parser. User text cannot create a link or alter formatting.

Returning an empty styled value preserves the plain row. Empty descriptions and disabled rows skip highlighting. The full plain description remains on the accessible row, including when truncated. Truncation limits the styled body to one line and reserves an ellipsis at the trailing edge. Wrapped styled text uses Slint's native word wrapping. The existing height model still owns row boundaries. The match ink defaults to the collection highlight border token for the current theme and uses the system link color in forced colors when available. Set `match-color` for a custom palette.

For a standalone `ListViewItem` set `highlight-descriptions` and supply `highlighted-description` alongside the original row. The built-in list requests formatting only for realized rows. Neither the plain row type nor its typeahead key changes. [Passive scroll position](scroll-indicator.md) uses the same viewport and content extent.

### Typeahead

The [Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L364) passes each item's text value to [GridList](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/GridList.tsx#L275-L307). GridList supplies a ListKeyboardDelegate with a search collator at base sensitivity. It compares the leading UTF-16 code units of each nonempty text value with the buffered query. The query's UTF-16 length determines where to cut the prefix, before comparison. The focused row participates. A miss searches from the beginning, skipping disabled items. Typing moves focus without selecting or activating a row.

Set `Row::search_text` to the item's text value, falling back to its label. The built-in `Model::search` uses the existing `menu-locale` feature and defaults to `en-US`. Override `search_locale` in the model to return your application's BCP 47 locale. In Turkish, typing **i** skips **Izmir** and matches **İzmir**.

```rust
fn search_locale(&self) -> Option<&str> {
    Some("tr-TR")
}
```

The Rust controller reads the locale from its model. If your application sets `ContentSettings.locale` in Slint, supply the same value in the Rust model. Return `None` to retain plain Unicode lowercase matching. Disabling default features also selects this fallback. An override of `Model::search` keeps control of matching and indexing. The default scans rows until the first match and reuses the prefix buffer for each query. Large indexed models can supply a faster lookup.

### Large collections

Keep `Model::index_of` if your model has a key index. It must find the same row as a scan of the current projection. A single selected key takes one lookup and one eligibility check. When several keys need expensive linear lookups, the controller can finish by walking the remaining candidate rows once in the entry direction. The first and last eligible keys still follow model order. Explicit selection and select-all exceptions keep their existing meaning.

The optional `Model::matches_search` hook lets the built-in typeahead matcher borrow text from a row. Skip disabled rows and pass the same text you would put in `Row::search_text`. For example, a model storing records with a label can use this method inside its `Model` implementation.

```rust
fn matches_search(&self, index: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
    self.records.get(index).is_some_and(|row| {
        !row.disabled && matches(&row.label)
    })
}
```

This avoids constructing a key and label on every comparison. The default implementation still works with `Model::row` alone. Existing overrides of `Model::search` continue to own the whole search. These changes are available in the development tree after Preview 8.

### Loading and retry

The pinned ListView renders a centered indeterminate ProgressCircle when the collection is empty and its loading state is `loading`. During `loadingMore`, an append loader follows the items, including when the count is zero. An idle or failed empty collection uses the host's empty renderer, when provided. An append failure keeps the rows and removes the loader. The host supplies error messages and retry controls. The loader has no item count or keyboard position. Its localized progress names in English are “Loading…” and “Loading more…”, with no numeric progress value. [Pinned ListView loading branches](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L285) · [Pinned loader row](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/GridList.tsx) · [Pinned English names](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/intl/en-US.json)

In Chromium 141.0.7390.37 at device scale 1, the bordered 320 × 160 px fixture had a 318 × 158 px viewport. Initial loading placed the 32 px circle at (144, 64) relative to the outer edge. An append reserved 60 logical px after the rows and placed the circle 12 px from the start of that band. Six rows with a description had 252 px content height. The append raised it to 312 px. At the tail, the scroll position clamped from 154 px to 94 px on failure, and to 134 px when the retry produced one new 40 px row. The raw browser sentinel first fired with exactly 158 px remaining at both 320 px and 220 px widths. The observer can fire again as its collection changes. The upstream async-list host guards concurrent and cursorless loads. [Pinned sentinel](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/utils/useLoadMoreSentinel.ts) · [Pinned loader geometry](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/layout/ListLayout.ts) · [Pinned async host](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/data/useAsyncList.ts)

Native shares ProgressCircle with the rest of the library and follows the ListView's theme, density and reduced-motion settings. `loading-text` names the initial progress indicator. `loading-more-text` names the append indicator and inherits a custom `loading-text` unless the host overrides it. A caller using `custom-empty-content` keeps control of its empty or initial loading slot. An append with existing rows uses the trailing progress indicator independently of that slot. While both loading flags are set, the initial state takes precedence.

Request `load-more` when the active viewport is within one viewport height of the loaded tail, including an empty range. Fire once for the current row count and `load-generation`, and suppress requests during either pending state or while `has-more` is false. A different count or generation can rearm the request. For a same-count failure or retry, the host increments the generation when it is ready to retry. Turning pending off or scrolling out and back preserves the request record for the same count and generation. Keep loading layout and request checks independent of model traversal.

An ancestor hidden with `display: none` suppressed the pinned Chromium sentinel. Revealing the same two rows made the first request, and adding a row while hidden made the next request only after reopening. Native checks the ListView's own `visible` property and a host-supplied `presented` flag. The flag defaults to true for a standalone list. Bind it to the enclosing page's presentation state when keeping the list mounted in a hidden container, an inactive tab, a closed disclosure, or a hidden window. A false flag pauses automatic loads and the default progress indicator without consuming the row count or generation and without changing the model or scroll offset. Slint 1.19.1 lowers each element's `visible` binding to a render clip and checks ancestor clipping within its internal item tree. The declarative component cannot read that ancestor result. [Pinned Slint visibility lowering](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/passes/visible.rs) · [Pinned Slint item visibility](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/item_tree.rs#L463)

The downstream example in `examples/collections/ui/loading-pages.slint` binds `presented: host.visible` in a retained Rectangle, `presented: files.active` in a TabPanel, and `presented: details.active && disclosure.expanded` in a DisclosurePanel nested under a tab. Compose all applicable ancestor conditions when more than one can hide the list. The example uses explicitly sized viewports.

### Optional content heights

Keep the existing uniform `row-height` path as the default. That path computes its logical index and extent arithmetically with no row-height measurement, geometry callbacks or model traversal, including for a million-row model. In the measured path, `row-height` is the minimum row height. Measure the label and optional description at the width available after insets and the selection column. Include row padding, the description gap and the applicable bottom border. Truncation reserves one line per occupied slot using the larger of the Spectrum line-height token and the native single-line height for the configured font. Wrapping uses the native font and text renderer at the current width. Spectrum 2 uses a `40px` or `50px` minimum, `8px` block padding, `space(1)` between slots and a `1px` bottom border unless the last item is quiet. [Pinned ListView row CSS](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L420) · [Pinned label and description styles](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DragPreview.tsx#L23)

A host opts in by publishing a geometry snapshot of the current model projection in visual order. Call `ListView.measure-row(row, last)` on the UI thread for each row that needs a fresh measurement. Set `last` on the final row so a quiet list can omit its separator. After collecting heights, `RowOffsets::from_heights` builds a prefix table. A host can reuse cached measurements or supply heights from another source. Every height must be finite and at least `max(1px, row-height)`. Adjacent cumulative offsets define each row's half-open interval, and the final offset is the list extent.

Bind `row-offset(index, revision)` to the leading edge or total extent when `index` equals the row count. Bind `row-index-at(offset, revision)` to the row containing the offset, clamped to the first or last row beyond the extent. As new geometry arrives, publish the model, reconciled focus, callback data and `row-layout-count` together on the UI thread, then increment `row-layout-revision`. A negative or mismatched count selects uniform geometry. Rebuild the snapshot after a change to the order, content, viewport width, font or scale, overflow, density, quiet mode, minimum row height, or selection columns.

Offset lookup by index takes constant time and index lookup by offset takes logarithmic time with the supplied prefix table. Each scroll operation realizes the intersecting rows with one guard row at either edge. Use the same bounds for delegates, hit testing, focus reveal and load-more prefetch. Home and End reveal the first or last enabled row. Page Up and Page Down use the viewport height and the focused row's bounds to derive a target distance. The resulting event can report a page size of zero, for example when a row is taller than the viewport. A row taller than the viewport aligns its top when explicitly revealed. When geometry changes, clamp the old offset to the new extent and reveal the reconciled row if the list has keyboard focus, including when its visual index stays the same. [Pinned page navigation](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/ListKeyboardDelegate.ts)

In Chromium `141.0.7390.37`, with Arial and device scale factor 1, the bordered 160 px tall six-row fixture has a 158 px viewport. At width 320 with truncation, the Echo label and description occupy 18 px and 16 px, the row is 52 px, and End scrolls to 94 px. The legacy native row is 40 px and End scrolls to 82 px. The longer wrapping description occupies two lines at width 320 and three lines at width 220. The resulting row heights are 68 px and 84 px, and End scrolls to 110 px and 126 px. The other five rows are 40 px. The capture uses `node reference/collections-capture.mjs <output-directory> --row-heights`.

### Grid accessibility contract

The pinned Spectrum 2 ListView renders React Aria GridList. Its items occupy one logical column. The grid publishes its supplied name, row count and multiple-selection state when multiple selection is enabled. Each row has a single grid cell containing the row content and, in checkbox selection style, a separately named selection checkbox. Use the row's explicit accessible label when supplied, with the visible label as the fallback. Keep the description, disabled state, selected state, checkbox state and any available row or descendant action. [Pinned ListView composition](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L845) · [Pinned row and cell semantics](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/gridlist/useGridListItem.ts)

In the pinned Chromium 141 capture, a three-row grid named Items exposed First, Second and Third as rows. Each had one gridcell and a checkbox named Select First, Select Second or Select Third. Host-driven selection progressed from empty to First, then First and Third, then empty. Each row's selected state and checkbox's checked state followed that sequence while Copy retained focus. WSLg exposed the Chromium grid as a table with table-row children. PR #549 found that the previous native list-box and list-item provider retained actual Copy focus even when Orca spoke Item 1. Compare provider structure, state and focus independently of reader speech. [Browser and native ActionBar provider comparison](https://github.com/recelilious/chrovelleaf/pull/549)

The stock build uses Slint 1.19.1's List and ListItem roles and exposes the named checkbox and row state. Prepared builds use the existing native semantics distribution to project the public ListView as a grid, with row and cell positions. Keep ordinary lists, standalone ListViewItem, TableView and menus on their existing role paths. Grid navigation stays on the current list focus scope and projects the active mounted row or its focused selection checkbox while the scope owns focus. Applying a host selection changes state while preserving unrelated focus. User selection and existing row actions continue through the controller. Expose stable row, cell and checkbox identities for realized keys across selection and reorder. A retired provider handle must never act on a recycled row. Keep realization and active identity storage proportional to the realized viewport.

The prepared grid has one column. The container reports the logical row count and the provider exposes only realized rows. A realized row uses the existing accessible label and description. Its cell groups the visible text and the optional selection checkbox. Checkbox presentation and disabled rows follow the same conditions as the rendered control. The controller still owns focus, keyboard selection and actions. Clicking or using the native checkbox triggers the same controller input as before. The prepared UIA SelectionItem actions also use that input and ignore a repeated request for the current state.

### Entering a list from either side

Treat the whole ListView as one Tab stop. When an `enter-view` event carries an empty key, call `controller.enter_view(model, event.extend)`. Here `extend` means reverse entry with Shift+Tab. It never extends a selection on entry. Keep using `Input::EnterView` for hosts that only need forward entry.

| When the list gains focus | Tab | Shift+Tab |
| --- | --- | --- |
| An enabled row has remembered focus | Restore that row | Restore that row |
| The model contains enabled selected rows | First selected row in model order | Last selected row in model order |
| No enabled selected row | First enabled row | Last enabled row |
| Empty model or no enabled rows | List itself | List itself |

Publish the returned focus and any selection changes immediately. Checkbox entry preserves selection. Highlight entry can select an unselected endpoint. After an arrow move, the next Tab or Shift+Tab leaves the list. Returning from either side restores the moved focus.

[Adobe entry logic](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableCollection.ts#L452-L527) · [Selected row order](https://github.com/adobe/react-spectrum/blob/1abc52dd5ad238143f168912963ff3ad932547a4/packages/react-stately/src/selection/SelectionManager.ts#L103-L117)

#### Which part of the row has focus?

With Alpha and Charlie selected and Bravo disabled, press **Shift+Tab** from the next control. The ring surrounds Charlie's checkbox. Press **Up**, then **Down**. Charlie is still the active row, but now the ring surrounds the row.

| Focus ring | Space | Enter |
| --- | --- | --- |
| Around the checkbox | Show a press on keydown. Toggle once on release. | Follow the row's selection and action rules. |
| Inside the row border | Select on keydown unless typeahead consumes Space. | Select on keydown or commit an available action on release. |

On reverse entry, ListView remembers the last enabled checkbox in the mounted rows **before** the host reveals its target. It keeps that checkbox only if its key and index still match the row chosen by the controller. A disabled tail can expose the preceding checkbox. A row newly revealed at the end of a long list receives row focus. Forward entry, Highlight and lists without selection use the row. Moving to another row cancels a held checkbox press. So do leaving the list, changing the receiver or retiring the delegate.

The key handler stays on the list. Pass the existing keyed `checkbox` event to `Input::Checkbox` on release. Keep the key of ordinary `enter-view` events empty. A direct row request with a nonempty key always targets the row. The prepared accessibility adapter checks the row, cell and checkbox keys before reporting the child. Stock Slint keeps its existing list semantics.

When composing a `ListViewItem` yourself, `checkbox-focused` and `checkbox-pressed` default to false. ListView sets them for the active indicator and suppresses the row's `focus-visible` paint while the child owns focus. See [the keyboard comparison](#checkbox-entry-comparison) and [Adobe's selection checkbox](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L983).

### Direct focus on a row

In an extended build, set `handles-native-row-focus: true` on ListView to continue keyboard navigation from a row focused by assistive technology. In the `enter-view` handler, distinguish ordinary entry (empty key) from a direct row request (nonempty key).

1. For a direct request, pass the current model, index and key to `Collection::focus_row`. Reject a negative index before converting to `usize`.
2. If it succeeds, publish the controller's focused index before returning `true`. Leave selection unchanged. Return `false` on rejection.
3. For empty keys, use the directional entry handler above.

Without the opt-in, a direct request can focus a live provider row while leaving the host's keyboard position unchanged. On Linux, even a disabled row can return `true` from AT-SPI `GrabFocus`. Check the actual focused object. [Rust example](https://github.com/recelilious/chrovelleaf/blob/c283d4ffef6aba23eee1175caa27c38ab0f0b625/examples/collections/src/main.rs) · [Windows UI Automation](https://github.com/recelilious/chrovelleaf/blob/c283d4ffef6aba23eee1175caa27c38ab0f0b625/docs/listview-windows-row-focus.md) · [Linux AT-SPI](https://github.com/recelilious/chrovelleaf/blob/c283d4ffef6aba23eee1175caa27c38ab0f0b625/docs/listview-linux-row-focus.md)

### AT-SPI table query contract

The pinned S2 ListView uses React Aria GridList with a Virtualizer. Chromium 141.0.7390.37 on Fedora 44 WSLg Wayland and XWayland exposes the grid as AT-SPI Table and each cell as TableCell. The Table methods use compact zero-based coordinates within the realized accessible cells, while row and column attributes convey logical coordinates when present. At the top of the 60-row fixture, Table reported seven rows and one column. At End it reported six rows, and coordinate zero resolved to the first exposed cell near End. Empty tables reported zero rows and columns. Lookup outside this projection returned a null object, index `-1` and zero row and column extents. A valid cell reports one row and one column of span, its current position, and a reference back to the grid. There are no headers. Fully clipped overscan cells were visible without showing. [Pinned S2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L355) · [Pinned Chromium ATK table and cell implementations](https://github.com/chromium/chromium/blob/141.0.7390.37/ui/accessibility/platform/ax_platform_node_auralinux.cc#L1579)

Chromium emitted an Items SelectionChanged signal when host selection changed, alongside row selected and checkbox checked signals, while Copy stayed focused. Selection reported zero members and AT-SPI Table selection queries reported empty arrays, zero counts and false for individual coordinates, including a checked row. Preserve the separate provider state and real notifications. Reordering changes a held cell's current position. Native keeps its existing key-scoped identities and retires a removed or recycled-out cell, including where the reference browser internally reuses a provider handle for another row. Keep all lookups bounded by the exposed delegates. [Chromium selection signal](https://github.com/chromium/chromium/blob/141.0.7390.37/ui/accessibility/platform/ax_platform_node_auralinux.cc#L3434)

For the ListView grid, the Chromium ATK bridge skips grid rows when it processes a container selection request. Direct Wayland and XWayland libatspi probes measured false for individual selection or deselection requests and true for ClearSelection and SelectAll without changing any row. The four Table row and column selection requests returned false. The whole-grid calls preserve row and checkbox state, focus on Copy and empty Selection membership. Individual actions on a row or its checkbox and changes from the host still use the existing ListView selection and action handlers. [Chromium Selection methods](https://github.com/chromium/chromium/blob/141.0.7390.37/ui/accessibility/platform/ax_platform_node_auralinux.cc#L1407) · [Chromium role check](https://github.com/chromium/chromium/blob/141.0.7390.37/ui/accessibility/platform/ax_platform_node_auralinux.cc#L3588)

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
node tools/check-consumer-package.mjs --fixture collections --archive (Join-Path $distribution 'chrovelleaf-0.1.2.crate')
```

Use the local Fedora queue to build both clients and collect their traces. The trace command also acquires the Windows desktop mutex. Pass each protocol's trace folder to `reference/collections-compare.mjs` with the same browser baseline.

```powershell
$worktree = (Get-Location).Path
& ./tools/with-linux.ps1 -Worktree $worktree -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/collections-wslg.sh --build /mnt/e/Dev/chrovelleaf/.project-local/collections/wslg'
& ./tools/with-linux.ps1 -Worktree $worktree -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/collections-wslg.sh --trace /mnt/e/Dev/chrovelleaf/.project-local/collections/wslg'
```

The family token generator validates both archive hashes. It checks the theme colors against compiled `dist/private/ListView.css`, verifies the original sRGB mix rules and records each dimension and color lookup in `ui/generated/collections-tokens.slint`. Selection and content dependencies carry their existing upstream attribution. No fonts are shipped by this family.

Local CI includes the library collection tests and the Windows reference trace. The trace runs through `node reference/check-collections.mjs`, which checks tokens and saves its input and output under the main checkout's ignored collections directory.

### Tab entry comparison

The 100 checks below measure **owning rows**, selection and callbacks. For the exact target inside each row, see [checkbox entry](#checkbox-entry-comparison) and the [AT-SPI and Orca comparison](https://github.com/recelilious/chrovelleaf/blob/da87ad8541f6ee538456c5ab5ff9360a53c9b326/docs/listview-linux-tab-entry.md).

For a quick check, start after a list with Charlie and Echo selected. Press Shift+Tab to focus Echo. Press Up to reach Delta, then Shift+Tab to leave. Tab should return to Delta without changing either check mark.

The Windows collection check includes this comparison. To run only the entry cases, use the browser setup above and run the following in PowerShell.

```powershell
$out = Join-Path (Split-Path (git rev-parse --path-format=absolute --git-common-dir)) '.project-local/collections/tab-entry'
node reference/collections-capture.mjs $out --tab-entry
if ($LASTEXITCODE) { throw 'Reference capture failed' }
$manifest = 'examples/collections/Cargo.toml'
cargo build --locked --manifest-path $manifest
if ($LASTEXITCODE) { throw 'Consumer build failed' }
$target = (cargo metadata --no-deps --format-version 1 --manifest-path $manifest | ConvertFrom-Json).target_directory
$env:SLINT_SCALE_FACTOR = '1'
& ./tools/with-desktop.ps1 -Program (Join-Path $target 'debug/chrovelleaf-collections-example.exe') -ArgumentList @('--tab-entry', $out)
```

The reference uses Spectrum 2 1.8.2 in headless Chromium 141.0.7390.37 at DPR 1 with en-US. Each fresh list has a focusable neighbor on each side. The capture records focus, initial selection updated by change callbacks, and the callback count after each of five inputs. The native example dispatches Slint window events without waiting between inputs. It also checks the exact entry and exit sequence, Backtab, programmatic and pointer focus, activation, and skipping a hidden or disabled list.

Ten setups run in both directions. They cover single, multiple and no selection, Highlight and checkbox styling, out-of-order preselection, disabled endpoints, all-disabled and empty lists, and scrolling to row 10,000. Seven reverse traversals disagreed with Chromium before the change. A separate disabled-selection diagnostic is excluded from the count.

The [external consumer source](https://github.com/recelilious/chrovelleaf/tree/67583d2cfc646c3e45925da37619bcd9930d7412/examples/collections) used Slint 1.19.1 with winit/software, 420 × 240 logical px at scale 1. The audited source archive at that revision had SHA-256 `61ace37c44769716f606aaede7fe2d184ef56f090b788dea0f0f8d7c913d4b34`.

| Environment | Stock Slint | Extended Slint |
| --- | --- | --- |
| Windows | 100/100 | 100/100 |
| Fedora 44 WSLg Wayland | 100/100 | 100/100 |
| Fedora 44 WSLg XWayland | 100/100 | 100/100 |

For Linux, copy `listview-tab-entry.tsv` from the capture directory. Use separate `--no-default-features --features wayland` and `--no-default-features --features x11` builds. Run each executable with `--tab-entry <capture-directory>` via `tools/with-linux.ps1 -Desktop`. Socket traces confirmed Wayland and XWayland. On both extended clients, the [AT-SPI checks](https://github.com/recelilious/chrovelleaf/blob/67583d2cfc646c3e45925da37619bcd9930d7412/docs/listview-linux-row-focus.md) also verified Charlie in single mode and the four legacy, rejection, unpublished and stale-row cases. This checks direct requests separately from keyboard entry. On Shift+Tab the extended Linux client reported gain before loss, while Chromium reported loss before gain. Standalone Linux desktops remain unverified.

For the earlier `67583d2c` Windows grid, follow the [direct row focus setup](https://github.com/recelilious/chrovelleaf/blob/67583d2cfc646c3e45925da37619bcd9930d7412/docs/listview-windows-row-focus.md) and pass `-TabEntry` in place of `-RowFocus`. This probe sends system Shift+Tab from Copy. UI Automation reported one event on Charlie in no-selection and multiple modes and on Alpha in single mode. An intermediate grid event would fail the check. The test covers the provider event sequence on Windows. Reader speech, physical input latency and macOS remain untested here.

### Checkbox entry comparison

Use the same browser setup, output directory and executable as in [Tab entry](#tab-entry-comparison). The Windows collection check runs both scenarios.

```powershell
node reference/collections-capture.mjs $out --checkbox-entry
if ($LASTEXITCODE) { throw 'Checkbox capture failed' }
& ./tools/with-desktop.ps1 -Program (Join-Path $target 'debug/chrovelleaf-collections-example.exe') -ArgumentList @('--checkbox-entry', $out) -RequireQuotaGate
```

The pinned Chromium capture records 32 cases and 139 input steps. It saves the actual focus path, CSS outlines and callbacks in `listview-checkbox-entry.json`. Copy both `listview-checkbox-*.tsv` files together for native replay. Four steps deliberately change the DOM tab order and serve as a browser-only control. The native comparison checks the remaining 135 steps against rendered ring pixels, the focused key, selection, change count and action count. It includes disabled tails, a 10,000-row viewport, light and dark colors, removal, key repeat and blur. Ten native interruption checks also cover direct focus, pointer focus, navigation, recycling, replacement, reorder and disabling a row or the list.

At scale 1 the native sample checks a 2 px Spectrum ring around the 16 px checkbox with a 2 px gap, or a 2 px inset row ring. Reduced motion makes the pressed indicator reach its contracted size immediately. Chromium's extra automatic outline on the hidden input is browser-specific. This sample does not measure every pixel or animation frame.

The [tested source](https://github.com/recelilious/chrovelleaf/tree/cbaa7646ea77bfe117a1b6bfb16480c6b848c2fc/examples/collections) used the audited archive with SHA-256 `6dabc1957d60856f073b34498a3ce36b019e03668436b1896c90c72d81c0d7c7`. On Windows 11, Fedora 44 WSLg/Wayland and WSLg/XWayland, both stock and extended Slint 1.19.1 consumers using winit/software passed all 135 steps and all 100 row-level states. Each extended Linux client also passed the direct request for Charlie and the four legacy, rejection, unpublished and stale-row checks. See [AT-SPI and Orca results](https://github.com/recelilious/chrovelleaf/blob/da87ad8541f6ee538456c5ab5ff9360a53c9b326/docs/listview-linux-tab-entry.md) for exact targets and speech.

For the [prepared Windows grid](https://github.com/recelilious/chrovelleaf/blob/fa7b7d04940bbda53bbb5538f39067bbe95e42e0/docs/listview-windows-row-focus.md), use `-CheckboxEntry` in place of `-RowFocus`. In all three modes the four steps from Copy produced one UIA focus event each. Asking for Charlie while its checkbox had focus produced one event on Charlie and preserved selection. Use `-TabEntry` only to reproduce the earlier row-only result.

### Typeahead comparison

Run these commands from a source checkout after the browser setup above. The second command records the focused key after each input and checks that the selected key stays unchanged. The Slint example replays those same inputs through its window.

```powershell
$out = Join-Path (Split-Path (git rev-parse --path-format=absolute --git-common-dir)) '.project-local/collections/typeahead'
node reference/collections-capture.mjs $out --typeahead
if ($LASTEXITCODE) { throw 'Reference capture failed' }
cargo build --locked --manifest-path examples/collections/Cargo.toml
if ($LASTEXITCODE) { throw 'Consumer build failed' }
$target = (cargo metadata --no-deps --format-version 1 --manifest-path examples/collections/Cargo.toml | ConvertFrom-Json).target_directory
& ./tools/with-desktop.ps1 -Program (Join-Path $target 'debug/chrovelleaf-collections-example.exe') -ArgumentList @('--typeahead', $out)
```

The external Slint 1.19.1 winit/software example matched all 25 focus steps in 13 cases from headless Chromium 141.0.7390.37 on Windows. The comparison used a 420 × 240 window at scale 1. It covers English, French, German, Spanish, Swedish and Turkish, a text value distinct from the label, a disabled match, wraparound, a failed query, decomposed accents and a supplementary character.

| Stock consumer | Source archive revision | Result |
| --- | --- | --- |
| Windows 11 x64 | `a4946e8d` | 13 passed |
| Fedora 44 under WSLg Wayland | `738e0a29` | 13 passed, Wayland connection verified |
| Fedora 44 under WSLg XWayland | `738e0a29` | 13 passed, X11 connection verified |

The later archive also preserves the public model's direct lookup with an empty prefix. Keyboard typeahead discards empty input. To repeat the Linux checks, use the same captured TSV, build the example separately with `--no-default-features --features wayland` and `--no-default-features --features x11` and run each with `--typeahead <capture-directory>`. The feature switches select the example's window backend. The library keeps its default collation feature. These checks use Slint window events. They do not exercise OS keyboard layouts or IME composition.

With the old lowercase matcher, typing **cafe** failed on the final letter of **Café** and Space selected another row. Chromium and all three native clients now keep the original selection through **cafe**, Space and **n**, then focus **Café noir**. Each case ends with Escape, Home and Enter to verify that the action callback is live and fires once.

### Loading comparison

`node reference/check-collections.mjs` runs the Windows loading comparison and UI Automation probes. For a standalone repeat, pass `--loading <output-directory>` to the native example and use `node reference/collections-capture.mjs <browser-directory> --loading`. Compare the results with `node reference/collections-loading-compare.mjs <browser-directory> <native-directory>`. For WSLg, run the shared build above and use `--loading` in `tools/collections-wslg.sh` to capture both backend traces. Run `python3 tools/linux/atspi.py <protocol> <expected.json> -- <client> --loading-probe <state>` with the matching Wayland or X11 executable and either `initial` or `append`. The expectations are in `tools/linux/atspi/collection-loading-initial.json` and `tools/linux/atspi/collection-loading-append.json`.

The browser capture also records requests while hiding and reopening a populated list. Pass `--presentation <output-directory>` to the native example to verify the retained-page bindings. The trace toggles the real TabPanel and DisclosurePanel, closes the ancestor during an append and while a generation is awaiting its timer, and checks that reopening requests each new generation once. The Windows runner includes this trace. On WSLg, pass `--presentation` to `tools/collections-wslg.sh` to exercise both protocols.

Windows 10.0.26200 and Fedora 44 on WSLg used winit software rendering, Slint 1.19.1, Arial and scale 1. Windows, WSLg Wayland and WSLg XWayland matched Chromium's row counts, scroll offsets and progress-ring placements across 11 states. The fixture activated the custom retry button and checked that custom content remained visible during initial loading and an empty append. On all three native backends, the million-row append exercised two scroll operations and one resulting snapshot with 41 model reads, four realized rows and zero geometry lookups. The traces exercise exact prefetch at 158 px and confirm suppression at 159 px, pending-state deduplication, generation-based retry and count-based rearm.

Windows UI Automation exposed a nonfocusable `ProgressBar` inside the list without `RangeValuePattern`. It reported “Loading…” and “Loading more…”, and “Fetching files” when the host customized the label. On both WSLg protocols, AT-SPI exposed a nonfocusable `progress-bar` with the `indeterminate` state, zero list items during initial loading and two list items during append. Neither macOS nor standalone Linux was verified for this change.

### Grid accessibility comparison

Use `node reference/collections-capture.mjs <output-directory> --grid-semantics` to repeat the Chromium 141.0.7390.37 capture. It asserts row and cell names, state updates for empty, single, multiple and cleared selection, and actual focus on Copy. The script checks S2 1.8.2 and the React Aria and React Stately versions and revisions before loading the reference.

Make a Cargo archive with `node tools/check-consumer-package.mjs --audit --save-archive <output-directory>`. Prepare separate stock and extended downstream collections projects with `node tools/native-semantics/prepare.mjs <stock|extended> <output-directory>/chrovelleaf-0.1.2.crate <new-directory> . --collections`. Build each project's `consumer/Cargo.toml`. The example imports the archived package through both the build and runtime dependency.

Keep the copied `consumer/Cargo.lock` when resolving the extended project. On Windows, first run `cargo tree --offline --manifest-path <extended-directory>/consumer/Cargo.toml -i accesskit_windows`, then repeat it with `-i accesskit_consumer`. Check that both crates resolve from the prepared `vendor` directory and build with `--offline --locked` once the overrides resolve.

On Windows, compile `tools/native-semantics/uia.cpp` with the Windows SDK, `/std:c++20`, and `Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib`. Through `tools/with-desktop.ps1`, run `pwsh -NoProfile -File tools/collections/listview-grid-uia.ps1 -Client <consumer.exe> -Mode <stock|extended> -Probe <uia.exe>`. On WSLg, build the consumer separately with `--no-default-features --features wayland` and with `--no-default-features --features x11`. Through the host queue run `python3 tools/collections/listview-grid-atspi.py <wayland|x11> <stock|extended> <consumer>`. The Wayland test accepts an absolute `WAYLAND_DISPLAY` when the compositor socket lives outside its private accessibility runtime.

Both provider probes read current state from the platform, subscribe to selected-state changes, retain Copy focus through host selection, exercise keyboard selection with focus inside Items, invoke the native checkbox and check the existing row action. They exercise reorder, insertion, deletion and a jump to End in a lazy million-row collection. Prepared identity assertions cover surviving realized rows, cells and checkboxes. The Windows probe also reads native AriaRole, Grid and GridItem metadata and invokes the native SelectionItem actions.

On Windows 11 build 26200, stock exposed List and ListItem with AriaRole `listbox` and `option`. The prepared adapter exposed DataGrid and DataItem with AriaRole `grid`, `row` and `gridcell`. Both used Slint 1.19.1 and winit/software at scale 1. Both reported four real selection property changes while Copy kept focus. Both realized six delegates and made 53 model reads by the millionth row, including the provider query. The prepared row, cell and checkbox kept their runtime IDs through reorder and insertion. Invoking a held checkbox after it left the viewport did not change the new model. The ordinary List and standalone ListViewItem retained their roles. The inline Menu kept the usual stock List/ListItem and prepared Menu/MenuItem roles, and Copy remained a Button in both modes.

An independent Windows consumer with two grids sharing the same keys verified scope isolation, refreshed logical coordinates, a retained action after reorder, and fresh provider IDs after deletion and reinsertion. [Two-grid UI Automation review](https://github.com/recelilious/chrovelleaf/pull/557#issuecomment-7728845101)

On Fedora 44 under WSLg, Wayland and XWayland exposed list-box and list-item in stock mode. Both prepared clients exposed table, table-row and table-cell, plus row and column attributes and the Selection interface. Both protocols reported the four selected-state changes with Copy focused. Inside the prepared view, Down moved provider focus to Second and Space and Escape changed selection without moving it. Insertion and reorder retained the row, cell and checkbox identities with current coordinates. The separate Table and TableCell interfaces are covered by the follow-up query comparison below. macOS, physical Linux desktops and screen-reader speech are outside this provider comparison.

All four WSLg runs used winit/software and measured six delegates and 53 model reads at End in the same lazy million-row model as Windows. An attempted action through a retired prepared checkbox produced no application callback. The ordinary list retained list-box and list-item roles. The inline Menu exposed list-box/list-item in stock and menu/menu-item in prepared mode. The native probes used isolated AT-SPI sessions over the WSLg Wayland socket and XWayland display.

### Read Windows selection through UI Automation

Read each realized row's `SelectionItemPattern.IsSelected` to identify the selected rows. In a three-row multiselect, Chromium 141 and the prepared ListView both reported the selected rows correctly and identified the grid as their selection container. The grid's separate `SelectionPattern.GetSelection()` call returned an empty array at every stage. Stock Slint's List returned the selected rows from that call, including both rows during multiple selection.

Run the pinned Chromium reference from the repository root after installing the reference dependencies. This opens an owned browser window and queries Windows UI Automation while the host sets the selection to empty, First, First and Third, then empty again. Copy retains keyboard focus. The JSON output includes the browser accessibility tree, provider identities, row states and the container's returned members.

```powershell
& ./tools/with-desktop.ps1 -Program (Get-Command node).Source -RequireQuotaGate -ArgumentList @(
    'reference/collections-capture.mjs', 'reference/artifacts/listview-uia', '--grid-uia'
)
```

The stock and extended `listview-grid-uia.ps1` runs described above apply the same provider check to the archived consumers. The headless `--grid-semantics` route remains available for browser tree comparisons. Windows table-header patterns and Linux table queries have their own tracking issues. [Windows Table and TableItem](https://github.com/recelilious/chrovelleaf/issues/568) · [Linux AT-SPI queries](https://github.com/recelilious/chrovelleaf/issues/560)

### Table interface comparison

Install the locked reference dependencies on Fedora with `npm ci --prefix reference` and run `reference/node_modules/.bin/playwright install chromium --no-shell`. Through `tools/with-linux.ps1 -Desktop`, run `python3 -B tools/collections/listview-table-atspi.py <wayland|x11> <browser.json>` against Chromium 141.0.7390.37. The driver uses the actual WSLg socket, an isolated accessibility bus, a 640 × 400 browser viewport and the public S2 ListView at 320 × 176 logical px.

Audit and stage the same Cargo archive for stock and prepared mode as in the grid comparison above. Build the separate Wayland and XWayland binaries. On each protocol, run the same Python probe with `--mode stock --client <binary>` or `--mode extended --client <binary>` and the corresponding output file. Compare the three receipts with `node tools/collections/compare-listview-table.mjs <browser.json> <stock.json> <extended.json>`. The comparison checks real bus queries, compact positions, changing coordinates, retired identities, genuine parent and child events and bounded lookups at one million rows. It also checks the ordinary list, command menu and TableView. Use a fresh prepared source directory on each host so that its overlay config contains that host's paths.

The archived prepared consumer on Fedora 44 matched Chromium on both WSLg protocols. Its Table reported 7 × 1 at the top, 6 × 1 at End and 0 × 0 when empty. A held cell kept its identity and reported its new position after a reorder. Removed or recycled-out cells retired. Fully clipped realized cells remained queryable, and `GetRowColumnSpan` returned the four integers read by libatspi. Stock exposed a list-box with no Table interface. The ordinary list and command menu kept their respective roles in both modes, and TableView kept its table role without gaining the Table interface.

Both native modes reached the millionth item with six realized delegates and 53 model reads on each protocol. Repeated provider queries added zero reads. The prepared grid emitted parent selection changes alongside row and checkbox state changes while Copy kept focus and Selection membership stayed empty. Replaying the ActionBar fixture with this provider also delivered the parent events while Orca retained Copy through clipping, reversal and held activation. The Table and TableCell comparison covered WSLg Wayland and XWayland. Standalone Linux and macOS remain untested. [ActionBar replay procedure](https://github.com/recelilious/chrovelleaf/blob/3f074468f17257841e66879736f0434140eb7905/docs/action-bar-grid-orca.md)

For container Selection calls, add `--selection-methods` to the browser, stock and prepared probes. Compare the three receipts for each protocol with `node tools/collections/compare-listview-selection-methods.mjs <browser.json> <stock.json> <extended.json>`. The comparison seeds both empty and populated selections, checks provider replies against current rows and focus, and verifies real host changes and native checkbox actions. The grid accessibility replay above covers keyboard activation of the row action with empty selection, reorder, removal and the million-row projection.

On WSLg Wayland, Chromium terminated a reference session during an invalid selected-member lookup. The comparison covers that invalid lookup on the prepared provider, which returned a null object. The normal host clear produced a parent event and both checkbox events in Chromium. Native also delivered the two row deselection events.

The XWayland selection run started with seven direct children on Chromium and three on the prepared grid. The comparison retains the measured bounds for each grid and checks identical inputs where the cases overlap. To check both viewport boundaries on the same inputs, run the Chromium and prepared probes with `--selection-boundaries` and append those two receipts to the comparator command in that order.

The prepared adapter carries a private ListView marker from Slint through AccessKit. The Selection hooks use that marker to distinguish ListView from an independent grid with one column. Stage `tools/collections/fixtures/listview-selection-scope` beside the archived `prepared/` directory and build it with the verified Cargo overlay for each protocol. Then run `python3 -B tools/collections/listview-selection-scope-atspi.py <wayland|x11> <client> <receipt.json>` through the desktop guard to verify the separate grid's membership and row mutations.

The reviewed archive passed ten focused ListView cases on each WSLg protocol. Nine matched the pinned browser receipts and the native-only invalid member query returned null. Copy held AT-SPI focus before and after every accepted request. The independent grid returned real member objects and its membership changed from one to two and back to one through its own Selection calls. The marked ListView continued to report zero members.

For a targeted replay, use `--selection-case METHOD INDEX SEED`, with `none` for the index of a bulk method and `empty` or `selected` for the initial seed. The earlier XWayland boundary replay exercised 16 identical requests at indices 2, 3, 6 and 7 with seven direct children in both providers. The focused checks and scope fixture ran on WSLg. Standalone Linux and macOS remain untested.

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

Stock UI Automation exposed a list named Files and four visible ListItems in the 10,000-row fixture. It reported Bravo disabled and Alpha selected through SelectionItemPattern. Invoking TogglePattern on the nested shared Checkbox named Select Alpha unchecked it and cleared the row selection. The ListItem did not expose InvokePattern. The browser exposed a grid with labeled rows, gridcells and selection checkboxes. The stock view updates a logical focus index. Moving that index does not expose a gridcell active descendant.

## WSLg evidence

Fedora Linux 44 on WSL2 kernel 6.6.114.1, WSLg 1.0.73, Rust 1.96.0, Slint 1.19.1 winit/software and locally installed Arial. The separate Wayland binary connected to `/run/user/1000/wayland-0` and configured an xdg_toplevel that committed a shared-memory frame. The separate X11 binary connected to `/tmp/.X11-unix/X0` and mapped an XWayland window. Both ran the same directed input and software snapshots as Windows. The later grid comparison measures the two providers separately.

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
- The native search data and the platform collator in Chromium can differ across locales and Unicode versions. The dependency-free fallback uses lowercase matching.
- With only disabled Bravo selected, Chromium initially focused the grid from the front and Foxtrot from the back. Native entry always skips disabled rows and keeps explicit host selection, even when filtered out. Highlight can select a remembered row when the host cleared selection outside the list. React Aria applies select-on-focus only when assigning fresh focus.
- The row model covers a single primary action. The reference also supports link routing, per-row menus, an action bar, drag and drop, and multiple independently focusable cell controls. These are outside the native model surface. Pointer long press and the reference's touch selection-mode switching have not been implemented.
- The viewport scrolls by touch and wheel through Slint Flickable. The native text renderer supplies wrapping and fallback font metrics. Pixel positions can differ within the same measured row. Native persistent scrollbar geometry, locale-specific browser line metrics, forced colors, and physical touch and trackpad sequences are unverified. The measured path has no dedicated accessibility or macOS comparison.
- Row surfaces change synchronously. The shared Checkbox supplies its own motion and reduced-motion behavior. Description color transition timing was not compared.
