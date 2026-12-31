# Chrovelleaf

Native controls based on [Adobe's Spectrum 2](#adobe-spectrum-2-sources) for **Rust and Slint**. Import buttons, menus, tables and date pickers into your own Slint UI. Your application owns the window and state, and runs on winit without a browser or JavaScript runtime.

**[Download v0.1.2](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.2)** · [Quick start](docs/build.md#build-the-first-window) · [Browse 137 Spectrum entries](docs/components.md) · [Interactive docs and AI guide](#published-release-documentation)

<img src="https://raw.githubusercontent.com/recelilious/chrovelleaf/main/docs/media/preview.png" width="800" alt="Export settings in a native Slint app. PDF is selected, project metadata is checked and the progress bar shows the preview is complete.">

[Watch the 7.5-second interaction (GIF)](https://raw.githubusercontent.com/recelilious/chrovelleaf/main/docs/media/interaction.gif) to see the radio buttons, checkbox, switch and export button in use. The screenshot and GIF were captured with Preview 7 and Slint's software renderer on Windows. The example simulates export progress.

## Add to a Slint app

Use Rust 1.95 or newer with Slint 1.19.1. Chrovelleaf registers its controls at build time. The host application selects winit and a renderer.

**Install from GitHub.** Download [`chrovelleaf-0.1.2.crate`](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/chrovelleaf-0.1.2.crate) and [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/SHA256SUMS). [Verify and extract](docs/build.md#use-the-release-archive) the archive beside your app, then add the following to your application's `Cargo.toml`. Version 0.1.2 has not been published to crates.io.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.2", version = "=0.1.2", default-features = false }
slint-build = "=1.19.1"
```

Adjust `path` if you extracted the archive elsewhere. The [extended workspace](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/chrovelleaf-extended-0.1.2-v1.tar.gz) adds native accessibility and overlay behavior through patched dependencies. [Compare the profiles](docs/build.md#choose-a-runtime)

Register the library in `build.rs`. Keep any other library paths your application already uses.

```rust
fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the app UI");
}
```

## Use a control

In `ui/main.slint`, import only the names you need. This button displays the state your application owns.

```slint
import { Button } from "@chrovelleaf";

export component SaveButton inherits Button {
    property <bool> saved;
    text: root.saved ? "Saved" : "Save";
    activated => { root.saved = true; }
}
```

[Build a complete window](docs/build.md#build-the-first-window) · [Choose a runtime](docs/build.md#choose-a-runtime) · [Compatibility guarantees](https://github.com/recelilious/chrovelleaf/blob/main/docs/rc1-api.md)

## Upgrading from 0.1.0

**New in 0.1.2** · [Decorate a file tree](docs/tables-contract.md), [resize panes](docs/splitter.md), [highlight search results](docs/collections.md#highlight-search-results) or [mask a password](docs/text-fields-contract.md#masked-entry). For dynamic tab titles, opt into [remeasurement at a fixed width](docs/disclosure-contract.md#titles-that-change-at-a-fixed-width). [Release notes](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.2)

Keep your Slint imports and registration. If you also use Rust helpers, use the same exact version and source in both dependency tables. The optional extended workspace stays a separate GitHub download. The 0.1.2 lockfile selects `field-offset 0.3.8`. Applications with older locks can update that transitive dependency with `cargo update -p field-offset --precise 0.3.8`.

## Windows integration

- **One Windows host.** Enable `windows-host` to handle interrupted menu presses, keyboard navigation from disabled NumberFields and system preferences. [Integration guide](docs/windows-host.md) · [Print queue example](docs/windows-host.md#run-the-checkout-example)
- **Multiple file drop zones.** Add `windows-drop-target` to route a drop by its pointer position. [Two-zone example](docs/transfer.md#incoming-windows-files)
- **Guarded dialogs.** Bind covered commands to the focus host or parent layer to prevent activation behind a modal. The guard also handles nested dialogs and restores eligible focus on dismissal. [Slint example](docs/overlays.md)

## Platform support

Chrovelleaf 0.1.2 was tested with Slint 1.19.1, winit and software rendering.

| Platform | Support | Tested environment |
| --- | --- | --- |
| Windows | **Supported** | Stock and extended applications passed on Windows 11 x64 with winit and the software renderer. |
| Linux | **Beta** | Both profiles passed on Fedora 44 under WSLg using Wayland and XWayland. Earlier builds also ran under private Weston and Xvfb. Physical desktop testing is pending. |
| macOS | **Unsupported** | Earlier Intel and Apple Silicon compile checks only. |

All six 0.1.2 downstream applications rendered 20 pages, mounted 136 visual controls, checked the `Collection` model and exited successfully. [0.1.2 downstream results](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-012.md#clean-downstream-applications) · [Earlier virtual display results](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md#local-results)

## Explore the library

| I want to… | Start here |
| --- | --- |
| Find a control or try its example | [136 visual controls and the Collection data model](docs/components.md) |
| Build a two-file editor | [Runnable tutorial with screenshots](docs/two-files/README.md) · [Keep the tree, tabs and editor in sync](docs/editor-integration.md) |
| Try the 0.1.2 editor lab | [Update a long document efficiently](docs/two-files/updates.md) · [Choose controls for views and permissions](docs/two-files/choices.md) |
| Resize a sidebar or footer | [Splitter input, cancellation and limits](docs/splitter.md) |
| Follow the OS theme or accessibility preferences | [Native host preferences](docs/preferences.md) |
| Localize dates and resolve time zones | [Date locale guide](docs/date-locale.md) |
| Enable extended accessibility and overlay behavior | [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md) |
| Ship an application | [License texts, attributions and binary distribution](docs/distribution.md) |
| Contribute a fix or comparison | [Contribution guide](https://github.com/recelilious/chrovelleaf/blob/main/CONTRIBUTING.md) · [Project charter](https://github.com/recelilious/chrovelleaf/blob/main/docs/charter.md) |

## Published release documentation

The [0.1.2 release](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.2) includes the stock archive, the extended bundle, the [source audit](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.2/source-audit.json) and checksums. Match the tutorial to the version you install.

**[Documentation site](https://recelilious.github.io/chrovelleaf/)** · [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Interactive examples](https://recelilious.github.io/chrovelleaf/components/) · [Use with your AI agent](https://recelilious.github.io/chrovelleaf/agents/)

The browser demos show Adobe React Spectrum 2 reference behavior. The Rust application uses native Slint controls.

## Adobe Spectrum 2 sources

Chrovelleaf is an independent implementation of Adobe's Spectrum 2 design system. This source uses the following official Adobe sources.

| Official repository | How Chrovelleaf uses it | Pinned source |
| --- | --- | --- |
| [adobe/react-spectrum](https://github.com/adobe/react-spectrum) | We compare native controls against the S2 components for appearance, keyboard interaction, focus and motion. | [`@react-spectrum/s2` 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) |
| [adobe/spectrum-design-data](https://github.com/adobe/spectrum-design-data) | We generate native theme values from Adobe's tokens for color, spacing, typography and corner radii. | [`@adobe/spectrum-tokens` 15.9.1](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens) |
| [adobe/spectrum-css-workflow-icons](https://github.com/adobe/spectrum-css-workflow-icons) | We use six workflow icons, including Search and AlertTriangle, as native Slint paths. | [SVG sources at `37db645`](https://github.com/adobe/spectrum-css-workflow-icons/tree/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/icons/assets/svg) |

## License and attribution

The respective authors hold copyright in original Chrovelleaf code and documentation. The Apache License 2.0 permits use, modification and redistribution subject to its terms. [Project license](LICENSE)

Adobe design data, derived styles and the six workflow icons carry upstream copyright and attribution. Unicode locale data has its own notices. If you distribute an application, choose a Slint license for your use and retain the notices for the dependencies and assets you ship. [Third-party credits](docs/distribution.md#cargo-source-package) · [Application licensing](docs/distribution.md#application-binaries)

**Redistributing the extended source tree?** Preparing the optional kit extracts Slint’s copy of the Inter font, © 2020 The Inter Project Authors. Include its copyright notice and the full SIL Open Font License 1.1 in your distribution. The [0.1.2 kit](https://github.com/recelilious/chrovelleaf/blob/v0.1.2/docs/extended-workspace.md#inter-font-notices-in-prepared-sources) includes both. Preview 7 requires a separate license download. [Preview 7 instructions and checksum](https://github.com/recelilious/chrovelleaf/blob/baa4fcafef357c8c2e64933133a0378730fb7710/docs/extended-workspace.md#inter-font-notices-in-prepared-sources)

## AI participation

Codex assists with research, implementation, testing and review. The project records task ownership, acceptance criteria and verification evidence in its [development schedule](https://github.com/recelilious/chrovelleaf/blob/main/project/schedule.json).
