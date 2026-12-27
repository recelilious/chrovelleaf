# Menu · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/Menu/

Present a list of commands or let people choose a value from a popup.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Menu/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Menu } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/menus-consumer/ui/layout.slint#L104-L104).

Slint example excerpt

```slint
following := Menu { rows: [{ key: "more", label: "More", enabled: true }]; }
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `rows` | `[MenuRow]` | in |
| `parent-key` | `string` | in |
| `query` | `string` | in |
| `branch-key` | `string` | in |
| `accessible-name` | `string` | in |
| `interactive` | `bool` | in |
| `hold-focus` | `bool` | in |
| `command-menu` | `bool` | in |
| `contain-tab` | `bool` | in |
| `cascade-pointer` | `bool` | in |
| `pointer-protected` | `bool` | in |
| `virtual-focus` | `bool` | in |
| `padded` | `bool` | in |
| `measure-content` | `bool` | in |
| `natural-width` | `length` | out |
| `loading` | `bool` | in |
| `progress-placeholder` | `bool` | in |
| `loading-more` | `bool` | in |
| `loading-reduced-motion` | `bool` | in |
| `loading-presented` | `bool` | in |
| `has-more` | `bool` | in |
| `load-generation` | `int` | in |
| `empty-label` | `string` | in |
| `loading-label` | `string` | in |
| `loading-more-label` | `string` | in |
| `wrap-navigation` | `bool` | in |
| `selection-mode` | `MenuSelectionMode` | in |
| `selected-key` | `string` | in-out |
| `selected-keys` | `[string]` | in-out |
| `focused-key` | `string` | in-out |
| `has-focus` | `bool` | out |
| `begin-mouse-drag` | `() -> bool` | callback |
| `move-mouse-drag` | `(length, length)` | callback |
| `end-mouse-drag` | `(length, length, bool)` | callback |
| `rows-height` | `length` | out |
| `displayed` | `[MenuRow]` | out |
| `action` | `(string)` | callback |
| `selection-changed` | `()` | callback |
| `committed` | `(string, string)` | callback |
| `branch-requested` | `(string, bool)` | callback |
| `branch-dismissed` | `(string)` | callback |
| `branch-hovered` | `(string)` | callback |
| `cancel-hover` | `(string)` | callback |
| `mouse-moved` | `(length, length)` | callback |
| `keyboard-used` | `()` | callback |
| `keyboard-navigated` | `(string)` | callback |
| `held-focus-lost` | `()` | callback |
| `focus-left` | `()` | callback |
| `close-requested` | `()` | callback |
| `back-requested` | `()` | callback |
| `tab-requested` | `()` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/menus-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/menus/menu.slint)

For stock Slint on Windows, see the opt-in [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/windows-host.md).

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/menus-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/menus-consumer/ui/command-menu-loading.slint#L55)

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
- [MenuItem](https://recelilious.github.io/chrovelleaf/components/MenuItem/)
- [MenuSection](https://recelilious.github.io/chrovelleaf/components/MenuSection/)
- [MenuTrigger](https://recelilious.github.io/chrovelleaf/components/MenuTrigger/)
- [Picker](https://recelilious.github.io/chrovelleaf/components/Picker/)
- [PickerItem](https://recelilious.github.io/chrovelleaf/components/PickerItem/)
- [PickerSection](https://recelilious.github.io/chrovelleaf/components/PickerSection/)
- [SubmenuTrigger](https://recelilious.github.io/chrovelleaf/components/SubmenuTrigger/)
- [UnavailableMenuItemTrigger](https://recelilious.github.io/chrovelleaf/components/UnavailableMenuItemTrigger/)
