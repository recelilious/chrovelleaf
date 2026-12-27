# MenuTrigger · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/MenuTrigger/

Present a list of commands or let people choose a value from a popup.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/MenuTrigger/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { MenuTrigger } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/menus-consumer/ui/accessibility.slint#L47-L52).

Slint example excerpt

```slint
MenuTrigger {
    trigger-x: 14px; trigger-y: 220px; trigger-width: 155px;
    trigger-text: "Disabled actions";
    enabled: false;
    rows: [{ key: "never", label: "Disabled-only row", enabled: true }];
}
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `rows` | `[MenuRow]` | in |
| `trigger-text` | `string` | in |
| `accessible-name` | `string` | in |
| `empty-label` | `string` | in |
| `loading-label` | `string` | in |
| `loading` | `bool` | in |
| `enabled` | `bool` | in |
| `trigger-mode` | `MenuTriggerMode` | in |
| `quiet` | `bool` | in |
| `trigger-x` | `length` | in |
| `trigger-y` | `length` | in |
| `trigger-width` | `length` | in |
| `trigger-height` | `length` | in |
| `menu-width` | `length` | in |
| `max-menu-height` | `length` | in |
| `popup-viewport` | `OverlayAnchor` | in |
| `menu-size` | `ControlSize` | in |
| `alignment` | `OverlayAlignment` | in |
| `placement` | `OverlayPlacement` | in |
| `should-flip` | `bool` | in |
| `gap` | `length` | in |
| `close-on-select` | `MenuClosePolicy` | in |
| `selection-mode` | `MenuSelectionMode` | in |
| `selected-key` | `string` | in-out |
| `selected-keys` | `[string]` | in-out |
| `open` | `bool` | in-out |
| `popup-bounds` | `OverlayAnchor` | out |
| `submenu-bounds` | `OverlayAnchor` | out |
| `focused-key` | `string` | out |
| `trigger-focused` | `bool` | out |
| `open-changed` | `(bool)` | callback |
| `action` | `(string)` | callback |
| `selection-changed` | `()` | callback |
| `restore-fallback` | `()` | callback |
| `overflow-glyph` | `bool` | in |
| `option-trigger` | `bool` | in |
| `editable` | `bool` | in |
| `inline` | `bool` | in |
| `required` | `bool` | in |
| `invalid` | `bool` | in |
| `label` | `string` | in |
| `description` | `string` | in |
| `error-message` | `string` | in |
| `placeholder` | `string` | in |
| `label-position` | `MenuLabelPosition` | in |
| `open-mode` | `ComboBoxOpenMode` | in |
| `allows-custom-value` | `bool` | in |
| `disable-auto-focus-first` | `bool` | in |
| `composing` | `bool` | in |
| `loading-state` | `MenuLoadingState` | in |
| `loading-reduced-motion` | `bool` | in |
| `loading-more-label` | `string` | in |
| `presented` | `bool` | in |
| `has-more` | `bool` | in |
| `load-generation` | `int` | in |
| `query` | `string` | in-out |
| `field-loading` | `bool` | out |
| `edited` | `(string)` | callback |
| `accepted` | `(string)` | callback |
| `load-more` | `()` | callback |
| `size` | `ControlSize` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `rtl` | `bool` | in |
| `control-height` | `length` | out |
| `font-size` | `length` | out |
| `foreground` | `color` | out |
| `subdued` | `color` | out |
| `disabled-color` | `color` | out |
| `outline-color` | `color` | out |
| `resting-color` | `color` | out |
| `active-color` | `color` | out |
| `invalid-color` | `color` | out |
| `border-color-token` | `color` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/menus-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/menus/trigger.slint)

For stock Slint on Windows, see the opt-in [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/windows-host.md).

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/menus-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/menus-consumer/ui/accessibility.slint#L33)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/menus-verification.md#reproduce) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/menus-verification.md#known-differences)

## Related imports

- [ActionMenu](https://recelilious.github.io/chrovelleaf/components/ActionMenu/)
- [Autocomplete](https://recelilious.github.io/chrovelleaf/components/Autocomplete/)
- [ComboBox](https://recelilious.github.io/chrovelleaf/components/ComboBox/)
- [ComboBoxItem](https://recelilious.github.io/chrovelleaf/components/ComboBoxItem/)
- [ComboBoxSection](https://recelilious.github.io/chrovelleaf/components/ComboBoxSection/)
- [Menu](https://recelilious.github.io/chrovelleaf/components/Menu/)
- [MenuItem](https://recelilious.github.io/chrovelleaf/components/MenuItem/)
- [MenuSection](https://recelilious.github.io/chrovelleaf/components/MenuSection/)
- [Picker](https://recelilious.github.io/chrovelleaf/components/Picker/)
- [PickerItem](https://recelilious.github.io/chrovelleaf/components/PickerItem/)
- [PickerSection](https://recelilious.github.io/chrovelleaf/components/PickerSection/)
- [SubmenuTrigger](https://recelilious.github.io/chrovelleaf/components/SubmenuTrigger/)
- [UnavailableMenuItemTrigger](https://recelilious.github.io/chrovelleaf/components/UnavailableMenuItemTrigger/)
