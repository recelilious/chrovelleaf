# Numeric control verification

The public API and source paths are recorded in [the numeric control contract](numbers-contract.md). The standalone [numeric example](../examples/numbers) imports all three controls through `@chrovelleaf` and resolves the library from its Cargo build script. The development fixtures pin Slint 1.19.1 and use the software renderer.

## Reproduce locally

Use the ignored `.project-local` directory in the main checkout for output. Set `CHROVELLEAF_PROJECT` to that checkout when working in a linked worktree.

```powershell
$env:CHROVELLEAF_PROJECT = 'E:/Dev/chrovelleaf'
$local = "$env:CHROVELLEAF_PROJECT/.project-local"
$env:CARGO_TARGET_DIR = "$local/cargo-target"
$env:NUMBERS_REFERENCE_OUTPUT = "$local/numbers/browser"
node tools/generate-number-tokens.mjs --check $local
npm ci --prefix reference
npm exec --prefix reference -- playwright install chromium
node reference/numbers.mjs
cargo build --locked --features fixture --manifest-path examples/numbers/Cargo.toml
$exe = "$local/numbers/windows-fixture.exe"
Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-numbers.exe" -Destination $exe
& $exe --isolated "$local/numbers/isolated-windows"
node reference/compare-numbers.mjs "$local/numbers/isolated-windows" $env:NUMBERS_REFERENCE_OUTPUT

$archiveDirectory = "$local/distributions/numbers-$(git rev-parse HEAD)"
node tools/check-consumer-package.mjs --audit --save-archive $archiveDirectory
node tools/check-consumer-package.mjs --fixture numbers --archive "$archiveDirectory/chrovelleaf-0.1.0.crate"
```

The isolated fixture uses window-directed Slint events, the software renderer and a mocked clock. Its assertions include the 400/60 ms stepper repeat, locale-dependent drafts and commits, pointer capture, out-of-track release, cancellation by disabling, tab order, repeated keys, fractional vertical input and accessible actions. It sends preedit and commit events to the native editor. System IME candidate positioning requires a desktop IME run.

The package check validates the archive inventory and rebuilds the example in a separate directory using the extracted archive as its `chrovelleaf` dependency.

## Windows winit

Run both window tests through the main checkout's desktop wrapper. The comparison fixture targets its own Slint window. The UI Automation probe calls the actual Windows provider for the standalone example and exits the owned process after the checks.

```powershell
$env:SLINT_SCALE_FACTOR = '1'
$desktop = "$env:CHROVELLEAF_PROJECT/tools/with-desktop.ps1"
& $desktop -Program $exe -ArgumentList @('--capture', "$local/numbers/windows-winit")
node reference/compare-numbers.mjs "$local/numbers/windows-winit" $env:NUMBERS_REFERENCE_OUTPUT 1
& $desktop -Program powershell.exe -ArgumentList @('-NoProfile', '-File', 'tools/check-numbers-uia.ps1', '-Executable', $exe)
```

On 2026-12-02, a Windows 11 build 26200 winit/software window passed the directed-input fixture at scale 1. Windows UI Automation exposed `Copies` as Edit and its named increase button. The probe set the edit to 6 and observed the snapped value 7, then invoked its increase button and observed 9. Windows exposed one Slider for Opacity and two for Playback interval. The probe set Opacity to 62 through RangeValue and sent a Right key directly to the fixture HWND, which produced 63. Setting the interval end to 68 updated the start thumb's maximum to 68 while retaining the end thumb's minimum of 25.

## Fedora WSLg

Build each protocol independently through the shared Fedora queue. Enable the desktop lock only for the launches. The WSLg harness verifies the projected socket and a drawable software-rendered window, then a second launch runs the directed-input fixture and captures the client surface. The Wayland variant uses the example's frameless mode for the WSLg decoration limitation documented in [the content verification](content-verification.md#fedora-wslg).

```powershell
$linux = "$env:CHROVELLEAF_PROJECT/tools/with-linux.ps1"
$linuxLocal = '/mnt/{0}/{1}' -f $local.Substring(0, 1).ToLowerInvariant(), $local.Substring(3).Replace('\', '/')
$build = @'
set -e
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
mkdir -p "$HOME/.cache/chrovelleaf/numbers"
for protocol in wayland x11; do
    cargo +1.96.0 build -j2 --locked --no-default-features --features "$protocol,fixture" \
        --manifest-path examples/numbers/Cargo.toml
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-numbers" "$HOME/.cache/chrovelleaf/numbers/$protocol"
done
'@
& $linux -Worktree $PWD.Path -Command $build
foreach ($protocol in 'wayland', 'x11') {
    $command = 'python3 -B tools/check-numbers-wslg.py {0} "$HOME/.cache/chrovelleaf/numbers/{0}" "{1}/numbers/wslg-{0}"' -f $protocol, $linuxLocal
    & $linux -Worktree $PWD.Path -Desktop -Command $command
    node reference/compare-numbers.mjs "$local/numbers/wslg-$protocol" $env:NUMBERS_REFERENCE_OUTPUT 1
}
```

Both Fedora 44 x86-64 runs used Rust 1.96.0, WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, the Arial family and logical scale 1. Both completed the directed-input fixture and rendered all comparison captures. These runs exercised component accessibility actions through Slint's element interface.

### WSLg Wayland

The frameless example connected through `wayland-0`, acknowledged the configured `xdg_toplevel`, attached a `wl_shm` buffer and produced a frame report from the software renderer.

### WSLg XWayland

The decorated example connected through `/tmp/.X11-unix/X0`. The X server advertised `XWAYLAND`, the client window was `IsViewable`, and the software renderer reported a frame.

## Comparison scope

The browser harness runs the locked S2 build in headless Chromium 141.0.7390.37 on Windows, using a fine mouse pointer, an sRGB color profile and an Arial CSS override. The static matrix covers S/M/L/XL, light/dark and DPR 1/2. The variant state includes an invalid NumberField, a hidden stepper at XL, a thick emphasized track and a precise thumb. The dynamic M captures cover hover, keyboard focus and press at DPR 1 for each control. The comparison checks the shared callback sequences and samples the body border and surface, stepper face, track, fill and thumb.

| Environment | Shared callback sequences | Static pixel probes | Interactive pixel probes |
| --- | ---: | ---: | ---: |
| Windows isolated software | 26/26 | 744/744 at DPR 1 and 2 | 14/18 at DPR 1 |
| Windows winit/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |
| Fedora WSLg Wayland/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |
| Fedora WSLg XWayland/software | 26/26 | 372/372 at DPR 1 | 14/18 at DPR 1 |

The [retained comparison](../research/numbers-comparison.json) records the Windows isolated probe coordinates and colors, the common event trace and the additional native assertions.

### Fractional stepping and localized input

The review fixture exercises a 0.15–1.15 grid with step 0.1. Ten keys reach the opposite endpoint in both directions for NumberField, the RTL Slider and each RangeSlider thumb. The NumberField disables its corresponding stepper at each endpoint. A NumberField with no minimum and explicit step 1 commits `-0.5` as `-1`. The Chromium fixture checks the same transitions against the pinned S2 controls.

The parser fixture probes `@internationalized/number` 3.6.9 with grouping disabled in en-US, de-DE, fr-FR and ar-EG. The native fixture also checks that Arabic keyboard commas U+002C and U+060C commit `١٢,٥` and `١٢،٥` as `12.5` and preserve the ability to enter `12.5` with Latin digits.

## Known differences

- Pressed Slider and RangeSlider thumb edges account for all four interactive pixel differences. Chromium uses a CSS perspective transform with subpixel sampling. The native software renderer uses contracted geometry and produces a solid stroke at the probe point. The rest of each thumb's pressed color follows the captured reference.
- On a direct pointer focus of the NumberField editor, the native field may show its focus ring. The Chromium fixture distinguishes pointer and keyboard initiation. Keyboard focus matched the sampled outline in both themes.
- The native number formatter covers the locales and options listed in the contract. It uses Slint floats, supports at most six displayed fractional digits, and groups whole values below one trillion. The built-in range formatter uses a compact en dash for decimal ranges, uses a locale-specific approximate sign for coincident labels and shares a trailing percent or currency symbol in the supported suffix locales. Hosts can supply format and parse callbacks for other conventions and use the explicit value and name properties for form integration.
- The reference uses localized slider value text and NumberField live announcements. Slint uses a numeric slider value with optional localized description, and a native editor with separate step buttons. Windows UI Automation was exercised. WSLg desktop assistive-technology adapters and speech remain untested for this family.
- Physical mouse and keyboard devices, system IME candidate positioning, native Linux, macOS, coarse-pointer behavior, forced colors and display presentation latency remain untested. The vertical slider is a native extension verified with window-directed events.
