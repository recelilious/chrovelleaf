# Menus and pickers in a native consumer

Run the example from a checkout containing the menu and overlay exports.

```powershell
cargo run --locked --manifest-path examples/menus-consumer/Cargo.toml
```

Import the widgets from `@chrovelleaf` and use `chrovelleaf::library_paths()` in the application's build script. Register the exported `MenuLogic` callbacks once per Slint window. The example's `install_menu_logic` adapts its `MenuRow` model to the Rust navigation and filtering helpers. Navigation uses the shared collection controller. Applications can use `visible_rows_by` to plug in their locale's collation. The application owns its event loop and row data.

Import `MenuTriggerMode` to opt a command `MenuTrigger` into `trigger-mode: MenuTriggerMode.context-menu;` or `trigger-mode: MenuTriggerMode.long-press;`. Context menus open at the secondary release point or at the center of the focused trigger with Shift+F10 or the Menu key. Long-press menus open after a 500 ms hold or with Alt+Down, Alt+Up, Alt+Enter or Alt+Space. Ordinary press is the default.

`Menu` can sit directly in a normal layout. Place `MenuTrigger`, `ActionMenu`, `Picker` and `ComboBox` as window-sized siblings on the overlay plane and set their `trigger-x`, `trigger-y` and width. Open controls rise above closed siblings. `Autocomplete` uses the same anchor coordinates and keeps its suggestions inline. A `MenuTrigger` accepts decorative content in its trigger slot. An application can bind `open`, selection and query with `<=>`, handle the user callbacks, and focus another application surface from `restore-fallback` when the original trigger is removed or disabled.

Each `MenuRow` uses a stable, nonempty key. Set `enabled: true` on rows that accept interaction. A section row starts a group and its `parent-key` specifies the same panel as the grouped rows. Set the `parent-key` of a submenu's entries to the branch key. Use `MenuRowKind.unavailable` to open explanatory child rows while leaving the branch itself in keyboard traversal. The example demonstrates two descendant panels. `MenuItem`, `MenuSection`, `SubmenuTrigger`, `UnavailableMenuItemTrigger`, `PickerItem`, `PickerSection`, `ComboBoxItem` and `ComboBoxSection` can also be imported as visual delegates.

The default matching helpers use Unicode lowercase for substring filtering and prefix typeahead. The text input preserves the platform editing engine and guards list movement when preedit is nonempty. `composing` exposes the same guard to the host for backends that report composition separately. The public contract and per-platform observations describe the remaining differences. [Contract](menus-contract.md) · [Token mapping](menus-tokens.md)

The ComboBox input-method checks cover composition and option navigation as separate operations. [Native input method verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/native-ime-verification.md)

The overflow glyph uses circular primitives based on `icons/More.mjs` from the pinned `@react-spectrum/s2` package. The checkmark uses the project's existing licensed glyph. The menu chevron is a native line drawing. [Pinned spectrum license](../ui/generated/licenses/react-spectrum-s2.LICENSE) · [Artwork contracts](https://github.com/recelilious/chrovelleaf/blob/main/docs/artwork-contract.md)
