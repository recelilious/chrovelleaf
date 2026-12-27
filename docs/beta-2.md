# Beta 2 release and verification

**[Download Beta 2](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.2)** · [Release notes](beta-2-release-notes.md) · [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Previous release](beta-1.md)

`0.1.0-beta.2` keeps the build-only import and existing low-level host APIs. The new Windows host and modal action guards are opt-in. The GitHub pre-release provides the stock and extended sources. There is no crates.io upload.

## Frozen candidate

The public tag [`v0.1.0-beta.2`](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-beta.2) points to the tested commit [`8d7736d0`](https://github.com/recelilious/chrovelleaf/commit/8d7736d01afac08d92515330426a41ffcf0f0eb7). We downloaded the four files anonymously and verified their SHA-256 digests against the read-only originals. The extended bundle contained the same crate and source audit as the standalone downloads. [Candidate verification](https://github.com/recelilious/chrovelleaf/issues/718) · [Publication](https://github.com/recelilious/chrovelleaf/issues/720)

On December 27, 2026, six independent Cargo applications built offline in new directories outside the checkout. Each build used its own target, the extracted library as both build and runtime dependency, Slint 1.19.1 and winit with the software renderer. The extended applications used the bundle’s prepared sources with Divider placement and the Windows Unicode packet patch. Both hosts prepared that workspace from the same 12 checksum-verified inputs.

| Target | Stock | Extended | Live evidence |
| --- | --- | --- | --- |
| Windows 11 x64 · supported | Pass | Pass | The process owned a visible window and reported software frames. |
| Fedora 44 · WSLg Wayland · Linux Beta | Pass | Pass | The client connected to the projected Wayland socket, committed a shared-memory buffer and received a compositor frame callback. |
| Fedora 44 · WSLg XWayland · Linux Beta | Pass | Pass | The X11 connection reached XWayland. A viewable window reported the client’s PID. |
| macOS · unsupported | Unrun | Unrun | No Mac desktop was available. |

Each application imported all 137 names. It rendered 20 ordered pages with 136 visual instances, verified the `Collection` model and exited successfully. The live probe matched each executable to its offscreen build by SHA-256. The [cross-client comparison](release-verification.md#compare-saved-runs-across-clients) checked the saved observations, six distinct executables, matching dependency locks within each profile and one identical page log across all six runs. Its digest also matches Beta 1. This log checks page order and instance counts. It does not compare pixels or frame times.

The Linux runs used separate WSLg clients on a Windows-mounted volume with temporary build storage. Fedora’s systemd user session did not start, so the probes used the projected WSLg sockets directly. Physical Linux desktops were outside this pass.

### Frozen files

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `chrovelleaf-0.1.0-beta.2.crate` | 1,046,459 | `a14210d9e1563651717e2c4885d5c915aa5e2b33e14265ff857e337bb813ade7` |
| `chrovelleaf-extended-0.1.0-beta.2-v1.tar.gz` | 1,182,213 | `298b4ad1e37c3bc5b4e8ee5773989c50288ec61bcc354db1d8f0ee60742c7e9a` |
| `source-audit.json` | 86,328 | `80be6c3e4232fce937bdb225cf2b347b5b7a7c22d12716b9495d4aaa003106be` |
| `SHA256SUMS` | 291 | `25af40a6b79511dc53f2b938d9834445cc7af990965ac854a37f88383388c031` |

The stock audit covers 189 files. The extended manifest covers 48 entries. Both source and tooling identify the frozen commit. The embedded crate and audit match the standalone files. The [schedule](../project/schedule.json) retains the lockfile, bundle manifest and page log digests.

Before freezing, we corrected stale archive names in five packaged fixture guides and added a check for old names in commands. Against the integration archive at `a1857f0f`, only seven guides and Cargo revision metadata changed. We reused the Windows behavior and compatibility results below. To reproduce the candidate checks, use the [stock consumer](release-verification.md#run-a-retained-stock-build) and [extended consumer](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) from the tested revision.

## Published documentation

For this historical version, use the archived [Beta 2 first window](https://github.com/recelilious/chrovelleaf/blob/cb17fbd760ab9c9f372ecb6ac20a62eb22c9e16d/docs/wiki/First-Window.md) and [settings panel](https://github.com/recelilious/chrovelleaf/blob/cb17fbd760ab9c9f372ecb6ac20a62eb22c9e16d/docs/wiki/Settings-Panel.md) guides. Both compiled in a new Windows Cargo project against the public download. The tag and frozen archives preserve the pre-publication README. Follow the [release notes](beta-2-release-notes.md) for the download links and upgrade instructions.

The [Pages build](https://github.com/recelilious/chrovelleaf/commit/91ce53a5f67fb3a51c574e1bec9595fcae8fd1de) uses the frozen source for declarations and the [published guide sources](https://github.com/recelilious/chrovelleaf/commit/cb17fbd760ab9c9f372ecb6ac20a62eb22c9e16d) for setup. Local Chromium checks covered 144 pages, 8,820 references and all 137 Adobe React Spectrum examples. We matched 24 deployed files against the build and verified the public home, first window, Dialog, agent and platform pages in headless Chrome 159 at 1512 pixels wide and Edge 159 at 390 pixels. These browser checks cover the site. The native acceptance results above come from the six Rust applications.

## Integration requirements

1. **Package identity** (#713). Carry the same unique version through Cargo, the stock archive, the embedded crate and the extended bundle. A first-time user following the packaged README and installation instructions must build against the unpacked library without fetching a previous preview. Check the actual archive and reject negative cases. Avoid a circular dependency on the archive's own digest.
2. **Stock modal actions** (#714). Use the [overlay contract](overlays-contract.md), [provider observations](modal-provider-isolation.md) and [ActionBar behavior](modal-collection-action.md). A recommended reusable binding must guard background controls and a covered outer modal, reject retained actions and keyboard activation, and leave a sibling window independent. Restore eligible focus on dismissal, including when a dialog reopens during exit. Stock accessibility tree visibility and actionable commands are separate criteria.
3. **Windows host** (#715). Offer an opt-in `windows-host` runtime feature that coordinates the existing [capture guard](menus.md#windows-host-capture-integration), [NumberField handoff](numberfield-stock-tab.md) and [system preferences](preferences.md) on the UI thread. Preserve consumed keys, focus generation, per-window ownership, capture installation errors and normal release. No background polling, unconditional redraws or per-control global listeners. Existing applications can continue managing their event loop.

## Integration pass

Use an external Windows application with the recommended wiring (#716). Check ordinary and interrupted commands, modal keyboard and accessibility requests, restoration, disabled-editor traversal in both directions and preference delivery. Compare with existing Beta 1 evidence at the same endpoints. Only retest paths changed by this work. Record remaining limitations and the compatibility boundary. Keep physical Linux, macOS, pixel-level parity and extreme load measurements separate.

## Compatibility boundary

Keep `@chrovelleaf`, `library_paths()`, the original feature names, the default feature set and existing host entry points compatible throughout this beta series. Add functionality through opt-in features and properties. A change to an existing type, default, event order or required host binding needs a migration note and a focused downstream regression before acceptance. The Rust host targets Slint 1.19.1. Recheck adapters that depend on Slint internals before changing that pin. The extended workspace must use its own matching manifest and patches.

Run `node tools/check-release-api.mjs PATH_TO_UNPACKED_CRATE --baseline 161affc76d4dc2a9f3b2671119165b4a1ba0f245` from a full checkout to compare packaged Slint files with Beta 1. The original Beta 2 check retained all 320 Beta 1 exports and 3,951 indexed signatures on the 137 control and model entries. A temporary change from a string to a boolean on Dialog's heading failed at the inherited AlertDialog property. See the [API stability policy](rc1-api.md) for the current check's scope.

## Targeted results

The local development package at [a1857f0f](https://github.com/recelilious/chrovelleaf/commit/a1857f0f7bca9c89d1eb0628f755eb9921ef68bb) contained 189 stock files. The extended source bundle had 48 manifest entries, the identical stock crate, prepared Divider placement and the Windows Unicode packet fix. The bundle loaded its staged modules and its extracted verifier matched the embedded archive, source revision and crate version. The development repack at [a0713ae4](https://github.com/recelilious/chrovelleaf/commit/a0713ae4f222b24e9eed9a5111a37960b37b894d) passed the archive audit, API comparison, embedded digest check and offline preparation. All 189 file paths matched. Only three guides and Cargo revision metadata changed, so the earlier runtime checks still apply. The frozen archives are listed above.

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

The Windows stock path still has a narrow [Tab-order difference](numberfield-stock-tab.md#windows-results-before-the-explicit-handoff) when an application accepts focus on a different custom control and explicitly clears it immediately. Ordinary editor disablement and this explicit host action are separate cases. Keep the [injected Unicode and native drop adapters](windows-host.md#when-to-add-another-adapter) for applications that require them. Full provider-tree isolation remains an extended-only capability. This pass covered software rendering and the named desktop clients. It did not measure physical frame times or exercise other renderers, a physical Linux desktop or macOS.
