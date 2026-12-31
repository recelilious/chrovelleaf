# Chrovelleaf 0.1.2 release and verification

[Download 0.1.2](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.2) · [Release notes](release-012-notes.md) · [Editor migration](editor-integration.md) · [Fieldnotes](two-files/README.md) · [Previous release](release-010.md)

**0.1.2 is a stable GitHub release for Windows 11 x64.** Linux remains Beta, with Fedora 44 clients tested under WSLg. macOS remains unsupported. Install from the GitHub assets. No package was uploaded to crates.io. The [0.1.1 handoff](release-011.md) remains separate.

## What changes for an application

Keep the `@chrovelleaf` import and `chrovelleaf::library_paths()`. Point the build and runtime dependencies at the same extracted `chrovelleaf-0.1.2` directory. The [first window](build.md#build-the-first-window) shows the complete local configuration.

- **File navigation.** [Tabs](disclosure-contract.md#titles-that-change-at-a-fixed-width) can opt into remeasurement when a title changes without a resize. [TreeView](tables-contract.md) supports keyed row decorations and a visual indentation cap. [Splitter](splitter.md) handles pane resizing.
- **Search and input.** Enable the optional `search-highlights` Cargo feature for the Rust helper. [ListView](collections.md#highlight-search-results) accepts a formatted description. Keep the plain description for accessibility. [TextField](text-fields-contract.md#masked-entry) can mask input. The application still owns secret storage and clearing.
- **Scrolling and updates.** [ScrollIndicator](scroll-indicator.md) tracks a viewport. Try [Live updates](two-files/updates.md) and [Control choices](two-files/choices.md) in the packaged tutorial. The default command continues to launch the original two-file editor.

## Frozen candidate

The [`v0.1.2` tag](https://github.com/recelilious/chrovelleaf/tree/v0.1.2) points to [`ea24688c`](https://github.com/recelilious/chrovelleaf/commit/ea24688ced05591c19244416e13b993367db663d). This revision contains the complete editor lab. Later documentation commits do not change the published bytes.

| File | SHA-256 |
| --- | --- |
| `chrovelleaf-0.1.2.crate` | `3eeafd1eb8893438dac94f2fe31e2fc4913013c4af9e25154157af666353bf0a` |
| `chrovelleaf-extended-0.1.2-v1.tar.gz` | `2d501247320834a97b52bc74bd9ca88e57cf68f7e716cd1e5249ed240ced5fe4` |
| `source-audit.json` | `7f9ca51328770a278dad8985f3288ec8798527392f5e7ffabed54fffe6591e2a` |
| `SHA256SUMS` | `21bbb369cae992661257eea783f5311f66f4c92dfd9e0c0d8c0e171d0bfa63c7` |

From the checkout containing this record, run `node tools/check-release-files.mjs release012 <directory>` on a directory containing only these four files. The [audit](distribution.md) covers 231 package members. The extended kit uses the same source and tool revision, includes the stock archive and audit, and retains the fractional Divider placement and Windows Unicode packet options from 0.1.0. Both hosts prepared the 12 pinned inputs.

## Release checks

| Gate | Result |
| --- | --- |
| Compatibility | Compared the extracted package with `3c5a87da` using [the API check](../tools/check-release-api.mjs) and `--windows-host`. Retained all 320 Slint exports, 5,230 signatures and 16 feature entries. The old Windows host example and low-level host probe compiled. |
| Packaging | A clean detached checkout reproduced the same 1,463,566 bytes. Cargo 1.96.0 on Windows produced the identical archive in its locked crates.io dry run, with no yanked dependency warning and no upload. |
| New application | Rust 1.95.0 on Windows resolved the packaged first-window tutorial with no initial lockfile or local dependency path. The loopback registry served the retained bytes once. Cargo selected `field-offset` 0.3.8. Tab focused **Save** and Space changed the same focused button to **Saved**. |
| Rust API documentation | The package's docs.rs feature list built with broken intra-doc links denied on Windows MSVC and Fedora x86-64. Both outputs included `search_highlights::highlight_description`. Only Windows included `windows_host`. These are local builds. |
| Editor additions | On Windows both profiles rendered a separate 600×340 offscreen app with a decorated tree row, selected tab, 200 px pane, masked field, a formatted Chinese search result and a moving scroll hint. This covers additions outside the pinned Spectrum import set. |

### Clean downstream applications

Each cell used a fresh application and target directory outside the checkout, Rust 1.96.0, Slint 1.19.1, winit 0.30.13 and software rendering. Each application built offline, rendered all 20 pages and then launched the same executable on the desktop.

| Client | Stock | Extended | Native observation |
| --- | --- | --- | --- |
| Windows 11 x64 | Pass | Pass | A visible HWND owned by the candidate process and software frames |
| Fedora 44 under WSLg Wayland | Pass | Pass | Projected socket, shared-memory buffer commit and compositor frame callback |
| Fedora 44 under WSLg XWayland | Pass | Pass | X11 connection and a viewable window owned by the client process |

The [comparison](../tools/native-semantics/compare-public-launches.mjs) checked six distinct executable digests and their launch records. The three clients agreed on their lockfile within each profile. Every run mounted 136 controls and checked the Collection model. The page log agreed with 0.1.0. See the [schedule](../project/schedule.json) under `release012.candidate.acceptance` for the hashes. Both extracted extended kits matched all 49 entries in the bundle manifest.

Fedora reported a systemd user-session startup warning on some launches. Both projected transports still produced the required native evidence. The Linux builds used fresh directories on the Windows volume because the Fedora virtual disk had little space available. These runs cover the client protocols. They do not establish physical Linux display timing or validate services that require a systemd user session.

### Reused evidence

The [Fieldnotes acceptance](editor-012-verification.md#fieldnotes-editor-lab) used this exact archive and checked all five screenshots. The [downstream editor](editor-012-verification.md) used `414c7a5f`. Its Rust library, Slint controls and dependency lock are identical to this candidate. The intervening manifest changes added tutorial files. The previous keyboard, IME, masked-value, focus, scaling and [redraw observations](editor-012-verification.md#completion-interval-follow-up) still apply. No new frame-rate claim follows from the page checks.

### Opening a native tool after a dialog closes

Use [`restore-focus`](overlays.md#stock-modal-commands) to focus an **existing** eligible trigger. A host reported a Slint 1.19.1 change-tracker assertion when creating another native window synchronously inside this callback. [The layer](../ui/overlays/layer.slint) can call it while evaluating a change to `open` or `live-exiting`. This path is unchanged from 0.1.0.

If the tool window does not exist yet, queue its creation on the next event-loop turn. Keep the parent weak, then recheck whether a dialog has reopened or another tool has taken its place. For example, with `presented` bound to the dialog's open state and `queue-tool` invoked after restoring the trigger, the host can use this pattern.

```rust
let parent = ui.as_weak();
ui.on_queue_tool(move || {
    let parent = parent.clone();
    slint::Timer::single_shot(std::time::Duration::ZERO, move || {
        let Some(ui) = parent.upgrade() else { return };
        if !ui.get_presented() {
            // The host checks its other windows and retains the new handle.
            show_tool_if_still_requested(&ui);
        }
    });
});
```

Two fresh Windows stock processes used the packaged dialog example with this deferral. Normal and reduced motion each restored the trigger first and showed one new tool window. The reported synchronous crash was not independently reproduced in this release check. Preserve synchronous focus restoration for existing controls.

## Publication checks

GitHub marked the release as stable and Latest. All four anonymous downloads matched the frozen hashes, including the embedded archive and audit. The extended kit matched all 49 manifest entries. The [first-window guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) uses a local Cargo path. Some files inside the frozen archive retain development-stage wording.

The [Pages deployment](https://github.com/recelilious/chrovelleaf/commit/f1a6f53fc4778aa58a8d005399d9717a01a6fbb6) used [the updated guides](https://github.com/recelilious/chrovelleaf/commit/e71c889527492315c53f56d0f65306405fb4532d). All 48 sampled public files and all five [Wiki files](https://github.com/recelilious/chrovelleaf/wiki) matched their local sources. Both tutorial applications built with Rust 1.95.0 using the public archive. Local site checks covered 144 pages, 8,821 references and all 137 interactive examples.

Physical Linux desktops, macOS runtime behavior, mixed-monitor DPI transitions and hardware latency remain outside the current evidence.
