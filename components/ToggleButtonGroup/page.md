# ToggleButtonGroup · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ToggleButtonGroup/

Group related commands in a toolbar or keep a selection visible with a toggle.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ToggleButtonGroup/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ToggleButtonGroup } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/actions/ui/action-palette.slint#L110-L115).

Slint example excerpt

```slint
single := ToggleButtonGroup {
    x: 342px; y: 205px; width: 252px; height: self.preferred-height;
    accessible-name: "Palette single"; selected-key: "pick";
    coarse-input: root.coarse; right-to-left: root.rtl; reduced-motion: root.reduced;
    items: [{key: "pick", text: "Pick"}, {key: "none", text: "Other"}];
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `selection-mode` | `ActionSelectionMode` | in |
| `disallow-empty-selection` | `bool` | in |
| `emphasized` | `bool` | in |
| `selected-keys` | `[string]` | in |
| `selection-changed` | `(string, bool)` | callback |
| `activated` | `(string)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/actions.md#public-controls) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/action-groups.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/actions/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/actions/ui/action-palette.slint#L103)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/actions.md#external-example-and-verification) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/actions.md#known-differences)

## Related imports

- [ActionBar](https://recelilious.github.io/chrovelleaf/components/ActionBar/)
- [ActionButton](https://recelilious.github.io/chrovelleaf/components/ActionButton/)
- [ActionButtonGroup](https://recelilious.github.io/chrovelleaf/components/ActionButtonGroup/)
- [ButtonGroup](https://recelilious.github.io/chrovelleaf/components/ButtonGroup/)
- [CloseButton](https://recelilious.github.io/chrovelleaf/components/CloseButton/)
- [Link](https://recelilious.github.io/chrovelleaf/components/Link/)
- [LinkButton](https://recelilious.github.io/chrovelleaf/components/LinkButton/)
- [SegmentedControl](https://recelilious.github.io/chrovelleaf/components/SegmentedControl/)
- [SegmentedControlItem](https://recelilious.github.io/chrovelleaf/components/SegmentedControlItem/)
- [ToggleButton](https://recelilious.github.io/chrovelleaf/components/ToggleButton/)
