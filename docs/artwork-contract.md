# Spectrum glyph contract

`SpectrumGlyph`, `SpectrumGlyphKind` and `SpectrumGlyphSize` are exported by `ui/internal/glyph.slint` and importable from `@chrovelleaf`. The input properties are `kind: SpectrumGlyphKind` (`search`, `alert-triangle`, `checkmark`, `dash`, `cross`, `asterisk`), `size: ControlSize` (default `m`), `foreground: color` (default `#222`, the SVG fallback), `glyph-size: SpectrumGlyphSize` (default `control`) and `extent: length` (default `0px`). The default kind is `search`. A positive `extent` sets the glyph's square logical size. The glyph preserves the source viewBox and paints the original fills in `foreground`, including its alpha. The host binds each control's state and theme color.

With `glyph-size: control`, use the owning control's size in the following table. For explicit artwork use a supported source tier from `xs`, `s`, `m`, `l`, `xl`, `xxl`, `xxxl`, `xxxxl`. Explicit tiers select their own geometry and nominal extent. Unsupported tiers use the control mapping. Search and AlertTriangle each have one viewBox and use the control mapping for every tier. The pinned mapping was checked in a standalone Chromium fixture against the S2 1.8.2 npm package at DPR 2 with en-US, Arial, light and dark schemes, and a fine pointer (scale 1).

| Kind | S, M, L, XL control size | Exact artwork tiers | Pinned use |
| --- | --- | --- | --- |
| `search` | 16, 18, 20, 22 px from `1lh` | 20 × 20 source viewBox | `src/SearchField.tsx:149–178` |
| `alert-triangle` | 16, 18, 20, 22 px for the in-field error icon | 20 × 20 source viewBox | `src/TextField.tsx:220` and `src/Field.tsx:471–501` |
| `checkmark` | XS, S, M, L at 10, 10, 10, 12 px | XS, S, M, L, XL, XXL | `src/Checkbox.tsx:184–200, 248–251` |
| `dash` | XS, S, M, L at 8, 8, 10, 12 px | XS, S, M, L, XL | `src/Checkbox.tsx:184–200, 248–251` |
| `cross` | S, M, L, XL at 8, 8, 10, 12 px | S, M, L, XL, XXL, XXXL, XXXXL | `src/ClearButton.tsx:55–75` |
| `asterisk` | M, M, L, XL at 8, 8, 10, 10 px | M, L, XL | `src/Field.tsx:129–148` |

Selection binds Checkmark when checked and Dash when mixed. Spectrum displays Dash when both flags are true. Both marks use the same state color. The invalid Checkbox help icon, when enabled by the host, uses `alert-triangle` with `extent` set to 16, 20, 22 or 26 px for S through XL. The SearchField clear button uses Cross when the query is nonempty and the field is editable. In S2 a disabled filled SearchField still lays out its disabled clear icon. Search and Cross inherit the field foreground. Asterisk uses the label foreground. Invalid TextField and TextArea display AlertTriangle inside the input group while enabled. Use `extent` for a host-supplied line height, for example under a different locale or density. See `src/Checkbox.tsx:246–284`, `src/SearchField.tsx:109–114, 127–186`, `src/Field.tsx:129–148, 448–460, 471–501` and `src/TextField.tsx:195–227` at the pinned revision. [React Spectrum S2 source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src)

The glyph is a decorative leaf with no accessible stop, keyboard or pointer behavior, callbacks, or animation. Its owning control supplies accessible state and labels and owns layout, baseline placement, interaction, and any transition. Parent slots can choose different geometry independently of a control's size. For example S/M/L/XL CloseButton uses Cross L/XL/XXL/XXXL. [CloseButton source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/CloseButton.tsx)

## Source and notices

The two `s2wf-icons/S2_Icon_*_20_N.svg` files in S2 are byte-identical to `icons/assets/svg/` in Adobe's Spectrum CSS workflow repository at `37db6450fdc3fa8bb45b27cf6541e5e51dd946f8`. The Search Git blob is `db112b196e81fd4a518a6177da3fe373c656fd02` and the AlertTriangle blob is `c3d38d9b456d64980dd845d64611961e17eeee98`. Use that repository's Apache-2.0 grant and retain its license and Adobe copyright. [Workflow SVG sources](https://github.com/adobe/spectrum-css-workflow-icons/tree/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/icons/assets/svg) · [Workflow license](https://github.com/adobe/spectrum-css-workflow-icons/blob/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/LICENSE)

The UI glyphs are the SVGs imported by `ui-icons/{Checkmark,Dash,Cross,Asterisk}.tsx`. Those wrappers carry an Adobe 2024 Apache-2.0 header. The SVGs sit alongside the wrappers in the Apache-2.0 repository, and their geometry is included in the pinned package's Apache-2.0 compiled modules. Preserve the header and applicable Adobe notice. The independently published Adobe Spectrum CSS `ui-icons/medium` equivalents use compact path rewrites. Derive the native paths from the React Spectrum files that supply the reference geometry. [Pinned UI SVGs and wrappers](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/ui-icons) · [React Spectrum license](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/LICENSE) · [React Spectrum notice](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/NOTICE.txt) · [Spectrum CSS medium glyphs](https://github.com/adobe/spectrum-css/tree/21308ac4b92a5637eebea3e2a6611aab34a7a7b8/ui-icons/medium)

`research/artwork-sources.json` pins the SVG, wrapper, license and typography blobs. The generator checks original Git blob digests, validates supported SVG attributes, and copies the original path commands and viewBoxes into native Slint `Path` elements. Multiple paths keep their original order and fill independently. The Search and in-field AlertTriangle canvas defaults use `typography.json` desktop `line-height-font-size-{75,100,200,300}` from the pinned tokens. The browser comparison confirms these token values against the actual S2 `1lh` at fine density and en-US. [Typography tokens](https://github.com/adobe/spectrum-design-data/blob/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens/src/typography.json) · [S2 size and line-height mapping](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/style/spectrum-theme.ts)

## Other artwork and the font audit

The packaged artwork covers these 23 geometries. Other workflow icons and sizes, other UI icon families, illustrations, product logos, and embedded images remain outside this audit. Audit each origin and license before incorporating those classes. The archive holds the native paths and applicable artwork notices. The browser fixture and source cache are development files.

The browser fixture uses local Arial and compares icon pixels independently of text. The native example uses the host's installed font for captions. Adobe Clean Spectrum VF and the locale fonts selected by S2 `Fonts.tsx` remain external. Adobe's web font license excludes embedding in mobile and desktop apps. Neither a redistributable runtime font nor Adobe Clean font metrics were needed for this artwork comparison. [S2 font configuration](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Fonts.tsx) · [Adobe web font licensing](https://helpx.adobe.com/fonts/web/font-licensing/webfont-licensing.html)

## Run the example and comparisons

Run the example with Slint 1.19.1 and `SLINT_BACKEND=winit-software`. It shows S/M/L/XL for every kind and sets the alert foreground through the public API.

```sh
cargo run --locked --manifest-path examples/artwork/Cargo.toml
```

Run the checks below from the repository root. The generator uses Node 24 and defaults to an ignored `.project-local/artwork-source` cache. Run without `--check` to regenerate the Slint module and workflow license from the verified blobs. Install the pinned Chromium from the existing reference lock before the first browser comparison.

```sh
node tools/generate-artwork.mjs --check
cd reference
npm ci --ignore-scripts
npm exec -- playwright install --only-shell chromium
cd ..
node reference/artwork.mjs --verify
node tools/check-consumer-package.mjs --artwork
```

The comparison verifies counts, exact compiled path selection, viewBoxes, element dimensions, and foregrounds in public Checkbox, SearchField, TextField and TextArea states and every source tier. It then renders each observed glyph on a fixed neutral background alongside the original licensed SVG and the native output. Both themes cover 83 control and exact-tier cases, including cases with no glyph. Each comparison atlas has 91 swatches, including positive extent override, unsupported-tier fallback, translucent foreground and fully transparent foreground. The script writes the raw browser observations, three PNGs per theme, and per-swatch coverage overlap, painted bounds, differing edge pixel counts, and solid channel errors to `reference/artifacts/artwork/`. Set `ARTWORK_OUTPUT_DIR` to an ignored shared location to retain cross-platform captures. The acceptance limits are at least 0.92 coverage overlap with Slint and 0.97 with the original SVG, at most one device pixel difference on each painted bound, and at most three channel values of difference in solid fills.

The generated TSV inputs can also be passed to a Linux build of `chrovelleaf-artwork --capture INPUT OUTPUT` to reproduce the offscreen matrix. Name the files `light.rgba` and `dark.rgba` under a single directory and pass it as `ARTWORK_NATIVE_CAPTURE_DIR` when running `node reference/artwork.mjs --verify` on the browser host. On the provisioned WSL distribution, `node tools/check-consumer-package.mjs --artwork --wslg` builds the native example from the crate archive with each backend feature and verifies actual display sockets and frames.

## Observed platform results

| Environment | Verified |
| --- | --- |
| Windows 11 x64 build 26200, Slint 1.19.1 | The archive built both the existing consumer and the artwork consumer. The winit software example opened and returned a 432 × 288 snapshot at scale 1. The offscreen Slint software atlases at scale 2 passed every sample against Chromium 141.0.7390.37 with software rendering, sRGB, en-US, scale 1 fine pointer and both themes. |
| Fedora 44 x64 under WSL2 kernel 6.6.114.1, WSLg Wayland | The packed consumer committed a configured `xdg_toplevel` with a shared-memory frame on the projected Wayland socket. Fedora offscreen Slint software atlases at scale 2 were byte-identical to the Windows offscreen atlases in each theme. |
| Fedora 44 x64 under WSL2 kernel 6.6.114.1, WSLg XWayland | The packed consumer's window was viewable on the projected X11 socket and the server advertised XWAYLAND. The Fedora offscreen comparison used the same software renderer. |
| Native Linux Wayland, native Linux X11, macOS | Untested. |

The minimum coverage overlap between the locked SVG and the npm-rendered Chrome artwork was 0.98453 in light and 0.98414 in dark. The npm build optimizes path commands and rounds coordinates, including rewriting the rounded cap of several Dash variants. The minimum overlap with Slint was 0.93941 in both schemes. The largest painted-bound delta was one device pixel and the largest solid channel error was three values in light and two in dark. The largest coverage delta occurred at the edges of the XS Dash. These results include renderer antialiasing and upstream path optimization. The atlas isolates glyphs from surrounding layout, and the comparison covers fine density and installed Arial only. Native composited screenshots at fractional scale, other locale metrics, touch density and forced colors remain unmeasured here.
