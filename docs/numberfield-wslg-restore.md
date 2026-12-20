# NumberField editor focus after window restoration

A keyboard user who parks the pointer outside the window should see the **2 px focus outline** when the window returns. If the pointer remains over the window, the restored editor keeps focus without the outline. The first Left press preserves this distinction.

**For Linux applications**, apply `input.pointer_restore_generation()` to each NumberField's `pointer-restore-generation` when applying a window input snapshot. The [observer example](../examples/numeric-window-input/README.md) shows the binding. Existing snapshot fields are unchanged. This feature is in development builds after Preview 8.

## What changed

| How the editor gained focus | Pointer at restoration | Outline before the fix, Wayland / XWayland | Chromium and both fixed clients |
| --- | --- | --- | --- |
| Tab from Before | Over Before | 2 / 0 px | 0 px |
| Tab from Before | Outside | 2 / 0 px | 2 px |
| Click on the editor | Over the editor | 0 / 0 px | 0 px |
| Click, move outside and press Left | Outside | 2 / 0 px | 2 px |

The [previous stock build](numberfield-wslg-hold.md#retaining-focus-on-increase) in light mode disagreed with Chromium at restoration and again on Left. That yielded two differing observations on Wayland and four on XWayland. The original projected input helper was a development snapshot of [#633](https://github.com/recelilious/chrovelleaf/pull/633).

- **Wayland** delivered keyboard focus before pointer entry. One trace showed a 9.5 ms gap. A confirmed entry at the parked position now updates the focused editor's outline.
- **XWayland** delivered a stale editor position even with the pointer outside. The observer ignores that position without a confirmed entry. See winit 0.30.13 [`xinput2_focused`](https://github.com/rust-windowing/winit/blob/v0.30.13/src/platform_impl/linux/x11/event_processor.rs) and the [binding rules](numbers-contract.md#winit-integration-in-a-downstream-application).

The observer allows up to **100 ms** for the first matching entry. This local safeguard adds no input delay. A genuine hover at the same position within that interval can look like restoration. A late entry or movement while inactive may also differ. Keyboard, button, scroll, touch or intervening motion cancels the match.

## What passed

On Fedora 44 under WSLg, stock and extended consumers each ran in light and dark on Wayland and XWayland. Both used Slint 1.19.1, winit 0.30.13 and software rendering at scale 1. All **296 browser comparisons** passed across the eight runs.

Each run checked 37 observations against [Chromium 141.0.7390.37](https://github.com/recelilious/chrovelleaf/issues/546). We checked focus, draft, value, callbacks and the settled outline and border. Inactive rows omit paint. Tab and Shift+Tab moved out and back, clicking hid the outline, Escape restored it and Up changed 3 to 5 exactly once. See Adobe's [S2 NumberField](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/NumberField.tsx) and [React Aria focus modality](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/useFocusVisible.ts). Motion updates the modality used on entry. A pointer press also notifies focus visibility listeners.

Additional checks were counted separately.

- **48 native observations** covered moving back to the exact editor pixel after restoration settled for at least 200 ms. The outline stayed at 2 px until the click.
- **Four XWayland held-key regressions** confirmed that restoring Increase with Space or Enter held did not restart stepping on either consumer. See the [replay test](numberfield-wslg-hold.md#focus-at-the-replayed-key-down).
- **74 Win32 observations** matched the same saved browser records with UI Automation and winit. An immediate fallback activation in the Windows driver had triggered extra blur and focus events. The driver now gives asynchronous restoration 500 ms before attempting fallback activation. This affects the test harness only. The stock Windows fixture SHA-256 was `95b9545836a060b8207f84b662d3576dda2f78d2d7fb950261c43ee9044b10a0`.

The driver injected system input through the Windows projection. It checked the projected cursor and target, native socket and winit events. Wayland had to return to the same keyboard and surface. XWayland had to transfer focus to a test peer and back. [Minimizing a lone projection](numberfield-wslg-hold.md#where-the-result-changes) can leave X11 focus unchanged. These runs did not measure physical input, font rasterization, AT-SPI, standalone Linux desktops or macOS.

## Reproduce the comparison

Use the [audited source revision](https://github.com/recelilious/chrovelleaf/commit/29c7ca89141e2abc20a1bf9a5d7eb4d34a8b9f33) and the [external build instructions](numberfield-wslg-hold.md#reproduce-the-comparison). The archive SHA-256 was `40a0ec2e3efb1fe3f407e763fe7ca6c9de31b6776edb01c8039f3f91915ef435`. Binary hashes identify this host's builds.

| Client | SHA-256 |
| --- | --- |
| Stock Wayland | `81c48d79ec646750416f90e0111ad022667688c61d7c8bdc1ddba96cdd82bb34` |
| Stock XWayland | `613dfd5294f5aeb61be181313978e2c72b1356b215d306ec2d12bb74b6438b0d` |
| Extended Wayland | `495baf274fa61c58be405429d324906dbb780f9b7550a92a8fd9abd2f4530dab` |
| Extended XWayland | `dba408828ff2d258bf7be5e47daba263dd480a43d85233f51792a469a0be06bb` |

Run the [capture tools](https://github.com/recelilious/chrovelleaf/tree/9e4c4b8f186410c9fb3d484e33147cf1947fa9b0/tools/linux) from the tools checkout under [`tools/with-linux.ps1 -Desktop`](desktop-tests.md). Use one client at a time, a new private `out` directory per run and `theme` set to `light` or `dark`. Reuse the same executable for both themes.

```bash
set -euo pipefail
mkdir -p "$out"
strace -f -e trace=connect -s 160 -o "$out/socket.connect" \
  python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$out/capture" \
  --archive "$archive" --editor-restore "$theme"
python3 -B tools/linux/numberfield_restore_check.py "$out" tools/linux/numberfield-restore.json \
  "$(sha256sum "$exe" | cut -d' ' -f1)" "$(sha256sum "$archive" | cut -d' ' -f1)"
```

The checked-in comparison data contains only the browser actions and expected states. To check an independent capture, run `node reference/compare-numberfield-windows-focus.mjs "$browser"`, then `python3 -B tools/linux/numberfield_restore_reference.py "$browser"`. Regeneration with `--write-pinned` requires the original two Chromium trace digests.
