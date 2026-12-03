# Wrapped Text skeleton lines

This record covers issue #243 and the public `Text` import. It uses React
Spectrum S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`. The Text
delegate in `src/Content.tsx` invokes `useSkeletonText`, wraps the original
children in an inert inline span, and hides text paint in loading state.
`src/Skeleton.tsx` gives each fragment a small corner radius, independent
background decoration and a two-second animation on the shared document
timeline. The surrounding inline layout still controls wrapping and alignment.
[Upstream lock](../research/upstreams.json)

## Measured browser contract

Chromium uses Arial at 20 CSS px, 2× device scale, specified physical line
height, and an explicit direction and alignment. The reported rectangles
are relative to the text box. The table rounds them to two decimals.

| Transition or state | Pinned observation |
| --- | --- |
| Wrap at 158 px, 28 px line height | Three 22 px fragments at y=3, 31 and 59. Widths are 150.08, 110.06 and 112.33 px. |
| Live resize to 222 px | Two fragments at y=3 and 31, with widths 188.98 and 189.05 px. |
| RTL Arabic at 178 px | Both fragments share right edge 178. Their widths are 130.67 and 167.84 px. |
| Explicit left alignment in RTL | The two Arabic fragments share left edge 0. |
| Center alignment at 158 px | The same widths retain their individual centers at x=79 px. |
| Increase line height to 34 px | Fragment height stays 22 px. Their tops move to y=6, 40 and 74. |
| Explicit breaks | The blank line advances the following fragment. Its width is zero. |
| No-wrap elision | The natural inline fragment can exceed its box. The parent crops the silhouette to the available width. |
| Character wrapping at 117 px | The unbroken string wraps to fragments 108.94 and 98.94 px wide. |
| Loading to settled | The text box and grouped inline geometry remain stable. Loading makes the text inert and its paint transparent. |
| Reduced motion | No shimmer animation. Normal motion starts at timeline zero with a 2000 ms period. |

## Native contract

Preserve the public `Text` properties and Slint's text measurement,
wrapping, text overflow, foreground, and focus behavior. Loading does
not change how the ordinary native text box is sized. Paint one rounded
surface per nonempty visible line using the same font, width and wrapping
as the native text. Clipping honors the allocated box. Resize or aligned
direction changes must recompute the line widths and positions. Clearing
loading restores the full accessible text and ordinary paint. Hidden and
settled controls have no placeholder work.

The ordinary text widget still owns glyph layout and accessibility. The loading
view briefly creates inert native layout probes. The caret position at the same
byte offset under physical left and right alignment gives the unused width of
the line. This uses Slint 1.19.1's own shaping, word breaks and alignment.
Each measurement uses one snapshot of the text, typography and allocated
size. A change to those inputs replaces any pending measurement, and only a
result for the current inputs can update the line boxes. The probes are
discarded once the visible line boxes are known. Their paint
uses the shared `SkeletonSurface` radius, palette, shimmer phase and
reduced-motion binding.

## Reproduce the comparison

Prepare the project's locked [reference dependencies](../reference/package-lock.json).
From the worktree, capture the pinned browser fixture and audit a crate from a
clean source revision. Store the output in the ignored private receipts directory.

```powershell
$receipts = 'E:/Dev/chrovelleaf/.project-local/text-skeleton-lines'
$referenceDeps = 'E:/Dev/chrovelleaf/reference'
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/text-skeleton'
node reference/text-skeleton-lines.mjs $referenceDeps "$receipts/reference"
node tools/check-consumer-package.mjs --audit --save-archive "$receipts/package"
```

Extract the audited crate to a scratch directory. Stage the existing standalone
consumer with the package verifier's fixture helper, which checks that the
consumer resolves Chrovelleaf from the extracted crate.

```powershell
$stage = Join-Path $env:CARGO_TARGET_DIR 'staged-audit'
New-Item -ItemType Directory -Path $stage
tar -xf "$receipts/package/chrovelleaf-0.1.0.crate" -C $stage
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "content-consumer", process.argv[1], "chrovelleaf-0.1.0");' $stage
cargo build --locked --manifest-path "$stage/fixture/Cargo.toml"
cargo test --locked --manifest-path "$stage/fixture/Cargo.toml" text_skeleton_lines::races
$fixture = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-content-consumer.exe'
$env:SLINT_SCALE_FACTOR = '2'
& E:/Dev/chrovelleaf/tools/with-desktop.ps1 -Program $fixture -ArgumentList @(
    '--skeleton-lines', "$receipts/reference/reference.json", "$receipts/windows"
)
node tools/compare-text-skeleton-lines.mjs "$receipts/reference" "$receipts/windows" $referenceDeps
```

On the project's Fedora WSL host, use the same archive and fixture staging command.
Build the staged fixture once per protocol with `--no-default-features --features
wayland` or `x11` and use the corresponding binary for the smoke check. Keep
the build outside the desktop guard and run the smoke check through
`with-linux.ps1 -Desktop`. Use a new receipt directory for each invocation.

```sh
SLINT_SCALE_FACTOR=2 python3 -B tools/linux/smoke.py --require-exit \
  --logs "$receipts/${protocol}-smoke" "$protocol" -- "$fixture" \
  --skeleton-lines "$receipts/reference/reference.json" "$receipts/$protocol"
```

Compare both sets of Linux PNGs with the same Node command, using their respective
output directories. On Windows, run `tools/check-content-uia.ps1 -Executable
$fixture` under the desktop guard to check accessibility.

The two Rust regressions use a controllable clock on the offscreen software
renderer. They advance the measurement timer, change the inputs before drawing
another frame, and check the painted rows. Resizing from 222 to 158 px at 28 px
line height must show all three rows at y=3, 31 and 59. Increasing the line
height from 28 to 34 px must show rows at y=6, 40 and 74. Before the fix the
first sequence lost the final row and the second placed each row 3 px too high.

## Results

Chromium 141.0.7390.37 rendered the pinned fixture at a 330 × 240 CSS px
viewport and DPR 2. The native consumer imported the public Text from the
audited crate at source revision `df2565c9fc53dd828723eaa98732b7ca29ee4e9e`.
Archive SHA-256 was
`eb73b5419dcf5676b1dd022c002ad4cda421420c6e000a2c640b6e5eb330e936`.
The consumer used winit's software renderer, a 330 × 240 logical px window,
scale factor 2 and local Arial at 20 logical px. Font and viewport inputs were
matched to the browser, including the direction and alignment for each sample.

The comparison extracted each silhouette's width, height and position from the
rendered PNG. The browser PNG was also checked against its DOM fragments.
Captured layouts included resize, a direction change on identical Arabic copy,
an explicit left alignment in RTL, a blank hard line, alternate leading,
character wrap, elision and settling. Returning to the same reduced-motion
layout reproduced identical pixels. Normal motion changed pixels inside the
same line boxes. The preferred width and allocated height matched before and
after settling in the same native window.

### Windows winit

The 12-state comparison passed. Each placeholder measurement was within 0.5
logical px of Chromium. At 158 px
the three native boxes were 150, 110 and 112.5 px wide. At 222 px they became
189 and 189 px wide. In RTL, both Arabic lines ended at x=178.
Windows UI Automation omitted the loading copy and exposed one passive Text
node with the full settled copy. The original content fixture also passed
its four theme and density profiles and hidden-slot assertions.

### WSLg Wayland

The Wayland-only build connected to the projected WSLg socket, configured its
frameless toplevel, committed a software-rendered shared-memory buffer and
exited successfully. All 12 states passed, and the largest silhouette
difference was 0.5 logical px. Startup can produce a blank frame or a frame
at the provisional 1× scale. The fixture holds the first state until it sees
foreground paint at the requested 2× scale and fails if that frame does not
arrive within three seconds.

### WSLg XWayland

The X11-only build connected to the WSLg XWayland server, mapped a viewable
window, rendered with the software backend and exited successfully. All 12
states passed, and the largest silhouette difference was 0.5 logical px.

### Known differences and untested targets

The native silhouetted height comes from the active font's ascent and descent.
Chromium's font metrics, line breaks and glyph rendering can differ with other
fonts or fallback. Elided lines have a rounded native trailing edge at the
clipping bound. Chromium crops the wider inline decoration at that edge.
The comparison covers line geometry for the installed Arial on the tested
platforms. Glyph pixel equivalence, other font families, Linux accessibility,
screen readers, macOS and Linux outside WSLg remain untested.
