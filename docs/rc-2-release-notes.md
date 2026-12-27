**Chrovelleaf RC2** fixes keyboard navigation in Windows applications that clear focus from a custom control beside a NumberField. Existing RC1 imports, callbacks and Cargo features are unchanged. Chrovelleaf runs natively with Rust, Slint and winit.

[Build your first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Explore 137 imports](https://recelilious.github.io/chrovelleaf/components/) · [Checksums and test results](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-2.md#frozen-candidate)

## What changed

- **Reverse Tab traversal.** If the host saves and clears a sibling's focus, Shift+Tab now passes an intervening decorative image and returns to the preceding eligible control. RC1 could jump to the last control in the window. Keep calling `remember_before_clear()` immediately before clearing the scope. [NumberField integration](https://github.com/recelilious/chrovelleaf/blob/v0.1.0-rc.2/docs/numberfield-stock-tab.md#rc2-regression-with-a-decorative-image)
- **Windows file drops.** The [two-zone guide](https://github.com/recelilious/chrovelleaf/blob/v0.1.0-rc.2/docs/transfer.md#incoming-windows-files) shows how to route incoming files using the pointer position and reject a disabled destination. Enable `windows-drop-target` separately from `windows-host`.
- **Choosing a runtime.** The [comparison](https://github.com/recelilious/chrovelleaf/blob/v0.1.0-rc.2/docs/build.md#choose-a-runtime) explains the differences in undo, modal accessibility, clipped ActionBar buttons and table cell lookup.

## Install or upgrade from RC1

Use Rust 1.95 or newer and Slint 1.19.1. Download the [stock crate](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/chrovelleaf-0.1.0-rc.2.crate) for most applications. Choose the [extended source bundle](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/chrovelleaf-extended-0.1.0-rc.2-v1.tar.gz) for one-step replacement undo or extended native accessibility. Follow its README in a fresh workspace.

Verify the download against [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/SHA256SUMS) before extraction. The [source audit](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/source-audit.json) records the stock files and their origins. This pre-release is available on GitHub only.

Unpack the stock crate beside your application. Update the path and exact version in Cargo. Keep the build and runtime dependencies on the same copy. Your `@chrovelleaf` imports and `library_paths()` registration stay the same.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.0-rc.2", version = "=0.1.0-rc.2", default-features = false }
slint-build = "=1.19.1"
```

## Platform support

| Platform | Status | Verification |
| --- | --- | --- |
| Windows 11 x64 | Supported | Stock and extended native windows passed. The Rust 1.95 tutorial passed Tab and Space activation. |
| Linux | Beta | Both profiles passed on Fedora 44 through WSLg Wayland and XWayland. Physical Linux desktops remain unverified. |
| macOS | Unsupported | Earlier compilation checks only. |

Six clean downstream applications rendered 20 pages, mounted 136 visual controls and verified the Collection model using software rendering. Exact pixel parity and high-refresh timing remain separate checks.

[Tagged source](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-rc.2) · [Changes since RC1](https://github.com/recelilious/chrovelleaf/compare/v0.1.0-rc.1...v0.1.0-rc.2) · [Licensing and attribution](https://github.com/recelilious/chrovelleaf/blob/v0.1.0-rc.2/docs/distribution.md) · [Report a regression](https://github.com/recelilious/chrovelleaf/issues/new)
