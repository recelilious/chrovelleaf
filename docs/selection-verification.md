# Selection verification

The selection example imports all five controls and the content `Heading` through `@chrovelleaf`. The fixture also compiles from an extracted crate archive using the same `chrovelleaf::library_paths()` call. Browser tooling and reference captures live outside the runtime package.

## Reproduce

From the checkout, install the locked browser tooling once and run the family checks. `upstream-cache` refers to the directory containing the `s2` and `tokens` tarball directories from `tools/fetch-upstreams.mjs`. Use an ignored output directory so raw captures stay local.

```sh
node tools/generate-selection-tokens.mjs --check <upstream-cache>
npm --prefix reference ci --ignore-scripts
cd reference
npm exec -- playwright install --only-shell chromium
cd ..
node reference/selection.mjs --verify --output=.project-local/selection/reference
cargo run --locked --manifest-path examples/selection/Cargo.toml
cargo run --locked --manifest-path examples/selection/Cargo.toml -- --verify
cargo test --locked --manifest-path examples/selection/Cargo.toml
cargo run --locked --manifest-path examples/selection/Cargo.toml -- --capture .project-local/selection/native
node reference/selection-comparison.mjs .project-local/selection/reference .project-local/selection/native .project-local/selection/comparison.json --self-test
```

Use `SLINT_SCALE_FACTOR=1` when capturing. The native commands inject events into their own Slint window and read back its software-rendered pixels. The Windows local CI runner runs the behavior probe, Chromium reference, 412-case comparison and regression self-test. Local CI also verifies generated selection tokens and runs the deterministic Rust motion test. Run the Windows UI Automation test through the project desktop lock with the built `chrovelleaf-selection-example.exe`.

```powershell
& ./tools/with-desktop.ps1 -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-selection-uia.ps1',
    '-Executable', '<cargo-target>/debug/chrovelleaf-selection-example.exe'
)
```

For WSLg, build the same example with `--no-default-features --features wayland` or `--no-default-features --features x11`. Run the executable with `env -u DISPLAY` for Wayland or `env -u WAYLAND_DISPLAY` for X11. Supply a separate directory to `--capture` for each backend, then run the same comparison against the reference. The project records the display environments in its [WSLg verification](linux-wslg.md).

## Observed on 2026-12-02

The reference used React Spectrum S2 1.8.2, Chromium 141.0.7390.37 and Playwright 1.56.1 on Windows 11 x64 build 26200. It used a fine pointer, 1600 × 1040 CSS px, DPR 1, the installed Arial font and sRGB. The native fixture used Slint 1.19.1, winit and the software renderer at scale 1. The RTL Chromium run used the S2 Arabic locale and RTL direction with the same English sample text.

| Environment | Evidence |
| --- | --- |
| Windows 11 x64 | The externally extracted crate built the selection example. The native behavior trace passed. It covered checked and mixed independence, repeated Space, release outside, disable during a press, read-only input, stable checked keys after reorder, radio key sequences, both orientations and directions, and focus preservation after reorder. The 412 indicator comparisons completed. UI Automation found one node per named option, the named groups and disabled state. |
| Fedora 44 x64 under WSL2, WSLg Wayland | Built with the Wayland-only Slint backend. Launched and passed the same directed behavior trace. All 412 indicator crops were byte-identical to the Windows software crops. |
| Fedora 44 x64 under WSL2, WSLg XWayland | Built with the X11-only Slint backend. Launched and passed the same directed behavior trace. All 412 indicator crops were byte-identical to the Windows software crops. |
| Native Linux Wayland, native Linux X11, macOS | Untested. Linux accessibility adapters, high DPI, forced colors, coarse touch, non-Arial fonts and physical input or frame latency are also untested for this family. |

## Indicator regression check

The comparison covers S/M/L/XL resting states and M keyboard focus, hover and press. Each combination runs in both themes and directions. The Node report stores per-case mean absolute RGB channel error, pixels with any channel more than 12 values apart, painted coverage, and the reference dimensions. Each of the 412 cases is subject to its own verified baseline, with a budget of 0.6 additional mean RGB error and 12 additional mismatched pixels. The self-test replaces three otherwise valid crops with a checkmark for mixed, an empty radio for selected, and an RTL switch for LTR. All three substitutions must fail the budget even though each image contains visible indicator pixels. The crop measures the indicator and focus ring. Group captions, wrapping and help text layout are outside the pixel measurement. [Recorded per-case baselines](../reference/selection-pixels.json)

| Indicator | Cases | Mean channel error on a 0–255 scale | Largest case error |
| --- | ---: | ---: | --- |
| Checkbox | 148 | 1.412 | 17.319, light LTR M pressed |
| Switch | 132 | 3.239 | 9.772, light LTR XL off |
| Radio | 132 | 2.616 | 14.495, light LTR M pressed |

At M, Chromium measured a 16 px Checkbox or Radio mark at rest and 14.77 px on press. Slint starts from the same logical dimensions. At DPR 1 its software renderer paints a thinner fractional pressed outline than Chromium. Rounding of the fractionally sized switch track and differences at rounded antialiased edges are visible in the switch crops. Under narrow layouts, native labels and help text elide. The browser's wider slots and HTML form validation UI have separate layout and semantics.

## Switch motion

The browser fixture pauses and seeks the actual CSS transform at 50 ms and 100 ms into a 150 ms transition. The measured reverse spans are 40.934 ms and 128.572 ms, in LTR and RTL and from both initially checked and initially unchecked. Native tests step the Slint animation clock and compare the thumb's center and diameter immediately before and after reversal, at the reversal midpoint and at its measured endpoint. The midpoint allows 0.15 logical px for browser transform decomposition and the native clock's integer millisecond steps. A 75% reverse sample must still be moving and the thumb must settle by the next whole millisecond after the Chromium duration. Setting native reduced motion snaps to the endpoint, including midway through a transition. The browser fixture reports the same animation with either browser motion preference. These are sampled animation timelines. Physical latency remains unmeasured. [Chromium Switch motion baseline](../reference/selection-motion.tsv)

The live fixture records displayed crops for interrupted pointer presses, re-entry, release and mid-press reduced motion with consumers built from the crate archive. Windows, projected WSLg Wayland and projected WSLg XWayland passed separate comparisons. [Live press verification](switch-live-reversal.md)

## Windows accessibility

Windows UI Automation exposed Checkbox through CheckBox with TogglePattern, Switch through a toggle-capable Button, and Radio through RadioButton with SelectionItemPattern. Invoking both toggles changed their values, and selecting another radio cleared the previous selection. Slint's AccessKit bridge emits a Boolean toggle state, so the mixed checkbox starts with UI Automation value Off when `checked=false`. The Slint description supplies “Mixed” alongside any help. The managed UI Automation probe could not read the full description property. Chromium exposes an actual mixed state. Native required, invalid, and read-only accessibility ultimately depend on what the target adapter presents to assistive technology.
