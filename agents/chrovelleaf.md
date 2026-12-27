# Chrovelleaf Beta 1 integration guide

Native Rust and Slint, winit backend. Windows 11 x64 is supported. Linux is Beta with WSLg and virtual display checks. macOS has compile checks only and is unsupported.
React Spectrum examples on the documentation site show upstream behavior in a browser. They do not run the native library. No React, npm, JavaScript or WebView belongs in the native application for this integration.

## Before changing an existing app

- Confirm the desired task, target OS, workspace layout, Slint version, renderer and UI entry point. Preserve unrelated files and configuration.
- The example below is a fresh application. In an existing app merge dependency entries and build steps. Adjust the relative path from the consuming Cargo.toml to the verified archive directory.
- Register the library on the existing slint_build configuration and compile the existing root .slint file. Keep the app’s backend selection, windows and event loop. Adapt the example to existing callbacks and models.
- Check actual Slint property and callback names in the pinned sources. React props are not Slint API names.
- Respect the app's Cargo.lock. Run cargo check, then cargo run --locked after initial resolution. Report any untested platform or interaction.
- Release notes: https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.1
- Source: https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245
- Component index: https://recelilious.github.io/chrovelleaf/components/
- Settings project: https://recelilious.github.io/chrovelleaf/guides/settings-panel/
- Platform evidence: https://recelilious.github.io/chrovelleaf/platforms/
- Machine-readable links: https://recelilious.github.io/chrovelleaf/llms.txt

Beta 1 archive SHA-256: 7e3331af239feda43e05ae36224e44c9dafe97d55f1ea33b1370f8c22718c6c6
Use the Beta 1 release URL and compare with SHA256SUMS before extraction. Earlier previews use the same filename. The stock package is distributed through GitHub Releases. Do not substitute a registry package or the development branch.

# New application walkthrough

# Build your first window

Open a native Slint window with a **Save** button. When you activate it, Slint updates the label from the state your application owns.

Use Rust 1.95 or newer and the build tools for your platform. Windows 11 x64 is supported. Use the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. Linux is Beta, with WSLg and virtual display checks. macOS is unsupported and has compile checks only. [Beta 1 Linux setup](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-wslg.md) · [Virtual display checks](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-servers.md)

<a id="1-download-preview-8-and-create-an-app"></a>
<a id="download-preview-8-and-create-an-app"></a>

## 1. Download Beta 1 and create an app

Download both files into a new working directory. [Beta 1 Cargo archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.1/chrovelleaf-0.1.0.crate) · [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.1/SHA256SUMS)

Run `Get-FileHash ./chrovelleaf-0.1.0.crate -Algorithm SHA256` in PowerShell or `sha256sum chrovelleaf-0.1.0.crate` on Linux. The Beta 1 archive's SHA-256 is `7e3331af239feda43e05ae36224e44c9dafe97d55f1ea33b1370f8c22718c6c6`. Compare your result with the entry in `SHA256SUMS` before extracting. Earlier previews use the same filename. [Frozen source revision](https://github.com/recelilious/chrovelleaf/commit/161affc76d4dc2a9f3b2671119165b4a1ba0f245)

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

Click **Save**, or press Tab to focus it and then press Space. The label changes to **Saved**. The Divider stays out of the tab order. [Beta 1 release and Windows verification](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.1) · [Button source and interaction contract](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/button-contract.md) · [Divider source and layout behavior](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/divider.md)

On a Fedora WSLg host, use `backend-winit-wayland` in place of `backend-winit` to select Wayland explicitly, or `backend-winit-x11` to build for XWayland. Keep the other features and Rust entry point. [Beta 1 Linux setup](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-wslg.md)
