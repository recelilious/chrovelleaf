# Color control contract

Issue #36 covers six named imports from `@chrovelleaf`. The S2 paths below refer to the tarball and revision in the upstream lock. Inherited behavior refers to integrity-locked React Aria Components 1.22.1, React Aria 3.53.1 and React Stately 3.51.0. The reference runs only in development. [Upstream lock](https://github.com/recelilious/chrovelleaf/blob/main/research/upstreams.json) · [Reference dependency lock](https://github.com/recelilious/chrovelleaf/blob/main/reference/package-lock.json)

## Value model

`ColorValue` contains `space: ColorSpace`, `first`, `second`, `third` and `alpha` as floats. Channel order is RGB (red, green, blue), HSL (hue, saturation, lightness), or HSB (hue, saturation, brightness). The following domains, increments and page increments come from React Stately `dist/private/color/Color.mjs#getChannelRange`.

| Channel | Domain | Step | Page |
| --- | --- | --- | --- |
| Red, green, blue | 0–255 | 1 | 17 |
| Hue | 0–360° | 1° | 15° |
| Saturation, lightness, brightness | 0–100 | 1 | 10 |
| Alpha | 0–1 | .01 | .1 |

`ColorModel` exposes native pure functions `convert(value, space)`, `from-color(color)`, `display(value)`, `channel(value, channel)`, `with-channel(value, channel, amount)` and `hex(value)`. Clamp out-of-domain channels, preserve alpha across conversions, and quantize at the Slint sRGB paint and hex boundaries. Keep unrounded channels in the color model. Cylindrical conversions carry hue across achromatic intermediate states. Equal RGB channels use zero hue. An RGB channel difference that is representable in the original domain determines hue even near gray. Use the closed hue interval on linear tracks and on the area. Wheel keyboard input treats 0° and 360° as the same position. The typed color API accepts only these three sRGB-derived spaces. Optional overrides for accessible names and formatted channel values allow application localization.

Interactive controls expose in-out values. Host edits update visual geometry, text and accessible values without writing back or emitting change events. For a user edit, assign the new value before emitting `changed(ColorValue)`. Unchanged values do not emit `changed`. The pointer lifecycle has `change-ended(ColorValue)` on completion of an accepted gesture for the area, slider and wheel. A canceled grab retains the last live value and clears the gesture. Accessible increment, decrement and set-value use the same channel ranges. No browser runtime, window or device backend is required by the library.

## ColorArea

S2 `src/ColorArea.tsx#ColorArea` and React Aria `dist/private/color/useColorArea.mjs`, `useColorAreaGradient.mjs`, React Stately `useColorAreaState.mjs` supply the reference. Default value is opaque white in RGB. A `color-space: ColorSpace` defaults to `value.space`. `x-channel` and `y-channel` default to the first two chromatic channels, with exclusions from a supplied axis applied before choosing the other. Both axes may explicitly select the same channel or alpha. The reference rejects a chromatic channel unavailable in the working space. Chrovelleaf treats it as an omitted axis to keep rendering during host color-space changes. Alpha stays fixed unless selected as an axis.

The preferred surface is 192 × 192 logical pixels, with 64 px minima. Use the source gradient layer order, based on the held channel, and mirror X in RTL. X grows with logical inline direction and Y grows upward. Normalize against the whole area, including coordinates at the boundaries and during an outside drag. Thumb display is opaque. The outline is gray-1000 at 10% inside the edge, with the default S2 radius. Disabled uses the disabled fill and omits the outline and gradient.

RGB paint assigns each channel independently, matching the source's screen-blended primary ramps. HSL and HSB paint the hue, saturation and lightness or brightness layers in that back-to-front order, omitting the held channel as a gradient. Hue uses matching 0° and 360° endpoints. Lightness composites through transparent at 50% and brightness fades from black to transparent. The value's alpha affects neither gradient paint nor the visible handle fill.

Tab enters one slider stop. Left and Right route to X, respecting RTL. Up and Down route to Y. Shift increases the amount to a page step. Page Up and Page Down act on Y. Home and End move X by one page toward the written start and end. The most recently keyboard-adjusted axis owns focus within the control. Pointer entry starts with X. Expose the two axis sliders, channel values and orientations in a group, with native role-description support recorded separately.

Validate default white/green-blue corners, HSB saturation/brightness and HSL hue/lightness, fixed channel and alpha, swapped and inferred axes, repeat and Shift, RTL, release outside, cancellation, focus versus pointer, disabled behavior, and alpha-independent sample pixels. Sample 0%, 25%, 50%, 75% and 100% along the axes and inspect the outline and handle separately.

## ColorField

S2 `src/ColorField.tsx#ColorField`, `Field.tsx` and `style-utils.ts` supply field geometry. React Aria Components `dist/private/ColorField.mjs` chooses the branch. React Aria `dist/private/color/useColorField.mjs` and `useColorChannelField.mjs`, React Stately `useColorFieldState.mjs` and `useColorChannelFieldState.mjs` supply editing and commit rules.

Default M, top label and start alignment. Support S/M/L/XL, label, description, error, placeholder, a non-interactive text prefix, required, read-only, enabled, locale and direction. `name` supplies the label when `label` is empty. `has-value` distinguishes an empty field from a color, and `value` holds the last color. `channel: ColorChannel` defaults to `automatic` (hex mode). Channel mode uses the color's space by default, allows `color-space` and reuses numeric formatting and commit behavior. Preserve the other channels when editing. A numeric edit from empty starts with black.

Hex mode accepts a draft of up to six ASCII hex digits with an optional leading hash. Commit on Enter and loss of focus. Accept 3 or 6 digits, expand shorthand, and display uppercase `#RRGGBB`. Empty commits clear the semantic value. An incomplete or invalid commit restores the canonical field text. Arrow Up, Arrow Down, Page Up and Page Down change the packed RGB integer by one, with byte carry and clipping. Home and End target black and white. Expose the text editor as the focus target. The numeric channel branch follows the shared numeric field's editable-value semantics. The host can call `focus-editor()` and `select-all()`. For emptiness changes the callback's value argument is accompanied by the already-updated `has-value`.

Validate empty handling, host updates while editing, hash and shorthand paste, invalid rejection, Enter and blur, repeated stepping across byte carry, clipping, percent and alpha, German numeric input, read-only, disabled, prefix and validation geometry. IME composition and native accessibility text entry require separate observations.

## ColorSlider

S2 `src/ColorSlider.tsx#ColorSlider`, React Aria `dist/private/color/useColorSlider.mjs` and `dist/private/slider/useSliderThumb.mjs`, React Stately `useColorSliderState.mjs` supply the reference. Bind `value`, `channel`, and optionally `color-space`. Upstream requires an input value and channel. The Slint defaults (white and the first channel of the working color space) keep a default instance drawable. Orientation defaults to horizontal. Main dimension defaults to 192 px and the track is 24 px thick. Label and output sit above the horizontal gradient with a 4 px gap. Vertical hides both while keeping the accessible name. Alpha draws a centered checkerboard with 16 px repeat and `#e1e1e1` and white quadrants. Hue uses the rainbow, lightness uses a center stop, and other channels interpolate endpoints from the held channels. Disabled uses the solid disabled fill.

Pointer presses on the track and thumb change the selected channel. Values snap to source steps. Horizontal reverses under RTL and vertical grows upward. Left and Right follow writing direction, Up increments and Down decrements. Shift and Page Up/Down apply page steps. Home goes to the minimum and End the maximum. Repeated keys make independent changes. The accessible slider exposes minimum, maximum, step, orientation and current formatted value. The default hue label uses up to three fractional digits for host values, following React Stately's narrow degree format. ColorField's hue draft displays whole degrees.

Validate min/mid/max pointer, drag outside/cancel, vertical RTL, boundary and page movement, value text, repeated keys, disabled hints, alpha checker sampling and lightness midpoint.

## ColorSwatch

S2 `src/ColorSwatch.tsx#ColorSwatch`, React Aria Components `dist/private/ColorSwatch.mjs` and React Aria `dist/private/color/useColorSwatch.mjs` supply the reference. A standalone swatch is a non-focusable named image. Bind `value: ColorValue` (transparent white by default) and optionally `label`. `ColorSwatchSize` XS/S/M/L maps to 16/24/32/40 px, default M. `ColorSwatchRounding` defaults to `rounded` (S2 default), with `none` and `full`. Use a gray-1000 at 42% 1 px inside border. Partial transparency uses the edge-anchored `#e6e6e6` and white checker with 16 px repeat. Fully transparent or omitted colors use the red-900 diagonal slash, ±2 px about the center of the diagonal.

Validate all sizes and rounding, standalone non-focusability, opaque, 50% alpha and zero alpha under both themes and custom label. The fallback description uses hex when no host-supplied localized color name is available.

## ColorSwatchPicker

S2 `src/ColorSwatchPicker.tsx#ColorSwatchPicker` and `#useWrapper`, and React Aria Components `dist/private/ColorSwatchPicker.mjs` with `ListBox.mjs` supply the reference. Bind `items: [ColorSwatchItem]` (key, value, label, disabled) and `selected-key`. Keys are unique and nonempty. Empty is no selection. Single selection, without toggling an active item off. Upstream derives ID from hexa and defaults to matching opaque black. The native keyed API preserves duplicate-looking items independently and waits for the host's initial key. Picker defaults to M, no rounding and regular density. `ColorSwatchDensity` compact/regular/spacious maps to logical gaps of 2/4/6 on fine input and the source coarse-input scale where the S2 style uses `space()`. Use a wrapping grid. Selections display two inner 2 px outline bands (gray-900 and gray-25). Keyboard focus uses a 2 px ring offset 2 px.

Tab enters at the selected enabled item or first enabled item. Arrow and Home/End movement moves focus without selection, follows RTL for horizontal keys and skips disabled entries. Space/Enter select the focused item. A pointer release selects the original item when released inside; cancel/outside release leaves selection. Accessibility exposes a list with selectable items and routes their default action through the same key-based selection. Reorder or replacement keeps selection and focus by key where possible, and removes stale focus from the active traversal. `selection-changed(string)` runs after updating `selected-key`.

Validate duplicate colors, preselection and host override, wrapping/reflow, model reorder, disabled navigation and access, RTL, pointer-outside cancellation, keyboard focus and selection outline.

## ColorWheel and shared handle

The native ring uses Slint's conic brush on a path with a clear circular hole. Its pinned S2 ramp has thirteen opaque color stops at 30° intervals and interpolates encoded sRGB channels between adjacent stops. The equal red endpoints meet at 3 o'clock. Each logical wheel retains its 24 px track through scaling and resizing.

S2 `src/ColorWheel.tsx#ColorWheel`, React Aria `dist/private/color/useColorWheel.mjs` and React Stately `useColorWheelState.mjs` supply the reference. `size: length` defaults to 192 px and clamps to at least 175 px. The track is 24 px thick with inside and outside 1 px gray-1000/10 outlines. Use the clockwise full-saturation rainbow, with red at 3 o'clock and no direction mirroring. Accept HSL/HSB; convert RGB to HSL. Default value is opaque HSL (0, 100, 50). Display the handle at the radial center of the ring, with full saturation, lightness 50 and opacity 1. The handle and the track strictly between the two radii start a gesture. A captured drag may move outside the ring. The exact center has no direction. Arrow Right/Up increments hue and Left/Down decrements, Shift and Page keys adjust by the source page step with wrap. Home and End send the range input's endpoints through hue wrapping. Both select 0° from interior hues, and End preserves a current 360°. These keys emit `changed` only when the hue changes and skip `change-ended`. Expose a named hue slider. Test cardinal and diagonal angles, center/outside and exact-edge hits, wrap at zero, preserved complementary channels, disabled, RTL, fixed ring thickness when resized, and center transparency.

S2 `src/ColorHandle.tsx` uses a 16 px handle, growing to 32 px on visible focus with a 150 ms transition and a white 2 px ring with black at 42% inside and outside. The disabled fill and outline follow the source. The 50 × 66 px drag loupe sits 12 px above the resting handle edge in the document overlay. Enter and exit translate by 8 px and fade over 125 ms. The pinned S2 `style/spectrum-theme.ts` maps both timings to `cubic-bezier(0.45, 0, 0.4, 1)`. Native reduced motion disables transition time. Test keyboard vs pointer focus, mid-transition reversal and grab end. Native clipping, loupe stacking, exact rasterization, role differences and locale coverage are tracked in the verification record. The outer loupe path from S2 `src/ColorHandle.tsx` is distributed under [Apache 2.0](../ui/generated/licenses/react-spectrum-s2.LICENSE).

## Comparison conditions

Use one dedicated headless Chromium Spectrum fixture and one external native Slint consumer with matching explicit theme, fine input, 1× scale, color values and logical coordinates. Compare observed values and event order independently of pixels. Use targeted Slint window events for automated state checks. Check that wheel keys wrap before rounding to a step and return to 0° when the rounded step reaches 360°. Native OS focus transfer, AT, IME, physical timing and additional DPI values are separate evidence. Serialize real foreground input with the project desktop wrapper. Report Windows winit/software and tested WSLg Wayland and XWayland cells individually; retain untested cells for other environments.
