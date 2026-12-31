# Platform support · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/platforms/

Use 0.1.2 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The stock [first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) was verified with Rust 1.95 and uses Slint’s software renderer.

## Linux

Beta. The 0.1.2 Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/linux-wslg.md) · [Earlier virtual display checks](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/linux-servers.md)

## macOS

Unsupported. Earlier Intel and Apple Silicon compile checks are available. 0.1.2 has no Mac desktop verification.

## Choosing a package

Start with the [stock Cargo archive](https://recelilious.github.io/chrovelleaf/guides/first-window/). The [matching extended bundle](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/chrovelleaf-extended-0.1.2-v1.tar.gz) adds native accessibility and overlay behavior through patched dependencies. [Compare the profiles and their limits](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/build.md#choose-a-runtime). Compare the download against its entry in [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/SHA256SUMS). Follow the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/distribution.md) before shipping an application.

See the [version-specific checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012.md#frozen-candidate) for packaging and downstream evidence.

## Upgrading to 0.1.2

Keep the `@chrovelleaf` import and `library_paths()` build setup. Pin the resolved package to `0.1.2`.

For resizable file browsers, combine [TreeView](https://recelilious.github.io/chrovelleaf/components/TreeView/) with [Splitter](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/splitter.md) and [ScrollIndicator](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/scroll-indicator.md). The [packaged two-file editor](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/two-files/README.md) shows how to keep file selection and the active buffer in sync.

- Use the extended bundle for one-step undo of text replacement. Stock Slint 1.19.1 still records deletion and insertion separately. [Replacement history](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/text-fields-verification.md#selection-replacement-history)
- Set `notify-on-fine-escape: false` on `TableView` to dismiss a fine-pointer edit without a cancellation callback. The default preserves existing handlers. Explicit Cancel and coarse-pointer Escape still notify. [Table editing rules](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-contract.md#model-and-input)
- On Windows, the opt-in NumberField handoff lets Shift+Tab pass a decorative image or path and reach a field that a scroller can reveal after a custom sibling explicitly clears focus. Call `remember_before_clear()` immediately before the clear through `windows-host` or the low-level adapter. Unknown custom items may still fall back to ordinary Tab traversal. [Windows regression](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/numberfield-stock-tab.md#reverse-traversal-through-paths-and-scroll-clips) · [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/windows-host.md)

Use the stock [guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/overlays.md#stock-modal-commands) for background commands. Stock Slint may still expose covered content as disabled or readable. The extended profile provides full provider-tree isolation. On Windows, the extended TableView exposes realized headers through UI Automation Table and TableItem. Query the current cells again after scrolling. Stock uses visible labels. Neither TableView profile exposes the AT-SPI Table interface. [Table accessibility limits](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/tables-accessibility.md#adapter-limits)

[Release notes and known limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012-notes.md) · [GitHub downloads](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.2)
