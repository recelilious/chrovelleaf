# SegmentedControl · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/SegmentedControl/

Group related commands in a toolbar or keep a selection visible with a toggle.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/SegmentedControl/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { SegmentedControl } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/actions/ui/action-palette.slint#L116-L122).

Slint example excerpt

```slint
segments := SegmentedControl {
    x: 20px; y: 264px; width: 300px; height: self.preferred-height; justified: true;
    accessible-name: "Palette segments"; selected-key <=> root.segment-key;
    coarse-input: root.coarse; right-to-left: root.rtl; reduced-motion: root.reduced;
    items: [{key: "off", text: "Off", disabled: true}, {key: "few", text: "Few"}, {key: "many", text: "More"}];
    selection-changed(key) => { root.activate("segment:" + key); }
}
```

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `selection-changed` | `(string)` | callback |
| `items` | `[ActionItem]` | in |
| `accessible-name` | `string` | in |
| `size` | `ActionSize` | in |
| `density` | `ActionDensity` | in |
| `orientation` | `ActionOrientation` | in |
| `justified` | `bool` | in |
| `quiet` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `right-to-left` | `bool` | in |
| `font-family` | `string` | in |
| `static-color` | `StaticColor` | in |
| `container-color` | `color` | in |
| `kind` | `ActionGroupKind` | in |
| `emphasize-selection` | `bool` | in |
| `keep-selection` | `bool` | in |
| `current-selection` | `string` | in-out |
| `multiple-selection` | `[string]` | in |
| `focused-key` | `string` | out |
| `triggered` | `(string)` | callback |
| `propose-selection` | `(string, bool)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/actions.md#public-controls) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/action-groups.slint)

Use segments to switch views and a radio group to choose one permission. [Try both with the keyboard](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/two-files/choices.md)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/actions/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/actions/ui/action-palette.slint#L116)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/actions.md#external-example-and-verification) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/actions.md#known-differences)

## Related imports

- [ActionBar](https://recelilious.github.io/chrovelleaf/components/ActionBar/)
- [ActionButton](https://recelilious.github.io/chrovelleaf/components/ActionButton/)
- [ActionButtonGroup](https://recelilious.github.io/chrovelleaf/components/ActionButtonGroup/)
- [ButtonGroup](https://recelilious.github.io/chrovelleaf/components/ButtonGroup/)
- [CloseButton](https://recelilious.github.io/chrovelleaf/components/CloseButton/)
- [Link](https://recelilious.github.io/chrovelleaf/components/Link/)
- [LinkButton](https://recelilious.github.io/chrovelleaf/components/LinkButton/)
- [SegmentedControlItem](https://recelilious.github.io/chrovelleaf/components/SegmentedControlItem/)
- [ToggleButton](https://recelilious.github.io/chrovelleaf/components/ToggleButton/)
- [ToggleButtonGroup](https://recelilious.github.io/chrovelleaf/components/ToggleButtonGroup/)
