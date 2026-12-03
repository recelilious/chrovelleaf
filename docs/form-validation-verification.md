# Form validation verification

The [contract](form-validation-contract.md) records the pinned source paths and the `Form.validation-context` API. The external consumer opens a fixed-size Form with disabled and read-only required fields, two writable required fields and an optional SearchField. It imports all controls and form types from `@chrovelleaf`. It focuses an invalid field through the bound descriptor index and retains an application-owned server error until `editing-committed`.

The reference uses the regular browser submit button. The UIA and AT-SPI fixtures drive the application's existing native buttons, edit the owned fields through the accessibility provider and request focus by node. The sequence checks both required errors, first-eligible and next-eligible focus, one correction at a time, message precedence, resetting a controlled error, successful native submission and an empty ARIA-mode submission. Stock exposes required status, invalid status and the visible message in its description. Extended mode uses typed form state and an explicit description relationship to the current visible message. As in the pinned S2 behavior, errors replace help in that relationship. The validation message is still available as an ordinary description for native clients that only read that channel.

## Reproduce

Stage both consumers from the same Cargo archive. See [the preparation instructions](native-semantics.md#prepare-a-fresh-consumer) for prerequisites and the `stock` and `extended` commands. The fixture comes with the default preparation. Save the executables under different names before reusing a Cargo target directory. To run the external example directly, start the prepared `chrovelleaf-native-semantics` executable with `--form-validation`.

On Windows compile the UIA probe from a Visual Studio x64 Developer PowerShell. The sample uses the software renderer. Place artifacts under the main checkout's ignored `.project-local` directory.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/form-validation-semantics"
cl /nologo /std:c++17 /EHsc /W4 tools/native-semantics/uia.cpp "/Fo$out/uia.obj" "/Fe$out/uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
foreach ($mode in 'stock', 'extended') {
    & "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/native-semantics/probe-uia.ps1',
        '-Client', "$out/windows-$mode.exe", '-Probe', "$out/uia.exe",
        '-Mode', $mode, '-FormValidation'
    )
    if ($LASTEXITCODE) { throw "$mode Form probe failed" }
}
```

On Fedora build each consumer with `--no-default-features --features wayland` and again with `--no-default-features --features x11`. Run the probe through the Fedora queue, using `-Desktop` for the fixture launches. The probe starts a private accessibility bus and attaches to the window provider by PID.

```powershell
$linux = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
& $linux -Worktree $PWD.Path -Desktop -Command 'set -e; for mode in stock extended; do for protocol in wayland x11; do /usr/bin/python3 -B tools/native-semantics/probe-form-atspi.py "$mode" "$protocol" "$HOME/.cache/chrovelleaf/form-validation-176/$mode-$protocol"; done; done'
```

## Provider properties

UIA uses `IsRequiredForForm`, `IsDataValidForForm`, `DescribedBy` and `FullDescription`. The probe reads validity with `GetCurrentPropertyValueEx` and requests the provider value because an unsupported validity property otherwise defaults to false. AT-SPI uses `required`, `invalid-entry`, `described-by` and the ordinary accessible description. The extended consumer retains the same editor node, accessible name and text editing interfaces. [Microsoft UI Automation property identifiers](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-automation-element-propids) · [Read provider properties without defaults](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationelement-getcurrentpropertyvalueex)

## Observations

The archive audit checked 161 members from source revision `bfa7b360fa745517ffc699729b4a0c583d1bd64b`. Its SHA-256 was `be63994985698913143dbbace55dc3c16f416c0924f81901a678c799083f75a5`. The stock and extended fixture builds used that archive. The existing external text-field fixture also passed its isolated caret, selection, editing, composition and form assertions from the same archive.

### Windows UIA

Windows 11 build 26200, Slint 1.19.1, winit and the software renderer passed both modes on December 3, 2026. Stock reported `Required. Shown in your library.` as the initial `FullDescription` and had no provider validity value or description target. Extended reported `IsRequiredForForm = true`, `IsDataValidForForm = true` and one `DescribedBy` target named `Shown in your library.`. An invalid submission changed the target to `Enter a title.` and set validity to false. Correcting the title and leaving the editor restored the help target and valid state. Both modes focused Title and then Notes, exposed the controlled server error, cleared it after correction and reset, and submitted the empty form in ARIA mode. The Windows probe used targeted UIA actions under the desktop mutex.
