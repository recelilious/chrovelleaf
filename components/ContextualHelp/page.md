# ContextualHelp · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ContextualHelp/

Show contextual help or a dialog above the current view.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ContextualHelp/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ContextualHelp as PublicContextualHelp } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/public-api.slint#L707-L709).

Slint example excerpt

```slint
PublicContextualHelp {
    init => { root.mounted(9, "ContextualHelp", ""); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `open` | `bool` | in-out |
| `active-layer` | `bool` | in |
| `enabled` | `bool` | in |
| `variant` | `ContextualHelpVariant` | in |
| `size` | `ContextualHelpSize` | in |
| `trigger-label` | `string` | in |
| `heading` | `string` | in |
| `trigger-x` | `length` | in |
| `trigger-y` | `length` | in |
| `placement` | `OverlayPlacement` | in |
| `alignment` | `OverlayAlignment` | in |
| `rtl` | `bool` | in |
| `should-flip` | `bool` | in |
| `container-padding` | `length` | in |
| `offset` | `length` | in |
| `cross-offset` | `length` | in |
| `dark` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `anchor` | `OverlayAnchor` | out |
| `surface-bounds` | `OverlayAnchor` | out |
| `trigger-focused` | `bool` | out |
| `open-changed` | `(bool)` | callback |
| `closed` | `(OverlayDismissReason)` | callback |
| `focus-content-first` | `()` | callback |
| `focus-content-last` | `()` | callback |
| `restore-fallback` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/overlays-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/overlays/popovers.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/overlays-fixture.slint#L340)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/overlays.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/overlays.md#comparison-scope-and-known-differences)

## Related imports

- [AlertDialog](https://recelilious.github.io/chrovelleaf/components/AlertDialog/)
- [ContextualHelpPopover](https://recelilious.github.io/chrovelleaf/components/ContextualHelpPopover/)
- [CustomDialog](https://recelilious.github.io/chrovelleaf/components/CustomDialog/)
- [Dialog](https://recelilious.github.io/chrovelleaf/components/Dialog/)
- [DialogContainer](https://recelilious.github.io/chrovelleaf/components/DialogContainer/)
- [DialogTrigger](https://recelilious.github.io/chrovelleaf/components/DialogTrigger/)
- [FullscreenDialog](https://recelilious.github.io/chrovelleaf/components/FullscreenDialog/)
- [Popover](https://recelilious.github.io/chrovelleaf/components/Popover/)
- [Tooltip](https://recelilious.github.io/chrovelleaf/components/Tooltip/)
- [TooltipTrigger](https://recelilious.github.io/chrovelleaf/components/TooltipTrigger/)
