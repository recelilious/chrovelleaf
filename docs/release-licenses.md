# Native application license inventory

Use the exact `.crate`, application fixture, lockfile, features, target and build profile for the candidate. Keep the archive, build evidence and notice bytes in the main checkout's ignored `.project-local/release-licenses` directory. The inventory commands work on Windows and Fedora and use Cargo's cached archives. They require Node.js, Cargo, Rust and `tar`. Windows also requires `dumpbin` from the Visual Studio C++ tools. Fedora requires `readelf`, `ldconfig` and `rpm`.

## Source crate

The `.crate` is the Apache-2.0 Chrovelleaf source distribution. Its verified member inventory includes the source and pinned notices for the Spectrum tokens, the Spectrum 2 styles and SVG geometries, and the Spectrum workflow artwork. Keep the root `LICENSE` and the six files under `ui/generated/licenses/` with the source. The helper has no Cargo dependencies with `default-features = false`. The default `menu-locale` runtime feature uses registry ICU4X 2.4.0 under Unicode-3.0. The Chrovelleaf archive bundles generated ICU and CLDR search data with both source notices. Preserve those notices and the resolved dependency notices when redistributing a binary that includes the feature. The `source-audit.json` from each run records the source members, origins, feature declarations and file digests. [Source archive inventory and license files](distribution.md)

```sh
node tools/check-consumer-package.mjs --audit --archive <retained-crate>
```

## Reproduce a binary inventory

Run the commands from the checkout containing the audit tools. Point `--checkout` at the Git revision from which the archive was packaged. Omit it when both checkouts are the same. Populate Cargo's cache with `cargo fetch --locked --manifest-path <candidate-checkout>/examples/consumer/Cargo.toml`, and use the matching Transfer fixture's manifest as well when the candidate includes the chooser. Build with `--release` when auditing binaries built with the release profile. For a Windows development shell, `dumpbin.exe` can come from `PATH` or from `--dumpbin <path-to-dumpbin.exe>`.

```powershell
$archive = '<retained-crate>'
$candidate = '<candidate-checkout>'
$proof = '<main-checkout>/.project-local/release-licenses/<candidate>'
New-Item -ItemType Directory -Force $proof | Out-Null
node tools/release-licenses/build.mjs --archive $archive --checkout $candidate --output "$proof/windows-consumer" --profile consumer
node tools/release-licenses/build.mjs --archive $archive --checkout $candidate --output "$proof/windows-preferences" --profile preferences
node tools/release-licenses/build.mjs --archive $archive --checkout $candidate --output "$proof/windows-overlay" --profile overlay
node tools/release-licenses/build.mjs --archive $archive --checkout $candidate --output "$proof/windows-file-dialog" --profile file-dialog
node tools/release-licenses/inventory.mjs --output "$proof/windows-inventory" `
  "$proof/windows-consumer" "$proof/windows-preferences" "$proof/windows-overlay" "$proof/windows-file-dialog"
```

On the project Fedora host, run build and inventory commands through `tools/with-linux.ps1`. Use `--backend wayland` for the WSLg Wayland build or `--backend x11` for an XWayland-specific build. Collect each platform's build directories on its host so that the native library names resolve against the observed system. For `--profile file-dialog`, use a retained archive from a candidate with `file-dialog` and the matching `examples/transfer/Cargo.lock`. The audit builds the Transfer binary with `chooser` enabled. For earlier candidates, omit that profile from the examples.

```powershell
$main = '<main-checkout>'
$worktree = '<audit-tools-worktree>'
$paths = @'
  set -e
  archive="<retained-crate-linux-path>"
  candidate="<candidate-checkout-linux-path>"
  proof="<main-checkout-linux-path>/.project-local/release-licenses/<candidate>"
  mkdir -p "$proof"
'@
$build = 'node tools/release-licenses/build.mjs --archive "$archive" --checkout "$candidate" --output "$proof/fedora-$profile" --profile "$profile" --backend wayland'
foreach ($auditProfile in 'consumer', 'preferences', 'overlay', 'file-dialog') {
  & "$main/tools/with-linux.ps1" -Worktree $worktree -Command ("profile=$auditProfile`n$paths`n$build")
  if ($LASTEXITCODE) { throw "Fedora build failed for $auditProfile" }
}
$inventory = @'
  node tools/release-licenses/inventory.mjs --output "$proof/fedora-inventory" \
    "$proof/fedora-consumer" "$proof/fedora-preferences" "$proof/fedora-overlay" "$proof/fedora-file-dialog"
'@
& "$main/tools/with-linux.ps1" -Worktree $worktree -Command ("$paths`n$inventory")
```

The build command audits the archive, stages an external fixture against the unpacked package, runs offline locked `cargo metadata` and `cargo build`, and records the executable, its SHA-256 and PE or ELF imports. The overlay stages its verified Slint and AccessKit source changes and permits the pinned path overrides in a derived lockfile. It then builds with `--locked`. The inventory checks the executable, archive and effective lock digests. It copies license and attribution files from checksum-verified Cargo registry archives and from the staged project sources. It also verifies supplemental notices against their pinned upstream source when the registry archive omits them. The `notices/` directory contains the captured files, and `inventory.json` maps each copy back to its source with a SHA-256. Each output command uses a new directory. To reuse Cargo artifacts from a previous audit, pass its build directory as `--cache`. The cache is exclusive for the duration of the audit build. [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html) · [Cargo compiler-artifact messages](https://doc.rust-lang.org/cargo/reference/external-tools.html#json-messages) · [Pinned AccessKit notices](https://github.com/AccessKit/accesskit/tree/f3026222559c7f5f46d8f25cb7404de68eb149f0) · [Additional notice pins](../tools/release-licenses/notices/sources.json)

`runtime` denotes compiled target packages reachable along normal Cargo edges. `build` includes host libraries, proc macros and packages that use build scripts. `example-dev` denotes compiled target dependencies reached through the application's example-only dependencies. A package can have several roles. The inventory gives a conservative set of candidate runtime material. For example, Cargo can compile a target dependency for an example that the linker drops. `unclassified` rows need individual review. Use the final package or installer contents to determine the files and code that are distributed. Review build output incorporated in the application and any build tools shipped separately. [Rust linkage](https://doc.rust-lang.org/reference/linkage.html)

Combine inventory JSON from the native hosts into a portable report for review. Each package row includes its precise version, source, revision or archive pin, declared expression, notices, any unresolved review and its roles by build index.

```sh
node tools/release-licenses/record.mjs --output <new-record.json> \
  <windows-inventory>/inventory.json <fedora-inventory>/inventory.json
```

## Executables and host libraries

- Carry the Chrovelleaf and Spectrum license and notice files with an application that embeds the Slint or artwork. Review the Rust target-side entries and any other bundled assets, libraries, executables and license files against the actual distribution layout.
- On Windows, the recorded imports include Windows API sets and DLLs supplied by the OS. For a package that ships `VCRUNTIME140.dll` or a Visual C++ runtime installer, review Microsoft's redistributable list and the terms of the corresponding toolset. [Microsoft runtime deployment and redistribution](https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files)
- On Fedora, the inventory records the installed RPM and declared license when the direct ELF import can be matched. Linux host libraries and services include the desktop session, look-and-feel settings, accessibility services and, with the chooser enabled, the selected XDG portal backend. Inspect any copies shipped in the final package, including the corresponding distribution license texts. `readelf -d` covers direct `DT_NEEDED` entries. Libraries loaded at runtime and service processes need separate verification. [XDG file chooser interface](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.FileChooser.html)
- `rustc -vV` identifies the compiler and standard libraries. When the matching Rust documentation is installed, the inventory retains `COPYRIGHT-library.html` and the distribution's `licenses/` files. Review native compiler runtimes, optional debug artifacts, fonts and resources furnished by the host or downstream application when they are incorporated or shipped.

## Slint and the optional overlay

The distributor documents its applicable Slint 1.19.1 path. For GPL-3.0-only, review the complete application's terms and corresponding source obligations. For the Slint Royalty-free Desktop, Mobile, and Web Applications License 2.0, review the permitted uses and required attribution, including the stated AboutSlint widget or public badge route as applicable. For Slint Software License 3.0, verify the purchased agreement and its applicable scope. The expressions reported by Cargo identify the offered terms. [Pinned Slint license paths](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSE.md)

The overlay modifies Slint and AccessKit source. Preserve the exact modified source, change notices, upstream license files, Cargo lock and build instructions when reviewing redistribution of an overlay app. Confirm the selected Slint terms cover the application and any separately shipped modified source or tools. The Slint license option and the overlay's AccessKit license and copyright requirements apply independently. [Overlay provenance and source redistribution](native-semantics.md)

## Integrated candidate evidence

The archive for `8fb8fb918dff1109aec75fe8c7dc6d5edfa11e55` contained 149 members. Both a fresh Windows package and an independent repack of `chrovelleaf-0.1.0.crate` produced SHA-256 `306e27141aae8d3df5c8b05496115bdbf9e7c1565424e66f1f1c8bf14dd3e7d8`. The source audit verified the Chrovelleaf license, all six Spectrum license, copyright and notice files, and the provenance and reviewed bytes for the generated resources. Locked metadata resolved only Chrovelleaf for the default archived crate. The candidate passed the export count at 137 of 137. [Integration PR](https://github.com/recelilious/chrovelleaf/pull/91) · [Candidate source inventory](https://github.com/recelilious/chrovelleaf/blob/8fb8fb918dff1109aec75fe8c7dc6d5edfa11e55/distribution-inventory.json)

Windows winit and Fedora WSLg Wayland development previews compiled with the software renderer and Rust/Cargo 1.96.0. All eight archive audits agreed byte for byte. The portable record identifies the executable digests, the locks, the PE or ELF imports, the package sets and each notice digest. [Candidate binary license record](../research/release-licenses-8fb8fb9.json)

| Preview fixture | Windows compiled packages | Fedora WSLg Wayland compiled packages |
| --- | ---: | ---: |
| Default consumer | 248 | 339 |
| Native preferences | 249 | 342 |
| Native accessibility overlay | 248 | 339 |
| Transfer with chooser | 251 | 343 |

Native preferences resolved `windows-sys` 0.61.2 on Windows and `mundy` 0.2.3 on Fedora. The Transfer preview used `rfd` 0.17.2 and `mime_guess` 2.0.5 and retained the main `rfd` license and its nested XDG window-identifier license. The overlay used Slint 1.19.1 and the Windows or AT-SPI adapter from the pinned AccessKit revision. On Fedora, the observed direct ELF imports were supplied by the `glibc`, `fontconfig` and `libgcc` RPMs.

The registry and overlay source inventories retain the Inter font notice. The exact preview binary and source archive scan is in [Slint Inter fallback font](#slint-inter-fallback-font).

The `review` field covers manifest and notice issues in the package source. The eight package records flagged for review use legacy slash-separated license expressions and their license files are retained. The final distributor still needs to document the chosen Slint terms, the exact installer contents and any bundled system components, toolchain material or downstream resources. Release-profile binaries, a combined optional-feature build, XWayland, native Linux outside WSLg and macOS need their own inventory if distributed. The checks for this candidate covered app compilation and executable inspection. Opening GUI dialogs and inspecting services loaded at runtime require separate evidence.

## Slint Inter fallback font

Slint's `i-slint-common` 1.19.1 registry archive carries a 503,796-byte `sharedfontique/Inter-VariableFont.ttf` attributed to Copyright 2020 The Inter Project Authors. Its sidecar identifies `OFL-1.1-RFN`. The full applicable SIL Open Font License 1.1 text is in the pinned Slint repository. The receipt pins the archive, font, sidecar and full license text by SHA-256. [Registry archive](https://static.crates.io/crates/i-slint-common/i-slint-common-1.19.1.crate) · [Pinned font notice](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/sharedfontique/Inter-VariableFont.ttf.license) · [Pinned license text](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/OFL-1.1-RFN.txt)

The `shared-fontique` feature exposes Slint's shared Fontique module. Its production `include_bytes!` for this font is gated to the wasm target family or QNX (`target_os = "nto"`). A second inclusion is a unit test. The pinned Slint Core also reads the font in a test helper and embeds it in a test module. The compiler imports the font in a unit test. Those four source files, the font and the sidecar matched the original registry bytes in both retained integrated overlays and in the independently prepared Preview 7 overlay. [Common fallback implementation](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/sharedfontique.rs) · [Core shaping test helper](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/textlayout/shaping.rs#L433-L451) · [Core embedded-font test](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/textlayout/sharedparley/tests.rs#L27) · [Compiler import test](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/typeloader.rs#L3198)

The public Preview 7 source crate and the copy inside the extended kit have the same SHA-256. The scan opened both copies and checked each of the 165 files, as well as all 26 kit files. These trees contain no standalone font files, Inter sidecar or full Inter font or table signatures. The kit lists pinned Slint registry archives as separately fetched inputs. Preparing Preview 7 creates a dependency source tree with the font and its sidecar. Obtain the separate full OFL text from the pinned Slint repository when redistributing that historical source. Newly assembled kits carry and stage the pinned OFL text during preparation. The retained Windows downstream source crate at `abcbb439` also had no hits or standalone fonts in its 183 files. [Preview 7 assets](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7) · [Extended workspace preparation](extended-workspace.md)

The whole pinned font and the complete unmodified `glyf`, `gvar`, and `name` table payloads each returned zero matches across 15 exact executables. The audit covered the eight integrated `8fb8fb9` Windows/Fedora executables, six optimized Preview 7 menu executables, and the stock Windows public consumer at `abcbb439`. The decoder-free scan detects intact bytes even when moved. The positive controls found all four signatures in a Windows executable built to include the actual font and found all three complete tables when copied in another order without the font container. The scope is limited to those exact byte sequences. It leaves compressed, subsetted, converted or otherwise changed fonts, system-loaded fonts, installers, and unmeasured targets open. No wasm or QNX binary was built. [Machine-readable audit](../research/release-licenses-inter-fallback.json) · [Integrated binary inventory](../research/release-licenses-8fb8fb9.json) · [Preview 7 menu inventory](../research/release-licenses-menu-release-4afdc7c.json)

### Redistribution

When distributing a prepared vendor tree that contains this asset, or any other artifact that ships the font, retain the Inter attribution and the full SIL Open Font License 1.1 text. The font stays under the OFL. Follow the OFL requirements for modified fonts and Reserved Font Names where applicable. Review each final application's included fonts, its installer and its separately distributed source. The font terms are independent of the application distributor's choice of Slint license. [Inter copyright notice](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/sharedfontique/Inter-VariableFont.ttf.license) · [SIL Open Font License text](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/OFL-1.1-RFN.txt)

### Replay the audit

Use Node 24, a tar executable on `PATH`, the retained audited build outputs, and the four Preview 7 downloads. Extract the kit separately and run its own `workspace.mjs fetch INPUTS` and `workspace.mjs prepare PREPARED INPUTS` commands. Preparation verifies the kit's expected source tree digest and runs offline after the inputs are fetched. Save the full pinned `OFL-1.1-RFN.txt` next to the local audit manifest. The auditor checks each archive, license and executable against its expected SHA-256 before reporting any matches. [Pinned full license text](https://raw.githubusercontent.com/slint-ui/slint/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/OFL-1.1-RFN.txt)

Build the positive control from the checked font under the prepared vendor directory. The fixture is development-only. Keep its executable local.

~~~powershell
$env:CHROVELLEAF_INTER_FONT = (Resolve-Path 'PREPARED/vendor/i-slint-common-1.19.1/sharedfontique/Inter-VariableFont.ttf').Path
rustc --edition 2021 -C opt-level=2 -C debuginfo=0 tools/release-licenses/inter-font-control.rs -o INTER_CONTROL.exe
node tools/release-licenses/inter-fallback.mjs LOCAL_INPUTS.json OUTPUT.json
~~~

Supply the following absolute paths in `LOCAL_INPUTS.json`. Each integrated and menu binary stays next to its `build-evidence.json` under the original profile directory. The two retained integrated overlay directories also provide their `sources/vendor` trees. The scanner checks the newest Windows binary against the public consumer build and native window receipts.

~~~json
{
  "registry": "INPUTS",
  "license": "OFL-1.1-RFN.txt",
  "preview": "PUBLIC_PREVIEW_DOWNLOADS",
  "prepared": "PREPARED",
  "integrated": "INTEGRATED_8FB8FB9_PROOF",
  "menu": {
    "x86_64-pc-windows-msvc": "WINDOWS_MENU_BUILD_ROOT",
    "x86_64-unknown-linux-gnu": "FEDORA_MENU_BUILD_ROOT"
  },
  "latest": {
    "archive": "ABCBB439_STOCK_CRATE",
    "binary": "ABCBB439_PUBLIC_API_EXE",
    "buildReceipt": "ABCBB439_BUILD_RECEIPT",
    "windowReceipt": "ABCBB439_NATIVE_WINDOW_RECEIPT"
  },
  "nativePositive": "INTER_CONTROL.exe"
}
~~~

The report uses zero-based offsets and `-1` for an absent sequence. Archive scans match each unpacked file individually, including the files within the bundled stock crate. The positive executable digest may vary with the Rust toolchain. The exact pinned font digest and the four required positive matches stay the same.

## Date locale and menu overlay follow-up

The feature audit uses the archive from main at `e07cde65513cdfda28ece83a0f1ad1345effab20`, after the date-locale and menu accessibility integrations. The locked package contained 156 members and had SHA-256 `11e34007eb02eb5d50e3c1bc16b0e6a4ad8f9a3f14b1d2996a6f6fb75b46a038`. [Date locale integration](https://github.com/recelilious/chrovelleaf/pull/112) · [Menu accessibility integration](https://github.com/recelilious/chrovelleaf/pull/109)

Use `--profile date-locale` for the build and pass the resulting directory to the inventory command. The build stages the existing locked `examples/date-locale-consumer` and enables `date-locale` through the fixture's runtime manifest. Its build dependency supplies `library_paths()`. Queue the Fedora WSLg build separately with `--backend wayland` and point `--checkout` at the matching Git checkout visible to Fedora. Generate a combined portable record from the two native inventories. Then prepare the menu overlay and produce the smaller feature receipt.

```powershell
node tools/release-licenses/record.mjs --output "$proof/date-locale-record.json" `
  "$proof/windows-inventory/inventory.json" "$proof/fedora-inventory/inventory.json"
node tools/native-semantics/prepare.mjs extended $archive "$proof/windows-menu-overlay" $candidate --menus
$tzdb = '<Cargo cache path to jiff-tzdb-1.0.0.crate>'
node tools/release-licenses/date-locale-evidence.mjs --verify-candidate --output "$proof/date-locale-receipt.json" `
  --record "$proof/date-locale-record.json" --tzdb $tzdb --overlay "$proof/windows-menu-overlay" `
  "$proof/windows-date-locale" "$proof/fedora-date-locale"
```

`--verify-candidate` requires one Windows x64 MSVC/winit build and one Linux x64/Wayland build. If either executable lacks the complete TZif payload or the CLDR sample label, the command names the affected build and exits unsuccessfully before writing the receipt. Omit the flag to generate a report of the supplied builds and their observed assets. The native inventory command remains available for general dependency and license reporting.

The receipt records the CLDR 48.2.0 subset and its Unicode-3.0 notice from the verified Chrovelleaf archive, including raw and line-ending-normalized SHA-256 values. The Windows-packaged subset has 6,979 bytes including CRLF line endings. Jiff 1.1.0, Jiff Core 1.1.0 and Jiff TZDB 1.0.0 appeared as runtime dependencies in both builds and each provided `COPYING`, `LICENSE-MIT` and `UNLICENSE`. The receipt checks the Jiff TZDB archive against the lock pin and reads its IANA release from `tzname.rs`. The IANA 2026f notice covers the public-domain data and identifies BSD-licensed files outside the bundled data. Keep the Unicode notice and applicable Jiff license files with a distribution using these assets. [Feature receipt](../research/release-licenses-date-locale-e07cde6.json) · [CLDR source and data contract](date-locale-contract.md#source-and-evidence) · [Jiff TZDB source](https://github.com/BurntSushi/jiff/blob/3b1bdf9d787e23ae840cf32e765caac32b7ad8ee/crates/jiff-tzdb/lib.rs) · [Pinned IANA notice](../tools/release-licenses/notices/iana-tzdb-2026f/LICENSE)

| Development preview | Compiled packages | Complete 207,040-byte TZif payload in executable | Hindi Saka month label in executable |
| --- | ---: | --- | --- |
| Windows x64 MSVC with winit | 251 | Byte-for-byte match | Present |
| Fedora WSLg x64 with Wayland | 342 | Byte-for-byte match | Present |

The menu preparation check uses the same archive and verifies the written MIT, Apache and Chromium notices in both pinned AccessKit adapter trees byte for byte. It verifies the Slint Inter font notice against the locked registry source record. This check covers prepared source and notice bytes. The CLDR binary check covers a representative label. Installer contents, preview behavior and further platforms require separate evidence. [Native semantics overlay](native-semantics.md)

## Windows drag source follow-up

The candidate is the source archive from main at `158bb4d6773fe4f7a3135e6640bc0d7d31ef7cd9`. The locked package contains 157 members and has SHA-256 `56b3f40c5e9181ea1b084ee439688e141926b9d0718e3bcd72de06668c7cd95a`. The optional `windows-drag-source` feature is enabled by the Transfer fixture on Windows. [Windows drag source integration](https://github.com/recelilious/chrovelleaf/pull/126)

Use the matching candidate checkout and the Windows development shell. The audit builds the fixture's drag-enabled executable with its existing lock, inspects PE imports, and copies the registry notices using the package checksums. Use the archive's own manifest to check the default feature graph.

```powershell
node tools/release-licenses/build.mjs --archive $archive --checkout $candidate `
  --output "$proof/windows-drag-source" --profile windows-drag-source
node tools/release-licenses/inventory.mjs --output "$proof/windows-drag-inventory" "$proof/windows-drag-source"
node tools/release-licenses/record.mjs --output "$proof/windows-drag-record.json" `
  "$proof/windows-drag-inventory/inventory.json"
cargo metadata --locked --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc `
  --manifest-path "$proof/windows-drag-source/sources/chrovelleaf-0.1.0/Cargo.toml"
```

The archived package's default graph resolved Chrovelleaf alone with zero dependency edges. The external Transfer development build used x64 MSVC, winit and Slint's software renderer. Its graph contained 248 compiled packages, including 178 with a runtime role. The archived Chrovelleaf runtime enabled `windows-drag-source` and resolved `windows` 0.62.2 as its sole direct runtime dependency. Cargo's compiled binding features included `Win32_System_Ole`, `Win32_UI_Shell` and `Win32_UI_Shell_Common`. The preview's PE imports included `ole32.dll` and `shell32.dll`.

The `windows` runtime binding came from revision `32c3144490c016fe496a0aed769bce60987a2e9d` and declared `MIT OR Apache-2.0`. The audit retained `license-mit` and `license-apache-2.0` from its checksum-verified registry archive. The repeatable receipt records the entire compiled graph, notice hashes, OS imports and five legacy manifest entries that still require manual review. [Windows drag license receipt](../research/release-licenses-windows-drag-158bb4d.json) · [Pinned MIT text](https://raw.githubusercontent.com/microsoft/windows-rs/32c3144490c016fe496a0aed769bce60987a2e9d/license-mit) · [Packaged Apache text](https://docs.rs/crate/windows/0.62.2/source/license-apache-2.0)

The source preview consists of the `.crate`. The executable and extracted notices remain local audit evidence. The check covers archive contents, compilation and PE imports. The desktop drag observations are recorded separately. [Windows drag behavior](transfer.md#outgoing-windows-drag)

## Wayland file drop follow-up

This audit uses the source archive from main at `c97977e30b3c175cc504c36f785b40412d8e37db`, after the Wayland file drop integration. The locked package contained 158 members and had SHA-256 `de58f1b544b785b0157cee38261e15259118cde6fc490085c322ab8e3f810890`. The external Transfer build enables `wayland,wayland-file-drop` on Fedora. [Wayland file drop integration](https://github.com/recelilious/chrovelleaf/pull/137)

Run the offline build in the Fedora build slot and the loader probe in the session slot. The probe runs the archived executable in the existing private Weston fixture. It uses the process loader trace to identify system libwayland, then records the installed RPM and copies the RPM's license files into the local evidence directory. The Cargo receipt continues to record the direct ELF `DT_NEEDED` list.

```powershell
$main = '<main-checkout>'
$worktree = '<audit-tools-worktree>'
$paths = @'
set -e
proof="<Linux path to the local candidate proof directory>"
archive="<Linux path to the retained .crate>"
candidate="<Linux path to the matching checkout>"
'@
$build = @'
node tools/release-licenses/build.mjs --archive "$archive" --checkout "$candidate" \
  --output "$proof/fedora-wayland-drop" --profile wayland-file-drop --backend wayland
node tools/release-licenses/inventory.mjs --output "$proof/fedora-inventory" "$proof/fedora-wayland-drop"
node tools/release-licenses/record.mjs --output "$proof/fedora-record.json" "$proof/fedora-inventory/inventory.json"
'@
& "$main/tools/with-linux.ps1" -BuildOnly -Worktree $worktree -Command ("$paths`n$build")
if ($LASTEXITCODE) { throw 'Fedora build or inventory failed' }
$probe = 'node tools/release-licenses/wayland-drop-evidence.mjs "$proof/fedora-wayland-drop" "$proof/native-loader"'
& "$main/tools/with-linux.ps1" -Worktree $worktree -Command ("$paths`n$probe")
```

The archived crate's default Fedora graph resolved Chrovelleaf with zero dependency edges. The external development build contained 339 compiled packages, of which 260 had a runtime role. Its archived Chrovelleaf dependency enabled `wayland-file-drop` and resolved `wayland-client` 0.31.15 as its sole direct runtime dependency. The compiled binding had the `system` and `dlopen` features. The registry crate from revision `05196740da57e41b60a9e9f8e35079e9bd29b89a` declared MIT and contained the verified `LICENSE.txt`. The portable Cargo receipt includes the compiled package roles, notice hashes and direct ELF imports. [Wayland drop Cargo receipt](../research/release-licenses-wayland-drop-c97977e.json)

On Fedora 44, the archived example's recipient ran on the private Weston/Pixman display and copied two unique file paths from the GTK source. Its loader trace recorded `libwayland-client.so.0` loading at runtime. The library was absent from the executable's direct ELF `DT_NEEDED` list. The installed MIT-licensed `libwayland-client-1.26.0-1.fc44` RPM supplied `libwayland-client.so.0.26.0` and its `COPYING` file. The native receipt identifies the same executable digest as the Cargo receipt and records the installed library and notice digests. [Native loader receipt](../research/release-licenses-wayland-drop-native-c97977e.json)

The source preview consists of the `.crate`. The development executable, loader traces and installed RPM notice bytes remain local evidence. The loader check covers this Fedora installation and the private compositor. The projected WSLg display and other desktop compositors require separate evidence. [Wayland file drop verification](transfer.md#incoming-wayland-files)

## Serde registry refresh

The online package check for the integration snapshot at `06e3b93` flagged three yanked releases. The 23 affected Cargo lockfiles now select 1.0.230 for all three packages. The date-locale test consumer also pins that version for its fixture. Historical license inventories describe the executables built at their recorded revisions.

| Package | SHA-256 of the verified 1.0.230 registry archive |
| --- | --- |
| [serde](https://crates.io/crates/serde/1.0.230) | `8437a8b4601ee770ce0c773480d21c760ee62f8fd64acfa662c4ab70a984f7a9` |
| [serde_core](https://crates.io/crates/serde_core/1.0.230) | `10d1b8f4d9b0d838d1d99669695e4f1624eee663c864b8082bf19e9ee97d9d28` |
| [serde_derive](https://crates.io/crates/serde_derive/1.0.230) | `b0ae7ca74a3d1f19b1f0505dd53c9be96d8f4b54175516764124da7422cfb85e` |

For each package, the 1.0.229 and 1.0.230 archives matched the registry checksums. All six manifests declare `MIT OR Apache-2.0`, matching the registry records. All six copies of each license file were byte-identical. The three replacement archives identify the same source revision. [Source at 0233d41](https://github.com/serde-rs/serde/tree/0233d417233589e5429d6235cacdb93d738d543a)

## Release lock refresh and optional profile review

The crates.io registry lists `pin-project-lite` 0.2.18 as yanked and 0.2.19 as available. The root lock and each independent example and development-tool lock resolve 0.2.19. The replacement registry archive has SHA-256 `f120c8d5021b34abd2f2ffd7ee96687cbcd6c54a3e68d86b6169f4a5cd480ffe` and records upstream revision `84b4841c36fc562b54b8c4be8f31d741cf20dc83`. The registry and package both declare `Apache-2.0 OR MIT`. Both verified archives contained byte-identical `LICENSE-APACHE` and `LICENSE-MIT` files. Their SHA-256 values are `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` and `23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3`, respectively. The earlier binary receipts retain the versions observed for their respective source revisions. [Crates.io version record](https://crates.io/crates/pin-project-lite/0.2.19) · [Pinned source](https://github.com/taiki-e/pin-project-lite/tree/84b4841c36fc562b54b8c4be8f31d741cf20dc83)

| Optional profile | Locked dependency and notice review |
| --- | --- |
| `overlay-exit-paint` | The Windows and Linux Wayland consumer graphs resolved the same package sources as the respective stock consumers. The feature adds a direct runtime reference to Slint 1.19.1, whose license files matched the existing receipt. The capture code samples the host's runtime window, and the archive audit accounts for the added Chrovelleaf source. |
| `windows-drop-target` | The Windows drop-target and drag-source Transfer graphs resolved the same package sources. The drop target directly references `windows` and `windows-core` 0.62.2, both already covered by the drag-source receipt with `MIT OR Apache-2.0` and matching license files. |

This comparison covers resolved Cargo sources and archive membership. Review a final application's imports, bundled resources and chosen Slint terms using its own distribution configuration. [Overlay capture](overlays.md#retained-exit-paint) · [Windows drop target](transfer.md#incoming-windows-files) · [Windows drag receipt](../research/release-licenses-windows-drag-158bb4d.json)

## X11 drag source follow-up

The audit uses the 161-member Fedora Cargo archive retained for pull request #158's merged head `d6772cbf0c8fa9758d588737ff46bd9fa6f38406`. Its SHA-256 is `983919a024483c26fa21b6324734ccb5a9b66502fcb09ce6540b43582d8f684e`. Use a separate checkout of that revision for the fixture and the source inventory. Build the external Transfer fixture with `x11,x11-drag-source` on Fedora. [X11 drag source integration](https://github.com/recelilious/chrovelleaf/pull/158)

Queue the build and license collection in the Fedora build slot. Run the loader probe separately in the session slot. The private Xvfb fixture verifies the running executable digest, X11 socket connection and rendered frame. The probe records the X11 libraries initialized by that process, their owning RPMs and the Fedora license file digests. The Cargo receipt records each compiled package's runtime or build roles, its verified registry notices and the executable's direct ELF imports.

```powershell
$main = '<main-checkout>'
$worktree = '<audit-tools-worktree>'
$paths = @'
set -e
proof="<Linux path to the local candidate proof directory>"
archive="<Linux path to the retained .crate>"
candidate="<Linux path to the matching checkout>"
'@
$build = @'
export PATH="$HOME/.cargo/bin:$PATH"
node tools/release-licenses/build.mjs --archive "$archive" --checkout "$candidate" \
  --output "$proof/fedora-x11-drag" --profile x11-drag-source --backend x11
node tools/release-licenses/inventory.mjs --output "$proof/fedora-inventory" "$proof/fedora-x11-drag"
node tools/release-licenses/record.mjs --output "$proof/fedora-record.json" "$proof/fedora-inventory/inventory.json"
cargo metadata --locked --offline --format-version 1 \
  --filter-platform "$(rustc -vV | sed -n 's/^host: //p')" \
  --manifest-path "$proof/fedora-x11-drag/sources/chrovelleaf-0.1.0/Cargo.toml" > "$proof/fedora-default-metadata.json"
'@
& "$main/tools/with-linux.ps1" -BuildOnly -Worktree $worktree -Command ("$paths`n$build")
if ($LASTEXITCODE) { throw 'Fedora build or inventory failed' }
$probe = 'node tools/release-licenses/x11-drag-evidence.mjs "$proof/fedora-x11-drag" "$proof/native-loader"'
& "$main/tools/with-linux.ps1" -Worktree $worktree -Command ("$paths`n$probe")
if ($LASTEXITCODE) { throw 'Fedora X11 loader probe failed' }
```

The default archived crate resolved zero dependency edges. The Fedora 44 development build targeted `x86_64-unknown-linux-gnu` with Rust and Cargo 1.96.0. It compiled 309 packages, including 235 with a runtime role and 227 with a build role. No compiled package was unclassified. Chrovelleaf's sole direct runtime dependency with `x11-drag-source` enabled was `x11rb` 0.13.2, which depends on `x11rb-protocol` 0.13.2. Cargo produced both host and target artifacts for these two packages. [X11 drag Cargo receipt](../research/release-licenses-x11-drag-d6772cb.json)

Both X11 registry sources declare `MIT OR Apache-2.0` at revision `1b73245acc5dce4c4987c80dd7589e7b60af3532`. The checksum-verified `LICENSE-APACHE` and `LICENSE-MIT` files match the previous Fedora Wayland drop receipt. The audit verified 608 notice and toolchain file digests and retains five legacy manifest entries for manual review. [Packaged x11rb sources](https://docs.rs/crate/x11rb/0.13.2/source/) · [Packaged x11rb-protocol sources](https://docs.rs/crate/x11rb-protocol/0.13.2/source/) · [Wayland drop Cargo receipt](../research/release-licenses-wayland-drop-c97977e.json)

The same executable opened a window and rendered a software frame on Fedora's private X.Org Xvfb 21.1.26 server. Its process initialized 12 X11-related shared libraries. The loader recorded explicit runtime loads of `libX11.so.6`, `libX11-xcb.so.1`, `libXcursor.so.1`, `libXi.so.6` and `libxkbcommon-x11.so.0`. Direct ELF imports were the dynamic loader, libc, Fontconfig, libgcc and libm. The native receipt records each library's owning RPM, source RPM and declared license. Nine distinct notice files cover the 12 observed libraries. Fedora supplies the `libX11` and `libX11-xcb` notice through `libX11-common` and the `libxkbcommon-x11` notice through `libxkbcommon`. The receipt identifies the installed provider and digest for each file. [X11 drag native loader receipt](../research/release-licenses-x11-drag-native-d6772cb.json)

The source preview consists of the `.crate`. The development executable, loader trace and RPM notice bytes stay in local audit storage. This loader probe covers startup on one Fedora Xvfb installation. The transfer verification covers the observed drag behavior on Xvfb and projected XWayland. [Outgoing X11 transfer verification](transfer.md#outgoing-x11-drag)

## Default localized menu follow-up

Use the 163-member archive retained for the merged head of #173, `8add4da4b1996483ddcd80c93030391458994726`. Its SHA-256 is `cd5989a73b0250c413d69a1740715b45cb53e0088dd23c2a7d031582ec642bb2`. The candidate checkout supplies the `menu-model-consumer` lockfile, build script and Slint UI. The audit replaces the staged entry point with an offscreen probe and gives each profile its own manifest and build output. The application exercises the public `MenuLogic` callbacks through a Slint window adapter. [Default menu integration](https://github.com/recelilious/chrovelleaf/pull/173)

The default runtime profile installs Chrovelleaf's adapter with Cargo defaults. The Rust fallback installs the same adapter with defaults disabled. The build-only profile brings Chrovelleaf in through `build.rs` with defaults disabled and installs a host-supplied lowercase callback in Slint. The host build dependency opts out in all three profiles. Optional registry entries can be pruned during staging, and every retained registry pin comes from the candidate lockfile. All measured builds use the effective lock with `--locked --offline`.

From a Windows development shell with `dumpbin` on `PATH`, set `$proof`, `$archive` and `$candidate` as above and run the following commands.

```powershell
$profiles = @('menu-default', 'menu-rust-fallback', 'menu-build-only')
foreach ($profile in $profiles) {
  node tools/release-licenses/build.mjs --archive $archive --checkout $candidate `
    --output "$proof/$profile" --profile $profile
  if ($LASTEXITCODE) { throw "Menu build failed for $profile" }
}
$builds = $profiles | ForEach-Object { "$proof/$_" }
node tools/release-licenses/inventory.mjs --output "$proof/windows-inventory" @builds
if ($LASTEXITCODE) { throw 'Menu license inventory failed' }
node tools/release-licenses/menu-evidence.mjs $proof "$proof/windows-inventory" "$proof/menu-receipt.json"
if ($LASTEXITCODE) { throw 'Menu evidence check failed' }
```

The Windows x64 MSVC development builds used Rust and Cargo 1.96.0. Cargo reported the following package counts. Runtime and build roles can overlap.

| Profile | Compiled | Runtime | Build | Chrovelleaf target features |
| --- | ---: | ---: | ---: | --- |
| Default localized adapter | 226 | 105 | 198 | `default`, `menu-locale` |
| Rust lowercase fallback | 219 | 96 | 198 | None |
| Build-only with a host callback | 219 | 95 | 198 | Host artifact only |

The default added seven compiled registry packages to this fixture. It also gave `serde` and `serde_core` a runtime role, while the opt-out profiles compiled both for the host. Slint continued to use its own ICU dependencies in all three profiles. The menu receipt records 32 scoped package sources and 55 verified notice files. The full inventory, including four legacy license expressions outside that scope, stays local. [Cargo and menu data receipt](../research/release-licenses-menu-default-8add4da.json)

The default adapter passed 12 cases covering canonical normalization, accents, Turkish and Swedish distinctions, punctuation and UTF-16 windows with supplementary characters. Both lowercase configurations passed the corresponding fallback expectations. The full 975,852-byte menu collation blob occurred in the default executable. Both fallback executables were checked for the same blob and returned no match. The retained source archive includes the data and the combined Unicode-3.0 notice for ICU `release-79.1rc` and CLDR 49.0.0. Keep the archive notice with the source and with downstream distributions that embed these tables. [Menu matching contract](menus-contract.md)

These receipts cover offscreen Windows execution and development builds. Linux, macOS, and release-profile linking require separate evidence for those targets.

## Optimized menu binaries on Windows and Fedora

Use the preview.7 archive from the [release verification](release-verification.md) and its exact source checkout. On each build host, run the three menu profiles above with `--release`. Pass the same `--cache DIRECTORY` to successive builds on that host to reuse Cargo intermediates. Each build still needs its own fresh output directory. Run the inventory tool on that host with `--output PROOF/inventory`, then run `menu-evidence.mjs PROOF PROOF/inventory PROOF/release-receipt.json --bind-inventory`. The latter executes the three binaries and verifies the full collation data, named menu outcomes, package roles and retained notices.

For the cross-host comparison, copy each host's `release-receipt.json`, `menu-default/metadata.json` and `inventory/inventory.json` into the corresponding proof directory on the comparison machine. The following command reads the archive and both directories. It checks the target triples, optimized profile, inspected executable identities, feature selection, notice digest and complete case results against the retained behavioral baseline. The output records the import-table or ELF dependencies observed by each host.

```sh
node tools/release-licenses/compare-menu-release.mjs candidate.crate windows-proof fedora-proof
```

The six release executables came from preview.7 source archive `d57d3dbb4520e15d6d9bfbecf24e449068bee079ba668a46f92c4075fc240ee7`. Each passed the twelve expected matching cases through the public Slint callback. On both hosts, only the default localized executable contained the full 975,852-byte collation file. The extracted archive and the inventory contained the same 29,802-byte Unicode notice. The two host inventories each preserved 32 scoped package notice records. [Machine-readable result](../research/release-licenses-menu-release-4afdc7c.json)

| Target | Profile | Compiled packages | Runtime | Build |
| --- | --- | ---: | ---: | ---: |
| Windows MSVC x64 | Default localized | 226 | 105 | 198 |
| Windows MSVC x64 | Rust fallback | 219 | 96 | 198 |
| Windows MSVC x64 | Build dependency only | 219 | 95 | 198 |
| Fedora GNU x86_64 | Default localized | 221 | 102 | 192 |
| Fedora GNU x86_64 | Rust fallback | 214 | 93 | 192 |
| Fedora GNU x86_64 | Build dependency only | 214 | 92 | 192 |

A package may contribute to both the runtime and the build. Each Windows PE import table contained 15 recorded names, including VCRUNTIME140 and Universal CRT API sets. Each Fedora ELF had five direct NEEDED entries for the dynamic loader, libc, Fontconfig, libgcc and libm. Independent native replays checked all six executables. Four entries in each full inventory retain their manual-review flags for legacy slash-separated manifest licenses: quick-error, rustc-hash, unicode-vo and version_check. The runtime fixture used the offscreen backend. macOS linking and the final distributor's choice of application features and binary license require separate evidence.

### Review of the four legacy manifest declarations

Both optimized menu inventories flagged the same four registry packages. Each published archive contains an explicit choice of MIT or Apache-2.0 and both license files. The table identifies the source of that choice. Cargo documents slash notation as deprecated. [Cargo manifest reference](https://doc.rust-lang.org/cargo/reference/manifest.html#the-license-and-license-file-fields)

| Package | Original declaration | Grant in the locked source |
| --- | --- | --- |
| quick-error 2.0.1 | `MIT/Apache-2.0` | [README.rst, lines 51–56](https://github.com/tailhook/quick-error/blob/25ab982bb0c43130ae48485151f4a232eeab7d0c/README.rst#L51-L56) |
| rustc-hash 1.1.0 | `Apache-2.0/MIT` | [Library source header, lines 5–9](https://github.com/rust-lang-nursery/rustc-hash/blob/6fc9a706a9312ee801c7e77ca06c0782fa9eadef/src/lib.rs#L5-L9) |
| unicode-vo 0.1.0 | `MIT/Apache-2.0` | [README.md, lines 18–25](https://github.com/RazrFalcon/unicode-vo/blob/f163f6cc40436cf793742607048273fbb8834fbd/README.md#L18-L25) |
| version_check 0.9.5 | `MIT/Apache-2.0` | [README.md, lines 77–80](https://github.com/SergioBenitez/version_check/blob/d77ef9f27cc336719b2d839d09ee6635dd22f758/README.md#L77-L80) |

The reviewed expression for those four archives is `MIT OR Apache-2.0`. The original inventory flags, manifest spelling and both notices are preserved. The review binds the archive, author-provided grant and notice digests to the two retained host inventories. [Machine-readable review](../research/release-licenses-menu-legacy-4afdc7c.json)

Replay against either retained native proof directory and the directory containing the four published `.crate` files under Cargo's registry cache.

```text
node tools/release-licenses/legacy-menu-notices.mjs PROOF_DIRECTORY REGISTRY_CACHE_DIRECTORY
```

## Wayland window title parser

The Wayland consumer reaches `owned_ttf_parser` through Winit 0.30.13, `sctk-adwaita` 0.10.1 and `ab_glyph`. The Windows and XWayland runtime graphs for this application omit both font packages. The source crate's own lock omits them too. The refreshed locks select `owned_ttf_parser` 0.25.3 and its compatible caller `ab_glyph` 0.2.33. The earlier `ab_glyph` 0.2.32 fails to compile with parser 0.25.3 because it reads a field that became private. The updated caller uses the new accessor and owning conversion in `FontVec`. The title renderer calls the borrowed `FontRef::try_from_slice` for both the selected system font and its bundled fallback. The borrowed parser and glyph layout are unchanged by the pair update. [Title renderer](https://github.com/PolyMeilex/sctk-adwaita/blob/d5f343c45c04d4a026db57f76760819b7325db00/src/title/ab_glyph_renderer.rs#L152-L194) · [Current parser source](https://github.com/alexheretic/owned-ttf-parser/blob/74ba37b4fedac573f78982e83ed434c9121a82fe/src/preparse.rs) · [Updated caller source](https://github.com/alexheretic/ab-glyph/blob/91b8e46a772ee99fc05427eb9f45b4a8a7a674c3/glyph/src/ttfp.rs)

Both upstream packages still declare Apache-2.0. The four compared registry archives retain the same `LICENSE` SHA-256, `a6cba85bc92e0cff7a450b1d873c0eaa2e9fc96bf472df0247a26bec77bf3ff9`. Preserve the corresponding license and attribution in a binary distribution that includes them. Earlier inventories keep the package versions and notices compiled from their own locks.

### Packaged consumer recovery

Do the first dependency resolution or fetch with registry access. A new offline Cargo cache cannot resolve packages it has never fetched, and a cache that only holds yanked `owned_ttf_parser` 0.25.1 cannot choose it for a fresh lock. The reviewed Slint 1.19.1 Wayland pair is `ab_glyph` 0.2.33 with `owned_ttf_parser` 0.25.3. Updating the parser alone leaves `ab_glyph` 0.2.32 unable to compile because it still uses the old field API.

From an existing application workspace with the old lock, use a connected shell for the targeted updates and fetch. Pass your extended workspace's `--config` to each Cargo command if you use that kit. Keep the original lock with any retained historical build.

~~~sh
cargo update -p ab_glyph --precise 0.2.33
cargo update -p owned_ttf_parser --precise 0.25.3
cargo fetch --locked --target x86_64-unknown-linux-gnu
cargo build --locked --offline
~~~

Use your own native target and the same application package, backend and features on subsequent builds. For a new extended workspace, follow its normal initial preparation and `resolve` workflow before locked offline builds. [Extended workspace setup](extended-workspace.md)

### Reproduce the visible comparison

Use the same retained Cargo archive for both samples. Extract it into an empty test directory and run `node tools/font-parser-adoption/stage.mjs <test-directory>` from the checked-out fixture revision. The staged application imports the archived Chrovelleaf library and uses the ordinary TextField and SearchField. The title and field values contain accented Latin, Greek and Cyrillic text.

In the staged `fixture` directory, use one copy of the consumer lock for each build. The historical lock comes from `b6df463c:examples/text-fields/Cargo.lock`. After its connected locked fetch, build with `cargo build --locked --offline --no-default-features --features wayland`. Keep the first executable before replacing the staged lock with the refreshed `examples/text-fields/Cargo.lock`. Repeat the fetch and build. Both samples use the same source and settings.

Under the project desktop guard, run each executable through `tools/linux/smoke.py --require-exit --require-live-frame` on Wayland. Set `CHROVELLEAF_FONT_PROBE_IMAGE` to a new path, `SLINT_SCALE_FACTOR=1` and `SLINT_BACKEND=winit-software`. The fixture records little-endian width and height followed by the live Slint client's RGBA pixels. Compare the two byte streams with `cmp`. The Wayland trace records the compositor frame callback and native window title. The client snapshot covers the text controls. Title decoration and font selection are checked through the Wayland trace and the title renderer's `fc-match` observation.

If the WSLg Wayland compositor is unstable, a visible nested Weston session can exercise the same Wayland client and title renderer. Use the project desktop guard and run both samples with the same backend, output size, scale and system font. For example, open Weston 15 on XWayland with `weston --backend=x11 --renderer=pixman --no-config --width=1152 --height=900 --socket=font-parser --idle-time=0`. Connect the fixture to `WAYLAND_DISPLAY=font-parser` with `DISPLAY` unset and `WAYLAND_DEBUG=client`. Check for a configured `xdg_toplevel`, a `wl_shm` buffer commit, the compositor's frame callback and the title decoration subsurfaces. Run the two applications sequentially against that same compositor.

### Audit the packaged builds

Use the existing release-license commands with the verified source archive and its exact checkout. Run the first locked fetch before invoking the audit. On Windows, use `--backend winit` for the native consumer. On Fedora, use `--backend wayland` to include the title renderer's font dependencies.

~~~text
node tools/release-licenses/build.mjs --archive CRATE --checkout CHECKOUT --output BUILD_PROOF --cache BUILD_CACHE --profile consumer --backend wayland
node tools/release-licenses/inventory.mjs --output INVENTORY BUILD_PROOF
~~~

Compare the target-specific normal graph with `cargo tree --locked --offline --target TARGET --no-default-features --features BACKEND --edges normal`. Use `wayland` and `x11` for the Linux targets and `winit` for Windows. The inventory assigns `ab_glyph` and `owned_ttf_parser` to the Wayland runtime and hashes the unchanged license from each exact registry archive. The Windows native build omits them. The tested source and binary hashes are in the [font parser receipt](../research/release-licenses-font-parser-e4a39ec0.json).

The `e4a39ec0` comparison used Fedora 44 with Weston 15.0.1 nested in a visible WSLg XWayland window after the WSLg compositor crashed during the decorated direct Wayland run. The 800 × 680 client frames matched exactly. The 350 × 24 RGB crops of the title text matched after aligning each crop to its window origin. Both runs selected the same system Adwaita Sans font. An independent check of that exact font produced matching glyph metrics and raster bytes with both parser pairs. Windows and a separate stock XWayland application both rendered with winit/software and exited successfully. The ordinary and extended applications rebuilt from their locks offline after connected setup. Physical Linux and macOS were outside the test scope.

A separate frameless stock client passed directly on the projected WSLg Wayland socket with the same archive and refreshed lock. To replay it, add `app.set_frameless(true);` immediately before the title value assignment in the staged `fixture/src/main.rs`, use the refreshed lock, and repeat the Wayland build and guarded smoke command above. It configured its `xdg_toplevel`, committed a `wl_shm` buffer, received a compositor frame callback and exited successfully. Its 800 × 680 client frame matched both nested client frames exactly. The title-bar comparison remains the decorated nested Weston test.
