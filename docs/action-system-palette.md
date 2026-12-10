# Action family system palette

This follows the [action palette contract](actions.md#action-system-palette-contract) for [#384](https://github.com/recelilious/chrovelleaf/issues/384). The source is the pinned Spectrum 2 1.8.2 revision `064154814f6de5cd96968947b982431f8e6ff605`. `ActionButton.tsx` defines the role pairs inherited by `ToggleButton.tsx`, `ActionButtonGroup.tsx` and `ToggleButtonGroup.tsx`. `SegmentedControl.tsx`, `CloseButton.tsx` and `ActionBar.tsx` supply the other paint rules. Link and LinkButton are comparison controls.

## Forced paint and fallback

An ordinary action or unselected toggle pairs ButtonText with ButtonFace. Disabled actions and toggles pair GrayText with ButtonFace, including a selected disabled toggle. An enabled selected toggle pairs HighlightText with Highlight. Quiet, emphasized and static styling use the same forced pairs. Text and icons share the resolved ink.

An unselected segment uses ButtonText or GrayText on the Canvas tray. The tray and its unselected labels fall back together when a required role is missing. The selected marker has a separate pair. Its foreground remains HighlightText when selected and disabled, and its fill and border use GrayText in that state. An enabled selected marker uses Highlight for fill and border. Marker position and size continue along their existing transition while the colors change.

The CloseButton cross uses the complete ButtonText or GrayText pair. It is transparent at rest over Canvas and can draw ButtonFace when active. A visible keyboard outline takes Highlight independently. The ActionBar pairs CanvasText with Canvas, and its 1 px outline takes ButtonBorder independently. When the bar falls back to ordinary paint, its resting close affordance inherits that backing and falls back with it. Its active face can still use a complete ButtonText and ButtonFace pair. The bar keeps its selection, count retention, motion, focus and child actions.

Pairs are complete when their relevant roles are present and forced colors are active. Otherwise the entire affected pair uses its ordinary or static colors. The pending ActionButton arc retains the [ButtonText and Canvas pair and ordinary arc fallback](button-pending-arc.md#incomplete-forced-color-palettes). A palette update never retargets the marker, restarts the pending delay or emits an action.

## Reproduction

Run `node reference/action-system-palette.mjs <output-directory>` with the locked reference packages or a local `ACTIONS_REFERENCE_DIR` pointing to that installation. Chromium emulates forced colors with its light and dark palettes. The reference captures the exact color of glyphs, fill and outline in a DPR 2 screenshot alongside computed style. Chromium aliases some system colors. The native probe uses distinct injected role colors.

Run `node tools/check-consumer-package.mjs --audit --archive <archive>` for each artifact. Extract each audited Cargo archive and stage `examples/actions` with `stageFixture` in `tools/distribution/consumer.mjs`. From each extracted manifest, build `--example action-palette --bin chrovelleaf-actions`. Use a default winit build on Win32 and separate `--no-default-features --features wayland` and `--no-default-features --features x11` builds on Fedora. Compile outside the desktop lock. Run the example with `SLINT_BACKEND=winit-software` and `SLINT_SCALE_FACTOR=2` through the project desktop guard.

```text
action-palette --baseline <prior-output-directory> <profile>
action-palette --verify <candidate-output-directory> <profile>
```

The profiles are `light-ltr-fine`, `light-rtl-coarse`, `dark-ltr-fine` and `dark-rtl-coarse`. The directed windows cover disabled selection precedence, partial and absent roles, compact navigation and press state, live marker and ActionBar motion, and the pending delay and arc restoration. Native role tests use host-injected preferences. They leave the operating-system accessibility settings alone.

Compare each profile with `node tools/compare-action-system-palette.mjs <baseline-profile> <candidate-profile>`. The ordinary and empty-palette frames must be identical across archives. A complete palette must change the action family, while both link controls must remain pixel-identical across archives in every common scene. Freeze both archives on the same Button implementation. The pre-#385 Button fallback can make an empty active palette look different from an inactive palette in the LinkButton.

Use `tools/check-actions-uia.ps1 -Fixture <client.exe> -OutputDirectory <receipt> -SystemPalette light` in the desktop guard. Repeat with dark. On WSLg, run `python3 tools/linux/atspi.py <protocol> tools/linux/atspi/actions.json -- <client> --palette-accessibility <scheme>` with the project Linux desktop guard. The default stock Slint roles and states are tested. An actual Wayland software-buffer commit and a PID-owned mapped XWayland window are verified separately by `tools/linux/smoke.py`.

## Review artifacts

| Artifact | Source revision | SHA-256 |
| --- | --- | --- |
| Pre-#385 stock baseline | `c287df81fa5d2493015cc54375a151784f2f3526` | `565431c53de9538218fd67406858f198c70513703d72560fa8ce994b4e337bb2` |
| First matched stock candidate | `46e603fe652aa5c6a15e0d5d1b315fc2c6eef355` | `152d2498e1f284810b449656d37a8e43aa85596fa7ed5a3ee3742f86547e9d6c` |
| Corrected stock candidate | `589a991bc3b4f2c6f4b78454648f9c755d813891` | `1e9925cb45e83ba624fb96247606fa0bd5f8476e1fb013cf86d19a2880b6618b` |
| Locked Chromium 141.0.7390.37 role and pixel report | Spectrum 2 revision above, DPR 2, light and dark | `af4e6086ca3a990581b5b50ef6c420b55f84ae5b76305d8c159c288f33a3ab0a` |

Each crate archive audited 173 members. The directed example is built separately against each extract and compares the same steady scenes. The pre-#385 LinkButton behavior in these archives is a control for #384. [#385](https://github.com/recelilious/chrovelleaf/pull/385) independently changed how Button and LinkButton handle an incomplete palette on main.

The first candidate exposed a contrast mismatch when CanvasText was absent from an emphasized dark ActionBar. Its close-glyph core still used the injected `#facf73` ButtonText over the ordinary `#dbdbdb` backing. The corrected candidate compares a dedicated close rectangle with the ordinary frame when CanvasText is removed and requires ButtonText pixels when the Canvas pair is complete.

The selected marker takes 200 ms in both Chromium schemes. Sampling its translate animation directly gives x positions of 20.00, 55.56 and 66.42 CSS px at 0, 100 and 200 ms. Chromium draws the disabled selected marker in GrayText and its label in HighlightText. Once the enabled Few segment is selected, the old label changes to GrayText while the marker changes to Highlight.

UI Automation in both schemes reported the grouped Tools and View nodes, enabled Few and disabled Off radio buttons, and two Pin buttons with TogglePattern. It invoked the existing link fallback and observed the route callback. AT-SPI on Wayland and XWayland reported Off as checked and disabled, Few as enabled, and the selected Pin with the pressed state in both schemes.

The corrected candidate passed all four profiles at scale 2 on each host. The ordinary and empty-palette frames match byte for byte across archives. Each link control matches separately in the ordinary, forced, empty and restored scenes. The marked ranges bracket the appearance of the pending arc during native sampling.

| Native target | Latest samples with the arc absent | First captured arc | Window evidence |
| --- | --- | --- | --- |
| Win32 | 775–777 ms | 1323–1326 ms | Software window snapshots and UI Automation |
| WSLg Wayland | 803–809 ms | 1375–1382 ms | Connected to the projected Wayland socket and committed a software buffer on a configured toplevel |
| WSLg XWayland | 801–810 ms | 1376–1380 ms | Connected to the XWayland socket and found a viewable window owned by the fixture PID |

Missing Canvas or ButtonText produced the ordinary arc. Missing only ButtonFace kept the ButtonText/Canvas arc and matched the ordinary surrounding face. Restoring the complete palette kept the running arc intact.

The existing `button-pending-arc` consumer and Chromium comparator also passed on the first matched Win32 candidate in both densities. The fine and coarse sampling runs still showed the caption at 966 ms and captured the arc at 1126 and 1146 ms respectively. Each density checked 297 moving arcs, 216 forced paint samples and the missing-role transition back to a running arc. The corrected candidate only changes the resting ActionBar close paint and still passes the direct action pending tests.

The locked browser supplies complete system palettes. Missing-role cases are native-only host inputs. The native standalone SegmentedControlItem is exercised in the external example. Platform checks cover Win32 and WSLg with software rendering. Live system contrast themes, macOS, physical Linux desktops and screen reader speech were outside this comparison.
