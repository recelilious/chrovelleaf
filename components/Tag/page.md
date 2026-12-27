# Tag · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/components/Tag/

Help people find a destination or work with a set of tags.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Tag/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Tag } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Beta 2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `item` | `TagData` | in |
| `selected` | `bool` | in |
| `selectable` | `bool` | in |
| `emphasized` | `bool` | in |
| `removable` | `bool` | in |
| `collection-managed` | `bool` | in |
| `keyboard-focused` | `bool` | in |
| `remove-label` | `string` | in |
| `measured-width` | `length` | out |
| `activated` | `()` | callback |
| `remove-requested` | `()` | callback |
| `settings` | `ContentSettings` | in |
| `size` | `ControlSize` | in |
| `rtl` | `bool` | out |
| `density` | `float` | out |
| `metrics` | `ButtonMetrics` | out |
| `ink` | `color` | out |
| `subdued` | `color` | out |
| `disabled-ink` | `color` | out |
| `hover-ink` | `color` | out |
| `ring` | `color` | out |
| `transition` | `duration` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/navigation-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/ui/navigation/tags.slint)

## Run the example

From the root of the [Beta 2 source checkout](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/navigation/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/navigation)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/navigation-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/navigation-verification.md#known-differences)

## Related imports

- [Breadcrumb](https://recelilious.github.io/chrovelleaf/components/Breadcrumb/)
- [Breadcrumbs](https://recelilious.github.io/chrovelleaf/components/Breadcrumbs/)
- [SideNav](https://recelilious.github.io/chrovelleaf/components/SideNav/)
- [SideNavHeader](https://recelilious.github.io/chrovelleaf/components/SideNavHeader/)
- [SideNavItem](https://recelilious.github.io/chrovelleaf/components/SideNavItem/)
- [SideNavItemContent](https://recelilious.github.io/chrovelleaf/components/SideNavItemContent/)
- [SideNavItemLink](https://recelilious.github.io/chrovelleaf/components/SideNavItemLink/)
- [SideNavPanel](https://recelilious.github.io/chrovelleaf/components/SideNavPanel/)
- [SideNavSection](https://recelilious.github.io/chrovelleaf/components/SideNavSection/)
- [TagGroup](https://recelilious.github.io/chrovelleaf/components/TagGroup/)
