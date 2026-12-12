# ColorSwatchPicker keyboard navigation

## Contract

The pinned S2 1.8.2 wrapper in `src/ColorSwatchPicker.tsx` exposes `children`, `value`, `defaultValue`, `onChange`, `size`, `rounding`, `density`, style props and slots. It wraps each S2 `ColorSwatch` with an internal React Aria item and uses a wrapping flex grid. The S2 swatch API and `useWrapper` supply no item-disabled prop. React Aria Components 1.22.1 exposes `ColorSwatchPickerItem.isDisabled` and a grid or stack layout directly. Its `dist/private/ColorSwatchPicker.mjs` provides the hexa key to the collection, controls single selection by color, and forwards an item-disabled flag through `ListBoxItem` when the caller uses the public Aria item.

React Aria 3.53.1 `dist/private/selection/ListKeyboardDelegate.mjs` and `useSelectableCollection.mjs` use actual row and column coordinates. Inline arrows follow collection order across rows and reverse direction in RTL. They stop at the collection endpoints. Up and Down move within the same column, skipping disabled items in that column. Focus stays put when the next or previous compatible row has no eligible item in the column and no farther row supplies one. Home and End focus the first and last eligible options. Page Up and Page Down do the same in the fitted, non-scrolling picker. Navigation moves focus alone.

The picker takes one Tab stop. The first entry prefers the selected eligible item or the first eligible item if needed. On later Tab or Shift+Tab re-entry, return to the last eligible focused key. A host update to selection does not move current focus. Slint's public `focused-key` reports the item that currently owns keyboard focus and clears when focus leaves the picker.

The wrapped items select on Space or Enter keydown, as supplied by `dist/private/selection/useSelectableItem.mjs`. A keyup and reactivation of the current selection produce no selection request. In the controlled browser fixture, the callback sees the previous DOM selection before the host accepts or rejects the candidate. Chrovelleaf assigns `selected-key` before `selection-changed`, so the callback can inspect the proposed key and the host can restore its authoritative selection synchronously. A host selection assignment produces no selection callback. Disabled native entries remain unavailable to keyboard navigation and activation. Stable native item keys support the independent selection of swatches whose colors match.

## Unchanged package baseline

The independent reference used Chromium 141.0.7390.37 and the workspace's locked S2, React Aria Components, React Aria and React Stately packages. The packaged Windows client used the unmodified source from `2f588d911955c28a6dae6c52a6d5807d35f352da`, archive SHA-256 `961ecbb0312b558e6cd7a6466382090f9e94c104bb994fc75f2364810e8671df`. The consumer imported the picker through the crate's public Slint entry point and sent targeted keyboard events.

The ordinary S2 cases used 3 and 4 columns of 32 px swatches with a 4 px gap, and final rows of one or two items. Both implementations crossed row boundaries horizontally and kept focus in place above an empty column. The two disabled cells were tested using the public React Aria item API with the same wrapping geometry, and both implementations matched the column skipping.

The unmodified native package differed from the pinned reference on 24 transitions across the eight comparable profiles. Page Down was ignored, Tab or Shift+Tab re-entry restored the selected item instead of the last focused item, and Enter and Space requested selection on release. The reference's authored duplicate-color case exposed one option in Chromium, using the last authored swatch and the shared hexa key. Native duplicate keys remain an independently tested extension.
