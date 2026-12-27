# ImageCoordinator · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/ImageCoordinator/

Identify people and status, or reserve space while content loads.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ImageCoordinator/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ImageCoordinator } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/identity-matrix.slint#L133-L137).

Slint example excerpt

```slint
coordinator := ImageCoordinator {
    width: 0px; height: 0px;
    pending-count: (first.pending ? 1 : 0) + (second.pending ? 1 : 0)
        + (failed.pending ? 1 : 0) + (root.include-cancel ? 1 : 0);
}
```

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `pending-count` | `int` | in |
| `timeout` | `duration` | in |
| `loaded-all` | `bool` | out |
| `timed-out` | `bool` | out |
| `reveal-all` | `bool` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/identity.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/controls/identity-loading.slint)

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/consumer/ui/identity-matrix.slint#L133)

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
- [NotificationBadge](https://recelilious.github.io/chrovelleaf/components/NotificationBadge/)
- [Skeleton](https://recelilious.github.io/chrovelleaf/components/Skeleton/)
- [SkeletonCollection](https://recelilious.github.io/chrovelleaf/components/SkeletonCollection/)
- [StatusLight](https://recelilious.github.io/chrovelleaf/components/StatusLight/)
