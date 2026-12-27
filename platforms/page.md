# Platform support · Chrovelleaf RC2

https://recelilious.github.io/chrovelleaf/platforms/

Use RC2 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The stock [first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) was verified with Rust 1.95 and uses Slint’s software renderer.

## Linux

Beta. The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/linux-wslg.md) · [Earlier virtual display checks](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/linux-servers.md)

## macOS

Unsupported. Earlier Intel and Apple Silicon compile checks are available. RC2 has no Mac desktop verification.

## Choosing a package

Start with the [stock Cargo archive](https://recelilious.github.io/chrovelleaf/guides/first-window/). The [matching extended bundle](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/chrovelleaf-extended-0.1.0-rc.2-v1.tar.gz) adds native accessibility and overlay behavior through patched dependencies. [Compare the profiles and their limits](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/build.md#choose-a-runtime). Compare the download against its entry in [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.2/SHA256SUMS). Follow the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/distribution.md) before shipping an application.

Both packages passed the [six downstream checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-2.md#frozen-candidate) with software rendering on Windows and both WSLg client paths.

## Upgrading to RC2

Keep the `@chrovelleaf` import and `library_paths()` build setup. Pin the resolved package to `0.1.0-rc.2`.

- Use the extended bundle for one-step undo of text replacement. Stock Slint 1.19.1 still records deletion and insertion separately. [Replacement history](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/text-fields-verification.md#selection-replacement-history)
- Set `notify-on-fine-escape: false` on `TableView` to dismiss a fine-pointer edit without a cancellation callback. The default preserves existing handlers. Explicit Cancel and coarse-pointer Escape still notify. [Table editing rules](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/tables-contract.md#model-and-input)
- On Windows, the opt-in NumberField handoff lets Shift+Tab pass a decorative image after a custom sibling explicitly clears focus. Call `remember_before_clear()` immediately before the clear through `windows-host` or the low-level adapter. Unknown custom items and fields wholly outside a Flickable can still fall back to ordinary Tab traversal. [Windows regression](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/numberfield-stock-tab.md#rc2-regression-with-a-decorative-image) · [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/windows-host.md)

Use the stock [guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/overlays.md#stock-modal-commands) for background commands. Stock Slint may still expose covered content as disabled or readable. The extended profile provides full provider-tree isolation. Both profiles lack UI Automation Table and TableItem patterns and the AT-SPI Table interface. [Table accessibility limits](https://github.com/recelilious/chrovelleaf/blob/02e0b35e532ee26d4f05ca40a08863e7935cf273/docs/tables-accessibility.md#adapter-limits)

[Release notes and known limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-2-release-notes.md) · [GitHub downloads](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-rc.2)
