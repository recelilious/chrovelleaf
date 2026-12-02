# Reproduce the content family checks

The [public API contract](content-contract.md) identifies the pinned component source, defaults, and native mappings. The [generated token map](content-tokens.md) explains the field size, density, label-color, and placeholder inputs. Provider surfaces and foreground colors come from the shared Spectrum tokens. The example requests installed fonts and uses a solid rectangle for its baseline graphic. The family introduces no redistributed fonts, icons, or images. Derived design data uses the existing [Spectrum and S2 license files](../ui/generated/licenses/).

## Standalone application

The example is a separate Rust application with a pinned Slint 1.19.1 build dependency. It imports all nine widgets using `@chrovelleaf`, demonstrates explicit nested Provider bindings, and displays both top and side values. The example's one French amount is a demonstration callback. Production hosts can bind their locale formatter to `format-number(locale, value)` or supply the final display string.

```powershell
cargo run --locked --manifest-path examples/content-consumer/Cargo.toml
```

Run the crate-archive smoke check with an ignored output directory. It extracts the package, checks that the content Slint modules and tokens are included and the development fixtures are absent, then compiles the example against the extracted crate.

```powershell
node tools/check-content-package.mjs .project-local/content
```

## Reference and Windows comparison

Use the pinned npm dependencies and Chromium installation described in the [reference guide](reference.md). The content capture accepts an alternate reference dependency directory, which lets an independent worktree reuse the primary checkout's installation.

```powershell
$project = 'E:/Dev/chrovelleaf'
$captures = "$project/.project-local/content"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'

node tools/generate-content-tokens.mjs --check "$project/.project-local"
node reference/content.mjs "$project/reference" "$captures/reference"
cargo build --locked --manifest-path examples/content-consumer/Cargo.toml
$client = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-content-consumer.exe"
& "$project/tools/with-desktop.ps1" -Program $client -ArgumentList @('--capture', "$captures/windows")
node tools/compare-content.mjs "$captures/reference" "$captures/windows"
& "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', "$PWD/tools/check-content-uia.ps1", '-Executable', $client
)
```

The browser checks the actual S2 components at 640 × 820 CSS px, DPR 1, with color scheme and pointer-density profiles crossed. The document uses en-US, nested fr-FR and ar, locally installed Arial and Georgia, blocked network font requests, and reduced motion for a stable skeleton sample. Native snapshots use 640 × 820 logical pixels, a scale factor of 1, winit and software rendering. Windows requests Arial and Georgia. The native application changes the scheme and density live, forwards a synthetic navigation request through the two provider scopes, and verifies a live hidden-slot layout change. No fixture sends global mouse or keyboard input.

| Control | State and comparison |
| --- | --- |
| Content | Two children preserve order and the named slot. The browser removes the div and children in the hidden case. Native layout gives the hidden slot zero height, and Windows UI Automation confirms the children disappear. |
| Header and Footer | Chromium exposes one application banner and one content-info landmark with generic section descendants. The native default maps to Slint's banner and content-info roles. The Windows UIA test checks their named group nodes, passive generic section labels, and the absence of both landmark groups after hiding. The managed UIA API used by the test observes Group rather than the more specific ARIA role. |
| Heading | The reference asserts H2, H3 and the six unstyled font sizes at a 14 px base. Native tests the same size mapping, the default level, a fixed font-size override, invalid level normalization, and the accessible text label. The platform node carries no heading level. |
| Text | Reference verifies wrapping, CSS ellipsis, non-mounted hidden text, and inert skeleton text. Native captures show wrapping and the ellipsis, compare the layout heights, verify zero height for hidden text and sample the static placeholder color. Windows UIA exposes the full text of the elided string and excludes hidden and skeleton content. |
| Keyboard | Chromium renders a `kbd` element. Slint exposes one passive text label, honors the explicitly selected font and removes its hidden variant from the UIA tree. |
| LabeledValue | Chromium measures all four sizes at each density, side layout in both directions, the empty-label case, values formatted in the nested locale and the exact displayed text. Native checks the same top-size geometry, form minimum height and the locale callback and invariant fallback. Side layout is visible in the LTR and RTL captures. |
| CenterBaseline | For a short graphic with an 18 px line and a 32 px graphic with a 24 px line, the row sizes are 18 and 32 px and the graphic offsets are 5 and 0 px. Reference marker offsets are 14 and 23 px. The host supplies the native line metrics and both captures sample the same opaque green pixel. |
| Provider | The captures compare opaque base, nested layer-1 and sibling layer-2 pixels in both schemes. Native assertions confirm transparent backdrop inheritance, sibling isolation, the language used by the nested formatter and routing to the parent callback. |

## Fedora WSLg

Run both feature sets separately as described in [the protocol guide](linux-wslg.md). Use an ignored absolute output directory and the provisioned Fedora session. The native example requests DejaVu Sans and DejaVu Serif under Linux.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
export SLINT_SCALE_FACTOR=1
export LC_ALL=C.UTF-8
capture_root=/mnt/e/Dev/chrovelleaf/.project-local/content
client="$CARGO_TARGET_DIR/debug/chrovelleaf-content-consumer"

cargo +1.96.0 build --locked --no-default-features --features wayland --manifest-path examples/content-consumer/Cargo.toml
python3 tools/linux/smoke.py --timeout 20 wayland -- "$client" --frameless
env -u DISPLAY "$client" --frameless --capture "$capture_root/wslg-wayland"
node tools/compare-content.mjs "$capture_root/reference" "$capture_root/wslg-wayland"

cargo +1.96.0 build --locked --no-default-features --features x11 --manifest-path examples/content-consumer/Cargo.toml
python3 tools/linux/smoke.py --timeout 20 x11 -- "$client"
env -u WAYLAND_DISPLAY "$client" --capture "$capture_root/wslg-xwayland"
node tools/compare-content.mjs "$capture_root/reference" "$capture_root/wslg-xwayland"
```

## Differences and platform evidence

Different font engines and installed faces can give different line boxes and glyph pixels. Native wrap and ellipsis use the renderer's text layout. The named slot requires explicit host placement, and hiding a slot leaves its parent's layout spacing until the host conditionally removes the wrapper. HTML heading margins, section-driven landmark detection, the `kbd` semantic role, and automatic locale direction detection use explicit native control properties or remain adapter gaps. The text placeholder is a static bar, while the web skeleton paints per-line boxes with a two-second shimmer when motion is enabled. The fixture does not exercise physical display timing, screen readers, or other installed font families.

On 2 December 2026, the launch host produced the following evidence. The browser was Chromium 141.0.7390.37 with the pinned Playwright installation. For the three four-profile native runs, the 120 px wrap sample measured 49 px high and the elided line measured 17 px, versus 48 and 16 px in Chromium. The four LabeledValue heights were 36, 43, 50 and 57 px at fine density and 42, 53, 61 and 69 px at coarse density in both renderers.

| Platform | Observed result |
| --- | --- |
| Windows 11 build 26200, winit/software | All four profiles passed. Base, layer-1, layer-2, and graphic pixel probes matched Chromium. CenterBaseline row sizes, graphic offsets and supplied baseline offsets matched. The Windows UIA fixture verified named groups, text names, passive semantics, and LTR and RTL side-label position and reading order. The separate consumer compiled against the extracted Cargo crate. |
| Fedora 44 WSLg XWayland, winit/software | All four profiles passed with the same sampled colors and geometry as Windows. The smoke harness traced the X11 socket, confirmed an IsViewable top-level on an XWAYLAND server, and received Slint software frame evidence. Platform accessibility was untested. |
| Fedora 44 WSLg Wayland, winit/software | All four profiles passed using the example's `--frameless` option. The smoke harness traced the Wayland socket, a configured top-level and a committed 640 × 820 shared-memory buffer. Slint reported a software-rendered frame. With window decorations enabled, the compositor connection repeatedly reset before the full sequence completed. The library leaves window decorations to the host. Platform accessibility was untested. |
| macOS winit, native Linux Wayland, native Linux X11 | Untested. |
