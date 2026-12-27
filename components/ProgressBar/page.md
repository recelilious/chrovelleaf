# ProgressBar · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/components/ProgressBar/

Show how much work remains or how a value compares with a limit.

[Interactive Adobe Spectrum 2 example](https://recelilious.github.io/chrovelleaf/components/ProgressBar/) (browser only). Use the Slint import below in native applications.

Slint import

```slint
import { ProgressBar } from "@chrovelleaf";
```

New to Slint? [Register the library in your application.](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## API reference

Selected Slint declarations from Preview 8, including inherited members. See the family guide for defaults and usage.

| Name | Type or signature | Kind |
| --- | --- | --- |
| `indeterminate` | `bool` | in |
| `reduced-motion` | `bool` | in |
| `size` | `ControlSize` | in |
| `label` | `string` | in |
| `value-text` | `string` | in |
| `label-position` | `IndicatorLabelPosition` | in |
| `direction` | `IndicatorDirection` | in |
| `animated` | `bool` | in |
| `motion-reduced` | `bool` | in |
| `normal-fill` | `color` | in |
| `wrap-side-value` | `bool` | in |
| `wrap-fitting-side-value` | `bool` | in |
| `minimum` | `float` | in |
| `maximum` | `float` | in |
| `value` | `float` | in |
| `accessibility-label` | `string` | in |
| `static-color` | `StaticColor` | in |
| `container-color` | `color` | in |
| `dark` | `bool` | in |
| `coarse-input` | `bool` | in |
| `fraction` | `float` | out |
| `percent-text` | `string` | out |
| `bounded-value` | `float` | out |
| `density` | `float` | out |
| `track-color` | `color` | out |
| `overlay-fill` | `color` | out |
| `label-color` | `color` | out |

[Family guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/indicators-contract.md) · [Slint source](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/ui/indicators.slint)

## Run the example

From the root of the [Preview 8 source checkout](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a), run the family example with its lockfile.

Shell

```sh
cargo run --locked --manifest-path examples/indicators/Cargo.toml
```

[Example source](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/examples/indicators)

## Platform evidence

These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See [platform support](https://recelilious.github.io/chrovelleaf/platforms/) for release status.

 - Windows — Compared
- WSLg Wayland — Compared
- WSLg XWayland — Compared
- macOS — Untested
- Linux Wayland — Untested
- Linux X11 — Untested

[Test conditions](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/indicators-verification.md) · [Known differences](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/indicators-verification.md#known-differences)

## Related imports

- [Meter](https://recelilious.github.io/chrovelleaf/components/Meter/)
- [ProgressCircle](https://recelilious.github.io/chrovelleaf/components/ProgressCircle/)
