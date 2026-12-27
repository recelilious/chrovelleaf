# DialogTrigger · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/DialogTrigger/

Show contextual help or a dialog above the current view.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DialogTrigger/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DialogTrigger } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/overlays-fixture.slint#L225-L229).

Slint example excerpt

```slint
first := DialogTrigger {
    label: "Done";
    enabled: parent.visible && root.first-enabled && root.dialog-open && !root.nested-open;
    open-changed(open) => { if (open) { dialog.dismiss(); self.open = false; } }
}
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `label` | `string` | in |
| `open` | `bool` | in-out |
| `anchor` | `OverlayAnchor` | out |
| `open-changed` | `(bool)` | callback |
| `text` | `string` | in |
| `icon` | `image` | in |
| `size` | `ControlSize` | in |
| `variant` | `ButtonVariant` | in |
| `fill-style` | `ButtonFillStyle` | in |
| `static-color` | `StaticColor` | in |
| `container-color` | `color` | in |
| `pending-label` | `string` | in |
| `right-to-left` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `font-family` | `string` | in |
| `forced-colors` | `bool` | in |
| `forced-color-palette` | `ButtonForcedColors` | in |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/overlays/controls.slint)

Use the [guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md#stock-modal-commands) to limit commands to the active modal layer.

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/overlay-parts.slint#L62)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md#comparison-scope-and-known-differences)

## Related imports

- [AlertDialog](https://recelilious.github.io/chrovelleaf/components/AlertDialog/)
- [ContextualHelp](https://recelilious.github.io/chrovelleaf/components/ContextualHelp/)
- [ContextualHelpPopover](https://recelilious.github.io/chrovelleaf/components/ContextualHelpPopover/)
- [CustomDialog](https://recelilious.github.io/chrovelleaf/components/CustomDialog/)
- [Dialog](https://recelilious.github.io/chrovelleaf/components/Dialog/)
- [DialogContainer](https://recelilious.github.io/chrovelleaf/components/DialogContainer/)
- [FullscreenDialog](https://recelilious.github.io/chrovelleaf/components/FullscreenDialog/)
- [Popover](https://recelilious.github.io/chrovelleaf/components/Popover/)
- [Tooltip](https://recelilious.github.io/chrovelleaf/components/Tooltip/)
- [TooltipTrigger](https://recelilious.github.io/chrovelleaf/components/TooltipTrigger/)
