# AccordionItemHeader · Chrovelleaf 0.1.0

https://recelilious.github.io/chrovelleaf/components/AccordionItemHeader/

Organize related sections and let people decide which content to reveal.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/AccordionItemHeader/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { AccordionItemHeader } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/disclosure/main.slint#L146-L153).

Slint example excerpt

```slint
AccordionItemHeader {
    AccordionItemTitle {
        text: "Row B";
        enabled: false;
        dark: root.dark;
        activated => { accordion.toggle-key("b"); }
    }
}
```

## API reference

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/disclosure-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/ui/controls/disclosure.slint)

## Run the example

From the root of the [0.1.0 source checkout](https://github.com/recelilious/chrovelleaf/tree/3c5a87da4c948e0526312185ce010a08a9eae4ac), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/examples/disclosure/accordion-parts.slint#L100)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/disclosure-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/disclosure-verification.md#known-differences)

## Related imports

- [Accordion](https://recelilious.github.io/chrovelleaf/components/Accordion/)
- [AccordionItem](https://recelilious.github.io/chrovelleaf/components/AccordionItem/)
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
