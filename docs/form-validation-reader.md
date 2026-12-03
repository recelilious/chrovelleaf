# Windows reader delivery during Form validation

## Source contract

Issue [#310](https://github.com/recelilious/chrovelleaf/issues/310) extends the [Form validation verification](form-validation-verification.md) to Windows NVDA. The reference is S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`. S2 `src/Form.tsx` passes validation to React Aria Components 1.22.1 `dist/private/Form.mjs`. React Aria 3.53.1 `dist/private/form/useFormValidation.mjs` commits invalid state and routes the first constraint failure to its field. It commits a user edit on change and resets displayed validation on user reset. S2 `src/TextField.tsx` and `src/Field.tsx` render the active help or error, and `dist/private/textfield/useTextField.mjs` and `dist/private/label/useField.mjs` associate it with the input description. The locked reference exposes these messages through `aria-describedby`. The native Form uses the public descriptor order and `validation-context` bindings in the [existing contract](form-validation-contract.md).

Drive the real submit and reset actions with both required fields empty, with a correction underway, and with Title corrected and Notes still empty. Track the repeated failed Return while Title holds focus. Supply `Escribe un título.` from the host for the Title constraint and use distinct English help and Notes error strings so a previous field's message is identifiable. Observe the app transition, focused editor, UIA description/state, description relationships and NVDA synthesizer submission independently.

The reader hook records text handed to the isolated synthesizer. A submission can be attributed to a step only while the target window owns focus and inside the time bounds for the corresponding action. A settled focus and a fresh synth submission are separate endpoints. Test raw tokens and their field identities, including stale-field and earlier-submission controls.

## Reproduce

Run from a Windows source checkout with PowerShell 7, a Visual Studio x64 Developer shell and the locked Chromium dependencies. Use the [isolated portable NVDA setup](button-pending-reader.md#reproduce). Choose a fresh output directory for the prepared native consumers and fresh names for desktop runs.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/form-validation-reader"
$build = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/Private/form-validation-reader'
New-Item -ItemType Directory -Force -Path $build | Out-Null
if (!(Test-Path -LiteralPath $out)) {
    New-Item -ItemType Junction -Path $out -Target $build | Out-Null
}

cargo package --offline --locked --no-verify --target-dir "$build/package"
$archive = "$build/package/package/chrovelleaf-0.1.0.crate"
node tools/check-consumer-package.mjs --audit --archive $archive
$env:CARGO_TARGET_DIR = "$build/target"
foreach ($mode in 'stock', 'extended') {
    node tools/native-semantics/prepare.mjs $mode $archive "$build/$mode"
    if ($LASTEXITCODE) { throw "Could not prepare $mode" }
    cargo build -j2 --offline --manifest-path "$build/$mode/consumer/Cargo.toml"
    if ($LASTEXITCODE) { throw "Could not build $mode" }
    Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-native-semantics.exe" -Destination "$out/$mode.exe"
}

cl /nologo /std:c++17 /EHsc /W4 tools/native-semantics/uia.cpp "/Fo$build/uia.obj" "/Fe$build/uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
if ($LASTEXITCODE) { throw 'Could not build the UIA probe' }
$nvda = "$project/.project-local/button-pending-reader/nvda/nvda.exe"
foreach ($client in 'browser', 'stock', 'extended') {
    $argsForProbe = @('-NoProfile', '-File', 'tools/button-pending-reader/run-isolated.ps1',
        '-FormValidation', '-NvdaExe', $nvda, '-UiaProbe', "$build/uia.exe", '-SessionDir', "$out/$client-reader")
    if ($client -eq 'browser') { $argsForProbe += @('-Mode', 'browser', '-ReferenceDependencies', "$project/reference") }
    else { $argsForProbe += @('-Mode', 'native', '-FormMode', $client, '-NativeExe', "$out/$client.exe") }
    & "$project/tools/with-desktop.ps1" -RequireQuotaGate -Program (Get-Command pwsh).Source -ArgumentList $argsForProbe
    if ($LASTEXITCODE) { throw "$client reader capture failed" }
}
node tools/form-validation-reader/report.mjs "$out/browser-reader" "$out/stock-reader" "$out/extended-reader"
node --test tools/form-validation-reader/report.test.mjs
```

## Measurement

The three fixtures use the same disabled, read-only, required Title and Notes, and optional Search term editors. UIA moves focus to specific controls in the owned test window. Foreground Windows input activates Submit and Reset, sends Enter from the focused Title, and types `Atlas`. The reader sequence separates the first failure, repeated failure, typing while invalid, corrected Title, the invalid Notes sibling, reset, and focus on Notes after reset.

Each step begins immediately before its input or focus request. The runner leaves 1,050 ms for delivery and then samples real UIA focus, control runtime IDs and accessibility properties. Browser state comes from the live DOM and accessibility relationship targets. Native state comes from the Form's attempt and reset counters and the fields' displayed invalid flags. A window capture accompanies every step. The NVDA hook matches the same step and foreground window and records the focus object when it delivers text. The report requires the matching editor name and UIA runtime ID for a claimed announcement. It tracks the two editor identities across phases. Synthesizer submission times are measured from the beginning of each input or focus request.

## Observed Windows endpoints

The December 4, 2026 runs used Windows 11 25H2 build 26200.8655, Chromium 141.0.7390.37, and Slint 1.19.1 with winit and the software renderer. An isolated portable NVDA 2026.3.2 instance used eSpeak en-US at zero synth volume, without changing the installed reader or the Windows screen-reader flag. The browser used NVDA's Chromium UIA adapter. Both native consumers used generic UIA. Every run restored the original desktop and foreground.

The downstream fixtures used the 165-member archive of `3801659df60aab27ed0e2aaf45a735b065ca2181`, SHA-256 `eecb0c2c751ec26e12d0e21593fda171ecda9f3c48afb9d151310c0f4c3d5bc3`. The stock executable SHA-256 was `e39c1c80872e9646eb6b6131c0619a26fe30b9101d2d93861813bcd5118cdea9`. The prepared executable SHA-256 was `ade757236194bb66cf1b2100ab31c52d627e2de993789a1083ec67317d67dcc7`.

| Step and resulting focus | Visible or delivered message | Chromium | Native stock | Native extended |
| --- | --- | ---: | ---: | ---: |
| Initial Title focus | `Shown in your library.` | 57 ms | 56 ms | 41 ms |
| Submit with both fields empty, Title | `Escribe un título.` | 53 ms | 34 ms | 37 ms |
| Repeat Return with Title focused | Spanish error remains visible | — | — | — |
| Type while Title remains focused | Spanish error remains visible. NVDA echoes `A`, `t`, `l`, `a`, `s`. | 5–14 ms | 6–13 ms | 5–13 ms |
| Blur the correction and refocus Title | `Shown in your library.` | 53 ms | 38 ms | 42 ms |
| Return with corrected Title, Notes | `Enter notes.` | 29 ms | 23 ms | 23 ms |
| Reset with the Reset button focused | Both help messages restored and Title emptied | — | — | — |
| Focus Notes after reset | `Shared with your team.` | 54 ms | 48 ms | 76 ms |

A dash marks a phase without a synth submission in the table's runs. The first submit displayed both errors in all three clients and focused Title. The repeat advanced validation again while preserving both errors and Title focus. The invalid state stayed visible during the edit. After blur the Title help returned and the next submit moved focus to Notes. Reset restored both help messages.

Chromium kept `aria-describedby` on the currently visible DOM help or error. Its Windows UIA editor exposed typed required and validity properties and the current message in `FullDescription`. The Chromium UIA query returned no `DescribedBy` target. Stock UIA supplied a description such as `Required. Invalid. Escribe un título.`. Its typed required flag was false, validity was unsupported and `DescribedBy` was empty. The extended UIA editor exposed the typed properties and one `DescribedBy` target named for the visible help or error. It also exposed the message in `FullDescription`. Both clients retained the editor runtime IDs across the validation phases.

For the first Title failure, Chromium included `required`, `invalid entry` and the Spanish text as separate parts. Stock included both status words in its combined description. Both final extended runs submitted `required` and `Escribe un título.` and omitted the separate `invalid entry` phrase for Title, while UIA validity was false in both settled snapshots. The repeated extended run submitted the Spanish error in 54 ms. It included the separate invalid status for Notes, as did the first extended run. An earlier extended capture also included that status for Title. These observations measure message delivery and settled provider state separately from the provider state at the instant of the focus event.

The [first-invalid focus follow-up](form-first-invalid-status.md#observed-focus-and-validity) checks the event cache directly and verifies the prepared Windows adapter change.

For each client, a replay moved the genuine Spanish submission before its input boundary, replaced the Notes error with the prior Title error, and assigned the correct Notes text to the stale Title runtime ID. The comparator rejected all nine variants. Receipt tests also cover speech tagged to a different phase or arriving on the next phase boundary.

The captured text is NVDA's submission to the synth, with Spanish words supplied by the application and the English voice profile retained. Audible pronunciation, speaker timing, braille, other readers, other localized messages and platforms outside Windows remain untested here.
