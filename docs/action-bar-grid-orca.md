# Collection ActionBar and the prepared ListView grid

## Comparison contract

Use the archived external `examples/actions` consumer with its unchanged
collection host. Compare the prepared ListView grid from PR #557 with the
previous prepared list-role archive and the pinned Spectrum 2 ActionBar
in Chromium 141. Issue #553 owns the grid's public structure and native
adapter. Issue #220 tracks the lifecycle and reader observation.
[Collections PR](https://github.com/recelilious/chrovelleaf/pull/557) · [AT-SPI table query follow-up](https://github.com/recelilious/chrovelleaf/issues/560) · [Pinned Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx) · [Previous Orca comparison](action-bar-orca.md)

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
binds each reported reader locus to the original `orca-focus.jsonl`
sample. It compares selection membership and parent selection signals
separately with pinned Chromium. Missing, differing or ambiguous evidence
returns a failure while preserving the observations. Speech is assigned
to the phase of the source AT-SPI event with a separate time of acceptance
by Speech Dispatcher.

## Provider selection

The prepared grid exposes `Selection` on the AT-SPI table. A selected
Item 1 row and its checked checkbox are present in the provider tree. The
grid's selection query is empty, and its parent does not send
`object:selection-changed` through the tested selection changes. The
observer still receives the row's selected-state changes and the
checkbox's checked-state changes. On the previous native list, the parent
sends selection-changed and its selection query includes Item 1. The
pinned Chromium grid advertises the Selection interface and also returned
zero members through the measured selected states. It sent parent
selection-changed signals for the same selection transitions. Empty
membership matches this reference. The missing parent signal is the
observed grid discrepancy.

In the pinned AccessKit adapter, `n_selected_children` and `selected_child`
use the consumer's `items` iterator. That iterator uses `is_item_like`,
which includes a list-box option and excludes a table row. The AT-SPI
adapter's parent selection notification uses the same item-like
predicate. The reader trace therefore measures a change in available
provider selection evidence as well as the role change. The table-query
and selection-surface discussion belongs with
[issue #560](https://github.com/recelilious/chrovelleaf/issues/560).

An independent Windows UI Automation replay queried SelectionPattern
and the rows' SelectionItemPattern through four host selection states.
Chromium and the prepared DataGrid both returned empty container
membership with the correct row state and selection container. The
stock List returned the selected members. All retained Copy focus.
[Windows provider cross-check](https://github.com/recelilious/chrovelleaf/pull/564#issuecomment-7729915990)

## Reader and restoration results

Two removed-origin runs and one live-origin control for each profile on
each WSLg protocol used real Orca 50.3 and the same collection-hosted
ActionBar sequence, for 18 complete captures. All retained
the original Copy provider object and actual focus until final removal.
The held action invoked Copy once after the second clip. The stale request
delivered no further callback. Chromium AT-SPI returned success for the
stale action request. Both native profiles returned `The application no
longer exists` even though their fixture window was still active.

| Profile | Orca at first clip | Orca after reversal and after the held callback | Provider at removed-origin restoration | Orca at removed-origin restoration |
| --- | --- | --- | --- | --- |
| Previous native list | Copy | Item 1 | Items list box | Items list box |
| Prepared native grid | Copy | Copy | Item 1 table row | Item 1 table row |
| Pinned Chromium grid | Copy | Copy | DOM focused BODY | Original Copy still in Orca's locus |

With Select one present, all six controls restored provider focus and
Orca's locus to that button. The initial XWayland grid control delivered
the callback during active exit, but automatic removal beat the fresh
post-callback provider inspection. That capture is preserved separately
and the guarded repeat supplied the complete sample. The 18 complete
captures produced no conflicting reader loci for the same phase.

The earlier native list's parent selection event on reversal produced
muted `Items`, `List with 6 items`, `Item 1`, and the selection checkbox's
name and state. The prepared grid and pinned Chromium did not produce
those linked reversal utterances in the removed-origin trials. At final
native fallback the grid's row focus produced `Item 1`, while list focus
produced `Items` and `List with 6 items`. These are accepted Speech
Dispatcher queue entries from real Orca. Physical speakers and hardware
Linux sessions were outside the replay.

On these hosts, the prepared grid keeps the reader on Copy through the
tested reselection even though the previous list moved the reader. The
grid's role and its parent notification surface both changed. This
comparison does not establish that the role change alone accounts for
the difference in Orca's behavior.

The comparator exits with status 1 on the complete matrix because of
the parent selection signal difference. Removing only the post-callback
locus rows or editing the reversal locus in the summary also fails, with
separate diagnostics that identify the missing or contradictory evidence.
[Archive digests and per-capture receipts](../research/action-bar-grid-orca.json)

The subsequent #569 archive supplies the parent selection event. The
independent replay records its event ordering, the updated reader speech,
and the retained differences in removed-origin restoration.
[ListView parent selection replay](listview-parent-selection-events.md)
