# Collection Dialog close focus

## Contract

The ordinary public `Dialog` presents a live descendant subtree until the panel completes exit. A close request and the end of that presentation are different events. During a delayed or interrupted entry, a transparent panel can still retain its original slide and focused child. After presentation ends, the host's `restore-focus` callback must run once and its eligible opener must become the focused control. A separate window can still activate its own control. Returning the host to the foreground must precede any assertion about desktop focus. [Overlay lifecycle](overlays-contract.md#closing-during-the-entry-delay) · [Pinned Spectrum 2 Modal](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Modal.tsx) · [Collection acceptance](modal-collection-action.md)

Use the public named import in an independent prepared workspace. Capture the logical open state, visible opacity, continuing presentation, callback count, opener eligibility and whether the focus request was accepted. Record provider identity and actual foreground separately and test activation through the resulting keyboard focus. Verify closure with the toolbar retained and after removal, include sibling activation and return, and preserve separate normal-clock and slowed-clock results. A timeout with the dialog subtree still retained is a timing observation. A completed presentation without the callback, a denied focus request, and stale provider focus are different failures.

Recheck the pinned Chromium collection sequence and the prior release receipt. A saved replay must reject a retained modal control presented as final focus and a manual focus request presented as automatic restoration. If the combined test isolates toolbar and Dialog clocks, state the profile and verify the ordinary animated Dialog independently.

## Findings

The Windows reports from [PR #557](https://github.com/recelilious/chrovelleaf/pull/557) used the collection acceptance driver's 30-second wait with `SLINT_SLOW_ANIMATIONS=128`. This scales Dialog as well as ActionBar. A cold Dialog entry can retain a 160 ms delay followed by 250 ms of travel. At this slowdown the full entry clock spans 52.48 seconds. The later modal lifecycle keeps the existing slide and its focused child after dismissal during that delay. [Live Dialog change](https://github.com/recelilious/chrovelleaf/commit/e3d74741) · [Earlier acceptance](https://github.com/recelilious/chrovelleaf/pull/282)

The independent Windows 11 UI Automation run on 2026-12-15 reproduced the early-close timeout phase. At close the Dialog was still in its entry delay, with opacity 0 and y at 152 logical px. At the old deadline the toolbar had detached and the host HWND was in the foreground. The Dialog's logical open flag was false, its opacity was 0 and its y was 132.296. Its subtree was still present and the desktop UIA focus was on Close collection modal. The host had received zero restore requests. At 33,812 ms from the request the Dialog presentation ended at y 132. The callback ran once, the enabled and visible opener accepted focus, and UIA reported the opener's runtime ID in the foreground host HWND. Directed Enter reopened the modal through that focus. The earlier two timeouts recorded the same logical closed and modal-focused combination.

The narrow probe activates the sibling window using the desktop helper, invokes its action, and returns to the host before closing. Before-removal means that the toolbar is exiting at the close callback. In the current slowed case it has already detached by the time focus returns. The fresh ordinary Windows tests restore earlier, and the old retained bundle restores within the original wait even at 128× in the early-close case.

| Prepared input and clock | Close request while toolbar exits | Close request after toolbar removal |
| --- | ---: | ---: |
| Current stock source with extended provider, 1× | 140 ms | 156 ms |
| Current stock source with extended provider, 128× | 33,812 ms | 26,844 ms |
| Retained Preview 7 with extended provider, 1× | 187 ms | 172 ms |
| Retained Preview 7 with extended provider, 128× | 94 ms | 16,672 ms |

The corrected combined probe reduces motion on the fixture's Dialog and still slows the toolbar 128×. This preserves the intended before-removal check for re-exposure and action delivery. The probe requires one close, one accepted restore callback, a finished presentation, and focus on the opener through the platform provider. The default animated Dialog path is exercised independently in the close-focus probe. The corrected Windows extended driver passed both close orders with the offscreen checks. All eight Windows close-focus captures passed, and the timeline-backed replay rejected 84 altered receipts across the eight scenarios. The Overlay runtime uses the same public entry point and continues to follow its existing exit contract.

Fedora 44 passed both corrected close orders through AT-SPI on projected Wayland and XWayland, using the same current archive and the explicit instant Dialog profile. Both receipts verify the accepted restore callback and the retained toolbar at early close, then the absent toolbar at late close. The first Wayland run failed before window creation because winit could not find a compositor. The retry verified and recorded the absolute projected socket at /mnt/wslg/runtime-dir/wayland-0. These provider runs cover the combined isolation probe. The measured animated-close timing is from Windows.

Chromium 141.0.7390.37 passed both collection close orders with the separate popup action. At the paused 90 ms toolbar frame 31.16 CSS px remained visible, and the opener took focus after the Dialog disappeared. A separate pinned Escape-during-delay run retained `motion-child` through the zero-opacity exit and restored `motion-origin` after the Dialog left. The browser trace and Preview 7 acceptance agree on restoration after removal. The current timed failure came from the fixture's wait during live presentation.

## Reproduce

Prepare the current or retained extended kit and stage `tools/modal-collection-action` as described in the [original acceptance guide](modal-collection-action.md#native-fixture). Build the independent `independent-overlay-client` member with its retained `Cargo.lock`, using `cargo +1.96.0 build --locked --offline --config <prepared>/cargo-overlay.toml --package independent-overlay-client`. The current archive is `6596d80188e0ba2882ee5355e76c795dd6129577`, SHA-256 `8a9fca313d5a2c3d7d766410e1dd7cd7ebffede4904c34110a754cfe89a76dfd`. Its extended kit SHA-256 is `abc61960dae4e090d3b8517ca79482af5982feb5b9253a2197aa98f1ff61186e`. The older exact archive and kit are listed in the [Preview 7 acceptance inputs](modal-collection-action.md#release-inputs).

```powershell
& ./tools/with-desktop.ps1 -Program $python -RequireQuotaGate -ArgumentList @(
    '-B', 'tools/modal-collection-action/check-close-focus.py', 'run', $client, $output,
    '--slowdown', '128', '--toolbar', 'before-removal'
)
& $python -B tools/modal-collection-action/check-close-focus.py replay "$output/focus-receipt.json"
```

Repeat with `--slowdown 1` and `--toolbar after-removal` for both guarded clock and order comparisons. The receipt records the observed foreground HWND, desktop-focused element, its provider runtime ID, app focus, presentation state, callback and keyboard activation. The replay reads the adjacent `close-sequence.jsonl` with the receipt. It requires both recorded clocks to be nondecreasing, checks that the final sample is the first completed restoration, and requires its state and elapsed time to match the receipt. If an earlier sample reaches 30 seconds, the witness must agree with that sample and identify a modal control focused in the foreground host. Negative cases remove or alter that witness, fabricate the restoration time, drop the terminal row, reorder samples, or alter callback, foreground, identity and activation evidence. Short traces still pass without a deadline witness. The replay requires no desktop input.

The corrected combined regression uses `tools/modal-collection-action/check-native.py windows <executable> <output> --profile extended --require-offscreen` through the same desktop guard. On Fedora build with the matching Wayland or X11 feature and run the combined `--profile extended` probe through `tools/with-linux.ps1 -Desktop`. The provider-specific `--require-offscreen` and XWayland reader diagnosis belong to the separate ActionBar investigation.

When the user runtime directory lacks the projected Wayland socket link, verify `test -S /mnt/wslg/runtime-dir/wayland-0` and export `WAYLAND_DISPLAY=/mnt/wslg/runtime-dir/wayland-0` before invoking the probe. The Linux receipt records the display endpoint used by the client.

Run the pinned collection comparison with `node reference/modal-collection-action.mjs <output>` and the narrow browser motion trace with `node reference/overlays.mjs <output> --modal-delay-only` using the repository's pinned reference installation.
