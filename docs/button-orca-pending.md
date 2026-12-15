# Pending Button announcements with Orca

## Comparison contract

Mount the public Spectrum 2 Button from the locked 1.8.2 package and the public native Button from an archived Cargo package in a standalone Slint 1.19.1 winit/software consumer. Spectrum's `src/Button.tsx` delegates activation and pending accessibility to React Aria Components 1.22.1 `src/Button.tsx`. React Aria commits an assertive message resolved from the accessible name while the Button stays focused. Spectrum independently withholds the named progress indicator for 1,000 ms. The focused Linux Button follows the reference naming phases while retaining its identity and activation behavior. [S2 Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) · [React Aria Button](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Button.tsx) · [Windows baseline](button-pending-reader.md)

Run the browser and native control on both projected WSLg protocols. Give each phase its own private session and AT-SPI bus, browser profile, temporary configuration and muted speech path. Establish Orca's focused Button name submission before triggering the sequence. Activate the focused Button once. Use pending holds of 400, 2,400, 1,700 and 1,700 ms with 1,500 ms between intervals. During the sustained interval, edit the base name at 1,250 ms and restore it at 1,800 ms. Rename the same focused Button at 80 ms and 650 ms after the last completion. Preserve the focused object's identity and role through every edge. Run each protocol with the content name `Archive samples` and the explicit name `Archive command`. Record the accessibility state and progress child before the boundary, after the boundary and after completion. Confirm the early cancellation never exposes a progress child.

When content names the Button, the focused name stays at `Archive samples` through a short cancellation and becomes `pending` at a long reveal. A host base name through the Button's `accessible-name` corresponds to the reference's explicit `aria-label` and external `aria-labelledby` cases. A nonempty base name appends the progress name as soon as pending begins, even if it equals the visual text. An empty base name behaves like content naming. Edits update the compound name while pending. Completion restores the current base name. The separate progress node appears after 1,000 ms in both naming modes. Windows retains the Windows reader contract. [Mounted naming observations](https://github.com/recelilious/chrovelleaf/pull/521#issuecomment-7723449093)

Timestamp the browser commit or the Slint input assignment, receipt of AT-SPI provider signals on the private bus, and text submission by Orca at a muted Speech Dispatcher endpoint. Use one host clock and delimit each observation by the next fixture boundary. Keep raw provider signals and submission records separate. Record only fixture applications and isolate host accessibility settings and audio. Record the projected socket, browser, reader, accessibility stack, speech endpoint, archive digest and fixture executable identity.

Use the mounted browser to establish the observed pending-name sequence and timing per protocol. Compare each edge independently so extra and missing submissions stay visible. Treat ordinary focused-name speech separately from live announcements. Compare name-submission timing against the longest observed reference offset plus 70 ms of capture and scheduling allowance. Report every difference, including any reader deduplication or absence of native provider events. Test the verifier against dropped, extra and deliberately delayed submissions. Physical display timing, audible speech, Braille, macOS and non-WSLg desktops require separate evidence.

Issue [#516](https://github.com/recelilious/chrovelleaf/issues/516) tracks this verification.

## Reproduce

Use Fedora 44 with the WSLg sockets available. Install the Fedora packages `orca`, `speech-dispatcher` and `speech-dispatcher-espeak-ng` through the approved development host setup. Use the locked Playwright browser, a fresh output directory and one isolated capture per phase.

```powershell
$main = 'E:/Dev/chrovelleaf'
$worktree = (Get-Location).Path
$local = "$main/.project-local/button-orca-pending/replay"
$env:CARGO_TARGET_DIR = "$main/.project-local/cargo-target"
cargo package --locked --no-verify --target-dir "$local/package"
Get-FileHash "$local/package/package/chrovelleaf-0.1.0.crate" -Algorithm SHA256

$build = @'
set -euo pipefail
local_data=/mnt/e/Dev/chrovelleaf/.project-local/button-orca-pending/replay
export PLAYWRIGHT_BROWSERS_PATH="$local_data/browsers"
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/button-orca"
npm ci --prefix reference
reference/node_modules/.bin/playwright install chromium --no-shell
for protocol in wayland x11; do
    node tools/check-consumer-package.mjs --archive "$local_data/package/package/chrovelleaf-0.1.0.crate" \
        --no-default-features --features "$protocol" --run --example button-pending-reader \
        -- --retain-executable "$local_data/native-$protocol"
    chmod u+x "$local_data/native-$protocol"
done
'@
& "$main/tools/with-linux.ps1" -Worktree $worktree -BuildOnly -Command $build
```

```powershell
$run = @'
set -euo pipefail
local_data=/mnt/e/Dev/chrovelleaf/.project-local/button-orca-pending/replay
export PLAYWRIGHT_BROWSERS_PATH="$local_data/browsers"
export WAYLAND_DISPLAY=/mnt/wslg/runtime-dir/wayland-0 DISPLAY=:0
for protocol in wayland x11; do
    for naming in contents explicit; do
        python3 -B tools/button-orca-pending/capture.py "$protocol" browser "$local_data/browser-$protocol-$naming" \
            --naming "$naming"
        python3 -B tools/button-orca-pending/capture.py "$protocol" native "$local_data/native-$protocol-$naming" \
            --naming "$naming" --executable "$local_data/native-$protocol"
    done
done
'@
& "$main/tools/with-linux.ps1" -Worktree $worktree -Desktop -Command $run
foreach ($protocol in 'wayland','x11') {
    foreach ($naming in 'contents','explicit') {
        node tools/button-orca-pending/report.mjs $protocol "$local/browser-$protocol-$naming" "$local/native-$protocol-$naming" --strict
    }
}
```

Use `--verify-native` to check the native source, name, silence and timing invariants independently. The `--strict` run also fails on any difference in classified speech and prints the machine-readable report even when it fails.

The capture enables accessibility on a private D-Bus session and launches a fresh Orca with temporary XDG paths and in-memory settings. The browser focuses the subject within its own fixture. The native driver asks the Button provider for focus. Both use the Button's AT-SPI default action after Orca submits the initial name. The batch holds the desktop guard. The display receipt ties the projected socket and verified window to the accessible application's executable. The Wayland probe observes a configured toplevel with a committed shared-memory buffer. The XWayland probe records the viewable window with the matching process ID.

The recorder wraps Orca's installed `speechd.SSIPClient.speak` entry point and records when Speech Dispatcher returns `225 OK MESSAGE QUEUED`. The private dispatcher uses eSpeak NG with an ALSA null PCM and private, unavailable PulseAudio and PipeWire endpoints. The records measure accepted synth submissions. The raw traces remain under the main checkout's ignored directory. [Speech Dispatcher 0.12.1 configuration](https://sources.debian.org/src/speech-dispatcher/0.12.1-5/config/speechd.conf)

## Linux adapter

AccessKit AT-SPI 0.21.1 emits announcements when it adds a named live node or changes the name of a live node. The Windows AccessKit adapter publishes its Button event when liveness changes. The role stays on the public Slint Button, which computes its default `accessible-label` from its state and base name. Orca receives ordinary accessible-name changes. The Button and its independently named progress indicator use separate provider nodes. A caller's direct `accessible-label` binding overrides the default, and state and action bindings remain on the actual provider element. [AccessKit AT-SPI new nodes](https://docs.rs/crate/accesskit_atspi_common/0.21.1/source/src/adapter.rs) · [AccessKit AT-SPI name changes](https://docs.rs/crate/accesskit_atspi_common/0.21.1/source/src/node.rs) · [AccessKit Windows](https://docs.rs/crate/accesskit_windows/0.35.2/source/src/adapter.rs)

## Initial AT-SPI experiment

Fedora 44 ran kernel `6.6.114.1-microsoft-standard-WSL2` and WSLg 1.0.73. The test used Chromium 141.0.7390.37 (Playwright 1194), Slint 1.19.1, Orca 50.3, AT-SPI 2.60.6, Speech Dispatcher 0.12.1 and eSpeak NG 1.52.0. The WSLg sockets resolved to `/mnt/wslg/runtime-dir/wayland-0` and `/mnt/wslg/.X11-unix/X0`. The executable receipts contain a verified window and the SHA-256 of its loaded image. Each fixture completed the bounded sequence and exited successfully.

The baseline archive SHA-256 was `e594b37148d9d6d441b45ba7b4304c57b23752c5440bdbf5d4cba835af83bba7`. On both protocols, the old archive kept focus and exposed the progress state. Orca submitted the initial Button name and the ordinary focused edits, with zero provider announcements or name submissions at the eight pending edges.

The initial live-node archive came from `5b66a7e477962cb68b6a72b1b36976c5b3650265`. Its SHA-256 was `d355c93eef7661e5fefc27bcd7bf90db42d2caec64b2badb508feefc258e8f7b`. The native Wayland executable SHA-256 was `491dadd12f5d0c846cd7fea8d49226be38b68064f71ab859ec7e517746731d60`. The XWayland executable SHA-256 was `d371abf033161172072725a6ee14d1fff94953d0af1ef059b2862e063705f05a`. Both Chromium phases used executable SHA-256 `85918a9937192b78da8edb51c38a7af4920ac6bd9ba19939ecb0bb724d5a1a95`.

| Protocol | Native provider receipt | Native accepted name | Browser speech during sustained and repeated pending | Browser name on the four completion edges |
| --- | ---: | ---: | --- | --- |
| WSLg Wayland | Eight, 12–25 ms | Eight, 10–20 ms | `pending` and `grayed.` at 1,073–1,120 ms | — / 116 ms / 163 ms / — |
| WSLg XWayland | Eight, 5–24 ms | Eight, 8–32 ms | `pending` and `grayed.` at 1,118–1,148 ms | — / 156 ms / 212 ms / 157 ms |

Both providers kept the same focus object and role, cleared its enabled and sensitive states on pending entry, and restored both states on completion. Both exposed the named progress bar after the 1,000 ms boundary and removed it after completion. The last hidden snapshots were at 832–842 ms and the first sampled visible snapshots at 1,163–1,174 ms. They exposed no progress bar during the 400 ms cancellation. Chromium changed the focused Button's exposed name from `Archive samples` to `pending` as the progress became visible. The native Button kept `Archive samples` as its focused name and exposed `pending` on its progress child.

The Orca probe also tags accepted submissions with the AT-SPI event that Orca was processing. It records when Orca received the source event and preserves the separate time when the dispatcher accepted the speech. On XWayland, Orca received the final completion's focused-button name restoration 21 ms after completion. The fixture edited the name at 81 ms. Speech Dispatcher accepted `Archive samples` at 157 ms, 76 ms into the following edit window. Its source was the earlier name restoration on the same Button. `Review samples` was submitted later from its own name change. The final Wayland completion produced no accepted name. The two focused edits on each protocol caused no native AT-SPI announcements.

The browser short cancellation was silent. On the longer runs the browser's `pending` and `grayed.` came from the focused Button name-change event at progress reveal. The native delivery came from explicit AT-SPI announcements on entry and completion, including the short cancellation. Its focused name and progress child remained separate and Orca submitted no equivalent reveal phrase. The Windows regression passed from the same archive with eight named UIA events, seven accepted name submissions and zero live events for the edited names.

### Strict result of the initial experiment

The report from commit `3cdc621f970acd78fdd1041b94dd2e963b407423` recorded the mismatch with `--strict`. The strict comparator follows the source edge even when the dispatcher accepted the message during a later boundary. It rejects the extra native entry and cancellation names, the missing progress and unavailable phrases, and the different focused name during progress. Native provider and submission checks pass independently.

This experiment was rejected because it produced extra announcements for short content-named cancellations. It established the need to follow the focused Button name and retain explicit overrides. Independent measurements are needed for physical presentation, audible speech, Braille, native Linux desktops, macOS and other readers or voices.

## Measured result

The follow-up archived Button source is `24d526ae5c3a4f808a1932477922b51d07e97ecd`. The tested Cargo archive SHA-256 is `444b151821b5186feebf574f84f9f8611522b8e2a311f72d31dae246cceb7f52`.

The old live-node archive produced a name submission on both short content-named edges. The replacement produced zero speech submissions on those edges on both protocols. Explicit naming produced the expected two focused-name changes and spoken names for the same short interval. On sustained pending, both clients exposed a separate progress bar, retained the focused Button identity, disabled the action and restored availability after completion. The focused name and speech changed at reveal for content-named Buttons. With an explicit override the pending suffix was present from entry and followed edits during progress. Both clients spoke the restored base name on long completions in the matching runs.

| Name source | Before the 1,000 ms reveal | At reveal | After a focused edit during progress | At completion |
| --- | --- | --- | --- | --- |
| Content | Archive samples | pending | pending | Archive samples after the fixture restores the base name |
| Explicit override | Archive command pending | Archive command pending | Updated command pending | Archive command after the fixture restores the base name |

The mounted holdout also verified that an explicit name equal to the visible text gets the pending suffix immediately and an explicit empty name follows the content rule. The Fedora and Windows mock tests cover the equal-name and empty-name cases with a caller-supplied progress name.

The paired captures used the same Fedora, Orca, Chromium and private Speech Dispatcher versions as the initial experiment. Native loaded image SHA-256 was `b9ad626df38208c494276a026f702972ca2eca6b4af2fbcfdc8cddd2eb481e4f` on Wayland and `739a800e86933fd085854ebfe071d088e2a00df412387ee7e399e6a7401d7a52` on XWayland. Chromium executable SHA-256 stayed `85918a9937192b78da8edb51c38a7af4920ac6bd9ba19939ecb0bb724d5a1a95`.

The first Wayland explicit and XWayland content pairs passed strict comparison. The first Wayland content pair had the right words and source events. One reveal's `pending` and `grayed.` submissions arrived at 1,289 and 1,327 ms from entry, beyond its reference timing bounds of 1,162 and 1,164 ms. Its source was the reveal's focused-name event, which Orca received at 1,080 ms. Accepted speech crossed the first progress-edit boundary while the provider name stayed `pending`.

In the first XWayland explicit Chromium run, Orca received the last completion's `Archive command` restoration at +17 ms. The fixture committed its name edit at +79 ms. Orca processed the restoration at +85 ms. It submitted `Review command.` at +386 ms while handling that earlier completion event. The matching native run submitted `Archive command.` for completion at +51 ms and submitted the edited name from a later provider event. In the XWayland explicit rerun, Chromium and the native application placed the completion and edit on their own events. The final completion submissions arrived at +165 ms and +58 ms respectively. The rerun passed strict comparison.

In the first Wayland content rerun, reveal delivery was inside the matched timing envelope. Chromium omitted the last completion submission, while the native provider submitted the restored name at +45 ms. Chromium had submitted that same name at +105 ms in the first pair. The second rerun passed strict comparison, with the final completion at +137 ms in Chromium and +38 ms in the native application. At least one measured pair for each protocol and name source passed strict comparison. The strict comparator preserves the Chromium omission and the first pair’s late reveal in their respective reports.

The packaged Windows NVDA regression recorded eight UIA events in 3–8 ms and seven eSpeak name submissions in 19–44 ms. The short completion was deduplicated and the subsequent focused edits produced zero live-region events.

### Public Button host bindings

An independent external consumer found that the first focused-name archive moved Slint's host expand state and action away from the role-bearing provider, and its idle `accessible-label` read back as an empty string. The role now stays on the public Button. The idle label reads back as the text or the supplied base name. A host can use the existing `accessible-name` input for automatic pending naming or bind the reserved `accessible-label` directly to control the full provider name through pending. That direct binding also supplies the value read by the caller. With automatic naming, a Linux read during the reveal returns the same pending name the provider exposes. [Independent compatibility report](https://github.com/recelilious/chrovelleaf/pull/521#issuecomment-7724192159)

The corrected archive from `5c16861d012502fb3b284de87ecf13115b9183aa` has SHA-256 `3387f38ba45a0d81c30966307d9ab1040b891e1fa366dcd2de7b4fc780d28eae`. The same standalone Windows Slint 1.19.1 probe found one Button with idle label `Show details`, the host description, expandable state, the host's expanded value, and the functioning expand action in both directions. Consumer tests apply equivalent host bindings to Button, DialogTrigger and LinkButton and exercise a direct host label through pending. The implementation merged in PR #521 at `e1b84258812d2aadb14938e91054d74d50825c2c`. [Implementation PR](https://github.com/recelilious/chrovelleaf/pull/521)

On Windows, NVDA 2026.3.2 on the corrected archived consumer kept focus on the Button and submitted seven names to eSpeak in 11–32 ms. The Windows timing endpoint is NVDA's `pre_synthSpeak` hook. The UIA observer received all eight named live events in 3–8 ms and observed zero live events for either subsequent focused name edit. The short completion produced the UIA event and was deduplicated by NVDA.

All four fresh Chromium and archived-consumer Orca pairs passed strict comparison with the host compatibility correction. The projected Wayland executable used the Wayland-only build and had SHA-256 `93f281591898ede62bae6334a0da0d29cf823e6841257357489c3aa97c65fa1f`. XWayland used a build with both protocols compiled and had SHA-256 `473a330a9b1979d04168734c17649857dd1893e14b077afd12a2abca929cb216`. Slint 1.19.1 selects X11 on WSL when both protocols are compiled. The capture verified the real socket and mapped window for each run.

The content-named 400 ms cancellations produced zero speech submissions on both displays. The native content-named reveal submitted the pending and unavailable speech at 1,039–1,088 ms from entry across the sustained and repeated holds. With an explicit base name, both clients submitted the compound name and unavailable state at short entry and the restored name at short exit. The native name submissions on long completions arrived in 31–36 ms across both modes. The Linux timing endpoint is Speech Dispatcher's `225 OK MESSAGE QUEUED` response through the private null-audio endpoint. Physical audio output, time to audible speech and Braille remain unmeasured on both platforms.
