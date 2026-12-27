# TooltipTrigger · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/components/TooltipTrigger/

Show contextual help or a dialog above the current view.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TooltipTrigger/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TooltipTrigger as PublicTooltipTrigger } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/consumer/ui/public-api.slint#L779-L781).

Slint example excerpt

```slint
PublicTooltipTrigger {
    init => { root.mounted(9, "TooltipTrigger", ""); }
}
```

## API reference

Selected Slint declarations from Beta 1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `open` | `bool` | in-out |
| `trigger-enabled` | `bool` | in |
| `hovered` | `bool` | in |
| `focus-visible` | `bool` | in |
| `focus-only` | `bool` | in |
| `pressed` | `bool` | in |
| `close-on-press` | `bool` | in |
| `delay` | `duration` | in |
| `close-delay` | `duration` | in |
| `timing-id` | `int` | in |
| `timing` | `TooltipTimingState` | in-out |
| `showing` | `bool` | out |
| `skip-animation` | `bool` | out |
| `open-changed` | `(bool)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/overlays-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/ui/overlays/controls.slint)

## Run the example

From the root of the [Beta 1 source checkout](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/consumer/ui/overlay-parts.slint#L72)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/overlays.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/overlays.md#comparison-scope-and-known-differences)

## Related imports

- [AlertDialog](https://recelilious.github.io/chrovelleaf/components/AlertDialog/)
- [ContextualHelp](https://recelilious.github.io/chrovelleaf/components/ContextualHelp/)
- [ContextualHelpPopover](https://recelilious.github.io/chrovelleaf/components/ContextualHelpPopover/)
- [CustomDialog](https://recelilious.github.io/chrovelleaf/components/CustomDialog/)
- [Dialog](https://recelilious.github.io/chrovelleaf/components/Dialog/)
- [DialogContainer](https://recelilious.github.io/chrovelleaf/components/DialogContainer/)
- [DialogTrigger](https://recelilious.github.io/chrovelleaf/components/DialogTrigger/)
- [FullscreenDialog](https://recelilious.github.io/chrovelleaf/components/FullscreenDialog/)
- [Popover](https://recelilious.github.io/chrovelleaf/components/Popover/)
- [Tooltip](https://recelilious.github.io/chrovelleaf/components/Tooltip/)
