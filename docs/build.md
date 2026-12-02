# Build a Chrovelleaf consumer

Add Chrovelleaf as a Cargo build dependency. When working from a checkout or an unpacked `.crate`, set its path relative to the consumer's `Cargo.toml`:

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
chrovelleaf = { path = "../chrovelleaf" }
slint-build = "=1.19.1"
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

Use `slint::include_modules!()` in the consumer's Rust application. The application owns the top-level window and event loop and selects the backend and renderer. The [example consumer](https://github.com/recelilious/chrovelleaf/tree/main/examples/consumer) sets the dark theme and shows horizontal and vertical dividers. [Divider API and verification](divider.md)

The content family uses the same library registration. The guide shows how to import the text widgets and pass nested theme settings. [Content and provider API](content-contract.md)

`ProgressBar`, `ProgressCircle` and `Meter` use the same named import. Keep Slint's `software-renderer-path` feature enabled when using the software renderer for `ProgressCircle`, which draws the circular track and indicator as paths. [Indicator API](indicators-contract.md) · [Example and verification](indicators-verification.md)

Check which [Slint license](https://slint.dev/pricing) applies to your application before distributing the binary. Chrovelleaf's own source uses Apache-2.0.

Hosts can enable optional native appearance and accessibility sources in the
runtime dependency. The build dependency keeps its existing configuration. See
[native host preferences](preferences.md) for setup and platform behavior.

## Verify the package archive

Run from a checkout with Rust and Cargo, Node.js, and `tar` on `PATH`:

```sh
node tools/check-consumer-package.mjs
node tools/check-consumer-package.mjs --run
node tools/check-consumer-package.mjs --content
node tools/check-consumer-package.mjs --indicators
node tools/check-consumer-package.mjs --preferences
```

The first command packages the current working tree, checks the archive contents, and uses the archive as the path dependency of a standalone consumer in a temporary directory. Cargo builds with the example's lockfile. An existing Cargo cache may be reused through `CARGO_TARGET_DIR`. The second command also opens the native example window on a graphical desktop using `SLINT_BACKEND=winit-software`. The window should display “Chrovelleaf” and “Dark theme” on a dark background, show horizontal and vertical lines, and exit automatically after eight seconds.

The `--content` check compiles the separate content fixture with the same packaged Slint entry. The archive check also verifies that relative links in the packaged user guides resolve inside the crate.

The `--indicators` check builds the standalone indicator example from the archive. Add `--run` for a compact preview on the local desktop or `--wslg` from the provisioned WSL distribution for both protocol smoke checks.

The `--preferences` mode launches the native host preferences example from the
archive and prints the observed snapshot. Use the desktop wrapper for window
launches on Windows.

To retain the tested archive locally, use a clean checkout and pass a destination directory. The verifier prints the SHA-256 of the saved file. This command also works with any window verification mode.

```powershell
$revision = git rev-parse HEAD
node tools/check-consumer-package.mjs --save-archive ".project-local/distributions/$revision"
```
