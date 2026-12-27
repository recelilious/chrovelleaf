# Divider · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/components/Divider/

Separate related content or controls with a horizontal or vertical rule.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/Divider/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { Divider } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## In context

See the surrounding imports and bindings in the [native example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/consumer/ui/main.slint#L40-L44).

Slint example excerpt

```slint
Divider {
    orientation: DividerOrientation.vertical;
    size: DividerSize.l;
    static-color: StaticColor.auto;
}
```

[Follow the step-by-step tutorial](https://recelilious.github.io/chrovelleaf/guides/first-window/#build-the-ui)

## API reference

Selected Slint declarations from Beta 1, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `size` | `DividerSize` | in |
| `orientation` | `DividerOrientation` | in |
| `static-color` | `StaticColor` | in |
| `dark` | `bool` | in |
| `container-color` | `color` | in |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/divider.md#public-api) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/ui/controls/divider.slint)

## Run the example

From the root of the [Beta 1 source checkout](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example divider-matrix
```

[Example source](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/consumer/ui/divider-matrix.slint#L21)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/divider.md#local-platform-evidence) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/divider.md#release-gaps)
