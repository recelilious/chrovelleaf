# Overlay part comparisons

The fixtures exercise the public S2 and Chrovelleaf parts in equivalent consumer compositions. The reference uses S2 1.8.2 at commit `064154814f6de5cd96968947b982431f8e6ff605` and the React Aria Components 1.22.1, React Aria 3.53.1 and React Stately 3.51.0 dependencies in the reference lockfile. [Upstream pins](../research/upstreams.json) · [Browser fixture](../reference/overlay-parts-fixture.jsx) · [Native fixture](../examples/consumer/ui/overlay-parts.slint)

The profile is a 640 × 440 viewport, DPR 1, Arial requested, light theme and reduced motion. Chromium 141.0.7390.37 runs headless on Windows. Playwright sends keyboard input to the fixture page, and Slint `WindowEvent` dispatch sends it directly to the native fixture window. The observations record settled owner and surface states, actual focused controls, and cumulative callback histories. An open browser surface must have visible, nonzero bounds inside the viewport. An open native surface must have opacity 1 and positive bounds inside the viewport, and a closed one must have opacity 0. [Browser capture](../reference/overlay-parts.mjs) · [Native capture](../examples/consumer/examples/overlay-parts.rs)

## DialogContainer

A plain launch button supplies the child to S2 `DialogContainer`, and Done calls `useDialogContainer().dismiss()`. The native launch button calls `show()` on the owner. The consumer binds a `CustomDialog` to the owner's `open` and Done calls the owner's `dismiss()`. The fixture uses explicit initial focus on Done and restores focus to the launch button when closing. [S2 DialogContainer.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DialogContainer.tsx) · [Native owner and trigger](../ui/overlays/controls.slint)

| Input | Surface | Focus | Dismissal history |
| --- | --- | --- | --- |
| Start, then Tab | Closed | Before, then Open | Empty |
| Enter on Open | Open | Done | Empty |
| Enter on Done | Closed | Open | `dismiss` |
| Enter on Open | Open | Done | `dismiss` |
| Remove the child through the host | Closed | Open | `dismiss` |

The native owner's separate `open-changed` history is `open, close, open`. The host closes it by writing `open=false`. That write adds neither a dismissal nor an owner transition callback. S2 expresses the same host action by removing the React child. Focus recovery here covers a present, enabled opener.

## DialogTrigger

The fixture composes the public trigger with a dialog containing a heading and no tabbable content. On native, the trigger's callback opens the dialog, the dialog's close callback calls `trigger.dismiss()`, and its restore callback calls `trigger.restore-focus()`. [S2 DialogTrigger.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/DialogTrigger.tsx) · [Native owner and trigger](../ui/overlays/controls.slint)

| Input | Surface | Focus | Open-change history |
| --- | --- | --- | --- |
| Start, then Tab | Closed | Before, then Open | Empty |
| Enter on Open | Open | Dialog | `open` |
| Escape | Closed | Open | `open, close` |

The trigger's pressed treatment is cleared in the settled open state. The browser observes `data-pressed` and Slint observes `pressed`. This checkpoint follows a complete Enter press and release.

## TooltipTrigger

An ordinary button is the sole trigger for a passive tooltip. The native consumer forwards the button's `hovered`, `focus-visible`, `pressed` and enabled state to `TooltipTrigger` and binds the actual tooltip surface to the trigger's `open`. [S2 Tooltip.tsx](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tooltip.tsx) · [Native trigger](../ui/overlays/controls.slint)

| Input | Surface | Focus | Open-change history |
| --- | --- | --- | --- |
| Start | Closed | Before | Empty |
| Tab | Open | Explain | `open` |
| Escape | Closed | Explain | `open, close` |
| Tab | Closed | After | `open, close` |
| Shift+Tab | Open | Explain | `open, close, open` |
| Tab | Closed | After | `open, close, open, close` |

These observations cover keyboard focus, Escape and blur for one trigger at settled checkpoints. Separate fixtures cover grouped pointer handover and cooldown. [Tooltip timing scope](overlays-contract.md) · [Grouped tooltip evidence](overlays.md)

## Platform evidence

| Target | Window and input | Compared checkpoints |
| --- | --- | --- |
| Windows | winit/software, decorated, directed keyboard events | 16 |
| Fedora WSLg Wayland | winit/software, frameless, directed keyboard events | 16 |
| Fedora WSLg XWayland | winit/software, decorated, directed keyboard events | 16 |

Wayland verification requires a connection to the projected WSLg socket and a configured toplevel with a committed shared-memory buffer. XWayland verification requires the XWAYLAND extension, a socket connection and a mapped client window. Both require software rendering and successful process exit. The decorated Wayland fixture is excluded because of the previously observed Weston/RDP failure. These checks cover consumer state, surface presence and in-window keyboard focus. OS accessibility trees, system foreground focus, touch, other DPRs and themes, and motion timing are outside this capture. [WSLg overlay limits](overlays.md#projected-wslg-diagnosis) · [Smoke runner](../tools/linux/smoke.py)

The comparator requires the exact 16 browser observations and all three native traces, including target and profile headers. Rejection probes alter copies of a verified trace by adding a host-removal dismissal, retaining trigger press after activation, omitting tooltip blur's close callback, or adding an owner callback on host removal. Every probe must fail the same validation used for the real trace.

## Reproduction

Run from the comparison worktree. Check the [project quota gate](quota.md) before starting. Keep evidence under the main checkout's ignored directory.

```powershell
$project = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$evidence = Join-Path $project '.project-local/overlay-part-comparisons/verified'
New-Item -ItemType Directory -Force $evidence | Out-Null
npm ci --prefix reference
npm exec --prefix reference -- playwright install chromium
node reference/overlay-parts.mjs "$evidence/browser.json"
cargo build --locked --manifest-path examples/consumer/Cargo.toml --example overlay-parts
$windowsTarget = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'examples/consumer/target' }
& ./tools/with-desktop.ps1 -Program "$windowsTarget/debug/examples/overlay-parts.exe" -ArgumentList @("$evidence/windows.tsv")
```

Run the separate Fedora builds and mapped-window tests through the Linux launcher.

```powershell
$build = @'
set -euo pipefail
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
cargo +1.96.0 build --locked -j2 --no-default-features --features PROTOCOL \
    --manifest-path examples/consumer/Cargo.toml --example overlay-parts
mkdir -p "$CARGO_TARGET_DIR/overlay-part-comparisons"
cp --reflink=auto "$CARGO_TARGET_DIR/debug/examples/overlay-parts" \
    "$CARGO_TARGET_DIR/overlay-part-comparisons/overlay-parts-PROTOCOL"
'@
if ($evidence -notmatch '^([A-Za-z]):[\\/](.*)$') { throw 'Use a mounted Windows drive' }
$linuxEvidence = '/mnt/' + $Matches[1].ToLowerInvariant() + '/' + $Matches[2].Replace('\', '/')
$run = @'
set -euo pipefail
export SLINT_SCALE_FACTOR=1
binary="$HOME/.cache/chrovelleaf/linux-smoke/overlay-part-comparisons/overlay-parts-PROTOCOL"
output="$1/PROTOCOL.tsv"
if [[ PROTOCOL == wayland ]]; then
    python3 -B tools/linux/smoke.py --require-exit --timeout 30 wayland -- "$binary" --frameless "$output"
else
    python3 -B tools/linux/smoke.py --require-exit --timeout 30 x11 -- "$binary" "$output"
fi
'@
$quotedEvidence = "'" + $linuxEvidence.Replace("'", "'\''") + "'"
foreach ($protocol in 'wayland', 'x11') {
    & ./tools/with-linux.ps1 -Worktree $PWD -Command ($build.Replace('PROTOCOL', $protocol))
    if ($LASTEXITCODE -ne 0) { throw "Build failed for $protocol" }
    $command = "set -- $quotedEvidence" + "`n" + $run.Replace('PROTOCOL', $protocol)
    & ./tools/with-linux.ps1 -Worktree $PWD -Desktop -Command $command
    if ($LASTEXITCODE -ne 0) { throw "Capture failed for $protocol" }
}
node tools/compare-overlay-parts.mjs "$evidence/browser.json" "$evidence/windows.tsv" "$evidence/wayland.tsv" "$evidence/x11.tsv"
```
