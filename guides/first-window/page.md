# Build your first window · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/guides/first-window/

Open a native Slint window with a **Save** button. When you activate it, Slint updates the label from the state your application owns.

Use Rust 1.95 or newer and the build tools for your platform. Windows 11 x64 is supported. Use the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. Linux is Beta, with WSLg and virtual display checks. macOS is unsupported and has compile checks only. [Beta 1 Linux setup](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-wslg.md) · [Virtual display checks](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-servers.md)

## 1. Download Beta 1 and create an app

Download both files into a new working directory. [Beta 1 Cargo archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.1/chrovelleaf-0.1.0.crate) · [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.1/SHA256SUMS)

Run `Get-FileHash ./chrovelleaf-0.1.0.crate -Algorithm SHA256` in PowerShell or `sha256sum chrovelleaf-0.1.0.crate` on Linux. The Beta 1 archive's SHA-256 is `7e3331af239feda43e05ae36224e44c9dafe97d55f1ea33b1370f8c22718c6c6`. Compare your result with the entry in `SHA256SUMS` before extracting. Earlier previews use the same filename. [Frozen source revision](https://github.com/recelilious/chrovelleaf/commit/161affc76d4dc2a9f3b2671119165b4a1ba0f245)

From that directory, extract the archive and create the app beside the extracted `chrovelleaf-0.1.0` directory.

Shell

```sh
tar -xf chrovelleaf-0.1.0.crate
cargo new --bin spectrum-example
cd spectrum-example
mkdir ui
```

## 2. Pin Slint and register the library

In `Cargo.toml`, keep the generated `[package]` section and replace the empty `[dependencies]` table with the following. These Slint features select winit, software rendering with paths and system fonts, and native accessibility. Chrovelleaf is a build dependency for both lessons.

Cargo.toml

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

build.rs

```rust
fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the app UI");
}
```

## 3. Build the UI

Create `ui/main.slint`. The window's `saved` property starts out false. The button reads it and sets it when the user activates the button.

ui/main.slint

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

src/main.rs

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

 [Build a settings panel](https://recelilious.github.io/chrovelleaf/guides/settings-panel/)
