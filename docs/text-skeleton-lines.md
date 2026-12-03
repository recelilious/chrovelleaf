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
| Center alignment at 158 px | The same widths retain their individual centers at x=79 px. |
| Increase line height to 34 px | Fragment height stays 22 px. Their tops move to y=6, 40 and 74. |
| Explicit breaks | The blank line advances the following fragment. Its width is zero. |
| No-wrap elision | The natural inline fragment can exceed its box. The parent crops the silhouette to the available width. |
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

The ordinary text widget continues to own glyph layout and accessibility.
Use the shared SkeletonSurface for decoration, synchronization and reduced
motion. Measurements distinguish line geometry from glyph rasterization and
font fallback. The browser and native fixtures run with matching fonts,
directions, logical widths, scale and loading transitions.
