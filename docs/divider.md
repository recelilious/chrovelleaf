# Divider

`Divider` draws a passive rule. Use [Splitter](splitter.md) for a bar that moves a pane boundary with a pointer, keyboard or assistive technology.

## Public API

Import `Divider`, `DividerSize`, `DividerOrientation`, `StaticColor` and, if setting the
application-wide theme, `ChrovelleafTheme` from `@chrovelleaf`.

| Property | Values and default |
| --- | --- |
| `size` | `s`, `m` (default), `l` |
| `orientation` | `horizontal` (default), `vertical` |
| `static-color` | `none` (default), `white`, `black`, `auto` |
| `dark` | Follows `ChrovelleafTheme.dark`, which defaults to `false`. Bind it on a Divider for a local override. |
| `container-color` | Opaque sRGB color under the Divider. Defaults to the selected theme's base surface. Bind it to the effective painted color when using `auto` on another surface. |

The parent provides the major-axis extent. A layout can supply it through
stretch. The stroke is 1, 2 or 4 logical pixels for S, M or L. An explicit
minor extent reserves that much space and centers the stroke. For direct
placement, the prepared compiler defaults the minor extent to the stroke
thickness. With stock Slint, [set the minor extent explicitly](#direct-placement-with-stock-slint).
The cap radius is half the shorter painted dimension. Regular S/M and L use the selected theme's gray-200 and
gray-800. White and black use neutral overlays at 14% for S/M and 85% for L.
Auto uses white for D50 LCH lightness below 49.44 and black above it. Explicit
static colors are independent of the theme and container.

The separator has no slots, callbacks, focus target, press states or
transitions. Tab traversal follows the surrounding controls. The React
reference exposes a separator with the given orientation. See
[Accessibility modes](#accessibility-modes) for the stock and extended
native configurations. The upstream browser also
uses its system `ButtonBorder` color under CSS forced colors. The native
Divider follows `ChrovelleafTheme.button-border` while
`ChrovelleafTheme.forced-colors` is active, including for static overlays.
The window-level preferences fixture verifies that Divider and Button respond
to the same snapshot and that Divider keeps following the shared theme during
a Button-specific override. [Native host preferences](preferences.md)

## Pinned sources

| Upstream path | Contract |
| --- | --- |
| S2 `src/Divider.tsx` | Defaults, Separator composition, fixed thickness, flex stretch, full radius, palette and forced colors |
| S2 `src/style-utils.ts` | Explicit static-color context |
| S2 `style/tokens.ts` | Overlay alpha and D50 LCH threshold |
| S2 `page.css` | Base surfaces, color scheme and density |
| Spectrum tokens `src/divider.json`, `src/layout-component.json`, `src/layout.json`, `src/color-palette.json` | Design data and replacements traced in the generated token mapping |
| Slint `internal/common/enums.rs` | Native accessibility roles available in stock 1.19.1 |

[S2 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) ·
[Spectrum tokens 15.9.1](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3) ·
[Slint 1.19.1](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/enums.rs) ·
[Upstream lock](https://github.com/recelilious/chrovelleaf/blob/main/research/upstreams.json)

## Exact bounds in a dense grid

The extended workspace also exports `DividerStroke`. Use it when the caller
already knows the exact stroke bounds. For example, a horizontal medium
separator is 2 logical pixels high.

```slint
import { DividerStroke } from "@chrovelleaf";

export component GridRule inherits Rectangle {
    DividerStroke { width: 12px; height: 2px; }
}
```

The preparation tool derives its inputs, palette, radius and separator
semantics from Divider. It paints the entire root, so give it the token
thickness on the minor axis. Keep Divider for oversized boxes, centered
strokes, the optional logical snapping experiment and stock Slint. See the
[Windows timing comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/performance.md#exact-bounds-and-windows-frame-pacing).

## Slint example

The [standalone consumer](https://github.com/recelilious/chrovelleaf/blob/main/examples/consumer/ui/main.slint) includes a
default horizontal Divider and an L vertical Divider with automatic
contrast. The layout gives the vertical Divider 24 logical pixels of
height. The application supplies its theme through `ChrovelleafTheme`.

```slint
import { Divider, DividerOrientation, DividerSize, StaticColor } from "@chrovelleaf";

VerticalLayout {
    spacing: 8px;
    Divider {}

    HorizontalLayout {
        height: 24px;
        spacing: 8px;
        Text { text: "Left"; }
        Divider {
            size: DividerSize.l;
            orientation: DividerOrientation.vertical;
            static-color: StaticColor.auto;
        }
        Text { text: "Right"; }
    }
}
```

## Reproduce the local comparison

Generate `reference/artifacts` using the pinned
[browser fixture](https://github.com/recelilious/chrovelleaf/blob/main/docs/reference.md), then run from the repository root on a
graphical Windows desktop with PowerShell 7. Point the artifact and Cargo
target paths at the main checkout's ignored `.project-local` directory when
using a Git worktree.

```powershell
$private = Resolve-Path .project-local
$env:CARGO_TARGET_DIR = Join-Path $private cargo-target
$env:SLINT_SCALE_FACTOR = '2'
$artifacts = Join-Path $private divider/windows
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example divider-matrix -- $artifacts
node tools/compare-divider.mjs reference/artifacts $artifacts
pwsh -NoProfile -File tools/check-divider-uia.ps1 -Fixture "$env:CARGO_TARGET_DIR/debug/examples/divider-matrix.exe"
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('tools/check-consumer-package.mjs', '--run')
```

The matrix runs in a native winit window and captures the Slint software
renderer at 900 × 680 logical px (1800 × 1360 device px). The Chromium
viewport is 1120 × 780 CSS px at DPR 2. The comparator pairs each 128 px
horizontal or 64 px vertical swatch by ID and uses coordinates within its
bounds. The fixtures use the same backdrop and scale for each swatch. Text
is outside the comparison. Chromium uses en-US, fine pointer, no forced
colors and ordinary motion. The native fixture uses no physical input and
sets the light and dark theme of the same window in sequence.

The comparator checks 37 samples per theme against the Chromium artifact
and ten additional native cases per theme. The native-only cases cover
saturated red and blue, black and white, neutral values `#757575` and
`#767676` on either side of the D50 threshold, the default auto backdrop,
a local dark override, and explicit white and black against backgrounds
that would yield the opposite automatic choice. The comparison verifies
major-axis length, minor-axis thickness, backdrop, full-coverage pixels,
and rounded corners at both ends. It counts all cap pixels and allows up
to 0.20 absolute difference in normalized edge coverage between rasterizers.
Separately, the native fixture injects Tab and Shift+Tab into its own window
and asserts that focus moves between the two buttons, skipping the Divider.

On Fedora WSLg, use the [protocol setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md). Build the matrix
once per backend and collect protocol evidence for each comparison.
With `private` set to the absolute path of the main checkout's ignored
project-local directory and the browser capture available:

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
for protocol in wayland x11; do
  artifacts="$private/divider/$protocol"
  mkdir -p "$artifacts/tmp"
  cargo build --locked --no-default-features --features "$protocol" \
    --manifest-path examples/consumer/Cargo.toml --example divider-matrix
  fixture="$CARGO_TARGET_DIR/debug/examples/divider-matrix"
  if [[ "$protocol" == wayland ]]; then
    env -u DISPLAY LC_ALL=C.UTF-8 WAYLAND_DEBUG=client SLINT_SCALE_FACTOR=2 \
      SLINT_DEBUG_PERFORMANCE=console strace -e connect -o "$artifacts/capture.connect" \
      "$fixture" "$artifacts" >"$artifacts/capture.log" 2>&1
  else
    SLINT_SCALE_FACTOR=1 TMPDIR="$artifacts/tmp" python3 tools/linux/smoke.py x11 -- "$fixture" --probe
    env -u WAYLAND_DISPLAY LC_ALL=C.UTF-8 SLINT_SCALE_FACTOR=2 "$fixture" "$artifacts"
  fi
  node tools/compare-divider.mjs reference/artifacts "$artifacts"
done
```

The comparator writes `comparison.json` and PNGs to the native artifact
directory. The winit matrix and Chromium fixture are development tools
outside the published Cargo archive. The archive carries the generated
token data, its upstream copyright and license notices, and the Slint
control.

Use the [isolated Fedora display server procedure](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md) to compare the matrix from the unpacked archive on Weston headless and standalone Xvfb.

## Local platform evidence

Recorded on 2026-12-02 with Rust 1.96.0 and Slint 1.19.1. All five
native matrices passed the 74 Chromium comparisons and the 20 additional
native cases. On each, regular solid pixels matched exactly. Static
overlay solid pixels differed by at most 1 per sRGB channel. Of 1,024 cap
pixels per theme, 148 matched exactly. Maximum cap channel deltas were
24 in light and 23 in dark. The maximum normalized edge coverage
differences were 0.167 and 0.182, respectively. Rounded-rectangle edge
sampling and 8-bit overlay blending differ between Chromium and Slint
software. Tab and Shift+Tab skipped Divider in all five native matrices.

| Target | Observed result |
| --- | --- |
| Windows 11 x64 build 26200.8655 | winit/software matrix compared. The unpacked Cargo archive built and launched a standalone consumer. UI Automation exposed two neighboring button controls and zero separator nodes. |
| Fedora 44 WSLg Wayland | Wayland-only build compared. The capture connected to the WSLg Wayland socket, acknowledged its top-level configure and committed a 1800 × 1360 shared-memory buffer. The separate long-running lazy-refresh probe disconnected before its frame report. |
| Fedora 44 WSLg XWayland | X11-only build compared. A scale-1 smoke run connected to the WSLg X11 socket, identified an IsViewable window on XWayland and reported a software-rendered frame. The comparison used scale 2. |
| Fedora 44 WSL2, Weston headless | The packaged matrix compared at scale 2. The standalone Weston 15.0.1 compositor used Pixman, and the Wayland client committed a shared-memory buffer and reported software rendering. |
| Fedora 44 WSL2, X.Org Xvfb | The packaged matrix compared at scale 2. The X11 client mapped to Xvfb 21.1.26 and reported software rendering. |
| Physical Linux desktops (Wayland and X11) | Untested. |
| macOS | Untested. |

## Accessibility modes

| Consumer setup | Native semantics |
| --- | --- |
| Stock Slint 1.19.1 | Divider stays out of Tab order. The stock UIA and AT-SPI probes found zero separator nodes. A Divider with an author ID can appear as a custom UIA node with unspecified orientation. |
| Opt-in native semantics overlay | The existing winit/AccessKit tree exposes an unnamed, non-focusable separator with horizontal or vertical orientation. The external consumer preserved author IDs and verified both orientations on Windows UIA and WSLg AT-SPI on Wayland and XWayland. |

Both setups use the same `@chrovelleaf` import. The extended mode requires the
prepared Chrovelleaf source copy and the pinned Cargo overrides in the consumer
workspace. [Opt-in setup, licensing and evidence](https://github.com/recelilious/chrovelleaf/blob/main/docs/native-semantics.md) · [PR #78](https://github.com/recelilious/chrovelleaf/pull/78)

## Release gaps

Live fractional display scaling, physical display presentation, physical
Linux desktop and macOS rendering, and assistive technology behavior outside
the tested UI Automation and AT-SPI trees remain unverified. The offscreen
tests below cover synthetic fractional scale changes.

## Rounded-cap rasterization

The stock Divider uses Slint's rounded Rectangle. The original experiment
compared its unsnapped geometry with a filled Path using four quarter arcs
and a round-capped Path stroke. All three use the same logical capsule bounds and one paint
operation. The renderer is Slint 1.19.1 software, hosted in a
`MinimalSoftwareWindow` on Windows 11 x64 build 26200.8655. The reference is
the pinned S2 1.8.2 Divider in Chromium 141.0.7390.37 at a 352 × 200 logical-pixel
viewport and sRGB output. [Slint rectangle and path rasterizer](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/renderers/software/lib.rs)

The experiment covers 1, 1.25, 1.5, 2 and 3 device pixels per logical pixel.
At each scale it captures both themes, all three sizes, both orientations
and all six normal and static color swatches. Each combination has an
aligned origin, an origin shifted by 0.5 logical px in both axes, and a
shifted 2.75 px short variant. This yields 1,080 swatches per
method. The long extent is 44 px horizontally and 20 px vertically. For
each geometry and drawing method the same live Slint component goes from
1× to 3× through all five scales and back to 1×. The final 1× buffer must
equal the first. The aligned 2× test also checks that all three methods
keep the maximum straight-region color error within one sRGB channel value.

The table reports maximum and mean absolute sRGB channel differences
against Chromium on the cap pixels, using the same pixels for all three
methods. The report also counts exact pixels, straight-region differences
and missing or spilled coverage, grouped by DPI, theme, position, size,
orientation and paint mode.

| Profile | Rounded Rectangle | Filled Path | Round stroke |
| --- | ---: | ---: | ---: |
| All, max / mean | 217 / 22.01 | 217 / 26.48 | 217 / 26.59 |
| Aligned 1.25× light, max / mean | 59 / 11.36 | 34 / 4.39 | 34 / 4.70 |
| Aligned 2× light, max / mean | 24 / 4.73 | 38 / 5.87 | 46 / 8.25 |
| Aligned 2× dark, max / mean | 23 / 4.66 | 37 / 5.72 | 44 / 8.12 |
| Shifted long, all scales, mean | 27.80 | 40.03 | 40.44 |
| S size, all scales and positions, mean | 13.30 | 11.43 | 11.46 |

At aligned 2× the solid regions agree within one channel value, and the
round ends account for the 24 and 23 maxima. With stock placement, a shifted
origin can produce a 216-channel difference in the straight region.
The original 2× light L cross-section shows Chromium painting eight rows one
device pixel below all three unsnapped Slint methods. The higher shifted maxima therefore
include pixel placement as well as edge coverage. The paths improve some
aligned and S-size cap samples, while their higher shifted errors and
higher aligned 2× cap errors favor retaining the rounded Rectangle across
the tested profiles. The path examples enable Slint's optional software
path renderer only for the experiment.

To reproduce from a checkout after [installing the reference
dependencies](https://github.com/recelilious/chrovelleaf/blob/main/docs/reference.md):

```powershell
$out = Join-Path (Resolve-Path .project-local) divider-cap
node reference/capture.mjs --verify --divider-caps "$out/browser"
cargo run --locked --manifest-path examples/consumer/Cargo.toml --features divider-caps --example divider-caps -- "$out/native"
node tools/compare-divider-caps.mjs "$out/browser" "$out/native" "$out/report.json"
```

## Straight-body placement

S2 assigns fixed 1, 2 and 4 CSS px cross-axis sizes and a full CSS border
radius. The pinned Blink rounded-background path takes the accumulated
layout rectangle and snaps its two edges on each axis before rasterizing at
device scale. The Slint software renderer scales the logical rectangle first
and rounds the clipped physical rectangle. At logical origin 8.5 and scale 2,
these orders put the two straight bands at 18 and 17 device pixels,
respectively. [S2 Divider](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Divider.tsx) · [Blink rounded background](https://github.com/chromium/chromium/blob/141.0.7390.37/third_party/blink/renderer/core/paint/box_painter_base.cc#L1070-L1083) · [Blink edge rounding](https://github.com/chromium/chromium/blob/141.0.7390.37/third_party/blink/renderer/core/layout/geometry/physical_rect.h#L158-L166) · [Slint software renderer](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/renderers/software/lib.rs)

The ordinary Cargo archive uses stock Slint placement and keeps the normal
`@chrovelleaf` import and paint path. The extended source preparation accepts
an explicit `--divider-placement` flag. Its software renderer rounds only the
marked Divider paint child's accumulated logical edges before applying the
active device scale. The marker composes with the optional separator role on
the outer item. The host retains its usual layout and backend selection. The
child keeps its original geometry at 1× and if its major span is shorter than
4 logical px, where rounding can materially change the cap. Other renderers
draw the child using their ordinary rounded-rectangle path. [Prepare an existing workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md#opt-in-divider-software-placement).

The Windows offscreen software sweep compares both themes, both orientations,
all three sizes and the six regular and static color contexts at five scales.
Each profile uses the same retained Slint component for a scale round trip.
In addition to the aligned control and the short 2.75 px case, the reference
captures independent 0.5 px X and Y shifts and nested layout offsets totaling
0.375 px X and 0.625 px Y. The nested profile adds 0.375 px to the major span
to exercise far-edge rounding. The browser recorder saves measured CSS bounds
alongside the PNGs. The straight-body probe converts cross-section coverage
to physical edges and checks the prepared placement against the fractional
edges of measured Chromium coverage. It also checks the half-coverage cap
footprint at integer scales, and rejects a one-device-pixel translation of
the native 2× straight section in both orientations.

| Scale | Long swatches with a wrong straight device edge, stock → prepared (out of 288) | Worst straight-body sRGB channel difference, stock → prepared |
| --- | ---: | ---: |
| 1 | 0 → 0 | 1 → 1 |
| 1.25 | 84 → 0 | 55 → 2 |
| 1.5 | 144 → 0 | 217 → 2 |
| 2 | 144 → 0 | 217 → 1 |
| 3 | 144 → 0 | 217 → 1 |

The five-scale software sweep verified 1,440 long swatches. Every short
snapshot and every aligned integer-scale snapshot remained byte-exact. The
aligned fractional-scale long snapshots now include partial straight edges.
The inherited cap antialiasing differences still apply. The largest inferred
straight-edge differences were 0.0344 device px at 1.25× and 0.0152 device px
at 1.5×, including 8-bit coverage estimation.
This comparison covers axis-aligned layout. Transformed or composited
ancestors and physical per-monitor scale changes remain untested.

Reproduce using the pinned browser dependencies and Windows developer
PowerShell. Set the Cargo target cache to a suitable local path.

```powershell
$projectRoot = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$out = Join-Path $projectRoot '.project-local/divider-placement'
node reference/capture.mjs --verify --divider-placement "$out/browser"
cargo run --locked --manifest-path examples/consumer/Cargo.toml --features divider-caps --example divider-caps -- --placement "$out/native"
node tools/compare-divider-placement.mjs "$out/browser" "$out/native" "$out/stock.json" --stock
pwsh -NoProfile -File tools/check-divider-windows.ps1 -VerifyPlacement
```

Build the same placement fixture against an opt-in copy of the Cargo archive
to exercise corrected paint. Use a new staging directory and keep the target
cache outside the shipped package.

```powershell
node tools/native-semantics/prepare.mjs extended "$archive" "$out/prepared" --overlays --divider-placement
cargo build --offline --manifest-path "$out/prepared/consumer/Cargo.toml" --features divider-caps --example divider-caps --target-dir "$out/target"
$env:SLINT_SCALE_FACTOR = $null
& "$out/target/debug/examples/divider-caps.exe" --placement "$out/archived"
node tools/compare-divider-placement.mjs "$out/browser" "$out/archived" "$out/prepared.json"
```

For matched population and partial-damage checks, prepare the same archive twice
with `--performance`, once as `stock` and once as `extended --divider-placement`.
Build each downstream consumer with the intended winit features and preserve
their executable paths. With Slint forced to 2×, run `divider-placement 128 8 6`
and `divider-placement 8192 8 6` under the desktop guard. The endpoint is winit
redraw delivery. Run `divider-placement-snapshot OUTPUT COUNT` without a forced
scale environment to verify partial damage against a fresh full render and
capture both motion phases. Use `tools/compare-divider-placement-motion.mjs`
to check the expected straight-body translation and unaffected rounded and
clipped sibling crops between the two builds.

### Fractional edge coverage

[Issue 389](https://github.com/recelilious/chrovelleaf/issues/389) covers
fractional straight-edge paint in the optional software renderer. For the
marked Divider the renderer uses the existing rounded-rectangle path on
the two caps and disjoint coverage spans across the straight body. Each
span scales the premultiplied channels and alpha together before compositing.
The existing integer and rounded ancestor clips apply to those spans.
Integer scales, short Dividers and unmarked items keep their previous paths.

The [coverage comparison](https://github.com/recelilious/chrovelleaf/blob/main/tools/compare-divider-coverage.mjs)
checks pixel color along the straight section, including one clear pixel on
either side in the cross axis. It starts at the first whole device pixel
beyond each cap and includes the full straight span between them. The
rounded ends and 2.75 px short controls are outside this pixel comparison.

Use the browser and prepared native frames from the placement procedure. The first command reproduces the known defect in the [PR 287](https://github.com/recelilious/chrovelleaf/pull/287) build. The second checks a candidate and fails if **any** sampled channel differs from Chromium by more than two levels out of 255.

```powershell
node tools/compare-divider-coverage.mjs "$out/browser" "$out/pr287" "$out/baseline.json" --baseline
node tools/compare-divider-coverage.mjs "$out/browser" "$out/candidate" "$out/coverage.json"
node tools/compare-divider-coverage-scope.mjs "$out/pr287" "$out/candidate" "$out/scope.json"
```

The test rounds both logical edges of the measured S2 box before scaling. For a device pixel spanning `[i, i + 1]` and a band spanning `[a, b]`, the covered fraction is `max(0, min(i + 1, b) - max(i, a))`. The model interpolates between the backdrop and an aligned 2× solid sample in sRGB. The sample already includes the opacity of a static overlay. Applying that opacity a second time would make the line too faint. The native check compares directly with Chromium pixels.

Chromium 141.0.7390.37 regenerated all 101 reference files byte for byte. The retained Windows and Fedora Wayland and X11 software buffers from PR 287 produced identical reports across 1,440 long swatches. Every partially covered pixel failed the two-level limit in that build. Every other sampled pixel passed.

| Scale | Partial pixels | Largest model error | Largest native error, PR 287 → coverage fix |
| --- | ---: | ---: | ---: |
| 1×, 2× and 3× | 0 | 0 | 1 → 1 |
| 1.25× | 13,068 | 2 | 55 → 2 |
| 1.5× | 11,520 | 1 | 109 → 2 |

For example, a light horizontal L line starting at 8.5 logical px begins at 13.5 device px at 1.5×. Chromium painted its first straight row with RGB (147, 147, 147). The verifier rejected an erased edge, a solid edge and a one-row translation in separate negative controls. These are offscreen measurements.

The scope comparison also checks all pixels against the retained prepared
frames. The expected changes are limited to the straight partial-edge spans.
Use `divider-placement-snapshot OUTPUT 128 1.5 --clip-probe` to exercise
translucent Dividers under rectangular and rounded clips. Append `--lines`
to exercise the software renderer's scanline path. Both modes compare
reused-buffer frames with a full render after phase changes.
Pass the resulting folders to
`node tools/compare-divider-coverage-clips.mjs 1.5 BUFFER SCANLINES`
to check both axes against the expected clipped and composited colors.

Windows and both Fedora software builds returned identical full-span coverage
reports. All 24,588 partial pixels passed the two-level channel limit. The pixel
scope check preserved 84 of 100 retained PR 287 frames byte for byte and found
changes only in the long straight partial-edge spans of the other 16. Both
buffer and scanline probes passed with rectangular and rounded clips at 1.25×
and 1.5×.

For the coverage cost comparison, both external apps use the same package
archive and extended sources. The baseline uses the PR 287 software renderer.
The candidate adds fractional paint. The workload alternates a common parent's
X and Y offsets between 0 and 0.5 logical px, alternates dark and light ink, and
requests an update every 6 ms. Each profile ran twice in baseline, candidate,
candidate, baseline order. Live samples are four seconds. Offscreen numbers
average the per-run median reused-buffer render times over 46 measured updates.

| Window path, 8,192 instances | Scale | Reused-buffer render, baseline → candidate | Winit redraws/s, baseline → candidate |
| --- | ---: | ---: | ---: |
| Windows winit/software | 1.25× | 10.37 → 12.57 ms | 79.65 → 66.29 |
| Windows winit/software | 1.5× | 11.01 → 12.12 ms | 80.08 → 72.33 |
| Fedora Wayland, private Weston | 1.25× | 7.53 → 9.13 ms | 60.00 → 60.00 |
| Fedora Wayland, private Weston | 1.5× | 7.56 → 8.64 ms | 60.00 → 60.00 |
| Fedora WSLg XWayland | 1.25× | 7.26 → 9.01 ms | 43.60 → 40.02 |
| Fedora WSLg XWayland | 1.5× | 7.04 → 8.78 ms | 42.28 → 40.48 |

At 128 instances, median render time increased by 0.025–0.032 ms and redraw
rates stayed within 1%. The fixed 60 Hz private Weston output reached its
compositor pacing limit. These timings cover software redraws. Physical
presentation, GPU rendering, macOS and physical per-monitor scale changes
were outside the coverage experiment.

### External client results

These are the placement-only opt-in measurements from PR 287.

Windows and the Fedora Wayland-only and X11-only software builds produced
byte-identical five-scale placement reports. Reused-buffer frames matched full
redraws at 128 and 8,192 instances. In matched live software windows, the
moving straight band began at device row 49 under stock and 50 under prepared.
The unmarked rounded and clipped siblings matched in both phases. Windows
UI Automation and Fedora WSLg AT-SPI exposed the two composed separators with
their respective horizontal and vertical orientations. Windows winit/FemtoVG
reported actual OpenGL draws and identical stock and prepared frame bytes.

The live population comparison used a 2,000 × 1,280 pixel buffer, forced 2×
Slint scale, a common parent alternating between integral and half-logical-pixel
origins on both axes, and a requested update every 6 ms. Each stock and prepared
build ran twice per count. Windows used eight-second samples. Fedora used
four-second samples. The prepared measurements include extended accessibility.

| Window path | 128 redraws/s, stock → prepared | 8,192 redraws/s, stock → prepared | 8,192 p95 interval, stock → prepared |
| --- | ---: | ---: | ---: |
| Windows winit/software | 160.12 → 160.99 | 56.75 → 49.27 | 27.39 → 28.84 ms |
| Fedora Wayland, private Weston | 60.00 → 60.00 | 60.00 → 60.00 | 16.97 → 16.91 ms |
| Fedora WSLg XWayland | 62.25 → 62.25 | 47.66 → 43.61 | 35.10 → 39.02 ms |

Wayland used a fixed 60 Hz Weston 15.0.1 headless output with Pixman after
the stock app repeatedly lost its connection to the WSLg Wayland compositor.
The sampled redraw rate there reached the compositor's pacing limit. These
measurements count winit redraw events. Physical presentation, macOS, and
other GPU renderers remain untested.

### Projected WSLg Wayland verification

The projected test uses the public Divider from the same audited Cargo
archive in two isolated external workspaces. Build one with stock Slint and
one with `extended --divider-placement`. Both build the Wayland-only winit
software fixture and run on the projected WSLg socket. Use the same Slint
build inputs, DejaVu Sans setting and reference geometry in both workspaces.

The live fixture must set its frameless property before opening a window.
Start a separate process for each forced Slint scale of 1, 1.25, 1.5, 2
and 3. Each process keeps its window mapped while sampling aligned, X-shifted,
Y-shifted, nested and short Dividers in both orientations and themes. It also
captures the unmarked control. The protocol receipt must identify the traced
executable and its SHA-256, a verified connection to the projected socket, a configured
top-level with a committed software buffer, a compositor frame callback and
exit code 0. Save the size and actual Slint scale of the software snapshots.
Forced Slint scales exercise the raster at different ratios. Live changes
in physical monitor scale and physical presentation are separate cases.

Use the existing stock placement comparison for the stock output. Use the
strict placement and full-straight-span coverage comparisons for the
prepared output. Verify that the integer-scale and short prepared captures
match the retained raster. Use the same pinned Chromium frames for both
runs. Run the desktop stage under the project guard and stop on the first
connection reset or compositor failure. Preserve the failed protocol log.

Prepare the archive twice with `tools/native-semantics/prepare.mjs`, using
`stock --overlays` and `extended --overlays --divider-placement` as the
respective mode and options. Build each workspace on Fedora with
`cargo build --release --offline --no-default-features --features wayland,divider-caps --example divider-caps`.
Keep a separate copy of each resulting executable. From the Windows checkout,
substitute the Fedora executable path, a new output directory for that build,
and one of the five scales in this guarded command. Repeat for the other
scales and the other build.

```powershell
& ./tools/with-linux.ps1 -Worktree . -Desktop -Command 'bash tools/capture-divider-projected-wayland.sh /path/to/divider-caps /path/to/stock 1.25'
```

Point `$browser` to the pinned Chromium placement capture and `$stock` and
`$prepared` to the two output directories as seen by Node. Run the comparisons
from this checkout with the reference dependencies available to Node.

```powershell
node tools/compare-divider-placement.mjs "$browser" "$stock/native" "$stock/placement.json" --stock
node tools/compare-divider-placement.mjs "$browser" "$prepared/native" "$prepared/placement.json"
node tools/compare-divider-coverage.mjs "$browser" "$prepared/native" "$prepared/coverage.json"
```

On 2026-12-11, both Fedora 44 consumers used Slint 1.19.1 winit/software,
the same DejaVu Sans font file and the same audited 173-member Cargo archive.
The archive was built from revision `0e331b6ac3e01c95992e001e9f357446437b5392`
with SHA-256 `80ee8fbb7e3a7e4e981653ba90d2e65df840440ef7d51f778aa151a0022ad716`.
All ten runs connected to the direct WSLg Wayland socket, configured an
`xdg_toplevel`, committed a `wl_shm` buffer, received a compositor frame
callback and exited with code 0. The protocol traces verified the running
executable digest independently for each invocation.

Each build produced 100 raw snapshots. The stock captures were byte-identical
to the retained Windows stock captures. The opt-in captures were byte-identical
to the retained private Weston captures. This equality includes the aligned
and short controls. Both runs used the same pinned Chromium 141.0.7390.37
reference from the coverage check above.

| Forced Slint scale | Stock placement misses out of 288 | Opt-in placement misses out of 288 | Opt-in straight-edge pixels | Opt-in maximum RGB channel delta |
| --- | ---: | ---: | ---: | ---: |
| 1× | 0 | 0 | 36,444 | 1 |
| 1.25× | 84 | 0 | 56,568 | 2 |
| 1.5× | 144 | 0 | 74,616 | 2 |
| 2× | 144 | 0 | 112,608 | 1 |
| 3× | 144 | 0 | 227,148 | 1 |

Strict coverage passed all 507,384 pixels, including 24,588 partial pixels.
The placement check rejected both injected one-device-pixel translations.
Remaining measured opt-in straight-edge differences reached 0.0344 device
pixels at 1.25× and 0.0152 at 1.5×. This run did not measure rounded cap
antialiasing, physical presentation, live mixed-DPI changes or redraw
throughput.

### Absolute sizing in an external Windows client

The pinned S2 `src/Divider.tsx` assigns a fixed logical thickness only to the
minor axis. In stock Slint 1.19.1, a Rectangle outside a layout defaults both
dimensions to its parent's dimensions. Supply the minor extent explicitly when
positioning the stock Divider directly. The prepared compiler applies the
Divider's minor and major layout limits to those parent defaults. The omitted
minor extent follows `size` and an omitted major extent follows the parent.
Divider retains the Rectangle surface properties, authored children and
clipping. Layouts and explicit dimensions continue to supply their own sizes.
[Slint 1.19.1 geometry defaults](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/passes/default_geometry.rs)

Replay with the external client staged from `tools/native-semantics/stage-external-app.mjs`
and built with the two-option prepared Cargo configuration. From the project
checkout, set `$client` to its executable and `$output` to a new directory.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile', '-File', 'tools/check-divider-archive-windows.ps1', '-Client', $client, '-Output', $output)
```

Run the same consumer with `--divider-compatibility` for the offscreen
compatibility fixture. Add `--stock` when using the stock build. It checks
reactive Rectangle bindings and readback, the fill, border, round corner and
clipped child, dynamic orientation and parent size, explicit sizes, layouts
with siblings and an unmarked Rectangle.

On 2026-12-15, both clients used the audited Cargo archive from
`0f9800f3be97d14ff614a991eb2fe533c1584d2f` with SHA-256
`8936d083ebe3a688d8e758638f78471b7bf7329e12d967869fe713ca0715a9d8`.
The prepared client used both `--divider-placement` and
`--windows-unicode-packets`. The extracted bundle's SHA-256 was
`a5c7163ebc063f6ff9c3f62d6b9390e18f73fac03d3926b648b60f48c9893d54`.

The prepared Windows probe at forced Slint 1× measured the original horizontal
UIA Separator at client bounds `(490, 380, 90, 2)` in the 640 × 440 window.
Both native windows exited normally after 21 UIA cases and 297 exact screen
pixel checks. In a separate reactive fixture, neither dimension was specified
on the Divider. The five parent-size and orientation states measured 110 × 2,
2 × 50, 2 × 64, 130 × 2 and 110 × 2 in the prepared client. The stock client
retained the Rectangle surface and its existing 110 × 50 and 130 × 64 default
bounds. Both clients passed the reactive style, paint, clipping and layout
checks. This probe did not exercise live mixed-DPI transitions or hardware
display presentation.

Stock and opt-in software captures at 1×, 1.25×, 1.5×, 2× and 3× matched their
retained projected Wayland rasters byte for byte across all 200 snapshots.
The opt-in comparison passed 1,440 placements, rejected both injected
translations and stayed within two RGB levels across 507,384 straight-edge
pixels. The stock comparison retained 516 known fractional placement misses.

### Direct placement with stock Slint

In a plain Rectangle or Window, use the Divider's minor layout minimum as
an explicit extent. The parent supplies the long extent in this example.
Bind the long extent to a specific length where the host reserves one.

```slint
Divider {
    x: 0px;
    y: 0px;
    orientation: DividerOrientation.vertical;
    width: self.orientation == DividerOrientation.vertical ? self.min-width : parent.width;
    height: self.orientation == DividerOrientation.vertical ? parent.height : self.min-height;
}
```

With explicit zero coordinates, the stroke starts at the parent's origin.
Leave `x` and `y` unset for normal Slint centering. Inside a layout, omit these
dimension bindings and give the layout the space to allocate. Existing explicit
dimensions, Rectangle styling and child clipping are available in each case.

In the extracted Windows consumer, the stock bindings reproduced the prepared
geometry through five size and orientation states. Full-parent placement sizes
were `110 × 2`, `2 × 50`, `2 × 64`, `130 × 2` and `110 × 2`. A named fixed
major extent remained 42 logical pixels. Centered H and V samples kept the
same sizes and centered on the minor axis. The fixture also checked reactive
Rectangle bindings and paint, clipping, and ordinary sibling layout. All 15
matching named crops, covering 99,420 software-raster pixels, were identical
byte for byte between the stock and prepared clients.

Both clients used the audited archive from
`4cfa3b649390c8e125acd64f21031f08cb21e715`, SHA-256
`19b82382bf8bfbb17b0f68f7dfb96eac10fa621450ca7bfba1c5b345512e41c4`.
The prepared client also passed the live Windows check with 21 UIA cases
and 297 screen pixel assertions. Live mixed-DPI transitions and physical
presentation remain outside these checks.

Replay the matching archive with the existing external application in each
profile. Use `--divider-compatibility --stock` on stock and omit `--stock`
on the prepared build. Set `CHROVELLEAF_DIVIDER_RASTER_DIR` to a different
new output directory for each process to save the named RGBA crops. The
probe uses a 1× offscreen software target.

#### Stock Slint 1.19.1 default sizing limits

The pinned compiler supplies Rectangle defaults from the parent before
painting. Ordinary layout containers use their own constraints to assign
size. A component's explicit geometry binding takes the place of the
layout's assignment for that axis. [Default geometry](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/passes/default_geometry.rs#L60-L100) · [Fixed layout constraints](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/layout.rs#L298-L321)

| Compiling control | Observed stock behavior |
| --- | --- |
| Rectangle with minor-axis min and max | Both axes fill the 110 × 50 parent. |
| Bare component with the same limits | Horizontal measures 0 × 2 and vertical measures 2 × 0. |
| Bare component with both preferred extents at `100%` | Both axes fill the 110 × 50 parent. |
| Component-level `width: 100%` in a 150-pixel row | The Divider takes all 150 pixels and the 30-pixel sibling starts at x=150. |

The bare root also rejects the inherited Rectangle brush and border
properties. With an authored child and `clip: true`, stock compilation
rejects clip on the bare root. A separate Rectangle prototype used mixed
length and percentage states to size both axes. The reusable component
reported a missing parent for the percentage binding. Forcing its inlining
with `opacity: 1` reached generated Rust, which failed with `E0605`.

These stock alternatives establish no compatible public Divider default for
direct placement. The stock recipe applies the geometry at the use site.
The prepared compiler supplies it as a default and accepts the same recipe.
