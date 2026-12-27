Chrovelleaf is an independent implementation of Adobe Spectrum 2 for Rust and Slint. Beta 2 keeps the `@chrovelleaf` import and adds an opt-in Windows host and dialog action guards. Native apps run on winit without a browser or JavaScript runtime.

**[Build your first window](https://recelilious.github.io/chrovelleaf/guides/first-window/)** · [Browse 137 imports](https://recelilious.github.io/chrovelleaf/components/) · [Verification and checksums](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-2.md#frozen-candidate)

## What changed

- **One Windows host.** Enable `windows-host` on the runtime dependency to combine menu capture cancellation, NumberField keyboard navigation and Windows preferences. Existing low-level integrations remain available. [Setup](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/windows-host.md) · [Print queue example](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7/examples/windows-host)
- **Guarded dialogs.** Opt in with `guard-actions: true` and bind command eligibility to the focus host or parent layer. This blocks activation behind a modal and protects a covered outer dialog. Stock Slint may still expose disabled nodes to assistive technology. [Binding example](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/overlays.md)
- **Versioned archives.** The Cargo version, filenames and extracted folder now include `-beta.2`. When upgrading, update both the path and exact version in your app. Keep runtime and build dependencies on the same copy.

## Choose a download

Start with **`chrovelleaf-0.1.0-beta.2.crate`** for stock Slint 1.19.1. Download `SHA256SUMS`, verify the entry for that filename and extract the archive in a new directory. Its SHA-256 is `a14210d9e1563651717e2c4885d5c915aa5e2b33e14265ff857e337bb813ade7`.

Place your app beside the extracted directory. Keep the existing `library_paths()` registration in `build.rs`. See the [quick start](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/build.md#build-the-first-window) for the Slint runtime features and complete example.

```toml
[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.0-beta.2", version = "=0.1.0-beta.2", default-features = false }
slint-build = "=1.19.1"
```

Choose **`chrovelleaf-extended-0.1.0-beta.2-v1.tar.gz`** for the optional prepared workspace with full modal provider isolation, fractional Divider placement and support for injected Windows supplementary Unicode packets. Verify its own checksum and follow the included README. The kit embeds the same stock crate.

`source-audit.json` lists the stock files and their origins. Both downloads are source distributions. This pre-release is available through GitHub only.

## Platform support

| Platform | Status | Beta 2 verification |
| --- | --- | --- |
| Windows 11 x64 | Supported | Both profiles opened visible windows and reported software frames. |
| Linux | Beta | Both profiles passed on Fedora 44 under WSLg Wayland and XWayland. Physical Linux desktops remain untested. |
| macOS | Unsupported | Earlier compile checks only. |

All six independently built applications rendered 20 pages, mounted 136 visual components, verified the `Collection` model and exited successfully. The checks cover software rendering and live presentation. Pixel parity and high-refresh performance remain separate work.

[Known limits](https://github.com/recelilious/chrovelleaf/blob/main/docs/beta-2.md#remaining-limits) · [License and attribution](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/distribution.md)
