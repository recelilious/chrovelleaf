# Accessible names for ColorSwatch and ColorSwatchPicker

## Pinned contract

S2 1.8.2 `src/ColorSwatch.tsx` forwards swatch naming props to React Aria Components 1.22.1 `dist/private/ColorSwatch.mjs`. The S2 picker creates an option around each swatch in `src/ColorSwatchPicker.tsx`. In Chromium's accessibility tree, the option obtains its accessible name from that child image. React Aria Components `dist/private/ColorSwatchPicker.mjs` independently computes `textValue` for list keyboard search. The default accessible name of the picker comes from `colorSwatchPicker` in its package dictionary.

React Aria 3.53.1 `dist/private/color/useColorSwatch.mjs` exposes an image. A nonempty `colorName` overrides the derived name, including for alpha zero. The hook appends a separate `aria-label` after a comma and a space. When supplied, `aria-labelledby` names the image using its own ID followed by the external references. The Slint `label` property is the complete authored name and corresponds to the color-name override. The native API has no separate swatch author-label or DOM reference-composition prop.

For an unnamed fully transparent color, use the React Aria `transparent` dictionary entry. Every other unnamed color uses React Stately 3.51.0 `dist/private/color/Color.mjs#getColorName`. Its OKLCH classification distinguishes black and white before it applies partial transparency. The remaining colors use the pinned lightness, chroma and hue thresholds, including the brown/orange change, low-light yellow/green shift and mixed hue intervals. Fractional RGB stays fractional. HSL and HSB are rounded to sRGB byte channels for this classification, as upstream's `toRGB` does. For the applicable partially opaque colors, the name formats (1 − alpha) as a rounded whole percentage with the selected locale's percent pattern.

A host can change a provider's locale or a swatch label while the control is present. The names update, and the picker retains independently selectable keys and the current selected key. The picker forwards native item selection through the existing keyed action. Stock Windows exposes Image, List and ListItem. Stock AT-SPI exposes image, list-box and list-item. The Chromium reference exposes image, listbox and option, respectively. The browser also publishes a localized swatch role description. This change addresses node names at the existing native roles.

The dictionaries provide 34 locales. Exact locale keys take precedence, including separate Portuguese and Chinese translations. Otherwise take the first compatible language as in `@internationalized/string` 3.2.10 `LocalizedStringDictionary.mjs`, and use English for languages outside the dictionary. Name templates preserve punctuation and collapse whitespace the same way as the pinned React Stately formatter. RTL direction is independent of locale.

## Source and redistribution

The React Aria and React Aria Components tarballs name release commit `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`. React Stately names `1abc52dd5ad238143f168912963ff3ad932547a4`. The scoped color dictionaries are in `dist/private/intl/color` and its generated index in React Aria and React Stately. The picker default name comes from the React Aria Components dictionary. All three include the same Apache 2.0 license text already shipped as `ui/generated/licenses/react-spectrum-s2.LICENSE`. Retain Adobe's source attribution in the adapted Slint implementation and generated dictionary. Archive integrity and sources belong in the distribution inventory. The generation host's locale data supplies percent patterns and digits under the project's bundled Unicode license.

## Unmodified archive baseline

The integrated source at `5bdedf194a8b6d4de087b4aa17a4f0a94d8a2319` produced a 173-file archive, SHA-256 `633d42816502e06095741397ee8b0ab41c270daf2088c3e39990af6fce27bcfe`. The fixture compiled against the extracted package before changing the runtime.

Pinned Chromium 141.0.7390.37 supplied computed names from CDP's accessibility tree for 48 color cases in each of the 34 dictionary locales, six fallback locales, and two live update stages. The Windows 11 build 26200 stock Slint 1.19.1 UI Automation baseline disagreed on 5,960 of 6,048 names. That includes 1,972 standalone image names, 1,972 picker option names and 2,016 list names. For example, the partly transparent red swatch and option reported `#FF0000` against Chromium's `vibrant red, 58% transparent`. The native default list name was `Color Swatches`. All 2,016 selected options remained selected and the existing host-label overrides updated.

The two stock AT-SPI baselines from the same archive on Fedora Linux 44 and WSLg each reported the same 5,960 differences, including on frameless Wayland.
