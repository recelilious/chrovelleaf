# Native host preferences

Chrovelleaf's default build dependency provides `library_paths()` without dependencies. An application can also opt in to the `native-preferences` Cargo feature in its runtime dependencies. The application owns the Slint backend, windows and event loop.

## Public API

On Windows, macOS and Linux, `chrovelleaf::preferences::watch(callback)` creates a `PreferenceSubscription` on the Slint UI thread. Keep it for as long as updates are needed. The first available snapshot and subsequent changes are delivered to the callback on the UI thread. Use weak Slint handles in the callback when the subscription can outlive a window. Dropping the subscription stops delivery, including callbacks still waiting in the event queue.

`SystemPreferences` carries an optional `ColorScheme`, optional reduced-motion flag, and optional `ForcedColors`. `ForcedColors::Active` includes the effective `SystemColors`. `ForcedColors::Inactive` is a known inactive setting. Missing values mean the source is unavailable or gives no preference. On Windows, `read_windows_preferences()` also provides a synchronous snapshot. The integration only reads preferences.

`ChrovelleafTheme.system-preferences` takes one `ChrovelleafSystemPreferences` value. Its `color-scheme`, `motion` and `forced-color-mode` fields use `SystemColorScheme` (unknown, light, dark), `SystemMotionPreference` (unknown, full, reduced) and `SystemForcedColorMode` (unknown, inactive, active). Its `colors` field contains the `ChrovelleafSystemColors` palette from an active snapshot. Rust hosts map the snapshot to the consumer's generated Slint types.

The theme defaults `dark`, `reduced-motion`, `forced-colors` and the system color properties from that input. Missing data preserves light, full animation preference and ordinary token colors as the effective defaults. The application can override any effective property by setting it or supplying a binding. Later system snapshots affect only properties still following their defaults. Applications that force the mode active can supply their own palette. An unavailable palette has transparent placeholders.

Divider uses the shared `ButtonBorder`. Button inherits the mode and the
corresponding shared palette roles. Its `forced-colors` and
`forced-color-palette` inputs also accept explicit per-control overrides.
A temporary Slint state restores the default binding when the state ends.

### How controls use system colors

When supplying colors yourself, check which roles a control needs for the current state. In the development branch, the following fallbacks keep content visible while a palette is incomplete.

| Control | If a role is missing |
| --- | --- |
| [Button and ActionButton progress](https://github.com/recelilious/chrovelleaf/blob/main/docs/button-pending-arc.md#incomplete-forced-color-palettes) | The indicator uses regular or static paint until both Canvas and ButtonText are available. Restoring the colors keeps the animation in progress. |
| [Checkbox and CheckboxGroup](https://github.com/recelilious/chrovelleaf/blob/main/docs/selection-system-palette.md) | The face and its edge or checkmark fall back together so they remain distinguishable. |
| [Radio, RadioGroup and Switch](https://github.com/recelilious/chrovelleaf/blob/main/docs/selection-system-palette.md) | The affected ring or track color falls back individually. Changing colors preserves the Switch position. |
| [Link](https://github.com/recelilious/chrovelleaf/blob/main/docs/link-system-palette.md) | LinkText controls the enabled text and underline, GrayText the disabled text and Highlight the focus ring. Each falls back independently. |

The native comparisons used application-supplied colors on Windows and on both WSLg clients. They did not change the desktop contrast setting. See [paired Link cases](actions.md#paired-link-cases) for remaining differences from Chromium.

### Incomplete host palettes

An application can set `forced-colors` before it supplies all system colors. A role with zero alpha represents unavailable data. The [fallback acceptance task](https://github.com/recelilious/chrovelleaf/issues/372) checks the following cases against the locked S2 1.8.2 sources and the native host contract.

| State | Required paint |
| --- | --- |
| Divider | `src/Divider.tsx` uses ButtonBorder. If it is unavailable, retain the regular or static separator on either axis. |
| Filled Button | `src/Button.tsx` uses ButtonText behind ButtonFace text. Hover uses Highlight for the surface. Disabled paint uses GrayText behind HighlightText. |
| Outlined Button | ButtonFace backs ButtonText. The border follows ButtonBorder, Highlight on hover and GrayText when disabled. Disabled text uses GrayText. |
| Keyboard focus and pending | Check the Highlight focus ring separately. Preserve readable text before the delayed indicator appears and after cancellation. Follow the [pending arc contract](button-contract.md) during reveal and motion. |

Resolve the effective per-control palette before deciding whether a role is available. Keep ordinary or static paint visible if a required role is missing. Removing an unrelated role must preserve the usable system colors. An explicitly enabled standalone Button still has its own default palette. Test changes against a fixed, opaque host surface so that an unavailable Canvas cannot hide the result. Check both schemes, restore each role while focused and verify that no activation, focus change or timer restart occurs.

Divider treats any nonzero alpha as an available border color. With zero alpha
it uses its regular or static paint for the current orientation and size. The
regression fixture covers regular, white, black and auto Dividers on both axes.

Button and LinkButton choose the ordinary or static face and ink together
when the current state lacks a required system role. A border role is required
when the Button draws a stroke. Foreground is required when the Button draws
text or an icon. Palette switches replace these colors together. The ordinary
mode retains its existing transitions. Before the pending arc is visible,
the focus ring independently uses Highlight when available. At reveal, the
face and arc require their visible roles, including Canvas and ButtonText for
the arc. Fallback also uses the ordinary focus ring for that pending frame.
Palette changes preserve the pending start time and keyboard focus.

Slint 1.19.1 can independently suppress native property animations. Chrovelleaf's `reduced-motion` binding also informs components that implement their own motion. Setting the binding to false does not re-enable animations the Slint backend suppresses. See `internal/backends/winit/windows_settings.rs` and `internal/compiler/llr/lower_expression.rs` in the [Slint 1.19.1 source](https://github.com/slint-ui/slint/tree/v1.19.1).

## Source contract

The Spectrum 2 lock is `@react-spectrum/s2` 1.8.2. The source inventory records `src/Provider.tsx` and `page.css` for the system color scheme. The forced-color roles come from `src/Button.tsx`, `src/Checkbox.tsx`, `src/Divider.tsx`, `src/Field.tsx`, `src/Link.tsx` and related controls. Components choose motion independently, for example `src/Disclosure.tsx` and `src/Skeleton.tsx`. Preferences themselves add no controls, geometry, keyboard behavior or focus stops. [Pinned Spectrum 2 source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2)

The project reference uses Chromium 141.0.7390.37. Blink maps both `ButtonBorder` and `ButtonText` to `kColorCssSystemBtnText`. On Windows, the CSS mixer maps that role to `kColorNativeBtnText` and the native mixer reads `GetSysColor(COLOR_BTNTEXT)`. `Field` and `FieldText` alias `Canvas` and `CanvasText`. `LinkText`, `ActiveText` and `VisitedText` use `COLOR_HOTLIGHT`. Blink supplies yellow `Mark` and black `MarkText` itself. [Blink keyword resolution](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.37/third_party/blink/renderer/core/layout/layout_theme.cc#722) · [Windows CSS mixer](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.37/ui/color/win/css_system_color_mixer_win.cc#12) · [Win32 palette](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.37/ui/color/win/native_color_mixers_win.cc#28)

Windows reads `AppsUseLightTheme`, `SPI_GETCLIENTAREAANIMATION`, and `SPI_GETHIGHCONTRAST`. An active contrast palette takes precedence over the personal light/dark setting in the native snapshot. Like the pinned Windows browser, a relative Canvas luminance below 0.33 selects dark. Slint refreshes the snapshot on its UI thread every 500 ms and delivers changed snapshots. [Windows forced-color scheme](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.37/ui/native_theme/native_theme_win.cc#687)

On macOS and Linux the optional reader uses mundy 0.2.3 (Apache-2.0). macOS uses AppKit's effective application appearance and the NSWorkspace accessibility display setting. Linux uses the XDG desktop portal Settings interface, including its GNOME animation key fallback. Mundy's motion value `NoPreference` also represents unavailable data, so these paths only report a known value when reduced motion is requested. They leave Windows-style forced colors unknown. [Pinned mundy source](https://docs.rs/crate/mundy/0.2.3/source/src/)

## Run the downstream example

Add `chrovelleaf = { path = "../chrovelleaf", features = ["native-preferences"] }`
in the application's runtime dependencies. Keep the existing build dependency
and its call to `library_paths()`. The [example consumer](https://github.com/recelilious/chrovelleaf/tree/main/examples/consumer)
demonstrates the snapshot conversions and keeping the subscription with the
window. The optional module is available on Windows, macOS and Linux.

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml \
  --features native-preferences --example native-preferences
```

Pass `-- --smoke` to print the observed snapshot and close the window
automatically. On Windows use the desktop wrapper with
`node tools/check-consumer-package.mjs --preferences` to run that smoke test
with the packaged crate. The default `cargo tree --locked --no-default-features
-e normal,build` contains only Chrovelleaf.

## Local verification

### Incomplete palette regression

The external consumer fixture imports Button, LinkButton and Divider through
`@chrovelleaf`. It paints a fixed opaque `#617398` window at 336×144 pixels and
scale 1. On Windows it uses the software renderer and Arial. The offscreen run
dispatches pointer events to its own Slint window and advances a synthetic
clock. It checks filled and outlined surfaces, label and icon paint, keyboard
focus, disabled and hover paint, local overrides, and the pending timer at 500,
999 and 1,000 ms. It samples both directions of a live palette transition at
0, 37, 75 and 150 ms with ordinary motion enabled. The ink roles are from pinned S2 `src/Button.tsx` and
`src/Divider.tsx`. LinkButton uses the same upstream button style.

The frozen Windows archive came from revision
`680eb875db2aee4eb510d11b07f4786b83efc356` with SHA-256
`a320259d4da820ac5a4a702559283b0946b95251f88226cb78cd0ba637104fd9`.
The offscreen baseline reported 160 failures across 324 assertions, and a
separately launched winit/software window reproduced the empty-palette defect
in light and dark. These samples show fully covered pixels.

| Sample | Ordinary | Forced with every role unavailable |
| --- | --- | --- |
| Light Button surface | `#292929` | `#617398` |
| Dark outlined Button border | `#dbdbdb` | `#617398` |
| Dark LinkButton surface | `#dbdbdb` | `#617398` |
| Light horizontal Divider | `#e1e1e1` | `#617398` |
| Dark vertical Divider | `#323232` | `#617398` |

Use the frozen crate with the baseline mode. It requires representative
defects to reproduce and checks the full-palette and input controls. The
capture directory receives raw RGBA frames.

```powershell
node tools/check-consumer-package.mjs --archive $frozenArchive --example incomplete-system-palette --features incomplete-system-palette --no-default-features --run -- --baseline $captureDirectory
```

To capture the native window baseline, run the same packaged fixture with the
default winit feature, `SLINT_SCALE_FACTOR=1` and `--window-baseline` in place
of `--baseline`. Run visible Windows windows through `tools/with-desktop.ps1`.

Run the targeted regression against the current checkout.

```powershell
cargo run --locked --manifest-path examples/consumer/Cargo.toml --no-default-features --features incomplete-system-palette --example incomplete-system-palette -- --verify-divider
```

Use `--verify` for the full deterministic regression. For a real window, use
`--window-verify OUTPUT` with Slint scale 1 and winit/software. The window run
captures the fallback and restored paints and uses the event loop to check
pending entry, reveal, live arc palette changes and cancellation. Build the
Wayland and X11 consumers separately. Launch through the project's desktop
and protocol guards.

### System preferences and the complete palette

The mapping manifest is `research/preferences-system-colors.json`.
Run `node tools/generate-preference-colors.mjs` to regenerate the Rust and
Slint outputs. Use `--check` to test reproducibility. The generator uses
the manifest and the locked browser version without needing a browser.

With the locked reference dependencies and Chromium installed, run the
comparison from PowerShell:

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('reference/preferences.mjs')
cargo test --locked --features native-preferences
```

Pass `--archive FILE` to compare the same browser inputs with the native example
built from a retained, audited crate. The local CI uses `--packaged` to package the
current sources for this check. These modes exercise both the build-time import
and the opt-in runtime dependency.

The comparison uses the pinned Chromium 141 headless shell, a 360×180 CSS
viewport, DPR 1 and sRGB. Windows runs Slint 1.19.1 winit/software at scale
factor 1. It compares resolved CSS colors to fully covered control pixels inside
the native application window. The cases exercise application-local states and
use Slint window dispatch to clear pointer hover.

| State | Comparison |
| --- | --- |
| Unknown | No native data. Effective light, ordinary motion and ordinary Divider color `#e1e1e1`. |
| Light / full | Regular Divider `#e1e1e1`. |
| Dark / reduced | Regular Divider `#323232`. |
| Forced light / full | The four Divider samples and the outlined Button border use `ButtonBorder` `#000000`. The Button face uses `#ffffff`. |
| Forced dark / reduced | The four Divider samples and the outlined Button border use `ButtonBorder` `#ffffff`. The Button face uses `#000000`. |
| Partial host palette | Clearing the snapshot removes ButtonText. With Canvas held at white, the outlined Button matches its ordinary border and face. Divider keeps the host's `#12ef90` border. |
| Restored host palette | Restoring the native snapshot supplies ButtonText and restores the custom border and `#ffecda` face. Explicit `#202020` ButtonText keeps those colors in use after the next snapshot clear. |
| Temporary Button overrides | The local palette and opt-out affect Button while Divider follows the current snapshot. Clearing each override rejoins the shared palette. Clearing the snapshot restores both controls' regular light appearance. The original standalone Button palette is also checked. |

The Windows motion probe starts a 500 ms transition from 0 to 100 logical
pixels. The first read with full motion requested reports 0. After requesting
reduced motion, both target changes immediately read their destination.

The forced-color cases sample ordinary M, static-white L, static-black S and
static-auto vertical Divider. The Windows unit tests separately inject distinct
Win32 color indices to distinguish the button border from button shadow and
canvas text. They exercise missing, inactive and active states, contrast
luminance and the palette aliases. The browser fixture checks alias equality
in both isolated palettes.

The same window-level Button and Divider assertions passed on Fedora 44 WSLg
with separate Wayland and XWayland builds at Slint scale 1. Both runs reused
the pinned Chromium palettes as test inputs and exercised override removal.

| Environment | Observed on 2026-12-02 |
| --- | --- |
| Windows 11 build 26200.8655 x64 | Packaged consumer launched. The UI-thread callback reported Dark, full motion and forced colors inactive. The registry and .NET high-contrast read agreed with the appearance and contrast results. Isolated comparison and unit tests passed. |
| Fedora 44 x64, WSLg 1.0.73 Wayland | Built and launched using winit/software. The WSLg harness observed a configured top-level surface and committed shared-memory buffer. |
| Fedora 44 x64, WSLg 1.0.73 XWayland | Built and launched using winit/software. The WSLg harness observed an `IsViewable` XWayland window owned by the test client. |
| Native Linux Wayland and X11 | Untested. |
| macOS | The AppKit adapter and native-preferences consumer passed Rust target checks for Apple Silicon and Intel on Fedora 44 WSL2 at `aba97db`. Linking, launching and live preference delivery await a Mac. |

The Windows run used read-only queries and isolated preferences. An active Windows contrast
theme and an actual Windows settings change remain untested on the production
reader. The two Chromium forced palettes and the synthetic Win32 palette cover
those branches in isolation. The application owns the renderer and animation
implementation. Windows subscriptions share the same UI-thread polling interval
and each reads a snapshot, so a host with several windows can use one subscription
and distribute the results.

The Fedora reference used a disposable D-Bus on XWayland. It observed the
initial light snapshot, a change to dark, a reduced-motion request and a return
to an unspecified motion preference. The native callback asserted its UI thread
on every delivery. The system portal service was unavailable on this WSLg
installation. With `dbus-daemon` and `uv` installed, reproduce the isolated test
with the Linux example built for either window protocol:

```sh
uv run --no-project --with dbus-next==0.2.3 python3 \
  tools/linux/preferences-portal.py /path/to/native-preferences
```
