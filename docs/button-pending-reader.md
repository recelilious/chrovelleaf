# Pending Button announcements on Windows

The companion Linux verification uses Orca and both WSLg protocols. [Linux reader comparison](button-orca-pending.md)

The reference uses the public React Spectrum 2 Button from the locked S2 1.8.2 release. `src/Button.tsx` starts the visual progress timer at 1,000 ms. React Aria Components 1.22.1 `src/Button.tsx` sends an assertive announcement when a focused Button enters or leaves pending. It resolves the message from the Button’s accessible name. The progress indicator’s name and visibility have their own rules. [Pinned S2 source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) · [Pinned React Aria source](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Button.tsx)

## Reproduce

Run from a source checkout on the interactive Windows desktop. Install the locked Node dependencies in `reference` and the full headed Chromium from Playwright. Prepare a project-scoped NVDA 2026.3.2 portable copy under the main checkout’s ignored `.project-local` directory. Verify the NV Access download against SHA-256 `daf2abfe6f94ba4cb842d39f1a65224a6c6954ad1cb965332d554b70169bd13e` before running the installer. The portable installer option leaves the installed configuration alone. [NV Access release and checksum](https://www.nvaccess.org/post/nvda-2026-3-2/) · [NVDA command-line guide](https://download.nvaccess.org/releases/2026.3.2/documentation/userGuide.html#CommandLineOptions)

```powershell
npm ci --prefix reference
Push-Location reference
npx playwright install chromium
Pop-Location
$main = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$local = Join-Path $main '.project-local'
$reader = Join-Path $local 'button-pending-reader'
New-Item -ItemType Directory -Force -Path $reader | Out-Null
$installer = Join-Path $reader 'nvda_2026.3.2.exe'
Invoke-WebRequest 'https://download.nvaccess.org/releases/2026.3.2/nvda_2026.3.2.exe' -OutFile $installer
if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne 'daf2abfe6f94ba4cb842d39f1a65224a6c6954ad1cb965332d554b70169bd13e') {
    throw 'Unexpected NVDA download digest.'
}
$env:CARGO_TARGET_DIR = Join-Path $local 'cargo-target'
& ./tools/with-desktop.ps1 -Program $installer -ArgumentList @(
    '--create-portable-silent', '--portable-path', (Join-Path $reader 'nvda'),
    '--config-path', (Join-Path $reader 'setup-config'), '--minimal', '--no-sr-flag'
)
node tools/check-consumer-package.mjs --save-archive (Join-Path $reader 'archive') `
    --run --example button-pending-reader -- --retain-executable (Join-Path $reader 'native.exe')
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/button-pending-reader/run-isolated.ps1',
    '-NvdaExe', (Join-Path $reader 'nvda/nvda.exe'), '-NativeExe', (Join-Path $reader 'native.exe'),
    '-SessionDir', (Join-Path $reader 'session-01'), '-ObserveUia'
)
node tools/button-pending-reader/report.mjs (Join-Path $reader 'session-01') --verify-native
```

Use a fresh session directory for each capture. To compare a baseline archive, pass `--archive <path>` to the package checker and omit `--verify-native` from the report command. The runner leaves an existing NVDA or Narrator process alone. It starts one portable instance for both fixtures with a fresh English profile, default verbosity, global UIA event registration, en-US eSpeak, zero synth volume and no global Windows screen-reader flag. This preserves the user’s accessibility settings, output-device settings and system volume. The desktop guard serializes the entire capture. The isolated runner switches the active Windows session to a temporary desktop for the fixtures, then restores the original desktop and foreground window. Transcripts, temporary browser profiles and raw timing logs stay private. The reader, fixture app and probe are source-checkout tools.

The isolated desktop matters on the development host. On the ordinary desktop both NVDA 2026.3.2 and 2026.2 could get stuck while registering the UI Automation focus handler. They could sometimes read the current Button even then. The runner requires UIA initialization to complete and a separately observed Button name baseline before accepting any pending sequence.

## Sequence and endpoint

The browser focuses the isolated `Archive samples` Button through DOM focus after its window is foreground. The native fixture uses UI Automation’s `SetFocus` on its named Button, with an auxiliary focus target if the reader misses the initial focus. The runner waits for the NVDA Button focus baseline and sends one Enter key to the foreground window. That launches four pending intervals on the same Button with planned holds of 400, 2,400, 1,700 and 1,700 ms. There are 1,500 ms between intervals and after the last one. The early cancellation ends before the visual threshold. The later intervals cross it. The native fixture edits the still-focused Button’s name at about 80 and 650 ms after the final completion. Both fixtures record whether their Button holds focus at every boundary, and the report separately tracks the identity of NVDA’s focused object and the reader’s first Button name submission.

The browser timestamp records the committed React update in a layout effect. The native timestamp follows the Slint `pending` input assignment. The NVDA probe timestamps `pre_synthSpeak`, where NVDA hands the speech sequence to eSpeak. All records use the same Windows wall clock in milliseconds. These offsets include the intervening accessibility and reader processing. The probe also records the reader’s focused object and synth completion or cancellation callbacks. With `-ObserveUia`, a separate UIA client timestamps receipt of `LiveRegionChanged` event 20024 for the native Button name. That endpoint measures provider event delivery to a UIA subscriber. Phoneme timing, speaker output and human perception remain unmeasured. [NVDA speech hook](https://github.com/nvaccess/nvda/blob/release-2026.3.2/source/synthDriverHandler.py#L584)

The report attributes observations to the window from each state boundary up to the next boundary, including the two name edits. Native verification requires a Button provider event and any expected name submission within the first 100 ms of that window. The bound uses the 30 ms reference completion submission below and a 70 ms allowance for host scheduling and capture variation. The millisecond clock measures the endpoint directly. The readiness and focus checks poll separately. A test moves a genuine completion submission from 15 ms to 1,400 ms within the 1,500 ms gap and verifies that the report rejects it.

## Paired baseline

Windows 11 25H2 build 26200.8655 ran NVDA 2026.3.2 against headed Chromium 141.0.7390.37 (Playwright Chromium build 1194) and Slint 1.19.1 winit/software. NVDA identified the browser object via its Chromium UIA adapter and the native object via its generic UIA adapter. The native executable came from a separately staged consumer using the `chrovelleaf-0.1.0.crate` archive with SHA-256 `0a70a697394499a2c5f1bcaa1d6fa59e9a1edd833cb4d3324f7be1e473e95621`. [Baseline source revision](https://github.com/recelilious/chrovelleaf/tree/be788fcb5e16b88b24e45cbe38587dbb3bddc5ef)

Both fixtures kept the same focused Button and NVDA submitted its name during initial focus. The browser’s reported focus name could temporarily change to `pending` after its spinner appeared. In the paired isolated-desktop run, Chromium submitted `unavailable` on all four entry edges, `pending` once after the 1,000 ms threshold and `Archive samples` on one completion. A second isolated run also submitted the name once, in a different interval. An earlier ordinary-desktop diagnostic submitted the name on all eight browser edges, but it lacked the UIA initialization check and is excluded from acceptance. The stock native Button submitted `unavailable` on each entry and had no completion submissions or named live events.

The offsets below are milliseconds from the respective fixture’s state boundary to speech submission. A dash marks a window with no submission.

| Interval | Chromium hold | Chromium enter / leave | Stock native hold | Stock native enter / leave |
| --- | ---: | --- | ---: | --- |
| Early cancellation | 399 ms | `unavailable` 19 / — | 403 ms | `unavailable` 15 / — |
| Sustained pending | 2,401 ms | `unavailable` 34, `pending` 1,033 / `Archive samples` 30 | 2,403 ms | `unavailable` 20 / — |
| First repeat | 1,701 ms | `unavailable` 18 / — | 1,703 ms | `unavailable` 24 / — |
| Second repeat | 1,702 ms | `unavailable` 70 / — | 1,702 ms | `unavailable` 15 / — |

## Packaged live update

The revised Button changes liveness on its own provider node when an enabled, focused Button enters or leaves pending. The unchanged name and focus stay on the same node. The Windows adapter publishes a live event when that node becomes assertive on entry or polite on completion. The separately named progress indicator stays outside live speech. Stock Slint exposes live-region updates through AccessKit. The chosen Windows adapter emits `LiveRegionChanged` when a named node’s live setting changes to a value other than `Off`. [Slint 1.19.1 adapter](https://github.com/slint-ui/slint/blob/v1.19.1/internal/backends/winit/accesskit.rs) · [AccessKit Windows 0.35.2 adapter](https://docs.rs/crate/accesskit_windows/0.35.2/source/src/adapter.rs)

The staged candidate archive SHA-256 was `94db542b7651674b3f1bf0c18f5ee096da42fc82a0fee195397a25220ce6559d`. The provider client received all eight named events in 4–6 ms. NVDA submitted `Archive samples` on all four entries and three completions in 15–52 ms. It also submitted `unavailable` on all four entries. The short cancellation still produced a provider event on completion. NVDA’s generic UIA path filters a same-name live update less than 500 ms after the preceding update. The 402 ms interval falls inside that filter, consistent with the omitted completion and the reader’s debug trace on a checkout build. [NVDA duplicate filter](https://github.com/nvaccess/nvda/blob/release-2026.3.2/source/NVDAObjects/UIA/__init__.py#L1566-L1577)

| Interval | Native hold | Provider event enter / leave | Name submission enter / leave |
| --- | ---: | ---: | ---: |
| Early cancellation | 402 ms | 6 / 5 ms | 29 ms / — |
| Sustained pending | 2,402 ms | 4 / 5 ms | 37 / 15 ms |
| First repeat | 1,703 ms | 5 / 5 ms | 52 / 28 ms |
| Second repeat | 1,703 ms | 5 / 4 ms | 38 / 20 ms |

For the Chromium run paired with the revised archive, NVDA again submitted `unavailable` on all four entries. It submitted `pending` twice and `Archive samples` once, 1,019 ms after the first repeat began. The two isolated paired runs therefore establish a stable native provider difference and variable Chromium speech for the same settings. The offsets describe these captures on one machine. Other NVDA versions with fully initialized UIA, voices, languages, Windows readers, audible output, Chromium versions and AT-SPI screen-reader delivery on Linux and WSLg remain unmeasured.

## Focused name edits after pending

The first live-update archive kept its polite setting after completion and emitted two extra `LiveRegionChanged` events. The 83 ms edit to `Review samples` emitted its event 3 ms after the edit. The 653 ms idle edit to `Save samples` emitted its event after 4 ms. Both edits kept the same Button focused.

The corrected Button snapshots the accessible name at each pending edge and clears liveness on name change, disable, blur or expiry. Its component timer restarts the 120 ms delivery window on a new edge. The externally staged archive with that code had SHA-256 `89f91ca1d1e4893303296b0cd5bee750c6a0bb6db58c611177d3195b4336ad1f`. With the same native UIA subscriber and NVDA 2026.3.2, it delivered eight edge events in 3–6 ms. Seven names reached eSpeak in 13–38 ms. There were zero live-region events for the edits at 82 and 652 ms. NVDA registered both names on the same focus object and submitted `Save samples` once as an ordinary focused-name update, 37 ms after the idle edit.

| Interval | Native hold | Provider event enter / leave | Name submission enter / leave |
| --- | ---: | ---: | ---: |
| Early cancellation | 403 ms | 6 / 5 ms | 29 ms / — |
| Sustained pending | 2,403 ms | 5 / 3 ms | 37 / 28 ms |
| First repeat | 1,703 ms | 5 / 4 ms | 38 / 13 ms |
| Second repeat | 1,703 ms | 4 / 4 ms | 21 / 19 ms |

The paired Chromium trace with the corrected native archive submitted the name once, 18 ms after the sustained completion. The earlier reference completion at 30 ms remains the more conservative observed comparison for the 100 ms acceptance bound. Moving the corrected native capture’s sustained completion submission from 28 ms to 1,400 ms made the report fail on that edge. The unit regression also checks expiry, rapid rearming, a name change during the delivery window, disabling and disposal with an active timer.
