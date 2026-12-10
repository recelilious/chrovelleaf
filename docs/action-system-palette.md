# Action family system palette

This follows the [action palette contract](actions.md#action-system-palette-contract) for [#384](https://github.com/recelilious/chrovelleaf/issues/384). The source is the pinned Spectrum 2 1.8.2 revision `064154814f6de5cd96968947b982431f8e6ff605`. `ActionButton.tsx` defines the role pairs inherited by `ToggleButton.tsx`, `ActionButtonGroup.tsx` and `ToggleButtonGroup.tsx`. `SegmentedControl.tsx`, `CloseButton.tsx` and `ActionBar.tsx` supply the other paint rules. Link and LinkButton are comparison controls.

## Forced paint and fallback

An ordinary action or unselected toggle pairs ButtonText with ButtonFace. Disabled actions and toggles pair GrayText with ButtonFace, including a selected disabled toggle. An enabled selected toggle pairs HighlightText with Highlight. Quiet, emphasized and static styling use the same forced pairs. Text and icons share the resolved ink.

An unselected segment uses ButtonText or GrayText on the Canvas tray. The tray and its unselected labels fall back together when a required role is missing. The selected marker has a separate pair. Its foreground remains HighlightText when selected and disabled, and its fill and border use GrayText in that state. An enabled selected marker uses Highlight for fill and border. Marker position and size continue along their existing transition while the colors change.

The CloseButton cross uses the complete ButtonText or GrayText pair. It is transparent at rest over Canvas and can draw ButtonFace when active. A visible keyboard outline takes Highlight independently. The ActionBar pairs CanvasText with Canvas, and its 1 px outline takes ButtonBorder independently. Its selection, count retention, motion, focus and child actions retain their existing state.

Pairs are complete when their relevant roles are present and forced colors are active. Otherwise the entire affected pair uses its ordinary or static colors. The pending ActionButton arc retains the [ButtonText and Canvas pair and ordinary arc fallback](button-pending-arc.md#incomplete-forced-color-palettes). A palette update never retargets the marker, restarts the pending delay or emits an action.

## Reproduction

Run `node reference/action-system-palette.mjs <output-directory>` with the locked reference packages or a local `ACTIONS_REFERENCE_DIR` pointing to that installation. Chromium emulates forced colors with its light and dark palettes. The reference captures the exact color of glyphs, fill and outline in a DPR 2 screenshot alongside computed style. Chromium aliases some system colors. The native probe uses distinct injected role colors.

Extract the audited Cargo archives and stage `examples/actions` with `stageFixture` in `tools/distribution/consumer.mjs`. Build `--example action-palette` against the extracted manifest. Use a default winit build on Win32 and separate `--no-default-features --features wayland` and `--no-default-features --features x11` builds on Fedora. Compile outside the desktop lock. Run the example with `SLINT_BACKEND=winit-software` through the project desktop guard.

```text
action-palette --baseline <prior-output-directory> <profile>
action-palette --verify <candidate-output-directory> <profile>
```

The profiles are `light-ltr-fine`, `light-rtl-coarse`, `dark-ltr-fine` and `dark-rtl-coarse`. The directed windows cover disabled selection precedence, partial and absent roles, compact navigation and press state, live marker and ActionBar motion, and the pending delay and arc restoration. Native role tests use host-injected preferences. They leave the operating-system accessibility settings alone.
