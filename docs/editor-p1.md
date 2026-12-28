# Native editor controls and offline example

This development work follows the [editor integration review](editor-integration.md). The retained 0.1.1 archive is pinned to `c9bba545`. Use a development checkout or its own audited package for the APIs below. Keep the existing `@chrovelleaf` import and Slint 1.19.1.

## Tree rows

`TreeView` accepts a pure `decoration-for(string) -> TreeRowDecoration` callback, keyed by the row's stable key. The optional fields are `icon: image`, `status: string` and `status-label: string`. A host can supply a short mark and a spoken equivalent. Expose that information on the existing accessible row once. Do not add a semantic child, tab stop or pointer target. `TreeRowData` stays unchanged. `max-indent` limits only visual indentation in logical pixels, with a negative default preserving current layout. Treat empty and loader rows as undecorated. Keep measurement and lookup local to realized delegates. Cover recycling, expansion hit testing, RTL, deep and narrow layouts, focus independent of selection and unchanged undecorated behavior.

Use the pinned S2 1.8.2 [TreeViewItemContent](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx#L603) slots and existing tree tokens. The status and indentation cap are native extensions.

## Resizing a pane

`Splitter` is a native support component. The [S2 table handle](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L904) provides the fine pointer target of 12 logical pixels and the visual reference. Use the [column range](table-column-resize.md) as a keyboard and accessibility reference. Keep `Divider` passive.

`orientation` describes the bar. A vertical bar (default) resizes the pane horizontally. A horizontal bar resizes it vertically. `reverse` changes the physical direction of increase. Bind `value` bidirectionally as a length, with length inputs `minimum`, `maximum`, `step` (default 10px) and `default-value`. Host writes stay silent. Report user changes through `moved(length)` and final sizes through `committed(length)`. Start a primary drag at the current size. Track pointer displacement in window coordinates even when the bar moves. Release outside commits. Escape, interrupted capture and disabling restore the start without committing. Axis arrows step, Home and End reach bounds, and Enter or a double click restores the bounded default. Keep keyboard focus visible. Expose the adjustment axis, bounds, increment, decrement and current value as an accessible range with `accessible-name` and optional `value-text`. Docking, persistence and pane layout remain with the host.

## Two-file lesson

The Rust controller owns the committed document. File keys survive title changes. Tree focus can move independently. A tab activation or a host switch updates the path, selection and draft together. Exercise a keyboard-only switch, an independently focused tree row, background activation, and a permission request sent to an in-memory handler. Capture only synthetic content. Include the sources and locked setup with the package, verify them after unpacking and keep the 21 family API guides readable offline.
