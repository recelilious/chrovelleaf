# CloseButton · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/CloseButton/

Group related commands in a toolbar or keep a selection visible with a toggle.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/CloseButton/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { CloseButton } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/actions/ui/action-palette.slint#L76-L79).

Slint example excerpt

```slint
close := CloseButton {
    x: 418px; y: 26px; width: self.preferred-width; height: self.preferred-height;
    coarse-input: root.coarse; reduced-motion: root.reduced;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `size` | `ControlSize` | in |
| `0` | `bool> system-canvas-present: ChrovelleafTheme.canvas.alpha ` | in |
| `static-color` | `StaticColor` | in |
| `container-color` | `color` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `right-to-left` | `bool` | in |
| `font-family` | `string` | in |
| `palette` | `ActionPalette` | out |
| `has-static-color` | `bool` | out |
| `overlay-ink` | `color` | out |
| `ring-color` | `color` | out |
| `transition-duration` | `duration` | out |
| `active` | `bool` | out |
| `scale` | `float` | out |
| `accessible-name` | `string` | in |
| `enabled` | `bool` | in |
| `pointer-enabled` | `bool` | in |
| `pending` | `bool` | in |
| `accepts-space` | `bool` | in |
| `handles-activation-keys` | `bool` | in |
| `tab-stop` | `bool` | in |
| `focus-on-press` | `bool` | in |
| `keyboard-start-activated` | `bool` | in |
| `mouse-start-activated` | `bool` | in |
| `track-mouse-grab` | `bool` | in |
| `mouse-grab-started` | `()` | callback |
| `mouse-grab-moved` | `(length, length)` | callback |
| `mouse-grab-ended` | `(length, length, bool)` | callback |
| `pressed` | `bool` | out |
| `hovered` | `bool` | out |
| `focus-visible` | `bool` | out |
| `has-focus` | `bool` | out |
| `focused` | `bool` | out |
| `committing` | `(KeyboardModifiers)` | callback |
| `activated` | `()` | callback |
| `focus-updated` | `(bool)` | callback |
| `unhandled-key` | `(KeyEvent) -> EventResult` | callback |
| `accepts-press` | `bool` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/actions.md#public-controls) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/action-buttons.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/actions/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/actions/ui/action-palette.slint#L76)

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
- [Link](https://recelilious.github.io/chrovelleaf/components/Link/)
- [LinkButton](https://recelilious.github.io/chrovelleaf/components/LinkButton/)
- [SegmentedControl](https://recelilious.github.io/chrovelleaf/components/SegmentedControl/)
- [SegmentedControlItem](https://recelilious.github.io/chrovelleaf/components/SegmentedControlItem/)
- [ToggleButton](https://recelilious.github.io/chrovelleaf/components/ToggleButton/)
- [ToggleButtonGroup](https://recelilious.github.io/chrovelleaf/components/ToggleButtonGroup/)
