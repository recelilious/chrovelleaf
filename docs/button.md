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

`Button` defaults to primary, fill, M, enabled and inactive. Control size determines minimum width and height. A constrained width wraps the text. An icon is a host image tinted with the current text color. Set `accessible-name` on an icon-only Button to provide a base name with automatic pending naming. Binding `accessible-label` directly gives the host full control of the provider name during pending. With `right-to-left: true`, the icon sits to the right of the label. Use `pending-label` for a localized progress name. The `activated()` callback runs after the press clears. `pressed`, `hovered` and `focus-visible` expose the current input states.

`dark`, `coarse-input`, `reduced-motion` and `font-family` default to `ChrovelleafTheme`. With `static-color: auto`, pass the actual opaque surface under the Button in `container-color`. Button inherits `forced-colors` and uses the shared system palette when an active snapshot is available or the application enables the shared mode. Its palette maps the shared `canvas` role to the Button's `background` color. An application can override `forced-colors` or `forced-color-palette` on each Button. A standalone Button explicitly enabled with no active shared theme uses the light Chromium forced-colors palette by default. See [native host preferences](preferences.md).

A pending Button retains focus, suppresses visual hover and press, shows its progress indicator after 1,000 ms and preserves the control size. Its accessibility action is disabled. Keyboard releases follow the pinned interaction rules, including a press already held when pending begins. The named progress indicator has a Slint progress role. Screen reader announcement timing depends on the platform adapter. [Pinned interaction rules](button-contract.md)

The public image binding is the integration point for host icons. It ships no artwork. Internal Spectrum artwork belongs to `ui/internal/glyph.slint` from issue #43. Button’s progress indicator is drawn with Slint geometry.

## Reproduction

From the checkout, set `CARGO_TARGET_DIR` to the main checkout’s `.project-local/cargo-target`. Use Slint 1.19.1 and the winit software renderer. This launches the demo from an unpacked Cargo package in a standalone consumer.

```powershell
node tools/check-consumer-package.mjs --button
```

In a clean checkout, add `--save-archive <directory>` to retain the verified `.crate` and print its SHA-256. The archive includes this guide and the [Button contract](button-contract.md).

The Windows comparison uses the pinned S2 1.8.2 package with its archive digest and source commit in `research/upstreams.json`. Prepare the browser with [the reference instructions](https://github.com/recelilious/chrovelleaf/blob/main/docs/reference.md). Store the following results under the ignored `.project-local/button` directory in the main checkout. The scripts take absolute paths, including when developed through a separate Git worktree.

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

### WSLg

Prepare Fedora using the [WSLg setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md). From the source checkout in Fedora, set `button_local` to the main checkout’s `.project-local/button` directory as seen from WSL. Use the Windows Chromium appearance data already captured there. Install Arial Bold locally and confirm that Fontconfig selects it. The comparator hashes both installed Arial Bold files before it checks the logical text width.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
button_font=$(fc-match -f '%{file}' 'Arial:style=Bold')
node tools/check-consumer-package.mjs --wslg --button-wslg-output "$button_local/wslg"
for protocol in wayland x11; do
    node tools/compare-button.mjs "$button_local/wslg/$protocol-trace.jsonl" \
        "$button_local/wslg/$protocol-matrix.jsonl" "$button_local/browser-styles.json" \
        "$button_font" /mnt/c/Windows/Fonts/arialbd.ttf
done
```

## Windows verification

Windows 11 x64 build 26200, with Slint 1.19.1 and winit software rendering, was compared with the locked Playwright Chromium headless shell 141.0.7390.37 in sRGB. The shared subject used Arial Bold, English text, dark and light palettes, fine mouse and keyboard input, and device scale 2. Native input was delivered to the verification window. The baseline browser viewport was 1120×780 logical px and the native trace window was 500×230 logical px. The appearance fixture used a 1160×1200 browser viewport. The tests sample within each Button at the same points relative to its box.

| Coverage | Evidence |
| --- | --- |
| Default, hover, press, focus, disabled | All 21 locked reference steps matched for pressed and hover flags, keyboard focus destinations and cumulative activations. The primary M subject was 148×32 logical px on the native renderer and 147.125×32 px in Chromium. The Windows raster comparison sampled the body and the 2 px ring with its 2 px offset. |
| Variants, fills, palettes and static color | 540 rendered combinations of six variants, two fills, five surface cases, three palettes and three states. All 332 opaque or transparent body checks matched exactly. Maximum 8-bit channel deltas were 2 for 128 translucent body checks, 1 for 160 gradient checks and 2 for 180 stroke checks. Gradient samples compare the interpolated browser stops at two interior points. |
| Density, content and wrapping | Browser minimum heights are 24/32/40/48 px fine and 30/40/50/60 px coarse. A deterministic Slint test checks all eight heights, and the executable verifies that a constrained label wraps and an M icon-only button stays square. Browser line heights, gaps and the negative icon margin come from the measured styles. |
| Interrupted motion | The mock Slint clock at 0, 37, 75 and 150 ms matches the recorded browser samples at 0, 37.5, 75 and 150 ms within 0.06 logical px after normalizing for the idle width. The release at 50 ms preserves its starting width and settles within the bracket from 35 ms to 43 ms after release. Chromium reported a reversal duration of 40.934 ms. The CSS transition remains 150 ms under Chromium’s reduced-motion emulation. Binding the native `reduced-motion` property bypasses visual transitions and freezes the pending arc. |
| Native semantics and pending | Windows UI Automation observed one node named “Reference button” with Button role. Invoke activated the enabled Button once, and pending and disabled exposed `IsEnabled=False` and rejected activation. The mock clock verified the icon-only accessible name, suppression of pending input and early completions, the progress indicator and its name at 1,000 ms, stable geometry, and focus retention. The press fixture covers the keyboard-release exceptions in the pinned reference. |

## WSLg verification

On 2026-12-02, Fedora Linux 44 x86-64 ran both protocol-specific builds of the external consumer from an isolated crate extraction. The host used WSLg 1.0.73 and kernel `6.6.114.1-microsoft-standard-WSL2`. Slint 1.19.1 reported the software renderer. The fixture used a 500×230 logical px window at scale 2 and delivered pointer and keyboard events directly to that window. It allows the compositor to finish its initial window and pointer events before sampling hover. Both installed Arial Bold files had SHA-256 `e8f4e3baf6cc35fed6fcce3a540e8b39e8f6cda1d22a28f2ec8f526fef7a43f5`. With those files matched, both native subjects measured 148×32 logical px, compared with 147.125×32 px in Chromium.

| Protocol | Window evidence | Comparison |
| --- | --- | --- |
| WSLg Wayland | Connected to the projected `wayland-0` socket. The configured top-level surface committed a 1000×460 `wl_shm` buffer. | All 21 input and 540 appearance states passed. |
| WSLg XWayland | Connected to the projected X11 socket. The server advertised `XWAYLAND` and the window reached `IsViewable` with the fixture PID. | All 21 input and 540 appearance states passed. |

Per protocol, 332 opaque or transparent body samples matched exactly. Maximum 8-bit channel deltas were 2 for 128 translucent body samples, 1 for 160 gradient samples, and 2 for 180 stroke samples.

## Known differences

Font shaping, line rounding, pill-edge antialiasing and arc rasterization can differ between Chromium and the native renderer. The pending spinner uses round samples and keeps its 2 px stroke when density increases its diameter. The dedicated Button and ActionButton comparison covers the forced-color outline, running palette changes, motion policy and the shared table renderer. Physical presentation timing, global desktop input on WSLg, Adobe Clean, operating-system high-contrast settings, macOS and native Linux are untested for this control. [Pending arc comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-pending-arc.md)

On Windows, the revised Button published name updates on all eight tested pending transitions and zero live updates for two subsequent focused name edits. NVDA 2026.3.2 submitted the pending name to eSpeak seven times and suppressed the short cancellation repeat. Chromium’s submission timing and text varied across the paired captures. [Windows screen-reader method and results](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-pending-reader.md)

On WSLg, the isolated Orca comparison follows native AT-SPI announcement events and accepted speech submissions across both protocols. [Linux screen-reader method and results](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-orca-pending.md)

Both WSLg protocols exposed the named button through AT-SPI. Invoking the enabled button changed the activation counter to one. The pending and disabled buttons lost their enabled and sensitive states. [Linux AT-SPI verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-accessibility.md)
