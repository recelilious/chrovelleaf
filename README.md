# Chrovelleaf

Chrovelleaf is an independent open-source project to bring Adobe Spectrum 2 controls to native Slint applications. The target is an importable Slint component library backed by Rust and winit on Windows, macOS, Wayland and X11.

The library is in development. Build the local Cargo package and import its Slint entry in a standalone application using the [build guide](docs/build.md). The [Divider guide](docs/divider.md) and the [content and provider guide](docs/content-contract.md) document the native controls. The release baseline covers 137 upstream components and parts. The [schedule](https://github.com/recelilious/chrovelleaf/blob/main/project/schedule.json) tracks implementation and the [charter](https://github.com/recelilious/chrovelleaf/blob/main/docs/charter.md) defines acceptance. The crate has not been published to a registry.

The [component index](docs/components.md) lists public import names, runnable examples and platform verification by family.

See the [Button guide](docs/button.md) for its Slint API, example, and browser-to-native verification.

The [actions guide](docs/actions.md) covers action and toggle buttons, links, grouped selection, and the external example.

`ProgressBar`, `ProgressCircle` and `Meter` are available through the same Slint import. [Indicator API](docs/indicators-contract.md) · [Example and platform verification](docs/indicators-verification.md)

See the [transfer guide](docs/transfer.md) for the drag preview, drop zone and native file chooser example.

The optional `date-locale` feature supplies locale profiles and IANA time-zone resolution to Rust applications using the date controls. [Date locale guide](docs/date-locale.md)

## License and attribution

Original Chrovelleaf material is licensed under [Apache-2.0](LICENSE). The generated theme includes values derived from Spectrum design data and React Spectrum S2. The package carries their licenses and attribution in [ui/generated/licenses](https://github.com/recelilious/chrovelleaf/tree/main/ui/generated/licenses). Adobe Spectrum is a design system by Adobe. Chrovelleaf is developed independently of Adobe and Slint. [Distribution audit and binary licensing](docs/distribution.md)

## AI participation

Codex assists with research, implementation, testing and review. The project records the responsible chat, acceptance conditions and verification evidence for each development task.
