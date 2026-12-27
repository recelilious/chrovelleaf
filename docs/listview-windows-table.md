# ListView Table and TableItem on Windows

Issue [#568](https://github.com/recelilious/chrovelleaf/issues/568) uses the one-column grid specified by the [ListView contract](collections.md#grid-accessibility-contract). The pinned Spectrum 2 1.8.2 ListView renders an ARIA grid with a single data cell per row and no header cells. In the baseline Windows UI Automation run, Chromium 141.0.7390.37 exposed Table alongside Grid and TableItem alongside GridItem with renderer accessibility enabled. Chromium reported RowMajor and both container header queries were empty. The prepared native client from [PR #557](https://github.com/recelilious/chrovelleaf/pull/557) exposed Grid and GridItem. Its Table and TableItem availability queries returned false. [Pinned ListView source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L845) · [Windows Table provider](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationcore/nn-uiautomationcore-itableprovider) · [Windows TableItem provider](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationcore/nn-uiautomationcore-itableitemprovider)

In the prepared Windows adapter, the headerless ListView grid supplies Table with RowMajor traversal. Its realized data cells supply TableItem. Both container header queries and both cell header queries return empty arrays. Existing Grid and GridItem supply zero-based coordinates, logical dimensions and containing-grid identity. Reordering updates coordinates while surviving items keep their provider identities. Removed items are absent from new lookups. Table and TableItem queries create no delegates and use no list model traversal.

The ordinary list and stock ListView retain their list roles. Prepared TableView additionally supplies [realized headers](table-cell-accessibility.md#windows-header-relationships) through the same Grid providers. The Windows-only adapter change uses the existing pinned AccessKit Windows source and its notices. ListView input, selection and keyed providers continue to use the existing models. AT-SPI table queries and Windows selection membership are tracked separately in [#560](https://github.com/recelilious/chrovelleaf/issues/560) and [#567](https://github.com/recelilious/chrovelleaf/issues/567).

## Reproduce

Use the [archive and downstream build commands](collections.md#grid-accessibility-comparison) with a fresh output directory. Prepare stock and extended collections consumers and a separate extended tables consumer. Install the pinned browser and reference dependencies under `reference` using its lock. Run each probe through `tools/with-desktop.ps1`, passing a new output directory to each invocation.

| Probe mode | Client |
| --- | --- |
| `browser` | Omit `-Client`. The probe launches the pinned Chromium fixture. Use `-ReferenceRoot` to point to an existing reference dependency checkout. |
| `stock` | The stock collections executable. |
| `extended` | The extended collections executable. |
| `tableview` | The extended tables executable. |

```powershell
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/table-accessibility/listview-table-uia.ps1',
    '-Mode', 'extended', '-Client', "$out/collections-extended/client.exe",
    '-Output', "$out/extended-table-pattern"
)
```

## Windows observations

On Windows 11 25H2 build 26200.8655, the pinned browser and the prepared archive reported identical UIA coordinates and empty header arrays before and after reorder, insertion and removal. The prepared ListView kept the row and cell runtime IDs for surviving items and exposed no TableItem on the row itself. The standalone consumers used winit software rendering at scale 1 and the 187-member archive at `39aa92873b8e16e87c5227495fb7d48d90c8b7b8`, SHA-256 `5a088845908ad29e5df9e4712736b4a99c1d0c36a836b3f4a45bfbbde15be2b5`.

The million-row prepared ListView reported its logical dimensions and supplied TableItem at row 999,999. The off-viewport lookup did not realize another row. The full End and query sequence measured six realized delegates and 53 model reads. Stock ListView and the ordinary list exposed no Table pattern. Prepared TableView exposed Grid and GridItem for Inventory and its Quantity cell. Both collections binaries also passed the existing keyboard, focus, selection and action regression. The prepared sources retained the AccessKit license notices and the existing Windows pin. AT-SPI, physical Linux, and macOS were outside this Windows comparison.

The review rerun reproduced the Windows results after merging main at `b5d8ff4c`. The three native clients came from the 187-member archive at `a97a6075da0e1a27b9d6fbae326a88b24c784a99`, SHA-256 `ce50daf818f9550e1858604043f72e3ff4797fe89bb1c584bc40b3fae8909ad7`. The receipt observer shares write access and waits for a newline. An overlapping writer reproduced the previous sharing violation and successfully overwrote the receipt while the revised reader held it open.
