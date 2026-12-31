**Chrovelleaf 0.1.2** adds native controls for file navigation, resizable panes, search results and password entry. Existing applications can keep their `@chrovelleaf` imports and `chrovelleaf::library_paths()` setup.

[Build your first window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Component reference](https://recelilious.github.io/chrovelleaf/components/) · [Agent guide](https://recelilious.github.io/chrovelleaf/agents/) · [Verification and limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012.md)

## Install from GitHub

Use Rust 1.95 or newer with Slint 1.19.1 and winit. This release is distributed through GitHub only. Compare your download with [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/SHA256SUMS) before extracting it.

- [Standard Cargo archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/chrovelleaf-0.1.2.crate) for most applications. Extract `chrovelleaf-0.1.2.crate` beside your app and use the entry below.
- [Extended workspace](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/chrovelleaf-extended-0.1.2-v1.tar.gz) for additional native accessibility, overlay isolation and single-step text replacement undo. It includes the same crate and preparation tools. Follow the [workspace guide](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/extended-workspace.md) for the 12 pinned inputs.
- [Source audit](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/source-audit.json) for the source revision, origins and packaged file hashes.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.2", version = "=0.1.2", default-features = false }
slint-build = "=1.19.1"
```

If you use Rust helpers, point the runtime dependency at the same directory and version.

## Changes since 0.1.0

- **File navigation.** [TreeView](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/tables-contract.md) supports keyed row decorations and an indentation cap. Set `remeasure-on-content-change: true` on [Tabs](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/disclosure-contract.md#titles-that-change-at-a-fixed-width) when titles change at a fixed width.
- **Pane layout.** [Splitter](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/splitter.md) handles pointer and keyboard resizing. [ScrollIndicator](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/scroll-indicator.md) shows position in a viewport.
- **Search and input.** Use [formatted ListView descriptions](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/collections.md#highlight-search-results) with the optional `search-highlights` Rust feature. [TextField](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/text-fields-contract.md#masked-entry) supports password masking. The host owns secret storage and clearing.
- **Runnable tutorials.** The package includes [a two-file editor](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/two-files/README.md), [live progress over 14,600 lines](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/two-files/updates.md) and [keyboard control choices](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/two-files/choices.md).

## Support and verification

**Windows 11 x64 is supported. Linux is Beta. macOS is unsupported.** Both profiles passed clean downstream runs on Windows and Fedora 44 under WSLg Wayland and XWayland. Each ran 20 pages with 136 visual controls and the Collection model. Physical Linux desktops and macOS runtime behavior remain unverified.

When restoring a dialog's focus, use an existing control. If a new native window is needed, [defer its creation to the next event-loop turn](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012.md#opening-a-native-tool-after-a-dialog-closes).

The four files are pinned to [`ea24688c`](https://github.com/recelilious/chrovelleaf/commit/ea24688ced05591c19244416e13b993367db663d). Some embedded guides describe the earlier development stage. Use the [0.1.2 installation guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) for the published setup.
