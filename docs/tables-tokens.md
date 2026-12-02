# Table and tree token mapping

Run `node tools/generate-tables-tokens.mjs [--check] [upstreams-directory]`.
The command checks the package archives against [the upstream lock](../research/upstreams.json).
Shared typography and scale come from the [shared tokens](token-mapping.md).

| TablesTokens member | Slint value | Source |
| --- | --- | --- |
| `header-fine` | `32px` | TableView.tsx DEFAULT_HEADER_HEIGHT |
| `compact-fine` | `32px` | TableView.tsx ROW_HEIGHTS |
| `regular-fine` | `40px` | TableView.tsx ROW_HEIGHTS |
| `spacious-fine` | `48px` | TableView.tsx ROW_HEIGHTS |
| `header-coarse` | `40px` | TableView.tsx DEFAULT_HEADER_HEIGHT |
| `compact-coarse` | `40px` | TableView.tsx ROW_HEIGHTS |
| `regular-coarse` | `50px` | TableView.tsx ROW_HEIGHTS |
| `spacious-coarse` | `60px` | TableView.tsx ROW_HEIGHTS |
| `tree-fine` | `40px` | TreeView.tsx Virtualizer |
| `tree-coarse` | `50px` | TreeView.tsx Virtualizer |
| `loader-height` | `60px` | TableView.tsx Virtualizer |
| `table-radius` | `6px` | TableView.tsx table |
| `tree-indent` | `16px` | TreeView.tsx treeViewWrapper |
| `tree-checkbox-inset` | `8px` | TreeView.tsx treeCheckbox |
| `tree-chevron` | `40px` | TreeView.tsx expandButton |
| `cell-padding` | `16px` | TableView.tsx cellContent |
| `selection-fine` | `40px` | TableView.tsx TableHeader |
| `selection-coarse` | `52px` | TableView.tsx TableHeader |
| `chevron-motion` | `150ms` | TreeView.css transition-duration |
| `surface-light` | `#ffffff` | Spectrum Tokens color-palette.json gray-25 |
| `header-fill-light` | `#f3f3f3` | Spectrum Tokens color-palette.json gray-75 |
| `edge-light` | `#dadada` | Spectrum Tokens color-palette.json gray-300 |
| `footer-light` | `#e1e1e1` | Spectrum Tokens color-palette.json gray-200 |
| `foreground-light` | `#292929` | Spectrum Tokens color-palette.json gray-800 |
| `subdued-light` | `#505050` | Spectrum Tokens color-palette.json gray-700 |
| `disabled-ink-light` | `#c6c6c6` | Spectrum Tokens color-palette.json gray-400 |
| `focus-light` | `#4b75ff` | Spectrum Tokens color-palette.json blue-800 |
| `drop-ink-light` | `#4b75ff` | Spectrum Tokens color-palette.json blue-800 |
| `neutral-hover-light` | `#eeeeee` | TableView.tsx sRGB mix of gray-25 with 7% gray-900 |
| `neutral-active-light` | `#e7e7e7` | TableView.tsx sRGB mix of gray-25 with 10% gray-900 |
| `highlight-light` | `#ebefff` | TableView.tsx sRGB mix of gray-25 with 10% blue-900 |
| `highlight-active-light` | `#e2e8fe` | TableView.tsx sRGB mix of gray-25 with 15% blue-900 |
| `root-drop-row-light` | `#dee4fe` | TableView.tsx sRGB mix of gray-25 with 17% blue-900 |
| `root-drop-selected-light` | `#c8d3fe` | TableView.tsx sRGB mix of gray-25 with 28% blue-900 |
| `surface-dark` | `#111111` | Spectrum Tokens color-palette.json gray-25 |
| `header-fill-dark` | `#222222` | Spectrum Tokens color-palette.json gray-75 |
| `edge-dark` | `#393939` | Spectrum Tokens color-palette.json gray-300 |
| `footer-dark` | `#323232` | Spectrum Tokens color-palette.json gray-200 |
| `foreground-dark` | `#dbdbdb` | Spectrum Tokens color-palette.json gray-800 |
| `subdued-dark` | `#afafaf` | Spectrum Tokens color-palette.json gray-700 |
| `disabled-ink-dark` | `#444444` | Spectrum Tokens color-palette.json gray-400 |
| `focus-dark` | `#4069fd` | Spectrum Tokens color-palette.json blue-800 |
| `drop-ink-dark` | `#4069fd` | Spectrum Tokens color-palette.json blue-800 |
| `neutral-hover-dark` | `#212121` | TableView.tsx sRGB mix of gray-25 with 7% gray-900 |
| `neutral-active-dark` | `#282828` | TableView.tsx sRGB mix of gray-25 with 10% gray-900 |
| `highlight-dark` | `#181c29` | TableView.tsx sRGB mix of gray-25 with 10% blue-900 |
| `highlight-active-dark` | `#1b2235` | TableView.tsx sRGB mix of gray-25 with 15% blue-900 |
| `root-drop-row-dark` | `#1d2439` | TableView.tsx sRGB mix of gray-25 with 17% blue-900 |
| `root-drop-selected-dark` | `#243054` | TableView.tsx sRGB mix of gray-25 with 28% blue-900 |

`TablesChevron` transforms the 10 × 10 path from `dist/private/S2_ChevronSize100.mjs`.
The React Spectrum S2 Apache-2.0 license ships at `ui/generated/licenses/react-spectrum-s2.LICENSE`.
