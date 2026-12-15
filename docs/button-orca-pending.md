# Pending Button announcements with Orca

## Comparison contract

Mount the public Spectrum 2 Button from the locked 1.8.2 package and the public native Button from an archived Cargo package in a standalone Slint 1.19.1 winit/software consumer. Spectrum's `src/Button.tsx` delegates activation and pending accessibility to React Aria Components 1.22.1 `src/Button.tsx`. React Aria commits an assertive message resolved from the accessible name while the Button stays focused. Spectrum independently withholds the named progress indicator for 1,000 ms. The native Button keeps its own name, focus and activation behavior. [S2 Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) · [React Aria Button](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Button.tsx) · [Windows baseline](button-pending-reader.md)

Run the browser and native control on both projected WSLg protocols. Give each phase its own private session and AT-SPI bus, browser profile, temporary configuration and muted speech path. Establish Orca's focused Button name submission before triggering the sequence. Activate the focused `Archive samples` Button once. Use pending holds of 400, 2,400, 1,700 and 1,700 ms with 1,500 ms between intervals. Rename the same focused Button to `Review samples` at 80 ms and `Save samples` at 650 ms after the last completion. Preserve the focused object's identity, role and accessible name through the eight pending edges. Record the accessibility state and progress child before the boundary, after the boundary and after completion. Confirm the early cancellation never exposes a progress child.

Timestamp the browser commit or the Slint input assignment, receipt of AT-SPI provider signals on the private bus, and text submission by Orca at a muted Speech Dispatcher endpoint. Use one host clock and delimit each observation by the next fixture boundary. Keep raw provider signals and submission records separate. Record only fixture applications and isolate host accessibility settings and audio. Record the projected socket, browser, reader, accessibility stack, speech endpoint, archive digest and fixture executable identity.

Use the mounted browser to establish the observed pending-name sequence and timing per protocol. Compare each edge independently so extra and missing submissions stay visible. Treat ordinary focused-name speech separately from live announcements. Compare name-submission timing against the longest observed reference offset plus 70 ms of capture and scheduling allowance. Report every difference, including any reader deduplication or absence of native provider events. Test the verifier against dropped, extra and deliberately delayed submissions. Physical display timing, audible speech, Braille, macOS and non-WSLg desktops require separate evidence.

Tracked verification will refer to issue [#516](https://github.com/recelilious/chrovelleaf/issues/516).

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
    python3 -B tools/button-orca-pending/capture.py "$protocol" browser "$local_data/browser-$protocol"
    python3 -B tools/button-orca-pending/capture.py "$protocol" native "$local_data/native-$protocol-run" \
        --executable "$local_data/native-$protocol"
done
'@
& "$main/tools/with-linux.ps1" -Worktree $worktree -Desktop -Command $run
foreach ($protocol in 'wayland','x11') {
    node tools/button-orca-pending/report.mjs $protocol "$local/browser-$protocol" "$local/native-$protocol-run" --verify-native
}
```

The capture enables accessibility on a private D-Bus session and launches a fresh Orca with temporary XDG paths and in-memory settings. The browser focuses the subject within its own fixture. The native driver asks the Button provider for focus. Both use the Button's AT-SPI default action after Orca submits the initial name. The batch holds the desktop guard. The display receipt ties the projected socket and verified window to the accessible application's executable. The Wayland probe observes a configured toplevel with a committed shared-memory buffer. The XWayland probe records the viewable window with the matching process ID.

The recorder wraps Orca's installed `speechd.SSIPClient.speak` entry point and records when Speech Dispatcher returns `225 OK MESSAGE QUEUED`. The private dispatcher uses eSpeak NG with an ALSA null PCM and private, unavailable PulseAudio and PipeWire endpoints. The records measure accepted synth submissions. The raw traces remain under the main checkout's ignored directory. [Speech Dispatcher 0.12.1 configuration](https://sources.debian.org/src/speech-dispatcher/0.12.1-5/config/speechd.conf)

## Linux adapter

AccessKit AT-SPI 0.21.1 emits announcements when it adds a named live node or changes the name of a live node. The Windows AccessKit adapter publishes its Button event when liveness changes. The Linux Button uses an ephemeral zero-size text node for each edge. Separate nodes for the pending and completion edges let a new transition replace the previous announcement before its timer expires. Name edits, blur and disable clear the current announcement. The focusable Button and the separately named progress indicator retain their identity. [AccessKit AT-SPI new nodes](https://docs.rs/crate/accesskit_atspi_common/0.21.1/source/src/adapter.rs) · [AccessKit AT-SPI name changes](https://docs.rs/crate/accesskit_atspi_common/0.21.1/source/src/node.rs) · [AccessKit Windows](https://docs.rs/crate/accesskit_windows/0.35.2/source/src/adapter.rs)

## Measured result

Fedora 44 ran kernel `6.6.114.1-microsoft-standard-WSL2` and WSLg 1.0.73. The test used Chromium 141.0.7390.37 (Playwright 1194), Slint 1.19.1, Orca 50.3, AT-SPI 2.60.6, Speech Dispatcher 0.12.1 and eSpeak NG 1.52.0. The WSLg sockets resolved to `/mnt/wslg/runtime-dir/wayland-0` and `/mnt/wslg/.X11-unix/X0`. The executable receipts contain a verified window and the SHA-256 of its loaded image. Each fixture completed the bounded sequence and exited successfully.

The baseline archive SHA-256 was `e594b37148d9d6d441b45ba7b4304c57b23752c5440bdbf5d4cba835af83bba7`. On both protocols, the old archive kept focus and exposed the progress state. Orca submitted the initial Button name and the ordinary focused edits, with zero provider announcements or name submissions at the eight pending edges.

The revised archive came from `5b66a7e477962cb68b6a72b1b36976c5b3650265`. Its SHA-256 was `d355c93eef7661e5fefc27bcd7bf90db42d2caec64b2badb508feefc258e8f7b`. The native Wayland executable SHA-256 was `491dadd12f5d0c846cd7fea8d49226be38b68064f71ab859ec7e517746731d60`. The XWayland executable SHA-256 was `d371abf033161172072725a6ee14d1fff94953d0af1ef059b2862e063705f05a`. Both Chromium phases used executable SHA-256 `85918a9937192b78da8edb51c38a7af4920ac6bd9ba19939ecb0bb724d5a1a95`.

| Protocol | Native provider receipt | Native accepted name | Browser speech during sustained and repeated pending | Browser name on the four completion edges |
| --- | ---: | ---: | --- | --- |
| WSLg Wayland | Eight, 12–25 ms | Eight, 10–20 ms | `pending` and `grayed.` at 1,073–1,120 ms | — / 116 ms / 163 ms / — |
| WSLg XWayland | Eight, 5–24 ms | Eight, 8–32 ms | `pending` and `grayed.` at 1,118–1,148 ms | — / 156 ms / 212 ms / 157 ms |

Both providers kept the same focus object and role, cleared its enabled and sensitive states on pending entry, and restored both states on completion. Both exposed the named progress bar after the 1,000 ms boundary and removed it after completion. The last hidden snapshots were at 832–842 ms and the first sampled visible snapshots at 1,163–1,174 ms. They exposed no progress bar during the 400 ms cancellation. Chromium changed the focused Button's exposed name from `Archive samples` to `pending` as the progress became visible. The native Button kept `Archive samples` as its focused name and exposed `pending` on its progress child.

The Orca probe also tags accepted submissions with the AT-SPI event that Orca was processing. It records when Orca received the source event and preserves the separate time when the dispatcher accepted the speech. On XWayland, Orca received the final completion's focused-button name restoration 21 ms after completion. The fixture edited the name at 81 ms. Speech Dispatcher accepted `Archive samples` at 157 ms, 76 ms into the following edit window. Its source was the earlier name restoration on the same Button. `Review samples` was submitted later from its own name change. The final Wayland completion produced no accepted name. The two focused edits on each protocol caused no native AT-SPI announcements.

The browser short cancellation was silent. On the longer runs the browser's `pending` and `grayed.` came from the focused Button name-change event at progress reveal. The native delivery came from explicit AT-SPI announcements on entry and completion, including the short cancellation. Its focused name and progress child remained separate and Orca submitted no equivalent reveal phrase. The Windows regression passed from the same archive with eight named UIA events, seven accepted name submissions and zero live events for the edited names.

### Remaining reader difference

Run the report with `--strict` in place of `--verify-native` to reproduce the mismatch. The strict comparator follows the source edge even when the dispatcher accepted the message during a later boundary. It rejects the extra native entry and cancellation names, the missing progress and unavailable phrases, and the different focused name during progress. Native provider and submission checks pass independently.

The matching enabled and sensitive states already reach Orca on both paths. Matching browser speech would require a separate provider contract for the relationship between the Button's focused name and its progress label, when completion should be announced, and how those choices interact with an explicit accessible label. The recorded difference remains open in #516. Independent measurements are needed for physical presentation, audible speech, Braille, native Linux desktops, macOS and other readers or voices.
