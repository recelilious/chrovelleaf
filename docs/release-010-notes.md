**Chrovelleaf 0.1.0** is the first stable release of this native Spectrum 2 control library for Rust, Slint and winit. Use 137 imports in your own Slint application without a browser or JavaScript runtime.

[Quick start](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Components](https://recelilious.github.io/chrovelleaf/components/) · [Agent guide](https://recelilious.github.io/chrovelleaf/agents/) · [Validation and known limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010.md)

## Choose your download

Use Rust 1.95 or newer with Slint 1.19.1. Install from the GitHub assets below using a local Cargo path. Download [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/SHA256SUMS) and check your archive before extraction. Some early previews used identical filenames. Match the hash to this release.

- **chrovelleaf-0.1.0.crate** contains the library for a local path dependency. Keep the existing `@chrovelleaf` import and `chrovelleaf::library_paths()` build setup.
- **chrovelleaf-extended-0.1.0-v1.tar.gz** contains the stock crate, workspace preparation tools and a manifest for 12 pinned source inputs. Supply those inputs separately. Use this profile for Windows table header queries, provider isolation in dialogs and single-step replacement undo.
- **source-audit.json** records the source revision and packaged file hashes.

The frozen archive retains the previous public documentation links. Use the [0.1.0 first-window guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) for the matching path and checksum.

## Changes since RC2

Shift+Tab can cross decorative paths and return to a field inside a scrollable viewport after an explicit focus clear. Extended TableView exposes realized row and column headers through Windows UI Automation. Update the Cargo path and version to `=0.1.0`. Existing Slint imports, signatures and Cargo features remain compatible with RC2.

## Platform support

Windows 11 x64 is supported. Linux is Beta, with native Wayland and X11 clients tested on Fedora 44 through WSLg and XWayland. Physical Linux desktops were unavailable. macOS is unsupported and has earlier compile checks only. All six stock and extended client runs used software rendering.

[Source](https://github.com/recelilious/chrovelleaf/tree/3c5a87da4c948e0526312185ce010a08a9eae4ac) · [Licensing and attribution](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/distribution.md)

Chrovelleaf is an independent implementation. Adobe does not sponsor or endorse it.
