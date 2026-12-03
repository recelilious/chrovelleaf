# Windows Pinyin in SearchField

## Source contract

Issue [#297](https://github.com/recelilious/chrovelleaf/issues/297) extends the [TextField and TextArea comparison](windows-ime-editor-reference.md) to the editable medium SearchField. S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605` provides the pill group, input and conditional clear button in `src/SearchField.tsx` and `src/ClearButton.tsx`. It hides Chromium's built-in clear icon and renders its own button when nonempty and writable. The fixture resolves the pinned React Aria Components 1.22.1 `dist/private/SearchField.mjs`, React Aria 3.53.1 `dist/private/searchfield/useSearchField.mjs` and `dist/private/interactions/createKeyboardShortcutHandler.mjs`, and React Stately 3.51.0 `dist/private/searchfield/useSearchFieldState.mjs` through `reference/package-lock.json`.

The SearchField hook binds bare Enter to `onSubmit(value)` when the host supplies that callback. That callback consumes the key and leaves the enclosing form idle. Bare Escape on a nonempty writable field and activation of the clear button call the state setter with the empty string before `onClear()`. Escape on an empty field has no search callback. The press-start handler focuses the editor. The clear button is excluded from the tab order.

The browser fixture nests the SearchField in an S2 Form and records form submission separately from search submission. The native fixture imports a standalone SearchField and records its public `submitted(value)`, `edited(value)`, `cleared()` and `form-accepted(value)` callbacks. The native form-related observation is the field's fallback callback.

The physical test uses the same query `Atlas seed` and UTF-16 insertion offset 5 at both window origins. First it cancels `shijie` with Escape, selects candidate `1` for `nihao` in a fresh composition, then presses Return in a second `nihao` composition. Check that the input method owns the first Return and verify the following ordinary Return separately. After the search completes, verify keyboard Escape on nonempty and empty values, then reset the fixture and activate the visible clear button with the pointer. Record the separate search callbacks, browser form submission and native fallback alongside the edit/clear order and editor focus. Speech input is outside this comparison.

The viewport, text selection or UIA offset, screen coordinates and blink frames witness the caret independently of the Pinyin panel. The phase comparison uses newly appended events for the same browser editor or the native fixture's focused query. A replay must reject an earlier event borrowed into a later phase and a caret displaced together with the panel.

## Observed Windows endpoints

The four runs used Windows 11 25H2 build 26200.8655, Microsoft Pinyin `08040804`, `ChsIME.exe` 10.0.26100.8328, and pinned Playwright Chromium 141.0.7390.37. Both clients used 96 DPI, 1× scale and the host Courier New at 14 logical pixels. The browser binary SHA-256 was `153106834fb06976c587c39aaef0e8c0d1b1339a575e8d7b87f187058663a094`. The installed face `cour.ttf` had SHA-256 `e4a66a0259718d0c8f4b6e14319b4803ced45afbddf3abba8b8c3e2006856206`. The distribution inventory records the existing [search and clear artwork sources and licenses](../distribution-inventory.json).

The native consumer built outside the project from the 165-member archive of `b122a2cfcbbc3bf007ca6cb5ff4b1caefdef4d44`. The archive SHA-256 was `d11917354ce61500981ee1cafb9204fcdf8a7a0ccdc09062025ee5380efaf0ed`. The traced Windows executable SHA-256 was `297a324e448408cdfa502cc35b381ab4158482a517ba4cd2ae45fb8827e0b93e`. The staged Slint fixture imported the public `SearchField` from `@chrovelleaf`.

| Real input sequence | Observed in Chromium and native |
| --- | --- |
| Type `shijie`, then press Escape | Pinyin opens and Escape restores the seed, editor focus and offset 5. Neither clear nor search fires. The panel disappears. |
| Type `nihao`, then press `1` | Pinyin commits `你好`. The value becomes `Atlas你好 seed` at offset 7. |
| Type `nihao`, then press Return | Pinyin commits the raw phonetic text. The value becomes `Atlasnihao seed` at offset 10 with no search callback. |
| Press ordinary Return | One search with `Atlasnihao seed` and no additional edit. The editor stays focused. |
| Press Escape with a nonempty value, then Escape again | First Escape emits one edit with the empty value followed by one clear. Second Escape emits no callbacks. The editor stays focused and the clear button disappears. |
| Reseed the query and click the visible clear button | One edit with the empty value followed by one clear. The editor stays focused, with the empty value and offset 0. |

Across both Returns, the Chromium Form recorded zero submissions and the standalone native SearchField emitted zero `form-accepted` callbacks.

Win32 `SendInput` delivered every measured key and pointer activation to the owned test window. Chromium supplied trusted `Process`/229 and `insertCompositionText` events inside the IME phase, followed by ordinary trusted `Enter`/13 in a separate phase. Chromium logged the three `compositionend` events as untrusted. Winit reported the composition-owned press as `Named(Process)`, a commit, then the physical `Named(Enter)` release. The following Return was a separate `Named(Enter)` press/release. Browser preedit generated six intermediate edits for `shijie` and five for each `nihao` phase, with one further edit on cancellation or each commit. The native window emitted no preedit or cancellation edits and one edit per nonempty commit. The native UIA setup's `SetValue` resets were logged independently from those phases.

Coordinates are physical desktop pixels at the base origin in left, top, right, bottom order with trailing edges excluded.

| Client | Caret at offset 5 | Cancel panel | Candidate selection and Return panels |
| --- | --- | --- | --- |
| Chromium | (162, 193, 163, 209) | (163, 210, 740, 244) | (163, 210, 802, 244) |
| Downstream | (162, 140, 163, 156) | (163, 157, 740, 191) | (163, 157, 802, 191) |

In both profiles, all three panels were 1 px right of the left caret edge and 1 px below the bottom edge. Moving the fixture 120 px right and 70 px down translated the caret, editor and each panel by that amount. The Chromium viewport began at (48, 123) in its client at (48, 40). The separate native client began at (48, 71). Browser DOM markers, the mirror range, UIA and blink frames corroborated the browser caret. Native UIA exposed preedit in the value, retained offsets 0 and 5 and an editor viewport, and returned no collapsed-range rectangle. The fixture's monospaced prefix advance, text row and blink frames corroborated the native caret. Candidate UIA queries and cross-process IMM queries returned no candidate rectangle or anchor in the measured probes. Candidate placement came from the opaque pixels that appeared with marked text and disappeared on Escape. All four runs verified foreground, original layout, test layout and clipboard sequence restoration.

Replay rejected the two raw traces with missing fresh IME key presses, even with the earlier phonetic key events retained. It also rejected the Chromium and native frame variants where the caret and all three panels moved 40 px right together. The independent DOM layout and UIA insertion-column checks detected the changed insertion point even though the panels kept their (+1, +1) relative offset. The comparison also requires equal browser and native candidate-to-caret offsets in all three phases at both origins. Moving only the native panels 3 px right preserved the measured carets and changed the native offset to (+4, +1). The cross-client check rejected that replay.

Coverage is limited to the pinned editable medium control and installed Microsoft Pinyin on Windows at 96 DPI. Other IMEs, speech, other Windows scale factors and physical candidate transport on Wayland, X11 and macOS were untested in this comparison.

## Reproduce

Run from the source checkout with PowerShell 7 and the locked reference dependencies and Chromium installed. The wrapper serializes all foreground actions. The browser fixture uses a disposable local profile and a loopback server. Keep the capture directory under the shared checkout's ignored `.project-local` and choose fresh output names for repeated runs. The example below backs the capture directory with a private project directory on the system drive.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/searchfield-windows-ime"
$build = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/Private/searchfield-windows-ime'
New-Item -ItemType Directory -Path $build, "$build/stage" -Force | Out-Null
if (!(Test-Path -LiteralPath $out)) {
    New-Item -ItemType Junction -Path $out -Target $build | Out-Null
}
cargo package --offline --locked --no-verify --target-dir "$build/package"
$archive = "$build/package/package/chrovelleaf-0.1.0.crate"
node tools/check-consumer-package.mjs --audit --archive $archive
tar -xf $archive -C "$build/stage"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "text-fields", process.argv[1], "chrovelleaf-0.1.0");' "$build/stage"
$env:CARGO_TARGET_DIR = "$build/target"
cargo build -j2 --offline --locked --manifest-path "$build/stage/fixture/Cargo.toml" --features ime-editor-trace,fixture
$consumer = "$build/target/debug/chrovelleaf-text-fields.exe"

foreach ($runName in 'base', 'moved') {
    foreach ($client in 'native', 'browser') {
        $probe = @('-NoProfile', '-File', 'tools/check-text-fields-ime.ps1', '-SearchField',
            '-Output', "$out/$client-$runName.json")
        if ($client -eq 'native') { $probe += @('-Fixture', $consumer, '-EditorPlacement') }
        else {
            $probe += @('-Fixture', (Get-Command node).Source, '-BrowserReference',
                '-ReferenceDependencies', "$project/reference")
        }
        if ($runName -eq 'moved') { $probe += '-Moved' }
        & "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program (Get-Command pwsh).Source -ArgumentList $probe
        if ($LASTEXITCODE) { throw "$client $runName probe failed" }
    }
}

node reference/compare-windows-ime-searchfield.mjs "$out/browser-base.json" "$out/browser-moved.json" "$out/native-base.json" "$out/native-moved.json" "$project/reference"
node --test reference/compare-windows-ime-searchfield.test.mjs
```
