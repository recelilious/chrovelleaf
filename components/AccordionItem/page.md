# AccordionItem · Chrovelleaf RC1

https://recelilious.github.io/chrovelleaf/components/AccordionItem/

Organize related sections and let people decide which content to reveal.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/AccordionItem/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { AccordionItem } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from RC1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `key` | `string` | in |
| `last-item` | `bool` | in |
| `expanded` | `bool` | in-out |
| `enabled` | `bool` | in |
| `quiet` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `bottom-divider` | `bool` | in |
| `expanded-changed` | `(bool)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/disclosure-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/ui/controls/disclosure.slint)

## Run the example

From the root of the [RC1 source checkout](https://github.com/recelilious/chrovelleaf/tree/85367d700b3e9ea3094392738245a1bcdb1060a7), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/examples/disclosure/accordion-parts.slint#L92)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/disclosure-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/disclosure-verification.md#known-differences)

## Related imports

- [Accordion](https://recelilious.github.io/chrovelleaf/components/Accordion/)
- [AccordionItemHeader](https://recelilious.github.io/chrovelleaf/components/AccordionItemHeader/)
- [AccordionItemPanel](https://recelilious.github.io/chrovelleaf/components/AccordionItemPanel/)
- [AccordionItemTitle](https://recelilious.github.io/chrovelleaf/components/AccordionItemTitle/)
- [Disclosure](https://recelilious.github.io/chrovelleaf/components/Disclosure/)
- [DisclosureHeader](https://recelilious.github.io/chrovelleaf/components/DisclosureHeader/)
- [DisclosurePanel](https://recelilious.github.io/chrovelleaf/components/DisclosurePanel/)
- [DisclosureTitle](https://recelilious.github.io/chrovelleaf/components/DisclosureTitle/)
- [Tab](https://recelilious.github.io/chrovelleaf/components/Tab/)
- [TabList](https://recelilious.github.io/chrovelleaf/components/TabList/)
- [TabPanel](https://recelilious.github.io/chrovelleaf/components/TabPanel/)
- [Tabs](https://recelilious.github.io/chrovelleaf/components/Tabs/)
