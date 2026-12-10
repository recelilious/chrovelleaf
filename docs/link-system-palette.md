# Link system palette verification

The [`Link` contract](actions.md#link-system-palette-contract) covers inline and standalone presentations. In forced colors, an enabled Link paints text and underline with the effective `ChrovelleafTheme.link-text`. The focus outline takes `ChrovelleafTheme.highlight`. The native disabled extension takes `ChrovelleafTheme.gray-text`. A transparent role falls back independently to the ordinary or static paint for that role. Inactive forced colors use ordinary paint even when the host supplies a palette. Ordinary hover transitions still use the Spectrum motion settings. Applying a role is a paint update and leaves the Link's geometry and press state intact.

## Pinned Chromium reference

Use the locked installation of Playwright and Spectrum, or set `ACTIONS_REFERENCE_DIR` to an existing locked installation and run `node reference/link-palette.mjs <new-output-directory>`. Chromium runs headless at 420 × 318 CSS pixels, DPR 2 and sRGB. The fixture exercises light and dark, each with LTR fine pointer and RTL coarse pointer. `reference/link-palette.mjs` asserts both CSS style observations and exact-color screenshot samples. It records Chromium emulation separately from native host-injected colors. [Pinned S2 Link source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/@react-spectrum/s2/src/Link.tsx)

The upstream source specifies `LinkText` and `Highlight` in its forced-colors rules. The href links paint `LinkText` for text and underline across primary, secondary and static white, black and automatic cases. Chromium's `getComputedStyle().textDecorationColor` can still report the ordinary accent or neutral color while the pixels use the forced role. The action-only Link renders a `span` with link semantics. Chromium paints that element's text and underline with `CanvasText`. Chrovelleaf uses `LinkText` for its native action-only Link as specified by the Link palette contract. The disabled Link is a native extension and is checked in the native fixture.

Inline Links retain the underline, including the quiet secondary sample. The quiet standalone sample adds it on hover with a fine pointer or on visible keyboard focus. The focused outline paints `Highlight`. During a held Control+Enter the browser preserves focus as the emulation changes, and release emits one modified press without moving the original page to the href. The plain Enter on the href updates the fragment, and Enter on the action-only link emits its action.

## Packaged native verification

Stage [`examples/actions`](../examples/actions) against an extracted audited Cargo archive using `stageFixture` from `tools/distribution/consumer.mjs`. Build `--example link-palette` with the external manifest and lock. For Fedora build once with `--no-default-features --features wayland` and once with `--no-default-features --features x11`, preserving each executable independently. On Windows use the default winit build. The fixture uses `SLINT_BACKEND=winit-software`, a 420 × 318 logical-pixel window and input directed to that Slint window. Run it under the Windows or Fedora desktop guard on the corresponding platform.

```text
link-palette --baseline <baseline-profile-directory> <profile>
link-palette --verify <candidate-profile-directory> <profile>
node tools/compare-link-palette.mjs <baseline-profile-directory> <candidate-profile-directory>
```

Use the pre-change archive for `--baseline` and the updated archive for `--verify`. The profile names are `light-ltr-fine`, `light-rtl-coarse`, `dark-ltr-fine` and `dark-rtl-coarse`. The baseline asserts the absence of visible injected Link roles even when all three are present and captures the ordinary paint. The candidate measures text, underline and focus outline with distinct injected colors. It removes `LinkText`, `Highlight` and `GrayText` one at a time and checks that the other roles retain their paint, then checks that fully unavailable roles preserve the ordinary image. It restores colors during visible focus and a held Control+Enter without moving focus, pressing again or emitting a route. Release routes once with the original modifier and target. Space and activation on the disabled Link stay silent, and the action-only Link fires once without a route. The comparison requires byte-identical ordinary frames and LinkButton pixels across matching baseline and candidate scenes.

For live providers, run `tools/check-link-palette-uia.ps1 -Fixture <executable> -Output <new-json-path>` under the Windows desktop guard, or run `/usr/bin/python3 -B tools/linux/link-palette-atspi.py <wayland|x11> <executable> <new-json-path>` under the Fedora launcher with `-Desktop`. These probes discover the existing named Button fallback, retain a provider handle while the app drops and restores its roles, and verify the independent route and action counters. A palette switch leaves both counters unchanged. The provider probe checks disabled state separately. Windows also compares the Link's UI Automation runtime ID across both changes.

All native palette colors in this comparison come from application injection. The fixture does not change any operating-system colors. The real winit windows exercise native paint and the local provider paths. The Chromium palette comes from Playwright's forced-color emulation.
