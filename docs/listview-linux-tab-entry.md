# ListView reverse entry with AT-SPI and Orca

A matching row key can hide a different keyboard target. With Alpha and Charlie selected, Shift+Tab landed on **Select Charlie** in the pinned browser and **Charlie** in the extended Slint client. Orca announced the checked state only in the browser. Track the checkbox receiver, focus outline and Space timing in [#611](https://github.com/recelilious/chrovelleaf/issues/611).

## What received focus

The three rows were Alpha, disabled Bravo and Charlie. The tab sequence started on Copy. The browser button followed the list in document order. The native window wrapped from the first control to the last. The first key was system Shift+Tab. The arrow moved to the other enabled row. Tab returned to Copy, then Shift+Tab restored the previous row. Both WSLg transports produced the same results.

| Selection at entry | First Shift+Tab | Arrow | Return with Shift+Tab |
| --- | --- | --- | --- |
| None | Charlie | Up to Alpha | Alpha |
| Single, Alpha | Alpha | Down to Charlie | Browser focused Select Charlie, unchecked. Native focused Charlie. |
| Multiple, Alpha and Charlie | Browser focused Select Charlie, checked. Native focused Charlie. | Up to Alpha | Alpha |

All 24 paired transitions reached the same owning row or Copy. **20 of 24** reached the same kind of accessible object. Each client reported a single loss and gain per input. Neither reported an intermediate grid event or a selection change. The exact object paths, selected rows and checked boxes were checked within each process. The browser reported loss first in all 24 pairs. The native provider reported gain first in all 24.

- [Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L983) renders a selection checkbox. [React Aria](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableCollection.ts#L452-L527) can retain a focused descendant already inside the resolved row. The DOM probe records both the direct key and the closest row key.
- The pinned [AccessKit adapter](https://github.com/AccessKit/accesskit/blob/f3026222559c7f5f46d8f25cb7404de68eb149f0/adapters/atspi-common/src/adapter.rs#L324-L342) emits gain before loss. This order is shared by other controls. It did not prevent Orca from following the actual target in these cases.

## Reader observations

In a private session Orca ended each of the 48 key intervals on the exact object reported by its provider. The reader sent focus-triggered speech in every interval. On single-selection reentry it described Select Charlie as unchecked in Chromium. On multiple-selection entry it described it as checked. The native reader submitted the row name in both cases. Chromium also produced web-specific focus and browse mode cues. Key echoes on XWayland are counted separately from object announcements.

The evidence covers Orca's sampled locus and text accepted by a muted Speech Dispatcher endpoint. It cannot establish audible output, uninterrupted playback, or a physical desktop's timing. It excludes stock Slint, other screen readers, macOS and standalone Linux.

## Repeat the comparison

Use the Linux dependencies, browser setup and separate extended builds in [the direct focus guide](listview-linux-row-focus.md#repeat-the-comparison). The recorded clients used the [67583d2c downstream fixture](https://github.com/recelilious/chrovelleaf/tree/67583d2cfc646c3e45925da37619bcd9930d7412/examples/collections) with Slint 1.19.1, winit/software and scale 1. The archive SHA-256 was `61ace37c44769716f606aaede7fe2d184ef56f090b788dea0f0f8d7c913d4b34`. The provider PID connected to the Wayland or X11 socket recorded by strace.

| Fedora 44 WSLg client | Executable SHA-256 |
| --- | --- |
| Wayland | `8f867c6da252dc2011e8c9739102e4c78c99e2c630b0770c463e3fd0751f0da9` |
| XWayland | `aa504e9e8e6ee9a97d3e35367ca16e4accba938de3396f99f0675c3b1c989a57` |

The reference used Chromium 141.0.7390.37, Spectrum 2 1.8.2, a 640 × 400 viewport, DPR 1 and en-US. The host used Python 3.14.3, AT-SPI 2.60.6, Orca 50.3, Speech Dispatcher 0.12.1 and eSpeak NG 1.52.0.

Run one projected window at a time through [the desktop wrapper](desktop-tests.md) using `tools/with-linux.ps1 -Desktop`. Use a fresh directory for each client revision and reader configuration under the main checkout's ignored `.project-local`. Set `receipts`, `wayland_client` and `x11_client` to the Linux paths. The wrapper checks the project gate. Recheck it between independent cases. The command below shows one case, with `protocol` set to `wayland` or `x11`, `mode` to `none`, `single` or `multiple`, and `kind` to `browser` or `extended`.

```bash
set -euo pipefail
export SLINT_SCALE_FACTOR=1
client="$wayland_client"
if [[ "$protocol" == x11 ]]; then client="$x11_client"; fi
args=()
if [[ "$kind" == extended ]]; then args=(--mode extended --client "$client"); fi
python3 -B tools/collections/listview-table-atspi.py "$protocol" \
  "$receipts/$kind-$protocol-$mode.json" --trace-client --tab-entry "$mode" --orca "${args[@]}"
```

The probe launches a fresh accessibility bus, verifies foreground ownership and uses the projected window's input helper. It waits for Orca's sampling loop before sending keys. If activation fails or a window deactivates during the sequence, retain the attempt separately and repeat only that case. The reader writes logs under the sibling `.orca` directory. Keep previous attempts in distinct directories. For provider-only evidence omit `--orca` and run just the first comparison.

```bash
node tools/collections/compare-listview-tab-entry.mjs "$receipts"
node tools/collections/listview-tab-reader.mjs "$receipts"
```

The first report verifies the two providers independently and lists target and order differences. Successful validation means the specific observed outcomes were reproduced. The second report checks reader frame identity and timestamps, then separates speech triggered by the exact focus object from other accepted messages.
