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
$exe = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-numbers.exe"
& $exe --isolated "$local/numbers/isolated-windows"
node reference/compare-numbers.mjs "$local/numbers/isolated-windows" $env:NUMBERS_REFERENCE_OUTPUT
node tools/check-consumer-package.mjs --numbers
```

The isolated fixture uses window-directed Slint events, the software renderer and a mocked clock. Its assertions include the 400/60 ms stepper repeat, locale-dependent drafts and commits, pointer capture, out-of-track release, cancellation by disabling, tab order, repeated keys, fractional vertical input and accessible actions. It sends preedit and commit events to the native editor. System IME candidate positioning requires a desktop IME run.

## Windows winit

Run both window tests through the main checkout's desktop wrapper. The comparison fixture targets its own Slint window. The UI Automation probe calls the actual Windows provider for the standalone example and exits the owned process after the checks.

```powershell
$env:SLINT_SCALE_FACTOR = '1'
$desktop = "$env:CHROVELLEAF_PROJECT/tools/with-desktop.ps1"
& $desktop -Program $exe -ArgumentList @('--capture', "$local/numbers/windows-winit")
node reference/compare-numbers.mjs "$local/numbers/windows-winit" $env:NUMBERS_REFERENCE_OUTPUT 1
& $desktop -Program powershell.exe -ArgumentList @('-NoProfile', '-File', 'tools/check-numbers-uia.ps1', '-Executable', $exe)
```

## Fedora WSLg

Build each protocol independently. Run the WSLg verification through the Windows desktop wrapper. The WSLg harness verifies the projected socket and a drawable software-rendered window, then a second launch runs the directed-input fixture and captures the client surface. The Wayland variant uses the example's frameless mode for the WSLg decoration limitation documented in [the content verification](content-verification.md#fedora-wslg).

```bash
export CARGO_TARGET_DIR=~/.cache/chrovelleaf/linux-smoke
mkdir -p ~/.cache/chrovelleaf/numbers
for protocol in wayland x11; do
    cargo +1.96.0 build --locked --no-default-features --features "$protocol,fixture" \
        --manifest-path examples/numbers/Cargo.toml
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-numbers" ~/.cache/chrovelleaf/numbers/"$protocol"
done
```

From the numbers worktree in PowerShell:

```powershell
foreach ($protocol in 'wayland', 'x11') {
    $command = "cd /mnt/e/Dev/chrovelleaf-work/numbers && python3 -B tools/check-numbers-wslg.py $protocol ~/.cache/chrovelleaf/numbers/$protocol /mnt/e/Dev/chrovelleaf/.project-local/numbers/wslg-$protocol"
    & $desktop -Program wsl.exe -ArgumentList @('-d', 'FedoraLinux-44', '--', 'bash', '-lc', $command)
    node reference/compare-numbers.mjs "$local/numbers/wslg-$protocol" $env:NUMBERS_REFERENCE_OUTPUT 1
}
```

## Comparison scope

The browser harness runs the locked S2 build in headless Chromium, using a fine mouse pointer, an sRGB color profile and an Arial CSS override. The static matrix covers S/M/L/XL, light/dark and DPR 1/2. The variant state includes an invalid NumberField, a hidden stepper at XL, a thick emphasized track and a precise thumb. The dynamic M captures cover hover, focus and press at DPR 1 for each control. The comparison checks the shared callback sequences and samples the body border and surface, stepper face, track, fill and thumb. It records individual interactive probes as rendered. Glyph and text rasterization, display presentation latency and physical pointer sampling are outside the pixel assertions. Native Linux, macOS, coarse-pointer behavior, forced colors and assistive-technology speech require separate validation.
