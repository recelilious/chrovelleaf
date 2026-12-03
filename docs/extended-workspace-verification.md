# Extended workspace distribution verification

Run the tests with the retained source bundle and all registry archives named in its manifest. The release bundle provides its own preparation command. The test application sources in the development checkout are inputs to the audit. The audit stages the application's files in a separate directory before using the extracted bundle.

```powershell
$env:CHROVELLEAF_TEST_EXTENDED_BUNDLE = '<absolute path to the retained bundle>'
$env:CHROVELLEAF_TEST_EXTENDED_INPUTS = '<absolute path to the fetched registry archives>'
node --test tools/native-semantics/workspace.test.mjs
```

The test checks the original bundle, deterministic retry, rejection of changed registry, bundle and prepared files, rejection of an incompatible Cargo version, and the application's build and runtime edges. It creates a standalone app and a two-member workspace with a root lock. The test compares each application manifest before and after preparation.

To build the native test app, extract the bundle in a separate directory and use `stage-external-app.mjs` to create the app or workspace. Set `$outside` to a directory outside the development checkout.

```powershell
$cli = "$outside/release/tools/native-semantics/workspace.mjs"
$prepared = "$outside/prepared sources"
$app = "$outside/external workspace"
node tools/native-semantics/stage-external-app.mjs workspace $app $prepared
node $cli prepare $prepared $env:CHROVELLEAF_TEST_EXTENDED_INPUTS
Push-Location $app
try {
  cargo fetch --config "$prepared/cargo-overlay.toml"
  node $cli verify $prepared "$app/Cargo.toml"
  cargo build --workspace --locked --offline --config "$prepared/cargo-overlay.toml"
} finally { Pop-Location }
```

Use `single` in place of `workspace` to stage a standalone package. The fixture chooses winit with software rendering and has its own entry point. On Fedora, select `--no-default-features --features independent-overlay-client/wayland` for both Cargo build and verification when preparing a Wayland-only workspace. Run Fedora compilation through the guarded build slot.

After building, run the Windows UI Automation checker under the desktop guard with `-ExpectSeparator` and the actual external executable. Run `tools/overlay-pointer-gate/check-atspi.py wayland <external-executable> --expect-separator` through a guarded Fedora desktop session. The Windows checker verifies the native separator, keeps an accessible child live during Popover exit, and checks that the underlying controls receive the pointer click and wheel. The Wayland checker verifies the native separator and invokes the exiting child through the private AT-SPI bus.
