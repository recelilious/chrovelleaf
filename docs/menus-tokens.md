# Menu and picker token mapping

Run `node tools/generate-menus-tokens.mjs [--check] [upstreams-directory]`.

| Parameter | Value | Source |
| --- | --- | --- |
| `section-divider-thickness` | `2px` | S2 `src/ComboBox.tsx#dividerStyle` |
| `section-divider-inset-ratio` | `0.375` | S2 `style/spectrum-theme.ts#edgeToText` |
| `section-gap-fine` | `12px` | S2 `src/ComboBox.tsx#separatorWrapper`, `page.css` |
| `height-xs-fine` | `20px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-xs-fine` | `11px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `height-s-fine` | `24px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-s-fine` | `12px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-s-fine` | `16px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-m-fine` | `32px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-m-fine` | `14px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-m-fine` | `18px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-l-fine` | `40px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-l-fine` | `16px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-l-fine` | `20px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-xl-fine` | `48px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-xl-fine` | `18px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-xl-fine` | `22px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `section-gap-coarse` | `15px` | S2 `src/ComboBox.tsx#separatorWrapper`, `page.css` |
| `height-xs-coarse` | `25px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-xs-coarse` | `13px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `height-s-coarse` | `30px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-s-coarse` | `15px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-s-coarse` | `18px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-m-coarse` | `40px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-m-coarse` | `17px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-m-coarse` | `22px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-l-coarse` | `50px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-l-coarse` | `19px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-l-coarse` | `24px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `height-xl-coarse` | `60px` | S2 `src/style-utils.ts#controlSizeM`, `page.css` |
| `font-xl-coarse` | `22px` | Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts` |
| `label-line-xl-coarse` | `26px` | S2 `style/spectrum-theme.ts#lineHeightCalc` |
| `resting-light` | `#e9e9e9` | Tokens `src/color-palette.json#gray-100` |
| `resting-dark` | `#2c2c2c` | Tokens `src/color-palette.json#gray-100` |
| `active-light` | `#e1e1e1` | Tokens `src/color-palette.json#gray-200` |
| `active-dark` | `#323232` | Tokens `src/color-palette.json#gray-200` |
| `foreground-light` | `#292929` | Tokens `src/color-palette.json#gray-800` |
| `foreground-dark` | `#dbdbdb` | Tokens `src/color-palette.json#gray-800` |
| `disabled-light` | `#8f8f8f` | Tokens `src/color-palette.json#gray-500` |
| `disabled-dark` | `#6d6d6d` | Tokens `src/color-palette.json#gray-500` |
| `subdued-light` | `#505050` | Tokens `src/color-palette.json#gray-700` |
| `subdued-dark` | `#afafaf` | Tokens `src/color-palette.json#gray-700` |
| `outline-light` | `#4b75ff` | Tokens `src/color-palette.json#blue-800` |
| `outline-dark` | `#4069fd` | Tokens `src/color-palette.json#blue-800` |
| `invalid-light` | `#f03823` | Tokens `src/color-palette.json#red-800` |
| `invalid-dark` | `#df3422` | Tokens `src/color-palette.json#red-800` |
| `border-light` | `#c6c6c6` | Tokens `src/color-palette.json#gray-400` |
| `border-dark` | `#444444` | Tokens `src/color-palette.json#gray-400` |
| `option-offset-s` | `6px` | S2 `src/Picker.tsx#menuOffset`, `src/ComboBox.tsx#menuOffset` |
| `option-offset-m` | `6px` | S2 `src/Picker.tsx#menuOffset`, `src/ComboBox.tsx#menuOffset` |
| `option-offset-l` | `7px` | S2 `src/Picker.tsx#menuOffset`, `src/ComboBox.tsx#menuOffset` |
| `option-offset-xl` | `8px` | S2 `src/Picker.tsx#menuOffset`, `src/ComboBox.tsx#menuOffset` |
| `menu-padding` | `8px` | S2 `src/Menu.tsx#menu` |
| `maximum-menu-width` | `320px` | S2 `src/Menu.tsx#menu` |
| `menu-offset` | `8px` | S2 `src/Menu.tsx#MenuTrigger` |
| `submenu-offset` | `-2px` | S2 `src/Menu.tsx#SubmenuTrigger` |
| `submenu-cross-offset` | `-8px` | S2 `src/Menu.tsx#SubmenuTrigger` |
| `loading-delay` | `500ms` | S2 `src/ComboBox.tsx#showLoading` |
| `more-actions` | `"More actions"` | S2 `dist/private/intl/en-US.mjs#menu.moreActions` |
| `picker-placeholder` | `"Select\\u{2026}"` | S2 `dist/private/intl/en-US.mjs#picker.placeholder` |
| `unavailable` | `"Unavailable, expand for details"` | S2 `dist/private/intl/en-US.mjs#menu.unavailable` |
| `no-results` | `"No results"` | S2 `dist/private/intl/en-US.mjs#menu.noResults` |
| `loading` | `"Loading\\u{2026}"` | S2 `dist/private/intl/en-US.mjs#menu.loading` |
