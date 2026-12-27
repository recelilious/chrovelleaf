# AccordionItemPanel · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/AccordionItemPanel/

Organize related sections and let people decide which content to reveal.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/AccordionItemPanel/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { AccordionItemPanel } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/disclosure/main.slint#L154-L157).

Slint example excerpt

```slint
AccordionItemPanel {
    accessible-name: "Row B";
    Text { text: "Body B"; accessible-label: self.text; color: root.dark ? white : black; }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `expanded` | `bool` | in |
| `region` | `bool` | in |
| `accessible-name` | `string` | in |
| `size` | `ControlSize` | in |
| `reduced-motion` | `bool` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/disclosure-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/disclosure.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/disclosure/accordion-parts.slint#L121)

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
- [AccordionItemTitle](https://recelilious.github.io/chrovelleaf/components/AccordionItemTitle/)
- [Disclosure](https://recelilious.github.io/chrovelleaf/components/Disclosure/)
- [DisclosureHeader](https://recelilious.github.io/chrovelleaf/components/DisclosureHeader/)
- [DisclosurePanel](https://recelilious.github.io/chrovelleaf/components/DisclosurePanel/)
- [DisclosureTitle](https://recelilious.github.io/chrovelleaf/components/DisclosureTitle/)
- [Tab](https://recelilious.github.io/chrovelleaf/components/Tab/)
- [TabList](https://recelilious.github.io/chrovelleaf/components/TabList/)
- [TabPanel](https://recelilious.github.io/chrovelleaf/components/TabPanel/)
- [Tabs](https://recelilious.github.io/chrovelleaf/components/Tabs/)
