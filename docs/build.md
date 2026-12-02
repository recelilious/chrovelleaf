# Build a Chrovelleaf consumer

Find import names, family APIs, runnable examples and platform verification in the [component index](components.md).

Add Chrovelleaf as a Cargo build dependency. When working from a checkout or an unpacked `.crate`, set its path relative to the consumer's `Cargo.toml`:

```toml
[dependencies]
slint = { version = "=1.19.1", default-features = false, features = [
    "accessibility",
    "backend-winit",
    "compat-1-2",
    "renderer-software",
    "software-renderer-systemfonts",
    "std",
] }

[build-dependencies]
chrovelleaf = { path = "../chrovelleaf" }
slint-build = "=1.19.1"
```

To build directly from GitHub, replace the local Chrovelleaf dependency in the same `[build-dependencies]` table with this pinned revision. A fresh Windows Rust application resolved the public repository at this revision and built a winit/software window containing Button and Divider. Keep the application's `Cargo.lock` for subsequent `cargo build --locked` runs.

```toml
chrovelleaf = { git = "https://github.com/recelilious/chrovelleaf", rev = "2e668893f10d90a67a88286c564cce9bc050896c" }
```

In the consumer's `build.rs`, register the packaged Slint entry file:

```rust
fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the consumer UI");
}
```

Import Divider and the theme global in `ui/main.slint`. The host can set `ChrovelleafTheme.dark`, which defaults to `false`.

```slint
import { ChrovelleafTheme, Divider } from "@chrovelleaf";
```

Use `slint::include_modules!()` in the consumer's Rust application. The application owns the top-level window and event loop and selects the backend and renderer. The [example consumer](https://github.com/recelilious/chrovelleaf/tree/main/examples/consumer) sets the dark theme and shows horizontal and vertical dividers. [Divider API and verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/divider.md)

The content family uses the same registration for its text widgets and nested theme settings. [Content and provider API](content-contract.md)

`ProgressBar`, `ProgressCircle` and `Meter` use the same named import. Enable Slint's `software-renderer-path` feature to render `ProgressCircle` with software. [Indicator API](indicators-contract.md) · [Example and verification](indicators-verification.md)

Check which [Slint license](https://slint.dev/pricing) applies to your application before distributing the binary. Chrovelleaf's own source uses Apache-2.0.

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
