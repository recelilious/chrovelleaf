# Button

```slint
import { Button, ButtonVariant, ButtonFillStyle, ControlSize } from "@chrovelleaf";

Button {
    text: "Save draft";
    icon: @image-url("save.png");
    variant: ButtonVariant.accent;
    fill-style: ButtonFillStyle.fill;
    size: ControlSize.m;
    pending: root.saving;
    activated => { root.save-draft(); }
}
```

`Button` defaults to primary, fill, M, enabled and inactive. Control size determines minimum width and height. A constrained width wraps the text. An icon is a host image tinted with the current text color. For an icon-only Button, set `accessible-label`. With `right-to-left: true`, the icon sits to the right of the label. Use `pending-label` for a localized progress name. The `activated()` callback runs after the press clears. `pressed`, `hovered` and `focus-visible` expose the current input states.

`dark`, `coarse-input`, `reduced-motion` and `font-family` default to `ChrovelleafTheme`. With `static-color: auto`, pass the actual opaque surface under the Button in `container-color`. For a host system contrast theme, bind `forced-colors` and `forced-color-palette`. The default palette matches the light Chromium forced-colors fixture. The host owns system preference discovery. A pending Button retains focus, suppresses visual hover and press, shows its progress indicator after 1,000 ms and preserves the control size. Its accessibility action is disabled. Keyboard releases follow the [pinned interaction rules](button-contract.md), including a press already held when pending begins. The named progress indicator has a Slint progress role. Screen reader announcement timing depends on the platform adapter.

The public image binding is the integration point for host icons. It ships no artwork. Internal Spectrum artwork belongs to `ui/internal/glyph.slint` from issue #43. Button’s progress indicator is drawn with Slint geometry.

## Reproduction

From the checkout, set `CARGO_TARGET_DIR` to the main checkout’s `.project-local/cargo-target`. Use Slint 1.19.1 and the winit software renderer. This launches the demo from an unpacked Cargo package in a standalone consumer.

```powershell
node tools/check-consumer-package.mjs --button
```

The Windows comparison uses the pinned S2 1.8.2 package with its archive digest and source commit in `research/upstreams.json`. Prepare the browser with [the reference instructions](reference.md). Store the following results under the ignored `.project-local/button` directory in the main checkout. The scripts take absolute paths, including when developed through a separate Git worktree.

```powershell
$buttonLocal = Join-Path (Split-Path (git rev-parse --path-format=absolute --git-common-dir)) '.project-local'
$buttonOutput = Join-Path $buttonLocal 'button'
New-Item -ItemType Directory -Force $buttonOutput | Out-Null
$env:CARGO_TARGET_DIR = Join-Path $buttonLocal 'cargo-target'
node reference/capture.mjs --verify
node tools/capture-button-styles.mjs reference (Join-Path $buttonLocal 's2/s2-1.8.2.tgz') (Join-Path $buttonOutput 'browser-styles.json')
node tools/generate-button-styles.mjs (Join-Path $buttonOutput 'browser-styles.json') --check
cargo test --locked --manifest-path examples/consumer/Cargo.toml --bin chrovelleaf-consumer
$env:SLINT_SCALE_FACTOR = '2'
node tools/check-consumer-package.mjs --button-trace | Set-Content (Join-Path $buttonOutput 'native.jsonl')
node tools/check-consumer-package.mjs --button-matrix | Set-Content (Join-Path $buttonOutput 'native-matrix.jsonl')
node tools/compare-button.mjs (Join-Path $buttonOutput 'native.jsonl') (Join-Path $buttonOutput 'native-matrix.jsonl') (Join-Path $buttonOutput 'browser-styles.json')
```

After building the checkout example, run the Windows UI Automation check through the desktop lock.

```powershell
cargo build --locked --manifest-path examples/consumer/Cargo.toml
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @('-NoProfile', '-File', 'tools/press-uia.ps1', '-FixturePath', (Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-consumer.exe'))
```

To regenerate the Slint mapping, omit `--check` from the generator command. The mapping follows the CSS emitted from `src/Button.tsx` for paint and state, `src/style-utils.ts` and `page.css` for geometry and density, `style/spectrum-theme.ts` for theme values and transitions, `style/index.ts` for the focus ring, and `src/ProgressCircle.tsx` for the pending indicator. The crate ships the upstream Apache-2.0 license under `ui/generated/licenses`. The Node tools and the reference fixture are development-only. [Pinned S2 sources](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2)

## Verification record

Windows 11 x64 build 26200, with Slint 1.19.1 and winit software rendering, was compared with the locked Playwright Chromium headless shell 141.0.7390.37 in sRGB. The shared subject used Arial Bold, English text, dark and light palettes, fine mouse and keyboard input, and device scale 2. Native input was delivered to the verification window. The baseline browser viewport was 1120×780 logical px and the native trace window was 500×230 logical px. The appearance fixture used a 1160×1200 browser viewport. The tests sample within each Button at the same points relative to its box.

| Coverage | Evidence |
| --- | --- |
| Default, hover, press, focus, disabled | All 21 locked reference steps matched for pressed and hover flags, keyboard focus destinations and cumulative activations. The primary M subject was 148×32 logical px on the native renderer and 147.125×32 px in Chromium. The Windows raster comparison sampled the body and the 2 px ring with its 2 px offset. |
| Variants, fills, palettes and static color | 540 rendered combinations of six variants, two fills, five surface cases, three palettes and three states. All 332 opaque or transparent body checks matched exactly. Maximum 8-bit channel deltas were 2 for 128 translucent body checks, 1 for 160 gradient checks and 2 for 180 stroke checks. Gradient samples compare the interpolated browser stops at two interior points. |
| Density, content and wrapping | Browser minimum heights are 24/32/40/48 px fine and 30/40/50/60 px coarse. A deterministic Slint test checks all eight heights, and the executable verifies that a constrained label wraps and an M icon-only button stays square. Browser line heights, gaps and the negative icon margin come from the measured styles. |
| Interrupted motion | The mock Slint clock at 0, 37, 75 and 150 ms matches the recorded browser samples at 0, 37.5, 75 and 150 ms within 0.06 logical px after normalizing for the idle width. The release at 50 ms preserves its starting width and settles within the bracket from 35 ms to 43 ms after release. Chromium reported a reversal duration of 40.934 ms. The CSS transition remains 150 ms under Chromium’s reduced-motion emulation. Binding the native `reduced-motion` property bypasses visual transitions and freezes the pending arc. |
| Native semantics and pending | Windows UI Automation observed one node named “Reference button” with Button role. Invoke activated the enabled Button once, and pending and disabled exposed `IsEnabled=False` and rejected activation. The mock clock verified the icon-only accessible name, suppression of pending input and early completions, the progress indicator and its name at 1,000 ms, stable geometry, and focus retention. The press fixture covers the keyboard-release exceptions in the pinned reference. |

Font shaping, line rounding, pill-edge antialiasing and arc rasterization can differ between Chromium and the native renderer. The native spinner uses round segments so it can render with the default software backend. Timed focus and color samples cover the listed fixtures. Physical presentation timing, Adobe Clean, operating-system high-contrast settings, screen reader announcement timing, macOS, Fedora WSLg/Wayland, Fedora WSLg/XWayland, and native Linux are untested for this control.
