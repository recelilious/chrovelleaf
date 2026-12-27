# InlineAlert · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/InlineAlert/

Communicate a result or draw attention to a problem while the user works.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/InlineAlert/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { InlineAlert } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `variant` | `InlineAlertVariant` | in |
| `fill-style` | `InlineAlertFillStyle` | in |
| `heading` | `string` | in |
| `description` | `string` | in |
| `label-override` | `string` | in |
| `severity-label` | `string` | in |
| `auto-focus` | `bool` | in |
| `right-to-left` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `font-family` | `string` | in |
| `has-focus` | `bool` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/notifications-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/inline-alert.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/notifications/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/notifications/ui/notifications.slint#L80)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/notifications.md#comparison-commands) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/notifications.md#known-differences)

## Related imports

- [ToastContainer](https://recelilious.github.io/chrovelleaf/components/ToastContainer/)
