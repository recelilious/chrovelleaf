# Beta 1 release and verification

**[Download Beta 1](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.1)** · [Release notes](beta-1-release-notes.md) · [Build your first window](https://recelilious.github.io/chrovelleaf/guides/first-window/)

The GitHub Pre-release tag [`v0.1.0-beta.1`](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-beta.1) points to [`161affc7`](https://github.com/recelilious/chrovelleaf/commit/161affc76d4dc2a9f3b2671119165b4a1ba0f245). The four GitHub downloads match the sizes and SHA-256 digests of the frozen files. We also checked the embedded stock crate, the source and tool revisions, the six build and launch records and their page logs. This release is distributed on GitHub only.

## Downstream results

On December 27, 2026, each of six external Rust applications built from the retained archives with Slint 1.19.1 and winit. Each rendered all 20 pages with the software renderer, mounted 136 visual controls, checked the `Collection` data model and exited successfully. The launcher matched each process to its offscreen build by executable SHA-256. The comparison verified the same dependency lock across platforms within each profile and the same page log across all six applications.

| Client | Stock | Extended | Observed on Beta 1 |
| --- | --- | --- | --- |
| Windows 11 x64 · supported | Pass | Pass | Each process owned a visible window and produced a frame report. |
| Fedora 44 under WSLg · Linux Beta | Pass | Pass | Native Wayland clients connected to the projected socket, committed shared-memory buffers and received compositor frame callbacks. |
| Fedora 44 under WSLg XWayland · Linux Beta | Pass | Pass | Native X11 clients connected to the projected socket and owned viewable windows on the XWayland server. |
| macOS · unsupported | Unrun | Unrun | Earlier compile checks only. No Mac runtime was available. |

The [stock check](release-verification.md#run-a-retained-stock-build) and [extended check](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) used separate consumer directories. The Fedora builds used a Windows-mounted volume and temporary build storage. The WSLg sockets were used directly because the Fedora systemd user session did not start. These checks cover imports, rendering, live presentation and shutdown. The page log records component counts. It does not measure pixel parity, input latency or physical refresh rate.

### Frozen inputs

The first attempt at `3bf24baa` failed during independent preparation. The extended kit omitted `fast-bindings.mjs` and its Rust source. The corrected kit includes both files and the packer now loads its own staged modules before producing an archive. We verified the 187-member stock inventory, all 47 extended manifest entries and the embedded stock archive. The source and tooling both point to `161affc7`.

| File | SHA-256 |
| --- | --- |
| `chrovelleaf-0.1.0.crate` | `7e3331af239feda43e05ae36224e44c9dafe97d55f1ea33b1370f8c22718c6c6` |
| `chrovelleaf-extended-0.1.0-v1.tar.gz` | `199bbd0088621057ce5c8da7f13589f078916c8f899b1c886f8d146cb0acb8ef` |
| `source-audit.json` | `434745156ecb479dace7896c9c69e21f401264051ccf7f907cbbf6c138bde8fa` |
| `SHA256SUMS` | `4ad34e2b331567e87f8aa464f7f2e2bf371b5b3340695ebaa1b06cfaf87915b2` |

See the [machine-readable record](../project/schedule.json) for the page log digest. The tag preserves the tested source. Later documentation and scheduling changes live on the main branch.

## What an application must be able to do

| Work | Pass condition on Windows with stock Slint 1.19.1 and winit | Evidence to retain |
| --- | --- | --- |
| [Cancel a menu press](https://github.com/recelilious/chrovelleaf/issues/685) | An application can start a menu window without writing thread-local setup. Losing capture mid-press commits nothing. A normal release commits exactly once. Installation errors reach the host. Existing per-window registrations stay independent. | Exercise the [capture contract](menus-contract.md#windows-capture-and-cancellation) from a separate packaged consumer. Check cleanup and the next valid press. |
| [Protect covered actions](https://github.com/recelilious/chrovelleaf/issues/684) | A host can bind an ActionBar to the background's input eligibility. A modal blocks command and clear actions even during retained exit. Keep selection, layout, timing and other windows independent. Closing the dialog restores eligible commands. | Exercise the guarded and unguarded paths separately, including UI Automation. Record whether covered nodes are still visible to a reader. |
| [Learn from a clean checkout](https://github.com/recelilious/chrovelleaf/issues/683) | A visitor can find a visual tour, create a first window and build a settings panel. Examples specify their release and required features. | Compile the lessons outside the library and check Wiki navigation, downloads and media. Check both lessons with the frozen archive. |

The stock host must explicitly wire the documented integrations. Keep the existing `@chrovelleaf` import, low-level adapters and build-only dependency usable. Test the optional patched workspace separately. Its extra provider isolation cannot establish stock behavior.

## Upgrade from Preview 8

- **Menus on Windows.** Enable `windows-menu-capture` on the runtime dependency. Use [the single-window runner](menus.md#windows-host-capture-integration) in place of `ui.run()` or keep one low-level guard per managed window. An application that only imports the Slint controls does not receive Win32 capture-loss events. [Packaged input results](menus-verification.md#single-window-runner-after-preview-8)
- **Selection commands under a dialog.** Bind the [ActionBar enabled state](actions.md#actionbar-behind-a-modal) to the background or parent layer. Stock Slint can still expose disabled text and controls. For provider-tree isolation use the extended workspace. [Windows provider results](modal-collection-action.md#stock-actionbar-binding)
- **Keyboard input.** Stock hosts can opt into the [NumberField Tab handoff](numberfield-stock-tab.md). Injecting supplementary characters as Windows Unicode packets requires the prepared winit repair. Regular IME composition and clipboard input follow separate paths. [Packet evidence](windows-unicode-packets.md)
- **Tutorials.** The [first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) and [settings panel](https://recelilious.github.io/chrovelleaf/guides/settings-panel/) lessons both compiled with the Beta 1 stock archive in a separate Windows x64 project. This check used Rust 1.96.0, Slint 1.19.1, the existing lesson lockfile and a warm Cargo cache.

Beta 1 uses the existing `0.1.0` source package naming convention. Identify the build by its Git revision and SHA-256, since the archive filename alone also matches earlier previews. The extended configuration retains fractional Divider placement and the Unicode packet repair. Experimental rendering and incremental text profiles remain separate opt-ins.

## Verification procedure

1. Review each fix against the pinned reference and run its affected regression. Retain the [NumberField focus evidence](numberfield-stock-tab.md) and [Windows Unicode packet limits](windows-unicode-packets.md). Keep exceptional cases in the release notes. Do not intercept system-wide input or change IME handling to repair injected packets.
2. Check the archive inventory, feature and license notices, upgrade instructions and platform claims. Keep Windows supported, Linux Beta (WSLg Wayland and XWayland, plus the documented virtual display checks) and macOS unsupported (compile checks only).
3. Freeze a single revision and record the SHA-256 of each deliverable. Run one clean downstream pass against those exact bytes for both profiles on the three available client paths, following the [Preview 8 verification procedure](next-preview.md). Reuse earlier comparisons where their inputs are unchanged. Keep pixel differences, extreme loads and unavailable physical desktops in the [follow-up record](release-acceptance.md).

The [schedule](../project/schedule.json) records the tag, archive digests and acceptance evidence. No package was uploaded to crates.io.
