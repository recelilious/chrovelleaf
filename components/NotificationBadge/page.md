# NotificationBadge · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/NotificationBadge/

Identify people and status, or reserve space while content loads.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/NotificationBadge/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { NotificationBadge } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/identity-matrix.slint#L116-L116).

Slint example excerpt

```slint
NotificationBadge { x: 20px; y: 272px; settings: theme.settings; }
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `settings` | `ContentSettings` | in |
| `size` | `ControlSize` | in |
| `value` | `int` | in |
| `enabled` | `bool` | in |
| `static-color` | `StaticColor` | in |
| `indicator-label` | `string` | in |
| `formatted-count` | `string` | in |
| `accessible-name` | `string` | in |
| `valid-value` | `bool` | out |
| `display-text` | `string` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/identity.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/controls/identity-notification.slint)

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/identity-matrix.slint#L116)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/identity-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/identity-verification.md#observations-and-limits)

## Related imports

- [Avatar](https://recelilious.github.io/chrovelleaf/components/Avatar/)
- [AvatarGroup](https://recelilious.github.io/chrovelleaf/components/AvatarGroup/)
- [Badge](https://recelilious.github.io/chrovelleaf/components/Badge/)
- [IllustratedMessage](https://recelilious.github.io/chrovelleaf/components/IllustratedMessage/)
- [Image](https://recelilious.github.io/chrovelleaf/components/Image/)
- [ImageCoordinator](https://recelilious.github.io/chrovelleaf/components/ImageCoordinator/)
- [Skeleton](https://recelilious.github.io/chrovelleaf/components/Skeleton/)
- [SkeletonCollection](https://recelilious.github.io/chrovelleaf/components/SkeletonCollection/)
- [StatusLight](https://recelilious.github.io/chrovelleaf/components/StatusLight/)
