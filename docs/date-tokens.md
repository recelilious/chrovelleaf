# Date token mapping

Run `node tools/generate-date-tokens.mjs [--check] [upstreams-directory]`.
The generator verifies both archives against [the lock](../research/upstreams.json).
Color mappings follow `cellInnerStyles`, `todayStyles`, `dateSegment` and the shared neutral palette.

| DateTokens member | Value | Source |
| --- | --- | --- |
| `cell-size` | `32px` | S2 Calendar.tsx calendarStyles |
| `cell-inline-padding` | `4px` | S2 Calendar.tsx calendarStyles |
| `cell-block-padding` | `2px` | S2 Calendar.tsx cellStyles |
| `calendar-gap` | `24px` | S2 Calendar.tsx calendarStyles |
| `weekday-gap` | `12px` | S2 Calendar.tsx weekdayStyles |
| `today-size` | `4px` | S2 Calendar.tsx todayStyles |
| `focus-width` | `2px` | S2 Calendar.css |
| `cell-transition` | `150ms` | S2 Calendar.css |
| `cell-easing` | `cubic-bezier(0.45, 0, 0.4, 1)` | S2 Calendar.css |
| `coarse-scale` | `1.25` | S2 page.css |
| `segment-radius` | `2px` | S2 DateField.tsx dateSegment |
| `segment-inline-padding` | `2px` | S2 DateField.tsx dateSegment |
| `segment-block-padding` | `2px` | S2 DateField.tsx dateSegment |
| `popup-inline-padding` | `16px` | S2 DatePicker.tsx CalendarPopover |
| `popup-block-padding` | `24px` | S2 DatePicker.tsx CalendarPopover |
| `popup-time-inline-gap` | `16px` | S2 DateRangePicker.tsx time row |
| `popup-range-time-block-gap` | `24px` | S2 DateRangePicker.tsx time row |
| `trigger-size-s` | `16px` | S2 DatePicker.tsx inputButton |
| `trigger-size-m` | `20px` | S2 DatePicker.tsx inputButton |
| `trigger-size-l` | `24px` | S2 DatePicker.tsx inputButton |
| `trigger-size-xl` | `32px` | S2 DatePicker.tsx inputButton |
| `heading-font-fine` | `18px` | S2 Calendar.tsx; Spectrum Tokens title-size-l → font-size-300 (desktop) |
| `heading-font-coarse` | `22px` | S2 Calendar.tsx; Spectrum Tokens title-size-l → font-size-300 (mobile) |
| `weekday-font-fine` | `14px` | S2 Calendar.tsx; Spectrum Tokens title-size-s → font-size-100 (desktop) |
| `weekday-font-coarse` | `17px` | S2 Calendar.tsx; Spectrum Tokens title-size-s → font-size-100 (mobile) |
| `focus-light` | `#4b75ff` | Spectrum Tokens blue-800 → blue-800 (light) |
| `focus-dark` | `#4069fd` | Spectrum Tokens blue-800 → blue-800 (dark) |
| `hover-light` | `#e9e9e9` | Spectrum Tokens gray-100 → gray-100 (light) |
| `hover-dark` | `#2c2c2c` | Spectrum Tokens gray-100 → gray-100 (dark) |
| `trigger-open-light` | `#e1e1e1` | Spectrum Tokens gray-200 → gray-200 (light) |
| `trigger-open-dark` | `#323232` | Spectrum Tokens gray-200 → gray-200 (dark) |
| `trigger-pressed-light` | `#dadada` | Spectrum Tokens gray-300 → gray-300 (light) |
| `trigger-pressed-dark` | `#393939` | Spectrum Tokens gray-300 → gray-300 (dark) |
| `selected-light` | `#3b63fb` | Spectrum Tokens blue-900 → blue-900 (light) |
| `selected-dark` | `#345bf8` | Spectrum Tokens blue-700 → blue-700 (dark) |
| `selected-hot-light` | `#274dea` | Spectrum Tokens blue-1000 → blue-1000 (light) |
| `selected-hot-dark` | `#2549e5` | Spectrum Tokens blue-600 → blue-600 (dark) |
| `range-light` | `#e5f0fe` | Spectrum Tokens blue-subtle-background-color-default → blue-200 (light) |
| `range-dark` | `#0c2175` | Spectrum Tokens blue-subtle-background-color-default → blue-300 (dark) |
| `range-hover-light` | `#8eb9fc` | Spectrum Tokens blue-500 → blue-500 (light) |
| `range-hover-dark` | `#1a3ac3` | Spectrum Tokens blue-500 → blue-500 (dark) |
| `invalid-light` | `#d73220` | Spectrum Tokens red-900 → red-900 (light) |
| `invalid-dark` | `#cd2e1d` | Spectrum Tokens red-700 → red-700 (dark) |
| `invalid-hot-light` | `#b72818` | Spectrum Tokens red-1000 → red-1000 (light) |
| `invalid-hot-dark` | `#b12617` | Spectrum Tokens red-600 → red-600 (dark) |
| `invalid-range-light` | `#ffebe8` | Spectrum Tokens red-subtle-background-color-default → red-200 (light) |
| `invalid-range-dark` | `#571107` | Spectrum Tokens red-subtle-background-color-default → red-300 (dark) |
| `text-light` | `#292929` | Spectrum Tokens neutral-content-color-default → gray-800 (light) |
| `text-dark` | `#dbdbdb` | Spectrum Tokens neutral-content-color-default → gray-800 (dark) |
| `heading-light` | `#131313` | Spectrum Tokens gray-900 → gray-900 (light) |
| `heading-dark` | `#f2f2f2` | Spectrum Tokens gray-900 → gray-900 (dark) |
| `subdued-light` | `#505050` | Spectrum Tokens neutral-subdued-content-color-default → gray-700 (light) |
| `subdued-dark` | `#afafaf` | Spectrum Tokens neutral-subdued-content-color-default → gray-700 (dark) |
| `disabled-light` | `#c6c6c6` | Spectrum Tokens disabled-content-color → gray-400 (light) |
| `disabled-dark` | `#444444` | Spectrum Tokens disabled-content-color → gray-400 (dark) |
