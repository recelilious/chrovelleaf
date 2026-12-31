# Tabs · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/components/Tabs/

Organize related sections and let people decide which content to reveal.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Tabs/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Tabs } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from 0.1.2, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `entries` | `[TabEntry]` | in |
| `remeasure-on-content-change` | `bool` | in |
| `disabled-keys` | `string` | in |
| `selected-key` | `string` | in-out |
| `accessible-name` | `string` | in |
| `enabled` | `bool` | in |
| `rtl` | `bool` | in |
| `orientation` | `Orientation` | in |
| `density` | `TabsDensity` | in |
| `keyboard-activation` | `TabsActivation` | in |
| `labels` | `TabsLabels` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `font-family` | `string` | in |
| `effective-selected-key` | `string` | out |
| `collapsed` | `bool` | out |
| `active-panel-name` | `string` | out |
| `focused-key` | `string` | out |
| `header-focused` | `bool` | out |
| `indicator-x` | `length` | out |
| `indicator-y` | `length` | out |
| `indicator-width` | `length` | out |
| `indicator-height` | `length` | out |
| `selection-changed` | `(string)` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/disclosure-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/ui/controls/tabs.slint)

When file titles change at a fixed width, set `remeasure-on-content-change: true` to let the tab strip switch to a picker. [Dynamic tab titles](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/disclosure-contract.md#titles-that-change-at-a-fixed-width)

## Run the example

From the root of the [0.1.2 source checkout](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/disclosure/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/examples/disclosure/main.slint#L182)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/disclosure-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/disclosure-verification.md#known-differences)

## Related imports

- [Accordion](https://recelilious.github.io/chrovelleaf/components/Accordion/)
- [AccordionItem](https://recelilious.github.io/chrovelleaf/components/AccordionItem/)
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
