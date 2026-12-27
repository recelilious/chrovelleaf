# Platform support and test results

## Platform support for 0.1.0

[Chrovelleaf 0.1.0](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0) supports **Windows 11 x64**. Linux remains **Beta**. Both stock and extended applications passed on Fedora 44 under WSLg Wayland and XWayland. Physical Linux desktops were unavailable. macOS remains **unsupported** with earlier compile checks only. See the [six downstream runs](release-010.md#clean-downstream-results) and the [component evidence](release-acceptance.md).

## Platform support for Beta 1

Both the [stock archive and extended kit](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-beta.1) passed the [six downstream checks](beta-1.md#downstream-results) at `161affc7`. Each application used winit and the software renderer to display 136 controls across 20 pages and verify the Collection binding.

| Platform | Release status | Evidence |
| --- | --- | --- |
| Windows | **Supported** | Windows 11 x64. Both profiles displayed a window and produced a frame report. Both tutorials compiled with the stock archive. |
| Linux | **Beta** | Fedora 44 under WSLg on Wayland and XWayland. The Weston and Xvfb runs below used earlier builds. Physical desktop testing remains open. |
| macOS | **Unsupported** | Earlier Intel and Apple Silicon compile checks only. No runtime tests on a Mac. |

See the [NumberField focus adapter](numberfield-stock-tab.md) and [Windows menu capture setup](menus.md#windows-host-capture-integration) for optional host integrations.

## Platform support for preview 7

| Platform | Release status | Evidence at `4afdc7c` |
| --- | --- | --- |
| Windows | **Supported** | The packaged external application ran on Windows 11 x64 using winit and the software renderer. It mounted all 136 visual components across 20 pages and verified the Collection data binding. |
| Linux | **Beta** | The packaged external application completed the same 20 pages on Fedora 44 under WSL2. The projected displays used WSLg Wayland and WSLg XWayland. Private Weston (Wayland) and Xvfb (X11) provided two additional virtual display paths. Physical Linux desktop rendering, input latency and compositor differences still need hardware tests. |
| macOS | **Unsupported** | Cargo checked the public examples and library features for Intel and Apple Silicon targets from Fedora. Linking, launching and native input, rendering and accessibility on a Mac remain unverified. |

These support levels apply to the preview 7 source archive and its optional extended bundle. The component index records the scope of each comparison and links to known differences. [Component index](components.md) · [Preview 7 verification](release-verification.md#source-preview-7-at-4afdc7c)

### Find the evidence you need

- **Choosing a control** — Open its family and expand the platform evidence for that import. [Component index](components.md)
- **Running a Linux application** — Choose the Wayland or X11 backend and reproduce the first-window test. [Linux quick start](build.md#choose-a-linux-window-protocol)
- **Evaluating a Mac target** — Review the target triples, features and limits of the cross-compilation checks. [Apple targets](#apple-targets)
- **Comparing timing or accessibility** — The observations below give the display, renderer and test conditions for each result.

## Platform-specific observations

| Area | Reproduction or evidence | Consequence for verification |
| --- | --- | --- |
| Windows display | Winit reported 165 Hz at 2560×1440 on Windows 11 build 26200. The software-rendered ListView benchmark matched painted row markers to DXGI desktop images. | With one million rows, adjacent matched images during wheel scrolling had p50/p95 intervals of 6.07/6.54 ms. The report also gives gaps between nonconsecutive markers, input-to-desktop timing, delegate counts and idle measurements. [ListView benchmark and sampling limits](performance-listview.md) |
| Native separator | Stock Slint 1.19.1 has `accessible-orientation` but no separator role. S2 renders Divider with React Aria Separator. | Stock Divider omits the role. The [opt-in native semantics overlay](native-semantics.md) adds separator and orientation through the existing winit accessibility tree. |
| Auto static color | S2 style/tokens.ts computes LCH lightness from the container background and selects white below 49.44, black above. Explicit white/black staticColor supplies an opposite container color in style-utils.ts. | The native API needs an effective container color override for custom surfaces. Sample saturated backgrounds as well as black, white and both sides of the threshold. |
| Fonts | S2 Fonts.tsx preloads Adobe Clean Spectrum VF from Typekit and selects scripts by locale. | Match a locally available font in both renderers and record its identity. Treat Adobe Clean comparison and fallback comparison as separate conditions. |
| Artwork | React Spectrum's NOTICE.txt identifies three other Adobe icon packages. Their linked 1.0.1 licenses specify CC BY-ND 4.0. The pinned S2 package also contains distinct s2wf-icons, ui-icons and illustration directories. | Trace each chosen asset to its exact collection and license. Review permission for transformations before distributing converted or modified geometry. Keep reference-only assets outside the runtime crate. |

[Slint role definitions](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/enums.rs) · [S2 sources](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) · [Upstream notice](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/NOTICE.txt) · [Referenced workflow icon license](https://unpkg.com/@adobe/react-spectrum-workflow@1.0.1/LICENSE)

## Apple targets

On 2026-12-02, the external example with Divider at commit 191effe passed Rust target checks for Apple Silicon and Intel using Fedora 44 WSL2 and Rust 1.96.0. These checks compile the example's Slint UI and type-check its Rust dependencies for the given target. Linking, launching, native rendering, VoiceOver, IME and presentation timing require a macOS host.

At commit `aba97db`, both Apple targets also passed `cargo +1.96.0 check --locked` for the library with the `native-preferences` feature, its consumer's `native-preferences` example, and the artwork, content, indicators and selection application manifests. The host was Fedora 44 WSL2. These results cover the AppKit bindings at compile time. The platform matrix reserves runtime evidence for an application launched on macOS.

```sh
rustup target add --toolchain 1.96.0 aarch64-apple-darwin x86_64-apple-darwin
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  cargo +1.96.0 check --locked --manifest-path examples/consumer/Cargo.toml --target "$target" || exit 1
done
```

The extended workspace at `d9f7cb75` also passed locked Apple target graph verification and `cargo check` for both triples from Windows. These checks covered the prepared Slint compiler and runtime, including the registry macOS Accessibility adapter on the selected dependency path. Native macOS acceptance still requires a Mac. [Extended Apple workspace evidence](extended-workspace-verification.md#apple-desktop-graph-and-cross-target-checks)

### Target checks from the public API archive

On December 2 the complete public consumer and optional preferences consumer passed Rust 1.96.0 target checks for both `aarch64-apple-darwin` and `x86_64-apple-darwin` in Fedora 44 WSL2. The source artifact was the 150-file archive at `2e668893f10d90a67a88286c564cce9bc050896c`, SHA-256 `0902266bedcf6674c428805056f6723b396c6da0b3542b21143019e38fcc81b7`. Cargo resolved both the build and optional runtime dependencies to its extracted directory. The generated public UI contains 136 components and binds Collection as data. Both checks finished before linking. No macOS application was launched.

To reproduce with that retained archive, set `archive` to its absolute path and run from a checkout containing the revision.

```sh
set -e
revision=2e668893f10d90a67a88286c564cce9bc050896c
stage=$(mktemp -d)
git archive "$revision" examples/consumer | tar -x -C "$stage"
tar -xf "$archive" -C "$stage"
sed -i 's|path = "\.\./\.\."|path = "../../chrovelleaf-0.1.0"|g' "$stage/examples/consumer/Cargo.toml"
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  cargo +1.96.0 check --locked --manifest-path "$stage/examples/consumer/Cargo.toml" \
    --features public-api,native-preferences --example public-api --example native-preferences --target "$target"
done
```

### Optional features in the source package

Fedora 44 WSL2 also cross-checked the package at `fb3fcff10570366940a2c11df1e96aa9d13703fc` (156 members, SHA-256 `cf2166525e2f2cce0defc54ef089cb8019be77a4a696473ea178568f349d026a`). For both Apple targets the external date-locale example compiled its UI against the extracted package. The library itself passed `cargo check --locked --all-features`, including the optional file chooser, host preferences and date/zone adapter. Both checks used Rust 1.96.0 and stopped before linking.

To repeat, extract `examples/date-locale-consumer` from that revision into the staging directory in the example above, beside the unpacked crate. Change both of its Chrovelleaf path dependencies to `../../chrovelleaf-0.1.0`. For each target, run the following commands.

```sh
cargo +1.96.0 check --locked --target "$target" --manifest-path "$stage/examples/date-locale-consumer/Cargo.toml"
cargo +1.96.0 check --locked --all-features --target "$target" --manifest-path "$stage/chrovelleaf-0.1.0/Cargo.toml"
```

## Available runtime hosts

The project can run local Windows 11 and Fedora 44 WSL2 clients. WSLg Wayland, WSLg XWayland, independent Weston headless and standalone X.Org Xvfb each have their own evidence. No Mac or physical Linux graphical desktop was available for the current verification cycle. Keep their runtime cells untested until an actual local run is available. [Isolated Fedora servers](linux-servers.md) · [Linux accessibility](linux-accessibility.md)
