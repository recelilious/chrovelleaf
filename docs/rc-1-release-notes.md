**Chrovelleaf RC1** is the first release candidate for the native Rust and Slint library. It keeps the Beta 2 import contract and adds finer control over undo, table editing and keyboard focus. Your app runs on winit without a browser or JavaScript runtime.

**[Build your first window](https://recelilious.github.io/chrovelleaf/guides/first-window/)** · [Browse 137 imports](https://recelilious.github.io/chrovelleaf/components/) · [Verification and checksums](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-1.md#frozen-candidate)

## Which file should I download?

- **Most applications** can use [chrovelleaf-0.1.0-rc.1.crate](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/chrovelleaf-0.1.0-rc.1.crate) with stock Slint 1.19.1. Start with Rust 1.95 or newer. [Installation guide](https://github.com/recelilious/chrovelleaf/blob/main/docs/build.md#use-the-release-archive)
- **For one-step replacement undo or extended accessibility**, choose [chrovelleaf-extended-0.1.0-rc.1-v1.tar.gz](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/chrovelleaf-extended-0.1.0-rc.1-v1.tar.gz). Follow its README to prepare the matching Slint and AccessKit sources in a fresh workspace.

Both downloads contain source code. Check your file against [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/SHA256SUMS) before extracting it. [source-audit.json](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/source-audit.json) lists the stock files and their origins. This pre-release is distributed through GitHub only.

## Upgrading from Beta 2

Keep the `@chrovelleaf` import and `library_paths()` registration. Replace the local directory and exact version in your Cargo manifest. Keep build and runtime dependencies on the same copy. The following assumes the stock crate is unpacked beside your app.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.0-rc.1", version = "=0.1.0-rc.1", default-features = false }
slint-build = "=1.19.1"
```

- **Text editing.** In the extended workspace, Undo restores the replaced text and selection direction in one step. Redo puts the caret after the replacement. Stock Slint still takes two steps. [History examples](https://github.com/recelilious/chrovelleaf/blob/main/docs/text-fields-verification.md#selection-replacement-history)
- **TableView.** Set `notify-on-fine-escape: false` to discard a draft and restore focus on Escape without firing `edit-canceled` for fine-pointer input. Explicit Cancel still notifies. Existing applications retain the original default. [Table behavior](https://github.com/recelilious/chrovelleaf/blob/main/docs/tables-verification.md#editor-cancellation-regression)
- **NumberField.** If a host explicitly clears a focused sibling, call `remember_before_clear()` on the Windows Tab handle just before clearing the scope. Tab and Shift+Tab can then resume from that sibling. [Integration example](https://github.com/recelilious/chrovelleaf/blob/main/docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling)

## Platform support and verification

| Platform | Status | Evidence |
| --- | --- | --- |
| Windows 11 x64 | Supported | Stock and extended applications presented live software-rendered windows. All 72 targeted NumberField desktop observations matched the reference. |
| Linux | Beta | Both profiles passed on Fedora 44 under WSLg Wayland and XWayland. Physical Linux desktops remain unverified. |
| macOS | Unsupported | Earlier compile checks only. |

Six clean downstream applications imported all 137 names, rendered 20 pages, mounted 136 visual instances and verified the Collection model. RC1 retains the Beta 2 API baseline. Pixel parity and high-refresh performance remain separate validation work.

If you find a regression, [open an issue](https://github.com/recelilious/chrovelleaf/issues/new) with the profile, platform, renderer, input sequence and a minimal Slint example.

[Tagged source](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-rc.1) · [Changes since Beta 2](https://github.com/recelilious/chrovelleaf/compare/v0.1.0-beta.2...v0.1.0-rc.1) · [License and attribution](https://github.com/recelilious/chrovelleaf/blob/v0.1.0-rc.1/docs/distribution.md)
