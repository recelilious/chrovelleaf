# Disclosure family verification

## Build and reference inputs

Run the project quota gate before building or using the desktop. The example compiles against the named Slint library on Slint 1.19.1, with winit, software rendering, system fonts and accessibility. Start the interactive example with `cargo run --locked --manifest-path examples/disclosure/Cargo.toml`. Use `-- --headless` to exercise state and focus under the Slint testing backend or `-- --trace <directory>` to exercise a real window with targeted Slint window events and software-rendered PNGs. The trace prints TSV to standard output. Example sources, comparison tooling and images are development-only.

```powershell
$project = 'E:/Dev/chrovelleaf'
$evidence = Join-Path $project '.project-local/disclosure'
$env:CARGO_TARGET_DIR = Join-Path $project '.project-local/cargo-target'
node tools/generate-disclosure-tokens.mjs --check (Join-Path $project '.project-local')
npm ci --prefix reference
node reference/capture-disclosure.mjs (Join-Path $evidence 'browser')
cargo build --locked --manifest-path examples/disclosure/Cargo.toml
$exe = Join-Path $env:CARGO_TARGET_DIR 'debug/chrovelleaf-disclosure-example.exe'
$native = Join-Path $evidence 'windows'
New-Item -ItemType Directory -Force $native | Out-Null
$env:SLINT_BACKEND = 'winit-software'
& (Join-Path $project 'tools/with-desktop.ps1') -Program $exe -ArgumentList @('--trace', $native) > (Join-Path $native 'trace.tsv')
node reference/compare-disclosure.mjs (Join-Path $evidence 'browser') (Join-Path $native 'trace.tsv') $native
```

The fixture checks the npm version, tarball integrity in the lock, and installed S2 revision. Chromium renders at 1× with Arial, a fine mouse and sRGB in separate light and dark contexts. The native example uses Arial and logical coordinates. The comparator checks expansion, selection, focus, callback order, title height and indicator thickness. It records corresponding panel and indicator bounds and samples the title fill, divider and indicator pixels. Pointer events target the Slint window. Headless captures and the Windows window trace leave the system cursor untouched. A browser capture records the selected bar during reversal, including the CSS transition timing, and the native trace captures moving, reversed and settled bar geometry.

For WSLg, build and run separately with `--no-default-features --features wayland` and `--no-default-features --features x11`. Run the window through the Windows desktop wrapper. Set `SLINT_BACKEND=winit-software` in the guest and use `python3 tools/linux/smoke.py wayland|x11 -- <executable>` for socket and mapped-window verification.

## Known differences

- Horizontal Tabs retain the tab strip at narrow widths. The reference replaces the strip with a picker. The reference fixture captures the picker at 110 CSS px.
- Native panel bodies use host-provided Slint content. The bundled example uses a native text input and buttons, so their dimensions and text metrics produce panel-height and trigger-width differences. Chromium and Slint also rasterize text independently.
- The collapsed native disclosure body is hidden at the start of its height transition. The browser animates the clipped content before applying its final `hidden` attribute. Slint animates from the current native height on reversal; Chromium may shorten a reversed transition. Browser find-in-page reveal is browser-specific.
- The native title exposes button name, enabled and expanded state. The native adapters lack the DOM heading level, labelled-by and controls relations. Native panels use explicit names supplied by the host. A Disclosure panel configured as a region also retains the content group.
- Native root layout and icon inputs use explicit Slint composition. They support host labels, images and child panels. React-specific link tabs, routing, and arbitrary tab render props fall outside this native API.

The incorporated chevrons come from pinned S2 1.8.2 `dist/private/Chevron.mjs` and `S2_ChevronSize75.mjs`, `S2_ChevronSize100.mjs`, `S2_ChevronSize200.mjs`, and `S2_ChevronSize300.mjs`. The package includes Adobe's Apache-2.0 license in `ui/generated/licenses/react-spectrum-s2.LICENSE`. The generated source identifies each geometry and its pin. The fixture uses system Arial without redistributing it.
