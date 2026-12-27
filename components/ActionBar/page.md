# ActionBar · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/ActionBar/

Group related commands in a toolbar or keep a selection visible with a toggle.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ActionBar/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ActionBar } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/actions/ui/action-palette.slint#L130-L136).

Slint example excerpt

```slint
bar := ActionBar {
    y: 76px - self.height; width: 468px; height: self.preferred-height;
    emphasized: true; collection-hosted: true; selected-count: root.bar-count;
    coarse-input: root.coarse; right-to-left: root.rtl; reduced-motion: root.reduced;
    items: [{key: "copy", text: "Copy"}];
    activated(key) => { root.activate("bar:" + key); }
}
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[ActionItem]` | in |
| `selected-count` | `int` | in |
| `all-selected` | `bool` | in |
| `emphasized` | `bool` | in |
| `actions-label` | `string` | in |
| `clear-label` | `string` | in |
| `count-text` | `string` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `right-to-left` | `bool` | in |
| `font-family` | `string` | in |
| `collection-hosted` | `bool` | in |
| `shown` | `bool` | out |
| `presented` | `bool` | out |
| `displayed-count-text` | `string` | out |
| `collection-bottom-inset` | `length` | out |
| `activated` | `(string)` | callback |
| `clear-selection` | `()` | callback |
| `restore-focus` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/actions.md#public-controls) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/controls/action-bar.slint)

Use the [guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md#stock-modal-commands) to limit commands to the active modal layer.

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/actions/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/actions/ui/action-palette.slint#L130)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/actions.md#external-example-and-verification) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/actions.md#known-differences)

## Related imports

- [ActionButton](https://recelilious.github.io/chrovelleaf/components/ActionButton/)
- [ActionButtonGroup](https://recelilious.github.io/chrovelleaf/components/ActionButtonGroup/)
- [ButtonGroup](https://recelilious.github.io/chrovelleaf/components/ButtonGroup/)
- [CloseButton](https://recelilious.github.io/chrovelleaf/components/CloseButton/)
- [Link](https://recelilious.github.io/chrovelleaf/components/Link/)
- [LinkButton](https://recelilious.github.io/chrovelleaf/components/LinkButton/)
- [SegmentedControl](https://recelilious.github.io/chrovelleaf/components/SegmentedControl/)
- [SegmentedControlItem](https://recelilious.github.io/chrovelleaf/components/SegmentedControlItem/)
- [ToggleButton](https://recelilious.github.io/chrovelleaf/components/ToggleButton/)
- [ToggleButtonGroup](https://recelilious.github.io/chrovelleaf/components/ToggleButtonGroup/)
