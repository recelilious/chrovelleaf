# RC1 release and verification

**[Current pre-release · RC2](rc-2.md)** · [Download RC1](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-rc.1) · [Release notes](rc-1-release-notes.md) · [RC1 first window](https://github.com/recelilious/chrovelleaf/blob/12046f9523f75a204c26e61d276eb4f61bd686b4/docs/wiki/First-Window.md) · [Previous release](beta-2.md)

Chrovelleaf `0.1.0-rc.1` is a GitHub pre-release for Windows 11 x64 with Slint 1.19.1 and winit. Linux remains Beta. macOS is unsupported. The project has no crates.io release.

## Frozen candidate

The public tag [`v0.1.0-rc.1`](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-rc.1) points to [`85367d70`](https://github.com/recelilious/chrovelleaf/commit/85367d700b3e9ea3094392738245a1bcdb1060a7), the exact commit used in [downstream acceptance](https://github.com/recelilious/chrovelleaf/issues/730). On December 27, 2026 we published the four frozen files and verified anonymous downloads against their original SHA-256 digests. The copies embedded in the extended download match the public crate and source audit. The tagged README predates publication. Use the [RC1 installation guide](https://github.com/recelilious/chrovelleaf/blob/12046f9523f75a204c26e61d276eb4f61bd686b4/docs/build.md#use-the-release-archive) with these downloads.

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

Fedora reported a systemd user-session startup warning. The WSLg probes connected directly to the projected sockets. These results cover Linux Beta under WSLg only. Physical Linux desktops and macOS were unavailable. The [publication step](https://github.com/recelilious/chrovelleaf/issues/732) used the same artifacts after acceptance.

[Stock build](release-verification.md#run-a-retained-stock-build) · [Extended build](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) · [Compare launches](release-verification.md#compare-saved-runs-across-clients) · [NumberField desktop evidence](numberfield-stock-tab.md#rc1-desktop-result) · [Recorded digests](../project/schedule.json)

## Publication checklist

| Check | Result |
| --- | --- |
| Tag and release | The remote tag resolves to the accepted source. GitHub marks RC1 as a public pre-release. |
| Downloads | All four published files matched the frozen digests. The two embedded copies also matched. |
| Tutorials | Both the first window and the settings panel compiled on Windows from the public stock download in a fresh Cargo application. |
| Compatibility | The stock setup was verified on Rust 1.95.0. The Beta 2 application contract and the targeted interaction results are recorded below. |
| Distribution | GitHub only. The [license and attribution guide](distribution.md) covers the source package and applications. |
| Documentation | The [RC1 site](https://recelilious.github.io/chrovelleaf/), [agent guide](https://recelilious.github.io/chrovelleaf/agents/) and [Wiki](https://github.com/recelilious/chrovelleaf/wiki) identify the released archive. The site reads declarations and examples from the frozen commit. |
| Platform scope | Windows 11 x64 is supported. Linux is Beta under WSLg. macOS has earlier compile checks only. |

The [Pages deployment](https://github.com/recelilious/chrovelleaf/commit/01df600e8e43dcde071ae3224ef7cbc91a491ac2) uses [these guide sources](https://github.com/recelilious/chrovelleaf/tree/9cad36f133b599022f696db33f074d8660e59e8c/website). Local checks covered 144 pages, 8,820 internal references, both tutorial listings and all 137 Adobe web demos. We compared 28 public file digests with the local build and checked the Wiki home and both lessons. Headless Chrome 159 at 1512 px in light mode and Edge 159 at 390 px in dark mode rendered the home, first window, NumberField, agent and platform pages. The NumberField browser example loaded on both. These demos show Adobe React Spectrum behavior. The native application checks above used Rust and Slint.

### What to check before a stable release

- Triage reports from applications upgrading from Beta 2. Include the exact profile, renderer, platform, a minimal Slint example and the input sequence in a [regression report](https://github.com/recelilious/chrovelleaf/issues/new).
- Keep the [API compatibility policy](rc1-api.md) and the stock and extended behavior boundaries below explicit. Full modal provider isolation and one-step selection replacement require the extended workspace.
- Recheck affected behavior if a fix changes the candidate. Use a new version and fresh acceptance for changed release bytes. Keep Linux Beta and macOS unsupported until the corresponding desktop evidence exists.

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
