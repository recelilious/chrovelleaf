# Navigation token mapping

Run `node tools/generate-navigation-tokens.mjs [--check] [upstreams-directory]`.
The archive digests are checked against [the lock](../research/upstreams.json).
The controls use the [shared button metrics](button-contract.md) for scaled fonts, heights and the focus ring.

| Member | Value | Source |
| --- | --- | --- |
| `breadcrumb-gap-m` | `6px` | S2 Breadcrumbs.tsx wrapper |
| `breadcrumb-gap-l` | `9px` | S2 Breadcrumbs.tsx wrapper |
| `breadcrumb-chevron-m` | `10px` | S2 Chevron.mjs and Chevron.css |
| `breadcrumb-chevron-l` | `12px` | S2 Chevron.mjs and Chevron.css |
| `breadcrumb-chevron-gap` | `6.8571px` | S2 spectrum-theme.ts text-to-visual |
| `breadcrumb-chevron-gap-coarse` | `7.5294px` | S2 spectrum-theme.ts touch text-to-visual |
| `side-min-width` | `160px` | S2 SideNav.tsx |
| `side-row-height` | `32px` | S2 SideNav.tsx |
| `side-indent` | `16px` | S2 SideNav.tsx |
| `side-marker-width` | `2px` | S2 SideNav.tsx |
| `side-marker-height` | `18px` | S2 SideNav.tsx |
| `side-section-gap` | `24px` | S2 SideNav.tsx |
| `side-heading-height` | `16px` | S2 SideNav.tsx |
| `panel-rail` | `42px` | S2 SideNavPanel.tsx |
| `panel-duration` | `200ms` | S2 SideNavPanel.tsx |
| `panel-expand-fallback` | `250ms` | S2 SideNavPanel.tsx expand fallback |
| `side-reveal-duration` | `200ms` | S2 SideNav.module.css view transition groups |
| `side-heading-reveal-duration` | `100ms` | S2 SideNav.module.css expanding header |
| `side-heading-reveal-delay` | `100ms` | S2 SideNav.module.css expanding header |
| `tag-margin` | `4px` | S2 TagGroup.tsx |
| `tag-radius` | `8px` | S2 TagGroup.css control radius |
| `ink-light` | `#292929` | Tokens src/color-palette.json#gray-800[light] |
| `ink-dark` | `#dbdbdb` | Tokens src/color-palette.json#gray-800[dark] |
| `subdued-light` | `#505050` | Tokens src/color-palette.json#gray-700[light] |
| `subdued-dark` | `#afafaf` | Tokens src/color-palette.json#gray-700[dark] |
| `label-light` | `#717171` | Tokens src/color-palette.json#gray-600[light] |
| `label-dark` | `#8a8a8a` | Tokens src/color-palette.json#gray-600[dark] |
| `disabled-light` | `#c6c6c6` | Tokens src/color-palette.json#gray-400[light] |
| `disabled-dark` | `#444444` | Tokens src/color-palette.json#gray-400[dark] |
| `idle-light` | `#e9e9e9` | Tokens src/color-palette.json#gray-100[light] |
| `idle-dark` | `#2c2c2c` | Tokens src/color-palette.json#gray-100[dark] |
| `hover-light` | `#e1e1e1` | Tokens src/color-palette.json#gray-200[light] |
| `hover-dark` | `#323232` | Tokens src/color-palette.json#gray-200[dark] |
| `unselected-light` | `#ffffff` | Tokens src/color-palette.json#gray-25[light] |
| `unselected-dark` | `#111111` | Tokens src/color-palette.json#gray-25[dark] |
| `accent-light` | `#3b63fb` | Tokens src/color-palette.json#blue-900[light] |
| `accent-dark` | `#345bf8` | Tokens src/color-palette.json#blue-700[dark] |
| `accent-hover-light` | `#274dea` | Tokens src/color-palette.json#blue-1000[light] |
| `accent-hover-dark` | `#2549e5` | Tokens src/color-palette.json#blue-600[dark] |
