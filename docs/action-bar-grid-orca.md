# Collection ActionBar and the prepared ListView grid

## Comparison contract

Use the archived external `examples/actions` consumer with its unchanged
collection host. Compare the prepared ListView grid from PR #557 with the
previous prepared list-role archive and the pinned Spectrum 2 ActionBar
in Chromium 141. Issue #553 owns the grid's public structure and native
adapter. Issue #220 tracks the lifecycle and reader observation.
[Collections PR](https://github.com/recelilious/chrovelleaf/pull/557) · [Pinned Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx) · [Previous Orca comparison](action-bar-orca.md)

Require a named provider list box and list-item children for the earlier
native profile. Require a named table and table-row children for the
prepared grid and Chromium. Verify the prepared grid cell and named
selection checkbox. Establish provider and actual Orca focus on Copy,
start the exit, sample the completely clipped control at approximately
150 ms of animation, and reverse the exit. Record the collection's
selected state, parent selection signals and row and checkbox events
through these boundaries. Start a second exit and invoke the original
held Copy. The action must deliver exactly one callback while Copy keeps
provider focus. A fresh poll records what Orca follows after the callback.
After dismissal, a fresh query must omit Copy and a stale request must
deliver zero additional callbacks.

Exercise a live origin and a run with Select one removed. The external
native host restores Select one or the Items collection. Chromium restores
the live origin or BODY. Record whether Orca returns to the same provider
object, keeps a stale locus, or lands on another object. Keep that record
separate from browser DOM and AT-SPI keyboard focus.

Use a real projected frame on WSLg Wayland and XWayland with the archived
binary's identity and the exact AT-SPI frame established at each phase.
Repeat the opening, reversal and held-action phases within each profile
and protocol. A missing trace or incorrect provider invariant fails that
run. A timing observation requires repeated real samples and source-event
attribution. Mixed reader results remain separate observations and
support no protocol-wide timing claim. Speech is a record of the muted
Speech Dispatcher queue. The driver performs no corrective focus requests
once initial Copy focus has been established.

## Reproduce

Prepare the validated bundle and pin its archive and patched-source digests.
Stage the `actions` fixture against that prepared source. Build a separate
`chrovelleaf-actions` executable for each protocol with
`--no-default-features --features wayland` or `x11`. Run the capture through
the Fedora desktop guard with the same local Chromium dependencies, WSLg
sockets and private muted Orca setup used for the earlier ActionBar check.
[Archived consumer preparation](extended-workspace.md) · [Reader and display setup](action-bar-orca.md#reference-and-procedure)

```sh
python3 -B tools/action-bar-reader/capture-orca-grid.py <wayland|x11> browser <new-output>
python3 -B tools/action-bar-reader/capture-orca-grid.py <wayland|x11> list <new-output> --executable <previous-client>
python3 -B tools/action-bar-reader/capture-orca-grid.py <wayland|x11> grid <new-output> --executable <grid-client>
node tools/action-bar-reader/compare-orca-grid.mjs <session-directories>
```

Add `--remove-origin` for the fallback cases. Run at least two fallback
captures and one live-origin control for every profile and protocol. The
comparator prints the repeated and single observations separately. It
returns a failure if a repeated reader locus disagrees or the prepared
grid exposes an empty Selection query or no parent selection signal
through the measured changes. It preserves the individual results, assigns
speech to the phase of the source AT-SPI event and preserves the separate
time of acceptance by Speech Dispatcher.
