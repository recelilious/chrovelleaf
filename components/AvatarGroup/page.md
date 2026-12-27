# AvatarGroup · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/AvatarGroup/

Identify people and status, or reserve space while content loads.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/AvatarGroup/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { AvatarGroup } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/identity-matrix.slint#L85-L89).

Slint example excerpt

```slint
AvatarGroup {
    x: 400px; y: 20px; width: self.preferred-width; height: self.preferred-height;
    settings: rtl.settings; label: "Team";
    avatars: group.avatars;
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `avatars` | `[AvatarEntry]` | in |
| `label` | `string` | in |
| `size` | `length` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/identity.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/identity-display.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/consumer/ui/identity-matrix.slint#L78)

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
- [Badge](https://recelilious.github.io/chrovelleaf/components/Badge/)
- [IllustratedMessage](https://recelilious.github.io/chrovelleaf/components/IllustratedMessage/)
- [Image](https://recelilious.github.io/chrovelleaf/components/Image/)
- [ImageCoordinator](https://recelilious.github.io/chrovelleaf/components/ImageCoordinator/)
- [NotificationBadge](https://recelilious.github.io/chrovelleaf/components/NotificationBadge/)
- [Skeleton](https://recelilious.github.io/chrovelleaf/components/Skeleton/)
- [SkeletonCollection](https://recelilious.github.io/chrovelleaf/components/SkeletonCollection/)
- [StatusLight](https://recelilious.github.io/chrovelleaf/components/StatusLight/)
