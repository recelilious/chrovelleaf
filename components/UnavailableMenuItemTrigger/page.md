# UnavailableMenuItemTrigger · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/UnavailableMenuItemTrigger/

Present a list of commands or let people choose a value from a popup.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/UnavailableMenuItemTrigger/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { UnavailableMenuItemTrigger } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/menus-consumer/ui/main.slint#L228-L234).

Slint example excerpt

```slint
part-unavailable := UnavailableMenuItemTrigger {
    visible: !root.geometry-mode;
    z: root.capture-parts ? 5 : 0;
    x: 260px; y: 364px; width: 168px; height: self.min-height;
    row-data: { label: "Export", enabled: true }; active: true; focus-visible: true;
    unavailable: true;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `label` | `string` | in |
| `separated` | `bool` | in |
| `label-width` | `length` | out |
| `row-data` | `MenuRow` | in |
| `active` | `bool` | in |
| `focus-visible` | `bool` | in |
| `selected` | `bool` | in |
| `selectable` | `bool` | in |
| `expanded` | `bool` | in |
| `logical-index` | `int` | in |
| `command-role` | `int` | in |
| `virtual-active` | `bool` | in |
| `interactive` | `bool` | in |
| `branch` | `bool` | in |
| `unavailable` | `bool` | in |
| `measure-content` | `bool` | in |
| `label-line-height-factor` | `float` | in |
| `description-line-height-factor` | `float` | in |
| `shared-indicator` | `length` | in |
| `shared-icon` | `length` | in |
| `shared-shortcut` | `length` | in |
| `shared-branch` | `length` | in |
| `measurement` | `MenuRowMeasure` | out |
| `measured-height` | `length` | out |
| `hovered` | `bool` | out |
| `activated` | `()` | callback |
| `activate-accessibly` | `()` | callback |
| `dismiss-branch` | `()` | callback |
| `hover-changed` | `(bool)` | callback |
| `mouse-moved` | `(length, length)` | callback |
| `begin-mouse-drag` | `() -> bool` | callback |
| `move-mouse-drag` | `(length, length)` | callback |
| `end-mouse-drag` | `(length, length, bool)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/menus-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/menus/items.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/menus-consumer/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/menus-consumer/ui/main.slint#L228)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/menus-verification.md#reproduce) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/menus-verification.md#known-differences)

## Related imports

- [ActionMenu](https://recelilious.github.io/chrovelleaf/components/ActionMenu/)
- [Autocomplete](https://recelilious.github.io/chrovelleaf/components/Autocomplete/)
- [ComboBox](https://recelilious.github.io/chrovelleaf/components/ComboBox/)
- [ComboBoxItem](https://recelilious.github.io/chrovelleaf/components/ComboBoxItem/)
- [ComboBoxSection](https://recelilious.github.io/chrovelleaf/components/ComboBoxSection/)
- [Menu](https://recelilious.github.io/chrovelleaf/components/Menu/)
- [MenuItem](https://recelilious.github.io/chrovelleaf/components/MenuItem/)
- [MenuSection](https://recelilious.github.io/chrovelleaf/components/MenuSection/)
- [MenuTrigger](https://recelilious.github.io/chrovelleaf/components/MenuTrigger/)
- [Picker](https://recelilious.github.io/chrovelleaf/components/Picker/)
- [PickerItem](https://recelilious.github.io/chrovelleaf/components/PickerItem/)
- [PickerSection](https://recelilious.github.io/chrovelleaf/components/PickerSection/)
- [SubmenuTrigger](https://recelilious.github.io/chrovelleaf/components/SubmenuTrigger/)
