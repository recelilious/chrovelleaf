# ColorArea gradient contract

Issue #268 covers paint in the named `ColorArea` import. S2 1.8.2 `src/ColorArea.tsx#ColorArea` sets 192 CSS px preferred dimensions, 64 px minima, rounded corners and a 1 px gray-1000 at 10% inside outline. It removes the gradient and outline when disabled. React Aria 3.53.1 `dist/private/color/useColorAreaGradient.mjs` uses the selected channel pair and the remaining channel from state. X increases left to right in LTR and right to left in RTL. Y increases from bottom to top. Gradient positions span the full border box. Alpha from the value is excluded from the painted layers. The handle uses the existing selection axes and the same mirrored X coordinates. The paint update preserves the value model, callbacks and hit targets.

### RGB

For each ordered pair of distinct red, green and blue axes, the hook paints an opaque X primary ramp above an opaque Y primary ramp on the solid held primary. All components outside each layer's own channel are zero. `background-blend-mode: screen` therefore yields independent encoded sRGB contributions from X, Y and the held channel. Swapping axes transposes the two varying channels. The six ordered pairs are red/green, green/red, red/blue, blue/red, green/blue and blue/green.

### HSL and HSB

The hook starts with HSL (0, 100, 50) or HSB (0, 100, 100) and replaces the held channel. It builds gradients in natural channel order and reverses their CSS order so the later channel paints in front. The table lists layers from back to front. Each row applies to both orientations of the listed pair.

| Held channel | HSL varying channels | HSB varying channels | Layers, back to front |
| --- | --- | --- | --- |
| Hue | Saturation and lightness | Saturation and brightness | Solid saturated hue, saturation-zero color fading to transparent, then the lightness or brightness layer |
| Saturation | Hue and lightness | Hue and brightness | Hue ramp at held saturation, then the lightness or brightness layer |
| Lightness or brightness | Hue and saturation | Hue and saturation | Hue ramp at held lightness or brightness, then saturation-zero color fading to transparent |

The hue layer has seven uniformly spaced encoded sRGB stops from 0° through 360°, using the working space at 60° increments. The two endpoints use the same color. HSL lightness uses black → transparent → white with transparent at 50%. HSB brightness uses black → transparent across the range. Transparent stops interpolate with premultiplied alpha and each overlay composites over the previous layer. Check the default CSS interpolation and composition against pinned Chromium. Hue has no wrap jump at a stop and the two edges approach the same hue when the orthogonal channel is held constant.

### Verification

Compare all 18 ordered pairs with a nondefault held channel and nonopaque input. Capture two non-square area sizes in both directions at 1× and 2× from the packaged external example. Mask the 1 px inside outline and rounded corners. Capture at two distinct handle positions with identical held channel, then sample the image with the farther handle at every eligible pixel. Report absolute encoded RGB per-channel distributions, along-Y neighbor differences and the hue sector and endpoint bands. Measure repeated large snapshots before and after the paint change with matched geometry, host load and memory conditions. Snapshot timing includes framebuffer readback. Test ordinary ColorArea interaction through the existing external example and record Windows, WSLg Wayland and XWayland results independently.
