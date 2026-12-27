# Chrovelleaf 0.1.0 release and verification

**[Download 0.1.0](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0)** · [Release notes](release-010-notes.md) · [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Previous release](rc-2.md)

**Chrovelleaf 0.1.0 is the first stable GitHub release for Windows 11 x64.** Linux remains Beta, tested on Fedora 44 under WSLg. macOS is unsupported. The library is distributed through GitHub. No package was uploaded to crates.io.

Keep the `@chrovelleaf` import and `chrovelleaf::library_paths()` build setup. Pin the local Cargo dependency to `=0.1.0`. Choose the [stock archive](build.md#use-the-release-archive) for standard Slint 1.19.1 or the [extended bundle](native-semantics.md) for additional native behavior. The [distribution guide](distribution.md) lists notices and licensing requirements.

## Changes since RC2

- [Reverse traversal](numberfield-stock-tab.md#reverse-traversal-through-paths-and-scroll-clips) after clearing a saved scope now agrees with Slint across a decorative path and at an adjacent stop inside a scroll clip. Both cases failed before the fix. All 12 adapter tests passed on Windows with offscreen fixtures. Only the reverse handoff examines the additional item types and clipping.
- [Extended TableView on Windows](table-cell-accessibility.md#windows-header-relationships) now supports UI Automation Table and TableItem. The native probe resolved `Alpha` and `Quantity` for `10 units`, matched all four column providers to Grid and left the offscreen lookup empty. The shared [ListView provider](listview-windows-table.md) returned empty header arrays through reorder, insertion, removal and End into a million rows. The last check used six delegates and 19 reads. These are on-demand queries.

## Frozen candidate

The [`v0.1.0` tag](https://github.com/recelilious/chrovelleaf/tree/v0.1.0) points to [`3c5a87da`](https://github.com/recelilious/chrovelleaf/commit/3c5a87da4c948e0526312185ce010a08a9eae4ac). Later review and verification commits do not change the frozen bytes. Early previews used the same filenames. Match both the revision and digests.

| File | SHA-256 |
| --- | --- |
| `chrovelleaf-0.1.0.crate` | `91084273c733b68515dd1f36ded1d919c952f1fceec6f6945c464d7a6b90cc27` |
| `chrovelleaf-extended-0.1.0-v1.tar.gz` | `cead0378838041b30d7470a3ade4c76840450201ed099f9eed7678c67966af02` |
| `source-audit.json` | `86fdb5c49c1ab1702c5f31e0c7be124e76dbc48a5d144e6c3546fe9a68f43062` |
| `SHA256SUMS` | `ffd5047d92fa5fe0ef168f8133940847629fb67eaf3f2780d60e318a559d355f` |

From the main checkout, run `node tools/check-release-files.mjs stable <directory>` on a directory containing only these four files. It checks the [schedule](../project/schedule.json), Cargo revision, audit, bundle and embedded copies. The check rejected an incorrect revision and each of four incorrect digests. Cargo verified the 189-member source package. The extended manifest covers 49 files. Both hosts prepared the 12 pinned inputs with fractional Divider placement and Windows Unicode packet support.

### Clean downstream results

Each application built offline outside the source tree with its own target directory, Rust 1.96.0, Slint 1.19.1, winit and software rendering. Each live launch matched the executable recorded by its offline check.

| Client | Stock | Extended | Native evidence |
| --- | --- | --- | --- |
| Windows 11 x64 | Pass | Pass | Visible process-owned HWND and software frames |
| Fedora 44 on WSLg Wayland | Pass | Pass | Projected socket, shared-memory buffer commit and compositor frame callback |
| Fedora 44 on WSLg XWayland | Pass | Pass | X11 connection and viewable process-owned window |

All six executables imported 137 names, mounted 136 visual controls across 20 ordered pages and verified the Collection model. Dependency locks matched within each profile. All page logs matched RC2. They record traversal and instance counts. Pixel accuracy and input latency require separate checks. One Wayland cleanup command reported a non-empty temporary directory after the verified exit. The saved launch record passed replay.

The [API check](rc1-api.md) against RC2 (`--baseline 02e0b35e532ee26d4f05ca40a08863e7935cf273 --windows-host`) retained 320 Slint exports, 5,230 signatures and 16 Cargo feature entries. The RC2 host example and low-level Rust host probe compiled against the unpacked archive.

The packaged first-window tutorial built on Windows with Rust 1.95.0 and no initial lockfile. The first probe stopped before input when Windows declined to activate the window. The [desktop driver](../tools/check-first-window.ps1) now checks the title-bar hit target before activating the example. On the same binary Tab focused **Save** and Space changed it to **Saved** with the same accessible identity.

[Stock verification](release-verification.md) · [Extended verification](extended-workspace-verification.md) · [Component evidence](release-acceptance.md)

## Publication checklist

| Check | Result |
| --- | --- |
| Release | GitHub published [v0.1.0](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0) as a stable release on 27 December 2026 UTC. [Publication task](https://github.com/recelilious/chrovelleaf/issues/750) |
| Identity | The public tag, Cargo metadata, source audit and extended manifest identify the accepted commit. |
| Downloads | All four anonymous downloads matched the frozen sizes and SHA-256 values. All 49 members in the extended manifest matched, including the stock crate and source audit. |
| Tutorials | The first-window and settings-panel examples built on Windows in a fresh Cargo application using the public archive. |
| Documentation | The local site passed 144 page checks, 8,820 reference checks and all 137 interactive component pages at desktop or mobile widths. The [agent guide](https://recelilious.github.io/chrovelleaf/agents/) and [Wiki](https://github.com/recelilious/chrovelleaf/wiki) use the same version as the [first-window tutorial](https://recelilious.github.io/chrovelleaf/guides/first-window/). |

The deployed [Pages commit](https://github.com/recelilious/chrovelleaf/commit/dd0572b9738a899361d0860098ce989d89e492cb) matched all 32 sampled files. The five Wiki files matched the source guides. Desktop Chrome in light mode and phone-width Edge in dark mode each displayed the home page, first window, NumberField demo, agent guide and platform page.

The stock source was frozen before publication, so its embedded documentation still links to the prior public release. Use the [0.1.0 setup guide](build.md#use-the-release-archive) with these downloads.

## Carried evidence and limits

The [RC2 review](https://github.com/recelilious/chrovelleaf/issues/747) found no new Windows blocker in the following unchanged paths.

- A custom focus handler may still fall back to ordinary Tab traversal. Neither TableView profile exposes the AT-SPI Table interface. Query the current cells after scrolling a virtualized table.
- Use the [guarded dialog setup](modal-provider-isolation.md) for background commands. Stock Slint can expose disabled background nodes.
- The [ActionBar dismissal sequences](action-bar-restoration-anchor.md) cover ordinary focus restoration. Stock can omit fully clipped controls. The [extended profile](action-bar-nvda.md) preserves their identity.
- [Navigation checks](navigation-verification.md) cover matched fonts and RTL boundaries. Adobe Clean Arabic and late font changes without an observable notification remain outside that evidence.
- [Switch latency under contention](performance-switch-tail.md) remains a separate measurement. No new high-refresh, physical Linux or macOS claim follows from this release.
