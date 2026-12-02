# Platform observations

| Area | Reproduction or evidence | Consequence for verification |
| --- | --- | --- |
| Windows display | On the launch host, Get-CimInstance Win32_VideoController returned 2560×1440 at 164 Hz for the RTX 4070 Ti SUPER. Windows 11 build 26200. | Capture per-frame presentation data for the target window on the active display. The mode query alone supplies no frame-time or latency measurement. |
| Native separator | Slint 1.19.1 AccessibleRole has no separator variant. Its Orientation enum describes widget layout. S2 renders Divider with React Aria Separator. | Record and observe the gap when testing the accessibility tree. A fake button or text node would misrepresent the control. A portable Slint API addition or an integration with the platform accessibility adapter is required to express the exact role. |
| Auto static color | S2 style/tokens.ts computes LCH lightness from the container background and selects white below 49.44, black above. Explicit white/black staticColor supplies an opposite container color in style-utils.ts. | The native API needs an effective container color override for custom surfaces. Sample saturated backgrounds as well as black, white and both sides of the threshold. |
| Fonts | S2 Fonts.tsx preloads Adobe Clean Spectrum VF from Typekit and selects scripts by locale. | Match a locally available font in both renderers and record its identity. Treat Adobe Clean comparison and fallback comparison as separate conditions. |
| Artwork | React Spectrum's NOTICE.txt identifies three other Adobe icon packages. Their linked 1.0.1 licenses specify CC BY-ND 4.0. The pinned S2 package also contains distinct s2wf-icons, ui-icons and illustration directories. | Trace each chosen asset to its exact collection and license. Review permission for transformations before distributing converted or modified geometry. Keep reference-only assets outside the runtime crate. |

[Slint role definitions](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/enums.rs) · [S2 sources](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) · [Upstream notice](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/NOTICE.txt) · [Referenced workflow icon license](https://unpkg.com/@adobe/react-spectrum-workflow@1.0.1/LICENSE)

## Apple targets

On 2026-12-02, the external example with Divider at commit 191effe passed Rust target checks for Apple Silicon and Intel using Fedora 44 WSL2 and Rust 1.96.0. These checks compile the example's Slint UI and type-check its Rust dependencies for the given target. Linking, launching, native rendering, VoiceOver, IME and presentation timing require a macOS host.

```sh
rustup target add --toolchain 1.96.0 aarch64-apple-darwin x86_64-apple-darwin
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  cargo +1.96.0 check --locked --manifest-path examples/consumer/Cargo.toml --target "$target" || exit 1
done
```

## Available runtime hosts

The project can run local Windows 11 and Fedora 44 WSL2 clients. WSLg Wayland, WSLg XWayland, independent Weston headless and standalone X.Org Xvfb each have their own evidence. No Mac or physical Linux graphical desktop was available for the current verification cycle. Keep their runtime cells untested until an actual local run is available. [Isolated Fedora servers](linux-servers.md) · [Linux accessibility](linux-accessibility.md)
