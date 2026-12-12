# ColorSwatchPicker keyboard navigation

## Contract

The pinned S2 1.8.2 wrapper in `src/ColorSwatchPicker.tsx` exposes `children`, `value`, `defaultValue`, `onChange`, `size`, `rounding`, `density`, style props and slots. It wraps each S2 `ColorSwatch` with an internal React Aria item and uses a wrapping flex grid. The S2 swatch API and `useWrapper` supply no item-disabled prop. React Aria Components 1.22.1 exposes `ColorSwatchPickerItem.isDisabled` and a grid or stack layout directly. Its `dist/private/ColorSwatchPicker.mjs` provides the hexa key to the collection, controls single selection by color, and forwards an item-disabled flag through `ListBoxItem` when the caller uses the public Aria item.

React Aria 3.53.1 `dist/private/selection/ListKeyboardDelegate.mjs` and `useSelectableCollection.mjs` use actual row and column coordinates. Inline arrows follow collection order across rows and reverse direction in RTL. They stop at the collection endpoints. Up and Down move within the same column, skipping disabled items in that column. Focus stays put when the next or previous compatible row has no eligible item in the column and no farther row supplies one. Home and End focus the first and last eligible options. Page Up and Page Down do the same in the fitted, non-scrolling picker. Navigation moves focus alone.

The picker takes one stop in each Tab direction. First entry prefers the selected eligible item in either direction. An absent or empty selection enters at the first eligible item on Tab or the last eligible item on Shift+Tab. A selected disabled item yields list focus with no focused option. In that state, Up moves to the last eligible option and Down, Left and Right move to the first. On later Tab or Shift+Tab re-entry, return to the last eligible focused key. A host update to selection does not move current focus. Slint's public `focused-key` reports the item that currently owns keyboard focus and is empty outside the picker and while the list itself owns focus.

The wrapped items select on Space or Enter keydown, as supplied by `dist/private/selection/useSelectableItem.mjs`. A keyup and reactivation of the current selection produce no selection request. In the controlled browser fixture, the callback sees the previous DOM selection before the host accepts or rejects the candidate. Chrovelleaf assigns `selected-key` before `selection-changed`, so the callback can inspect the proposed key and the host can restore its authoritative selection synchronously. A host selection assignment produces no selection callback. Disabled native entries remain unavailable to keyboard navigation and activation. Stable native item keys support the independent selection of swatches whose colors match.

## Unchanged package baseline

The independent reference used Chromium 141.0.7390.37 and the workspace's locked S2, React Aria Components, React Aria and React Stately packages. The packaged Windows client used the unmodified source from `2f588d911955c28a6dae6c52a6d5807d35f352da`, archive SHA-256 `961ecbb0312b558e6cd7a6466382090f9e94c104bb994fc75f2364810e8671df`. The consumer imported the picker through the crate's public Slint entry point and sent targeted keyboard events.

The ordinary S2 cases used 3 and 4 columns of 32 px swatches with a 4 px gap, and final rows of one or two items. Both implementations crossed row boundaries horizontally and kept focus in place above an empty column. The two disabled cells were tested using the public React Aria item API with the same wrapping geometry, and both implementations matched the column skipping.

The unmodified native package differed from the pinned reference on 24 transitions across the eight comparable profiles. Page Down was ignored, Tab or Shift+Tab re-entry restored the selected item instead of the last focused item, and Enter and Space requested selection on release. The reference's authored duplicate-color case exposed one option in Chromium, using the last authored swatch and the shared hexa key. Native duplicate keys remain an independently tested extension.

Expanded review traces found 32 comparable differences in the first revision's archived Windows client at `d9b06e5`. An unmatched host value entered at the first option from either direction, and a disabled selected option gave immediate focus to the first enabled swatch. The first-entry differences propagated through the subsequent arrows and activation in that revision. Pinned Chromium selects opaque black by default when an authored black option exists. The native empty-key extension keeps the selection empty and uses the directional endpoint. When black is absent, the default-color reference and the empty-key native list have the same visible selection and first forward focus.

## Packaged Windows comparison

The two audits of the 173-file archive at `d9b06e550ce8ab74616f7c792ff982a082dbeacb` agreed on SHA-256 `7c96de8bd7faec812885a38d8e6b348d24068a104e5277df12dd819116beb0e7`. On 2026-12-12 the independent Windows winit/software client matched 130 comparable state transitions in eight profiles at 1×. Each transition records the focus owner, selected key and callback requests after its input action. Separate observations verify the browser's previous selection and the native candidate at callback entry. A further 18 transitions across two duplicate-color profiles verified both native keys independently. The existing color fixture also passed its light, dark, RTL and disabled comparisons.

The profiles exercise arrows across rows, missing columns, disabled cells, collection edges, both page keys, forward and backward Tab re-entry, and controlled host accept, reject and update. The disabled fixture compares keyboard behavior on the direct React Aria item API. Duplicate-color identity, an intentionally empty native key, and native callback-entry assignment follow the Chrovelleaf API. Scrolling page navigation, locale typeahead, perceptual names and assistive-technology output require separate checks. macOS and native Linux outside WSLg remain untested for this matrix.

## Reproduce

From the review worktree, use the main checkout's pinned browser dependencies and ignored evidence directory. Point the large Cargo cache to local SSD storage. The `stageFixture` helper verifies the example's build dependency resolves to the extracted crate. A baseline build uses the retained archive at `2f588d9` with this fixture and omits `--verify` when collecting its report.

```powershell
$root = 'E:/Dev/chrovelleaf'
$out = "$root/.project-local/swatch-picker-final-row"
$stage = "$out/standalone"
New-Item -ItemType Directory -Force "$out/temp", $stage | Out-Null
$env:TEMP = "$out/temp"
$env:TMP = $env:TEMP
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/swatch-picker-final-row'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:SLINT_SCALE_FACTOR = '1'
$plan = (Resolve-Path reference/swatch-picker-cases.json).Path
node reference/swatch-picker.mjs "$root/reference" "$out/browser"
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
tar -xf "$out/archive/chrovelleaf-0.1.0.crate" -C $stage
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(),'colors-consumer',process.argv[1],'chrovelleaf-0.1.0');" $stage
cargo build --locked --manifest-path "$stage/fixture/Cargo.toml"
& "$root/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer.exe" -ArgumentList @('--swatch-picker', $plan, "$out/windows-packaged")
node reference/compare-swatch-picker.mjs "$out/browser" "$out/windows-packaged" --verify
```

For WSLg, build the staged consumer with `tools/with-linux.ps1 -BuildOnly` using `--no-default-features --features wayland` and `--no-default-features --features x11`. Keep the two executables under distinct names. Under `-Desktop`, run `bash tools/capture-swatch-picker-wslg.sh <protocol> <executable> reference/swatch-picker-cases.json <output>`. The Wayland path uses frameless windows for both the software-frame check and the input capture. Compare each directory with the same Chromium trace and `--verify`.
