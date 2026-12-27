# RC1 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/722) · [Published Beta 2](beta-2.md)

The development target is `0.1.0-rc.1`. The supported configuration is Windows x64 with Slint 1.19.1 and winit. Linux remains Beta and macOS remains unsupported. The published tag, download bytes and public tutorials stay on Beta 2 until a separate release decision.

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

Use the [Beta 2 evidence](beta-2.md#frozen-candidate) for unchanged paths. This development pass does not repeat the six-client release matrix, measure physical presentation or publish artifacts.

## Results after the interaction changes

| Change | How to use it | Focused Windows x64 evidence |
| --- | --- | --- |
| [Undo and redo](text-fields-verification.md#selection-replacement-history) | Use the extended workspace to undo replacement text and adjacent typing in one step. The stock Slint 1.19.1 history still takes two steps. | The Chromium reference and offscreen fixture agreed on the replacement, restored selection direction and redo caret. The fixture also covered Unicode paste, composition commit, read-only input and editing after Undo. Stock retained the original history. |
| [Table editing](tables-verification.md#editor-cancellation-regression) | Set `notify-on-fine-escape: false` as in the example. Existing applications retain the default callback. | The offscreen fixture discarded a draft on Escape, restored focus after row reordering and reopened the same cell with F2. Explicit Cancel, coarse Escape, disabling the table and removing the edited row each notified once. |
| [NumberField navigation](numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) | Call `remember_before_clear()` on the Windows host handle immediately before a focused custom scope clears itself. | The software window reached Last on Tab and Amount on Shift+Tab in both themes. Each clear fired one blur. A later owner or generation change canceled the saved position. |

The Windows desktop probe matched the first 34 of 36 light-theme samples against the saved Chromium trace, including forward press and release. The foreground changed before the last two samples. Verify the remaining reverse key edges and dark desktop run with `-TabScopeOnly` in a dedicated session. The offscreen check exercised the navigation routine directly. It does not establish full desktop parity.

The integration archive built from [`3aead878`](https://github.com/recelilious/chrovelleaf/commit/3aead8787de51fc10de8fc526861c7f2650e5da3) contained 189 files. The package audit caught a link to an unpackaged developer guide. The corrected archive passed the audit, retained all three baseline counts and compiled the unchanged Beta 2 Windows host and the low-level Rust probe on Rust 1.95.0. Both the published Beta 2 and local RC1 extended bundles passed their respective inventory checks. The RC1 kit embedded the same crate bytes and prepared the replacement patch from local inputs.

This is development evidence. The release candidate has not been frozen. The changes add no per-frame traversal or whole-document undo snapshots. No new latency, throughput, physical IME or non-Windows measurements were taken.
