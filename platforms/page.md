# Platform support · Chrovelleaf Beta 1

https://recelilious.github.io/chrovelleaf/platforms/

Use Beta 1 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.

## Windows

Supported on Windows 11 x64. Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The [first window guide](https://recelilious.github.io/chrovelleaf/guides/first-window/) uses Slint’s software renderer.

## Linux

Beta. The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.

[Set up Fedora under WSLg](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-wslg.md) · [Virtual display checks](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/linux-servers.md)

## macOS

Unsupported. The project has compile checks for Intel and Apple Silicon. Neither target has a verified desktop runtime.

## Choosing a package

Start with the [stock Cargo archive](https://recelilious.github.io/chrovelleaf/guides/first-window/) from Beta 1. Earlier previews have the same filename. Check the SHA-256 before extracting it. The [extended workspace](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/extended-workspace.md) adds native accessibility and overlay behavior through patched dependencies. Check the [licensing and distribution guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/distribution.md) before shipping an application.

Both packages passed the [six downstream checks](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-1.md#downstream-results) with software rendering on Windows and both WSLg client paths.

## Upgrading from Preview 8

- For Windows menus, enable `windows-menu-capture` on the runtime dependency and use the [single-window runner](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/menus.md#windows-host-capture-integration) to cancel a press on capture loss. 
- Bind [ActionBar enabled](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/actions.md#actionbar-behind-a-modal) to the parent layer’s input state to block commands under a dialog. 
- When disabling a focused NumberField, use the optional [Tab and Shift+Tab adapter](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/numberfield-stock-tab.md) to hand off focus. 

[Release notes and known differences](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.1)
