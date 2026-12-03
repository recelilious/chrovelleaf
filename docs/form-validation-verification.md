# Form validation verification

The [contract](form-validation-contract.md) records the pinned source paths and the `Form.validation-context` API. The external consumer opens a fixed-size Form with disabled and read-only required fields, two writable required fields and an optional SearchField. It imports all controls and form types from `@chrovelleaf`. It focuses an invalid field through the bound descriptor index and retains an application-owned server error until `editing-committed`.

The reference uses the regular browser submit button. The UIA and AT-SPI fixtures drive the application's existing native buttons, edit the owned fields through the accessibility provider and request focus by node. The sequence checks both required errors, first-eligible and next-eligible focus, one correction at a time, message precedence, resetting a controlled error, successful native submission and an empty ARIA-mode submission. Stock exposes required status, invalid status and the visible message in its description. Extended mode uses typed form state and an explicit description relationship to the current visible message. As in the pinned S2 behavior, errors replace help in that relationship. The validation message is still available as an ordinary description for native clients that only read that channel.

## Reproduce

Stage both consumers from the same Cargo archive. See [the preparation instructions](native-semantics.md#prepare-a-fresh-consumer) for prerequisites and the `stock` and `extended` commands. The fixture comes with the default preparation. Save the executables under different names before reusing a Cargo target directory. To run the external example directly, start the prepared `chrovelleaf-native-semantics` executable with `--form-validation`.

Run the existing isolated text-fields example against that same archive to reproduce the directed edit sequence without system input.

```text
node tools/check-consumer-package.mjs --fixture text-fields --archive <archive> --features fixture --run -- --isolated
```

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

The archive audit checked 163 members from source revision `83f2297a8cb5becebcbe74518ea1beef5fc750c4`. Its SHA-256 was `60ff8ad992a9ffcfdd1573cc8b0a4718ea778184aed22ea2d792dd376e387620`. The stock and extended fixture builds and the isolated text-fields consumer used that archive.

### Directed edit ordering

The pinned Chromium 141.0.7390.37 trace and the Slint isolated fixture cover an initially empty required field typed and restored to empty, a rejected value replaced and restored before blur, a corrected value submitted with Enter while focused, and an ineligible field before and after an error is displayed. The isolated fixture also checks that restoring the original TextArea or SearchField value emits no edit commit, TextArea Enter inserts a line break, and a direct model write leaves the displayed error until reset. It passed its existing caret, selection, editing, composition and form assertions from the same archive.

### Windows UIA

Windows 11 build 26200, Slint 1.19.1, winit and the software renderer passed both modes on December 3, 2026. Stock reported `Required. Shown in your library.` as the initial `FullDescription` and had no provider validity value or description target. Extended reported `IsRequiredForForm = true`, `IsDataValidForForm = true` and one `DescribedBy` target named `Shown in your library.`. An invalid submission changed the target to `Enter a title.` and set validity to false. Correcting the title and leaving the editor restored the help target and valid state. Both modes focused Title and then Notes, exposed the controlled server error, cleared it after correction and reset, and submitted the empty form in ARIA mode. The Windows probe used targeted UIA actions under the desktop mutex.

### Fedora WSLg AT-SPI

Fedora Linux 44 on WSL2 kernel `6.6.114.1-microsoft-standard-WSL2` and AT-SPI `2.60.6-1.fc44` passed stock and extended on both Wayland and XWayland. All four used Slint 1.19.1, winit and the software renderer. Stock exposed the required and invalid prefixes in the editor description. Extended exposed `required` and `invalid-entry` state and the `described-by` target for each required editor, plus a help target on the optional search editor. Both modes verified first-eligible and next-eligible focus, help restored after correction, controlled errors, reset and empty ARIA submission. All four probes completed without a compositor disconnect.

An earlier build of the extended X11 consumer hit `SIGBUS` during the host storage incident. After storage recovery, the X11 build succeeded with incremental compilation disabled for `i-slint-core` and `chrovelleaf-consumer` only. The new binary and the three previously built binaries all used the audited source revision above.

### Limits

The probes check operating-system accessibility providers in the fixture locale. The [Windows reader comparison](form-validation-reader.md#observed-windows-endpoints) measures NVDA synthesizer submissions for a host-supplied Spanish error and the English help and Notes error. Audible speech, braille, other localized messages, macOS and Linux outside WSLg remain untested.
