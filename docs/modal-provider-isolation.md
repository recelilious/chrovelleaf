# Modal provider isolation

The pinned Spectrum 2 Dialog and AlertDialog use React Aria's modal overlay. React Aria hides content outside the active overlay. Chromium 141 exposes a named `dialog` for the outer Dialog and a named `alertdialog` with a linked description for the inner AlertDialog. The covered page and outer controls disappear from the accessible tree. Closing the alert restores the outer Dialog and its opening button. Closing the outer Dialog restores the page and the original trigger. Chromium's AX `modal` property is false in this fixture even while the tree is isolated. [S2 Dialog](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Dialog.tsx) · [S2 AlertDialog](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/AlertDialog.tsx) · [React Aria modal isolation](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/overlays/useModalOverlay.ts)

Run `node reference/overlays.mjs <output-directory> --modal-provider-only` for the Chromium tree, focus and activation trace. Use `--modal-provider-uia` under the desktop guard to exercise the same path in headful Chromium. Its Windows UIA provider supplied Invoke for alert confirmation, the outer action, closing the outer Dialog and the restored background action. The two opening triggers lacked InvokePattern in this fixture and were opened with targeted Chromium Enter input. The receipt identifies the input used for each action.

## Native contract

The extended source profile exposes named Dialog and AlertDialog nodes and selects the innermost open, active modal scope independently for each native window. The provider window remains the root and exposes only the selected modal branch until logical close. A closing Dialog can continue painting its live content. A covered outer scope becomes the provider branch again as soon as the inner scope closes, and reopening during a fade restores its isolation.

Provider focus belongs to the published window tree. When a focus handoff precedes the provider tree update, a current modal node is the temporary focus fallback. Previously held provider handles must never deliver focus or actions to a covered control. A fresh lookup after restoration must see the same control again and allow its normal actions. A sibling native window and nonmodal Popover retain their ordinary provider behavior. The standard package retains its existing compositional focus and pointer contract.

## Archived consumer checks

The fixture uses `@chrovelleaf` inside a separate application built from an audited crate archive. Its background, outer and sibling buttons are ordinary controls. The fixture lengthens animations by 12× so it can reopen the outer Dialog after observing logical close while the earlier fade is still in progress. The provider scripts invoke controls and inspect the tree through platform APIs. An application receipt records action delivery independently of each provider's return value.

Use the [extended workspace instructions](extended-workspace.md) to prepare the independently distributed bundle. For a stock comparison, unpack the same crate archive into its own directory with no Cargo overlay config. Run `node tools/modal-provider-isolation/stage.mjs <new-app-directory> <prepared-or-unpacked-directory>` for each profile. From that app, refresh its own lock with `cargo fetch` and build with `cargo build --offline --locked`. Pass the extended profile's `--config <prepared-directory>/cargo-overlay.toml` to both commands. On Fedora, build once each with `--no-default-features --features wayland` and `--no-default-features --features x11`.

- Windows uses `tools/modal-provider-isolation/check-uia.ps1` under the [desktop guard](desktop-tests.md). Pass `-Executable`, an empty `-Output` directory and `-Profile stock` or `extended`.
- Fedora uses `tools/modal-provider-isolation/check-atspi.py <wayland|x11> <executable> <new-output-directory> --profile <stock|extended> --wslg-focus` under the same guard via `tools/with-linux.ps1 -Desktop`. It uses an isolated AT-SPI bus and identifies each native window by process and title. The WSLg helper activates the newly projected host window by title before the provider check. The negative focus control transfers foreground to the sibling after the app reports restored internal focus.

## Observed results

On Windows the [guarded stock binding](#guarded-stock-consumer) kept covered commands disabled and rejected retained handles. The [earlier comparison](#earlier-results-without-the-guarded-stock-binding) shows what happens if the host omits the guards. The extended profile also hides covered providers on Windows and both tested WSLg paths.

## Guarded stock consumer

Add `-GuardActions` to the Windows fixture driver when building the fixture and stock library from the same revision. Run Windows PowerShell 5.1 with the desktop guard and an empty output directory.

~~~powershell
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program powershell.exe -ArgumentList @(
  '-NoProfile', '-File', 'tools/modal-provider-isolation/check-uia.ps1',
  '-Executable', '<modal-provider-fixture.exe>', '-Output', '<empty-output-directory>',
  '-Profile', 'stock', '-GuardActions'
)
~~~

The probe checks disabled nodes in fresh lookup and command delivery through retained handles separately. It holds Space across both modal openings, wraps Tab in both directions in the inner dialog, and checks that the sibling accepts actions at both depths. It attempts the retained confirmation shortly after logical close. For the outer reversal, it waits for fully open paint, moves focus to the uncovered background during exit, then reopens before completion. After reopening, Escape dismisses the dialog and the disabled opener gives way to its eligible fallback. The JSON records application counters and focus independently of the provider's return codes.

The Beta 2 development run passed on Windows 11 x64 build 26200. The separate downstream fixture used the local library checkout, stock Slint 1.19.1, winit/software and 12× slower animations. Fresh lookup found covered commands in their disabled state. Fresh and retained Invoke requests, and retained SetFocus requests, returned `ElementNotEnabledException`. Both covered action counters stayed at zero and provider focus stayed in the active modal. The exiting confirmation and outer command handles also reported disabled. The sibling received both requests. Focus returned to both openers on dismissal, reentered the outer dialog on reversal, and reached the background fallback after the final Escape. The guarded binding has not been exercised in this probe on Linux or macOS. The earlier extended tests below cover provider tree isolation.

## Earlier results without the guarded stock binding

| Provider | Stock Slint 1.19.1 | Extended runtime |
| --- | --- | --- |
| Windows UIA | Both surfaces are `ControlType.Group`. `IsDialog` and modal state are false. | Both surfaces are `ControlType.Window`. `IsDialog` and `WindowPattern.IsModal` are true. The ARIA roles are `dialog` and `alertdialog`. |
| Fedora WSLg Wayland AT-SPI | Both surfaces are `panel` with no modal state. | The outer surface is `dialog` and the inner surface is `alert`, both with the modal state. |
| Fedora WSLg XWayland AT-SPI | Both surfaces are `panel` with no modal state. | The outer surface is `dialog` and the inner surface is `alert`, both with the modal state. |

All three providers expose the alert description. In the stock profile, fresh lookup still finds covered controls. The held handles accept Invoke and focus requests, both covered action counters increment once, and focus leaves the active modal. In the extended profile, covered controls disappear from fresh lookup. Old handles reject action and focus requests, both covered counters stay at zero, and native provider focus stays inside the active modal. The sibling accepts one action at each depth. After the two closes, provider focus returns to each opening button in order and fresh lookup finds the restored controls. Reopening during exit restores modal isolation. Invoking the nonmodal Popover action leaves the background discoverable.

The initial Wayland run gave foreground to the sibling. Both profiles then restored Slint focus internally while AT-SPI correctly omitted `focused` from the inactive host. The guarded `--wslg-focus` run establishes real provider focus on the host. The `--negative-focus` control first observes focus restore through AT-SPI and then deliberately activates the sibling. The final AT-SPI focus assertion rejects that run.

These runs verify provider APIs. Screen reader speech, physical Linux desktops and macOS were outside the test matrix.
