# ColorSwatchPicker typeahead

## Pinned contract

S2 1.8.2 `src/ColorSwatchPicker.tsx#useWrapper` wraps each swatch in a React Aria Components 1.22.1 option. `dist/private/ColorSwatchPicker.mjs` supplies `color.getColorName(locale)` as its searchable `textValue`. An authored swatch name replaces the accessible name while leaving the search value derived from the color. The standalone transparent name comes from the React Aria dictionary and the search value still follows React Stately 3.51.0 `Color.getColorName`. For example, the option for fully transparent white responds to a prefix of “white” even when its accessible name is “transparent”.

React Aria 3.53.1 `dist/private/selection/useTypeSelect.mjs` appends accepted printable keydowns within a 1,000 ms inactivity window. `ListKeyboardDelegate.mjs#getKeyForSearch` checks the focused item first, then later eligible entries, and wraps to the first eligible entry if needed. The order is collection order in both reading directions. Identical derived names remain distinct when their collection keys differ. Repeated input appends to the current prefix and does not cycle. An unsuccessful printable search clears the buffer immediately, leaving focus and selection in place. The picker retains an active buffer during Tab re-entry, named keys and live locale changes. Unmodified printable text matches against the current locale's derived names.

Space in an active search appends a space and refreshes the deadline even if the extended prefix matches nothing. Otherwise Space selects on keydown. Enter selects the current eligible focus target regardless of the search buffer. Typeahead itself moves only focus, preserving the host's selection and firing no change callback. A repeated activation of the current selection fires no duplicate callback.

The pinned ListBox builds its match delegate with `Intl.Collator` using search collation and base sensitivity. The browser checks a prefix of the same UTF-16 length as the query. Pinned Chromium matched French `Tre` against the start of `Très sombre Gris`. Native declarative search uses the localized words, case-insensitive prefixes and character equivalences from the pinned browser. The implementation and evidence record the supported normalization and its differences from general ICU search. IME marked text is separate from committed keyboard input.

The stock Slint-only import uses equivalence classes derived by comparing the full printable BMP input repertoire to the derived-name vocabulary with the pinned search collator. The classes preserve script and locale distinctions, and group case, accents and compatibility forms only when the collator equates them with a vocabulary character of the same UTF-16 length. Native prefix matching compares the resulting folded strings. The lookup reuses the keyed navigation range traversal and the existing perceptual naming data. General multi-character collation, arbitrary locale extensions and marked-text input require separate work.

## Unchanged archive

Headless Chromium 141.0.7390.37 first replayed 12 profiles from `reference/swatch-picker-typeahead-cases.json`. The unmodified 175-file archive came from `0fbf76bf4e044cdfa7ba8b82e91b7e13d0c36742`, SHA-256 `394636621ea3aba12c476a0817241d0aabbee3656249702ca9a1b810aafa9efc`. Its independent Windows stock Slint client differed on 88 transitions. In the authored-label case, Windows kept focus on black when Chromium moved to white. After the same printable prefix, Windows treated Space as activation and Chromium retained the previous selection. The two disabled profiles use the direct React Aria item API because the S2 wrapper supplies no item-disabled prop.

## First implementation and review

The revised 175-file archive from `2f037bec977e046da0e3b173af2743cec3b47eeb` has SHA-256 `0272cccbee73c92e5236a906910e2f4483e5130e408e935fca0a94177128c21c`. Fresh and retained LF audit JSON agreed at `f9fef9f507aa438dda9fb225aca2342fb213afe102f8a9ece2a86d197de97923`. The normalized case plan and pinned Chromium trace have SHA-256 `9fb30eeda3be4ac25f7135ff5bf57b3d741640727d76f5fe9145678200c287a7` and `9d407c1d7eee31a4ac7d75eb7eedebebf369e6b99d8411b422d7476b70a42a93`, respectively.

On 2026-12-12, the stock Windows 11 client and both Fedora Linux 44 WSLg clients matched all 116 transitions in the 12 typeahead profiles at 1×. The clients used Rust 1.96.0, Slint 1.19.1 and winit/software. Both WSLg protocols ran on WSL2 kernel 6.6.114.1-microsoft-standard-WSL2. The 116-transition comparison JSON was identical across the three clients, SHA-256 `b4ca6d1fcc9e7a34517ab22e589861fdbfae1e66468abc830afc25443f109454`.

The same clients passed the prior 24-profile navigation matrix. The packaged Windows consumer also repeated the [6,912-name UI Automation comparison](swatch-names-verification.md#reviewed-archive), including transparent names and explicit host labels.

The WSLg Wayland capture confirmed a configured frameless window and a committed shared-memory buffer. XWayland confirmed a viewable window. Each transport receipt comes from a frame-only launch. Separate launches of the same executables supplied the targeted typeahead and navigation captures.

| Transport | Frame-only receipt JSON SHA-256 |
| --- | --- |
| WSLg Wayland, frameless | `0accae9c700489b925c03b04f76d14fa441172b62ac77f8e9b6f4f4ec48e8b66` |
| WSLg XWayland | `0a1736ee088aa8fbcbaee5db9c4da01418ffdbaba064b29399f21e1f4cfedc3b` |

The keyboard results cover targeted committed input. Physical keyboard and IME composition, decorated WSLg Wayland, native Linux outside WSLg and macOS remain untested for this matrix.

Independent review replayed seven profiles against this archive and observed twelve differences. With black selected and focused, pinned Chromium moved focus to white for each of fullwidth `ｗ`, circumflex `ŵ`, acute `ẃ` and circled `ⓦ`. The initial archive remained on black and subsequent Enter used that stale focus. Expanding the main comparison to include those cases and the French fullwidth `ｂ` produced 15 differences on the first Windows archive. The expanded plan also checks that Swedish `å` and `a` remain distinct, and that a supplementary mathematical `𝔴` does not match the two UTF-16 units at the start of “white”.

## Reviewed archive

The reviewed 175-file archive at `d5e28a12ec6ad604d8a4159105fe73d7d74efc10` has SHA-256 `5c4b3c8d6507a1453a82661b8b0fdcc3cc2c8c02473aca911f4456acc6ddb22c`. Fresh and retained LF audit JSON agreed at `312deb13b934ade7a9fd756ac4c6a2265d92c34dcf143efc66b0759ed043eea1`. The normalized 19-profile plan has SHA-256 `b87ce835bd56bfc84205bd33f35afee2160f799e22edc148a722a51de0379644`. The pinned browser trace has SHA-256 `a2402521f1cc1b13535cfa3290029be0ec22126d3f8113d01ad19b8127cb5c51`.

On 2026-12-12, stock Windows 11 winit, frameless WSLg Wayland and WSLg XWayland each matched all 147 transitions from pinned Chromium and passed all 24 existing navigation profiles. The runs used Rust 1.96.0, Slint 1.19.1, software rendering and 1× scaling. WSLg used Fedora Linux 44 on WSL2 kernel 6.6.114.1-microsoft-standard-WSL2. The per-step native profiles agreed across the three clients, and the typeahead comparison JSON has SHA-256 `e5f34a0704ccaeed176ddfc7c0473c812684d62c6112a6a92e5889aeb73ae457` on each. The Windows archive also matched all seven independent review profiles and repeated the 6,912-name UI Automation comparison.

Separate launches of the same WSLg executables produced the frame-only receipts and the targeted keyboard traces. Wayland configured a frameless toplevel and committed a software shared-memory buffer. XWayland reported a viewable window.

| Transport | Frame-only receipt JSON SHA-256 |
| --- | --- |
| WSLg Wayland, frameless | `015bbaf164988b71714dc8457ef4f9fb7f35f6e734087a9b63cc51ec2978a996` |
| WSLg XWayland | `54a8813a06c31783b96080c938fb6aafcddee9860de2f83a9e95b44c161da810` |

## Reproduce

Use the main checkout's pinned browser dependencies and ignored evidence directory. Stage the external example against the extracted archive as in the [original picker keyboard reproduction](swatch-picker-keyboard.md#reproduce). Build the fixture for each native protocol with the project guards. The Windows example uses stock Slint 1.19.1 winit/software and the guarded WSLg Wayland capture uses frameless windows.

```powershell
$root = 'E:/Dev/chrovelleaf'
$out = "$root/.project-local/swatch-picker-typeahead"
$plan = (Resolve-Path reference/swatch-picker-typeahead-cases.json).Path
$fixture = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-colors-consumer.exe'
$env:SLINT_SCALE_FACTOR = '1'
node reference/swatch-picker.mjs "$root/reference" "$out/browser-repro" $plan
& "$root/tools/with-desktop.ps1" -Program $fixture -ArgumentList @('--swatch-picker', $plan, "$out/windows-repro")
node reference/compare-swatch-picker.mjs "$out/browser-repro" "$out/windows-repro" --plan $plan --verify
```

Under `with-linux.ps1 -Desktop`, run `bash tools/capture-swatch-picker-wslg.sh <wayland|x11> <executable> reference/swatch-picker-typeahead-cases.json <output>`. Compare the output against the same browser trace and specify `--plan` in the comparator. Omit `--verify` when reporting differences from the unchanged archive. The original plan remains the default for the regular picker navigation comparison.

Reproduce the folded character equivalences with `node tools/generate-swatch-names.mjs --check <pinned npm tarball directory> <locked reference dependencies>` and the range traversal with `node tools/generate-colors-tokens.mjs --check <pinned upstream directory>`. The browser fixture records actual Chromium keyboard event behavior. The native fixture dispatches targeted Slint keyboard events and services real timers outside the startup timer callback. It exercises a 600 ms in-window pause followed by another 600 ms pause and longer waits of 1,080 or 1,110 ms.
