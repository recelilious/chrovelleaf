# RC1 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/722) · [Published Beta 2](beta-2.md)

The candidate version is `0.1.0-rc.1`. The supported configuration is Windows x64 with Slint 1.19.1 and winit. Linux remains Beta and macOS remains unsupported. The published tag, download bytes and public tutorials stay on Beta 2 until a separate release decision.

## Frozen candidate

**Ready for a GitHub pre-release.** The four read-only files below were built from [`85367d70`](https://github.com/recelilious/chrovelleaf/commit/85367d700b3e9ea3094392738245a1bcdb1060a7) and passed [downstream acceptance](https://github.com/recelilious/chrovelleaf/issues/730) on December 27, 2026. A future tag should point to that exact commit. Use these bytes without rebuilding them. The verification notes and schedule updates came later.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `SHA256SUMS` | 287 | `e6bcfa29d4ce7df4dfc1e11576070490558fe433d2f96170e2d5e9abed8493bd` |
| `chrovelleaf-0.1.0-rc.1.crate` | 1,047,291 | `ead28a79f4d679439ea24e2638b143f3147716a071cb6d7f2ccc09b6bfad4354` |
| `chrovelleaf-extended-0.1.0-rc.1-v1.tar.gz` | 1,184,996 | `8d098885ec4cafc1668a9457fc25ae400c0f8207dc798bd67d6c085c79bbcccd` |
| `source-audit.json` | 86,326 | `95627e50c8efe271fef5c4200045b6e5a4c960f71ee033a2adf1e2f9b8eed3b0` |

Both hosts used the same crate and source audit, including the copies inside the extended bundle. The bundle manifest covered 49 files. The extracted workspace used 12 pinned inputs, fractional Divider placement and the Windows Unicode packet patch. Compared with the integration crate below, only Cargo's Git revision metadata changed among the 189 files. The bundle's preparation scripts and patches were identical. This preserves the earlier Rust 1.95, compatibility and focused interaction evidence.

### Clean application results

Each client built offline with Rust 1.96.0 in a new application directory outside the checkout, with its own Cargo target. Both the build script and the runtime depended on the unpacked library. We checked the resolved dependencies, executed the example offscreen, then matched its executable digest to a live winit process using Slint 1.19.1 and software rendering.

| Environment | Stock | Extended | Live verification |
| --- | --- | --- | --- |
| Windows 11 x64 | Pass | Pass | A visible window belonged to the expected process, which reported software frames and exited successfully. |
| Fedora 44, WSLg Wayland | Pass | Pass | The client connected to the projected socket, committed a shared-memory buffer and received a compositor frame callback. |
| Fedora 44, WSLg XWayland | Pass | Pass | X11 connected through XWayland and reported a viewable window owned by the client. |

All six clients imported the 137 public names, rendered 20 ordered pages with 136 visual instances and checked the Collection model. We verified six distinct executables, matching dependency locks within each profile and identical page logs across all clients and Beta 2. This checks page order and instance counts. Pixel quality and presentation latency require separate measurements.

Fedora reported a systemd user-session startup warning. The WSLg probes connected directly to the projected sockets. These results cover Linux Beta under WSLg only. Physical Linux desktops and macOS were unavailable. No tag, public release or registry upload was created by this acceptance run.

[Stock build](release-verification.md#run-a-retained-stock-build) · [Extended build](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) · [Compare launches](release-verification.md#compare-saved-runs-across-clients) · [NumberField desktop evidence](numberfield-stock-tab.md#rc1-desktop-result) · [Recorded digests](../project/schedule.json)

## Before changing interactions

1. [Compatibility](https://github.com/recelilious/chrovelleaf/issues/723). Compare against the fixed Beta 2 source, independently of the website. Check Slint exports, indexed signatures and functions, Cargo features and an unchanged Rust application. Keep the existing host entry points.
2. [Minimum Rust](https://github.com/recelilious/chrovelleaf/issues/724). Declare the tested minimum. Build the packaged first-window tutorial with that compiler from an empty downstream project, with no preselected dependency lock.
3. [Archive instructions](https://github.com/recelilious/chrovelleaf/issues/725). Check the actual Cargo archive against its guides and reject stale package links or versions. The instructions must work before a tag or public download exists.

## Prerequisite results

The local development crate for these checks had 189 files and SHA-256 `58fcdf02e5f0a14a7ef202eded955b88ef92d09fac0293ea74439137e36e19bc`. This identifies the pre-interaction build, not a final release artifact.

- The [API check](rc1-api.md) retained 320 Slint exports, 5,228 signatures and enum entries, and 16 Cargo feature entries including the default set. The expanded comparison includes types and functions outside the earlier documentation index. The Beta 2 Windows application and a low-level Rust integration fixture compiled against the unpacked library with Rust 1.95.0.
- The stock tutorial built on Windows x64 MSVC with the declared Rust 1.95.0 floor. Cargo resolved 545 dependencies from the offline cache without an application lockfile, selecting `parlance` 0.1.1 because 0.1.2 requires Rust 1.96. This verifies the stock path, not every optional feature combination.
- The inventory check verified the archive identity and the normalized Rust minimum. The guides keep older public downloads separate from local instructions.

With the minimum Rust toolchain installed in rustup, pass the stock archive and a new application directory outside the checkout. Set `CARGO_NET_OFFLINE=true` to use a populated local cache.

```powershell
node tools/check-minimum-rust.mjs $archive $outside
node tools/check-release-api.mjs "$outside/chrovelleaf-0.1.0-rc.1" --windows-host
```

## Interaction acceptance

Compare the affected transitions with the pinned Adobe reference and preserve unrelated host behavior. Track [replacement undo](https://github.com/recelilious/chrovelleaf/issues/726), [table cancellation](https://github.com/recelilious/chrovelleaf/issues/727) and [focus traversal](https://github.com/recelilious/chrovelleaf/issues/728) separately. Cover the nearest unchanged path for each fix. Avoid global input hooks, per-frame work and full-document snapshots on normal edits.

The development checks reused [Beta 2 evidence](beta-2.md#frozen-candidate) for unchanged paths. The full six-client run above used the frozen RC1 files once.

## Results after the interaction changes

| Change | How to use it | Focused Windows x64 evidence |
| --- | --- | --- |
| [Undo and redo](text-fields-verification.md#selection-replacement-history) | Use the extended workspace to undo replacement text and adjacent typing in one step. The stock Slint 1.19.1 history still takes two steps. | The Chromium reference and offscreen fixture agreed on the replacement, restored selection direction and redo caret. The fixture also covered Unicode paste, composition commit, read-only input and editing after Undo. Stock retained the original history. |
| [Table editing](tables-verification.md#editor-cancellation-regression) | Set `notify-on-fine-escape: false` as in the example. Existing applications retain the default callback. | The offscreen fixture discarded a draft on Escape, restored focus after row reordering and reopened the same cell with F2. Explicit Cancel, coarse Escape, disabling the table and removing the edited row each notified once. |
| [NumberField navigation](numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) | Call `remember_before_clear()` on the Windows host handle immediately before a focused custom scope clears itself. | The software window reached Last on Tab and Amount on Shift+Tab in both themes. Each clear fired one blur. A later owner or generation change canceled the saved position. |

The [Windows desktop follow-up](numberfield-stock-tab.md#rc1-desktop-result) completed the missing light-theme Shift+Tab observations and all 36 dark-theme observations. All 72 distinct samples in this focused comparison matched the pinned Chromium reference. The historical Windows comparison in the same guide describes hosts without this opt-in.

The integration archive built from [`3aead878`](https://github.com/recelilious/chrovelleaf/commit/3aead8787de51fc10de8fc526861c7f2650e5da3) contained 189 files. The package audit caught a link to an unpackaged developer guide. The corrected archive passed the audit, retained all three baseline counts and compiled the unchanged Beta 2 Windows host and the low-level Rust probe on Rust 1.95.0. Both the published Beta 2 and local RC1 extended bundles passed their respective inventory checks. The RC1 kit embedded the same crate bytes and prepared the replacement patch from local inputs.

The interaction changes add no per-frame traversal or whole-document undo snapshots. This pass did not benchmark latency or throughput, exercise a physical IME or remeasure visual parity.
