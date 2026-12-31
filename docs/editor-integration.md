# Integrate Chrovelleaf into a native editor

Start with the Save button in the [quick start](build.md), then [run the two-file editor](two-files/README.md). Add one folder, two files, a tab strip and an editor buffer. Use `TreeView` for file navigation, `Tabs` for open documents and a text editor for the buffer. Keep the application state in Rust and register the controls through `@chrovelleaf`.

## Keep the active document consistent · D01

Give each document a stable key and use it across the tree, tabs, breadcrumb and buffer. Keep keyboard focus, tree selection and the committed document as separate state. Moving focus in the tree may leave the current file open. A dirty marker or renamed file changes a title while retaining its key.

1. Project the visible hierarchy into `TreeRowData` and give the `TreeView` a name. Use `chrovelleaf::collection::Collection` in Rust to handle keyed navigation and selection. Route `expand-request` to the application, then publish the visible rows and reconcile the controller. Use the current key to resolve each activation so a recycled row or a stale result cannot open the wrong file.
2. Bind the strip's `selected-key` bidirectionally to a window property, for example `selected-key <=> root.tab-key`. Handle `selection-changed` as the user's request to switch documents. Drive panels from `effective-selected-key`. When a key disappears, resolve the fallback in the host and publish its document together with the tab and path. Keep the document key that the editor writes to under host control.
3. Publish the committed key, path and buffer together when an open completes. An asynchronous open can retain the old document while pending. If the header has already moved, restore the committed header until the new document can be installed. Guard completions with a request generation and ignore older completions. A host-initiated switch should update the visible state without simulating a user action or taking focus from the current control.

Use two synthetic documents such as `notes.txt` and `theme.txt`, with a distinctive first line in each. Run this sequence after wiring both the Slint view and the Rust controller. Compare the effective header key, path and document contents after each commit, and count opens separately from focus changes.

| State to capture | Check |
| --- | --- |
| At rest after opening `notes.txt` | Header, path and buffer agree. With the editor focused, a typed marker appears only in `notes.txt`. |
| Keyboard focus moves to `theme.txt` in the tree | Focus is on that row and `notes.txt` stays open. Enter opens `theme.txt` exactly once. If focus remains in the tree, typing goes to tree typeahead. After returning to the editor, the next edit goes to `theme.txt`. |
| The host completes a switch back to `notes.txt` while the editor has focus | Header, path and buffer update together. The next edit goes to `notes.txt`. Late results for `theme.txt` leave that state intact. |

Repeat with a mouse activation, a failed open, a removed tab and a width change that switches the strip to its picker. Use the Rust and Slint sides of the table and tree example together when adapting the event wiring. [Tree presenter](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/examples/tables/ui/main.slint#L143) · [Rust controller](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/examples/tables/src/main.rs#L265) · [Tab selection contract](disclosure-contract.md#slint-composition-and-accessibility)

## Find the relevant contracts · D02

Use the guide for the release installed in your application. From the extracted package, start with the README, quick start and component index. The index links to family contracts and identifies examples that require a matching source checkout. For file browsing, read the tree presenter and Rust adapter alongside the tab contract. For command bars, pair a named `ActionButton` with `TooltipTrigger` and the shared `TooltipTimingScope` when hints should share timing. For surfaces and input preferences, use the provider and preference contracts before styling the host layout. [Component index](components.md) · [Overlay contract](overlays-contract.md) · [Provider contract](content-contract.md) · [Preferences](preferences.md)

When documenting a screen, include the dependency version, what the controls do, a common misuse, companion controls, density, default sizes, keyboard and focus checks, a pinned source link and the state the host owns. Pair a screenshot with the expected input target and outcome so the same task can be followed in plain Markdown. The site generator includes a **Build a screen** section in `llms.txt`. The [two-file lesson](two-files/README.md) includes the application source, a locked dependency template and keyboard checks. Read the 21 family API guides from the [local index](components.md).

## Choose controls by what changes · D03

[Try Control choices](two-files/choices.md) to change the document, view, permission and line numbers independently, then inspect a local request using the keyboard.

| User action | Starting point |
| --- | --- |
| View the same files as a grid or a list | `SegmentedControl` |
| Open a different document or workspace section | `Tabs` and, for retained panel content, `TabPanel` |
| Set one permission level for the next request | Labelled `RadioGroup` with a description of what each choice permits |
| Turn one independent toolbar mode on or off | `ToggleButton` |
| Find and open a file using ranked results | `Autocomplete` with a host projection through `MenuLogic.visible-rows` |

Bind the radio group's `selected-value` to the request draft. Test the complete keyboard path from Tab into the group through choosing a level and sending to a fake request handler. Assert the exact level received by the handler. Keep permission enforcement in the host. For Quick Open, publish ranked rows with stable keys and reject stale query responses. Check that Enter commits the displayed eligible key after a rerank. [Pinned SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx#L165) · [Pinned RadioGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx#L74) · [Pinned ToggleButton](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButton.tsx#L69) · [Host menu integration](menus.md#asynchronous-results)

## Make room for the tab strip · A01 and T01

**A01. Header height is a host layout decision.** In a fine-input configuration, a regular horizontal strip has a 48 logical-pixel preferred height, with the two-pixel selection line at the bottom. Clipping that strip to 46 logical pixels can hide the entire line. Use the control's preferred height in the header layout. If a shorter strip fits the design, use compact density, which has a 32 logical-pixel base height in the fine-input configuration. Check the visible indicator, keyboard focus and picker in the actual host layout at the supported scale factors. [Pinned Tabs sizing](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tabs.tsx#L403) · [Native style contract](disclosure-contract.md#style-and-motion)

**T01. Dynamic titles can outgrow the last measurement.** The pinned Spectrum 2 implementation measures a hidden strip on container resize, collection size changes, orientation changes and initial font readiness. Same-key title changes alone at a fixed width can leave the prior presentation in place. In native downstream checks with three stable keys, a fixed 310 logical-pixel width reproduced this in both directions for regular and compact density, in-place edits and model replacement, at Windows scales of 100%, 125% and 150%. Keep document identity separate from its label. In the development checkout, set [`remeasure-on-content-change: true;`](disclosure-contract.md#titles-that-change-at-a-fixed-width) on `Tabs` to measure new titles. The option is absent from 0.1.0 and the frozen 0.1.1 package. See [verification results](https://github.com/recelilious/chrovelleaf/blob/main/docs/disclosure-verification.md#dynamic-titles-at-fixed-width). Exercise long → short → long, a font change and keyboard focus in both presentations, with the selected key and editable draft retained. [Pinned overflow measurement](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tabs.tsx#L779)

## Coordinate edits and native windows in the host

**A02. Sample one pausable edit clock.** Derive strike-through, opacity, wrapping, row collapse and follow-scroll from the same elapsed time. On pause, freeze every visible phase at the current sample. Resume from that sample and keep Stop reachable when a side panel is hidden. Test pausing during deletion and reflow, jumping to the change, undo, typing outside the locked range, IME composition and reduced motion. Keep cancellation and unrelated edits under the host's authority. [Reduced-motion preferences](preferences.md)

**A03. Mount docked Windows clients before showing them.** When using a native child window for a docked tool, acquire its handle while hidden, attach it to the parent, apply the final client rectangle calculated from the current layout, then show it. Retain the previous page key until the replacement is ready. Check the first visible rectangle and active window during cold open, repeat open, undock and redock, including reduced motion. Chrovelleaf controls can be used in those windows while their creation, parenting and activation remain application responsibilities. [Windows host integration](windows-host.md)

## Measure high-frequency updates · P01

[Try Live updates](two-files/updates.md) to compare the number of fractional values, label changes and milestone messages in the same run. Scroll halfway through 14,600 lines and inspect how many rows the list realizes.

Keep stable collection models and update the changed rows when possible. Budget text layout to the visible range plus overscan, preserve the scroll anchor as content grows and record how much text reaches the layout engine on each edit. Clipping a rectangle still allows its child to lay out a full document. Large editors should measure the cost of shaping and wrapping as well as paint.

In a downstream editor on Windows x64 with Chrovelleaf 0.1.0, Slint 1.19.1, winit 0.30.13, software rendering and 100% scaling, viewport layout reached 60.01–60.03 progress updates per second across four runs. Forcing full-document layout in the same executable gave 55.81 and 56.28 updates per second. The P95 interval rose from 17.91–18.08 ms to 21.36–21.53 ms. These timings count the first redraw of each changed progress value. Substituting a simple rectangle for the top `ProgressBar` produced much smaller changes. For your workload, collect content-update timestamps, draw timing and system load separately. Use a platform presentation measurement for displayed frame cadence or input-to-display claims. Repeat the same document, edit sequence, width, scale and renderer when comparing one change. Report higher scales, native Linux and macOS separately when tested. [Collection virtualization](collections.md#large-collections) · [Measurement endpoints](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/performance.md#measurement-endpoints)

## Evaluate reusable capabilities · C01–C05

The development package includes all five [editor capabilities](https://github.com/recelilious/chrovelleaf/issues/759). They are absent from 0.1.0 and the frozen 0.1.1 candidate. Use one matching development revision for the build and runtime dependencies.

| Observation | What the application can do today | What to check |
| --- | --- | --- |
| **C01** Tree row decorations | Supply `TreeView.decoration-for` by stable key with an optional image, short status and `status-label`. Set `max-indent` to limit visual indentation while retaining the hierarchy. [Tree API](tables-contract.md) | Check one accessible row with aligned disclosure targets through deep paths, narrow panes, RTL, scrolling and independent keyboard focus. A recycled slot must reflect its new key. [Pinned slots](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx#L603) |
| **C02** Pane splitter | Bind [Splitter](splitter.md) to the pane size. Choose the bar orientation and reverse the direction when the pane is on the trailing edge. Keep docking and persistence in the host. | Exercise both axes, pointer release outside the window, capture loss, keyboard changes, reset, cancellation and scale. Keep `Divider` for passive boundaries and use [table resizing](table-column-resize.md) for columns. |
| **C03** Search hit ranges | Enable `ListView.highlight-descriptions` and return styled text from `format-description` for each realized result. | Use [UTF-8 byte ranges](collections.md#highlight-search-results) in the original snippet. Keep accessible text and activation on the row. |
| **C04** Password entry | Set `TextField.password`. The host still owns the clear text, its lifetime and request policy. | Use a synthetic value to check [masked input](text-fields-contract.md#masked-entry), paste, blocked copy and cut, and accessible values. |
| **C05** Passive scroll hints | Set `show-scroll-indicator` on ListView or TreeView, or overlay [ScrollIndicator](scroll-indicator.md) on another viewport. | Include measured heights, loading rows and scrollable insets. Input stays with the underlying content. |

## Route work to the right layer · S01

Chrovelleaf owns reusable control appearance, state, keyboard behavior, focus paths and accessible semantics within the native control contract. The Slint text and platform layers handle shaping, IME, text hit testing and native text ranges. The host owns native menus and window embedding, file access, Git, authorization, range locks and history replay. When reporting a problem, isolate one interaction and record the package, backend, renderer, scale, focus owner and actual destination of the action. Use the pinned source for behavior comparisons and record which platform and assistive-technology paths were exercised. [Ownership contract](contract.md) · [Platform support](build.md#platform-support)
