# ToastContainer · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ToastContainer/

Communicate a result or draw attention to a problem while the user works.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ToastContainer/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ToastContainer } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/notifications/ui/notifications.slint#L117-L131).

Slint example excerpt

```slint
notifications := ToastContainer {
    width: 100%; height: 100%;
    entries: root.toasts;
    dark: root.dark;
    coarse-input: root.coarse;
    font-family: "Arial";
    right-to-left: root.rtl;
    reduced-motion: root.reduced;
    announcement-mode: root.polite ? AccessibleLiveness.polite : AccessibleLiveness.assertive;
    placement: root.placement;
    dismiss(key, reason) => { root.dismiss(key, reason); }
    action(key) => { root.action(key); }
    clear-all => { root.clear(); }
    restore-focus => { outside.focus(); root.restore-focus(); }
}
```

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `entries` | `[ToastEntry]` | in |
| `placement` | `ToastPlacement` | in |
| `right-to-left` | `bool` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `font-family` | `string` | in |
| `region-label` | `string` | in |
| `show-all-label` | `string` | in |
| `collapse-label` | `string` | in |
| `clear-all-label` | `string` | in |
| `close-label` | `string` | in |
| `announcement-mode` | `AccessibleLiveness` | in |
| `expanded` | `bool` | out |
| `hovered` | `bool` | out |
| `focus-within` | `bool` | out |
| `focused-key` | `string` | out |
| `action` | `(string)` | callback |
| `dismiss` | `(string, ToastDismissReason)` | callback |
| `clear-all` | `()` | callback |
| `restore-focus` | `()` | callback |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/notifications-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/controls/toast.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/notifications/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/notifications/ui/notifications.slint#L117)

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

- [InlineAlert](https://recelilious.github.io/chrovelleaf/components/InlineAlert/)
