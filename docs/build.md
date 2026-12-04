# Build a Chrovelleaf consumer

This quick start builds a native window with a Save button using Rust, Slint 1.19.1 and winit. Use the Git revision shown below for preview 7, or unpack `chrovelleaf-0.1.0.crate` from the release assets. The archive extracts into `chrovelleaf-0.1.0/`. [Preview 7 downloads and checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7) · [Component index](components.md)

## Platform support

**Windows is supported** for preview 7. The first window was tested on Windows 11 x64. **Linux is Beta**. Fedora WSLg ran the first window on Wayland and XWayland, and the full public API example also ran on private Weston and Xvfb displays. **macOS is unsupported**. Intel and Apple Silicon targets received compile checks only. [Platform support and observations](https://github.com/recelilious/chrovelleaf/blob/main/docs/platform-gaps.md#platform-support-for-preview-7)

## Build the first window

Start a Rust binary project with `cargo new --bin spectrum-example`. In that directory, create a `ui` folder beside `src`. Replace the empty `[dependencies]` table in `Cargo.toml` with the tables below. The path shown assumes a sibling checkout named `chrovelleaf`. For the unpacked archive, use `../chrovelleaf-0.1.0`. For Git, use the pinned dependency in the following step.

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
chrovelleaf = { path = "../chrovelleaf", default-features = false }
slint-build = "=1.19.1"
```

The build-only declaration uses the zero-dependency helper. Applications that install `MenuLogic` add Chrovelleaf to `[dependencies]` with the default features for native localized matching.

To build directly from GitHub, replace the local Chrovelleaf dependency in the same `[build-dependencies]` table with this pinned revision. On Windows, the example below resolved this Git revision and ran with winit and the software renderer. Pressing Space on the focused Save button changed its accessible name to Saved. A separate Git-dependent application compiled the same revision with Cargo locked and offline, rendered all 20 public example pages and verified the Collection data binding. Keep the application's `Cargo.lock` for subsequent `cargo build --locked` runs.

```toml
chrovelleaf = { git = "https://github.com/recelilious/chrovelleaf", rev = "4afdc7c9214517cb6abaaea8842981c584c1fdcb", default-features = false }
```

Create `build.rs` beside `Cargo.toml` to register the packaged Slint entry file.

```rust
fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the consumer UI");
}
```

Create `ui/main.slint`. Activating the button changes its label.

```slint
import { Button, Divider } from "@chrovelleaf";

export component AppWindow inherits Window {
    title: "Chrovelleaf example";
    width: 300px;
    height: 120px;
    property <bool> saved;
    VerticalLayout {
        padding: 16px;
        spacing: 8px;
        Button {
            text: root.saved ? "Saved" : "Save";
            activated => { root.saved = true; }
        }
        Divider {}
    }
}
```

Use this entry point in `src/main.rs` to run the window with winit and the software renderer.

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

Run `cargo run` in the application directory. Activate **Save** with a click or with Tab and Space. The label changes to **Saved**. The application owns the window, event loop and state. [Example consumer](https://github.com/recelilious/chrovelleaf/tree/main/examples/consumer) · [Divider API and verification](divider.md)

On Fedora under WSLg, Slint 1.19.1 selects X11 when both winit protocols are compiled. The dual-protocol binary requires an accessible X server on that host. To select Wayland explicitly, replace `backend-winit` with `backend-winit-wayland` in the application manifest. Use `backend-winit-x11` for an X11-only build. Both profiles keep the same Slint source and Rust entry point.

### Verify the first window on Fedora WSLg

Both profiles built the guide from the public Git revision above with Cargo locked and offline after fetching dependencies. Each changed the accessible button name from **Save** to **Saved** through AT-SPI. WSLg Wayland configured a toplevel and committed a buffer. XWayland mapped the window for the tested process.

Build each protocol profile and keep its executable before switching profiles. From a source checkout with the Fedora desktop test dependencies, run the following in the serialized Fedora desktop session. Replace the executable path with the absolute path for that profile, and use `x11` for the XWayland build. The probe opens the application on an isolated accessibility bus, invokes **Save** and checks that the same process now exposes **Saved**. [Desktop test setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/desktop-tests.md)

```sh
printf '%s\n' '[{"role":"button","name":"Save","count":1}]' > before.json
printf '%s\n' '[{"role":"button","name":"Saved","count":1},{"name":"Save","count":0}]' > after.json
python3 tools/linux/atspi.py --activate Save --after after.json wayland before.json -- /absolute/path/to/spectrum-example
```

The content family uses the same registration for its text widgets and nested theme settings. [Content and provider API](content-contract.md)

`ProgressBar`, `ProgressCircle` and `Meter` use the same named import. Enable Slint's `software-renderer-path` feature to render `ProgressCircle` with software. [Indicator API](indicators-contract.md) · [Example and verification](indicators-verification.md)

Check which [Slint license](https://slint.dev/pricing) applies to your application before distributing the binary. Chrovelleaf's own source uses Apache-2.0.

Applications using `Menu`, `Picker` or `ComboBox` can install the default row filtering and keyboard navigation callbacks with `chrovelleaf::install_menu_logic!` after creating each window. Add Chrovelleaf at the same revision to both Cargo dependency tables when using that Rust helper. [Menu setup and runnable example](menus.md)

For a winit software window that animates interactive overlay content during dismissal, enable the `overlay-exit-paint` runtime feature and register the window's sampler. The guide shows the registration call and the focus and input bindings for host-controlled content. [Retained overlay paint](overlays.md#retained-exit-paint)

Hosts can enable native appearance and accessibility settings in a runtime dependency. Keep the existing build dependency for library registration. [Native host preferences](preferences.md)

## Divider accessibility modes

The standard Cargo archive works with stock Slint 1.19.1. Divider stays out of Tab order and exposes no separator role or orientation. Enabling Slint's `accessibility` feature activates the existing native tree. The set of roles is defined by the selected Slint version.

Applications that need the separator role can opt in to the pinned native semantics overlay. It prepares a copy of the Chrovelleaf archive and patches the Slint compiler and platform adapters in the consuming workspace. Use the same `@chrovelleaf` import and `chrovelleaf::library_paths()` configuration, and keep `slint` and `slint-build` on the same patched version. The overlay extends the existing winit/AccessKit tree and has been verified on Windows UI Automation and WSLg AT-SPI over Wayland and XWayland. Follow the preparation and licensing instructions before distributing that build. [Opt-in setup and test evidence](https://github.com/recelilious/chrovelleaf/blob/main/docs/native-semantics.md) · [PR #78](https://github.com/recelilious/chrovelleaf/pull/78)

## Verify the package archive

Run from a checkout with Rust 1.95 or newer, Node 24, and `tar` on `PATH`:

```sh
node tools/check-consumer-package.mjs
node tools/check-consumer-package.mjs --run
node tools/check-consumer-package.mjs --fixture artwork
node tools/check-consumer-package.mjs --content
node tools/check-consumer-package.mjs --indicators
node tools/check-consumer-package.mjs --fixture selection
node tools/check-consumer-package.mjs --fixture consumer --example divider-matrix
```

The verifier inspects the actual Cargo archive, extracts it beside a standalone fixture and builds the fixture with its lockfile. Build is the default. Select a directory under `examples/` with `--fixture`. Each fixture declares a Chrovelleaf path build dependency pointing to the checkout root. The runner redirects matching runtime, build, dev and target-specific declarations to the extracted crate and preserves their Cargo options and other dependency paths. The runner selects the fixture's only binary or Cargo's `default-run` target. Pass `--bin NAME` to select a named executable or `--example NAME` for a Cargo example target. Use Cargo-compatible `--features LIST` and `--no-default-features` when the fixture requires them.

With `--run`, the runner launches the built executable using `SLINT_BACKEND=winit-software`. The default consumer displays the dark theme and horizontal and vertical dividers, then exits after eight seconds. Pass arguments after `--` to replace the fixture's smoke arguments. Use absolute paths for input or output arguments because the executable runs from the staged fixture. Wrap Windows foreground runs in the desktop mutex. [Desktop test setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/desktop-tests.md)

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/check-consumer-package.mjs', '--run', '--fixture', 'consumer', '--example', 'divider-matrix', '--', '--probe'
)
```

Use `--wslg` inside the provisioned Fedora distribution to build and exercise Wayland and X11 separately. The Content smoke opens a frameless window on Wayland. The `--indicators` shortcut uses the five-second compact smoke window with either `--run` or `--wslg`. `--artwork`, `--button`, `--button-trace`, `--button-matrix` and `--wslg --button-wslg-output DIRECTORY` retain their shorthand behavior. [WSLg protocol setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md)

The `--preferences` shortcut launches the `native-preferences` Cargo example with that feature enabled and passes `--smoke`. [Preferences demo and comparison](preferences.md#run-the-downstream-example)

Use `--linux-servers ARTIFACTS --divider-reference REFERENCE` to build the consumer and Divider matrix for isolated Weston and Xvfb servers. [Isolated Fedora display-server setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md)

The archive, compilation intermediates and executable are private to each invocation. Set `CARGO_TARGET_DIR` to choose where the temporary build directories are created. Cargo still uses its registry cache and any configured compiler wrapper. Use a clean checkout and pass `--save-archive DIRECTORY` to retain a verified archive and print its SHA-256. Pass `--archive FILE` to use an already-created archive from the matching source revision. The verifier requires the same package version and distribution inventory. [Package and binary license audit](distribution.md)
