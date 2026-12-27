# DisclosureTitle · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/DisclosureTitle/

Organize related sections and let people decide which content to reveal.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/DisclosureTitle/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { DisclosureTitle } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/disclosure/main.slint#L88-L96).

Slint example excerpt

```slint
toggle := DisclosureTitle {
    text: "Settings";
    enabled: disclosure.enabled;
    expanded: disclosure.expanded;
    dark: root.dark;
    rtl: root.rtl;
    layout-order: root.rtl ? 1 : 0;
    activated => { disclosure.toggle(); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `text` | `string` | in |
| `accessible-name` | `string` | in |
| `level` | `int` | in |
| `expanded` | `bool` | in |
| `enabled` | `bool` | in |
| `quiet` | `bool` | in |
| `rtl` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `font-family` | `string` | in |
| `size` | `ControlSize` | in |
| `density` | `DisclosureDensity` | in |
| `chevron-angle` | `angle` | out |
| `has-focus` | `bool` | out |
| `focus-visible` | `bool` | out |
| `activated` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/disclosure-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/disclosure.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/disclosure/accordion-parts.slint#L151)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/disclosure-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/disclosure-verification.md#known-differences)

## Related imports

- [Accordion](https://recelilious.github.io/chrovelleaf/components/Accordion/)
- [AccordionItem](https://recelilious.github.io/chrovelleaf/components/AccordionItem/)
- [AccordionItemHeader](https://recelilious.github.io/chrovelleaf/components/AccordionItemHeader/)
- [AccordionItemPanel](https://recelilious.github.io/chrovelleaf/components/AccordionItemPanel/)
- [AccordionItemTitle](https://recelilious.github.io/chrovelleaf/components/AccordionItemTitle/)
- [Disclosure](https://recelilious.github.io/chrovelleaf/components/Disclosure/)
- [DisclosureHeader](https://recelilious.github.io/chrovelleaf/components/DisclosureHeader/)
- [DisclosurePanel](https://recelilious.github.io/chrovelleaf/components/DisclosurePanel/)
- [Tab](https://recelilious.github.io/chrovelleaf/components/Tab/)
- [TabList](https://recelilious.github.io/chrovelleaf/components/TabList/)
- [TabPanel](https://recelilious.github.io/chrovelleaf/components/TabPanel/)
- [Tabs](https://recelilious.github.io/chrovelleaf/components/Tabs/)
