# Indicator API contract

`ProgressBar`, `ProgressCircle` and `Meter` are named imports from `@chrovelleaf`. The reference is React Spectrum 2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, with React Aria Components 1.22.1 and React Aria 3.53.1 locked by `reference/package-lock.json`. The color and dimension source is Spectrum Tokens 15.9.1 at `a7c33c00c13b543ab75f71e0bd0360a1fed394a3`. The authoritative archive digests are in `research/upstreams.json`.

## Properties and state

| Properties | ProgressBar | ProgressCircle | Meter |
| --- | --- | --- | --- |
| `minimum`, `maximum`, `value` (float) | `0`, `100`, `0` | Same | Same |
| `size` | `ControlSize.m`, S–XL | `ProgressCircleSize.m`, S–L | `ControlSize.m`, S–XL |
| `label` (string) | Empty, optional visible text | — | Empty, optional visible text |
| `accessibility-label` (string) | Defaults to `label` | Empty. Supply a name for the progress node. | Defaults to `label` |
| `value-text` (string) | Empty selects default percent text | — | Empty selects default percent text |
| `label-position` | `IndicatorLabelPosition.top`, `side` | — | `IndicatorLabelPosition.top`, `side` |
| `wrap-side-value` (bool) | `true`. Set false for a single line. | — | Same |
| `direction` | `IndicatorDirection.ltr`, `rtl` | Clockwise in both locales | `IndicatorDirection.ltr`, `rtl` |
| `variant` | — | — | `MeterVariant.informative`, `positive`, `notice`, `negative` |
| `indeterminate` (bool) | False | False | — |
| `reduced-motion` (bool) | `false`, an explicit stationary policy | Same | — |
| `static-color`, `container-color`, `dark` | `StaticColor.none`, themed base surface, `ChrovelleafTheme.dark` | Same | Same |
| `coarse-input` (bool) | `ChrovelleafTheme.coarse-input` | Same | Same |

All are input properties. These are read-only displays. They have no focus stop, pointer handling, callbacks, child slots or keyboard transitions. The expected sequence is that Tab moves directly from the previous focusable control to the next one. Changing any input updates the display and semantics in place. Native label text uses `ChrovelleafTheme.font-family`, or the window's font when the theme has no override. A host may bind a localized `value-text` or a measurement with units. Default visible text is the rounded, clamped normalized percentage in `en-US` style. Browser labels can contain arbitrary React children and accept `Intl` format options. Native labels and overrides use host-supplied strings.

For a finite ascending range, clamp using `min(maximum, max(minimum, value))` and fill `(clamped - minimum) / (maximum - minimum)`. Equal endpoints produce zero fill and expose the common endpoint. Reversed endpoints yield full fill, preserve both supplied bounds and expose `maximum` as the current value, as observed in pinned Chromium. With `minimum=8`, `maximum=4` and `value=6` the display and description show `100%` and the numeric value is `4`. A nonfinite minimum falls back to zero and a nonfinite maximum collapses to the effective minimum. A NaN input uses the effective minimum before clamping, and infinite values saturate at the endpoints. An indeterminate progress control suppresses the visible value text and current numeric value regardless of the host override.

## Source and rendering rules

| Control | Pinned source and native rule |
| --- | --- |
| ProgressBar | `src/ProgressBar.tsx`, `src/bar-utils.ts`, `src/Field.tsx`, `src/style-utils.ts`, `style/spectrum-theme.ts` and `dist/private/ProgressBar.css`. The top layout places label and value on the first row and spans the track below. The side layout orders label, track and value in inline order and mirrors it in RTL. An absent label removes visible value text. The indeterminate side layout has only label and track. A rounded 4/6/8/10 px fine track clips the same-height fill, anchored at inline start for determinate mode. Coarse geometry scales by 1.25 except the 12 px column gap, which is constant. |
| ProgressCircle | `src/ProgressCircle.tsx` and `dist/private/ProgressCircle.css`. Diameter is 16/32/64 px at fine density and 20/40/80 at coarse density. The stroke stays 2/3/4 px in both density profiles, and its centerline radius is diameter / 2 minus half the stroke. The foreground arc originates at twelve o'clock, increases clockwise and has rounded ends. 0% has no foreground and 100% closes the foreground ring. |
| Meter | `src/Meter.tsx`, `src/bar-utils.ts`, `src/Field.tsx`, `src/style-utils.ts`, `style/spectrum-theme.ts` and `dist/private/Meter.css`. The same determinate track and top/side layout show bounded measurements. A constrained side value wraps at word boundaries, preserves the track minimum and grows the widget height. Four severity palettes affect the fill. Static color also overrides the variant color. |

The family-specific generator links the reference rules to the pinned tokens and to `ui/generated/indicator-tokens.slint`. Use the shared D50 lightness helper for static auto. The browser's `src/bar-utils.ts` uses typographic baseline alignment. The wrapper in `src/Field.tsx` inherits the host font while its inline label uses `fieldLabel()` from `src/style-utils.ts`. Each wrapped top-label line needs the larger ascent and descent of those two line boxes. `centerPadding()` uses the host line height to center the space after the label. The plain pinned Chromium fixture measures an 18 px host line box on Windows (Times New Roman, 16 px) and a 22 px box on Fedora (Noto Sans, 16 px). Its fine label line-height is 18 px in both runs. Use the native window's font metrics for the host line box and preserve the existing single-line and side layout. The wrapped Meter value aligns to inline start inside its end column. Chromium can let an unbreakable string paint beyond its column. Native text stays inside its allocated column, and accessibility still exposes the complete string. Slint `Path` must be enabled for the circle with the software renderer using Slint's `software-renderer-path` Cargo feature.

## Forced-color comparison

Use the effective `ChrovelleafTheme` settings when the host supplies an active system palette. Compare the resulting pixels with the public S2 controls under Chromium forced-color emulation. Record the computed system colors so the native host can supply the same palette. Use a second synthetic palette with distinct roles to expose accidental substitutions. Label simulated palettes separately from operating-system observations. [Host preferences](preferences.md)

| Surface | Pinned S2 paint rule |
| --- | --- |
| ProgressBar and Meter | `src/bar-utils.ts` uses a ButtonFace track and a solid 1 px ButtonText outline outside the clipping box. `src/ProgressBar.tsx` and `src/Meter.tsx` use ButtonText for the fill. The pinned browser computes CanvasText for both visible label slots. |
| ProgressCircle | `src/ProgressCircle.tsx` layers a full ButtonText ring, a narrower Background track and a ButtonText arc on the same centerline. Chromium resolves Background to Canvas. At a 16 px root font size the outer and foreground strokes are 2/3/4 px for S/M/L. The inset track is 1/2/3 px. |

The indicators follow `ChrovelleafTheme.forced-colors` and the effective shared palette properties. Forced colors take precedence over static overlays and Meter severity when the roles needed by the control are available. A transparent role denotes missing data. A linear indicator needs ButtonFace and ButtonText, plus CanvasText if it has a visible label. A circle needs Canvas and ButtonText. Inactive mode and a missing required role use ordinary or static token colors. Palette changes preserve bounds, wrapping, accessibility and the running phase. The indicator's host owns the backdrop. [Verification](indicators-verification.md#forced-color-palette) · [Issue 361](https://github.com/recelilious/chrovelleaf/issues/361)

## Constrained value text

`src/ProgressBar.tsx` and `src/Meter.tsx` both use `fieldLabel()` from `src/style-utils.ts` for the value. The browser uses normal whitespace and allocates its value through the shared grid from `src/bar-utils.ts`. At 132 px, pinned Chromium wraps `7 of 20 GB` across two fine or three coarse side rows on Windows and places them at inline start in the value column. The top case fits on one line. The 132 px unbroken-value example overflows the inline end in both layouts, and the top track grows with its grid. The native contract keeps the track, label and value in their allocated width. ProgressBar uses inline-end alignment when the side value fits on one line and switches to word wrapping and inline-start alignment when the measured value spans multiple lines. Meter keeps its inline-start alignment when side value wrapping is enabled and the words fit. An unbroken value wider than its column elides, and the top layout retains space for the label. The complete formatted value remains the accessible description.

## Motion

`src/ProgressBar.tsx` starts at `-70%` and travels to `100%` of the track width, with a `70%` wide pill and reversed start/end coordinates for RTL. The timing is `cubic-bezier(.45, 0, .4, 1)`, with zero delay and a 1000 ms repeat. `src/ProgressCircle.tsx` adds one clockwise turn on top of the determinate twelve-o'clock origin using `cubic-bezier(.6, .1, .3, .9)`. A second curve `cubic-bezier(.25, .1, .25, 1.3)` interpolates 25% → 80% → 25% arc length at 0, 300 and 1000 ms. Both start immediately on entry. The pinned Chromium controls keep their animation instances and advance their phase across a live `prefers-reduced-motion` change in either direction. Both retain absent current values in indeterminate mode. An ancestor with `display: none` removes the animations and accessible nodes. Restoring display creates new cycles. CSS `visibility: hidden` suppresses presentation and accessibility while preserving the browser timeline.

The native default follows that continuation across system motion snapshots. The existing per-control `reduced-motion` input stays explicit. `true` suppresses the cycle and displays a centered bar pill or a stationary quarter arc. Set the property directly for an application policy, or bind `reduced-motion: ChrovelleafTheme.reduced-motion` on controls that should follow the shared host preference. An explicit `false` requests continuation. Switching to determinate state or setting local `visible: false` also stops the clock. Leaving any of those inactive states starts a new cycle from phase zero. Bind an ancestor's display condition to the control's `visible` property when its restoration must restart the cycle. A determinate value update renders immediately.

## Accessibility

The browser references are `react-aria-components/dist/private/{ProgressBar,Meter}.mjs` and `react-aria/dist/private/{progress/useProgressBar,meter/useMeter}.mjs`. Both use the visible label or an explicit name and publish the clamped numeric value, bounds and formatted text. Indeterminate progress retains only the name, role and bounds. Slint 1.19.1 provides a progress-indicator role and numeric value slot. The native Meter uses that role as a fallback for the unavailable meter role, and formatted text is the accessible description when it is exposed. The Slint/AccessKit adapter treats an empty `accessible-value` as a string and does not expose it as a current numeric value. The visual labels have an empty accessible name so the progress node owns the name and value description.

## Verification conditions

`reference/indicators.mjs` runs pinned Chromium at DPR 1, 500×2680 CSS px, sRGB, en-US/LTR and ar-SA/RTL, with fine light, fine dark, coarse light and reduced-motion light profiles. It samples the animations at 0, 150, 300, 500, 750, 999, 1000 and 1300 ms by setting the browser animation time. The cases cover range boundaries, defaults, one- through three-line top labels in both directions, side labels, all sizes, four severity variants, explicit and auto static colors on known backdrops, circle endpoints, narrow Meter values and keyboard sequences. Native comparisons use the same case properties, logical dimensions and motion phases. The accessibility probes check complete names and numeric values for the narrow label cases. [Verification commands and platform results](indicators-verification.md).
