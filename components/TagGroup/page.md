# TagGroup · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/TagGroup/

Help people find a destination or work with a set of tags.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/TagGroup/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { TagGroup } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/printable-keys.slint#L55-L68).

Slint example excerpt

```slint
group := TagGroup {
    x: 16px; y: 16px; width: 400px; height: self.preferred-height;
    visible: !root.side;
    items: root.tags; measurements: root.measured;
    settings: root.environment;
    removable: root.removable;
    selected-keys: root.selection;
    selection-mode: single;
    accessible-name: "Labels";
    selection-changed(keys) => { root.selection = keys; root.selected(keys); }
    activated(_, target) => { root.routed(target); }
    remove-requested(keys) => { root.removed(keys); }
    tag-measured(key, width) => { root.measured-tag(key, width); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `items` | `[TagData]` | in |
| `measurements` | `[TagMeasure]` | in |
| `selected-keys` | `[string]` | in |
| `selection-mode` | `TagSelectionMode` | in |
| `removable` | `bool` | in |
| `emphasized` | `bool` | in |
| `label` | `string` | in |
| `accessible-name` | `string` | in |
| `description` | `string` | in |
| `invalid` | `bool` | in |
| `error-message` | `string` | in |
| `max-rows` | `int` | in |
| `empty-text` | `string` | in |
| `show-less-label` | `string` | in |
| `show-all-label` | `string` | in |
| `group-action-label` | `string` | in |
| `expanded` | `bool` | in-out |
| `visible-count` | `int` | out |
| `hidden-count` | `int` | out |
| `focused-key` | `string` | out |
| `selection-changed` | `([string])` | callback |
| `activated` | `(string, string)` | callback |
| `remove-requested` | `([string])` | callback |
| `group-action` | `()` | callback |
| `tag-measured` | `(string, length)` | callback |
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

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/navigation-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/navigation/tags.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/navigation/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/navigation/ui/main.slint#L103)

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
- [SideNav](https://recelilious.github.io/chrovelleaf/components/SideNav/)
- [SideNavHeader](https://recelilious.github.io/chrovelleaf/components/SideNavHeader/)
- [SideNavItem](https://recelilious.github.io/chrovelleaf/components/SideNavItem/)
- [SideNavItemContent](https://recelilious.github.io/chrovelleaf/components/SideNavItemContent/)
- [SideNavItemLink](https://recelilious.github.io/chrovelleaf/components/SideNavItemLink/)
- [SideNavPanel](https://recelilious.github.io/chrovelleaf/components/SideNavPanel/)
- [SideNavSection](https://recelilious.github.io/chrovelleaf/components/SideNavSection/)
- [Tag](https://recelilious.github.io/chrovelleaf/components/Tag/)
