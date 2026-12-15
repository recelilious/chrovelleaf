# ListView parent selection events on AT-SPI

Issue #573 independently verifies the prepared adapter from PR #569. Use
the same archived ActionBar consumer, pinned Chromium 141.0.7390.37,
Spectrum 2 1.8.2 and React Aria as the earlier Orca comparison. The
historical archive in PR #564 remains the pre-notification baseline.
[Adapter review](https://github.com/recelilious/chrovelleaf/pull/569) · [Original comparison](action-bar-grid-orca.md)

For each collection selection transition, compare the AT-SPI parent
`object:selection-changed` signal separately from the row's selected
state, the checkbox's checked state and selected-member queries. Attribute
each event to the fixture process and the collection object. An unchanged
write must not emit a parent signal. Attribute a signal emitted when a
selected row enters or leaves the provider tree to viewport projection
when the host's selected keys are unchanged. Compare that case with
Chromium before classifying the signal as a discrepancy.

Run the two archived native consumers and the pinned browser through the
shared Fedora and desktop guard. The independent collection checks use
the prepared ListView, the stock ListView and the separate Inventory
TableView as ownership controls. Record the realized delegate and model
read counts for the million-row End path. For the ActionBar reader check,
observe real Orca on both WSLg projections at first clip, reversal, the
second clip, after the held action callback and after final restoration.
Measure provider focus, the original Copy identity and callback counts
separately from reader locus and muted speech. Repeat the removed-origin
case and retain any incomplete or contradictory trace as such.

## Reproduce

Use the [archived external-consumer procedure](extended-workspace.md) to
prepare and verify each binary before exercising it. The collections
fixture from #569 supplies `--grid-semantics` with the 60-row selection
probe, sibling Inventory table and million-row model. The Actions
fixture uses the same collection reader host as #564. On Linux select
the `wayland` or `x11` feature without default features. Run each
foreground command through `tools/with-linux.ps1 -Desktop` from Windows.
[Shared desktop guard](desktop-tests.md) · [Fedora queue](linux-wslg.md#queue-tests-from-windows)

```sh
# Run for both transports with separately built stock and prepared executables.
python3 -B tools/collections/listview-parent-selection-atspi.py wayland extended "$collections" "$output"
python3 -B tools/action-bar-reader/capture-orca-grid.py wayland grid "$reader_output" --executable "$actions" --remove-origin
```

Repeat the reader run with the origin removed, then restore the live
origin in one additional run by omitting `--remove-origin`. Use the
Chromium and former list-role replays from the same pinned comparison
setup. Pass only complete captures to the matrix checker. Then check the
matrix together with the pinned Chromium table receipts from #569 and
the four fresh collections sessions.

```sh
node tools/action-bar-reader/compare-orca-grid.mjs "$@" > reader-matrix.json
node tools/collections/compare-listview-parent-events.mjs reader-matrix.json \
  "$chromium_wayland" "$chromium_x11" \
  "$extended_wayland" "$extended_x11" "$stock_wayland" "$stock_x11"
```

The second comparison binds provider events to ordered source phases
and checks raw reader samples up to actual removal. The animation can
finish before the driver sends its explicit finish command, so the fresh
restoration event also bounds the retained-Copy interval. Keep full
provider, reader and speech captures in the private evidence directory.

## Shared row keys across two ListViews

The standalone [`listview-selection-twins`](../tools/collections/fixtures/listview-selection-twins/Cargo.toml)
fixture adapts the earlier #557 twin consumer and imports both ListViews
from the archived public library. Each owns rows keyed `a` and `b` and
starts clear with Copy focused. Its seven host writes use the same
Boolean pairs as the pinned browser. The two-write phases update both
collections in one host command. The twin scope is separate from the
Inventory TableView check.

Place the fixture beside `prepared/` and build it against the bundle's
verified Cargo overlay. Use the [extended workspace procedure](extended-workspace.md#connect-an-existing-application).
For Chromium, bundle the [twin fixture](../reference/listview-twin-selection.jsx)
with the pinned Spectrum 2 dependencies, focus Copy, and apply these
pairs via `window.setTwinKeys`. Let each update settle before querying
both Selection interfaces and collecting the owning parent signals.

| Phase | Left selected | Right selected | Left parent events | Right parent events |
| --- | --- | --- | --- | --- |
| left | yes | no | 1 | 0 |
| right | yes | yes | 0 | 1 |
| unchanged | yes | yes | 0 | 0 |
| leftClear | no | yes | 1 | 0 |
| rightClear | no | no | 0 | 1 |
| both | yes | yes | 1 | 1 |
| clear | no | no | 1 | 1 |

```sh
python3 -B tools/collections/listview-twin-parent-events.py wayland "$twins" "$native_wayland"
node tools/collections/compare-listview-twin-events.mjs \
  "$chromium_twins_wayland" "$chromium_twins_x11" "$native_wayland" "$native_x11"
```

Both native sessions and both pinned Chromium sessions reported the event
counts shown above. Each native parent event originated from the expected
grid's own provider path. The selected row states matched the writes,
both AT-SPI Selection member counts remained zero, and Copy kept focus.
The two Alpha row handles were distinct throughout. The successful native
run used the completed archived Wayland and XWayland fixture binaries;
the earlier launcher attempt before those binaries existed supplied no
provider observations. Direct AT-SPI Selection mutation is tracked
separately. [Issue #580](https://github.com/recelilious/chrovelleaf/issues/580)

## Collections provider results

The prepared revision was `49e92debeabbc59fa5218b7b193285724ed6e976`,
the corrected four-integer TableCell candidate for #569. Its extracted
bundle verified both consumer graphs on Fedora 44. Four fresh collection
projections covered the prepared and stock apps on Wayland and XWayland.
Each kept the unrelated Copy focused during the eight host operations.
The selected row states followed the model and Inventory emitted no
selection event for those operations.

| Operation | Selected keys afterward | Prepared parent events | Chromium parent events | Stock parent events |
| --- | --- | --- | --- | --- |
| Select two rows | `a,c` | 1 | 1 | 1 |
| Write the same selection | `a,c` | 0 | — | 0 |
| Reorder | `a,c` | 0 | 0 | 1 |
| Scroll to End | `a,c` | 1 | 1 | 1 |
| Scroll back to Home | `a,c` | 1 | 1 | 1 |
| Remove First | `c` | 1 | 1 | 1 |
| Clear | empty | 1 | 1 | 1 |
| Clear again | empty | 0 | — | 0 |

The Chromium table fixture did not issue the two repeated writes. End
retires the selected rows from the provider tree and Home exposes them
again with the same selected keys. Each transition produces one parent
event in Chromium and both native profiles. The prepared and Chromium
Selection queries returned zero members. Stock enumerated the exposed
selected rows, returning two at the top, zero at End and one after
removal. End on one million rows realized six delegates and read the
model 53 times in all four native windows.

The native prepared traces delivered selected and checked state events
before the parent event during selection and clear. The pinned Chromium
traces delivered the parent event first on both transports. On clear
Chromium published the checkbox's unchecked state without a corresponding
row deselection event, while the native prepared provider published both.
The observed event count and source match across these collection phases.
The state-event order and the additional row event on clear remain recorded
differences.

## ActionBar reader results

Six fresh archived prepared runs completed with real Orca 50.3 and a
muted Speech Dispatcher. They included two removed-origin runs and one
live-origin run per protocol. The comparison reused the twelve valid
Chromium and older list-role sessions from #564. All six prepared runs
delivered four parent events and matched Chromium's empty Selection
membership. Every fresh reader sample from reversal through the held
action stayed on Copy until native removal. AT-SPI focus and the original
Copy object also remained in place through the callback. Each held action
delivered one callback and each stale action delivered zero.

With the origin present, provider focus and Orca both returned to Select
one. Without it, both native channels restored the Item 1 row. The muted
queue received `Items`, `table with 16 rows 1 column` and `Item 1` in all
four prepared fallback runs. The earlier prepared grid queued only the
row name. The #569 bundle changes the table interfaces as well as parent
events, so the comparison does not isolate the cause of the added table
context. Chromium restored DOM BODY while
Orca's sampled locus still identified Copy. The older list-role archive
moved Orca to Item 1 at reversal and reported collection and checkbox
speech. The prepared grid's parent notification did not reproduce that
utterance or the departure from Copy. These observations cover the
projected WSLg clients and the muted queue. Audible playback, standalone
Linux desktops and macOS were outside this run.
[Original reader baseline](action-bar-grid-orca.md) · [Archive and replay evidence](../research/listview-parent-selection-events.json)
