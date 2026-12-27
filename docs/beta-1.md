# Road to 0.1.0-beta.1

**Development only.** [Preview 8](next-preview.md) is the published starting point. Its checksums, examples and platform results apply to that release. The beta has no frozen archive yet.

## What an application must be able to do

| Work | Pass condition on Windows with stock Slint 1.19.1 and winit | Evidence to retain |
| --- | --- | --- |
| [Cancel a menu press](https://github.com/recelilious/chrovelleaf/issues/685) | An application can start a menu window without writing thread-local setup. Losing capture mid-press commits nothing. A normal release commits exactly once. Installation errors reach the host. Existing per-window registrations stay independent. | Exercise the [capture contract](menus-contract.md#windows-capture-and-cancellation) from a separate packaged consumer. Check cleanup and the next valid press. |
| [Protect covered actions](https://github.com/recelilious/chrovelleaf/issues/684) | A host can bind an ActionBar to the background's input eligibility. A modal blocks command and clear actions even during retained exit. Keep selection, layout, timing and other windows independent. Closing the dialog restores eligible commands. | Exercise the guarded and unguarded paths separately, including UI Automation. Record whether covered nodes are still visible to a reader. |
| [Learn from a clean checkout](https://github.com/recelilious/chrovelleaf/issues/683) | A visitor can find a visual tour, create a first window and build a settings panel. Examples specify their release and required features. | Compile the lessons outside the library and check Wiki navigation, downloads and media. Repeat with the frozen beta when updating the lessons for it. |

The stock host must explicitly wire the documented integrations. Keep the existing `@chrovelleaf` import, low-level adapters and build-only dependency usable. Test the optional patched workspace separately. Its extra provider isolation cannot establish stock behavior.

## Before freezing

1. Review each fix against the pinned reference and run its affected regression. Retain the [NumberField focus evidence](numberfield-stock-tab.md) and [Windows Unicode packet limits](windows-unicode-packets.md). Keep exceptional cases in the release notes. Do not intercept system-wide input or change IME handling to repair injected packets.
2. Check the archive inventory, feature and license notices, upgrade instructions and platform claims. Keep Windows supported, Linux Beta (WSLg Wayland and XWayland, plus the documented virtual display checks) and macOS unsupported (compile checks only).
3. Freeze a single revision and record the SHA-256 of each deliverable. Run one clean downstream pass against those exact bytes for both profiles on the three available client paths, following the [Preview 8 verification procedure](next-preview.md). Reuse earlier comparisons where their inputs are unchanged. Keep pixel differences, extreme loads and unavailable physical desktops in the [follow-up record](release-acceptance.md).

The coordinator records the candidate and evidence in [the schedule](../project/schedule.json). Publication and registry upload are separate decisions.
