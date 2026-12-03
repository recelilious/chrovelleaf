# Chrovelleaf

Chrovelleaf brings Adobe Spectrum 2 controls to native Slint applications. It exports 136 visual components and one collection data type from `@chrovelleaf`. Applications compile the UI with Rust and use winit at runtime.

Build a first window with a button and a divider using the pinned Git dependency or an unpacked Cargo archive. The guide includes the Cargo configuration, Slint window and Rust entry point. [Build a native application](docs/build.md)

The optional source bundle prepares a Cargo workspace with extended native accessibility and overlay behavior. It keeps the same Slint imports. For example, a modal can block assistive actions on an exiting toolbar while a second window stays interactive. [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md) · [Modal and toolbar comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/modal-collection-action.md)

Find each public import, its runnable example, the comparisons performed and known differences in the component index. The project exercises Windows and Linux clients locally. Apple target checks and physical desktop coverage are recorded separately. [Component index](docs/components.md) · [Platform observations](https://github.com/recelilious/chrovelleaf/blob/main/docs/platform-gaps.md)

The optional `date-locale` feature supplies locale profiles and IANA time-zone resolution for date controls. [Date locale guide](docs/date-locale.md)

The library is in development. Its source is available from GitHub. Registry publication is pending. [Project charter](https://github.com/recelilious/chrovelleaf/blob/main/docs/charter.md) · [Implementation schedule](https://github.com/recelilious/chrovelleaf/blob/main/project/schedule.json)

## License and attribution

Original Chrovelleaf material is licensed under [Apache-2.0](LICENSE). The generated theme includes values derived from Spectrum design data and React Spectrum S2. The package carries their licenses and attribution in [ui/generated/licenses](https://github.com/recelilious/chrovelleaf/tree/main/ui/generated/licenses). Adobe Spectrum is a design system by Adobe. Chrovelleaf is developed independently of Adobe and Slint. [Distribution audit and binary licensing](docs/distribution.md)

## AI participation

Codex assists with research, implementation, testing and review. The project records the responsible chat, acceptance conditions and verification evidence for each development task.
