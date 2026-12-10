# Link presentation verification

This follow-up covers the [paired Link cases](actions.md#paired-link-cases) in [#378](https://github.com/recelilious/chrovelleaf/issues/378). The reference uses S2 1.8.2 `src/Link.tsx` and `dist/private/Link.css` at `064154814f6de5cd96968947b982431f8e6ff605`. The unchanged LinkButton remains the Button-style control.

| Presentation | Wired to an href | Action only |
| --- | --- | --- |
| Inline | Underlined | Underlined |
| Standalone, non-quiet | Underlined | Plain text with no underline |
| Standalone, quiet | Underline on hover or visible keyboard focus | Underline on hover or visible keyboard focus |

The Link decoration follows the presentation, the presence of an href and the existing hover or visible keyboard focus. Changing the href while focused updates decoration without moving the text or producing an activation. The native Button accessibility fallback and the existing `navigate` callback are independent of the decoration.

## Browser replay

Run `node reference/link-palette.mjs <new-output-directory>` with the locked npm installation. `ACTIONS_REFERENCE_DIR` can point to a local copy of that installation. Chromium uses DPR 2, an en-US LTR fine-pointer profile and an Arabic RTL coarse-pointer profile, in both light and dark and under both reduced-motion preferences. The fixture keeps the options and label constant within each href pair. It measures text and underline separately from the visible keyboard outline. Fine-pointer checks use a held mouse press, and coarse-pointer checks dispatch a trusted touch start and cancel in the test page. A canceled press must emit no action.

At rest, on hover, during a held press and with keyboard focus, plain standalone href pairs paint an underline only on the anchor. The quiet standalone pairs both underline on mouse hover, held mouse press and visible keyboard focus. A held touch alone leaves them plain, and the inline pairs keep the underline in every sampled state.

Initial and settled forced-color paint uses LinkText for both forms. On a live switch, the browser replay uses `getAnimations()` and sets each CSS transition's `currentTime` before measuring computed color and screenshot glyphs. In every profile, href links paint LinkText at 149 and 150 ms. The action-only span changes from CanvasText at 149 ms to LinkText at 150 ms. A reversal interrupted halfway through a 150 ms switch reentered over about 92.05 ms. The focused action-only sample still painted CanvasText near 46.03 ms of reentry, settled in LinkText and emitted no press. The native application uses the stable role as soon as the host supplies it. This keeps native paint independent of CanvasText availability and contrast against the current host surface.

## External native replay

Stage `examples/actions` against two audited Cargo archives by calling `stageFixture` in `tools/distribution/consumer.mjs`. Build `--example link-palette` from each extracted consumer and use the existing guards in [desktop tests](desktop-tests.md). Use the default winit feature on Win32, `--no-default-features --features wayland` for WSLg Wayland, and `--no-default-features --features x11` for WSLg XWayland. The Wayland executable uses the fixture's frameless window. The client renders with `SLINT_BACKEND=winit-software` and receives directed Slint window events.

```text
link-palette --presentation-baseline <prior-profile-directory> <profile>
link-palette --verify <candidate-profile-directory> <profile>
node tools/compare-link-palette.mjs <prior-profile-directory> <candidate-profile-directory> --presentation-change
```

The profile names are `light-ltr-fine`, `light-rtl-coarse`, `dark-ltr-fine` and `dark-rtl-coarse`. The added native presentation matrix tests steady colors, geometry, hover, pointer press and keyboard focus in both palettes. The fixed archived frames also cover independent role omission, complete palette absence, restoration, the disabled native extension, and Control+Enter route delivery. The before and after comparison permits the removed underline row in the standalone action-only sample. It checks all remaining pixels, including LinkButton, for equality.

Run the existing [Windows UIA and WSLg AT-SPI provider checks](link-system-palette.md#packaged-native-verification) against the candidate executable. The palette in every native scenario is host-injected. The browser mode is emulated by Playwright. No operating-system color settings are changed.
