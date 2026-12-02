# Architecture

A consumer registers the crate's named library path with the Slint compiler in its Rust build script. The compiler resolves `@chrovelleaf` to `ui/chrovelleaf.slint`, compiles the imported components into the application and includes generated bindings through `slint::include_modules!()`. The application creates the window, selects winit and owns the event loop. Each application selects its renderer and enables the Slint accessibility feature. The verified example uses the software renderer and system fonts. [Consumer build guide](build.md)

## Package and API boundaries

The public entry re-exports controls, public enums and the application theme. Controls compose internal Slint elements and interaction primitives. Consumers bind public properties and callbacks and can supply local overrides for supported theme values. The Rust build helper resolves resources relative to the installed crate. Moving the source checkout after packaging does not change an unpacked consumer's imports.

`ChrovelleafTheme` supplies dark appearance, coarse-input density, reduced motion and an optional font family. The host can switch these through generated bindings. Control geometry is expressed in logical pixels. Slint applies display scaling. A control that selects an automatic static color accepts the effective container color to resolve contrast on custom surfaces. [Control contract](contract.md) · [Divider implementation and example](divider.md)

## Data and behavior

The acquisition tool checks the two upstream archive digests. The token generator follows aliases and records upstream data paths, themes and consumer properties. Generated Slint values ship in the crate along with the corresponding license and copyright notices. Node.js and the Chromium reference fixture are development tools. The native application uses compiled Slint. [Token mapping](token-mapping.md) · [Reference capture](reference.md)

Internal Pressable coordinates focus, keyboard activation, pointer capture, disabled and pending transitions. Higher-level controls own their visual states, value transitions and accessible role. Edit controls delegate native text editing and composition to Slint. Shared keyboard rules belong to the control contract, while family-specific input sequences are checked against the pinned reference. [Pressable contract and traces](pressable.md) · [Family contracts](foundation-families.md)

## Verification and release

Each control has an upstream inventory record, an owning task and separate platform cells. Peer review ties native screenshots, input traces and platform accessibility observations to the tested fixture. WSLg and physical Linux desktop targets have separate cells. Cross compilation alone supplies no window or accessibility observation. An independent package verifier extracts the archive, builds a fresh external application and optionally exercises its native window. The root coordinator reports checks from the local host to GitHub. [Coverage matrix](../research/coverage.json) · [Local CI](local-ci.md) · [Platform observations](platform-gaps.md)
