# Picker clock viewport verification

The range popup in the earlier validation comparison ended inside the two time fields. That browser and native example put the field group at different vertical positions. The new fixture gives both clients the same measured field-group rectangle and the same logical window size. At 720 by 650 with the anchor at y=48 or y=530, the range popup fits with the calendar error on its selected side in both clients. With only 68, 163 or 190 pixels on that side, both clients must scroll.

Before the fix, wheel scrolling could reach and edit each native clock, but the constrained keyboard traces failed to show the focused clock and a fresh popup could carry the previous scroll displacement. Slint's standard focus reveal targets an individual segment. It does not keep the field and label visible when a calendar error changes the space around a focused segment. The picker now reveals a focused clock as a region, rechecks that region after layout changes, clamps the scroll extent as content shrinks and resets scrolling for a new popup session. It retains the existing anchored placement and the ordinary Popover defaults. [Public contract and pinned source paths](dates-contract.md#picker-clock-viewport)

## Comparable scenarios

The reference uses Chromium 141.0.7390.37, pinned S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605` and React Aria 3.53.1. Both fixtures use en-GB segment order, a 24-hour clock, Arial, light appearance and scale 1. The browser uses a fixed February 28, 2024 clock in America/New_York and reduced motion. The synthetic field group is 360 by 32 pixels at x=32 in each client. The fixtures direct events to their own page or window.

| Profile | Viewport | Anchor y | Side | Initial and error heights in Chromium |
| --- | --- | ---: | --- | --- |
| Range with room below | 720 × 650 | 48 | Bottom | 392, 434 |
| Range with room above | 720 × 650 | 530 | Top | 392, 434 |
| Range with flipping disabled | 720 × 650 | 530 | Bottom | 68, 68 |
| Constrained range below | 720 × 360 | 145 | Bottom | 163, 163 |
| Constrained range above | 720 × 375 | 210 | Top | 190, 190 |
| Constrained single picker | 720 × 360 | 145 | Bottom | 163, 163 |

The comparator requires both captures to have each scenario and its complete trace. It verifies the anchor rectangle, viewport, panel side, 8 px gap and window inset. It adds and removes an error at the initial scroll position and with the first clock focused. It checks keyboard traversal into each range clock and back with Shift+Tab, Escape and reopening, wheel scrolling in both directions, and an actual pointer edit to each clock. A value callback alone cannot pass the check. Chromium hit-tests the hour pixels. Native evidence requires in-viewport segment bounds, rendered digits and the painted focus mark, and pointer-driven changes to the expected endpoint. The same comparator rejected the recorded pre-fix trace at `range-no-flip.firstTab`.

The comparator checks each profile against the requested viewport and anchor even if the two captures agree. It requires ordered field labels, one painted focus owner at each keyboard or pointer checkpoint, positive segment dimensions and the expected controlled values before and after each edit. Run `node --test reference/compare-picker-clock-viewport.test.mjs` to exercise damaged evidence without a desktop. Those synthetic tests check the comparator itself. The platform results below come from captured applications.

## Reproduction

Use the locked browser dependencies and Chromium from the [bounds guide](picker-date-time-bounds-verification.md#reproduction). Run `node reference/capture-dates.mjs <browser-dir> --picker-clock-viewport`. Build the external dates fixture from one [audited crate](picker-popup-time-verification.md#run-from-the-audited-archive). Run the consumer through the platform's desktop wrapper with `--picker-clock-viewport <native-dir>`. `--picker-clock-viewport-isolated` records the same directed assertions' inputs in the in-process backend. Run `node reference/compare-picker-clock-viewport.mjs <browser-dir> <native-dir> <report>`.

The unchanged validation and bounds regressions use `--picker-validation-timing` and `--picker-bounds` on the same client. The ordinary overlay fixture is the [external consumer's `overlays` example](../examples/consumer/examples/overlays.rs).

## Archive and platform scope

The audited 173-member crate from `9d918a188a3f8f442cbca0b4645a4e0149905031` measured 825,421 bytes. SHA-256 was `1c2061ce7b54415bf8dce404a3806720eda099b2590e08755ba941040c699ef5`. The downstream viewport fixture at `b4d1f828b69e9695027b18d7759704d7a18e304d` opens a native window at each profile's requested height and waits for the platform dimensions before capturing. The isolated path supplies only a synthetic resize and serves as the pre-fix regression and development check. Evidence stays in the main checkout's ignored `.project-local/picker-clock-viewport` directory.

| Client | Platform evidence | Viewport profiles | Validation timing | Immediate bounds |
| --- | --- | ---: | ---: | ---: |
| Windows winit | Software-rendered window captures at scale 1 | 6 | 120 | 39 |
| Fedora 44 WSLg Wayland | Projected socket and shared-memory buffers at 720 × 650, 720 × 360 and 720 × 375 | 6 | 120 | 39 |
| Fedora 44 WSLg XWayland | Projected X11 socket, `XWAYLAND` extension and verified native capture dimensions | 6 | 120 | 39 |

The separate ordinary Popover consumer built from the same archive passed the headless overlay suite, the stock Popover check and the composed live-exit check on Windows. These exercise placement, nesting, input routing, scroll, focus restoration and exit behavior.

At the fitting anchors, native or browser content height can differ by a pixel from the opposite client. In the constrained profiles, the compared surface heights were the same. The clock positions within the viewport can differ because the native reveal keeps the labeled field visible while the browser adjusts its own scroll container. At the end of a manual wheel scroll in the 68 px viewport, both clients can scroll the labels out of view while leaving the editors readable and hittable. The tests use scale 1 and controlled input. External assistive technology, physical or cross-window input, touch, mixed DPI, macOS and Linux outside WSLg are untested for this follow-up.
