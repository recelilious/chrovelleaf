# ColorSwatchPicker keyboard navigation

## Contract

The pinned S2 1.8.2 wrapper in `src/ColorSwatchPicker.tsx` exposes `children`, `value`, `defaultValue`, `onChange`, `size`, `rounding`, `density`, style props and slots. It wraps each S2 `ColorSwatch` with an internal React Aria item and uses a wrapping flex grid. The S2 swatch API and `useWrapper` supply no item-disabled prop. React Aria Components 1.22.1 exposes `ColorSwatchPickerItem.isDisabled` and a grid or stack layout directly. Its `dist/private/ColorSwatchPicker.mjs` provides the hexa key to the collection, controls single selection by color, and forwards an item-disabled flag through `ListBoxItem` when the caller uses the public Aria item.

React Aria 3.53.1 `dist/private/selection/ListKeyboardDelegate.mjs` and `useSelectableCollection.mjs` use actual row and column coordinates. Inline arrows follow collection order across rows and reverse direction in RTL. They stop at the collection endpoints. Up and Down move within the same column, skipping disabled items in that column. Focus stays put when the next or previous compatible row has no eligible item in the column and no farther row supplies one. Home and End focus the first and last eligible options. Page Up and Page Down do the same in the fitted, non-scrolling picker. Navigation moves focus alone.

The picker takes one stop in each Tab direction. First entry prefers the selected eligible item in either direction. An absent or empty selection enters at the first eligible item on Tab or the last eligible item on Shift+Tab. A selected disabled item yields list focus with no focused option. In that state, Up moves to the last eligible option and Down, Left and Right move to the first. On later Tab or Shift+Tab re-entry, return to the last eligible focused key. A host update to selection does not move current focus. Slint's public `focused-key` reports the item that currently owns keyboard focus and is empty outside the picker and while the list itself owns focus.

The wrapped items select on Space or Enter keydown, as supplied by `dist/private/selection/useSelectableItem.mjs`. A keyup and reactivation of the current selection produce no selection request. In the controlled browser fixture, the callback sees the previous DOM selection before the host accepts or rejects the candidate. Chrovelleaf assigns `selected-key` before `selection-changed`, so the callback can inspect the proposed key and the host can restore its authoritative selection synchronously. A host selection assignment produces no selection callback. Disabled native entries remain unavailable to keyboard navigation and activation. Stable native item keys support the independent selection of swatches whose colors match.

## Unchanged package baseline

The independent reference used Chromium 141.0.7390.37 and the workspace's locked S2 1.8.2, React Aria Components 1.22.1, React Aria 3.53.1 and React Stately 3.51.0 packages. The packaged Windows client used the unmodified source from `2f588d911955c28a6dae6c52a6d5807d35f352da`, archive SHA-256 `961ecbb0312b558e6cd7a6466382090f9e94c104bb994fc75f2364810e8671df`. The consumer imported the picker through the crate's public Slint entry point and sent targeted keyboard events.

The ordinary S2 cases used 3 and 4 columns of 32 px swatches with a 4 px gap, and final rows of one or two items. Both implementations crossed row boundaries horizontally and kept focus in place above an empty column. The two disabled cells were tested using the public React Aria item API with the same wrapping geometry, and both implementations matched the column skipping.

The unmodified native package differed from the pinned reference on 24 transitions across the eight comparable profiles. Page Down was ignored, Tab or Shift+Tab re-entry restored the selected item instead of the last focused item, and Enter and Space requested selection on release. The reference's authored duplicate-color case exposed one option in Chromium, using the last authored swatch and the shared hexa key. Native duplicate keys remain an independently tested extension.

Expanded review traces found 32 comparable differences in the first revision's archived Windows client at `d9b06e5`. An unmatched host value entered at the first option from either direction, and a disabled selected option gave immediate focus to the first enabled swatch. The first-entry differences propagated through the subsequent arrows and activation in that revision. Pinned Chromium selects opaque black by default when an authored black option exists. The native empty-key extension keeps the selection empty and uses the directional endpoint. When black is absent, the default-color reference and the empty-key native list have the same visible selection and first forward focus.

## Packaged Windows comparison

The two audits of the reviewed 173-file archive at `d91d27f14b819f208d69396364185c8766196083` agreed on SHA-256 `697a81dc69157aea696143bfd70d2509625d365af6222960caacfb0ed2f488d2`. The fresh and retained audit JSON matched at `899ae959366a17d61e7acd6c4375fc80739392d650a8a28585d04df5c96a54ad` with Windows CRLF line endings. On 2026-12-12 the independent Windows 11 build 26200 client matched 190 comparable state transitions in 20 profiles at 1× using Rust 1.96.0 and Slint 1.19.1 winit/software. A further 18 transitions verified both native duplicate-color keys independently, and six transitions verified the difference between native empty selection and the default black S2 selection. The existing color fixture also passed its light, dark, RTL and disabled comparisons.

Each step records the focus owner, visible selection and callback requests after its action. The native host key is tracked separately, so an absent color can have an assigned host key while the list has an empty visible selection. The native fixture sends a targeted, otherwise unhandled F12 probe after each action and observes it on a scope enclosing the picker. This confirms ownership even when the public `focused-key` is empty. The browser reads its actual active DOM element. Separate observations verify the browser's previous selection and the native candidate at callback entry.

The profiles exercise arrows across rows, missing columns, disabled cells, collection edges, both page keys, forward and backward Tab re-entry, and controlled host accept, reject and update.

## Packaged WSLg comparison

On 2026-12-12 the archived consumer ran on Fedora Linux 44 under WSL2 kernel 6.6.114.1-microsoft-standard-WSL2 with Rust 1.96.0 and Slint 1.19.1 winit/software at 1×. Each protocol used its own backend build from the same reviewed archive as Windows. The guarded software-frame check confirmed a configured frameless toplevel and committed shared-memory buffer on WSLg Wayland, and a mapped, viewable window on the WSLg XWayland server. The receipts record those frame-only observations. Separate launches of the same binaries under the project desktop guard produced the targeted keyboard captures.

Each client ran all 24 profiles and matched all 190 comparable state transitions, 18 native duplicate-key transitions and six native-empty versus S2-default transitions. The native per-step profile objects agreed across Windows, WSLg Wayland and WSLg XWayland. The comparison JSON was byte-for-byte identical, with SHA-256 `0cb2932d71af2c2b541a8a1a782901c32d5426cde2770ea1814424e0e007a702`.

| Client | Executable SHA-256 | Transport receipt JSON SHA-256 |
| --- | --- | --- |
| WSLg Wayland, frameless | `b29ea941c5de68031212c08b96de9fc89402fc46ae5f8aefb261df14fe6af72c` | `967d4f228ffb3c7df8440d02ca6bf3d2078b104e4b704fe31e4a753ca944bdf3` |
| WSLg XWayland | `4238672df97420b722df103e520c1f0028d308b9f3764ad46e108d42a1d8b979` | `352a8e1409004df83e68889d2165985d43fbdd2a36a939c3b98a3d133f7ea4d2` |

## Limits

The disabled fixture compares keyboard behavior on the direct React Aria item API. Duplicate-color identity, an intentionally empty native key, and native callback-entry assignment follow the Chrovelleaf API. Scrolling page navigation, locale typeahead, localized ColorField parsing, perceptual names and assistive-technology output require separate checks. macOS, native Linux outside WSLg and decorated WSLg Wayland remain untested for this matrix.

## Reproduce

From the review worktree, use the main checkout's pinned browser dependencies and ignored evidence directory. Point the large Cargo cache to local SSD storage. The `stageFixture` helper verifies the example's build dependency resolves to the extracted crate. Reproducing the reported archive digest requires the recorded clean source revision because Cargo records the source commit in the archive. A baseline build uses the retained archive at `2f588d9` with this fixture and omits `--verify` when collecting its report.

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

For WSLg, build the staged consumer with `tools/with-linux.ps1 -BuildOnly` using `--no-default-features --features wayland` and `--no-default-features --features x11`. The ordinary guarded session with its own `CARGO_TARGET_DIR` also supports the build. Keep the two executables under distinct names. Under `-Desktop`, run `bash tools/capture-swatch-picker-wslg.sh <protocol> <executable> reference/swatch-picker-cases.json <output>`. The Wayland path uses frameless windows for both the software-frame check and the input capture. Compare each directory with the same Chromium trace and `--verify`.
