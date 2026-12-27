# Breadcrumbs · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/Breadcrumbs/

Help people find a destination or work with a set of tags.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Breadcrumbs/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Breadcrumbs } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/breadcrumb-caption.slint#L44-L48).

Slint example excerpt

```slint
trail := Breadcrumbs {
    x: 0px; y: 0px; width: parent.width; height: self.preferred-height;
    items: root.crumbs; settings: root.environment; accessible-name: "Location";
    activated(key, target) => { root.activated(key, target); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[BreadcrumbData]` | in |
| `enabled` | `bool` | in |
| `initial-fonts-ready` | `bool` | in |
| `accessible-name` | `string` | in |
| `overflow-label` | `string` | in |
| `visible-count` | `int` | out |
| `overflow-count` | `int` | out |
| `overflow-open` | `bool` | out |
| `activated` | `(string, string)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/navigation-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/navigation/breadcrumbs.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/navigation/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/breadcrumb-caption.slint#L44)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/navigation-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/navigation-verification.md#known-differences)

## Related imports

- [Breadcrumb](https://recelilious.github.io/chrovelleaf/components/Breadcrumb/)
- [SideNav](https://recelilious.github.io/chrovelleaf/components/SideNav/)
- [SideNavHeader](https://recelilious.github.io/chrovelleaf/components/SideNavHeader/)
- [SideNavItem](https://recelilious.github.io/chrovelleaf/components/SideNavItem/)
- [SideNavItemContent](https://recelilious.github.io/chrovelleaf/components/SideNavItemContent/)
- [SideNavItemLink](https://recelilious.github.io/chrovelleaf/components/SideNavItemLink/)
- [SideNavPanel](https://recelilious.github.io/chrovelleaf/components/SideNavPanel/)
- [SideNavSection](https://recelilious.github.io/chrovelleaf/components/SideNavSection/)
- [Tag](https://recelilious.github.io/chrovelleaf/components/Tag/)
- [TagGroup](https://recelilious.github.io/chrovelleaf/components/TagGroup/)
