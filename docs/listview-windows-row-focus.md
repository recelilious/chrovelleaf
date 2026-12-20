# Windows UI Automation row focus in ListView

The pinned Spectrum 2 ListView uses React Aria GridList. On Windows 11 at scale 1, Chromium 141.0.7390.37 and Spectrum 2 1.8.2 expose the enabled rows as focusable DataItems in none, single and multiple selection modes. UI Automation SetFocus gives the requested row native focus, including when it is outside the selection. The row remains the keyboard starting point and disabled rows are skipped. The prepared Chrovelleaf at `d75442c7` rejected the same six enabled-row requests. Both providers rejected the three disabled-row requests and retained Copy focus. [Pinned Spectrum 2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L845) · [Pinned React Aria row semantics](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/gridlist/useGridListItem.ts) · [Windows SetFocus contract](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationcore/nf-uiautomationcore-irawelementproviderfragment-setfocus)

Prepared Windows ListView resolves the current realized row through its existing keyed provider identity. A host that handles direct row focus sets `handles-native-row-focus: true` and receives the existing `enter-view` intent with the current index and nonempty row key. A Rust host can call `Collection::focus_row(model, index, key)`, publish the focused index and return whether it handled the request. The method changes focus, cancels pending activation and preserves selection. ListView enters its ordinary keyboard focus scope only after the host accepts and publishes the requested live row. A rejection or acknowledgment without the requested index leaves actual focus where it was.

Unkeyed `enter-view` retains the existing entry behavior. A ListView without the opt-in still exposes the requested live row as the native focus target. Its ordinary focus scope keeps the existing Tab position and suspends host row actions and navigation while direct-only focus is active. This keeps older handlers that interpret every `enter-view` as ordinary entry from selecting or activating a different row. Tab leaves the view, and ordinary keyboard or pointer entry still uses the host's existing path. Leaving the direct row, or removing, disabling or retiring it, clears the local target. Reordered rows are resolved at their current indices for each new request.

The implementation uses the existing pinned Windows provider and named imports. Stock Slint, unrelated List and TableView controls, the prepared grid root and its interactive descendants have their existing focus paths. Linux Selection requests are covered separately in [PR #582](https://github.com/recelilious/chrovelleaf/pull/582).

## Windows verification

Prepare the archived collections consumers and compile the native probe as described in the [grid accessibility comparison](collections.md#grid-accessibility-comparison). Build stock with the prepared example lockfile. In the extended project, start with the lockfile copied by `prepare.mjs` and resolve the path overrides in place. Pass the extended consumer's `Cargo.toml` as `$extendedManifest`.

```powershell
cargo tree --offline --manifest-path $extendedManifest -i accesskit_windows
cargo tree --offline --locked --manifest-path $extendedManifest -i accesskit_consumer
cargo build --offline --locked --manifest-path $extendedManifest
```

Check that the two trees resolve to the prepared vendor paths for `accesskit_windows 0.35.2` and `accesskit_consumer 0.39.2`. Generating a new lockfile from scratch selected registry versions 0.35.3 and 0.39.3 on the test host. That build exposed the row roles and lacked the patched Windows Grid pattern.

Run the standard probe against each consumer. For the direct row-focus checks, run the following from the checkout with the paths to the extended consumer and probe.

```powershell
& ./tools/with-desktop.ps1 -Program (Get-Command pwsh).Source -RequireQuotaGate -ArgumentList @(
    '-NoProfile', '-File', 'tools/collections/listview-grid-uia.ps1',
    '-Client', $extendedConsumer, '-Mode', 'extended', '-Probe', $uiaProbe, '-RowFocus'
)
```

Pass `-RowFocusCompatibility` in place of `-RowFocus` to exercise only the managed Highlight, legacy, refusal and unmanaged focus cases.

On Windows 11 build 26200.8655 with Slint 1.19.1, winit/software and scale 1, the archived consumer gave the exact enabled row both native focus and a focus-changed event for all six requests. Up and Down continued from the requested row and skipped disabled Bravo on both the archived consumer and Chromium. The native selection, action log and selection-change count were preserved. Disabled Bravo rejected the request with Copy still focused in all three modes. An independent named-import consumer matched the pinned Chromium comparison for focusability, exact provider identity and disabled rejection across all nine calls.

The default Windows UI Automation client can request focus on a focusable row before calling a control pattern. In the prepared client, the default managed `AddToSelection` call sent a row focus request followed by a single selection change. The standard regression uses a separate native client with `AutoSetFocus` disabled for the SelectionItem calls so it can verify that the provider keeps Copy focused when it receives selection requests alone. [Windows UI Automation AutoSetFocus](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomation2-put_autosetfocus)

A held row remained focusable at its new position after reorder. Requests to removed and retired viewport providers left Copy focused. The direct focus probe also covers empty Highlight selection, ordinary legacy entry, host rejection, missing publication and removal and reinsertion of the unmanaged focused row. Its software snapshot checks the row outline and the separate grid outline. The ordinary list item retained its focus exposure, and TableView continued to expose focusable cells with a non-focusable row parent. Linux, macOS and screen-reader speech were outside this Windows provider check.
