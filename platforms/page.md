# Platform support · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/platforms/

Use Beta 2 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The [first window guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) uses Slint’s software renderer.

## Linux

Beta. The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/linux-wslg.md) · [Earlier virtual display checks](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/linux-servers.md)

## macOS

Unsupported. Earlier Intel and Apple Silicon compile checks are available. Beta 2 has no Mac desktop verification.

## Choosing a package

Start with the [stock Cargo archive](https://recelilious.github.io/chrovelleaf/guides/first-window/). The [matching extended bundle](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.2/chrovelleaf-extended-0.1.0-beta.2-v1.tar.gz) adds native accessibility and overlay behavior through patched dependencies. Compare the download against its entry in [SHA256SUMS](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-beta.2/SHA256SUMS). Follow the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/distribution.md) before shipping an application.

Both packages passed the [six downstream checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-2.md#frozen-candidate) with software rendering on Windows and both WSLg client paths.

## Upgrading to Beta 2

- Keep the `@chrovelleaf` import and `library_paths()` build setup. Pin the resolved package to `0.1.0-beta.2`.
- For a single Windows window, the opt-in `windows-host` runtime feature combines menu capture cancellation, NumberField Tab handoff and system preference updates. Applications with their own event loop can keep the low-level adapters. [Windows host setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/windows-host.md)
- For stock modal dialogs, use one `OverlayFocusHost` per window. Bind background commands to `background-enabled`, set `guard-actions: true` and bind child commands to `actions-enabled` with their existing eligibility. Stock Slint can still expose covered content as disabled or readable. The extended profile provides full provider isolation. [Guarded dialog setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md#stock-modal-commands)

[Release notes and known differences](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.2)
