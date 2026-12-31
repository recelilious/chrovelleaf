# Color control verification

## Horizontal slider height

An independent Windows x64 client imported the public 0.1.2 archive with Slint 1.19.1, winit/software, scale 1. With the same 240 px width, stretching the height from 46 to 170 px moved the visible Hue caption to rows 81–90 relative to the control. The 24 px track still began at row 22. The two text items were vertically centered in the whole control. The preferred-height layout also clipped part of the text behind the track.

After anchoring both text boxes at the top, ordinary input placed the text at rows 5–14 in both layouts. Coarse input placed it at rows 6–17 with heights 50 and 170 px. The first 46 or 50 rows matched pixel for pixel across heights, including when only the output was shown. These ink bounds depend on the test font. Directed presses at one quarter of the track produced 90° and Right produced 91° before and after the fix. A press 12 px above the stretched bottom missed the track as expected.

The light profile below checks both text regions and compares the same rendered strip at two heights. This regression used the local renderer, without a physical pointer or additional platform runs.

## Reproduce

The external consumer imports all six controls through `@chrovelleaf` and pins Slint 1.19.1. Its interactive example uses the native winit software backend. The capture mode adds targeted Slint window events for input and reads the software framebuffer. The browser fixture runs the pinned Spectrum packages at Chromium's sRGB profile and sends input to its own page. Both fixtures use synthetic colors, a 624 × 470 logical-pixel board, 1× scale, fine input, light and dark themes, and dedicated RTL and disabled profiles. Arial is requested for the board. Fedora uses its installed font fallback when Arial is unavailable. The comparison excludes text rasterization.

Run in the colors worktree on Windows with the upstream archives and reference dependencies already installed in the main checkout.

```powershell
$shared = 'E:/Dev/chrovelleaf/.project-local'
$dependencies = 'E:/Dev/chrovelleaf/reference'
$artifacts = "$shared/colors"
$env:CARGO_TARGET_DIR = "$shared/cargo-target"
node tools/generate-colors-tokens.mjs --check $shared
$releaseAudit = "$artifacts/distribution/$(git rev-parse HEAD)"
node tools/check-consumer-package.mjs --audit --save-archive $releaseAudit
node tools/check-consumer-package.mjs --fixture colors-consumer --archive "$releaseAudit/chrovelleaf-0.1.0.crate"
cargo run --locked --manifest-path examples/colors-consumer/Cargo.toml
node reference/colors.mjs $dependencies "$artifacts/browser"
cargo build --locked --manifest-path examples/colors-consumer/Cargo.toml
$env:SLINT_SCALE_FACTOR = '1'
foreach ($profile in 'light', 'dark', 'rtl', 'disabled') {
    & ./tools/with-desktop.ps1 -RequireQuotaGate -Program "$env:CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer.exe" -ArgumentList @('--capture', "$artifacts/windows", $profile)
    if ($LASTEXITCODE -ne 0) { throw "Native color fixture failed in $profile" }
}
node reference/compare-colors.mjs "$artifacts/browser" "$artifacts/windows" $dependencies
node reference/check-color-comparison.mjs "$artifacts/browser" "$artifacts/windows" $dependencies
```

The comparison uses all four reference profiles by default. The regression check works on private copies of a complete capture. It verifies rejection of a missing profile, a missing named state, a missing event sequence, an empty channel vector and matching screenshots cropped to one pixel.

Close the interactive consumer when finished. From PowerShell, run WSLg validation through the project Fedora queue. The runner builds separate Cargo feature sets for the two display protocols and checks each client connection and software frame before capturing the same profiles. The Wayland test window uses `--frameless` because the decorated WSLg client lost its connection after committing its first shared-memory frame on this host.

```powershell
& E:/Dev/chrovelleaf/tools/with-linux.ps1 -Worktree (Get-Location).Path `
  -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; bash tools/check-colors-wslg.sh /mnt/e/Dev/chrovelleaf/.project-local/colors'
```

Use the same comparator for the resulting `wayland` and `xwayland` directories. Each `comparison.json` includes its color/pixel samples and event order. Screenshots and raw captures remain in the main checkout's ignored directory. The reference, fixtures and generators stay outside the Cargo archive.

## Common test cases

| Control | Compared observations |
| --- | --- |
| ColorArea | RGB 25% press, drag and release outside, Shift+Right and Page Up, host synchronization, disabled, RTL and initial RGB gradient. Drag thumb and loupe interiors matched. The native-only fixture also asserts HSL hue/lightness, fixed saturation and alpha, and cancellation before release. |
| ColorField | Hex byte carry, shorthand Enter, incomplete blur and 72% channel commit. Native-only checks cover clearing, invalid text, canonical host replacement on the next event-loop turn, a six-digit high RGB value and subsequent increment/decrement. |
| ColorSlider | Horizontal alpha click at 25% (75% in RTL), Shift+Right, End, disabled, checker intersections, vertical lightness gradient and focused thumb interior. Native-only checks click the vertical track at 75% and page back to 65%. |
| ColorSwatch | Translucent sample over gray/white quadrants and the red slash through the transparent sample. |
| ColorSwatchPicker | First selected border and fill in both themes. Native-only checks skip the disabled swatch, select a visually identical second key, cancel on an outside release, and preserve selection when the model order reverses. |
| ColorWheel | Bottom gives 90°, center does not change hue, right returns to zero, Left wraps to 359°, and disabled ignores input. The state trace retains HSB saturation, brightness and alpha. Four cardinal pixels and the clear center are checked. Home, End and the exact track edges have dedicated regression traces. [ColorWheel input verification](colorwheel-ramp-verification.md#home-end-and-edge-presses) |

The comparator checked 73 pixel probes for each backend. The maximum channel delta was 6 on all three backends. Channel values and change/end event order matched for the common area, slider and wheel transitions. The wheel trace compares HSB channels to the upstream Color object, independent of its CSS serialization.

## Fractional channel regressions

The native fixture checks that RGB (128, 128, 128.0001) converts to hue 240° with positive saturation. The enabled profiles assert that Left from 0.5° and Page Down from 7.5° both land at 0° and retain the wheel's other channels. With a hue of 12.5°, the fixture checks that the slider axis receives `12.5°` as its accessible description and that ColorField displays `13°`. Two consecutive Down events in an alpha field starting at 15% produce 14% and 13%, including the corresponding localized draft and typed values. These cases passed on Windows, WSLg Wayland and WSLg XWayland.

## Windows verification

Windows 11 build 26200, Rust 1.96.0, Slint 1.19.1 winit/software, Chromium 141.0.7390.37. The native four-profile capture and pinned browser comparison passed on 2026-12-02. Window input used targeted Slint events.

On 2026-12-12, the extracted external consumer matched all 190 comparable swatch picker keyboard steps, including first entry in both directions, and passed 24 separate duplicate-key and empty-selection steps. [Packaged Windows comparison](swatch-picker-keyboard.md#packaged-windows-comparison)

Stock UI Automation matched all 6,912 names of swatch images, picker lists and selected options, including live locale and host-label updates. [Packaged names comparison](swatch-names-verification.md#reviewed-archive)

The reviewed extracted consumer matched 147 typeahead transitions and repeated the existing 24 keyboard profiles. It also passed a separate seven-profile collation review. [Packaged typeahead comparison](swatch-picker-typeahead.md#reviewed-archive)

## WSLg verification

Fedora 44, WSL2 kernel 6.6.114.1-microsoft-standard-WSL2, Rust 1.96.0, winit/software on 2026-12-02. **Wayland** connected to the WSLg Wayland socket, acknowledged the toplevel configuration and committed a shared-memory frame with the frameless window. **XWayland** connected to the WSLg X11 socket and reached `IsViewable` on the server advertising the XWAYLAND extension. Both passed all four targeted-input captures and the Chromium comparisons using the Windows reference. Native Linux outside WSLg and macOS remain untested.

On 2026-12-12, the extracted swatch picker consumer produced the same 24-profile keyboard report as Windows on frameless Wayland and XWayland. Each transport also presented a software frame. [Packaged WSLg comparison](swatch-picker-keyboard.md#packaged-wslg-comparison)

Stock AT-SPI matched the 6,912 swatch and picker names on both WSLg protocols. The name and keyboard replays used the reviewed archive that also passed on Windows. [Packaged names comparison](swatch-names-verification.md#reviewed-archive)

The reviewed frameless Wayland and XWayland clients produced the same 19-profile typeahead report as Windows. [Packaged typeahead comparison](swatch-picker-typeahead.md#reviewed-archive)

## Known differences

- The picker uses host keys and permits a deliberate empty selection. React Aria keys by hexa and defaults to opaque black. Incomplete-row navigation and controlled selection are covered in both directions. Disabled items use the direct React Aria item API in the reference. The packaged typeahead comparison covers the derived color names, timeout, disabled options, prefix matching and host selection. General ICU collation and IME composition need separate checks. [ColorSwatchPicker keyboard verification](swatch-picker-keyboard.md) · [Typeahead comparison](swatch-picker-typeahead.md)
- ColorField and channel stepping use the numeric family primitives. The collections family exports a host-driven vertical ListView; the picker handles its wrapping grid and selection internally with the same key-based model rules. Recheck both dependency heads when integrating the pull request.
- ColorArea uses continuous HSL and HSB brushes and device-aligned RGB rows. The inset gradient comparison covers all ordered pairs at two sizes and scales. Rounded corners, outlines and forced colors need separate measurements. [ColorArea gradient verification](colorarea-gradient-verification.md)
- The ColorWheel ring uses a native conic brush. The ramp, wrap seam and ring rims have separate coverage for three diameters at 1× and 2×. [ColorWheel ramp verification](colorwheel-ramp-verification.md)
- The loupe is local to the Slint element tree and uses a white backing for translucent colors. The reference portals it into the document with a checker pattern and an elevated shadow. The sampled opaque area loupe interior matches. Global overlay clipping, timing at normal motion, interruption and physical frame pacing remain unmeasured. The incorporated loupe path keeps the S2 license included in the archive.
- ColorField composes NumberField's native text prefix, label alignment and validation visuals. The browser supports an arbitrary decorative prefix and separate accessible labeling. Color slider and wheel text can be overridden. The swatch and its picker item derive localized names while retaining host labels. The browser also supports a separate appended ARIA label and DOM label references. Only English/German field transitions and RTL input direction are checked here. [Swatch name contract](swatch-names-verification.md#pinned-contract)
- Slint exposes two named slider axes, slider range values/actions and list selection semantics. Provider action and value comparisons for the other color controls, platform focus handoff, physical keyboard and touch, clipboard paste, native IME composition, high refresh and high-density interaction remain open. Automated keyboard captures send targeted events.
