# Badge · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Badge/

Identify people and status, or reserve space while content loads.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Badge/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Badge } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/identity-matrix.slint#L95-L98).

Slint example excerpt

```slint
wrap-badge := Badge {
    x: 20px; y: 165px; width: 68px; height: self.preferred-height;
    settings: theme.settings; text: "Wrap this label"; variant: informative; fill-style: outline;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `text` | `string` | in |
| `accessible-name` | `string` | in |
| `icon` | `image` | in |
| `tint-icon` | `bool` | in |
| `size` | `ControlSize` | in |
| `variant` | `BadgeVariant` | in |
| `fill-style` | `BadgeFillStyle` | in |
| `overflow-mode` | `BadgeOverflowMode` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/identity.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/identity-display.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/identity-matrix.slint#L95)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/identity-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/identity-verification.md#observations-and-limits)

## Related imports

- [Avatar](https://recelilious.github.io/chrovelleaf/components/Avatar/)
- [AvatarGroup](https://recelilious.github.io/chrovelleaf/components/AvatarGroup/)
- [IllustratedMessage](https://recelilious.github.io/chrovelleaf/components/IllustratedMessage/)
- [Image](https://recelilious.github.io/chrovelleaf/components/Image/)
- [ImageCoordinator](https://recelilious.github.io/chrovelleaf/components/ImageCoordinator/)
- [NotificationBadge](https://recelilious.github.io/chrovelleaf/components/NotificationBadge/)
- [Skeleton](https://recelilious.github.io/chrovelleaf/components/Skeleton/)
- [SkeletonCollection](https://recelilious.github.io/chrovelleaf/components/SkeletonCollection/)
- [StatusLight](https://recelilious.github.io/chrovelleaf/components/StatusLight/)
