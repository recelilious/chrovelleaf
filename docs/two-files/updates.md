# Keep a long preview responsive

An indexing bar can move several times before its label changes from 7% to 8%. A person listening to a screen reader may only need a few milestones. Give each update its own rule.

[Prepare Fieldnotes](README.md#run-it) from the 0.1.2 development sources. From `target/two-files`, start the eight-second simulation.

```sh
cargo run --locked --features editor-lab --bin editor-lab -- updates
```

Scroll through the 14,600 synthetic lines while the bar advances. **Pause** freezes the elapsed time and stops the sampling timer. Browse the list, then **Resume**. **Restart** resets the operation to zero. The counters accumulate for the lifetime of the window and refresh when the status changes.

![At 50% the window shows 250 fractional writes, 50 label changes and two status messages. Seven row slots cover the preview near line 7300.](updates.png)

## Decide when to publish

The [Rust host](src/updates.rs) samples elapsed time. The [Slint window](ui/updates.slint) presents three independent properties. Follow `Indexing::publish_progress` and `Indexing::set_status`.

| Output | Update rule | Writes in one fixed replay |
| --- | --- | ---: |
| `ProgressBar.value` | Publish each changed fractional percentage. | 500 |
| Percentage label and `value-text` | Compute the whole percent first. Allocate a string only when that integer changes. | 100 |
| Polite status | Announce start, halfway and completion. A user pause, resume or restart also gets a message. | 3 |

The label starts at `0%`. At 16, 32, 48 and 64 ms the bar advances while the label stays put. At 80 ms the label becomes `1%`. Formatting at every sample would build 500 labels. This replay avoids 400 of those formatting calls. The progress bar keeps its numeric range and accessible name. Assistive technology decides when to speak or combine messages.

The [indicator contract](../indicators-contract.md) defaults to 0–100, size M and a 6-pixel track at fine density. An external percentage appears above the track. A single polite text node presents milestone messages. The 16 ms sample interval belongs to the simulation. Real jobs can publish the latest value on a UI timer and send completion immediately. Use an indeterminate bar if the total is unknown.

## Give the preview a budget

1. Install one `DocumentLines` model at startup. It can answer `row_count` without building all the strings. Each lookup produces a stable key and text for the requested row.
2. Give [ListView](../collections.md#large-collections) a bounded height. It realizes the viewport and a small scroll buffer. The native capture shows 7 slots and the run made 14 row reads through capture, including the initial location and the jump to the middle.
3. Keep progress out of the rows. Replacing the model on every sample would also invalidate data unrelated to indexing. With mutable content, notify only affected rows and keep keys stable.

Clipping an already shaped document can still leave the cost of laying out every line. A line preview like this one suits read-only results. A text editor also needs caret, selection, shaping, hit testing and IME support. Preserve those responsibilities when adapting the approach.

## Reproduce the counts

Use a fresh output directory name. The verification clock advances by exactly 16 ms for 500 steps. It captures the midpoint, checks the list budget, completes the operation and checks restart, pause and resume. The interactive timer may deliver a different sample count under load.

```sh
cargo run --locked --offline --features editor-lab --bin editor-lab -- updates --verify updates-check
```

The included capture uses Windows x64, Slint 1.19.1, winit software rendering and 880×600 at 1×. The check counts host property writes. It does not measure frame rate, displayed latency or the number of spoken announcements.

## Measure an application

For a comparison, hold the document, inputs, scale, renderer and window size fixed. Record when content changes, when redraws complete and how busy the host is. Use presentation data for claims about displayed frames.

In an [earlier downstream comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/editor-p1-verification.md) at 150% scale, publishing a status label only when its displayed integer changed reduced extra redraw callbacks from 543 to 178, and from 865 to 209 during long follow mode. These observations concern the application's binding. [Viewport layout results](../editor-integration.md) cover a separate comparison.

Adobe React Spectrum 2 v1.8.2 references for [ProgressBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ProgressBar.tsx#L129), [ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L248) and [Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) open online.

[Back to Fieldnotes](README.md) · [Try control choices](choices.md)
