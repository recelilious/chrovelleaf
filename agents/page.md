# Use with your agent · Chrovelleaf RC1

https://recelilious.github.io/chrovelleaf/agents/

Give your coding assistant the exact release, native build steps and a working example. Start with the prompt or attach the Markdown guide if your agent cannot open links.

**Chrovelleaf · RC1**Setup, source files and checks

 [Download guide](https://recelilious.github.io/chrovelleaf/agents/chrovelleaf.md)

## Copy the prompt

Agent instructions

```
Use Chrovelleaf RC1 to build a native Rust + Slint desktop UI with winit. Read the setup guide at https://recelilious.github.io/chrovelleaf/agents/chrovelleaf.md before editing. If you cannot access it, ask me for chrovelleaf.md.

Check the existing project structure, target OS, Slint versions and build script first. Keep existing windows, bindings and application state. For a new app, start with the Save button example.

Verify the release archive. Pin Slint and slint-build to 1.19.1. Point the build dependency at the unpacked library and require version = "=0.1.0-rc.1". Register chrovelleaf::library_paths() and import controls from "@chrovelleaf". Use native Slint controls. Keep stock Slint unless the task needs an extended behavior such as one-step text replacement undo.

Build locally. Check mouse and keyboard behavior where available. Report changed files, commands, results and anything you could not test.
```

## Describe your app

Add the platform, the files your agent should edit, the controls you need and what should happen when someone uses them. For example, adapt the [settings panel](https://recelilious.github.io/chrovelleaf/guides/settings-panel/) to an existing project.

> In my Windows 11 app, edit `ui/export.slint`. Use a radio group for PDF or PNG and a checkbox for metadata. Keep the existing export callback. Tab should reach Apply, and Space should commit the draft settings.

## Check the integration

Use the [RC1 archive](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/chrovelleaf-0.1.0-rc.1.crate) and verify [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-rc.1/SHA256SUMS). The extracted library sits beside the example app. For existing projects, adjust the relative path and merge the entries into the existing files.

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
chrovelleaf = { path = "../chrovelleaf-0.1.0-rc.1", version = "=0.1.0-rc.1", default-features = false }
slint-build = "=1.19.1"
```

build.rs

```rust
fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the app UI");
}
```

ui/main.slint

```slint
import { Button, Divider } from "@chrovelleaf";
```

Check that the app selects winit once. Run `cargo check` and then `cargo run --locked`. In the [first window example](https://recelilious.github.io/chrovelleaf/guides/first-window/), press Tab and Space. The Save label should change to Saved.

The live web examples show Adobe’s original behavior. The application uses Rust and Slint. It needs no React, browser or WebView.

## More context

[Agent link index](https://recelilious.github.io/chrovelleaf/llms.txt) · [Slint APIs](https://recelilious.github.io/chrovelleaf/components/) · [RC1 editing changes](https://recelilious.github.io/chrovelleaf/platforms/#upgrading-to-rc1) · [Windows host](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/windows-host.md) · [Guarded dialogs](https://github.com/recelilious/chrovelleaf/blob/85367d700b3e9ea3094392738245a1bcdb1060a7/docs/overlays.md#stock-modal-commands)
