# SideNav · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/SideNav/

Help people find a destination or work with a set of tags.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/SideNav/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { SideNav } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/panel-motion.slint#L35-L44).

Slint example excerpt

```slint
nav := SideNav {
    items: root.rows;
    expanded-keys: ["reports"];
    selected-route: root.route;
    accessible-name: "Workspace";
    in-panel: true;
    rail: panel.content-collapsed;
    settings: root.environment;
    activated(_, target) => { root.route = target; root.route-activations += 1; }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[SideNavData]` | in |
| `expanded-keys` | `[string]` | in |
| `selected-route` | `string` | in |
| `accessible-name` | `string` | in |
| `rail` | `bool` | in |
| `in-panel` | `bool` | in |
| `model-revision` | `int` | in |
| `focused-key` | `string` | out |
| `visible-count` | `int` | out |
| `activated` | `(string, string)` | callback |
| `expanded-changed` | `([string])` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/navigation-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/navigation/side-nav.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/navigation/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/main.slint#L91)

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
- [Breadcrumbs](https://recelilious.github.io/chrovelleaf/components/Breadcrumbs/)
- [SideNavHeader](https://recelilious.github.io/chrovelleaf/components/SideNavHeader/)
- [SideNavItem](https://recelilious.github.io/chrovelleaf/components/SideNavItem/)
- [SideNavItemContent](https://recelilious.github.io/chrovelleaf/components/SideNavItemContent/)
- [SideNavItemLink](https://recelilious.github.io/chrovelleaf/components/SideNavItemLink/)
- [SideNavPanel](https://recelilious.github.io/chrovelleaf/components/SideNavPanel/)
- [SideNavSection](https://recelilious.github.io/chrovelleaf/components/SideNavSection/)
- [Tag](https://recelilious.github.io/chrovelleaf/components/Tag/)
- [TagGroup](https://recelilious.github.io/chrovelleaf/components/TagGroup/)
