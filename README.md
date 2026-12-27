# Chrovelleaf

Native controls based on [Adobe's Spectrum 2](#adobe-spectrum-2-sources) for **Rust and Slint**. Import buttons, menus, tables and date pickers into your own Slint UI. Your application owns the window and state, and runs on winit without a browser or JavaScript runtime.

**[Build your first window with this copy](docs/build.md#build-the-first-window)** · [Verify a local archive](docs/build.md#use-the-release-archive) · [Browse this copy's components](docs/components.md) · [Published release documentation](#published-release-documentation)

<img src="https://raw.githubusercontent.com/recelilious/chrovelleaf/main/docs/media/preview.png" width="800" alt="Export settings in a native Slint app. PDF is selected, project metadata is checked and the progress bar shows the preview is complete.">

[Watch the 7.5-second interaction (GIF)](https://raw.githubusercontent.com/recelilious/chrovelleaf/main/docs/media/interaction.gif) to see the radio buttons, checkbox, switch and export button in use. The screenshot and GIF were captured with Preview 7 and Slint's software renderer on Windows. The example simulates export progress.

## Use a control

Register the library once in your Rust build script. Each Slint file can then import the controls it uses. Here the application changes the button label when the user activates it.

```slint
import { Button } from "@chrovelleaf";

export component SaveButton inherits Button {
    property <bool> saved;
    text: root.saved ? "Saved" : "Save";
    activated => { root.saved = true; }
}
```

Use the `0.1.0-rc.1` source in this checkout or unpack a local `chrovelleaf-0.1.0-rc.1.crate` beside your application. Cargo builds from that local copy. [First-window setup](docs/build.md#build-the-first-window) · [Run the matching checkout examples](docs/build.md#run-the-checkout-examples)

## Windows integration

- **One Windows host.** Enable `windows-host` to handle interrupted menu presses, keyboard navigation from disabled NumberFields and system preferences. [Integration guide](docs/windows-host.md) · [Print queue example](docs/windows-host.md#run-the-checkout-example)
- **Guarded dialogs.** Bind covered commands to the focus host or parent layer to prevent activation behind a modal. The guard also handles nested dialogs and restores eligible focus on dismissal. [Slint example](docs/overlays.md)

## Platform support

RC1 targets Windows 11 x64 with Slint 1.19.1, winit and the software renderer. The following environments are from Beta 2 and earlier checks.

| Platform | Published Beta 2 status | Tested environment |
| --- | --- | --- |
| Windows | **Supported** | Stock and extended applications passed on Windows 11 x64 with winit and the software renderer. |
| Linux | **Beta** | Both profiles passed on Fedora 44 under WSLg using Wayland and XWayland. Earlier builds also ran under private Weston and Xvfb. Physical desktop testing is pending. |
| macOS | **Unsupported** | Earlier Intel and Apple Silicon compile checks only. |

All six Beta 2 downstream applications rendered 20 pages, mounted 136 visual controls, checked the `Collection` model and exited successfully. [Beta 2 downstream results](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-2.md#frozen-candidate) · [Earlier virtual display results](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md#local-results)

## Explore the library

| I want to… | Start here |
| --- | --- |
| Find a control or try its example | [136 visual controls and the Collection data model](docs/components.md) |
| Follow the OS theme or accessibility preferences | [Native host preferences](docs/preferences.md) |
| Localize dates and resolve time zones | [Date locale guide](docs/date-locale.md) |
| Enable extended accessibility and overlay behavior | [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md) |
| Ship an application | [License texts, attributions and binary distribution](docs/distribution.md) |
| Contribute a fix or comparison | [Contribution guide](https://github.com/recelilious/chrovelleaf/blob/main/CONTRIBUTING.md) · [Project charter](https://github.com/recelilious/chrovelleaf/blob/main/docs/charter.md) |

## Published release documentation

Beta 2 is the current public release. The website, tutorials and agent guide use the Beta 2 archives. [Beta 2 downloads](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.2) · [Beta 2 documentation](https://recelilious.github.io/chrovelleaf/) · [Beta 2 agent guide](https://recelilious.github.io/chrovelleaf/agents/)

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

**Redistributing the extended source tree?** Preparing the optional kit extracts Slint’s copy of the Inter font, © 2020 The Inter Project Authors. Include its copyright notice and the full SIL Open Font License 1.1 in your distribution. The [Beta 2 kit](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/extended-workspace.md#inter-font-notices-in-prepared-sources) includes both. Preview 7 requires a separate license download. [Preview 7 instructions and checksum](https://github.com/recelilious/chrovelleaf/blob/baa4fcafef357c8c2e64933133a0378730fb7710/docs/extended-workspace.md#inter-font-notices-in-prepared-sources)

## AI participation

Codex assists with research, implementation, testing and review. The project records task ownership, acceptance criteria and verification evidence in its [development schedule](https://github.com/recelilious/chrovelleaf/blob/main/project/schedule.json).
