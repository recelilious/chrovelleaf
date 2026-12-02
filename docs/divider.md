# Divider

## Public API

Import `Divider`, `DividerSize`, `DividerOrientation`, `StaticColor` and, if setting the
application-wide theme, `ChrovelleafTheme` from `@chrovelleaf`.

| Property | Values and default |
| --- | --- |
| `size` | `s`, `m` (default), `l` |
| `orientation` | `horizontal` (default), `vertical` |
| `static-color` | `none` (default), `white`, `black`, `auto` |
| `dark` | Follows `ChrovelleafTheme.dark`, which defaults to `false`. Bind it on a Divider for a local override. |
| `container-color` | Opaque sRGB color under the Divider. Defaults to the selected theme's base surface. Bind it to the effective painted color when using `auto` on another surface. |

The parent provides the major-axis extent. The minor axis is 1, 2 or 4 logical
pixels for S, M or L at both upstream input densities. The cap radius is half
the shorter dimension. Regular S/M and L use the selected theme's gray-200 and
gray-800. White and black use neutral overlays at 14% for S/M and 85% for L.
Auto uses white for D50 LCH lightness below 49.44 and black above it. Explicit
static colors are independent of the theme and container.

The separator has no slots, callbacks, focus target, press states or
transitions. Tab traversal follows the surrounding controls. The React
reference exposes a separator with the given orientation. Slint 1.19.1 has no
separator role. The native Divider leaves its visual element out of the
accessibility tree pending support for that role. The upstream browser also
uses its system `ButtonBorder` color under CSS forced colors. The native API
currently covers the regular and static palettes in light and dark themes.

## Pinned sources

| Upstream path | Contract |
| --- | --- |
| S2 `src/Divider.tsx` | Defaults, Separator composition, fixed thickness, flex stretch, full radius, palette and forced colors |
| S2 `src/style-utils.ts` | Explicit static-color context |
| S2 `style/tokens.ts` | Overlay alpha and D50 LCH threshold |
| S2 `page.css` | Base surfaces, color scheme and density |
| Spectrum tokens `src/divider.json`, `src/layout-component.json`, `src/layout.json`, `src/color-palette.json` | Design data and replacements traced in the generated token mapping |
| Slint `internal/common/enums.rs` | Native accessibility roles available in 1.19.1 |

[S2 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) ·
[Spectrum tokens 15.9.1](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3) ·
[Slint 1.19.1](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/enums.rs) ·
[Upstream lock](../research/upstreams.json)
