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
