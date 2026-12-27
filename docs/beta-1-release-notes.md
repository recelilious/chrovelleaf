Chrovelleaf Beta 1 brings **136 native controls and the `Collection` model** to Rust and Slint. The application owns its winit window and imports controls from `@chrovelleaf`. No browser or JavaScript runtime is required.

[Candidate source](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245) · [Changes since Preview 8](https://github.com/recelilious/chrovelleaf/compare/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a...161affc76d4dc2a9f3b2671119165b4a1ba0f245) · [Downstream verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-1.md#downstream-results)

## Upgrading from Preview 8

- **Windows menus** can cancel a press when the window loses mouse capture. Enable `windows-menu-capture` on the runtime dependency and use `chrovelleaf::menus::WindowsMenuCapture::run(&ui)` for one main window. Multi-window hosts should install one guard per window. [Integration guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/menus.md#windows-host-capture-integration)
- **ActionBar** can block commands while a dialog covers it. Bind `enabled` to the host's background eligibility or to the parent layer's `interactive` output. Stock Slint may still expose disabled controls to accessibility clients. [Binding example](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/actions.md#actionbar-behind-a-modal)
- **NumberField** has an optional stock adapter for Tab and Shift+Tab after disabling a focused editor. [Keyboard setup](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/numberfield-stock-tab.md)
- **Large collections** benefit from changes to keyed selection and ListView viewport updates. The [performance report](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/performance-listview.md) separates controller work from drawing. Experimental rendering and incremental text profiles are opt-in.

## Choose a source package

Start with **`chrovelleaf-0.1.0.crate`** for stock Slint. Download `SHA256SUMS` from this release and compare the SHA-256 before extraction. Preview 8 used the same filenames and a different revision. The Beta 1 stock digest is `7e3331af239feda43e05ae36224e44c9dafe97d55f1ea33b1370f8c22718c6c6`.

Run `tar -xf chrovelleaf-0.1.0.crate` in a fresh directory next to your app. With the extracted folder and application as siblings, include the following in Cargo.toml.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.0", default-features = false }
slint-build = "=1.19.1"
```

Use Slint `=1.19.1` with winit. Register `chrovelleaf::library_paths()` in the build script, then import the desired controls in Slint. The [first-window lesson](https://recelilious.github.io/chrovelleaf/guides/first-window/) and [component reference](https://recelilious.github.io/chrovelleaf/components/) currently use Preview 8. Use the Beta 1 archive above for the new host integrations. Match any runtime dependency to the same source.

Choose **`chrovelleaf-extended-0.1.0-v1.tar.gz`** for the optional [prepared workspace](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/extended-workspace.md). It contains the same crate, provider isolation support, fractional Divider placement and a Windows fix for injected supplementary Unicode packets. That fix concerns injected input. IME composition and clipboard input use separate paths.

`source-audit.json` records the stock package inventory. Both packages are source distributions. No crates.io publication is part of this release.

## Platform status

| Platform | Status | Checks on these archives |
| --- | --- | --- |
| Windows 11 x64 | Supported | Stock and extended desktop consumers passed. |
| Linux | Beta | Both profiles passed on Fedora 44 under WSLg using native Wayland and X11 through XWayland. |
| macOS | Unsupported | No runtime test. Earlier compile checks only. |

All six external consumers rendered 20 pages with the software renderer, covered the 137 imports and exited successfully. Earlier Linux virtual-display checks supplement the WSLg runs. Physical Linux desktops, exact pixel parity, sustained high refresh rates and end-to-end latency remain outside these results. See [open validation work](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-acceptance.md).

Chrovelleaf is an independent implementation of Adobe Spectrum 2. [License and attribution](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/release-licenses.md)
