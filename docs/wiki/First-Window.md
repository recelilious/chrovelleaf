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

[Continue to the settings panel](Settings-Panel)
