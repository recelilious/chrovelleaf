# Collection ActionBar with WSLg Orca

## Reference and procedure

The pinned Spectrum 2 ActionBar uses React Aria's FocusScope. A collection
selection mounts the scope and announces Actions available. Clearing the
selection starts the 200 ms transform exit. When the origin still exists,
FocusScope restores it after unmount. Use the same control and accessible
handle across clipping and reversal, then start a separate exit to invoke
the held Copy and test its removal. [Spectrum 2 ActionBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [React Aria FocusScope](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/focus/FocusScope.tsx) · [Provider contract](action-bar-offscreen.md)

Use Fedora 44 with the WSLg projection, the locked reference dependencies
and Chromium 141.0.7390.37 from Playwright 1.56.1. The native fixture is the
archived external modal collection consumer built with Slint 1.19.1 and
winit/software. Run its host in frameless mode with the sibling window
available; the capture uses the collection without opening the modal. Use
the existing protocol-specific executables when their hashes match the
receipt. For an independent rebuild, stage the audited archive and extended
source bundle at the recorded source revision and build the respective
Wayland and X11 Cargo features before acquiring the desktop guard.
[Pinned archive and overlay](action-bar-offscreen.md#archive-and-notice-evidence) · [External workspace](modal-collection-action.md#native-fixture) · [Reader setup](button-orca-pending.md#reproduce)

On the guarded Fedora session, export the locked `PLAYWRIGHT_BROWSERS_PATH`,
`DISPLAY=:0` and `WAYLAND_DISPLAY=/mnt/wslg/runtime-dir/wayland-0`. Set
`ACTIONBAR_REFERENCE_DIR` if the locked npm dependencies are staged outside
`reference`. Run each pair through `tools/with-linux.ps1 -Desktop` with
fresh output directories under the main checkout's ignored
`.project-local` directory.

```sh
python3 -B tools/action-bar-reader/capture-orca.py <wayland|x11> browser <browser-output>
python3 -B tools/action-bar-reader/capture-orca.py <wayland|x11> extended <native-output> --executable <archived-client>
node tools/action-bar-reader/compare-orca.mjs <wayland|x11> <browser-output> <native-output>
```

The browser pauses the actual transition at 150 ms; the native consumer
samples a live exit slowed by 36×. The browser sets focus within its fixture.
The native capture requests AT-SPI GrabFocus after establishing the owned
foreground frame and waiting for Orca to process selection on entry. The
optional `--directed-focus` variant establishes keyboard focus with a
fixture-directed pointer press and release outside Copy. Its output
identifies the input path separately from provider GrabFocus. Both paths
require real provider focus and Orca's locus on Copy before proceeding.
Use `--diagnose-directed-focus` on the comparator only for the directed
capture; the default comparison requires GrabFocus on the native side.
The held activation and stale request use the original AT-SPI action index
in both clients.

The display records tie the frame and successful socket connection to the
loaded executable and the AT-SPI process ID. Wayland checks a configured
toplevel with a shared-memory buffer commit. XWayland also checks the
PID-owned host's exact X11 active and focused window at sampling time.
Orca's own focus manager supplies its locus of focus; ancestry must place
the locus inside the expected AT-SPI frame. The comparison requires a
current locus sample from that exact frame, bus and process at every
checkpoint. It requires Copy on the first clipped exit in both clients
and through reversal and held activation in Chromium. Once the fixture
confirms the held Copy callback, a new phase requires a fresh Orca poll.
The native comparison records the verified locus at those later checkpoints.
Run `node --test tools/action-bar-reader/verify-orca-focus.test.mjs` to
check that dropping a phase, reusing a pre-invocation sample or substituting
a different frame fails. A separate AT-SPI listener observes actual provider
events. The speech probe associates each accepted
submission with the AT-SPI source event Orca was processing, assigning
phases by event receipt time. `225 OK MESSAGE QUEUED` measures acceptance by
the isolated Speech Dispatcher 0.12.1 endpoint with eSpeak NG and ALSA null
PCM. Raw focus, provider and speech traces stay in the ignored directory.

## Observations

The capture used Orca 50.3, AT-SPI 2.60.6 and WSLg 1.0.73. The initial
Copy name and button role reached the muted queue. The Chromium name was
Copy and the native fixture supplied Collection Copy. The natural clipped
bounds, AT-SPI showing state, runtime paths and held action are independent
of what Orca chooses to read.

| Session | Late exit | Orca while clipped | Orca after reversal and after held activation | Provider focus after held activation |
| --- | ---: | --- | --- | --- |
| Chromium Wayland | 150 ms | Copy | Copy | Copy |
| Archived extended Wayland | 150.06 ms | Collection Copy | Item 1 | Collection Copy |
| Chromium XWayland | 150 ms | Copy | Copy | Copy |
| Archived extended XWayland | 150.72 ms | Collection Copy | Item 1 | Collection Copy |

Both native rows use strict AT-SPI GrabFocus. On XWayland, earlier attempts
lost focus to the fixture's sibling after opening the collection. One
GrabFocus request succeeded without establishing provider focus and one
synchronous X11 activation timed out. The successful run brought the newly
projected host forward through WSLg and then confirmed the PID-owned host
XID. The same host remained active and focused at all measured stages.

In the native collection, reselecting a row raises the list's AT-SPI
selection-changed signal. Orca moved its locus to Item 1 and submitted the
list/row context while the actual provider keyboard focus stays on Copy.
The native event describes a real host selection change. This replay
preserves the list selection event and the ActionBar's keyboard focus.

## Independent Orca selection reproducer

Spectrum 2 ListView builds on React Aria GridList. The pinned Chromium
fixture exposes an AT-SPI table and table rows. Slint 1.19.1 maps its
list and list-item roles through AccessKit to an AT-SPI list box and
list items. The native ListView emits a genuine selection-changed event
from the container and its Selection interface returns the selected item.
Collections tracks the structural comparison, including grid cells and the
named selection checkbox, in [issue #553](https://github.com/recelilious/chrovelleaf/issues/553).
[Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx) · [Slint provider mapping](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/accesskit.rs)

The independent GTK3 fixture exposes the same list-box and list-item roles
and performs a real programmatic selection with keyboard focus on the
sibling Copy button. Use GTK 3.24 and Python GObject on the same guarded
Fedora session as the ActionBar fixture, with fresh output directories.

```sh
python3 -B tools/action-bar-reader/reproduce-orca-selection.py <wayland|x11> <managed-output> managed
python3 -B tools/action-bar-reader/reproduce-orca-selection.py <wayland|x11> <unmanaged-output> unmanaged
```

The normal GTK list exposes `manages-descendants`. The test-only subclass
publishes its actual enabled, sensitive, showing and visible states and
omits that bit. The probe verifies the complete state and reads the selected
members through the provider. On both WSLg transports the default GTK list
kept Orca on Copy. The test list moved Orca to Item 1 and the muted dispatcher
accepted the list and row context. AT-SPI keyboard focus stayed on Copy
throughout. With actual focus on Item 2 inside the list, selecting it
preserved both provider and reader focus on Item 2 in both modes.

In Orca 50.3, `ax_utilities_event.py` filters managed descendants in
`is_presentable_selection_change`. For an admitted event, the default
script asks `get_selected_child_for_focus` for an eligible member. The
recorded default handler called `set_locus_of_focus` for the selected child
in the archived Slint consumer and in the independent test. The next
reader comparison should distinguish an unrelated, still-focused action
from an actual selection inside the list. The provider selection signal
and selected members remain available to clients.
[GTK and AT-SPI receipts](../research/action-bar-orca-selection.json)

## Activation and restoration

Chromium's private queue accepted Actions available at 464 ms on Wayland
and 468 ms on XWayland from the opening checkpoint. Orca submitted the
phrase asynchronously without an attached AT-SPI trigger in the speech
hook. The native host's queue recorded the Actions panel when Copy received
focus. An explicit availability announcement remains host-owned.

The held action delivered one Copy callback in each session. Before the
held invocation, all four clients still exposed the count. In the native
Wayland sample after the callback, a lookup for the count returned no
match at 178.8 ms of exit while Copy still had provider focus.
After removal,
the provider and Orca returned to the still-mounted Select one origin, and
the muted queue accepted Select one and button.
An AT-SPI request on the stale Copy handle delivered no extra callbacks.
Chromium returned true to the stale request; the extended native AT-SPI
adapter reported that the application no longer exists, although the host
remained alive. This is separate from the Windows UIA exception evidence.

## Removing the origin

The ActionBar leaves the fallback to its collection host. The existing
external `examples/actions --collection-reader` fixture hides Select one
while Copy has focus and restores the Items list after dismissal. The
browser fixture removes the origin from the DOM and lets the pinned
React Aria FocusScope finish. Use the guarded WSLg session described
above, with fresh output directories.

```sh
python3 -B tools/action-bar-reader/capture-orca-edge.py <wayland|x11> browser <output> --remove-origin
python3 -B tools/action-bar-reader/capture-orca-edge.py <wayland|x11> stock <output> --executable <client>
python3 -B tools/action-bar-reader/capture-orca-edge.py <wayland|x11> stock <output> --executable <client> --remove-origin
python3 -B tools/action-bar-reader/capture-orca-edge.py <wayland|x11> extended-reader <output> --executable <client> --remove-origin
```

For the stock profiles, build the named external fixture against the audited
stock Cargo extract with the respective `wayland` or `x11` feature and run
its resulting executable. Keep compilation outside the desktop guard.
The stock check requires that both clipped buttons disappear from fresh
provider queries and that the held action produces zero callbacks. Specify
`--remove-origin` for the host fallback instead of normal origin restoration.
[Archive staging](action-bar-stock-clipping.md#stock-reproducer)

For the extended profile, prepare the matching source bundle and stage the
fixture in a separate directory that points to the prepared Cargo source.
Verify the consumer's graph with the matching Wayland or X11 features and
build offline with the prepared Cargo overlay. The removal probe samples
fresh provider focus on the original Items node after the host confirms
restoration. A new Orca phase then checks the same node.
[Source bundle preparation and graph verification](extended-workspace.md)

On both browser transports, the DOM fell back to BODY and a fresh AT-SPI
lookup found neither the origin nor Copy. The subsequent Orca poll still
returned the previously focused Copy path. Before removal the original
held action delivered one Copy callback. After removal the stale AT-SPI
request returned true and delivered zero extra callbacks. The reader
sample and the fresh provider lookup describe different points of
observation.

The two stock builds used Slint 1.19.1 and the audited Cargo archive from
`314288f77536b1c4cdcba78c8a0aedb17916621b`. At 150.22–150.86 ms, all
four stock captures found the count and omitted Copy and Clear selection.
The clipped Orca poll reported no focus inside the fixture. The held
AT-SPI request returned “The application no longer exists” and delivered
zero Copy callbacks, while the fixture stayed active. The same error and
zero additional callbacks followed the stale request after removal.

With the origin still present, both stock clients restored provider and
Orca focus to Select one. With it removed, both clients restored provider
and Orca focus to Items, and the host recorded one Items restoration
callback.

Both extended executables use the verified source bundle from the same
revision. The original Copy remained discoverable and held AT-SPI
keyboard focus through clipping and a held activation. Each activation
delivered one callback. After removal a fresh provider lookup found focus
on the original Items list, a fresh Orca poll returned that same path, and
the host recorded exactly one Items restoration. The stale action raised
“The application no longer exists” and delivered no extra callbacks.

| Extended protocol | Late exit | Orca while clipped | Orca after the held callback | Fresh provider and Orca focus after removal |
| --- | ---: | --- | --- | --- |
| WSLg Wayland | 151.33 ms | Item 1 | Item 1 | Items |
| WSLg XWayland | 150.08 ms | Copy | Copy | Items |

In the Wayland replay Orca processed the initial row-selection event after
it had already queued Copy. The reader moved to Item 1 before clipping,
while AT-SPI continued to report focus on Copy. On XWayland, Orca processed
the opening selection before it focused Copy. In an earlier startup
attempt on each protocol, AT-SPI reported Copy focus without a corresponding
Orca observation. Those attempts are separate from the measured results.
[Archive and edge receipts](../research/action-bar-orca-edges.json)

Physical Wayland and Xorg desktops, audible speech, hardware keyboard
input, Braille and other readers require separate evidence.
[Archive and comparison receipt](../research/action-bar-orca.json) · [Windows NVDA replay](action-bar-nvda.md) · [Stock clipping evidence](action-bar-stock-clipping.md)
