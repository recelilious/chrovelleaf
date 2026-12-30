# Licensing and distribution

The respective authors hold copyright in original Chrovelleaf code and documentation. The project licenses that work under Apache-2.0. This guide identifies what accompanies the library's source and what to review when shipping an application. [Project license](../LICENSE) · [Credits by source](#cargo-source-package) · [Application binaries](#application-binaries)

## What to keep when redistributing

- **The license.** Include a copy of the Apache License 2.0 when redistributing covered work or a derivative in source or object form. Include prominent notices in files you have modified.
- **Original credits.** In distributed derivative source, retain pertinent copyright, patent, trademark and attribution notices. Where the work includes a NOTICE file, reproduce its applicable attribution notices in one of the forms allowed by section 4(d). [Apache License, section 4](https://www.apache.org/licenses/LICENSE-2.0#redistribution) · [Package inventory](../distribution-inventory.json)
- **Third-party material.** Spectrum token data carries Adobe's 2024 copyright notice. The table below identifies the license and attribution files for derived styles, included icon paths and Unicode data. Adobe Spectrum is Adobe's design system. Chrovelleaf is an independent project. Section 6 of the Apache license describes the limited use of names and marks for attribution. [Adobe copyright notice](../ui/generated/licenses/spectrum-tokens.COPYRIGHT) · [Project license](../LICENSE)
- **The application.** Choose the applicable Slint license and review the dependencies linked into your binary. Any fonts or images you bundle have their own terms. Chrovelleaf uses host fonts and does not ship Adobe Clean. [Slint options and binary review](#application-binaries)

## Cargo source package

The [component index](components.md) links to the local API guides for all 21 families. The [two-file editor](two-files/README.md) includes its own Rust and Slint sources, manifest and lockfile templates, and screenshots of a synthetic workspace. These project materials use the [project license](../LICENSE). The sample relies on the same packaged controls and third-party attributions listed below. Cargo downloads third-party crates separately or uses a populated local cache.

The crate contains the Rust build helper, Slint sources, package guides and their license and attribution files. The generated Slint modules include Spectrum design values and ported SVG geometry. The application supplies system fonts and host images.

For a build-only dependency, set `default-features = false` to use the dependency-free `library_paths()` helper. At runtime the default `menu-locale` feature supplies ICU4X collation for ComboBox and Autocomplete matching, the installed SideNav row search and [collection typeahead](collections.md#typeahead). Command menus keep plain lowercase prefix matching. The `numeric-window-input` feature is an optional runtime adapter for NumberField owners using winit. The Cargo manifest also lists the optional runtime features for preferences, dates, menus, overlays, file dialogs and platform drag and drop. [Cargo features](../Cargo.toml) · [NumberField window input](numbers-contract.md#winit-integration-in-a-downstream-application)

The development feature `search-highlights` adds [literal search ranges](collections.md#highlight-search-results). It uses Slint and i-slint-core 1.19.1 plus the optional `unicode-segmentation` crate from 1.13.3 through 1.14.0 (MIT OR Apache-2.0). Cargo resolves these dependencies separately. The helper relies on the pinned Slint styled-text parser. Recheck interpolation and grapheme tests on upgrades.

| Provenance | Contents | Packaged license or attribution |
| --- | --- | --- |
| Chrovelleaf | Rust helper, native Slint implementation, guides and inventory | [Apache-2.0](../LICENSE) |
| [Adobe Spectrum Tokens 15.9.1](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens) | Generated palette, geometry and typography data | [License](../ui/generated/licenses/spectrum-tokens.LICENSE) and [copyright](../ui/generated/licenses/spectrum-tokens.COPYRIGHT) |
| [React Spectrum S2 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) | Derived styles and the Add, Asterisk, Checkmark, Chevron, Cross and Dash geometries | [License](../ui/generated/licenses/react-spectrum-s2.LICENSE), [artwork notice](../ui/generated/licenses/spectrum-artwork.NOTICE), [number artwork notice](../ui/generated/licenses/spectrum-number-artwork.NOTICE) and [Chevron attribution](disclosure-contract.md) |
| [Adobe React Stately 3.51.0](https://github.com/adobe/react-spectrum/tree/1abc52dd5ad238143f168912963ff3ad932547a4) | Minimum and maximum messages for the optional picker clock formatter, adapted from the date-picker translations | [Apache-2.0 license](../ui/generated/licenses/react-spectrum-s2.LICENSE) and [formatter guide](date-locale.md) |
| [Adobe Spectrum CSS Workflow Icons](https://github.com/adobe/spectrum-css-workflow-icons/tree/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/icons/assets/svg) | Search, AlertTriangle, InfoCircle, CheckmarkCircle, AlertDiamond and ChevronDown geometry | [License](../ui/generated/licenses/spectrum-workflow-icons.LICENSE), [artwork notice](../ui/generated/licenses/spectrum-artwork.NOTICE) and [notification provenance](notifications.md#geometry-and-artwork-provenance) |
| Unicode ICU release 79.1rc and CLDR 49.0.0 | Localized menu search data generated with ICU4X datagen 2.4.0 | [ICU and CLDR notices](../data/menu-search-collation.LICENSE) |
| [Unicode ICU 74.2 in Chromium 141.0.7390.37](https://chromium.googlesource.com/chromium/deps/icu/+/1b2e3e8a421efae36141a7b932b41e315b089af8/) | Numeric locale grouping, numeral systems, currency minor units, affixes and range patterns for NumberField, Slider and RangeSlider | [Unicode copyright and license](../ui/generated/licenses/numeric-currency.LICENSE) · [Numeric contract](numbers-contract.md#locale-profiles) |
| Unicode CLDR (`date-locale` feature) | Date and time locale profiles, short time-zone names and localized GMT offsets | [Unicode license](../ui/generated/licenses/unicode-cldr.LICENSE) and [feature guide](date-locale.md) |

The [distribution inventory](../distribution-inventory.json) assigns provenance to every archive member. It records upstream revisions, original SVG paths and Git blobs, corresponding license files, and reviewed content digests for generated Slint and Rust. The native preference palette mappings record their Chromium reference revision and source paths. The archived Slint paths carry the icon data. Source SVGs, downloadable fonts, binaries, examples, Chromium fixtures and local evidence stay in development or downstream applications.

The Windows menu capture link test ships as a Rust integration test. It uses the optional menu capture feature and adds no runtime dependencies. The README screenshot and animation show an original example layout with the packaged controls. They were rendered on Windows with the installed Segoe UI font. The images contain rendered pixels. The showcase does not distribute the font file.

### Generate the Rust API reference

From the extracted package directory containing `Cargo.toml`, run `cargo doc --locked --no-deps --open` to browse the default Rust APIs, including `chrovelleaf::library_paths()`. For Slint properties, callbacks and runnable control examples, start with the [component index](components.md).

To include the optional Rust modules available on 64-bit Windows, choose winit and its software renderer for the documentation build. Ordinarily the consuming application supplies those features. This command works from a standalone extraction.

```powershell
cargo doc --locked --no-deps --target x86_64-pc-windows-msvc --all-features --features "slint/backend-winit,slint/renderer-software" --open
```

The docs.rs metadata selects Windows x64 as the default target and Linux x64 as the additional target. It enables the host features, winit and software rendering for documentation. These choices leave application defaults unchanged. Windows builds include `windows_host`. The Linux target exposes its Wayland and X11 transfer APIs. Use the platform selector to find the appropriate module.

To reproduce the feature set from a package, read `package.metadata.docs.rs.features` in `Cargo.toml` and pass the list to `cargo doc --locked --no-deps --features` for the relevant target. Use the same version for both build and runtime dependencies. The [installation guide](build.md#use-a-registry-dependency) includes both local and registry setup.

### Reproduce the source audit

Run locally from the checkout with Node 24, Cargo and `tar`. Use a clean commit when retaining an archive for review. Audit a retained file from the checkout for its source revision. The package version and the reviewed inventory must match, including the generated-file digests. The report includes the source revision from Cargo metadata when available.

```powershell
$audits = Join-Path (Split-Path (git rev-parse --path-format=absolute --git-common-dir)) '.project-local/distributions'
$destination = Join-Path $audits (git rev-parse HEAD)
node tools/check-consumer-package.mjs --audit --save-archive $destination
node tools/check-consumer-package.mjs --audit --archive (Join-Path $destination 'chrovelleaf-0.1.2.crate')
```

The two reports for the same archive should match. Standard output is JSON, with the archive SHA-256, each file's size and SHA-256, and resource provenance. The verifier checks that the archive name, extraction directory, Cargo manifests, lockfile and local setup agree on the version. It also checks exact archive membership, pins against the checkout's upstream records, reviewed content digests for generated Slint, generated Rust, licenses and notices, relative links in shipped guides, and file-based Slint resource references. The content digest treats CRLF as LF and preserves all other bytes. Run the relevant generator checks against the pinned sources before changing a generated module. Record its new `textSha256` with `normalizedTextSha256` from `tools/distribution/inventory.mjs` and review the digest with the generated change. Update the inventory before adding any shipped file. [Token verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/tokens.md) · [Artwork verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/artwork-contract.md)

Every embedded artwork module must also match the checkout's reviewed source records in `research/artwork-sources.json`, `research/component-artwork.json` or `research/notifications-artwork.json`. The component lock records the Add and Chevron SVGs embedded in the integrity-checked S2 source maps. The number, disclosure and table generator checks recompute their Git blob IDs. The archive audit rejects missing or extra artwork records, inconsistent source revisions, missing file origins and omitted mandatory license declarations. Register a new artwork module's source records before adding it to the distribution inventory.

Use the inspected archive to build or run an independent example. [Consumer build guide](build.md)

### Reproduce a retained release archive

Use a clean checkout at the archive's exact source revision. With the release tool checkout as the working directory, run the command below using the project's Cargo 1.96 toolchain, Node 24, Git and tar. Cargo needs access to the crates.io index and dependencies for the registry dry run. Run it once on each build host to obtain independent receipts.

```sh
node tools/distribution/reproduce.mjs /path/to/frozen-checkout /path/to/chrovelleaf-0.1.2.crate
```

The verifier audits the retained archive and a fresh package using the frozen checkout. It compares every byte, including Cargo-generated metadata, checks the complete per-file reports and reads the archive produced by `cargo publish --locked --dry-run --registry crates-io` from an isolated target. A successful run prints a JSON receipt with the revision, digest, byte and member counts, Cargo version and host platform.

When creating a new archive from a Git checkout, `--save-archive` checks tracked package files before running Cargo. If a file contains CRLF or mixed endings where Git specifies LF, use a fresh checkout at the same revision. Git can report a clean working tree after normalizing line endings while Cargo still packages the on-disk bytes. Auditing a retained file with `--archive` reads the supplied archive directly.

The online check also fails if Cargo reports a yanked dependency, even when compilation succeeds. For a historical package, use the [source audit](#reproduce-the-source-audit) to check its original inventory independently of current registry warnings.


The verifier uses separate temporary directories for the source audit and registry dry run. An inherited Cargo target root can contain a long workspace path on Windows. The package auditor allocates its own isolated targets in the host temporary directory, including when it checks an older candidate. At `4afdc7c`, the independent rebuild and Cargo dry run reproduced all 770,608 bytes of the 165-member crate under the same Windows temporary root where a nested 272-character linker path had failed.

## Reproduce the same source archive on Windows and Fedora

At `e31f5ecc637c246e644d73a7a521e2edbd7c3a38`, Cargo 1.96.0 produced the same 362,295-byte archive in a fresh Windows checkout and a separate Fedora 44 WSL2 checkout on the Linux filesystem. Both archives contained 156 members and had SHA-256 `6c21657235872b46f61b95132cdb80a2d9de5ef575c3042c1ded2d294da1274e`. The complete source-audit JSON reports were byte-identical as well. On Windows, `cargo publish --locked --dry-run --registry crates-io` verified the package and produced a third archive with the same SHA-256. The dry run stopped before publishing.

Check out the same Git commit on both systems. On Fedora, place the checkout under your Linux home or another native Linux filesystem. Use an absolute path for the output directory and run this command within each checkout. The verifier creates the destination directory.

```sh
node tools/check-consumer-package.mjs --audit --save-archive /path/to/output
```

The repository attributes select LF for the archived source, manifests and notices. Git checkout on a native Linux filesystem also restores the recorded executable bits. In an earlier trial, Fedora packaged a shared Windows-mounted checkout whose files appeared executable. All 156 member payloads matched the Windows archive, but the tar modes and final archive digest differed.

If both Git clients must read the same linked worktree, recent Git versions support `git worktree add --relative-paths`. Windows and Fedora Git 2.54.0 both resolved a worktree prepared this way and Cargo recorded the same commit. The option enables a repository-format extension. A fresh clone in each native filesystem also works. [Git worktree options](https://git-scm.com/docs/git-worktree)

## Application binaries

The binary distributor chooses the Slint license for the linked application. Slint 1.19.1 identifies three options in its Cargo metadata.

- **GPL-3.0-only.** Apply the GPLv3 distribution terms to the covered combined work and supply the license, notices and Corresponding Source by an applicable GPLv3 method. [Pinned GPLv3 text](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/GPL-3.0-only.txt)
- **Slint Royalty-free Desktop, Mobile, and Web Applications License 2.0.** For a covered desktop application, follow the specified AboutSlint widget or easily discoverable public attribution-badge route. Review the restrictions on embedded systems, exposing Slint APIs and separate distribution of Slint. [Pinned royalty-free license](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/LicenseRef-Slint-Royalty-free-2.0.md)
- **Slint Software License 3.0.** Apply the purchased plan and agreement that cover the version and use case, including applicable seat and embedded-device terms. [Pinned software license](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/LicenseRef-Slint-Software-3.0.md)

### Slint Inter fallback font

The Preview 7 source downloads and the audited Windows and Fedora executables were checked for the pinned Inter fallback. The native executable scan found no intact font or complete table matches. Check the actual assets in each application and installer, including any transformed fonts. [Inter fallback audit and scan limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-licenses.md#slint-inter-fallback-font)

Preparing the extended source tree extracts `i-slint-common`, which carries the Inter font and its copyright notice. Newly assembled kits also stage the full SIL Open Font License 1.1 text in that vendor package. Include both records when redistributing the prepared source or an application that embeds the font. Obtain the full text separately for the published Preview 7 kit. [Inter notices and Preview 7 instructions](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md#inter-font-notices-in-prepared-sources)

### Runtime dependencies by feature

The optional [Windows host](windows-host.md) groups `windows-menu-capture`, `numeric-window-input` and `native-preferences`. It adds no new third-party package beyond those features. The archive audit verifies the membership of this group as well as each dependency declaration.

The optional `native-preferences` feature resolves Slint 1.19.1 and a platform adapter. It uses mundy 0.2.3 (Apache-2.0) on Linux and macOS, and windows-sys 0.61.2 (MIT OR Apache-2.0) on Windows. The inventory records these reviewed direct dependency declarations. Include the adapter and its resolved dependencies in the binary review for the chosen platform. [Mundy package](https://docs.rs/crate/mundy/0.2.3) · [Windows bindings package](https://docs.rs/crate/windows-sys/0.61.2)

The optional `file-dialog` feature uses RFD for platform pickers, raw-window-handle to associate the picker with a host window, and mime_guess for extension hints. The inventory lists the reviewed versions and licenses. [Transfer guide](transfer.md)

The optional `windows-drag-source` feature resolves the `windows` bindings at 0.62.2 on Windows for OLE and Shell drag images. The bindings use MIT OR Apache-2.0. [Bindings package](https://docs.rs/crate/windows/0.62.2) · [Windows drag example](transfer.md#outgoing-windows-drag)

The optional `windows-drop-target` feature resolves the same bindings and `windows-core` 0.62.2 on Windows for the OLE recipient. Both packages use MIT OR Apache-2.0. [Core bindings package](https://docs.rs/crate/windows-core/0.62.2) · [Windows file-drop example](transfer.md#incoming-windows-files)

The optional `windows-menu-capture` feature resolves Slint 1.19.1 and raw-window-handle 0.6.2 for a Windows host. It enables Slint's public raw window handle API and uses the host's existing winit window. The inventory records both package declarations and the forwarded Slint feature. The integration links Windows system libraries for native subclass registration. [Windows menu integration](menus.md#windows-host-capture-integration)

The optional `wayland-file-drop` feature resolves MIT-licensed `wayland-client` 0.31.15 on Linux. The adapter uses system libwayland and the host's native display connection. [Wayland client package](https://docs.rs/crate/wayland-client/0.31.15) · [Wayland drop contract](transfer-contract.md#wayland-incoming-files)

The optional `wayland-drag-source` feature uses the same `wayland-client` on Linux and `rustix` 1.1.6 for nonblocking selection descriptors. `rustix` offers Apache-2.0 with LLVM-exception, Apache-2.0 or MIT. This feature uses the host's libwayland display connection. Preserve the license notices for the selected dependencies in redistributed application binaries. The GTK recipient, compositor and input helpers are development fixtures. [Rustix package](https://docs.rs/crate/rustix/1.1.6) · [Wayland drag example](transfer.md#outgoing-wayland-drag)

The optional `x11-drag-source` feature uses `x11rb` 0.13.2 and its Rust protocol client on Linux. `x11rb` and `x11rb-protocol` use MIT OR Apache-2.0. The reviewed Linux graph also includes Apache-2.0 `gethostname`, MIT OR Apache-2.0 `bitflags`, and `rustix` and `linux-raw-sys` under Apache-2.0 with LLVM-exception, Apache-2.0 or MIT. The Chrovelleaf source archive contains the adapter and guides. The application binary can link the selected Rust dependencies and should retain the notices for its resolved graph and selected license terms. The Python peer, Xvfb and XTEST tools are development fixtures. [X11 client package](https://docs.rs/crate/x11rb/0.13.2) · [X11 drag example](transfer.md#outgoing-x11-drag)

The optional `date-locale` feature compiles a 6,754-byte CLDR Rust source subset with its Unicode-3.0 notice in the crate. Jiff 1.1.0 and Jiff TZDB 1.0.0 use `Unlicense OR MIT`. In the reviewed runtime graph Jiff also resolves Jiff Core 1.1.0 under the same license. The Jiff TZDB package embeds 207,040 bytes of IANA 2026f TZif data before linking. Retain the Unicode notice in the binary distribution and review the selected dependency license terms against the application's actual graph. [CLDR license](../ui/generated/licenses/unicode-cldr.LICENSE) · [Date locale contract](date-locale-contract.md)

### Review the final application

Use the application's final lockfile, target and feature set to review its graph. The commands below use the default Windows example features. Pass the same feature flags as the release build when they differ, such as `--no-default-features --features wayland` for a Wayland-only example.

```powershell
$triple = 'x86_64-pc-windows-msvc'
$manifest = 'examples/consumer/Cargo.toml'
cargo tree --locked --manifest-path $manifest --target $triple --edges normal,build
cargo metadata --locked --manifest-path $manifest --filter-platform $triple --format-version 1
```

Use the runtime edges and resolved versions to review the actual linked graph, and the build edges to identify build-time obligations. Check each relevant package's license expression, bundled text and notices, including native libraries and assets. Inspect the binary and installer for dynamic dependencies and separately shipped runtime files, for example with `dumpbin /DEPENDENTS` on Windows or `readelf -d` on Linux. Review the redistribution terms for bundled fonts and images independently. Keep the release's license texts, notices, any required source or offers, and Slint attribution with the corresponding application distribution.
