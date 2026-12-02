# Generated Spectrum token mapping

Regenerate with `node tools/generate-tokens.mjs`. Upstream pins and digests are in
[research/upstreams.json](../research/upstreams.json). Paths below refer to members under
`package/` in the Spectrum tokens archive. Paths marked S2 refer to the React Spectrum S2 archive.

| SpectrumTokens member | Slint value | Source and resolution |
| --- | --- | --- |
| `gray-200-light` | `#e1e1e1` | `src/color-palette.json#gray-200[light]` |
| `gray-200-dark` | `#323232` | `src/color-palette.json#gray-200[dark]` |
| `gray-800-light` | `#292929` | `src/color-palette.json#gray-800[light]` |
| `gray-800-dark` | `#dbdbdb` | `src/color-palette.json#gray-800[dark]` |
| `background-base-color-light` | `#ffffff` | `src/color-aliases.json#background-base-color` → `src/color-palette.json#gray-25[light]` |
| `background-base-color-dark` | `#111111` | `src/color-aliases.json#background-base-color` → `src/color-palette.json#gray-25[dark]` |
| `background-layer-1-color-light` | `#f8f8f8` | `src/color-aliases.json#background-layer-1-color` → `src/color-palette.json#gray-50[light]` |
| `background-layer-1-color-dark` | `#1b1b1b` | `src/color-aliases.json#background-layer-1-color` → `src/color-palette.json#gray-50[dark]` |
| `background-layer-2-color-light` | `#ffffff` | `src/color-aliases.json#background-layer-2-color[light]` → `src/color-palette.json#gray-25[light]` |
| `background-layer-2-color-dark` | `#222222` | `src/color-aliases.json#background-layer-2-color[dark]` → `src/color-palette.json#gray-75[dark]` |
| `neutral-content-color-default-light` | `#292929` | `src/color-aliases.json#neutral-content-color-default` → `src/color-palette.json#gray-800[light]` |
| `neutral-content-color-default-dark` | `#dbdbdb` | `src/color-aliases.json#neutral-content-color-default` → `src/color-palette.json#gray-800[dark]` |
| `static-overlay-white-200` | `rgba(255, 255, 255, 0.14)` | `src/color-palette.json#transparent-white-200` → `S2 style/tokens.ts#generateOverlayColorScale` |
| `static-overlay-black-200` | `rgba(0, 0, 0, 0.14)` | `src/color-palette.json#transparent-white-200` → `S2 style/tokens.ts#generateOverlayColorScale` |
| `static-overlay-white-800` | `rgba(255, 255, 255, 0.85)` | `src/color-palette.json#transparent-white-800` → `S2 style/tokens.ts#generateOverlayColorScale` |
| `static-overlay-black-800` | `rgba(0, 0, 0, 0.85)` | `src/color-palette.json#transparent-white-800` → `S2 style/tokens.ts#generateOverlayColorScale` |
| `divider-thickness-s` | `1px` | `src/divider.json#divider-thickness-small.renamed` → `src/layout-component.json#bar-thickness-2x-small` → `S2 src/Divider.tsx` |
| `divider-thickness-m` | `2px` | `src/divider.json#divider-thickness-medium.renamed` → `src/layout-component.json#bar-thickness-extra-small` → `S2 src/Divider.tsx` |
| `divider-thickness-l` | `4px` | `src/divider.json#divider-thickness-large.renamed` → `src/layout-component.json#bar-thickness-small[desktop]` → `S2 src/Divider.tsx` |
| `corner-radius-full` | `0.5` | `src/layout.json#corner-radius-full` → `src/layout.json#corner-radius-1000` |
| `corner-radius-100` | `4px` | `src/layout.json#corner-radius-100` |
| `border-width-100` | `1px` | `src/layout.json#border-width-100` |
| `spacing-100` | `8px` | `src/layout.json#spacing-100` |
| `bar-thickness-small-desktop` | `4px` | `src/layout-component.json#bar-thickness-small[desktop]` |
| `font-size-100-desktop` | `14px` | `src/typography.json#font-size-100[desktop]` |
| `density-scale-fine` | `1` | `S2 page.css#--s2-scale` |
| `bar-thickness-small-mobile` | `5px` | `src/layout-component.json#bar-thickness-small[mobile]` |
| `font-size-100-mobile` | `17px` | `src/typography.json#font-size-100[mobile]` |
| `density-scale-coarse` | `1.25` | `S2 page.css#--s2-scale` |
| `static-overlay-prefers-white(backdrop)` | D50 LCH lightness < 49.44 | `S2 style/tokens.ts#autoStaticColor` · [CSS Color 4 conversions](https://www.w3.org/TR/css-color-4/#color-conversion-code) |
