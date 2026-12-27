# Beta 2 integration contract

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/712) · [Public Beta 1](beta-1.md)

The development target is `0.1.0-beta.2` with stock Slint 1.19.1, winit and Windows 11 x64. Keep the build-only import and all existing low-level host APIs. Changes are additive. The public website and downloads remain on Beta 1 until a separate publication decision.

## Required before the integration pass

1. **Package identity** (#713). Carry the same unique version through Cargo, the stock archive, the embedded crate and the extended bundle. A first-time user following the packaged README and installation instructions must build against the unpacked library without fetching a previous preview. Check the actual archive and reject negative cases. Avoid a circular dependency on the archive's own digest.
2. **Stock modal actions** (#714). Use the [overlay contract](overlays-contract.md), [provider observations](modal-provider-isolation.md) and [ActionBar behavior](modal-collection-action.md). A recommended reusable binding must guard background controls and a covered outer modal, reject retained actions and keyboard activation, and leave a sibling window independent. Restore eligible focus on dismissal, including when a dialog reopens during exit. Stock accessibility tree visibility and actionable commands are separate criteria.
3. **Windows host** (#715). Offer an opt-in `windows-host` runtime feature that coordinates the existing [capture guard](menus.md#windows-host-capture-integration), [NumberField handoff](numberfield-stock-tab.md) and [system preferences](preferences.md) on the UI thread. Preserve consumed keys, focus generation, per-window ownership, capture installation errors and normal release. No background polling, unconditional redraws or per-control global listeners. Existing applications can continue managing their event loop.

## Integration pass

Use an external Windows application with the recommended wiring (#716). Check ordinary and interrupted commands, modal keyboard and accessibility requests, restoration, disabled-editor traversal in both directions and preference delivery. Compare with existing Beta 1 evidence at the same endpoints. Only retest paths changed by this work. Record remaining limitations and the compatibility boundary. Keep physical Linux, macOS, pixel-level parity and extreme load measurements separate.

## Compatibility boundary

Keep `@chrovelleaf`, `library_paths()`, the original feature names, the default feature set and existing host entry points compatible throughout this beta series. Add functionality through opt-in features and properties. A change to an existing type, default, event order or required host binding needs a migration note and a focused downstream regression before acceptance. The Rust host targets Slint 1.19.1. Recheck adapters that depend on Slint internals before changing that pin. The extended workspace must use its own matching manifest and patches.

Run `node tools/check-release-api.mjs PATH_TO_UNPACKED_CRATE` from a full checkout to compare the previous public release with packaged Slint files. The check covers exported names and the simple field, property and callback signatures indexed by the documentation site, including inherited properties. Complex bindings, public functions, Rust types and behavioral compatibility still need separate review. The check retained all 320 Beta 1 exports and 3,951 indexed signatures on the 137 control and model entries. A temporary change from a string to a boolean on Dialog's heading failed at the inherited AlertDialog property.

## Targeted results

The local development package at [a1857f0f](https://github.com/recelilious/chrovelleaf/commit/a1857f0f7bca9c89d1eb0628f755eb9921ef68bb) contained 189 stock files. The extended source bundle had 48 manifest entries, the identical stock crate, prepared Divider placement and the Windows Unicode packet fix. The bundle loaded its staged modules and its extracted verifier matched the embedded archive, source revision and crate version. The final development repack at [a0713ae4](https://github.com/recelilious/chrovelleaf/commit/a0713ae4f222b24e9eed9a5111a37960b37b894d) passed the archive audit, API comparison, embedded digest check and offline preparation. All 189 file paths matched. Only three guides and Cargo revision metadata changed, so the earlier runtime checks still apply. This is development evidence. No public tag, frozen release candidate or registry upload is implied.

| Path | What passed |
| --- | --- |
| Package | Audited the real archive and rejected the old filename, changed lock version, broken guide links and altered generated files. The audit checks both build and runtime paths against the manifest. The extracted extended kit prepared the versioned source directory offline with 12 checksum-matched inputs. |
| [Stock modal guard](modal-provider-isolation.md) | A separate local Windows fixture at 12× slower animation rejected covered UI Automation actions through fresh and retained handles. At the same checkpoint, the unguarded fixture recorded one background and one outer command. With the recommended bindings both counts were zero. The sibling accepted two commands in each run. Closing, reopening during exit and fallback from a disabled opener passed. |
| [Print preview](../examples/windows-host) | Both dependencies pointed to the unpacked crate in an independent Cargo project. Real F6 and Tab moved from disabled Copies to Review. Shift+Tab reached Status. Cancel returned to Review, the dialog consumed navigation without changing the lock, and Queue reopened after Escape and executed Clear queue. The first attempt exposed missing menu model registration. The corrected example registers the model and checks the actual result. |
| Menu capture | The combined host passed all 12 Win32 input paths once, including capture loss followed by return, transfer to a peer, normal leaf and ancestor activation, and cleanup. The same process owned both windows. The original repeated browser comparison remains a separate check. |
| Idle and event handling | The host unit checks excluded redraw and close events from numeric observation, preserved focus and IME events, coalesced preference updates and suppressed duplicate snapshots. The existing standalone capture-only link test passed. The combined host has no periodic settings timer. |

The desktop runs used Windows 11 x64 build 26200, Slint 1.19.1 and winit/software. No Windows preferences were changed. Run the keyboard probe with the desktop lock and a locally built print preview executable. The menu driver acquires the same lock internally. Use a new output directory.

```powershell
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-windows-host.ps1', '-Executable', $exe
)
& ./tools/check-menu-windows-capture.ps1 -WindowsHost -Archive $archive -OutputDirectory $run -Repeats 1
node tools/compare-menu-windows-capture.mjs --windows-host $run
```

## Remaining limits

The Windows stock path still has a narrow [Tab-order difference](numberfield-stock-tab.md#windows-results) when an application accepts focus on a different custom control and explicitly clears it immediately. Ordinary editor disablement and this explicit host action are separate cases. Keep the [injected Unicode and native drop adapters](windows-host.md#when-to-add-another-adapter) for applications that require them. Full provider-tree isolation remains an extended-only capability. The checks above do not establish physical frame times, other renderers, Linux or macOS runtime behavior, or a full platform acceptance pass.
