# Platform support · Chrovelleaf RC1

https://recelilious.github.io/chrovelleaf/platforms/

Use RC1 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The stock [first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) was verified with Rust 1.95 and uses Slint’s software renderer.

## Linux

Beta. The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/linux-wslg.md) · [Earlier virtual display checks](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/linux-servers.md)

## macOS

Unsupported. Earlier Intel and Apple Silicon compile checks are available. RC1 has no Mac desktop verification.

## Choosing a package

Start with the [stock Cargo archive](https://recelilious.github.io/chrovelleaf/guides/first-window/). The [matching extended bundle](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/chrovelleaf-extended-0.1.0-rc.1-v1.tar.gz) adds native accessibility and overlay behavior through patched dependencies. Compare the download against its entry in [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/SHA256SUMS). Follow the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/distribution.md) before shipping an application.

Both packages passed the [six downstream checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-1.md#frozen-candidate) with software rendering on Windows and both WSLg client paths.

## Upgrading to RC1

Keep the `@chrovelleaf` import and `library_paths()` build setup. Pin the resolved package to `0.1.0-rc.1`.

- Use the extended bundle for one-step undo of text replacement. Stock Slint 1.19.1 still records deletion and insertion separately. [Replacement history](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/text-fields-verification.md#selection-replacement-history)
- Set `notify-on-fine-escape: false` on `TableView` to dismiss a fine-pointer edit without a cancellation callback. The default preserves existing handlers. Explicit Cancel and coarse-pointer Escape still notify. [Table editing rules](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/tables-contract.md#model-and-input)
- For stock NumberField navigation on Windows, call `remember_before_clear()` immediately before a focused custom sibling clears its own focus. Use the opt-in `windows-host` or low-level adapter. [Custom focus handoff](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) · [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/windows-host.md)

The stock [guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/overlays.md#stock-modal-commands) is unchanged. Stock Slint may still expose covered content as disabled or readable. The extended profile provides full provider-tree isolation.

[Release notes and known limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc-1-release-notes.md) · [GitHub downloads](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-rc.1)
