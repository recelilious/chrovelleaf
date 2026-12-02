# Content token mapping

Run `node tools/generate-content-tokens.mjs [--check] [upstreams-directory]`.
Archive integrity and source revisions are in [the lock](../research/upstreams.json).
S2 CSS refers to the compiled CSS in `dist/private/`.
Provider surfaces and text foreground reuse the [shared tokens](token-mapping.md).

| SpectrumContentTokens member | Slint value | Source |
| --- | --- | --- |
| `base-font-fine` | `14px` | Tokens src/typography.json#font-size-100[desktop], S2 page.css |
| `field-font-s-fine` | `12px` | S2 LabeledValue.css font-size, page.css |
| `field-line-s-fine` | `16px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-s-fine` | `24px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-s-fine` | `192px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-m-fine` | `14px` | S2 LabeledValue.css font-size, page.css |
| `field-line-m-fine` | `18px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-m-fine` | `32px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-m-fine` | `208px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-l-fine` | `16px` | S2 LabeledValue.css font-size, page.css |
| `field-line-l-fine` | `20px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-l-fine` | `40px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-l-fine` | `224px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-xl-fine` | `18px` | S2 LabeledValue.css font-size, page.css |
| `field-line-xl-fine` | `22px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-xl-fine` | `48px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-xl-fine` | `240px` | S2 style-utils.ts#fieldInput, page.css |
| `base-font-coarse` | `17px` | Tokens src/typography.json#font-size-100[mobile], S2 page.css |
| `field-font-s-coarse` | `15px` | S2 LabeledValue.css font-size, page.css |
| `field-line-s-coarse` | `18px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-s-coarse` | `30px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-s-coarse` | `240px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-m-coarse` | `17px` | S2 LabeledValue.css font-size, page.css |
| `field-line-m-coarse` | `22px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-m-coarse` | `40px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-m-coarse` | `260px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-l-coarse` | `19px` | S2 LabeledValue.css font-size, page.css |
| `field-line-l-coarse` | `24px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-l-coarse` | `50px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-l-coarse` | `280px` | S2 style-utils.ts#fieldInput, page.css |
| `field-font-xl-coarse` | `22px` | S2 LabeledValue.css font-size, page.css |
| `field-line-xl-coarse` | `26px` | S2 LabeledValue.css UI line-height, page.css |
| `field-height-xl-coarse` | `60px` | S2 style-utils.ts#controlSizeM, page.css |
| `field-width-xl-coarse` | `300px` | S2 style-utils.ts#fieldInput, page.css |
| `field-column-gap` | `12px` | S2 style-utils.ts#field, LabeledValue.css |
| `label-light` | `#505050` | S2 Field.css, Tokens src/color-aliases.json#neutral-subdued-content-color-default, Tokens src/color-palette.json#gray-700[light] |
| `label-dark` | `#afafaf` | S2 Field.css, Tokens src/color-aliases.json#neutral-subdued-content-color-default, Tokens src/color-palette.json#gray-700[dark] |
| `skeleton-light` | `#e9e9e9` | S2 src/Skeleton.tsx, Tokens src/color-palette.json#gray-100[light] |
| `skeleton-dark` | `#2c2c2c` | S2 src/Skeleton.tsx, Tokens src/color-palette.json#gray-100[dark] |
