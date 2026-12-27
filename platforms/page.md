# Platform support · Chrovelleaf Preview 8

https://recelilious.github.io/chrovelleaf/platforms/

Use Preview 8 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The [first window guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) uses Slint’s software renderer.

## Linux

Beta. The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Other checks used private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/linux-wslg.md) · [Virtual display checks](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/linux-servers.md)

## macOS

Unsupported. The project has compile checks for Intel and Apple Silicon. Neither target has a verified desktop runtime.

## Choosing a package

Start with the stock Cargo archive. The [extended workspace](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/extended-workspace.md) adds native accessibility and overlay behavior through patched dependencies. Check the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/distribution.md) before shipping an application.

[Release notes and known differences](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.8)
