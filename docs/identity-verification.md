# Identity verification

The browser comparison uses the exact S2 and token archives listed in
[the upstream lock](../research/upstreams.json). It runs the published
React controls in Playwright Chromium 141.0.7390.37 on Windows, with a
740 × 550 logical-pixel viewport, 2× scaling, sRGB and fine input.
The profiles are en-US light with normal motion, en-US dark with reduced
motion, and ar-EG light with reduced motion. Both runtimes request Arial
for the comparisons where the respective font resolver honors it.

## Browser reference and token generation

Run from the checkout. Set `$artifacts` to a private directory such as the
main checkout's ignored `.project-local/identity`. The default token command
looks for the pinned archives in that checkout's `.project-local`.
Pass the archive directory explicitly when reproducing in a different tree.

```powershell
npm ci --prefix reference
npx --prefix reference playwright install chromium
node tools/generate-identity-tokens.mjs --check
node reference/identity-capture.mjs "$artifacts/reference"
```

The browser runner verifies the image release gate with controlled requests
and records five opacity samples, response cancellation, fallback and timeout. A slow decode completes beneath an active skeleton for more than 500 ms. The fixture samples the first reveal, reapplies the skeleton mid-fade, and samples the full restart.
It checks the two synchronized shimmer instances, reduced motion, loading
settlement, cached placeholder factories inside CardView and focus traversal.
The ARIA snapshot and computed geometry cover both group directions, the
notification indicator, invalid zero, overflow, and the two message orientations.

## External native consumer and deterministic behavior

```powershell
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix -- --verify
node tools/check-consumer-package.mjs --fixture consumer --example identity-matrix --run -- --verify
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example identity-matrix
```

The first command runs a simulated clock with Slint's testing backend.
It covers 0/125/250/375/500 ms fade samples, slow and fast completion under a persistent skeleton, fade restart after a mid-fade mask, fast replacement, and the
coordinator's timeout and reuse, mid-fade replacement, absent/invalid/overflow count semantics,
Arabic digits, wrapping, the active status's polite liveness and group and image
roles. Directed Tab and pointer events exercise loading and live collection
content. The screenshot matrix uses synthetic solid RGB pixels. The file fixture reads a 2 × 3 PNG, 4 × 2 JPEG, 5 × 3 SVG, and an invalid PNG on worker threads. It decodes the current file with Slint, checks decoded colors and dimensions, verifies fallback input after decode failure, and delivers an obsolete PNG completion after the newer SVG. The project created these fixture images and distributes them under its Apache-2.0 license. The packaged test copies
the consumer to a clean directory, links the extracted crate through
`library_paths()`, and runs the same trace. The last command launches an
interactive visual example.

## Windows native captures and UI Automation

Build the example with a configured Cargo target directory. Set `$identity` to
the resulting `debug/examples/identity-matrix.exe` file.

```powershell
$env:SLINT_SCALE_FACTOR = '2'
& ./tools/with-desktop.ps1 -Program $identity -ArgumentList @("$artifacts/windows")
node tools/compare-identity.mjs "$artifacts/reference" "$artifacts/windows"
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-identity-uia.ps1', '-Executable', $identity
)
```

## Fedora WSLg

The Linux run builds the same example separately with
`--no-default-features --features wayland` and
`--no-default-features --features x11` inside Fedora Linux 44 on WSL2.
Use `tools/linux/smoke.py PROTOCOL -- EXECUTABLE --probe` for protocol
and renderer evidence. Run the binary with `SLINT_SCALE_FACTOR=2` and the
capture directory argument. Unset `DISPLAY` for Wayland and
`WAYLAND_DISPLAY` for XWayland. Launch both native sequences through
the Windows desktop wrapper. Use the installed AT-SPI bindings on Fedora
and run the same role checks on each protocol. [AT-SPI setup](linux-accessibility.md)

```sh
/usr/bin/python3 tools/linux/atspi.py PROTOCOL tools/linux/atspi/identity.json -- EXECUTABLE --probe
```

## Platform results

| Environment | Build and observed behavior | Accessibility |
| --- | --- | --- |
| Windows 11 build 26200, winit software | Compiled, ran the extracted-crate consumer trace, launched the matrix and passed the three 2× browser/native pixel profiles. | UI Automation exposed the named individual and missing avatars, two Team groups, four passive Active labels, the indicator and capped count. Loading child names were absent. |
| Fedora 44, WSLg 1.0.73, Wayland | Compiled, ran the trace, and passed all three 2× pixel profiles. The WSLg socket reported a configured xdg_toplevel and a committed shared-memory buffer from the software renderer. | AT-SPI exposed image roles for both named avatars and the indicator, panels for the groups, and labels for the active status and capped count. Loading children were absent. |
| Fedora 44, WSLg 1.0.73, XWayland | Compiled, ran the trace, observed a local XWayland connection and mapped winit window, and passed all three 2× pixel profiles. | AT-SPI exposed image roles for both named avatars and the indicator, panels for the groups, and labels for the active status and capped count. Loading children were absent. |
| Native macOS, native Linux Wayland and X11 | Untested. | Untested. |

Windows and both WSLg paths measured a 1.5 logical-pixel caption-driven shift at the
RTL group's right edge in en-US and 9.5 in ar-EG. The avatar order and relative
overlap passed with the edge aligned. Separate Weston headless/Pixman and Xvfb software runs passed the same probes in isolated displays.

## Observations and limits

- The native image fade sampled 0, 0.140577, 0.613687, 0.926698 and 1
  at the reference's five offsets. Reduced motion makes shimmer static.
  The upstream opacity fade also runs in the reduced-motion browser profile.
- The pixel checker verifies mask and interior RGBA samples in three profiles
  and matching per-frame shimmer scanlines across native peers. It measures
  the RTL stack relative to its right edge. The Arabic browser caption selects
  locale-specific typography and shifts that edge relative to native Arial.
- Use host formatting for locale numbering systems beyond the built-in cases
  and host-supplied sources for browser-style responsive source and fetch
  selection. Native count zero collapses and exposes `valid-value: false`.
  The reference throws for zero.
- A native ImageCoordinator receives the host's pending set as a count.
  The application owns stable source identity, deduplication and cancellation.
  The browser provider registers URLs internally. Native SkeletonCollection
  receives stable dimensions directly. Browser collection caching operates on
  renderer nodes inside CardView.
- Slint's text role with polite liveness represents the upstream status role.
  Shared Heading exposes text and keeps its normalized level on the Slint API.
  Screen-reader announcements and heading-level exposure remain unverified. Shared Text paints one shimmer silhouette for its text box.
  The browser can paint separate boxes for wrapped lines.
- Image, text and gradient antialiasing, line wrapping and fractional
  positioning depend on renderer and font selection. These captures compare
  representative states, colors, and shapes. Physical presentation timing, long-list throughput, and full-frame equality remain unmeasured.
