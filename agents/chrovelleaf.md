# Chrovelleaf 0.1.0 integration guide

Native Rust and Slint, winit backend. Windows 11 x64 is supported. The stock first window was verified with Rust 1.95. Linux is Beta with Wayland and XWayland runs under WSLg and earlier virtual display checks. macOS is unsupported and has earlier compile checks only.
React Spectrum examples on the documentation site show upstream behavior in a browser. They do not run the native library. No React, npm, JavaScript or WebView belongs in the native application for this integration.

## Before changing an existing app

- Confirm the desired task, target OS, workspace layout, Slint version, renderer and UI entry point. Preserve unrelated files and configuration.
- The example below is a fresh application. In an existing app merge dependency entries and build steps. Adjust the relative path from the consuming Cargo.toml to the verified archive directory.
- Register the library on the existing slint_build configuration and compile the existing root .slint file. Keep the app’s backend selection, windows and event loop. Adapt the example to existing callbacks and models.
- Check actual Slint property and callback names in the pinned sources. React props are not Slint API names.
- Respect the app's Cargo.lock. Run cargo check, then cargo run --locked after initial resolution. Report any untested platform or interaction.
- Release notes: https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010-notes.md
- Source: https://github.com/recelilious/chrovelleaf/tree/3c5a87da4c948e0526312185ce010a08a9eae4ac
- Component index: https://recelilious.github.io/chrovelleaf/components/
- Settings project: https://recelilious.github.io/chrovelleaf/guides/settings-panel/
- Platform support: https://recelilious.github.io/chrovelleaf/platforms/
- Frozen downstream results: https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010.md#frozen-candidate
- Machine-readable links: https://recelilious.github.io/chrovelleaf/llms.txt

## Windows host and modal actions

- A stock Slint 1.19.1 application with one Windows window can opt in to the `windows-host` feature on the runtime dependency for menu capture cancellation, NumberField Tab handoff and system preference updates. Keep the same exact Chrovelleaf version and path as the build dependency. Keep existing low-level adapters for applications with their own event loop. [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/windows-host.md)
- For stock dialogs, use one `OverlayFocusHost` per window, use `background-enabled` for background commands, opt in with `guard-actions: true` and bind child commands to `actions-enabled` alongside their original eligibility. Apply the same eligibility to custom accessibility callbacks. Stock Slint can expose covered content as disabled or readable. The extended profile adds full provider-tree isolation. [Guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/overlays.md#stock-modal-commands)

## Editing behavior in 0.1.0

- Use the extended workspace for one-step undo of selection replacement. Stock Slint 1.19.1 records deletion and insertion separately. [Replacement history](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/text-fields-verification.md#selection-replacement-history)
- To dismiss a fine-pointer `TableView` edit without an `edit-canceled` callback, set `notify-on-fine-escape: false`. Existing handlers keep the default behavior. Explicit Cancel and coarse-pointer Escape still notify. [Table editing rules](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/tables-contract.md#model-and-input)
- For stock NumberField navigation on Windows, call `remember_before_clear()` immediately before the focused custom sibling explicitly clears focus. The opt-in handoff lets Shift+Tab pass a decorative image or path and reach a field that a scroller can reveal. Unknown custom items may still fall back to ordinary Tab traversal. [Custom focus handoff](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) · [Windows regression](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/numberfield-stock-tab.md#reverse-traversal-through-paths-and-scroll-clips)
- On Windows, the extended TableView exposes realized headers through UI Automation Table and TableItem. Query the current cells again after scrolling. Stock uses visible labels. Neither TableView profile exposes the AT-SPI Table interface. [Table accessibility limits](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/tables-accessibility.md#adapter-limits)

## Release downloads

Compare each download with its filename entry in [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/SHA256SUMS) before extraction. Use the GitHub Releases archive and pin the unpacked path to version `=0.1.0`.

- [`chrovelleaf-0.1.0.crate`](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/chrovelleaf-0.1.0.crate) · SHA-256 `91084273c733b68515dd1f36ded1d919c952f1fceec6f6945c464d7a6b90cc27`
- [`chrovelleaf-extended-0.1.0-v1.tar.gz`](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/chrovelleaf-extended-0.1.0-v1.tar.gz) · SHA-256 `cead0378838041b30d7470a3ade4c76840450201ed099f9eed7678c67966af02`

# New application walkthrough

# Build your first window

Open a native Slint window with a **Save** button. When you activate it, Slint updates the label from the state your application owns.

Use Rust 1.95 or newer and the build tools for your platform. Windows 11 x64 is supported. Use the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. Linux is Beta, with 0.1.0 checks on WSLg Wayland and XWayland and earlier virtual display checks. macOS is unsupported and has earlier compile checks only. [Fedora WSLg setup](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/linux-wslg.md) · [Earlier virtual display checks](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/linux-servers.md)

<a id="1-download-preview-8-and-create-an-app"></a>
<a id="download-preview-8-and-create-an-app"></a>
<a id="1-download-beta-1-and-create-an-app"></a>
<a id="download-beta-1-and-create-an-app"></a>
<a id="1-download-beta-2-and-create-an-app"></a>
<a id="download-beta-2-and-create-an-app"></a>
<a id="1-download-rc1-and-create-an-app"></a>
<a id="download-rc1-and-create-an-app"></a>

<a id="1-download-rc2-and-create-an-app"></a>
<a id="download-rc2-and-create-an-app"></a>

## 1. Download 0.1.0 and create an app

Download both files into a new working directory. Earlier previews used the same archive name, so check the hash before extracting it. [0.1.0 Cargo archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/chrovelleaf-0.1.0.crate) · [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0/SHA256SUMS)

Run `Get-FileHash ./chrovelleaf-0.1.0.crate -Algorithm SHA256` in PowerShell or `sha256sum chrovelleaf-0.1.0.crate` on Linux. The 0.1.0 archive's SHA-256 is `91084273c733b68515dd1f36ded1d919c952f1fceec6f6945c464d7a6b90cc27`. Compare your result with the entry for that filename in `SHA256SUMS` before extracting. [Frozen source revision](https://github.com/recelilious/chrovelleaf/commit/3c5a87da4c948e0526312185ce010a08a9eae4ac)

From that directory, extract the archive and create the app beside the extracted `chrovelleaf-0.1.0` directory.

```sh
tar -xf chrovelleaf-0.1.0.crate
cargo new --bin spectrum-example
cd spectrum-example
mkdir ui
```

## 2. Pin Slint and register the library

In `Cargo.toml`, keep the generated `[package]` section and replace the empty `[dependencies]` table with the following. These Slint features select winit, software rendering with paths and system fonts, and native accessibility. Chrovelleaf is a build dependency for both lessons.

```toml
[dependencies]
slint = { version = "=1.19.1", default-features = false, features = [
    "accessibility",
    "backend-winit",
    "compat-1-2",
    "renderer-software",
    "software-renderer-path",
    "software-renderer-systemfonts",
    "std",
] }

[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.0", version = "=0.1.0", default-features = false }
slint-build = "=1.19.1"
```

Create `build.rs` beside `Cargo.toml`. Registering the archive's library path makes `@chrovelleaf` available to the Slint compiler.

```rust
fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the app UI");
}
```

## 3. Build the UI

Create `ui/main.slint`. The window's `saved` property starts out false. The button reads it and sets it when the user activates the button.

```slint
import { Button, Divider } from "@chrovelleaf";

export component AppWindow inherits Window {
    title: "Chrovelleaf example";
    width: 300px;
    height: 120px;
    property <bool> saved: false;

    VerticalLayout {
        padding: 16px;
        spacing: 8px;
        alignment: start;

        Button {
            text: root.saved ? "Saved" : "Save";
            activated => { root.saved = true; }
        }
        Divider {}
    }
}
```

Replace `src/main.rs`. The Rust entry point chooses the backend and renderer before opening the window.

```rust
slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    AppWindow::new()?.run()
}
```

## 4. Run it

From the app directory, run `cargo run`. Cargo resolves dependencies on the first run and creates `Cargo.lock`. Keep that lockfile with the app and use `cargo run --locked` to reuse its versions.

Click **Save**, or press Tab to focus it and then press Space. The label changes to **Saved**. The Divider stays out of the tab order. [0.1.0 verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010.md#frozen-candidate) · [Button source and interaction contract](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/button-contract.md) · [Divider source and layout behavior](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/divider.md)

On a Fedora WSLg host, use `backend-winit-wayland` in place of `backend-winit` to select Wayland explicitly, or `backend-winit-x11` to build for XWayland. Keep the other features and Rust entry point. [Fedora WSLg setup](https://github.com/recelilious/chrovelleaf/blob/3c5a87da4c948e0526312185ce010a08a9eae4ac/docs/linux-wslg.md)
