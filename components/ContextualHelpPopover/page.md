# ContextualHelpPopover · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/ContextualHelpPopover/

Show contextual help or a dialog above the current view.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ContextualHelpPopover/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ContextualHelpPopover as PublicContextualHelpPopover } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/public-api.slint#L715-L717).

Slint example excerpt

```slint
PublicContextualHelpPopover {
    init => { root.mounted(9, "ContextualHelpPopover", ""); }
}
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `heading` | `string` | in |
| `size` | `PopoverSize` | in |
| `hide-arrow` | `bool` | in |
| `padded` | `bool` | in |
| `gap-offset` | `length` | in |
| `anchor` | `OverlayAnchor` | in |
| `placement` | `OverlayPlacement` | in |
| `alignment` | `OverlayAlignment` | in |
| `rtl` | `bool` | in |
| `should-flip` | `bool` | in |
| `container-padding` | `length` | in |
| `offset` | `length` | in |
| `cross-offset` | `length` | in |
| `requested-width` | `length` | in |
| `requested-height` | `length` | in |
| `resolved-placement` | `OverlayPlacement` | out |
| `open` | `bool` | in-out |
| `active-layer` | `bool` | in |
| `guard-actions` | `bool` | in |
| `dismiss-on-outside` | `bool` | in |
| `keyboard-dismiss-disabled` | `bool` | in |
| `dark` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `snap-transition` | `bool` | in |
| `animate-mounted-open` | `bool` | in |
| `accessible-name` | `string` | in |
| `description` | `string` | in |
| `open-changed` | `(bool)` | callback |
| `closed` | `(OverlayDismissReason)` | callback |
| `initial-focus` | `()` | callback |
| `first-focus` | `()` | callback |
| `last-focus` | `()` | callback |
| `restore-focus` | `()` | callback |
| `covered-focus-request` | `(OverlayFocusRequest)` | callback |
| `modal` | `bool` | in |
| `passive` | `bool` | in |
| `live-content-exit` | `bool` | in |
| `elevated` | `bool` | in |
| `panel-x` | `length` | in |
| `panel-y` | `length` | in |
| `panel-width` | `length` | in |
| `panel-height` | `length` | in |
| `panel-padding` | `length` | in |
| `panel-radius` | `length` | in |
| `panel-color` | `color` | in |
| `slide-x` | `length` | in |
| `slide-y` | `length` | in |
| `arrow-width` | `length` | in |
| `arrow-height` | `length` | in |
| `arrow-center` | `length` | in |
| `curved-arrow` | `bool` | in |
| `arrow-side` | `OverlayPlacement` | in |
| `arrow-fill` | `color` | in |
| `outline-width` | `length` | in |
| `outline-color` | `color` | in |
| `surface-bounds` | `OverlayAnchor` | out |
| `panel-block-padding` | `length` | in |
| `content-width` | `length` | out |
| `content-height` | `length` | out |
| `reset-scroll-on-open` | `bool` | in |
| `dialog-focused` | `bool` | out |
| `surface-opacity` | `float` | out |
| `interactive` | `bool` | out |
| `actions-enabled` | `bool` | out |
| `pointer-interactive` | `bool` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/overlays/popovers.slint)

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/overlays-fixture.slint#L332)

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
- [CustomDialog](https://recelilious.github.io/chrovelleaf/components/CustomDialog/)
- [Dialog](https://recelilious.github.io/chrovelleaf/components/Dialog/)
- [DialogContainer](https://recelilious.github.io/chrovelleaf/components/DialogContainer/)
- [DialogTrigger](https://recelilious.github.io/chrovelleaf/components/DialogTrigger/)
- [FullscreenDialog](https://recelilious.github.io/chrovelleaf/components/FullscreenDialog/)
- [Popover](https://recelilious.github.io/chrovelleaf/components/Popover/)
- [Tooltip](https://recelilious.github.io/chrovelleaf/components/Tooltip/)
- [TooltipTrigger](https://recelilious.github.io/chrovelleaf/components/TooltipTrigger/)
