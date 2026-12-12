# Accessible names for ColorSwatch and ColorSwatchPicker

## Pinned contract

S2 1.8.2 `src/ColorSwatch.tsx` forwards swatch naming props to React Aria Components 1.22.1 `dist/private/ColorSwatch.mjs`. The S2 picker creates an option around each swatch in `src/ColorSwatchPicker.tsx`. In Chromium's accessibility tree, the option obtains its accessible name from that child image. React Aria Components `dist/private/ColorSwatchPicker.mjs` independently computes `textValue` for list keyboard search. The default accessible name of the picker comes from `colorSwatchPicker` in its package dictionary.

React Aria 3.53.1 `dist/private/color/useColorSwatch.mjs` exposes an image. A nonempty `colorName` overrides the derived name, including for alpha zero. The hook appends a separate `aria-label` after a comma and a space. When supplied, `aria-labelledby` names the image using its own ID followed by the external references. The Slint `label` property is the complete authored name and corresponds to the color-name override. The native API has no separate swatch author-label or DOM reference-composition prop.

For an unnamed fully transparent color, use the React Aria `transparent` dictionary entry. Every other unnamed color uses React Stately 3.51.0 `dist/private/color/Color.mjs#getColorName`. Its OKLCH classification distinguishes black and white before it applies partial transparency. The remaining colors use the pinned lightness, chroma and hue thresholds, including the brown/orange change, low-light yellow/green shift and mixed hue intervals. Fractional RGB stays fractional. HSL and HSB are rounded to sRGB byte channels for this classification, as upstream's `toRGB` does. For the applicable partially opaque colors, the name formats (1 − alpha) as a rounded whole percentage with the selected locale's percent pattern.

A host can change a provider's locale or a swatch label while the control is present. The names update, and the picker retains independently selectable keys and the current selected key. The picker forwards native item selection through the existing keyed action. Stock Windows exposes Image, List and ListItem. Stock AT-SPI exposes image, list-box and list-item. The Chromium reference exposes image, listbox and option, respectively. The browser also publishes a localized swatch role description. This change addresses node names at the existing native roles.

The dictionaries provide 34 locales. Exact locale keys take precedence, including separate Portuguese and Chinese translations. Otherwise take the first compatible language as in `@internationalized/string` 3.2.10 `LocalizedStringDictionary.mjs`, and use English for languages outside the dictionary. Percent formatting resolves separately from the words. For example, `fa-IR` and `bn-BD` use English color words with Persian and Bengali digits, respectively. The generator enumerates the two- and three-letter numeric languages supported by pinned Chromium and their two-letter region variants. Name templates preserve punctuation and collapse whitespace the same way as the pinned React Stately formatter. RTL direction is independent of locale.

## Source and redistribution

The React Aria and React Aria Components tarballs name release commit `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`. React Stately names `1abc52dd5ad238143f168912963ff3ad932547a4`. The scoped color dictionaries are in `dist/private/intl/color` and its generated index in React Aria and React Stately. The picker default name comes from the React Aria Components dictionary. All three include the same Apache 2.0 license text already shipped as `ui/generated/licenses/react-spectrum-s2.LICENSE`. Retain Adobe's source attribution in the adapted Slint implementation and generated dictionary. Archive integrity and sources belong in the distribution inventory. The generation host's locale data supplies percent patterns and digits under the project's bundled Unicode license.

## Unmodified archive baseline

The integrated source at `5bdedf194a8b6d4de087b4aa17a4f0a94d8a2319` produced a 173-file archive, SHA-256 `633d42816502e06095741397ee8b0ab41c270daf2088c3e39990af6fce27bcfe`. The fixture compiled against the extracted package before changing the runtime.

Pinned Chromium 141.0.7390.37 supplied computed names from CDP's accessibility tree for 48 color cases in each of the 34 dictionary locales, six fallback locales, and two live update stages. The Windows 11 build 26200 stock Slint 1.19.1 UI Automation baseline disagreed on 5,960 of 6,048 names. That includes 1,972 standalone image names, 1,972 picker option names and 2,016 list names. For example, the partly transparent red swatch and option reported `#FF0000` against Chromium's `vibrant red, 58% transparent`. The native default list name was `Color Swatches`. All 2,016 selected options remained selected and the existing host-label overrides updated.

The two stock AT-SPI baselines from the same archive on Fedora Linux 44 and WSLg each reported the same 5,960 differences, including on frameless Wayland.

## Initial implementation and review

The first 175-file archive from `374f04cd0387478f78a592c1fadae91a56ebf828` has SHA-256 `ec4b5b4cffca95d23b9a6df52de4e65dd94ef3efd5f223882704ba187284fae2`. The fresh and retained audit JSON files agreed at `89a951470a842eed68b4b7436bc66d4057f3c14259861aa129cf96260efb09be` with LF line endings. The original normalized fixture plan SHA-256 is `0f977ad509df061f44465187cdd05cd13a410f908d3a34bf083dd0690a4ecea1`. The original computed Chromium name trace SHA-256 is `82620e316086c215620ddfba7ef400de77fa6deb1235e588e7bb389d6c223ee8`.

The 2026-12-12 Windows archive run used stock UI Automation, Rust 1.96.0, Slint 1.19.1 winit/software and 1× scaling. All 6,048 names matched the pinned browser. The client retained each selected option through locale and host-label changes. The native name trace SHA-256 is `f82ce36b1f6e5362b0132bf4aaae20cc05a7e5c9aedc344e2f4c2e71d3209029`.

The same Windows archive separately passed the [24-profile keyed navigation matrix](swatch-picker-keyboard.md), including 190 paired transitions, 18 native duplicate-key transitions and six native-empty versus S2-default transitions.

An independent review replay found eight mismatches in a separate 720-name Windows matrix. The first revision used English-format percentages when the locale had no corresponding color dictionary. Chromium uses `vibrant red, ۵۸٪ transparent` for `fa-IR` and `vibrant red, ৫৮% transparent` for `bn-BD` for the 42%-opaque red sample. With both locales added, the Windows client from the unmodified integrated archive disagreed on 6,244 of 6,336 names in the expanded fixture. For `ps-AF`, `ne-NP` and `my-MM`, pinned headless Chromium returns Latin digits where development-host Node 24.19.0 returns localized digits. The generator reads the percent patterns and digits from Chromium so stock native clients use the former.

## Reviewed archive

The reviewed 175-file archive at `c2cc7eb812d0fd3e02cff4c24edee388a76df61c` has SHA-256 `9b124d90bcc25c186dce309525c385fc48b9df9ff2ba717d3dd897663f11b13b`. Its fresh and retained audits agreed at `f68d9e1071dc2e18f1e6e4993bcac10f72d6438e993f3d6217f32cb9b149eb78` with LF line endings. The normalized fixture plan SHA-256 is `358fe1169e07ddfde6743c068c6e53c376d97c1c6b4a4940e0d188141ad5355d`. The pinned Chromium AX name trace SHA-256 is `dbdf37eb19a59f1076dd981568ca939bd8c56316f4992a8343937ecb63b0d629`.

The Windows 11 stock UI Automation client matched all 6,912 names across 48 states. The same archived binary separately matched all 720 names from the independent review, including the previously failing Persian and Bengali percentages. The targeted keyboard replay preserved all 24 existing profiles and produced the comparison SHA-256 `0cb2932d71af2c2b541a8a1a782901c32d5426cde2770ea1814424e0e007a702`.

Both Fedora Linux 44 clients matched all 6,912 names through stock AT-SPI 2.60.6 under WSL2 kernel 6.6.114.1-microsoft-standard-WSL2. The 2026-12-12 runs covered all 34 dictionary locales, 12 fallback or regional cases and two live changes with Rust 1.96.0, Slint 1.19.1, winit/software and 1× scaling. The picker option stayed selected throughout each run. Both clients also replayed the 24 keyboard profiles and produced the same comparison JSON as Windows.

Each WSLg protocol used a separately built executable. The Wayland software-frame receipt confirms a configured frameless toplevel with a shared-memory buffer. The XWayland receipt confirms a viewable window on the XWayland server. Those receipts are frame-only observations. Separate launches of the same binaries supplied the provider name traces and the targeted keyboard captures under the desktop guard.

| Client | Provider name trace SHA-256 | Frame-only receipt JSON SHA-256 |
| --- | --- | --- |
| Windows UI Automation | `968842fbbef1c1c985b444af366758036b76fc92cfac7ce69de21f2874aba9ab` | |
| WSLg Wayland AT-SPI, frameless | `0c9f48c7c299e634ef14c5dc307eef6077589c508169b999e821ce1017442a52` | `c3cfe82ae0b856c971d6e3d72d7c6d47b8ff3c2bd5d9ee25649cb5abe2f60492` |
| WSLg XWayland AT-SPI | `747ed0f2e4380b88f29d52bad894c66e48ee5d2bd349e079f3fd34b7c8eee248` | `234747820d945cb3204f718ed37a813487ebfa996657de41a05bf04ec42b935a` |

## Reproduce

Use the development host's pinned browser dependencies and the main checkout's ignored evidence directory. Build the fixture against the extracted crate using `tools/distribution/consumer.mjs#stageFixture`, which rewrites the build dependency to the archived path. Capture the unmodified archive with the same fixture and omit `--verify` to report baseline differences.

```powershell
$root = 'E:/Dev/chrovelleaf'
$out = "$root/.project-local/swatch-accessible-names"
$stage = "$out/repro-fixture"
New-Item -ItemType Directory -Force "$out/pinned", "$out/temp", $stage | Out-Null
$env:TEMP = "$out/temp"
$env:TMP = $env:TEMP
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/swatch-accessible-names'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:SLINT_SCALE_FACTOR = '1'
npm pack --ignore-scripts --pack-destination "$out/pinned" react-aria@3.53.1 react-aria-components@1.22.1 react-stately@3.51.0
node tools/generate-swatch-names.mjs --check "$out/pinned" "$root/reference"
node reference/swatch-names.mjs "$root/reference" "$out/repro-browser"
node tools/check-consumer-package.mjs --audit --save-archive "$out/repro-archive"
tar -xf "$out/repro-archive/chrovelleaf-0.1.0.crate" -C $stage
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(),'colors-consumer',process.argv[1],'chrovelleaf-0.1.0');" $stage
cargo build --locked --manifest-path "$stage/fixture/Cargo.toml"
$probe = (Resolve-Path tools/check-swatch-names-uia.ps1).Path
$plan = (Resolve-Path reference/swatch-names-cases.json).Path
& "$root/tools/with-desktop.ps1" -Program pwsh -ArgumentList @('-NoProfile', '-File', $probe, '-Executable', "$env:CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer.exe", '-Plan', $plan, '-OutputDirectory', "$out/repro-windows")
node reference/compare-swatch-names.mjs "$out/repro-browser" "$out/repro-windows" --verify
```

On Fedora use the project's guarded Linux launcher to build the two feature configurations of the extracted fixture with `--no-default-features --features wayland` and `--no-default-features --features x11`. Keep the executables distinct. Under `-Desktop`, run the following with each protocol and the matching executable. The checker starts a private AT-SPI bus and uses a frameless window on Wayland.

```bash
SLINT_SCALE_FACTOR=1 /usr/bin/python3 -B tools/linux/swatch-names-atspi.py <wayland|x11> <executable> reference/swatch-names-cases.json <output>
```

Run `node reference/compare-swatch-names.mjs <browser output> <provider output> --verify` for each provider. The checker compares actual names and provider-specific roles and confirms the selected item persists. The keyboard verification uses separate targeted input captures.

## Limits

The provider tests inspect accessible names, roles and selection. The native percent patterns follow the locale data in pinned headless Chromium. Other browser and ICU builds, arbitrary Unicode numbering-system extensions, screen-reader speech, braille, locale typeahead, decorated WSLg Wayland, macOS and native Linux outside WSLg require separate verification. The browser's combined `aria-label` and DOM ID references have no separate native swatch property. This fixture uses eligible options for provider assertions. The distinct disabled and empty-key cases remain in the keyed navigation matrix.
