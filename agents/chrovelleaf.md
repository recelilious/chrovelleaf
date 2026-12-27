# Chrovelleaf Preview 8 integration guide

Native Rust and Slint, winit backend. Windows 11 x64 is supported. Linux is Beta with WSLg and virtual display checks. macOS has compile checks only and is unsupported.
React Spectrum examples on the documentation site show upstream behavior in a browser. They do not run the native library. No React, npm, JavaScript or WebView belongs in the native application for this integration.

## Before changing an existing app

- Confirm the desired task, target OS, workspace layout, Slint version, renderer and UI entry point. Preserve unrelated files and configuration.
- The example below is a fresh application. In an existing app merge dependency entries and build steps. Adjust the relative path from the consuming Cargo.toml to the verified archive directory.
- Register the library on the existing slint_build configuration and compile the existing root .slint file. Keep the app’s backend selection, windows and event loop. Adapt the example to existing callbacks and models.
- Check actual Slint property and callback names in the pinned sources. React props are not Slint API names.
- Respect the app's Cargo.lock. Run cargo check, then cargo run --locked after initial resolution. Report any untested platform or interaction.
- Component index: https://recelilious.github.io/chrovelleaf/components/
- Settings project: https://recelilious.github.io/chrovelleaf/guides/settings-panel/
- Platform evidence: https://recelilious.github.io/chrovelleaf/platforms/
- Machine-readable links: https://recelilious.github.io/chrovelleaf/llms.txt

Preview 8 archive SHA-256: a3fdb817cf0d1045a544a4c1f6fd47bde1f49766cfb7aadea5c7d87c33e8ac9a
Use the Preview 8 release URL and compare with SHA256SUMS before extraction. Preview 7 has the same filename. The stock package is distributed through GitHub Releases. Do not substitute a registry package or the development branch.

# New application walkthrough

# Build your first window

Open a native Slint window with a **Save** button. When you activate it, Slint updates the label from the state your application owns.

Use Rust 1.95 or newer and the build tools for your platform. On Windows, use the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. For Fedora and WSLg, see the [Preview 8 Linux setup](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/linux-wslg.md).

## 1. Download Preview 8 and create an app

In a new working directory, download the [Preview 8 Cargo archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-preview.8/chrovelleaf-0.1.0.crate) and [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-preview.8/SHA256SUMS). Run `Get-FileHash ./chrovelleaf-0.1.0.crate -Algorithm SHA256` in PowerShell or `sha256sum chrovelleaf-0.1.0.crate` on Linux. Compare the result to the archive's entry in `SHA256SUMS`. Preview 7 uses the same filename.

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
chrovelleaf = { path = "../chrovelleaf-0.1.0", default-features = false }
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

Click **Save**, or press Tab to focus it and then press Space. The label changes to **Saved**. The Divider stays out of the tab order. [Preview 8 release and Windows check](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.8) · [Button source and interaction contract](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/button-contract.md) · [Divider source and layout behavior](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/divider.md)

On a Fedora WSLg host, use `backend-winit-wayland` in place of `backend-winit` to select Wayland explicitly, or `backend-winit-x11` to build for XWayland. Keep the other features and Rust entry point. [Preview 8 Linux setup](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/linux-wslg.md)
