# Chrovelleaf

Chrovelleaf brings Adobe Spectrum 2 controls to native Slint applications. It exports 136 visual components and one collection data type from `@chrovelleaf`. Applications compile the UI with Rust and use winit at runtime.

## Get started

Use the pinned Git dependency or download the Cargo source archive from **v0.1.0-preview.7**. The quick start builds a native window with a divider and a Save button. The component index lists each public import, its runnable example and known differences. [Quick start](docs/build.md) · [Component index](docs/components.md) · [GitHub prerelease and checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7)

## Platform support for preview 7

| Platform | Status | Verification |
| --- | --- | --- |
| Windows | **Supported** | The external consumer ran on Windows 11 x64 with winit and the software renderer. |
| Linux | **Beta** | Fedora 44 ran Wayland and X11 clients through WSLg (Wayland and XWayland), and on private Weston and Xvfb displays. Physical Linux desktop testing is pending. |
| macOS | **Unsupported** | Intel and Apple Silicon targets received Cargo compile checks only. |

The platform guide describes the tested environments and their limits. [Platform support and observations](https://github.com/recelilious/chrovelleaf/blob/main/docs/platform-gaps.md#platform-support-for-preview-7)

## Optional features

The optional source bundle prepares a Cargo workspace with extended native accessibility and overlay behavior. It keeps the same Slint imports. For example, a modal can block assistive actions on an exiting toolbar while a second window stays interactive. [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md) · [Modal and toolbar comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/modal-collection-action.md)

The optional `date-locale` feature supplies locale profiles and IANA time-zone resolution for date controls. [Date locale guide](docs/date-locale.md)

Development continues on GitHub. [Project charter](https://github.com/recelilious/chrovelleaf/blob/main/docs/charter.md) · [Implementation schedule](https://github.com/recelilious/chrovelleaf/blob/main/project/schedule.json)

## License and attribution

Original Chrovelleaf material is licensed under [Apache-2.0](LICENSE). The generated theme includes values derived from Spectrum design data and React Spectrum S2. The package carries their licenses and attribution in [ui/generated/licenses](https://github.com/recelilious/chrovelleaf/tree/main/ui/generated/licenses). Adobe Spectrum is a design system by Adobe. Chrovelleaf is developed independently of Adobe and Slint. [Distribution audit and binary licensing](docs/distribution.md)

## AI participation

Codex assists with research, implementation, testing and review. The project records the responsible chat, acceptance conditions and verification evidence for each development task.
