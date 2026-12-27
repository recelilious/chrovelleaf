# Text field verification

Issue #25 adds the native field family. The [API contract](text-fields-contract.md) identifies the pinned source for each control. [Browser observations](../research/text-fields-browser.json) record computed geometry, accessible help and input traces. The [pixel comparison](../research/text-fields-comparison.json) records both measurements for each sampled control and state. Development fixtures and captures are excluded by the crate package allowlist.

## Run the external example

```sh
cargo run --locked --manifest-path examples/text-fields/Cargo.toml
node tools/check-consumer-package.mjs --fixture text-fields
```

The example imports all four components from `@chrovelleaf`. Try navigating by Tab, selecting and replacing text, submitting an empty title, entering a query, clicking its clear button and resetting the form. The browser and standalone native applications use Arial from the host. The example shows how to bind the fields, wire the Rust Form evaluator and focus the first rejected field.

## Regenerate and verify

The fixture uses the S2 and design data archives in [upstreams.json](../research/upstreams.json). Set the archive cache and artifacts directories to the main checkout's ignored `.project-local` storage. Run the browser and platform fixtures on the development host.

```powershell
$main = 'E:/Dev/chrovelleaf'
$artifacts = "$main/.project-local/text-fields"
$env:CARGO_TARGET_DIR = "$main/.project-local/cargo-target"

node tools/generate-text-field-tokens.mjs --check "$main/.project-local"
npm ci --prefix reference
node reference/capture-text-fields.mjs --verify $artifacts

cargo build --locked --manifest-path examples/text-fields/Cargo.toml --features fixture
$app = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-text-fields.exe"
& $app --isolated
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '2'
& "$main/tools/with-desktop.ps1" -Program $app -ArgumentList @('--capture', $artifacts)
node reference/compare-text-fields.mjs --verify $artifacts
& "$main/tools/with-desktop.ps1" -Program pwsh -ArgumentList @('-NoProfile', '-File', 'tools/check-text-fields-uia.ps1', '-Fixture', $app)
node tools/check-consumer-package.mjs --fixture text-fields
```

The browser fixture requires Playwright's Chromium headless shell from the locked `reference` dependencies. Use `npx playwright install chromium` from `reference` if needed. Omitting `--verify` writes new observations for inspection. The native fixture's isolated backend supplies an in-memory clipboard. The windowed fixture uses directed Slint input and captures software-renderer pixels after the window launches. Clipboard shortcuts are exercised with the isolated backend. The native snapshots use the host's reduced-motion setting for immediate state capture. The browser allows the pinned 150 ms color transition to settle before each corresponding measurement.

On WSLg, build the same example with `--no-default-features --features fixture,wayland` or `--no-default-features --features fixture,x11`. Select winit/software and the corresponding WSLg socket. For Wayland unset `DISPLAY`. For XWayland unset `WAYLAND_DISPLAY` and `WAYLAND_SOCKET`. Use the desktop lock for both launches. Run `tools/linux/smoke.py` with the corresponding protocol and executable to verify the actual window connection. Run the comparison without `--verify` and pass the Windows browser artifact directory as the second directory if collecting a separate environment record.

## Token mapping

| Native property | Pinned recipe |
| --- | --- |
| Field surface and text | `Field.tsx` uses gray-25, neutral, gray-600 and neutral-subdued. The generator resolves their appearance in both themes from design data and checks the compiled S2 CSS. |
| Field border | `Field.tsx` uses the gray-300 base, gray-400 for hover, gray-900 on focus, the negative alias for invalid, red-1000 when invalid and focused or hovered, and the disabled border alias. The Slint border is 2 px. |
| Field height, preferred width and radius | `style-utils.ts` supplies control heights and intrinsic field widths. The generated radius combines the design data medium corner radius and the per-size S2 scale. Search uses a pill radius. |
| Font and field spacing | `style/spectrum-theme.ts` supplies the font base, size factor, line-height rounding and relative text and icon spacing. `page.css` supplies coarse-input values. `style-utils.ts` supplies edge padding, label gap and centered label/help offsets. |
| Focus ring and color transition | `style/index.ts` supplies the outline width and offset. The focus-indicator alias supplies its color. `style/spectrum-theme.ts` supplies the transition duration and easing. |
| Form spacing | `Form.tsx` supplies the per-size gaps. Native siblings use the shared `side-label-width` binding to align a field column. |
| Artwork | Search, AlertTriangle, Cross and Asterisk use the shared `SpectrumGlyph` module from #43. The [artwork contract](artwork-contract.md) records source paths, immutable revisions and bundled Apache-2.0 licenses. |

The checked-in generated module identifies individual design data aliases and inferred S2 recipe properties. The [distribution inventory](../distribution-inventory.json) records the package-relative source paths and normalized SHA-256 for the generated module. The packaged Adobe license and notices cover the referenced design values.

## Results

Measurements used 800×680 logical pixels, 2× scale, fine input and light/dark themes. The browser ran Chromium headless shell 141.0.7390.37 on Windows 11 (build 26200), with en-US and sRGB. The native fixture used Slint 1.19.1, winit/software and Arial. Windows and Fedora 44 WSL2 builds used Rust 1.96.0. The pixel check measures settled fills, borders, height and vertical position through each field center. It samples the focus outline separately.

| Target | Observed |
| --- | --- |
| Windows winit/software | Compiled, launched, passed directed behavior checks and matched the recorded pixel comparison. The isolated clipboard and Slint accessible-node checks passed. Windows UI Automation exposed the three editors and the placeholder, then successfully invoked Clear search and observed the changed value. The exact crate built in a standalone consumer. |
| WSLg Wayland | Compiled, launched on the projected Wayland display and passed directed behavior and field paint checks. The client committed a shared-memory frame. The compositor disconnected with a broken pipe after the fixture printed its passing results during one rerun. Fedora's isolated Slint editing, clipboard and accessible-node checks also passed. |
| WSLg XWayland | Compiled, launched with the X11 backend on the projected XWayland display and passed directed behavior and field paint checks. |
| Native Linux Wayland and X11 | Untested. |
| macOS | Untested. |

The Windows samples agree on border and fill colors and on the 24/32/40/48 px single-line heights. Title and the size matrix also agree on vertical positions in the test layout. The initial two-line TextArea measures 53 px in Slint and 54 px in Chromium, placing the following search field 1 px higher in Slint. Chromium hides the outer focus outline after pointer selection. Slint keeps it for focused editors because the field's native focus API does not expose input modality. Native text and selection painting use Slint font metrics, selection palette and rasterization.

Chromium's injected marked-text update produced an intermediate search edit and candidate Enter produced a form submission. Slint consumes search Enter/Escape during preedit and emits the edit only on commitment. Both fixtures verify clear action ordering, focus after clearing, the absence of a clear tab stop, and hidden clear affordances on empty and read-only values. In the native API, a host can route read-only search Enter to the form using `form-accepted`. See [selection replacement history](#selection-replacement-history) for the stock and extended undo behavior.

The Windows Chromium fixture and directed Slint fixture exercise Enter and Escape with all 15 nonempty combinations of Shift, Control, Alt and Meta. Among the modified chords, only Shift+Enter takes the form route. Enter chords containing Control, Alt or Meta perform no field action. Modified Escape clears an editable search through `edited` only. Bare Escape and the clear button still emit `cleared` after `edited`. The valid TextField form test holds Enter for one repetition and receives two submissions. The Windows directed fixture supplies winit's unmodified named-key text to distinguish Control+Alt from AltGr. The full chord matrix verifies delivered input and does not exercise OS-reserved global shortcuts.

The recorded native accessibility tree exposes text input name, value, enabled and read-only state, placeholder and description, and a clear button action. Required/error states share the description channel. The reference DOM uses native/ARIA state and an ID relationship. Slint's winit adapter source carries multiline and form roles, and the native search field has the ordinary text-input role. The Windows adapter maps the placeholder to HelpText and the description to FullDescription. System screen-reader announcements, host clipboard interoperability, forced colors, RTL layout and presentation timing remain unmeasured in this profile. The separate desktop check below covers Microsoft Pinyin on Windows.

## Selection replacement history

The pinned S2 1.8.2 `src/TextField.tsx` and `src/SearchField.tsx` supply native browser editing elements. In Chromium headless shell 141.0.7390.37 on Windows, the TextField held `Alpha Beta` with a backward selection of `Beta`. Typing `Z`, then Undo and Redo, yielded `Alpha Z`, `Alpha Beta`, `Alpha Z`. Undo restored the backward selection, Redo placed the caret after `Z`, and each operation emitted one change. Typing `Y` immediately after `Z` grouped both characters into the same replacement. [Pinned Spectrum source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src)

Stock Slint 1.19.1 records the deletion and insertion separately inside `TextInput`. Assigning the public `text` property from the host resets native history. The extended patch records both changed slices in one undo item and retains the original byte offsets. It uses the same native path for typed text, clipboard insertion and IME commitment. Edits with no selection keep the existing insertion grouping and skip the intermediate deletion pass. The stock crate and Slint import continue to use the same public API. [Pinned Slint editor](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/items/text.rs) · [Slint licensing terms in the extended source bundle](extended-workspace.md)

The focused Rust fixture uses the Slint testing backend and its private clipboard. It checks the stock two-step history, then the extended one-step history with caret direction, exact callback payloads, ordinary typing, an intervening edit and read-only behavior. It also checks replacing a Unicode selection by pasting multiline TextArea content and committing SearchField composition after a preedit that emits no changes. Reproduce with the exact candidate archive and two new directories.

```powershell
node tools/native-semantics/prepare.mjs stock $archive $stock --text-fields
cargo run --locked --offline --manifest-path "$stock/consumer/Cargo.toml" --no-default-features --features fixture -- --selection-history stock
node tools/native-semantics/prepare.mjs extended $archive $extended --text-fields
cargo run --offline --manifest-path "$extended/consumer/Cargo.toml" --no-default-features --features fixture -- --selection-history extended
```

The focused pass uses directed events on Windows. Physical IMEs, X11, Wayland and macOS remain untested for this patch.

## Windows Microsoft Pinyin desktop check

The isolated fixture dispatches Slint composition events and verifies committed text separately from preedit. The desktop probe uses the installed Microsoft Pinyin profile and exercises Windows delivery to the fixture instead. It starts a fresh winit/software consumer at scale 1 and uses temporary phonetic input in Search. It posts `WM_INPUTLANGCHANGEREQUEST` to the test window and calls `SendInput` only when that window owns foreground input. The probe checks the original window, its keyboard layout and the clipboard sequence after cleanup. [Windows input locale message](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-inputlangchangerequest) · [Windows foreground rules](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)

The probe focuses Search through Windows UI Automation, then looks for the `IME_Candidate_Window` Automation ID. The empty editor's leading edge and vertical center provide the UI Automation insertion estimate. The probe also uses GDI `CopyFromScreen` on the foreground fixture's client rectangle so a popup drawn over that rectangle can be measured independently. When available, `ImmGetCandidateWindow` records the configured caret anchor independently. The Slint 1.19.1 winit adapter supplies the editor cursor rectangle in `winitwindowadapter.rs`. Winit 0.30.13 uses `ImmSetCompositionWindow` and `ImmSetCandidateWindow` in `src/platform_impl/windows/ime.rs`. [Windows IME accessibility requirements](https://learn.microsoft.com/en-us/windows/apps/develop/input/input-method-editor-requirements)

Run this foreground-dependent check through the desktop lock, using the same rebuilt fixture and the ignored artifacts directory.

```powershell
& "$main/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-text-fields-ime.ps1',
    '-Fixture', $app, '-Output', "$artifacts/pinyin-desktop.json"
)
node reference/measure-text-fields-ime.mjs "$artifacts/pinyin-desktop.json"
```
Observed on Windows 11 x64 build 26200.8655, Slint 1.19.1 winit/software at scale 1 and Microsoft Pinyin zh-CN (`ChsIME.exe` 10.0.26100.8328). `GetKeyboardLayoutList` returned `08040804` and `04090409`. The Simplified Chinese handle passed `ImmIsIME`. Two setup attempts stopped before sending keyboard input when Windows denied foreground activation or the fixture had no unobstructed hit target. Focusing the Search editor with UI Automation before activating its window allowed the measured run.

| Sequence | Observed result |
| --- | --- |
| Type `nihao` | Windows UI Automation exposed `ni'hao` while the application's committed value stayed empty and its edit count stayed unchanged. |
| Press `1` | The first visible candidate, `你好`, became the committed value. The application emitted one edit and Search retained keyboard focus. |
| Reset to empty, type `shijie`, press Escape | The candidate popup closed, the committed value stayed empty, no edit was emitted and Search retained keyboard focus. |
| Focus Notes, then Search | UI Automation observed the move and return. Cleanup restored the original foreground window and both layout checks passed. The clipboard sequence number stayed unchanged. |

The visible candidate panel was absent from the UI Automation query, and reading the fixture's candidate form across processes returned no anchor. The client captures nonetheless showed the panel in both preedit states. The measurement uses changed dark panel pixels relative to the baseline and excludes the shadow. Bounds below are left, top, right and bottom in physical screen pixels, with right and bottom excluded.

| Object | Screen coordinates |
| --- | --- |
| Empty Search edit rectangle from UI Automation | `[202, 420, 496, 448]` |
| Empty Search insertion estimate | `(202, 434)` |
| Visible caret in the baseline capture | `[202, 426, 203, 442]` |
| Candidate panel before selection | `[202, 443, 842, 477]` |
| Candidate panel before cancellation | `[202, 443, 780, 477]` |

Both candidate panels aligned to the caret's left edge. Their top was 9 px below the insertion estimate and 1 px below the visible caret bounds. This sample covers the Windows Microsoft Pinyin SearchField path. Later probes measured [TextField and TextArea at explicit, wrapped and scrolled insertion points](windows-ime-editor-placement.md) and [compared SearchField search, clear and placement with visible Chromium](searchfield-windows-ime.md#observed-windows-endpoints).
